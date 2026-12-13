/* ==========================================================================
   1. CONFIG
   ========================================================================== */
const CONFIG = {
  // Replace with your Spotify App Client ID from https://developer.spotify.com/dashboard
  CLIENT_ID: 'a420977f69c24e9fa64a75dd412013b8',

  // Must match a Redirect URI added in your Spotify App settings
  REDIRECT_URI: 'http://127.0.0.1:5500/',

  // Spotify OAuth Scopes (includes library read/modify for the favorite star button)
  SCOPES: [
    'streaming',
    'user-read-email',
    'user-read-private',
    'user-read-playback-state',
    'user-modify-playback-state',
    'user-read-currently-playing',
    'user-library-read',
    'user-library-modify',
  ].join(' '),

  PLAYER_NAME: 'Lyrics Player',
  POLL_INTERVAL_MS: 1000,
  MANUAL_SCROLL_PAUSE_MS: 3000,
  TOKEN_REFRESH_BUFFER_MS: 60_000,
  STORAGE_KEYS: {
    ACCESS_TOKEN: 'slp_access_token',
    REFRESH_TOKEN: 'slp_refresh_token',
    EXPIRES_AT: 'slp_expires_at',
    CODE_VERIFIER: 'slp_code_verifier',
    OAUTH_STATE: 'slp_oauth_state',
  },
};

/* ==========================================================================
   2. STATE & DOM REFERENCES
   ========================================================================== */
const state = {
  // Playback state
  track: null,
  trackId: null,
  isPlaying: false,
  durationMs: 0,
  lastProgressMs: 0,
  lastSyncPerf: 0,
  shuffle: false,
  repeat: 'off', // 'off' | 'context' | 'track'
  volume: 50,
  lastNonZeroVolume: 50,
  isSaved: false,
  activeDeviceId: null,
  activeDeviceName: null,

  // Web Playback SDK
  sdkPlayer: null,
  sdkDeviceId: null,
  sdkReady: false,
  isPremium: true,

  // Lyrics
  lyricsMode: 'none', // 'synced' | 'plain' | 'none' | 'loading'
  lyrics: [], // Array<{ time: number, text: string, isInstrumental?: boolean }>
  activeLyricIndex: -1,
  lyricsCache: new Map(),
  lyricsVisible: true,
  manualScrollUntil: 0,
  isProgrammaticScroll: false,

  // UI & Background
  activeBgLayer: 'a',
  lastArtworkUrl: null,
  isDraggingProgress: false,
  dragProgressMs: 0,
  isDraggingVolume: false,
  volumeSendTimer: null,

  // Network & Polling
  pollTimer: null,
  rateLimitUntil: 0,
  refreshPromise: null,
  toastTimer: null,
};

const dom = {
  bgLayerA: document.getElementById('bg-layer-a'),
  bgLayerB: document.getElementById('bg-layer-b'),
  favicon: document.getElementById('favicon'),

  loginView: document.getElementById('login-view'),
  loginBtn: document.getElementById('login-btn'),
  configWarning: document.getElementById('config-warning'),

  playerView: document.getElementById('player-view'),
  emptyState: document.getElementById('empty-state'),
  emptyTransferBtn: document.getElementById('empty-transfer-btn'),
  emptyLogoutBtn: document.getElementById('empty-logout-btn'),
  playerLayout: document.getElementById('player-layout'),

  albumArt: document.getElementById('album-art'),
  trackTitle: document.getElementById('track-title'),
  trackSubtitle: document.getElementById('track-subtitle'),

  favoriteBtn: document.getElementById('favorite-btn'),
  starOutline: document.querySelector('.icon-star-outline'),
  starFilled: document.querySelector('.icon-star-filled'),

  moreBtn: document.getElementById('more-btn'),
  moreMenu: document.getElementById('more-menu'),
  deviceStatus: document.getElementById('device-status'),
  menuTransferBtn: document.getElementById('menu-transfer-btn'),
  menuOpenSpotify: document.getElementById('menu-open-spotify'),
  menuLogoutBtn: document.getElementById('menu-logout-btn'),

  progressBar: document.getElementById('progress-bar'),
  progressFill: document.getElementById('progress-fill'),
  progressThumb: document.getElementById('progress-thumb'),
  timeElapsed: document.getElementById('time-elapsed'),
  timeRemaining: document.getElementById('time-remaining'),

  shuffleBtn: document.getElementById('shuffle-btn'),
  prevBtn: document.getElementById('prev-btn'),
  playPauseBtn: document.getElementById('play-pause-btn'),
  iconPlay: document.getElementById('icon-play'),
  iconPause: document.getElementById('icon-pause'),
  nextBtn: document.getElementById('next-btn'),
  repeatBtn: document.getElementById('repeat-btn'),
  repeatOneBadge: document.getElementById('repeat-one-badge'),

  volumeMuteBtn: document.getElementById('volume-mute-btn'),
  volumeMaxBtn: document.getElementById('volume-max-btn'),
  volumeBar: document.getElementById('volume-bar'),
  volumeFill: document.getElementById('volume-fill'),
  volumeThumb: document.getElementById('volume-thumb'),

  lyricsColumn: document.getElementById('lyrics-column'),
  lyricsScroll: document.getElementById('lyrics-scroll'),
  lyricsContent: document.getElementById('lyrics-content'),
  lyricsToggleBtn: document.getElementById('lyrics-toggle-btn'),

  toast: document.getElementById('toast'),
};

