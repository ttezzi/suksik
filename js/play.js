import { LV, KEYS, OPS, BLANK, MAX_ROUND, history, solvedRound, advance, verdict, keyStates, other, esc, fmt } from './game.js';
import { DB, initDB, tryAdvance, deviceId, unlockAudio, beep, vibrate } from './net.js';

const $ = id => document.getElementById(id);
const app = $('app');
const qs = new URLSearchParams(location.search);
const code = (qs.get('r') || '').toLowerCase();
const role = (qs.get('p') || '').toUpperCase();
const dev = deviceId();
let room = null, cur = [], sel = 0, inKey = '', msg = '', hurryKey = '', takeover = false, saveT = 0;

function fail(t) { app.innerHTML = `<div class="center" style="min-height:70dvh"><p class="big">${t}</p><p class="muted">QR을 다시 찍어 주세요.</p></div>`; }
if (!/^[a-z0-9]{4,8}$/.test(code) || !['A', 'B'].includes(role)) fail('입장 주소가 올바르지 않아요');
else start().catch(e => { console.error(e); fail('문제가 생겼어요. 새로고침해 주세요'); });
document.addEventListener('pointerdown', unlockAudio);

async function start() {
  const ok = await initDB();
  if (!ok) return fail('서버에 연결할 수 없어요');
  const base = `rooms/${code}/players/${role}`;
  DB.api.onConnected(c => {
    $('net').classList.toggle('show', !c);
    if (c && !takeover) {
      DB.api.onDisconnectSet(base + '/online', false);
      if (room && room.players && room.players[role] && room.players[role].owner === dev) DB.api.update(base, { online: true });
    }
  });
  let joinedOnce = false;
  DB.api.on('rooms/' + code, v => {
    room = v;
    if (!room) return fail('없는 방이에요. 중계 화면의 QR을 다시 찍어 주세요');
    const X = (room.players || {})[role] || {};
    if (!joinedOnce) {
      joinedOnce = true;
      if (X.owner && X.owner !== dev && X.online) { takeover = true; }
      else claim();
    }
    syncInput();
    render();
  });
  setInterval(tick, 250);
}
function claim() {
  takeover = false;
  const base = `rooms/${code}/players/${role}`;
  DB.api.onDisconnectSet(base + '/online', false);
  DB.api.update(base, { joined: true, online: true, owner: dev });
}

// 단계가 바뀌면 입력칸을 서버에 저장된 작성본으로 복원
function curKey() {
  const s = room.state || {};
  return s.phase === 'set' ? 'set' : s.phase === 'round' ? 'r' + s.round : s.phase || '';
}
function syncInput() {
  const k = curKey();
  if (k === inKey && cur.length === room.L) return;
  inKey = k; msg = '';
  const X = (room.players || {})[role] || {};
  const saved = k === 'set' ? X.draftSecret : (X.draft || {})[k];
  cur = Array.from({ length: room.L }, (_, i) => (saved && saved[i] && saved[i] !== BLANK) ? saved[i] : '');
  sel = Math.max(0, cur.findIndex(c => !c));
}
function saveDraft() {
  clearTimeout(saveT);
  const str = cur.map(c => c || BLANK).join(''), k = inKey;
  saveT = setTimeout(() => {
    if (!room || curKey() !== k) return;
    const path = `rooms/${code}/players/${role}`;
    if (k === 'set') DB.api.update(path, { draftSecret: str });
    else DB.api.update(path + '/draft', { [k]: str });
  }, 200);
}

function phaseInfo() {
  const s = room.state || {}, now = DB.api.now(), P = room.players || {}, X = P[role] || {};
  const end = s.startAt + s.dur * 1000;
  const waiting = now < s.startAt, over = now >= end;
  let canInput = false;
  if (s.phase === 'set') canInput = !X.ready && !waiting && !over;
  if (s.phase === 'round') canInput = !solvedRound(room, role) && !((X.sub || {})['r' + s.round]) && !waiting && !over;
  return { s, now, end, waiting, over, canInput, X };
}

