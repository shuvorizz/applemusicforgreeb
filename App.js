/* ==========================================================================
   1. CONFIG
   ========================================================================== */
const CONFIG = {
  // Replace with your Spotify App Client ID from https://developer.spotify.com/dashboard
  CLIENT_ID: 'a420977f69c24e9fa64a75dd412013b8',

  // Must match a Redirect URI added in your Spotify App settings
  REDIRECT_URI: window.location.origin + window.location.pathname.replace(/index\.html$/, ''),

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
  POLL_INTERVAL_MS: 2000,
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
  menuStudyBtn: document.getElementById('menu-study-btn'),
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
        const failure = new Error(`Refresh failed (${response.status})`);
        failure.status = response.status;
        throw failure;
      }

      const data = await response.json();
      saveTokens(data);
      return data.access_token;
    } catch (err) {
      console.error('Token refresh failed:', err);
      if (err.status === 400 || err.status === 401) logout('Spotify session expired. Please log in again.');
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
  if (state.polling || Date.now() < (state.holdUntil || 0)) return;
  state.polling = true;
  try {
    const data = await spotifyFetch('/me/player');
    if (Date.now() < (state.holdUntil || 0) || !hasStoredSession()) return;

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
  } finally {
    state.polling = false;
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
  } catch (err) {
    handleControlError(err);
  }
}

// Ignore polls briefly after an action so stale data can't undo it
const holdPolling = (ms = 900) => { state.holdUntil = Date.now() + ms; };

async function skipPrevious() {
  try {
    if (isUsingSdkDevice()) await state.sdkPlayer.previousTrack();
    else await spotifyFetch('/me/player/previous', { method: 'POST' });
    setTimeout(pollPlaybackState, 350);
  } catch (err) { handleControlError(err); }
}

async function playerPut(path) {
  holdPolling();
  try { await spotifyFetch(`/me/player/${path}`, { method: 'PUT' }); }
  catch (err) { state.holdUntil = 0; handleControlError(err); }
}

async function toggleShuffle() {
  state.shuffle = !state.shuffle;
  renderControls();
  await playerPut(`shuffle?state=${state.shuffle}`);
}

async function cycleRepeat() {
  state.repeat = { off: 'context', context: 'track', track: 'off' }[state.repeat];
  renderControls();
  await playerPut(`repeat?state=${state.repeat}`);
}

async function seekTo(ms) {
  const position = Math.round(Math.min(Math.max(ms, 0), state.durationMs));
  state.lastProgressMs = position;
  state.lastSyncPerf = performance.now();
  state.manualScrollUntil = 0;
  holdPolling();
  if (isUsingSdkDevice()) await state.sdkPlayer.seek(position);
  else await playerPut(`seek?position_ms=${position}`);
}

function setVolume(value) {
  state.volume = Math.round(Math.min(Math.max(value, 0), 100));
  if (state.volume > 0) state.lastNonZeroVolume = state.volume;
  renderVolume(state.volume);
  holdPolling(1200);
  clearTimeout(state.volumeSendTimer);
  state.volumeSendTimer = setTimeout(() => {
    if (isUsingSdkDevice()) state.sdkPlayer.setVolume(state.volume / 100);
    else playerPut(`volume?volume_percent=${state.volume}`);
  }, 200);
}

async function toggleSaved() {
  if (!state.trackId) return;
  const id = state.trackId;
  const next = !state.isSaved;
  try {
    await spotifyFetch(`/me/library?uris=spotify:track:${id}`, { method: next ? 'PUT' : 'DELETE' });
    if (state.trackId === id) renderSaved(next);
    showToast(next ? 'Added to Liked Songs' : 'Removed from Liked Songs');
  } catch (err) { handleControlError(err); }
}

async function checkSaved(id) {
  try {
    const result = await spotifyFetch(`/me/library/contains?uris=spotify:track:${id}`);
    if (state.trackId === id) renderSaved(Boolean(result?.[0]));
  } catch (err) { console.warn('Saved check failed:', err.message); }
}

function handleControlError(err) {
  if (err.status === 429) return;
  if (err.reason === 'PREMIUM_REQUIRED') showToast('Spotify Premium is required for this control.');
  else if (err.reason === 'NO_ACTIVE_DEVICE') showToast('No active device. Start playing in Spotify first.');
  else showToast(err.message || 'Something went wrong.');
}

/* ===== 6. RENDERING ===== */
// SVG elements have no .hidden property, so set the attribute
const show = (el, visible) => el.toggleAttribute('hidden', !visible);