const prefersReducedMotion = () =>
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ==========================================================================
   3. AUTH (Authorization Code Flow with PKCE)
   ========================================================================== */
function generateRandomString(length) {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~';
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => chars[b % chars.length]).join('');
}

async function generateCodeChallenge(verifier) {
  const data = new TextEncoder().encode(verifier);
  const digest = await crypto.subtle.digest('SHA-256', data);
  const base64 = btoa(String.fromCharCode(...new Uint8Array(digest)));
  return base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function startSpotifyLogin() {
  if (!CONFIG.CLIENT_ID || CONFIG.CLIENT_ID === 'YOUR_SPOTIFY_CLIENT_ID') {
    dom.configWarning.hidden = false;
    showToast('Add your Spotify CLIENT_ID in app.js first.');
    return;
  }

  const verifier = generateRandomString(96);
  const challenge = await generateCodeChallenge(verifier);
  const oauthState = generateRandomString(24);

  localStorage.setItem(CONFIG.STORAGE_KEYS.CODE_VERIFIER, verifier);
  localStorage.setItem(CONFIG.STORAGE_KEYS.OAUTH_STATE, oauthState);

  const params = new URLSearchParams({
    client_id: CONFIG.CLIENT_ID,
    response_type: 'code',
    redirect_uri: CONFIG.REDIRECT_URI,
    code_challenge_method: 'S256',
    code_challenge: challenge,
    scope: CONFIG.SCOPES,
    state: oauthState,
  });

  window.location.assign(`https://accounts.spotify.com/authorize?${params.toString()}`);
}

async function handleOAuthCallback() {
  const params = new URLSearchParams(window.location.search);
  const code = params.get('code');
  const error = params.get('error');
  const returnedState = params.get('state');

  if (error) {
    cleanUrlQuery();
    showToast(`Spotify login cancelled: ${error}`);
    return false;
  }

  if (!code) return false;

  const expectedState = localStorage.getItem(CONFIG.STORAGE_KEYS.OAUTH_STATE);
  const verifier = localStorage.getItem(CONFIG.STORAGE_KEYS.CODE_VERIFIER);

  cleanUrlQuery();

  if (!verifier || (expectedState && returnedState !== expectedState)) {
    showToast('Login session expired. Please try connecting again.');
    return false;
  }

  try {
    const body = new URLSearchParams({
      client_id: CONFIG.CLIENT_ID,
      grant_type: 'authorization_code',
      code,
      redirect_uri: CONFIG.REDIRECT_URI,
      code_verifier: verifier,
    });

    const response = await fetch('https://accounts.spotify.com/api/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    });

    if (!response.ok) {
      throw new Error(`Token exchange failed (${response.status})`);
    }

    const data = await response.json();
    saveTokens(data);
    localStorage.removeItem(CONFIG.STORAGE_KEYS.CODE_VERIFIER);
    localStorage.removeItem(CONFIG.STORAGE_KEYS.OAUTH_STATE);
    return true;
  } catch (err) {
    console.error('OAuth callback error:', err);
    showToast('Could not complete Spotify login. Check your Client ID & Redirect URI.');
    return false;
  }
}

function cleanUrlQuery() {
  const cleanUrl = `${window.location.origin}${window.location.pathname}`;
  window.history.replaceState({}, document.title, cleanUrl);
}

function saveTokens({ access_token, refresh_token, expires_in }) {
  const expiresAt = Date.now() + Number(expires_in || 3600) * 1000;
  localStorage.setItem(CONFIG.STORAGE_KEYS.ACCESS_TOKEN, access_token);
  localStorage.setItem(CONFIG.STORAGE_KEYS.EXPIRES_AT, String(expiresAt));
  if (refresh_token) {
    localStorage.setItem(CONFIG.STORAGE_KEYS.REFRESH_TOKEN, refresh_token);
  }
}

function clearTokens() {
  Object.values(CONFIG.STORAGE_KEYS).forEach((key) => localStorage.removeItem(key));
}

function hasStoredSession() {
  return Boolean(
    localStorage.getItem(CONFIG.STORAGE_KEYS.ACCESS_TOKEN) &&
      localStorage.getItem(CONFIG.STORAGE_KEYS.REFRESH_TOKEN)
  );
}

async function refreshAccessToken() {
  if (state.refreshPromise) return state.refreshPromise;

  const refreshToken = localStorage.getItem(CONFIG.STORAGE_KEYS.REFRESH_TOKEN);
  if (!refreshToken) {
    logout('Session expired. Please reconnect Spotify.');
    return null;
  }

  state.refreshPromise = (async () => {
    try {
      const body = new URLSearchParams({
        client_id: CONFIG.CLIENT_ID,
        grant_type: 'refresh_token',
        refresh_token: refreshToken,
      });

      const response = await fetch('https://accounts.spotify.com/api/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body,
      });

      if (!response.ok) {
        throw new Error(`Refresh failed (${response.status})`);
      }

      const data = await response.json();
      saveTokens(data);
      return data.access_token;
    } catch (err) {
      console.error('Token refresh failed:', err);
      logout('Spotify session expired. Please log in again.');
      return null;
    } finally {
      state.refreshPromise = null;
    }
  })();

  return state.refreshPromise;
}

async function getValidAccessToken() {
  const token = localStorage.getItem(CONFIG.STORAGE_KEYS.ACCESS_TOKEN);
  const expiresAt = Number(localStorage.getItem(CONFIG.STORAGE_KEYS.EXPIRES_AT) || 0);

  if (!token) return null;
  if (Date.now() >= expiresAt - CONFIG.TOKEN_REFRESH_BUFFER_MS) {
    return refreshAccessToken();
  }
  return token;
}

function logout(message) {
  stopPolling();
  if (state.sdkPlayer) {
    state.sdkPlayer.disconnect();
    state.sdkPlayer = null;
  }
  state.sdkReady = false;
  state.sdkDeviceId = null;
  state.track = null;
  state.trackId = null;
  clearTokens();

  dom.playerView.hidden = true;
  dom.loginView.hidden = false;
  document.title = 'Spotify Lyrics Player';
  if (message) showToast(message);
}

/* ==========================================================================
   4. SPOTIFY WEB API CLIENT
   ========================================================================== */
async function spotifyFetch(endpoint, options = {}, retryAuth = true) {
  if (Date.now() < state.rateLimitUntil) {
    const err = new Error('Rate limited');
    err.status = 429;
    throw err;
  }

  const token = await getValidAccessToken();
  if (!token) {
    const err = new Error('Not authenticated');
    err.status = 401;
    throw err;
  }

  const url = endpoint.startsWith('http')
    ? endpoint
    : `https://api.spotify.com/v1${endpoint}`;

  let response;
  try {
    response = await fetch(url, {
      ...options,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        ...(options.headers || {}),
      },
    });
  } catch (networkErr) {
    const err = new Error('Network error. Check your internet connection.');
    err.isNetwork = true;
    throw err;
  }

  // Handle 401 by refreshing token once
  if (response.status === 401 && retryAuth) {
    const newToken = await refreshAccessToken();
    if (newToken) {
      return spotifyFetch(endpoint, options, false);
    }
    const err = new Error('Unauthorized');
    err.status = 401;
    throw err;
  }

  // Respect Spotify 429 Retry-After header
  if (response.status === 429) {
    const retryAfterSec = Number(response.headers.get('Retry-After')) || 3;
    state.rateLimitUntil = Date.now() + retryAfterSec * 1000;
    showToast(`Spotify rate limit reached. Retrying in ${retryAfterSec}s…`);
    const err = new Error('Rate limited');
    err.status = 429;
    err.retryAfterSec = retryAfterSec;
    throw err;
  }

  if (response.status === 204) {
    return null;
  }

  const rawText = await response.text();
  let parsed = null;
  if (rawText) {
    try {
      parsed = JSON.parse(rawText);
    } catch {
      parsed = rawText;
    }
  }

  if (!response.ok) {
    const reason = parsed?.error?.reason || '';
    const message = parsed?.error?.message || `Spotify API error (${response.status})`;
    const err = new Error(message);
    err.status = response.status;
    err.reason = reason;
    throw err;
  }

  return parsed;
}

