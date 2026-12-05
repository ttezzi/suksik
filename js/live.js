import { LV, LENS, MAX_ROUND, SET_SEC, ROUND_SEC, READY_MS, history, solvedRound, advance, verdict, esc, fmt, newCode, BLANK } from './game.js';
import { DB, initDB, tryAdvance, unlockAudio, beep, speak, stopSpeak, setVoice, VOICE, qrDataUrl, baseUrl } from './net.js';

const $ = id => document.getElementById(id);
const main = $('main');
let code = new URLSearchParams(location.search).get('r') || '';
let room = null, sig = '', qr = {}, lastEvent = null, hurryKey = '', firstData = true;

function setVoiceBtn() { $('voiceBtn').textContent = VOICE.on ? '음성 켜짐' : '음성 꺼짐'; }
$('voiceBtn').addEventListener('click', () => { unlockAudio(); setVoice(!VOICE.on); setVoiceBtn(); });
setVoiceBtn();
document.addEventListener('pointerdown', unlockAudio, { once: true });

function fail(msg) { main.innerHTML = `<div class="panel err center"><p class="jua" style="font-size:26px;margin:0">${msg}</p><p class="muted">설정 파일(firebase-config.js)을 확인해 주세요.</p></div>`; }

async function start() {
  const ok = await initDB();
  if (!ok) return fail(DB.error === 'config' ? '서버 설정이 아직 없어요' : '서버에 연결할 수 없어요');
  if (!/^[a-z0-9]{4,8}$/.test(code)) {
    code = newCode();
    history_replace();
  }
  await DB.api.tx('rooms/' + code, r => r === null ? {
    L: 6, lv: 1, setSec: SET_SEC, roundSec: ROUND_SEC, createdAt: Date.now(),
    state: { phase: 'lobby', round: 0 }, players: {},
  } : undefined).catch(e => console.warn(e));
  DB.api.onConnected(c => $('net').classList.toggle('show', !c));
  DB.api.on('rooms/' + code, v => { room = v; onData(); });
  setInterval(tick, 250);
}
function history_replace() { try { window.history.replaceState(null, '', location.pathname + '?r=' + code); } catch (e) {} }

const joinUrl = role => baseUrl() + 'play.html?r=' + code + '&p=' + role;
const sayFormula = s => String(s || '').replace(/_/g, ' 빈칸 ').replace(/\+/g, ' 더하기 ').replace(/−/g, ' 빼기 ').replace(/×/g, ' 곱하기 ').replace(/÷/g, ' 나누기 ').replace(/=/g, ' 는 ');

function onData() {
  if (!room) return;
  const s = room.state || {};
  const ev = s.phase + ':' + (s.round || 0);
  if (firstData) { lastEvent = ev; firstData = false; }
  else if (ev !== lastEvent) { lastEvent = ev; announce(s); }
  render(true);
}
async function announce(s) {
  stopSpeak();
  if (s.phase === 'set') { beep(2, 660); speak('두 플레이어가 모두 입장했습니다. 지금부터 수식 설정을 시작합니다. 제한 시간은 5분입니다.'); }
  else if (s.phase === 'round') { beep(1, 740); speak(s.round === 1 ? '수식 설정이 끝났습니다. 제 1 단계를 시작합니다.' : `제 ${s.round} 단계를 시작합니다.`); }
  else if (s.phase === 'end') {
    beep(3, 520);
    const v = verdict(room);
    await speak('모든 단계가 끝났습니다. 지금부터 두 플레이어의 수식을 동시에 확인합니다.');
    for (const role of ['A', 'B']) await speak(`플레이어 ${role}의 수식은 ${sayFormula(v[role].secret)}. ${v[role].valid ? '맞는 수식입니다.' : '틀린 수식입니다.'}`);
    await speak(v.winner === 'draw' ? '결과는 무승부입니다.' : `최종 승자는 플레이어 ${v.winner}입니다.`);
  }
}