function syncTrackChange(track) {
  const artists = (track.artists || []).map((a) => a.name).join(', ');
  // Keyed by name: the SDK and Web API can report different IDs for one song
  const key = `${track.name}|${artists}|${track.album?.name}`;
  if (state.track === key) return;
  state.track = key;
  state.trackId = track.id;

  dom.trackTitle.textContent = track.name;
  dom.trackSubtitle.textContent = `${artists} — ${track.album?.name || ''}`;
  document.title = `${track.name} · ${artists}`;
  dom.menuOpenSpotify.href = track.external_urls?.spotify || '#';

  const art = [...(track.album?.images || [])].sort((a, b) => (b.width || 0) - (a.width || 0))[0]?.url;
  if (art && art !== state.lastArtworkUrl) {
    state.lastArtworkUrl = art;
    dom.albumArt.src = art;
    dom.favicon.type = 'image/jpeg';
    dom.favicon.href = art;
    updateBackground(art);
  }
  renderSaved(false);
  if (track.id) checkSaved(track.id);
  loadLyrics(key, track);
}

function renderSaved(saved) {
  state.isSaved = saved;
  dom.favoriteBtn.classList.toggle('is-saved', saved);
  dom.favoriteBtn.setAttribute('aria-pressed', String(saved));
  show(dom.starOutline, !saved);
  show(dom.starFilled, saved);
}

function renderControls() {
  show(dom.iconPlay, !state.isPlaying);
  show(dom.iconPause, state.isPlaying);
  dom.playPauseBtn.setAttribute('aria-label', state.isPlaying ? 'Pause' : 'Play');
  for (const [btn, on] of [[dom.shuffleBtn, state.shuffle], [dom.repeatBtn, state.repeat !== 'off']]) {
    btn.classList.toggle('is-active', on);
    btn.setAttribute('aria-pressed', String(on));
  }
  show(dom.repeatOneBadge, state.repeat === 'track');
}

function renderSlider(bar, fill, thumb, pct) {
  fill.style.width = `${pct}%`;
  thumb.style.left = `${pct}%`;
  bar.setAttribute('aria-valuenow', String(Math.round(pct)));
}

const renderVolume = (v) => renderSlider(dom.volumeBar, dom.volumeFill, dom.volumeThumb, v);

function updateDeviceMenuUI() {
  dom.deviceStatus.textContent = `Device: ${state.activeDeviceName || '—'}`;
  show(dom.menuTransferBtn, state.sdkReady && !isUsingSdkDevice());
  show(dom.emptyTransferBtn, state.sdkReady);
}

function renderEmptyState(empty) {
  show(dom.emptyState, empty);
  show(dom.playerLayout, !empty);
  show(dom.lyricsToggleBtn, !empty);
  if (empty) {
    state.isPlaying = false;
    state.activeDeviceId = null;
    document.title = 'Spotify Lyrics Player';
    updateDeviceMenuUI();
  }
}

function showToast(message) {
  clearTimeout(state.toastTimer);
  dom.toast.textContent = message;
  dom.toast.hidden = false;
  state.toastTimer = setTimeout(() => { dom.toast.hidden = true; }, 3500);
}

function updateBackground(url) {
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.onload = () => {
    if (url !== state.lastArtworkUrl) return;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 2;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, 2, 2);
    const data = ctx.getImageData(0, 0, 2, 2).data;
    const nextName = state.activeBgLayer === 'a' ? 'b' : 'a';
    const next = nextName === 'a' ? dom.bgLayerA : dom.bgLayerB;
    const prev = nextName === 'a' ? dom.bgLayerB : dom.bgLayerA;
    for (let i = 0; i < 4; i++) {
      next.style.setProperty(`--c${i + 1}`, `rgb(${data[i * 4]}, ${data[i * 4 + 1]}, ${data[i * 4 + 2]})`);
    }
    next.classList.add('is-visible');
    prev.classList.remove('is-visible');
    state.activeBgLayer = nextName;
  };
  img.src = url;
}

/* ===== 7. LYRICS (LRCLIB) ===== */
async function fetchLyrics(track) {
  const artist = track.artists?.[0]?.name || '';
  const seconds = Math.round(track.duration_ms / 1000);
  const query = new URLSearchParams({ track_name: track.name, artist_name: artist });
  const exact = await fetch(`https://lrclib.net/api/get?${query}&duration=${seconds}`);
  let found = exact.ok ? await exact.json() : null;
  if (!found?.syncedLyrics) {
    const search = await fetch(`https://lrclib.net/api/search?${query}`);
    const matches = search.ok ? await search.json() : [];
    found = matches.find((m) => m.syncedLyrics && Math.abs(m.duration - seconds) <= 3) || found || matches[0];
  }
  return found || {};
}