/* ==========================================================================
   5. WEB PLAYBACK SDK & PLAYBACK CONTROLLER
   ========================================================================== */
let sdkInitQueued = false;

window.onSpotifyWebPlaybackSDKReady = () => {
  if (sdkInitQueued) {
    setupWebPlaybackSDK();
  }
};

function initWebPlaybackSDK() {
  sdkInitQueued = true;
  if (window.Spotify) {
    setupWebPlaybackSDK();
  }
}

function setupWebPlaybackSDK() {
  if (state.sdkPlayer || !hasStoredSession()) return;

  const player = new window.Spotify.Player({
    name: CONFIG.PLAYER_NAME,
    getOAuthToken: async (cb) => {
      const token = await getValidAccessToken();
      if (token) cb(token);
    },
    volume: state.volume / 100,
  });

  player.addListener('ready', ({ device_id }) => {
    state.sdkDeviceId = device_id;
    state.sdkReady = true;
    updateDeviceMenuUI();
  });

  player.addListener('not_ready', () => {
    state.sdkReady = false;
    updateDeviceMenuUI();
  });

  player.addListener('initialization_error', ({ message }) => {
    console.warn('SDK initialization error:', message);
    state.sdkReady = false;
  });

  player.addListener('authentication_error', async () => {
    await refreshAccessToken();
  });

  player.addListener('account_error', () => {
    // Non-Premium account: fall back cleanly to remote Web API device control
    state.isPremium = false;
    state.sdkReady = false;
    updateDeviceMenuUI();
    showToast('Spotify Premium is required for in-browser playback. Controlling active Spotify devices instead.');
  });

  player.addListener('player_state_changed', (sdkState) => {
    if (!sdkState || !sdkState.track_window?.current_track) return;
    applySdkPlaybackState(sdkState);
  });

  player.connect();
  state.sdkPlayer = player;
}

