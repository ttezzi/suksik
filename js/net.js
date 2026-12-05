// 서버 연결(Firebase Realtime Database) + 소리·음성
const FB = 'https://www.gstatic.com/firebasejs/13.4.0/';
export const DB = { api: null, error: '' };

export async function initDB() {
  if (window.__MOCKDB) { DB.api = window.__MOCKDB; return true; }
  let cfg = null;
  try { cfg = (await import('../firebase-config.js')).firebaseConfig; } catch (e) { cfg = null; }
  if (!cfg || !cfg.databaseURL) { DB.error = 'config'; return false; }
  try {
    const app = await import(FB + 'firebase-app.js');
    const d = await import(FB + 'firebase-database.js');
    const db = d.getDatabase(app.initializeApp(cfg));
    let offset = 0;
    d.onValue(d.ref(db, '.info/serverTimeOffset'), s => { offset = s.val() || 0; });
    DB.api = {
      now: () => Date.now() + offset,
      on: (path, fn) => d.onValue(d.ref(db, path), s => fn(s.val()), e => console.warn(e)),
      set: (path, v) => d.set(d.ref(db, path), v),
      update: (path, v) => d.update(d.ref(db, path), v),
      tx: (path, fn) => d.runTransaction(d.ref(db, path), fn),
      onConnected: fn => d.onValue(d.ref(db, '.info/connected'), s => fn(!!s.val())),
      onDisconnectSet: (path, v) => d.onDisconnect(d.ref(db, path)).set(v),
      ts: () => d.serverTimestamp(),
    };
    return true;
  } catch (e) {
    console.error(e); DB.error = 'load'; return false;
  }
}

// 같은 시점에 여러 기기가 동시에 시도해도 한 번만 넘어가도록 트랜잭션 사용
let lastTry = 0;
export function tryAdvance(code, advanceFn) {
  const t = Date.now();
  if (t - lastTry < 1200 || !DB.api) return;
  lastTry = t;
  const now = DB.api.now();
  DB.api.tx('rooms/' + code, room => {
    if (room === null) return room;
    const next = advanceFn(room, now);
    return next === undefined ? undefined : next;
  }).catch(e => console.warn('advance', e));
}

export function deviceId() {
  try {
    let id = localStorage.getItem('ssd-dev');
    if (!id) { id = Math.random().toString(36).slice(2, 10); localStorage.setItem('ssd-dev', id); }
    return id;
  } catch (e) { return 'tmp' + Math.random().toString(36).slice(2, 8); }
}

// ---- 소리 ----
let ac = null;
export function unlockAudio() {
  try { ac = ac || new (window.AudioContext || window.webkitAudioContext)(); if (ac.state === 'suspended') ac.resume(); } catch (e) {}
  try { speechSynthesis.getVoices(); } catch (e) {}
}
export function beep(times = 2, freq = 880) {
  try {
    if (!ac) return;
    for (let i = 0; i < times; i++) {
      const o = ac.createOscillator(), g = ac.createGain(), t0 = ac.currentTime + i * 0.28;
      o.frequency.value = freq; o.type = 'square';
      g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.25, t0 + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.2);
      o.connect(g).connect(ac.destination); o.start(t0); o.stop(t0 + 0.22);
    }
  } catch (e) {}
}
export function vibrate(p = [200, 100, 200]) { try { navigator.vibrate && navigator.vibrate(p); } catch (e) {} }

// 진행자 느낌의 낮고 느린 한국어 음성 (브라우저 내장 음성 사용)
export const VOICE = { on: true };
try { VOICE.on = localStorage.getItem('ssd-voice') !== 'off'; } catch (e) {}
export function setVoice(on) { VOICE.on = on; try { localStorage.setItem('ssd-voice', on ? 'on' : 'off'); } catch (e) {} if (!on) stopSpeak(); }
function koVoice() {
  try {
    const vs = speechSynthesis.getVoices().filter(v => /ko/i.test(v.lang));
    return vs.find(v => /male|남|Injoon|Minsu/i.test(v.name)) || vs[0] || null;
  } catch (e) { return null; }
}
export function speak(text, { force = false } = {}) {
  return new Promise(res => {
    if ((!VOICE.on && !force) || !('speechSynthesis' in window)) return res();
    try {
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'ko-KR'; u.rate = 0.88; u.pitch = 0.55;
      const v = koVoice(); if (v) u.voice = v;
      u.onend = u.onerror = () => res();
      speechSynthesis.speak(u);
      setTimeout(res, 15000);
    } catch (e) { res(); }
  });
}
export function stopSpeak() { try { speechSynthesis.cancel(); } catch (e) {} }

// ---- QR ----
export function qrDataUrl(text, size = 220) {
  try {
    if (typeof QRCode === 'undefined') return '';
    const box = document.createElement('div');
    new QRCode(box, { text, width: size, height: size, correctLevel: QRCode.CorrectLevel.M });
    const c = box.querySelector('canvas');
    return c ? c.toDataURL() : ((box.querySelector('img') || {}).src || '');
  } catch (e) { return ''; }
}
export function baseUrl() {
  return location.href.replace(/[^/]*([?#].*)?$/, '');
}