function parseLrc(text) {
  const lines = [];
  for (const raw of text.split('\n')) {
    const stamps = [...raw.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)];
    const words = raw.replace(/\[[^\]]*\]/g, '').trim();
    for (const [, m, s] of stamps) {
      lines.push({ time: (Number(m) * 60 + Number(s)) * 1000, text: words });
    }
  }
  return lines.sort((a, b) => a.time - b.time);
}

async function loadLyrics(key, track) {
  renderLyrics('loading');
  try {
    if (!state.lyricsCache.has(key)) state.lyricsCache.set(key, await fetchLyrics(track));
    if (state.track !== key) return; // song changed while loading
    const data = state.lyricsCache.get(key);
    if (data.syncedLyrics) renderLyrics('synced', parseLrc(data.syncedLyrics));
    else if (data.plainLyrics) renderLyrics('plain', data.plainLyrics.split('\n').map((text) => ({ text })));
    else renderLyrics('none', [], data.instrumental ? 'Instrumental track' : 'No lyrics found for this song');
  } catch {
    if (state.track === key) renderLyrics('none', [], 'Couldn’t load lyrics');
  }
}

function renderLyrics(mode, lines = [], message = 'Loading lyrics…') {
  state.lyricsMode = mode;
  state.lyrics = lines;
  state.activeLyricIndex = -1;
  state.manualScrollUntil = 0;
  dom.lyricsScroll.scrollTop = 0;
  dom.lyricsContent.replaceChildren();
  if (!lines.length) {
    const p = document.createElement('p');
    p.className = 'lyrics-message';
    p.textContent = message;
    dom.lyricsContent.append(p);
    return;
  }
  for (const line of lines) {
    const el = document.createElement(mode === 'synced' ? 'button' : 'p');
    el.className = `lyric-line${mode === 'plain' ? ' is-plain' : ''}`;
    if (line.text || mode === 'plain') el.textContent = line.text || '\u00a0';
    else el.innerHTML = '<span class="lyric-instrumental"><span class="lyric-dot"></span><span class="lyric-dot"></span><span class="lyric-dot"></span></span>';
    if (mode === 'synced') el.addEventListener('click', () => seekTo(line.time));
    dom.lyricsContent.append(el);
  }
}

function highlightLyric(progress) {
  if (state.lyricsMode !== 'synced') return;
  let index = -1;
  while (index + 1 < state.lyrics.length && state.lyrics[index + 1].time <= progress + 150) index++;
  const changed = index !== state.activeLyricIndex;
  state.activeLyricIndex = index;
  const lines = dom.lyricsContent.children;
  if (changed) {
    [...lines].forEach((el, i) => {
      const d = Math.abs(i - Math.max(index, 0));
      el.classList.toggle('is-active', i === index);
      el.dataset.distance = d > 3 ? 'far' : d;
    });
  }
  // Scroll on a new line, or once a manual scroll pause has expired
  const resume = state.manualScrollUntil && Date.now() >= state.manualScrollUntil;
  if ((!changed && !resume) || Date.now() < state.manualScrollUntil || !state.lyricsVisible) return;
  state.manualScrollUntil = 0;
  const el = lines[Math.max(index, 0)];
  const box = dom.lyricsScroll.getBoundingClientRect();
  const rect = el.getBoundingClientRect();
  dom.lyricsScroll.scrollTo({
    top: dom.lyricsScroll.scrollTop + rect.top - box.top - box.height * 0.4 + rect.height / 2,
    behavior: prefersReducedMotion() ? 'auto' : 'smooth',
  });
}

/* ===== 8. PROGRESS LOOP ===== */
function getInterpolatedProgressMs() {
  const elapsed = state.isPlaying ? performance.now() - state.lastSyncPerf : 0;
  return Math.min(state.lastProgressMs + elapsed, state.durationMs);
}

