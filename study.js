// Study time from the "Study Counter" Firebase project (read only)
import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js';
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, signOut }
  from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js';
import { getFirestore, collection, doc, query, where, onSnapshot }
  from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js';

const app = initializeApp({
  apiKey: 'AIzaSyD-WiWBin8ELS-KsUm8wV9EYCRJAAi-lMc',
  authDomain: 'study-counter-4d8d9.firebaseapp.com',
  projectId: 'study-counter-4d8d9',
  appId: '1:959753688449:web:b2560237825825b185c480'
}, 'study');
const auth = getAuth(app);
const db = getFirestore(app);

const $ = (id) => document.getElementById(id);
const dialog = $('study-dialog');
const pad = (n) => String(n).padStart(2, '0');
const key = (daysAgo = 0) => {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const format = (ms) => {
  const min = Math.floor(ms / 60000);
  return min < 60 ? `${min}m` : `${Math.floor(min / 60)}h ${min % 60}m`;
};

let sessions = [];
let goal = 0;
let stops = [];
let day = key();

function render() {
  const user = auth.currentUser;
  const total = (from, to) => sessions
    .filter((s) => !s.deleted && s.dateKey >= from && s.dateKey <= to)
    .reduce((sum, s) => sum + (Number(s.durationMs) || 0), 0);
  const today = total(key(), key());
  const percent = goal ? Math.min(100, Math.round((today / (goal * 60000)) * 100)) : 0;

  $('study-today').textContent = user ? format(today) : 'Sign in';
  $('study-pill-time').textContent = user ? format(today) : 'Sign in';
  $('study-fill').style.width = `${percent}%`;
  $('study-goal').textContent = user && goal ? `${percent}% of ${format(goal * 60000)} goal` : '';
  $('study-more').textContent = user
    ? `Yesterday ${format(total(key(1), key(1)))} · 7 days ${format(total(key(6), key()))}`
    : 'Tap to see your study time';
}

function listen(user) {
  stops.forEach((stop) => stop());
  stops = [];
  sessions = [];
  goal = 0;
  day = key();
  if (user) {
    const fail = () => { $('study-more').textContent = 'Could not load study data'; };
    const recent = query(collection(db, 'users', user.uid, 'sessions'), where('dateKey', '>=', key(6)));
    stops.push(onSnapshot(recent, (snap) => { sessions = snap.docs.map((d) => d.data()); render(); }, fail));
    stops.push(onSnapshot(doc(db, 'users', user.uid, 'meta', 'settings'),
      (snap) => { goal = Number(snap.data()?.dailyGoalMinutes) || 0; render(); }, fail));
  }
  render();
}

onAuthStateChanged(auth, listen);
// Start a fresh week window after midnight
setInterval(() => { if (day !== key()) listen(auth.currentUser); }, 60000);

const open = () => {
  const user = auth.currentUser;
  $('study-form').hidden = Boolean(user);
  $('study-signout').hidden = !user;
  $('study-message').textContent = user ? `Signed in as ${user.email}` : '';
  dialog.showModal();
};
$('study-card').onclick = open;
$('study-pill').onclick = open;
$('study-close').onclick = () => dialog.close();
$('study-signout').onclick = async () => { await signOut(auth); dialog.close(); };
dialog.addEventListener('keydown', (e) => e.stopPropagation());
$('study-form').onsubmit = async (e) => {
  e.preventDefault();
  $('study-message').textContent = 'Please wait…';
  try {
    await signInWithEmailAndPassword(auth, $('study-email').value.trim(), $('study-password').value);
    $('study-form').reset();
    dialog.close();
  } catch {
    $('study-message').textContent = 'Sign in failed. Check email and password.';
  }
};