function tick() {
  if (!room || !room.state || takeover) return;
  const { s, now, end, waiting } = phaseInfo();
  const P = room.players || {};
  if (s.phase === 'lobby' && P.A && P.A.joined && P.B && P.B.joined) tryAdvance(code, advance);
  if (s.phase !== 'set' && s.phase !== 'round') { document.body.classList.remove('hurry'); return; }
  const left = end - now;
  if (left <= -400) tryAdvance(code, advance);
  if (s.phase === 'set' && P.A && P.B && P.A.ready && P.B.ready) tryAdvance(code, advance);
  if (s.phase === 'round') {
    const k = 'r' + s.round, act = ['A', 'B'].filter(r => !solvedRound(room, r));
    if (act.every(r => ((P[r] || {}).sub || {})[k])) tryAdvance(code, advance);
  }
  const hurry = !waiting && left > 0 && left <= 60000;
  document.body.classList.toggle('hurry', hurry);
  const hk = s.phase + s.round;
  if (hurry && hurryKey !== hk) { hurryKey = hk; beep(3, 988); vibrate([300, 120, 300]); msg = '1분 남았어요!'; render(); }
  const tm = $('tm');
  if (tm) tm.textContent = waiting ? '준비 ' + Math.ceil((s.startAt - now) / 1000) : fmt(left);
  // 시간 종료·시작 시점에 입력 가능 여부 갱신
  const ci = phaseInfo().canInput;
  if (ci !== lastCI) { lastCI = ci; render(); }
}
let lastCI = null;

function tiles(g, res, cls = '') {
  let h = '';
  for (let i = 0; i < room.L; i++) {
    const ch = g && g[i] && g[i] !== BLANK ? esc(g[i]) : '';
    h += `<div class="t ${res ? res[i] : (ch ? 'f' : '')} ${cls}">${ch}</div>`;
  }
  return `<div class="row">${h}</div>`;
}
function inputRow() {
  let h = '';
  for (let i = 0; i < room.L; i++) h += `<button type="button" class="t${cur[i] ? ' f' : ''}${i === sel ? ' sel' : ''}" data-cell="${i}" aria-label="${i + 1}번 칸">${esc(cur[i] || '')}</button>`;
  return `<div class="row">${h}</div>`;
}
function pad(on, ks, okLabel) {
  const ops = LV[room.lv].ops;
  return `<div class="pad">${KEYS.map(k => { const dis = OPS.includes(k) && !ops.includes(k); return `<button type="button" class="k ${ks[k] || ''}" data-k="${k}"${dis || !on ? ' disabled' : ''}>${k}</button>`; }).join('')}
    <button type="button" class="k w1" data-k="del"${on ? '' : ' disabled'}>지우기</button><button type="button" class="k w1" data-k="clr"${on ? '' : ' disabled'}>전체</button><button type="button" class="k ok" data-k="ok"${on ? '' : ' disabled'}>${okLabel}</button></div>`;
}