const formatTime = (ms) => {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

function tick() {
  if (!dom.playerView.hidden) {
    const progress = state.isDraggingProgress ? state.dragProgressMs : getInterpolatedProgressMs();
    const pct = state.durationMs ? (progress / state.durationMs) * 100 : 0;
    renderSlider(dom.progressBar, dom.progressFill, dom.progressThumb, pct);
    dom.timeElapsed.textContent = formatTime(progress);
    dom.timeRemaining.textContent = `-${formatTime(state.durationMs - progress)}`;
    highlightLyric(getInterpolatedProgressMs());
  }
  requestAnimationFrame(tick);
}

/* ===== 9. EVENTS & INIT ===== */
function bindSlider(bar, flag, onMove, onEnd) {
  const ratio = (e) => {
    const r = bar.getBoundingClientRect();
    return Math.min(Math.max((e.clientX - r.left) / r.width, 0), 1);
  };
  bar.addEventListener('pointerdown', (e) => {
    bar.setPointerCapture(e.pointerId);
    state[flag] = true;
    bar.classList.add('is-dragging');
    onMove(ratio(e));
  });
  bar.addEventListener('pointermove', (e) => { if (state[flag]) onMove(ratio(e)); });
  const end = () => {
    if (!state[flag]) return;
    state[flag] = false;
    bar.classList.remove('is-dragging');
    onEnd?.();
  };
  bar.addEventListener('pointerup', end);
  bar.addEventListener('pointercancel', end);
}

function toggleLyrics() {
  state.lyricsVisible = !state.lyricsVisible;
  state.activeLyricIndex = -1;
  dom.playerLayout.classList.toggle('lyrics-hidden', !state.lyricsVisible);
  dom.lyricsToggleBtn.classList.toggle('is-active', state.lyricsVisible);
  dom.lyricsToggleBtn.setAttribute('aria-pressed', String(state.lyricsVisible));
}

function setMenu(open) {
  show(dom.moreMenu, open);
  dom.moreBtn.setAttribute('aria-expanded', String(open));
}

function bindEvents() {
  const on = (el, fn) => el.addEventListener('click', fn);
  on(dom.loginBtn, startSpotifyLogin);
  on(dom.playPauseBtn, () => { state.sdkPlayer?.activateElement?.(); togglePlayPause(); });
  on(dom.prevBtn, skipPrevious);
  on(dom.nextBtn, skipNext);
  on(dom.shuffleBtn, toggleShuffle);
  on(dom.repeatBtn, cycleRepeat);
  on(dom.favoriteBtn, toggleSaved);
  on(dom.volumeMuteBtn, () => setVolume(state.volume ? 0 : state.lastNonZeroVolume));
  on(dom.volumeMaxBtn, () => setVolume(100));
  on(dom.lyricsToggleBtn, toggleLyrics);
  for (const btn of [dom.menuTransferBtn, dom.emptyTransferBtn]) {
    on(btn, () => { state.sdkPlayer?.activateElement?.(); setMenu(false); transferPlaybackToBrowser(true); });
  }
  for (const btn of [dom.menuLogoutBtn, dom.emptyLogoutBtn]) on(btn, () => { setMenu(false); logout(); });
  on(dom.moreBtn, () => setMenu(dom.moreMenu.hidden));
  on(document, (e) => { if (!e.target.closest('.more-menu-wrap')) setMenu(false); });

  bindSlider(dom.progressBar, 'isDraggingProgress',
    (r) => { state.dragProgressMs = r * state.durationMs; },
    () => seekTo(state.dragProgressMs));
  bindSlider(dom.volumeBar, 'isDraggingVolume', (r) => setVolume(r * 100));

  for (const type of ['wheel', 'touchstart', 'touchmove']) {
    dom.lyricsScroll.addEventListener(type, () => {
      state.manualScrollUntil = Date.now() + CONFIG.MANUAL_SCROLL_PAUSE_MS;
    }, { passive: true });
  }

  document.addEventListener('keydown', (e) => {
    if (dom.playerView.hidden || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target.closest('input, textarea, dialog[open]')) return;
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (e.key === 'Escape') setMenu(false);
    else if (e.code === 'Space' && !e.target.closest('button, a')) { e.preventDefault(); togglePlayPause(); }
    else if (e.key.toLowerCase() === 'l') toggleLyrics();
    else if (step && e.target === dom.progressBar) seekTo(getInterpolatedProgressMs() + step * 5000);
    else if (step && e.target === dom.volumeBar) setVolume(state.volume + step * 5);
  });
}

async function init() {
  bindEvents();
  renderVolume(state.volume);
  await handleOAuthCallback();
  if (!hasStoredSession()) return;
  dom.loginView.hidden = true;
  dom.playerView.hidden = false;
  renderEmptyState(true);
  startPolling();
  initWebPlaybackSDK();
  requestAnimationFrame(tick);
}

init();

/* Full screen button (shown on phones by CSS) */
{
  const btn = document.getElementById('fullscreen-btn');
  const root = document.documentElement;
  const current = () => document.fullscreenElement || document.webkitFullscreenElement;

  btn.addEventListener('click', async () => {
    const enter = root.requestFullscreen || root.webkitRequestFullscreen;
    const exit = document.exitFullscreen || document.webkitExitFullscreen;
    try {
      if (current()) await exit.call(document);
      else if (enter) await enter.call(root);
      else showToast('Use Share → Add to Home Screen for full screen');
    } catch {
      showToast('Full screen isn’t available in this browser');
    }
  });

  const sync = () => {
    const on = Boolean(current());
    btn.classList.toggle('is-full', on);
    btn.setAttribute('aria-label', on ? 'Exit full screen' : 'Enter full screen');
  };
  document.addEventListener('fullscreenchange', sync);
  document.addEventListener('webkitfullscreenchange', sync);
}

/* Clock and date pill */
{
  const tickClock = () => {
    const now = new Date();
    const set = (id, options) => {
      document.getElementById(id).textContent = now.toLocaleString('en-US', options);
    };
    set('clock-time', { hour: '2-digit', minute: '2-digit' });
    set('clock-date', { month: 'short', day: 'numeric', year: 'numeric' });
    set('clock-day', { weekday: 'short' });
  };
  tickClock();
  setInterval(tickClock, 1000);
}

/* Big clock and New Delhi weather on the empty screen */
{
  const set = (id, text) => { document.getElementById(id).textContent = text; };

  // Flip clock: animate only the card whose value changed
  const clock = document.getElementById('big-time');
  clock.innerHTML = '<span class="flip-card"></span><span class="flip-card"></span><small></small>';
  const cards = clock.querySelectorAll('.flip-card');
  const flip = (values, period) => {
    values.forEach((value, i) => {
      const card = cards[i];
      if (card.textContent === value) return;
      card.textContent = value;
      card.classList.remove('is-flipping');
      void card.offsetWidth; // restart the animation
      card.classList.add('is-flipping');
    });
    clock.querySelector('small').textContent = period;
  };

  const tickBig = () => {
    const now = new Date();
    const [time, period] = now
      .toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true })
      .split(/\s/);
    flip(time.split(':'), period);
    set('big-date', now.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }));
  };

  // WMO weather code -> [icon, label]
  const describe = (code, isDay) => {
    if (code === 0) return isDay ? ['☀️', 'Sunny'] : ['🌙', 'Clear'];
    if (code <= 2) return [isDay ? '⛅' : '☁️', 'Partly cloudy'];
    if (code === 3) return ['☁️', 'Cloudy'];
    if (code === 45 || code === 48) return ['🌫️', 'Fog'];
    if (code >= 95) return ['⛈️', 'Thunderstorm'];
    if ((code >= 71 && code <= 77) || code === 85 || code === 86) return ['❄️', 'Snow'];
    if (code <= 57) return ['🌦️', 'Drizzle'];
    return ['🌧️', 'Rain'];
  };

  const url = 'https://api.open-meteo.com/v1/forecast?latitude=28.6139&longitude=77.2090' +
    '&current=temperature_2m,weather_code,is_day';

  const loadWeather = async () => {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(res.status);
      const { current } = await res.json();
      const [icon, label] = describe(current.weather_code, current.is_day);
      set('weather-icon', icon);
      set('weather-temp', `${Math.round(current.temperature_2m)}°C`);
      set('weather-text', label);
    } catch {
      set('weather-text', 'Weather unavailable');
    }
  };

  tickBig();
  loadWeather();
  setInterval(tickBig, 1000);
  setInterval(loadWeather, 10 * 60 * 1000);
}