function tick() {
  if (!room || !room.state) return;
  const s = room.state, now = DB.api.now();
  const P = room.players || {};
  if (s.phase === 'lobby' && P.A && P.A.joined && P.B && P.B.joined) tryAdvance(code, advance);
  let left = 0;
  if (s.phase === 'set' || s.phase === 'round') {
    const end = s.startAt + s.dur * 1000;
    left = end - now;
    if (left <= -400) tryAdvance(code, advance);
    const P2 = room.players || {};
    if (s.phase === 'set' && P2.A && P2.B && P2.A.ready && P2.B.ready) tryAdvance(code, advance);
    if (s.phase === 'round') {
      const k = 'r' + s.round;
      const act = ['A', 'B'].filter(r => !solvedRound(room, r));
      if (act.every(r => ((P2[r] || {}).sub || {})[k])) tryAdvance(code, advance);
    }
    const hk = s.phase + s.round;
    const hurry = left > 0 && left <= 60000 && now >= s.startAt;
    document.body.classList.toggle('hurry', hurry);
    if (hurry && hurryKey !== hk) { hurryKey = hk; beep(3, 988); speak('1분 남았습니다.'); }
    const tm = $('tm');
    if (tm) tm.textContent = now < s.startAt ? '준비 ' + Math.ceil((s.startAt - now) / 1000) : fmt(left);
  } else document.body.classList.remove('hurry');
  render(false);
}

function rowHtml(g, res, showChars) {
  let h = '';
  for (let i = 0; i < room.L; i++) {
    const c = res ? res[i] : '';
    const ch = showChars && g && g[i] !== BLANK ? esc(g[i]) : '';
    h += `<div class="t ${c}">${ch}</div>`;
  }
  return `<div class="row">${h}</div>`;
}

function playerCol(role, end) {
  const P = room.players || {}, X = P[role] || {}, s = room.state, L = room.L;
  const hist = history(room, role), solved = solvedRound(room, role);
  let line = '';
  if (s.phase === 'set') line = X.ready ? '수식 설정 완료' : `수식 설정 중 · ${String(X.draftSecret || '').replace(/_/g, '').length}/${L}칸`;
  else if (s.phase === 'round') {
    const k = 'r' + s.round;
    if (solved) line = `<span class="badge">정답 · ${solved}단계</span> 상대를 기다리는 중`;
    else if ((X.sub || {})[k]) line = `${s.round}단계 제출 완료`;
    else line = `${s.round}단계 작성 중 · ${String((X.draft || {})[k] || '').replace(/_/g, '').length}/${L}칸`;
  } else if (end) line = solved ? `<span class="badge">정답 · ${solved}단계</span>` : '못 맞힘';
  let rows = '';
  for (let r = 1; r <= MAX_ROUND; r++) {
    const h = hist.find(x => x.round === r);
    const now = s.phase === 'round' && s.round === r && !solved;
    rows += `<div class="rl${now ? ' now' : ''}"><span>${r}단계</span>${h ? rowHtml(h.g, h.res, end) : rowHtml('', '', false)}</div>`;
  }
  return `<section class="panel pl"><h2><i class="dot${X.online ? ' on' : ''}"></i>플레이어 ${role}</h2><div class="sline">${line}</div><div class="board">${rows}</div></section>`;
}