function applySdkPlaybackState(sdkState) {
  const current = sdkState.track_window.current_track;
  const repeatModes = ['off', 'context', 'track'];
  const normalizedTrack = {
    id: current.id,
    name: current.name,
    duration_ms: sdkState.duration,
    artists: current.artists.map((a) => ({ name: a.name })),
    album: {
      name: current.album.name,
      images: current.album.images || [],
    },
    external_urls: {
      spotify: `https://open.spotify.com/track/${current.id}`,
    },
  };

  state.activeDeviceId = state.sdkDeviceId;
  state.activeDeviceName = CONFIG.PLAYER_NAME;
  state.isPlaying = !sdkState.paused;
  state.durationMs = sdkState.duration || 0;
  state.lastProgressMs = sdkState.position || 0;
  state.lastSyncPerf = performance.now();
  state.shuffle = Boolean(sdkState.shuffle);
  state.repeat = repeatModes[sdkState.repeat_mode] || 'off';

  syncTrackChange(normalizedTrack);
  renderControls();
  updateDeviceMenuUI();
}

async function pollPlaybackState() {
  try {
    const data = await spotifyFetch('/me/player');

    if (!data || !data.item) {
      if (!state.sdkReady || state.activeDeviceId !== state.sdkDeviceId) {
        renderEmptyState(true);
      }
      return;
    }

    // Only handle music tracks (podcasts/episodes have no lyrics)
    if (data.currently_playing_type !== 'track') {
      return;
    }

    renderEmptyState(false);

    state.activeDeviceId = data.device?.id || null;
    state.activeDeviceName = data.device?.name || 'Spotify';
    state.isPlaying = Boolean(data.is_playing);
    state.durationMs = data.item.duration_ms || 0;

    if (!state.isDraggingProgress) {
      state.lastProgressMs = data.progress_ms || 0;
      state.lastSyncPerf = performance.now();
    }

    state.shuffle = Boolean(data.shuffle_state);
    state.repeat = data.repeat_state || 'off';

    if (!state.isDraggingVolume && typeof data.device?.volume_percent === 'number') {
      state.volume = data.device.volume_percent;
      if (state.volume > 0) state.lastNonZeroVolume = state.volume;
      renderVolume(state.volume);
    }

    syncTrackChange(data.item);
    renderControls();
    updateDeviceMenuUI();
  } catch (err) {
    if (err.isNetwork) {
      showToast('Connection lost. Retrying…');
    } else if (err.status !== 429 && err.status !== 401) {
      console.warn('Playback poll warning:', err.message);
    }
  }
}