/* New Delhi air quality */
{
  const url = 'https://air-quality-api.open-meteo.com/v1/air-quality' +
    '?latitude=28.6139&longitude=77.2090&current=us_aqi,pm2_5';
  const levels = [
    [50, 'Good', '#3ddc84'], [100, 'Moderate', '#ffd84a'],
    [150, 'Unhealthy for sensitive', '#ff9f43'], [200, 'Unhealthy', '#ff5c5c'],
    [300, 'Very unhealthy', '#b46cff'], [Infinity, 'Hazardous', '#c0395a'],
  ];
  const box = document.getElementById('aqi');
  const text = document.getElementById('aqi-text');

  const load = async () => {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(res.status);
      const { current } = await res.json();
      if (current.us_aqi == null) throw new Error('No data');
      const aqi = Math.round(current.us_aqi);
      const [, label, color] = levels.find(([max]) => aqi <= max);
      box.style.setProperty('--aqi', color);
      text.textContent = `AQI ${aqi} · ${label} · PM2.5 ${Math.round(current.pm2_5)}`;
    } catch {
      box.style.removeProperty('--aqi');
      text.textContent = 'AQI unavailable';
    }
  };
  load();
  setInterval(load, 10 * 60 * 1000);
}

/* ==========================================================================
   10. STUDY TIME COUNTER INTEGRATION (Firebase Auth + Live Firestore Sync)
   ========================================================================== */
{
  const STUDY_FIREBASE_CONFIG = {
    apiKey: 'AIzaSyD-WiWBin8ELS-KsUm8wV9EYCRJAAi-lMc',
    authDomain: 'study-counter-4d8d9.firebaseapp.com',
    projectId: 'study-counter-4d8d9',
    appId: '1:959753688449:web:b2560237825825b185c480',
  };
  const FIREBASE_SDK_BASE = 'https://www.gstatic.com/firebasejs/10.12.2/';
  const CACHE_KEY = 'slp_study_summary_v1';

  const studyState = {
    user: null,
    sessions: [],
    dailyGoalMinutes: 240,
    unsubs: [],
    fbAuth: null,
    fbDb: null,
    sdkReady: false,
    lastDateKey: '',
  };

  const sdom = {
    dialog: document.getElementById('study-auth-dialog'),
    dialogClose: document.getElementById('study-dialog-close'),
    loginForm: document.getElementById('study-login-form'),
    emailInput: document.getElementById('study-email-input'),
    passwordInput: document.getElementById('study-password-input'),
    authMsg: document.getElementById('study-auth-message'),
    signinSubmit: document.getElementById('study-signin-submit'),
    profileBox: document.getElementById('study-account-profile'),
    profileName: document.getElementById('study-profile-name'),
    profileEmail: document.getElementById('study-profile-email'),
    profileSync: document.getElementById('study-profile-sync'),
    dialogToday: document.getElementById('study-dialog-today'),
    dialogWeek: document.getElementById('study-dialog-week'),
    signoutBtn: document.getElementById('study-signout-btn'),

    cardAccountBtn: document.getElementById('study-card-account-btn'),
    cardSigninBtn: document.getElementById('study-card-signin-btn'),
    syncDot: document.getElementById('study-sync-dot'),
    syncLabel: document.getElementById('study-sync-label'),
    cardLoggedOut: document.getElementById('study-card-logged-out'),
    cardStats: document.getElementById('study-card-stats'),
    todayVal: document.getElementById('study-today-val'),
    goalVal: document.getElementById('study-goal-val'),
    goalFill: document.getElementById('study-goal-fill'),
    goalPct: document.getElementById('study-goal-pct'),
    goalRem: document.getElementById('study-goal-rem'),
    weekVal: document.getElementById('study-week-val'),
    yesterdayVal: document.getElementById('study-yesterday-val'),
    cardFooter: document.getElementById('study-card-footer'),

    pillBtn: document.getElementById('pill-study-btn'),
    pillTime: document.getElementById('pill-study-time'),
    pillLabel: document.getElementById('pill-study-label'),
  };

  const pad2 = (n) => String(n).padStart(2, '0');

  function getLocalDateKey(dateOrMs) {
    const d = dateOrMs instanceof Date ? dateOrMs : new Date(dateOrMs);
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  }

  function shiftLocalDateKey(dateKey, deltaDays) {
    const [y, m, day] = dateKey.split('-').map(Number);
    const d = new Date(y, m - 1, day + deltaDays);
    return getLocalDateKey(d);
  }

  function getMondayOfWeekDate(ms) {
    const d = new Date(ms);
    const offset = (d.getDay() + 6) % 7; // Monday = 0
    return new Date(d.getFullYear(), d.getMonth(), d.getDate() - offset);
  }

  function formatStudyDuration(ms) {
    const totalSec = Math.max(0, Math.floor(ms / 1000));
    if (totalSec === 0) return '0m';
    const hrs = Math.floor(totalSec / 3600);
    const mins = Math.floor((totalSec % 3600) / 60);
    const secs = totalSec % 60;
    if (hrs > 0) return mins > 0 ? `${hrs}h ${mins}m` : `${hrs}h`;
    if (mins > 0) return `${mins}m`;
    return `${secs}s`;
  }

  function formatGoalBadge(minutes) {
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    return m > 0 ? `${h}h ${m}m` : `${h}h`;
  }

  function computeStudySummary() {
    const now = Date.now();
    const todayKey = getLocalDateKey(now);
    const yesterdayKey = shiftLocalDateKey(todayKey, -1);
    const monday = getMondayOfWeekDate(now);
    const weekKeys = new Set();
    for (let i = 0; i < 7; i++) {
      weekKeys.add(getLocalDateKey(new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i)));
    }

    let todayMs = 0;
    let yesterdayMs = 0;
    let weekMs = 0;
    let todayCount = 0;

    for (const s of studyState.sessions) {
      if (!s || s.deleted === true) continue;
      const dur = Number(s.durationMs) || (Number(s.endMs) - Number(s.startMs));
      if (!Number.isFinite(dur) || dur < 1000) continue;
      const dk = typeof s.dateKey === 'string' && s.dateKey ? s.dateKey : getLocalDateKey(s.startMs);
      if (dk === todayKey) {
        todayMs += dur;
        todayCount += 1;
      }
      if (dk === yesterdayKey) yesterdayMs += dur;
      if (weekKeys.has(dk)) weekMs += dur;
    }

    studyState.lastDateKey = todayKey;
    return {
      todayKey,
      todayMs,
      yesterdayMs,
      weekMs,
      todayCount,
      dailyGoalMinutes: studyState.dailyGoalMinutes,
    };
  }

  function applyStudySummaryUI(summary, signedIn) {
    sdom.syncDot.classList.toggle('is-synced', signedIn);
    sdom.syncLabel.textContent = signedIn ? 'Synced' : 'Sign in';
    sdom.cardLoggedOut.hidden = signedIn;
    sdom.cardStats.hidden = !signedIn;
    sdom.loginForm.hidden = signedIn;
    sdom.profileBox.hidden = !signedIn;

    if (!signedIn) {
      sdom.pillTime.textContent = 'Sign in';
      sdom.pillLabel.textContent = 'Study';
      return;
    }

    const goalMs = Math.max(60000, (summary.dailyGoalMinutes || 240) * 60000);
    const pctRaw = Math.round((summary.todayMs / goalMs) * 100);
    const pctBar = Math.min(100, pctRaw);
    const remMs = Math.max(0, goalMs - summary.todayMs);
    const todayText = formatStudyDuration(summary.todayMs);
    const weekText = formatStudyDuration(summary.weekMs);

    // Standby card
    sdom.todayVal.textContent = todayText;
    sdom.goalVal.textContent = formatGoalBadge(summary.dailyGoalMinutes || 240);
    sdom.goalFill.style.width = `${pctBar}%`;
    sdom.goalPct.textContent = `${pctRaw}%`;
    sdom.goalRem.textContent = remMs === 0 ? 'Goal reached!' : `${formatStudyDuration(remMs)} left`;
    sdom.weekVal.textContent = weekText;
    sdom.yesterdayVal.textContent = formatStudyDuration(summary.yesterdayMs);
    sdom.cardFooter.textContent =
      summary.todayCount === 1 ? '1 session today' : `${summary.todayCount} sessions today`;

    // Music mode pill
    sdom.pillTime.textContent = todayText;
    sdom.pillLabel.textContent = `${pctRaw}% goal`;

    // Profile dialog
    sdom.dialogToday.textContent = todayText;
    sdom.dialogWeek.textContent = weekText;
    if (studyState.user) {
      sdom.profileName.textContent = studyState.user.displayName || 'Study Counter';
      sdom.profileEmail.textContent = studyState.user.email || '';
    }
  }

  function renderStudyUI() {
    if (!studyState.user) {
      applyStudySummaryUI(null, false);
      return;
    }
    const summary = computeStudySummary();
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify(summary));
    } catch {}
    applyStudySummaryUI(summary, true);
  }

  function loadScriptOnce(src) {
    return new Promise((resolve, reject) => {
      const existing = document.querySelector(`script[src="${src}"]`);
      if (existing) {
        if (existing.dataset.loaded === '1') return resolve();
        existing.addEventListener('load', resolve, { once: true });
        existing.addEventListener('error', reject, { once: true });
        return;
      }
      const script = document.createElement('script');
      script.src = src;
      script.async = false;
      script.onload = () => { script.dataset.loaded = '1'; resolve(); };
      script.onerror = reject;
      document.head.appendChild(script);
    });
  }

  async function initStudyFirebase() {
    if (studyState.sdkReady && studyState.fbAuth && studyState.fbDb) return true;
    try {
      await loadScriptOnce(`${FIREBASE_SDK_BASE}firebase-app-compat.js`);
      await loadScriptOnce(`${FIREBASE_SDK_BASE}firebase-auth-compat.js`);
      await loadScriptOnce(`${FIREBASE_SDK_BASE}firebase-firestore-compat.js`);
      if (!window.firebase) return false;
      const app = window.firebase.apps.length
        ? window.firebase.app()
        : window.firebase.initializeApp(STUDY_FIREBASE_CONFIG);
      studyState.fbAuth = window.firebase.auth(app);
      studyState.fbDb = window.firebase.firestore(app);
      studyState.sdkReady = true;
      studyState.fbAuth.onAuthStateChanged(onStudyAuthChange);
      return true;
    } catch (err) {
      console.warn('Study Counter Firebase load failed:', err);
      return false;
    }
  }

  function detachStudyListeners() {
    studyState.unsubs.forEach((fn) => { try { fn(); } catch {} });
    studyState.unsubs = [];
  }

  function onStudyAuthChange(user) {
    detachStudyListeners();
    studyState.user = user || null;

    if (!user) {
      studyState.sessions = [];
      try { localStorage.removeItem(CACHE_KEY); } catch {}
      renderStudyUI();
      return;
    }

    renderStudyUI();
    const userRef = studyState.fbDb.collection('users').doc(user.uid);

    const unsubSessions = userRef.collection('sessions').onSnapshot(
      (snap) => {
        const list = [];
        snap.forEach((doc) => {
          const data = doc.data();
          if (data && data.deleted !== true) list.push(data);
        });
        studyState.sessions = list;
        sdom.profileSync.textContent = `Synced at ${new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })}`;
        renderStudyUI();
      },
      (err) => {
        console.warn('Study sessions sync error:', err);
        sdom.profileSync.textContent = 'Sync paused (offline or permission error)';
      }
    );

    const unsubSettings = userRef.collection('meta').doc('settings').onSnapshot(
      (doc) => {
        if (!doc.exists) return;
        const g = Number(doc.data()?.dailyGoalMinutes);
        if (Number.isFinite(g) && g >= 15 && g <= 1080) {
          studyState.dailyGoalMinutes = Math.round(g);
          renderStudyUI();
        }
      },
      () => {}
    );

    studyState.unsubs.push(unsubSessions, unsubSettings);
  }

  function openStudyDialog() {
    sdom.authMsg.hidden = true;
    sdom.authMsg.textContent = '';
    if (!sdom.dialog.open) sdom.dialog.showModal();
  }

  function friendlyStudyAuthError(err) {
    const code = err?.code || '';
    if (code === 'auth/invalid-email') return 'Please enter a valid email address.';
    if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
      return 'Incorrect email or password.';
    }
    if (code === 'auth/too-many-requests') return 'Too many attempts. Please wait a moment.';
    if (code === 'auth/network-request-failed') return 'No internet connection.';
    return err?.message || 'Sign in failed.';
  }

  // Wire UI triggers
  [sdom.cardAccountBtn, sdom.cardSigninBtn, sdom.pillBtn].forEach((btn) => {
    btn?.addEventListener('click', openStudyDialog);
  });
  dom.menuStudyBtn?.addEventListener('click', () => {
    setMenu(false);
    openStudyDialog();
  });
  sdom.dialogClose?.addEventListener('click', () => sdom.dialog.close());
  sdom.dialog?.addEventListener('click', (e) => {
    if (e.target === sdom.dialog) sdom.dialog.close();
  });

  sdom.loginForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    sdom.authMsg.hidden = true;
    const email = sdom.emailInput.value.trim();
    const password = sdom.passwordInput.value;
    if (!email || !password) return;

    sdom.signinSubmit.disabled = true;
    sdom.signinSubmit.textContent = 'Signing in…';
    try {
      const ok = await initStudyFirebase();
      if (!ok || !studyState.fbAuth) throw new Error('Could not connect to Firebase.');
      await studyState.fbAuth.signInWithEmailAndPassword(email, password);
      sdom.passwordInput.value = '';
      sdom.dialog.close();
      showToast('Study Time Counter synced!');
    } catch (err) {
      sdom.authMsg.textContent = friendlyStudyAuthError(err);
      sdom.authMsg.hidden = false;
    } finally {
      sdom.signinSubmit.disabled = false;
      sdom.signinSubmit.textContent = 'Sign In & Sync';
    }
  });

  sdom.signoutBtn?.addEventListener('click', async () => {
    if (!studyState.fbAuth) return;
    try {
      await studyState.fbAuth.signOut();
      sdom.dialog.close();
      showToast('Study Counter disconnected.');
    } catch {
      showToast('Could not sign out.');
    }
  });

  // Show cached summary immediately if available from same day while Firebase boots
  try {
    const cached = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null');
    if (cached && cached.todayKey === getLocalDateKey(Date.now())) {
      applyStudySummaryUI(cached, true);
    }
  } catch {}

  // Refresh midnight rollover while left open in standby
  setInterval(() => {
    if (studyState.user && studyState.lastDateKey && studyState.lastDateKey !== getLocalDateKey(Date.now())) {
      renderStudyUI();
    }
  }, 60_000);

  initStudyFirebase();
}