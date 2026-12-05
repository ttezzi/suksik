// 수식신호등 — 게임 규칙·판정 (화면/서버와 무관한 순수 로직)
export const LV = {
  1: { name: '덧셈·뺄셈', ops: ['+', '−'], ex: '7+5=12' },
  2: { name: '곱셈까지', ops: ['+', '−', '×'], ex: '8×6=48' },
  3: { name: '나눗셈까지', ops: ['+', '−', '×', '÷'], ex: '56÷7=8' },
  4: { name: '혼합계산', ops: ['+', '−', '×', '÷'], ex: '2+3×4=14', min: 7 },
};
export const LENS = [5, 6, 7, 8, 9];
export const OPS = ['+', '−', '×', '÷'];
export const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0', '+', '−', '×', '÷', '='];
export const BLANK = '_';
export const MAX_ROUND = 6;
export const SET_SEC = 300;
export const ROUND_SEC = 300;
export const GRACE = 800; // 시간 종료 후 늦게 도착한 입력을 받아 주는 여유(ms)
export const READY_MS = 3000; // 단계 시작 전 준비 카운트다운

export function calc(nums, ops) {
  const n = [nums[0]], o = [];
  for (let i = 0; i < ops.length; i++) {
    const op = ops[i], b = nums[i + 1], k = n.length - 1;
    if (op === '×') n[k] *= b;
    else if (op === '÷') { if (b === 0 || n[k] % b !== 0) return null; n[k] /= b; }
    else { o.push(op); n.push(b); }
  }
  let r = n[0];
  for (let j = 0; j < o.length; j++) r = o[j] === '+' ? r + n[j + 1] : r - n[j + 1];
  return r < 0 ? null : r;
}

// 수식이 규칙에 맞는 참인 식인지. 맞으면 '' , 틀리면 이유
export function check(g, L, lv) {
  g = String(g || '');
  if (g.length !== L || g.includes(BLANK)) return '빈칸이 있어요';
  const allowed = LV[lv] ? LV[lv].ops : OPS;
  const parts = g.split('=');
  if (parts.length !== 2) return '= 는 한 번만 써요';
  const [lhs, rhs] = parts;
  if (!/^\d+$/.test(rhs)) return '= 오른쪽에는 숫자만 와요';
  const toks = lhs.match(/\d+|[+−×÷]/g) || [];
  if (toks.join('') !== lhs) return '쓸 수 없는 기호가 있어요';
  if (!toks.length || !/^\d/.test(toks[0]) || !/^\d/.test(toks[toks.length - 1])) return '식은 숫자로 시작하고 끝나요';
  const nums = [], ops = [];
  for (let i = 0; i < toks.length; i++) {
    const isNum = /^\d+$/.test(toks[i]);
    if ((i % 2 === 0) !== isNum) return '기호를 연달아 쓸 수 없어요';
    if (isNum) nums.push(toks[i]); else ops.push(toks[i]);
  }
  if (!ops.length) return '연산 기호가 하나는 있어야 해요';
  if (ops.some(o => !allowed.includes(o))) return '이 레벨에서 쓸 수 없는 기호가 있어요';
  if (lv === 4 && ops.length < 2) return '혼합계산은 연산이 2번 이상이에요';
  if ([...nums, rhs].some(x => /^0\d/.test(x))) return '0으로 시작하는 수는 쓸 수 없어요';
  const r = calc(nums.map(Number), ops);
  if (r === null) return '나누어떨어지지 않거나 답이 0보다 작아요';
  if (r !== Number(rhs)) return '계산이 맞지 않아요';
  return '';
}

// 신호등 판정. 빈칸(_)은 'x'(꺼짐)
export function score(g, sec, L) {
  g = String(g || '').padEnd(L, BLANK).slice(0, L);
  sec = String(sec || '').padEnd(L, BLANK).slice(0, L);
  const res = Array(L).fill('r'), cnt = {};
  for (let i = 0; i < L; i++) {
    if (g[i] === BLANK) res[i] = 'x';
    else if (g[i] === sec[i]) res[i] = 'g';
    else cnt[sec[i]] = (cnt[sec[i]] || 0) + 1;
  }
  for (let i = 0; i < L; i++) {
    if (res[i] === 'r' && cnt[g[i]] > 0) { res[i] = 'y'; cnt[g[i]]--; }
  }
  return res.join('');
}
export const allG = (r, L) => r === 'g'.repeat(L);

