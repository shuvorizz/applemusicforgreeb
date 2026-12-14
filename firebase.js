import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js';
import {
  getAuth, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword,
  updateProfile, signInWithPopup, GoogleAuthProvider, sendPasswordResetEmail, signOut
} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js';
import {
  getFirestore, doc, getDoc, setDoc, serverTimestamp
} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js';

// Web config (safe to publish; data is protected by firestore.rules)
const firebaseConfig = {
  apiKey: 'AIzaSyAGmeyKdwWu8OsVNbpNM0d7THdUtyAfOJM',
  authDomain: 'applemusicforgreeb.firebaseapp.com',
  projectId: 'applemusicforgreeb',
  storageBucket: 'applemusicforgreeb.firebasestorage.app',
  messagingSenderId: '215359367928',
  appId: '1:215359367928:web:df36cac509ddd79618a90d'
};

const $ = (id) => document.getElementById(id);
const dialog = $('account-dialog');
const say = (text) => { $('account-message').textContent = text; };

$('account-btn').onclick = () => { say(''); dialog.showModal(); };
$('account-close').onclick = () => dialog.close();
// Stop the player's keyboard shortcuts while typing
dialog.addEventListener('keydown', (e) => e.stopPropagation());

if (firebaseConfig.apiKey.startsWith('PASTE')) {
  $('account-form').onsubmit = (e) => { e.preventDefault(); say('Add your Firebase config in firebase.js first.'); };
} else {
  start();
}

function start() {
  const app = initializeApp(firebaseConfig);
  const auth = getAuth(app);
  const db = getFirestore(app);
  let creating = false;
  let ready = false;

  const run = async (task) => {
    say('Please wait…');
    try { await task(); say(''); }
    catch (err) { say(err.code ? err.code.split('/')[1].replaceAll('-', ' ') : err.message); }
  };
  const save = (data) => {
    const user = auth.currentUser;
    if (user) setDoc(doc(db, 'users', user.uid), data, { merge: true }).catch(() => say('Could not save your data.'));
  };

  $('account-switch').onclick = () => {
    creating = !creating;
    $('account-name').hidden = !creating;
    $('account-title').textContent = $('account-submit').textContent = creating ? 'Create account' : 'Sign in';
    $('account-switch').textContent = creating ? 'Have an account? Sign in' : 'New here? Create an account';
    say('');
  };

  $('account-form').onsubmit = (e) => {
    e.preventDefault();
    const email = $('account-email').value.trim();
    const password = $('account-password').value;
    const name = $('account-name').value.trim();
    run(async () => {
      if (!creating) return signInWithEmailAndPassword(auth, email, password);
      const { user } = await createUserWithEmailAndPassword(auth, email, password);
      if (name) {
        await updateProfile(user, { displayName: name });
        save({ name });
        $('account-btn').textContent = name;
      }
    });
  };

  $('account-google').onclick = () => run(() => signInWithPopup(auth, new GoogleAuthProvider()));
  $('account-reset').onclick = () => run(async () => {
    await sendPasswordResetEmail(auth, $('account-email').value.trim());
    setTimeout(() => say('Check your email for a reset link.'));
  });
  $('account-signout').onclick = () => run(() => signOut(auth));

  onAuthStateChanged(auth, async (user) => {
    ready = false;
    $('account-form').hidden = Boolean(user);
    $('account-profile').hidden = !user;
    $('account-btn').textContent = user ? (user.displayName || user.email.split('@')[0]) : 'Sign in';
    $('account-title').textContent = user ? 'Your account' : 'Sign in';
    $('account-song').textContent = '';
    $('account-form').reset();
    if (!user) return;

    try {
      const snap = await getDoc(doc(db, 'users', user.uid));
      const data = snap.data() || {};
      $('account-who').textContent = user.email;
      if (data.lastSong) $('account-song').textContent = `Last song: ${data.lastSong}`;
      const toggle = $('lyrics-toggle-btn');
      if (typeof data.showLyrics === 'boolean' && String(data.showLyrics) !== toggle.getAttribute('aria-pressed')) {
        toggle.click();
      }
      save({
        email: user.email,
        ...(user.displayName && { name: user.displayName }),
        ...(!data.createdAt && { createdAt: serverTimestamp() }),
        lastSeen: serverTimestamp()
      });
      ready = true;
    } catch {
      say('Signed in, but your data could not load. Check Firestore rules.');
    }
  });

  // Save the lyrics preference and the last song played
  new MutationObserver(() => {
    if (ready) save({ showLyrics: $('lyrics-toggle-btn').getAttribute('aria-pressed') === 'true' });
  }).observe($('lyrics-toggle-btn'), { attributes: true, attributeFilter: ['aria-pressed'] });

  let last = '';
  new MutationObserver(() => {
    const title = $('track-title').textContent;
    if (!ready || title === '—' || title === last) return;
    last = title;
    save({ lastSong: title });
    $('account-song').textContent = `Last song: ${title}`;
  }).observe($('track-title'), { childList: true, characterData: true, subtree: true });
}