function startPolling() {
  stopPolling();
  pollPlaybackState();
  state.pollTimer = window.setInterval(pollPlaybackState, CONFIG.POLL_INTERVAL_MS);
}

function stopPolling() {
  if (state.pollTimer) {
    clearInterval(state.pollTimer);
    state.pollTimer = null;
  }
}

function isUsingSdkDevice() {
  return Boolean(
    state.sdkPlayer &&
      state.sdkReady &&
      state.sdkDeviceId &&
      state.activeDeviceId === state.sdkDeviceId
  );
}

async function transferPlaybackToBrowser(play = true) {
  if (!state.sdkReady || !state.sdkDeviceId) {
    showToast('Browser player is not ready yet.');
    return false;
  }
  try {
    await spotifyFetch('/me/player', {
      method: 'PUT',
      body: JSON.stringify({
        device_ids: [state.sdkDeviceId],
        play,
      }),
    });
    state.activeDeviceId = state.sdkDeviceId;
    state.activeDeviceName = CONFIG.PLAYER_NAME;
    updateDeviceMenuUI();
    showToast(`Playing on ${CONFIG.PLAYER_NAME}`);
    setTimeout(pollPlaybackState, 400);
    return true;
  } catch (err) {
    handleControlError(err);
    return false;
  }
}

async function togglePlayPause() {
  try {
    if (isUsingSdkDevice()) {
      await state.sdkPlayer.togglePlay();
      return;
    }

    if (state.isPlaying) {
      await spotifyFetch('/me/player/pause', { method: 'PUT' });
      state.lastProgressMs = getInterpolatedProgressMs();
      state.lastSyncPerf = performance.now();
      state.isPlaying = false;
      renderControls();
    } else {
      // Transfer to browser SDK player when tapping play if SDK is ready and no active device
      if (state.sdkReady && state.sdkDeviceId && !state.activeDeviceId) {
        await transferPlaybackToBrowser(true);
        return;
      }
      const query = state.sdkReady && state.sdkDeviceId && !state.activeDeviceId
        ? `?device_id=${encodeURIComponent(state.sdkDeviceId)}`
        : '';
      await spotifyFetch(`/me/player/play${query}`, { method: 'PUT' });
      state.lastSyncPerf = performance.now();
      state.isPlaying = true;
      renderControls();
    }
  } catch (err) {
    if ((err.status === 404 || err.reason === 'NO_ACTIVE_DEVICE') && state.sdkReady) {
      await transferPlaybackToBrowser(true);
      return;
    }
    handleControlError(err);
  }
}

async function skipNext() {
  try {
    if (isUsingSdkDevice()) {
      await state.sdkPlayer.nextTrack();
    } else {
      await spotifyFetch('/me/player/next', { method: 'POST' });
    }
    setTimeout(pollPlaybackState, 350);