export const other = role => (role === 'A' ? 'B' : 'A');

// 한 플레이어의 확정된 답(단계별)과 결과
export function history(room, role) {
  const L = room.L, me = (room.players || {})[role] || {}, op = (room.players || {})[other(role)] || {};
  const fin = me.final || {}, out = [];
  for (let r = 1; r <= MAX_ROUND; r++) {
    const g = fin['r' + r];
    if (g === undefined) continue;
    out.push({ round: r, g, res: score(g, op.secret, L) });
  }
  return out;
}
export function solvedRound(room, role) {
  const h = history(room, role).find(x => allG(x.res, room.L));
  return h ? h.round : 0;
}

// 서버 상태를 다음 단계로 넘김. 바꿀 게 없으면 undefined (트랜잭션 취소)
export function advance(room, now) {
  if (!room || !room.state) return undefined;
  const s = room.state, P = room.players || {};
  const A = P.A || {}, B = P.B || {};
  if (s.phase === 'lobby') {
    if (A.joined && B.joined) {
      room.state = { phase: 'set', round: 0, startAt: now + READY_MS + 2000, dur: room.setSec || SET_SEC };
      return room;
    }
    return undefined;
  }
  const end = s.startAt + s.dur * 1000;
  if (s.phase === 'set') {
    const timeUp = now >= end + GRACE;
    if (!(timeUp || (A.ready && B.ready))) return undefined;
    for (const X of [A, B]) {
      if (!X.ready) { X.secret = String(X.draftSecret || '').padEnd(room.L, BLANK).slice(0, room.L); X.ready = true; }
    }
    room.players = { ...P, A, B };
    room.state = { phase: 'round', round: 1, startAt: now + READY_MS, dur: room.roundSec || ROUND_SEC };
    return room;
  }
  if (s.phase === 'round') {
    const r = s.round, key = 'r' + r;
    const active = ['A', 'B'].filter(role => !solvedRound(room, role));
    const timeUp = now >= end + GRACE;
    const allSub = active.every(role => ((P[role] || {}).sub || {})[key]);
    if (!(timeUp || allSub)) return undefined;
    for (const role of active) {
      const X = P[role] || (P[role] = {});
      X.final = X.final || {};
      const sub = (X.sub || {})[key], dr = (X.draft || {})[key];
      X.final[key] = String(sub || dr || '').padEnd(room.L, BLANK).slice(0, room.L);
    }
    room.players = P;
    const stillActive = ['A', 'B'].filter(role => !solvedRound(room, role));
    if (!stillActive.length || r >= MAX_ROUND) room.state = { phase: 'end', round: r };
    else room.state = { phase: 'round', round: r + 1, startAt: now + READY_MS, dur: room.roundSec || ROUND_SEC };
    return room;
  }
  return undefined;
}

// 최종 판정: 먼저 맞힌 사람이 아니라, 끝난 뒤 두 사람의 수식이 맞는지 동시에 확인
export function verdict(room) {
  const out = {};
  for (const role of ['A', 'B']) {
    const X = (room.players || {})[role] || {};
    const err = check(X.secret, room.L, room.lv);
    out[role] = { secret: X.secret || '', valid: !err, why: err, solved: solvedRound(room, role) };
  }
  const a = out.A, b = out.B;
  let winner;
  if (a.valid && !b.valid) winner = 'A';
  else if (!a.valid && b.valid) winner = 'B';
  else if (!a.valid && !b.valid) winner = 'draw';
  else {
    const sa = a.solved || 99, sb = b.solved || 99;
    winner = sa < sb ? 'A' : sb < sa ? 'B' : 'draw';
  }
  out.winner = winner;
  return out;
}

export function keyStates(hist) {
  const ks = {}, rank = { x: 0, r: 1, y: 2, g: 3 };
  for (const h of hist) [...h.g].forEach((ch, i) => {
    const r = h.res[i];
    if (ch === BLANK || r === 'x') return;
    if (!ks[ch] || rank[r] > rank[ks[ch]]) ks[ch] = r;
  });
  return ks;
}

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
export const fmt = ms => {
  const t = Math.max(0, Math.ceil(ms / 1000));
  return Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0');
};
export function newCode() {
  const cs = 'abcdefghjkmnpqrstuvwxyz23456789';
  let s = '';
  for (let i = 0; i < 5; i++) s += cs[Math.floor(Math.random() * cs.length)];
  return s;
}