function render() {
  if (!room) return;
  document.documentElement.style.setProperty('--L', room.L);
  if (takeover) {
    app.innerHTML = `<div class="center" style="min-height:70dvh"><p class="big">플레이어 ${role}로 이미 다른 기기가 들어와 있어요</p><p class="muted">이 기기로 바꿔서 계속하려면 아래 버튼을 누르세요.</p><button class="btn" id="take" type="button">이 기기로 들어가기</button></div>`;
    $('take').onclick = () => { claim(); render(); };
    return;
  }
  const { s, waiting, over, canInput, X } = phaseInfo();
  const P = room.players || {}, O = P[other(role)] || {}, opp = other(role);
  const myHist = history(room, role), oppHist = history(room, opp), solved = solvedRound(room, role);
  const head = `<div class="head"><span class="who">플레이어 ${role}</span><span class="lbl">${room.L}칸 · ${room.lv}단계 ${LV[room.lv].name}</span></div>`;
  let top = '', bottom = '';

  if (s.phase === 'lobby') {
    top = `${head}<p class="big">상대 플레이어를 기다리는 중</p><p class="muted">${O.joined ? '상대 입장 완료 · 곧 시작해요' : '상대가 QR을 찍으면 시작해요'}</p>`;
    bottom = `<div class="center muted">수식 설정 5분, 단계마다 5분이 주어져요.<br>내 수식이 맞는지는 끝날 때까지 알려 주지 않아요.<br>틀린 수식을 정하면 패배예요.</div>`;
  } else if (s.phase === 'set') {
    top = `${head}<div class="ph">수식 설정</div><div class="timer" id="tm">-:--</div>
      <div class="status">${X.ready ? '내 수식 설정 완료' : '상대가 맞힐 내 수식을 정하세요'} · 상대 ${O.ready ? '설정 완료' : '설정 중'}</div>`;
    if (X.ready) bottom = `<div class="lbl" style="text-align:center">내 수식</div><div class="cur">${tiles(X.secret)}</div><p class="center muted">상대가 수식을 정할 때까지 기다려요</p>`;
    else bottom = `<div class="lbl" style="text-align:center">내 수식 입력 · 칸을 누르고 숫자를 넣으세요</div><div class="cur">${inputRow()}</div><div class="msg">${esc(msg)}</div>${pad(canInput, {}, '수식 정하기')}`;
  } else {
    const end = s.phase === 'end';
    let oppRows = '';
    for (const h of oppHist) oppRows += tiles('', h.res);
    if (!end) {
      top = `${head}<div class="ph">${s.round}단계 / ${MAX_ROUND}</div><div class="timer" id="tm">-:--</div>
        <div class="lbl">내 수식</div>${tiles(X.secret)}
        <div class="lbl">상대가 내 수식을 맞힌 신호 ${oppHist.length ? '' : '(아직 없음)'}</div><div class="opp">${oppRows}</div>`;
    } else {
      const v = verdict(room);
      const me = v[role], them = v[opp];
      const wtxt = v.winner === 'draw' ? '무승부' : v.winner === role ? '승리!' : '패배';
      top = `${head}<div class="win">${wtxt}</div>
        <div class="lbl">내 수식</div>${tiles(me.secret)}<div class="${me.valid ? 'ok' : 'ng'}" style="font-weight:700">${me.valid ? '맞는 수식' : '틀린 수식'}${me.solved ? ` · ${me.solved}단계에 정답` : ''}</div>
        <div class="lbl">상대 수식</div>${tiles(them.secret)}<div class="${them.valid ? 'ok' : 'ng'}" style="font-weight:700">${them.valid ? '맞는 수식' : '틀린 수식'}${them.solved ? ` · ${them.solved}단계에 정답` : ''}</div>`;
    }
    let rows = '';
    for (const h of myHist) rows += tiles(h.g, h.res);
    const k = 'r' + s.round, submitted = !!((X.sub || {})[k]);
    let status = '';
    if (end) status = '게임이 끝났어요';
    else if (solved) status = '정답! 상대가 끝날 때까지 기다려요';
    else if (submitted) status = `${s.round}단계 제출 완료 · 상대를 기다리는 중`;
    else if (waiting) status = `${s.round}단계 준비`;
    else if (over) status = '시간 종료 · 작성한 만큼 제출돼요';
    else status = `상대 수식 맞히기 · ${s.round}단계`;
    const showInput = !end && !solved && !submitted;
    bottom = `<div class="status">${status}</div><div class="hist">${rows}</div>
      ${showInput ? `<div class="cur">${inputRow()}</div><div class="msg">${esc(msg)}</div>${pad(canInput, keyStates(myHist), '제출')}` : ''}`;
  }
  app.innerHTML = `<section class="panel mine">${top}</section><section class="panel play">${bottom}</section>`;
  tick();
}

function press(k) {
  if (!room || !phaseInfo().canInput) return;
  const s = room.state;
  if (k === 'ok') {
    if (cur.some(c => !c)) { msg = '빈칸을 모두 채워 주세요'; render(); return; }
    const str = cur.join('');
    const path = `rooms/${code}/players/${role}`;
    clearTimeout(saveT);
    if (s.phase === 'set') DB.api.update(path, { draftSecret: str, secret: str, ready: true });
    else DB.api.update(path, { ['draft/r' + s.round]: str, ['sub/r' + s.round]: str });
    msg = ''; return;
  }
  if (k === 'del') { if (cur[sel]) cur[sel] = ''; else if (sel > 0) { sel--; cur[sel] = ''; } }
  else if (k === 'clr') { cur = Array(room.L).fill(''); sel = 0; }
  else if (k === 'left') sel = Math.max(0, sel - 1);
  else if (k === 'right') sel = Math.min(room.L - 1, sel + 1);
  else {
    if (OPS.includes(k) && !LV[room.lv].ops.includes(k)) return;
    cur[sel] = k;
    let nx = -1;
    for (let i = sel + 1; i < room.L; i++) if (!cur[i]) { nx = i; break; }
    if (nx < 0) for (let i = 0; i < room.L; i++) if (!cur[i]) { nx = i; break; }
    sel = nx < 0 ? Math.min(room.L - 1, sel + 1) : nx;
  }
  msg = '';
  saveDraft(); render();
}

app.addEventListener('click', e => {
  const c = e.target.closest('[data-cell]');
  if (c) { sel = +c.dataset.cell; render(); return; }
  const b = e.target.closest('[data-k]');
  if (b && !b.disabled) press(b.dataset.k);
});
document.addEventListener('keydown', e => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const map = { '-': '−', '*': '×', x: '×', X: '×', '/': '÷', ArrowLeft: 'left', ArrowRight: 'right', Backspace: 'del', Enter: 'ok' };
  const k = map[e.key] || e.key;
  if (KEYS.includes(k) || ['left', 'right', 'del', 'ok'].includes(k)) { e.preventDefault(); press(k); }
});
window.addEventListener('error', e => console.warn(e.message));