function render(force) {
  if (!room) return;
  const s = room.state || {}, P = room.players || {};
  const view = s.phase === 'lobby' ? 'lobby' : 'stage';
  const key = JSON.stringify([view, room.L, room.lv, s, P]);
  if (!force && key === sig) return;
  if (key === sig) return;
  sig = key;
  document.documentElement.style.setProperty('--L', room.L);
  if (view === 'lobby') return renderLobby();
  const end = s.phase === 'end';
  const ph = s.phase === 'set' ? '수식 설정' : s.phase === 'round' ? `${s.round}단계 / ${MAX_ROUND}` : '결과 공개';
  let res = '';
  if (end) {
    const v = verdict(room);
    const sec = role => `<div><div class="muted">플레이어 ${role}의 수식</div><div class="sec">${esc(v[role].secret.replace(/_/g, '□'))} <span class="${v[role].valid ? 'ok' : 'ng'}">${v[role].valid ? '맞는 수식' : '틀린 수식'}</span></div></div>`;
    res = `<section class="panel result"><div class="win">${v.winner === 'draw' ? '무승부' : '플레이어 ' + v.winner + ' 승리'}</div>${sec('A')}${sec('B')}
      <div style="display:flex;gap:10px;flex-wrap:wrap;justify-content:center"><button class="btn" id="again" type="button">같은 두 명으로 다시 하기</button><button class="btn ghost" id="newroom" type="button">새 방 만들기</button></div></section>`;
  }
  main.innerHTML = `<div class="stage">
    <div class="clock"><div class="ph">${ph}</div>${end ? '' : '<div class="timer" id="tm">-:--</div>'}<div class="muted">${room.L}칸 · ${room.lv}단계 ${LV[room.lv].name} · 방 ${esc(code)}</div></div>
    ${res}
    <div class="cols">${playerCol('A', end)}${playerCol('B', end)}</div></div>`;
  const ag = $('again'); if (ag) ag.onclick = rematch;
  const nr = $('newroom'); if (nr) nr.onclick = () => { location.href = location.pathname; };
  tick();
}

function renderLobby() {
  const P = room.players || {};
  for (const role of ['A', 'B']) if (!qr[role]) qr[role] = qrDataUrl(joinUrl(role), 220);
  const card = role => {
    const X = P[role] || {};
    return `<section class="panel qrcard"><h2>플레이어 ${role}</h2>
      <div class="qrbox">${qr[role] ? `<img src="${qr[role]}" alt="플레이어 ${role} 입장 QR">` : ''}</div>
      <div class="st${X.joined ? ' ok' : ''}">${X.joined ? (X.online ? '입장 완료' : '입장 완료 (연결 끊김)') : 'QR을 찍어 입장하세요'}</div>
      <a href="${esc(joinUrl(role))}" target="_blank" class="muted" style="font-size:13px;word-break:break-all">${esc(joinUrl(role))}</a></section>`;
  };
  const lens = LENS.map(n => `<button class="chip${n === room.L ? ' on' : ''}" data-len="${n}" type="button">${n}칸</button>`).join('');
  const lvs = Object.keys(LV).map(k => { const dis = LV[k].min && room.L < LV[k].min; return `<button class="chip${+k === room.lv ? ' on' : ''}" data-lv="${k}" type="button"${dis ? ' disabled' : ''}>${k}단계</button>`; }).join('');
  main.innerHTML = `<div class="lobby">${card('A')}${card('B')}
    <section class="panel settings"><div class="setrow"><b>칸수</b>${lens}</div><div class="setrow"><b>레벨</b>${lvs}</div>
    <div class="muted">${LV[room.lv].name} · 기호 ${LV[room.lv].ops.join(' ')} · 예) ${LV[room.lv].ex} · 수식 설정 5분, 단계마다 5분, 최대 ${MAX_ROUND}단계</div>
    <div class="code">방 코드 ${esc(code)}</div><div class="muted">두 플레이어가 모두 입장하면 바로 시작해요</div></section></div>`;
  main.querySelectorAll('[data-len]').forEach(b => b.onclick = () => { const L = +b.dataset.len; DB.api.update('rooms/' + code, { L, lv: (LV[room.lv].min && L < LV[room.lv].min) ? 3 : room.lv }); });
  main.querySelectorAll('[data-lv]').forEach(b => b.onclick = () => DB.api.update('rooms/' + code, { lv: +b.dataset.lv }));
}

function rematch() {
  DB.api.tx('rooms/' + code, r => {
    if (!r) return r;
    const P = r.players || {};
    for (const role of ['A', 'B']) {
      const X = P[role] || {};
      P[role] = { joined: X.joined || false, online: X.online || false, owner: X.owner || '' };
    }
    r.players = P; r.state = { phase: 'lobby', round: 0 };
    return r;
  }).catch(e => console.warn(e));
}

window.addEventListener('error', e => console.warn(e.message));
start().catch(e => { console.error(e); fail('문제가 생겼어요. 새로고침해 주세요'); });
