'use strict';
/* 내 기록: 방문 · 예정 · 찜(북마크) · 내 평점(발자국)
   1.2.1: 열쇠마다 '사람'이 정해져 있고, 각자 기록이 시트 [찜·방문]에 사람별로 올라감 → 같은 사람이면 어느 기기에서든 같은 기록
   웹 앱이 예전 버전(읽기 열쇠는 못 씀)이면 이 기기에만 남겨 두고, 새 버전이 되면 자동으로 올림 */

const VKEY = 'matjip.visits', QKEY = 'matjip.queued';
const V = { list: [], role: null, busy: false };
const AGAIN = ['재방문', '경험', '비추'];
const OLD_AGAIN = { 보통: '경험', 별로: '비추', '또 갈래': '재방문', '한 번이면 돼': '경험', '안 맞음': '비추' };
const WHO = ['혼자', '가족', '친구', '연인', '직장·모임', '기타'];   // Stitch v2. 예전 값(부모님·데이트·단체)은 그대로 보임
const TABN = { db: '우리DB', yt: '유튜브', etc: '기타' };
const fixAgain = list => (list.forEach(v => { if (OLD_AGAIN[v.again]) v.again = OLD_AGAIN[v.again]; }), list);
const vSave = () => { VIDX = null; lsW(VKEY, V.list); };
const vid = () => 'v' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const vKey = v => (v.date || '') + (v.time || '') + String(v.at || 0).padStart(14, '0');
/** 기록의 가게 열쇠 → 지금 카드의 열쇠. 유튜브·카카오로 남긴 뒤 [식당]에 들어온 가게도 예전 기록이 이어지게 (시트 값은 안 바꿈)
    ① 유튜브 줄의 '우리DB' ② [식당] 카카오맵 주소의 장소 번호 ③ '…점'까지 이름이 똑같은 [식당]이 하나뿐일 때 */
let ALIAS = null;
function vk(k, name) {
  if (!/^[kn]:/.test(k || '') && !/\|/.test(k || '')) return k;
  const src = [S.data.db, S.data.yt, S.data.etc];
  if (!ALIAS || src.some((x, i) => x !== ALIAS.src[i])) {
    ALIAS = { src, m: new Map(), nm: new Map() }; const db = src[0] || [], ids = new Set(db.map(r => r.식당ID));
    db.forEach(r => { const p = String(r.카카오맵 || '').match(/kakao\.com\/(\d+)/), n = nm_(fullName(r)); if (p) ALIAS.m.set('k:' + p[1], r.식당ID); if (/점$/.test(n)) ALIAS.nm.set(n, ALIAS.nm.has(n) ? '' : r.식당ID); });
    [src[1], src[2]].forEach(l => (l || []).forEach(r => { if (ids.has(r.우리DB)) ALIAS.m.set(keyOf(r), r.우리DB); }));
  }
  return ALIAS.m.get(k) || (name && ALIAS.nm.get(nm_(name))) || k;
}
const vkey = v => vk(v.key, v.name);
/** 가게별 기록 묶음. 목록을 그릴 때 가게마다 기록 전체를 훑지 않게 한 번만 묶음 — 그 순간의 작업이 끝나면 버려서 옛 값이 안 남음 */
let VIDX = null;
function vIdx() {
  if (VIDX && VIDX.src === V.list && VIDX.n === V.list.length) return VIDX;
  VIDX = { src: V.list, n: V.list.length, visit: new Map(), mark: new Map() };
  V.list.forEach(v => {
    if (v.kind === '찜') { const m = vkey(v); if (!VIDX.mark.has(m)) VIDX.mark.set(m, v); return; }
    if (v.kind === '예정') return;
    const k = vkey(v), a = VIDX.visit.get(k); a ? a.push(v) : VIDX.visit.set(k, [v]);
  });
  VIDX.visit.forEach(a => a.sort((x, y) => vKey(y).localeCompare(vKey(x))));
  queueMicrotask(() => { VIDX = null; });
  return VIDX;
}
const visitsOf = k => (vIdx().visit.get(vk(k)) || []).slice();
/** 예정: 지난 지 7일 안 된 것만 (시트 줄은 안 지움) */
function plansOf(k) {
  const lim = new Date(Date.now() + 9 * 3600e3 - 7 * 864e5).toISOString().slice(0, 10);
  return V.list.filter(v => vkey(v) === vk(k) && v.kind === '예정' && (v.date || '') >= lim).sort((a, b) => (a.date || '').localeCompare(b.date || ''));
}
/** 내 평점 = 평점을 준 방문들의 단순 평균 (1.2.6 — 전엔 가장 최근 하나) */
const myRates = k => visitsOf(k).map(x => +x.rate).filter(x => x > 0);
function myRate(k) { const a = myRates(k); return a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0; }
/* ───── 가족 평점 (1.2.6 · 웹 앱 1.2.4 act family/share). 상세에만 보이고 추천 점수엔 안 섞음 ───── */
const F = { list: [], share: { rate: true, memo: false }, ok: false };
const avg = a => a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0;
/** 가게 하나의 가족 기록: 사람별 [{person, n, rate, menu, memo}] */
function famOf(k) {
  const by = {};
  F.list.filter(v => vk(v.key) === vk(k)).sort((a, b) => String(b.date).localeCompare(String(a.date))).forEach(v => {
    const p = by[v.person] || (by[v.person] = { person: v.person, n: 0, rates: [], menu: '', memo: '' });
    p.n++; if (+v.rate > 0) p.rates.push(+v.rate); if (!p.menu && v.menu) p.menu = v.menu; if (!p.memo && v.memo) p.memo = v.memo;
  });
  return Object.values(by).map(p => Object.assign(p, { rate: avg(p.rates) }));
}
const famRate = k => avg(famOf(k).map(p => p.rate).filter(x => x > 0));
const famWent = k => F.list.some(v => vk(v.key) === vk(k));
async function loadFamily() {
  try { const j = await api(S.conn, { act: 'family' }); F.list = j.visits || []; F.share = j.share || F.share; F.ok = true; }
  catch (e) { F.ok = false; }   // 예전 웹 앱(1.2.3 이하)이면 가족 기능 숨김
}
async function saveShare(sh) {
  try { const j = await api(S.conn, { act: 'share', share: sh }); F.share = j.share || sh; toast('공유 설정을 바꿨어요'); }
  catch (e) { toast('공유 설정을 못 바꿨어요 — 웹 앱 버전을 확인해 주세요'); }
}
const markOf = k => vIdx().mark.get(vk(k)) || null;
const tabOf = r => r.식당ID ? 'db' : r.구분 ? 'etc' : 'yt';

/** 시트에서 받은 기록 + 아직 못 올린 이 기기 기록 (지우는 중인 것은 뺌) */
function mergeMine(j, mine) {
  const del = new Set(lsJ('matjip.delq', [])), left = mine.filter(v => v.sync !== true), ids = new Set(left.map(v => v.id));
  V.person = j.person || ''; V.err = '';
  return fixAgain((j.visits || []).filter(v => !ids.has(v.id) && !del.has(v.id)).map(v => Object.assign({ sync: true }, v)).concat(left));
}
const NETERR = /^(net|timeout|http)$/;
/** 데이터를 처음 받은 뒤(또는 열쇠 종류가 바뀐 뒤) 기록 불러오기 */
async function loadMine() {
  if (V.busy || V.role === S.role) return;
  V.busy = true; V.role = S.role; V.list = fixAgain(lsJ(VKEY, []));
  if (S.role) {
    try {
      // 이 기기에만 있던 것 먼저 올림. 하나가 안 올라가도 나머지와 받아오기는 계속 (12/23: 여기서 멈춰 다른 기기 기록이 안 보였음)
      for (const v of V.list.filter(x => x.sync !== true)) { try { await api(S.conn, { act: 'visit', v }); v.sync = true; vSave(); } catch (e) { if (NETERR.test(e.message)) throw e; } }
      for (const id of lsJ('matjip.delq', [])) { try { await api(S.conn, { act: 'delVisit', id }); lsW('matjip.delq', lsJ('matjip.delq', []).filter(x => x !== id)); } catch (e) { if (NETERR.test(e.message)) throw e; } }
      const j = await api(S.conn, { act: 'visits' });
      V.list = mergeMine(j, V.list); vSave();
      V.at = Date.now(); await loadFamily();
    } catch (e) { V.local = e.message === 'readonly'; V.err = e.message; V.at = V.at || 1; }   // 예전 웹 앱: 이 기기에만
  }
  V.busy = false;
  if (window.refresh) refresh();
}
/** 켜 둔 화면으로 돌아오면 다른 기기에서 남긴 기록을 다시 받음 (2분에 한 번까지). 못 올린 기록은 그대로 둠 */
async function pullMine() {
  if (V.busy || !V.at || Date.now() - V.at < 120000 || document.hidden) return;
  V.at = Date.now(); const was = V.list, n = was.length;
  try {
    const j = await api(S.conn, { act: 'visits' }); if (V.list !== was || was.length !== n) return;   // 받는 사이에 고쳤으면 그쪽이 먼저
    const sig = l => l.map(v => ['id', 'date', 'time', 'kind', 'rate', 'again', 'menu', 'memo', 'who'].map(k => v[k] || '').join('|')).sort().join('\n'), now = mergeMine(j, was);
    if (sig(now) === sig(was)) return;
    V.list = now; vSave(); if (S.view !== 'detail' && !SHEET && window.refresh) refresh();   // 쓰던 칸이 지워지지 않게 상세·시트에서는 다음에 그릴 때
  } catch (e) { }
}
document.addEventListener('visibilitychange', pullMine); addEventListener('focus', pullMine);
/** 돌려주는 값: 시트에 못 올려서 알림을 띄웠으면 false (이 기기엔 저장됨) */
async function saveVisit(v) {
  ordFreeze();
  let ok = true;
  v.at = Date.now();
  const i = V.list.findIndex(x => x.id === v.id);
  if (i >= 0) V.list[i] = v; else V.list.push(v);
  vSave();
  if (S.role) {
    try { await api(S.conn, { act: 'visit', v }); v.sync = true; }
    catch (e) { v.sync = false; if (e.message !== 'readonly') { ok = false; toast('시트에 못 올렸어요 — 이 기기엔 저장됨 (다음에 다시 올림)'); } }
    vSave();
  }
  return ok;
}
async function delVisit(id) {
  ordFreeze(); V.list = V.list.filter(x => x.id !== id); vSave();
  if (S.role) try { await api(S.conn, { act: 'delVisit', id }); } catch (e) { if (e.message !== 'readonly') lsW('matjip.delq', lsJ('matjip.delq', []).concat(id)); }
}
/** 찜(북마크) 켜고 끄기 — [찜·방문]에 종류=찜 줄 하나 */
let MARKQ = Promise.resolve();
async function toggleMark(r) {
  const k = keyOf(r), m = markOf(k); ordFreeze();
  // 화면은 바로 바꾸고 시트에는 뒤에서 순서대로 (빨리 두 번 눌러도 안 꼬이게)
  if (m) { V.list = V.list.filter(x => x.id !== m.id); vSave(); toast('저장 해제'); MARKQ = MARKQ.then(() => delVisit(m.id)); }
  else { const v = { id: vid(), date: today(), key: k, name: fullName(r), tab: TABN[tabOf(r)], who: '', kind: '찜', time: '', menu: '', memo: '', again: '', rate: '' }; V.list.push(v); vSave(); popMark('mark:' + k); toast('저장했어요'); MARKQ = MARKQ.then(() => V.list.some(x => x.id === v.id) ? saveVisit(v) : null); }
  if (window.refresh) refresh();
  return MARKQ;
}

/* ───── 발자국 평점 (0.5점 단위) — Stitch v2_2 ───── */
const PAW_GAP = 150, PAW_OUT = 70, PAW_HALF = 1 / 3;   // 한 걸음 간격(ms): 찍힐 때 / 지워질 때. PAW_HALF = 한 칸에서 반점이 되는 왼쪽 폭 (반반이면 반점이 너무 잘 나옴, 바보)
function pawPicker(val, onChange, size) {
  let cur = +val || 0;
  const label = h('span', 'text-[13px] font-bold text-toss-navy tabular-nums');
  const fills = [], slots = [], ghosts = [];   // ghosts = 빈 자리 표시. 점수가 조금이라도 들어간 칸에서는 안 보임 (바보)
  for (let i = 0; i < 5; i++) {
    const f = h('span', 'paw-fill absolute inset-0 flex items-center justify-center pointer-events-none', ic('pets-f', `text-[${size || 24}px] text-toss-navy`));
    fills.push(f);
    const g = h('span', 'inline-flex', ic('pets-f', `text-[${size || 24}px] text-toss-muted/30`)); ghosts.push(g);
    slots.push(h('div', 'relative flex-1 min-h-9 inline-flex items-center justify-center', [g, f]));
  }
  /** 이미 찍힌 발자국을 누름: 점수를 내리거나 같은 점수를 다시 눌러도 누른 발자국은 꾹 눌림 (바보) */
  let down = null, up1 = null;
  const press = () => { const f = fills[Math.ceil(cur) - 1]; if (f && !calm()) f.animate([{ transform: 'none' }, { transform: 'scale(0.72)', offset: 0.35 }, { transform: 'scale(0.72)', offset: 0.5, easing: 'ease-out' }, { transform: 'none' }], 420); };
  /** was = 바꾸기 전 점수: 늘면 앞에서부터 한 걸음씩 눈에 꾹 찍히고, 줄면 뒤에서부터 빠짐 */
  const paint = was => {
    if (down) [[down, cur <= 0], [up1, cur >= 5]].forEach(([b, off]) => { b.disabled = off; b.style.opacity = off ? '0.35' : ''; });   // 더 못 내리고 올리면 흐리게
    rollSet(label, cur ? `${cur.toFixed(1)} / 5.0` : '안 매김');
    const move = was != null && was !== cur && !calm(), up = cur > was, from = Math.floor(Math.min(was || 0, cur)), to = Math.ceil(Math.max(was || 0, cur)) - 1;
    fills.forEach((f, i) => { const d = cur - i, hit = move && i >= from && i <= to, wait = hit ? (up ? (i - from) * PAW_GAP : (to - i) * PAW_OUT) : 0;
      f.getAnimations().forEach(a => a.cancel());
      f.style.transition = move && !up && d >= 0.5 ? `clip-path 160ms cubic-bezier(0.22,1,0.36,1) ${wait}ms` : '';
      const g = ghosts[i], half = (was || 0) - i >= 0.5;   // half = 이미 반이 찍혀 있던 칸
      g.getAnimations().forEach(a => a.cancel()); g.style.opacity = d >= 0.5 ? '0' : '';
      if (hit && up && !half) g.animate([{ transform: 'none', opacity: 1 }, { transform: 'scale(0.72)', opacity: 0 }], { duration: 147, delay: wait, fill: 'backwards' });   // 빈 자리도 같이 눌리며 사라짐 → 뒤에 안 비침
      if (hit && !up && d < 0.5) {   // 지워질 때: 뒤에서부터 살짝 작아지며 옅어지고, 빈 자리가 돌아옴
        const c = half && (was - i) < 1 ? 'inset(0 50% 0 0)' : 'inset(0 0 0 0)';
        f.animate([{ transform: 'none', opacity: 1, clipPath: c }, { transform: 'scale(0.8)', opacity: 0, clipPath: c }], { duration: 200, delay: wait, easing: 'cubic-bezier(0.22,1,0.36,1)', fill: 'backwards' });
        g.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 180, delay: wait + 100, easing: 'ease-out', fill: 'backwards' });
      }
      if (hit && up) f.animate([   // 바보가 고른 B: 제자리에서 꾹 눌려 자국이 생김
        Object.assign({ transform: 'scale(1)', opacity: half ? 1 : 0 }, half ? { clipPath: 'inset(0 50% 0 0)' } : {}),
        Object.assign({ transform: 'scale(0.72)', opacity: 1, offset: 0.35 }, half ? { clipPath: 'inset(0 0 0 0)' } : {}),
        { transform: 'scale(0.72)', opacity: 1, offset: 0.5, easing: 'ease-out' },
        { transform: 'none', opacity: 1 }], { duration: 420, delay: wait, fill: 'backwards' });
      f.style.clipPath = d >= 1 ? 'inset(0 0 0 0)' : d >= 0.5 ? 'inset(0 50% 0 0)' : 'inset(0 100% 0 0)'; });
    if (move && !up) press();
  };
  const set = v => { const was = cur; cur = v <= 0 ? 0 : Math.max(0.5, Math.min(5, Math.round(v * 2) / 2)); if (cur === was) return; paint(was); onChange(cur); };
  const track = h('div', 'flex-1 flex items-center justify-between touch-none select-none cursor-pointer', slots, { role: 'slider', 'aria-label': '내 평점', 'aria-valuemin': '0', 'aria-valuemax': '5', tabindex: '0' });
  let drag = false;
  const at = x => { const b = track.getBoundingClientRect(); const p = Math.max(0.01, Math.min(4.99, (x - b.left) / b.width * 5)), i = Math.floor(p); set(i + (p - i < PAW_HALF ? 0.5 : 1)); };
  track.addEventListener('pointerdown', e => { drag = true; try { track.setPointerCapture(e.pointerId); } catch (x) { } const was = cur; at(e.clientX); if (cur === was) press(); });
  track.addEventListener('pointermove', e => { if (drag) at(e.clientX); });
  track.addEventListener('pointerup', () => { drag = false; });
  track.addEventListener('pointercancel', () => { drag = false; });
  track.addEventListener('keydown', e => { if (e.key === 'ArrowRight') set(cur + 0.5); if (e.key === 'ArrowLeft') set(cur - 0.5); });
  const step = (d, t) => btn('w-8 h-8 rounded-xl bg-toss-card text-toss-body text-[16px] font-bold shadow-sm inline-flex items-center justify-center shrink-0', t, () => set(cur + d), { 'aria-label': `0.5점 ${d > 0 ? '높이기' : '낮추기'}` });
  down = step(-0.5, '−'); up1 = step(0.5, '+'); paint();
  return { label, box: h('div', 'bg-toss-fill rounded-2xl px-2 py-2 flex items-center justify-between gap-1', [down, track, up1]) };
}

/** 방문 기록 남기기 시트 (Stitch v2_2 A-2). mode: new · edit · plan(예정 → 방문) · quick(여행 중 빠른 기록) */
function visitSheet(r, rec, mode, after) {
  const k = keyOf(r);
  const n = rec ? Object.assign({}, rec) : { id: vid(), date: '', key: k, name: fullName(r), tab: TABN[tabOf(r)], who: '', time: '', menu: '', memo: '', again: '', rate: '' };
  if (mode !== 'edit' && mode !== 'fill') n.date = mode === 'plan' && n.date && n.date <= today() ? n.date : today();
  if (mode === 'quick' && !n.time) n.time = new Date(Date.now() + 9 * 3600e3).toISOString().slice(11, 16);
  n.kind = '방문';
  const field = (label, input) => h('label', 'bg-toss-fill rounded-2xl p-3.5 flex flex-col gap-0.5', [h('span', 'text-[12px] font-semibold text-toss-muted', label), input]);
  const inCls = 'bg-transparent border-0 p-0 text-[15px] font-bold text-toss-ink tabular-nums w-full';
  const d = h('input', inCls, null, { type: 'date', value: n.date || '' });
  const t = h('input', inCls, null, { type: 'time', value: n.time || '' });
  const known = WHO.slice(0, -1).includes(n.who);
  let who = known ? n.who : n.who ? '기타' : '';
  const etc = h('input', 'w-full min-h-11 rounded-2xl bg-toss-fill border-0 px-3.5 text-[14px] text-toss-ink placeholder:text-toss-muted', null, { placeholder: '누구랑 (짧게)', maxlength: '20', value: known ? '' : n.who || '', 'aria-label': '누구랑 직접 쓰기' });
  etc.hidden = who !== '기타';
  const pick = (list, getv, setv, icons) => {
    const box = h('div', 'grid grid-cols-3 gap-2');
    const draw = () => box.replaceChildren(...list.map(w => btn('min-h-10 rounded-2xl text-[13px] inline-flex items-center justify-center gap-1 ' + (getv() === w ? PICK_ON : PICK_OFF),
      [icons && icons[w] ? ic(icons[w], 'text-[16px]') : null, h('span', '', w)], () => { setv(getv() === w ? '' : w); draw(); }, { 'aria-pressed': String(getv() === w) })));
    draw(); return box;
  };
  const whoBox = pick(WHO, () => who, v => { who = v; etc.hidden = who !== '기타'; if (!etc.hidden) etc.focus(); }, { 기타: 'more_horiz' });
  const againBox = pick(AGAIN, () => n.again, v => { n.again = v; });
  const paw = pawPicker(n.rate, v => { n.rate = v ? String(v) : ''; });
  const inp = (ph, v, max) => h('input', 'w-full min-h-11 rounded-2xl bg-toss-fill border-0 px-3.5 text-[14px] text-toss-ink placeholder:text-toss-muted', null, { type: 'text', placeholder: ph, value: v || '', maxlength: String(max) });
  const menu = inp('먹은 메뉴 (예: ' + (cut(menuText(r).split(',')[0], 14) || '대표 메뉴') + ')', n.menu, 120), memo = inp('메모 한 줄', n.memo, 200);
  const ok = btn('w-full min-h-12 rounded-2xl bg-toss-blue text-white text-[15px] font-bold', '방문 기록 저장', async () => {
    n.date = d.value; n.time = t.value; n.who = who === '기타' ? etc.value.trim().slice(0, 20) || '기타' : who;
    n.menu = menu.value.trim(); n.memo = memo.value.trim();
    const sent = await morphBtn(ok, () => saveVisit(n)); if (inSheet(ok)) closeSheet(); if (sent) toast('방문 기록 저장'); if (after) after(); if (window.refresh) refresh();
  });
  const body = [
    mode === 'new' ? btn('w-full min-h-11 px-4 rounded-2xl bg-toss-blue-soft text-toss-bluet text-[13px] font-bold flex items-center justify-between gap-2 text-left', [h('span', 'inline-flex items-center gap-2 min-w-0', [ic('edit_note', 'text-[18px] shrink-0'), h('span', 'truncate', '한 줄로 기록 (예: 어제 4점, 또 갈래)')]), ic('chevron_right', 'text-[18px] shrink-0')], () => { closeSheet('reuse'); lineSheet(r); }) : null,
    h('div', 'grid grid-cols-2 gap-2.5', [field('날짜', d), field('시각', t)]),
    h('div', 'flex flex-col gap-2', [h('span', 'text-[12px] font-bold text-toss-muted', '누구랑'), whoBox, etc]),
    h('div', 'flex flex-col gap-2', [h('div', 'flex items-center justify-between', [h('span', 'text-[12px] font-bold text-toss-muted', ['내 평점 ', h('span', 'font-medium', '(0.5점 단위)')]), paw.label]), paw.box]),
    h('div', 'flex flex-col gap-2', [h('span', 'text-[12px] font-bold text-toss-muted', '만족도'), againBox]),
    menu, memo, ok
  ].filter(Boolean);
  if (rec && mode === 'edit') {   // 지우기는 두 번 눌러야 (실수 방지)
    const del = confirmBtn('vdel:' + rec.id, 'w-full min-h-11 rounded-2xl bg-toss-red-soft text-toss-red text-[14px] font-bold', '이 기록 지우기', '한 번 더 누르면 지워요', async () => {
      await delVisit(rec.id); closeSheet(); toast('기록 지움'); if (window.refresh) refresh();
    });
    body.push(del);
  }
  sheet(mode === 'quick' ? fullName(r) + ' 빠른 기록' : '방문 기록 남기기', mode === 'edit' ? '기록 고치기' : mode === 'plan' ? '예정 → 방문' : mode === 'quick' ? null : fullName(r), body);
}

/** 유튜브·기타 가게 재방문 + 우리DB에 없음 → [편입후보] 탭에 보내기 (주인만) */
function queueBtn(r) {
  const k = keyOf(r), v = visitsOf(k)[0];
  if (isDb(r) || !v || v.again !== '재방문' || r.우리DB || S.role !== 'w') return null;
  const sent = lsJ(QKEY, []).includes(k);
  const b = btn('w-full min-h-11 rounded-2xl text-[14px] font-bold ' + (sent ? 'bg-toss-fill text-toss-muted' : 'bg-toss-blue-soft text-toss-bluet'), sent ? '검증 후보로 보냄' : '검증 후보로 보내기', async () => {
    b.disabled = true; b.textContent = '보내는 중…';
    try {
      await api(S.conn, { act: 'queue', q: { key: k, name: r.식당, addr: r.주소, country: r.나라, area: r.권역, food: r.음식문화 || r.구분, tags: r.메뉴태그, video: (r.영상링크 || '').split(/\s+/)[0], again: v.again, memo: join(v.menu, v.memo) } });
      lsW(QKEY, lsJ(QKEY, []).concat(k)); b.textContent = '검증 후보로 보냄 (시트 [편입후보] 탭)';
    } catch (e) { b.disabled = false; b.textContent = '못 보냄 — 다시'; }
  });
  b.disabled = sent;
  return b;
}

/* ───── 한 줄로 방문 기록 (Stitch 10차 9) ─────
   "어제 소문난불백 4점, 또 갈래" → 날짜·가게·평점·만족도·누구랑·메뉴를 정해 둔 말로 읽음 (AI 없음) → 확인 카드 → 기록. 확인 없이 저장하지 않음 */
const LINE_AGAIN = [['비추', /(?:비추|별로|다신|다시는|실망|최악|맛없|노맛)\S*/], ['재방문', /(?:또\s*(?:갈|가고|올|오고|가야|방문)|재방문|다시\s*(?:갈|가고|올|방문)|강추|최고|존맛|맛있었)\S*/], ['경험', /(?:괜찮|그냥|보통|무난|한\s*번이면|경험|쏘쏘|그럭저럭)\S*/]];
const LINE_WHO = [['혼자', /혼자\S*|혼밥\S*/], ['가족', /(?:가족|부모님|엄마|아빠|애들|아이들|와이프|남편)\S*/], ['연인', /(?:여친|남친|애인|연인|데이트)\S*/], ['친구', /친구\S*/], ['직장·모임', /(?:회사|직장|동료|회식|모임)\S*/]];
const LINE_FILL = /^(갔다|갔어|갔음|갔다옴|다녀옴|다녀왔어|다녀왔음|다녀왔다|방문|방문함|방문했어|먹었어|먹음|먹었다|왔어|옴|에서|가서|감|맛있었어|좋았어|였어|이었어|ㅎㅎ|ㅋㅋ|또|안|좀|정말|진짜|너무|완전|와|과|하고|함|했음|했어|점심에|저녁에)$/;
const DOW_K = '일월화수목금토';
/** 날짜 말 → { date, label, src } (지난 날 기준) */
function lineDate(t) {
  const back = n => kstDate(-n), dow = new Date(today() + 'T12:00:00+09:00').getDay();
  const R = [
    [/그저께|그제|엊그제/, () => [back(2), '그저께']],
    [/어젯밤|어제|어저께/, () => [back(1), '어제']],
    [/오늘|아까|방금/, () => [today(), '오늘']],
    [/(\d{1,2})\s*일\s*전/, m => [back(+m[1]), m[1] + '일 전']],
    [/지난\s*주\s*([일월화수목금토])요일?/, m => [kstDate(-((dow + 6) % 7) - 7 + (DOW_K.indexOf(m[1]) + 6) % 7), '지난주']],
    [/(\d{1,2})\s*(?:\/|\.|월\s*)(\d{1,2})\s*일?/, m => { const y = +today().slice(0, 4); let d = `${y}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`; if (d > today()) d = (y - 1) + d.slice(4); return [d, '']; }],
    [/([일월화수목금토])요일/, m => [back((dow - DOW_K.indexOf(m[1]) + 7) % 7), '']]
  ];
  for (const [re, f] of R) { const m = t.match(re); if (m) { const [date, label] = f(m); if (/^\d{4}-\d{2}-\d{2}$/.test(date) && !isNaN(Date.parse(date))) return { date, label, src: m[0] }; } }
  return null;
}
function lineTime(t) {
  let m = t.match(/(아침|점심|저녁|밤|오전|오후|낮)?\s*(\d{1,2})\s*시(?:\s*(반|\d{1,2}\s*분))?/);
  if (m) { let hh = +m[2]; if (/저녁|밤|오후/.test(m[1] || '') && hh < 12) hh += 12; else if (m[1] === '낮' && hh < 6) hh += 12;
    if (hh < 24) return { time: String(hh).padStart(2, '0') + ':' + (m[3] === '반' ? '30' : m[3] ? String(parseInt(m[3])).padStart(2, '0') : '00'), src: m[0] }; }
  m = t.match(/아침|브런치|점심|저녁|야식/);
  return m ? { time: { 아침: '08:30', 브런치: '11:00', 점심: '12:00', 저녁: '18:30', 야식: '22:00' }[m[0]], src: m[0] } : null;
}
function lineRate(t) {
  const m = t.match(/(?:평점|별점|별)?\s*(\d(?:\.\d)?)\s*점|(?:평점|별점)\s*(\d(?:\.\d)?)|별\s*(\d)\s*개|★+/);
  if (!m) return null;
  const v = m[0].trim().startsWith('★') ? m[0].trim().length : +(m[1] || m[2] || m[3]);
  return v > 0 ? { rate: Math.max(0.5, Math.min(5, Math.round(v * 2) / 2)), src: m[0] } : null;
}
/** 남은 말 → 가게 후보 (이름에 다 들어가는 곳). 뒤 말을 하나씩 떼며 다시 찾음 */
function lineStore(words) {
  const P = pool().concat(offRows());
  const tries = [words, words.map(w => w.replace(/(에서|에|은|는|이|가|을|를|도|랑|하고)$/, '')).filter(Boolean)];
  for (let cut = 0; cut < Math.min(3, words.length); cut++) for (const ws of tries) {
    const q = ws.slice(0, ws.length - cut).join(' '); if (!q) continue;
    const f = search(P, q, TEXT_COLS), names = f.nameHit ? f.rows.filter(r => f.nameHit.has(r)) : [];
    if (!names.length) continue;
    const exact = names.filter(r => nm_(r.이름 || r.식당 || '') === nm_(q) || nm_(fullName(r)) === nm_(q));
    const list = (exact.length ? exact : names).slice().sort((a, b) => visitsOf(keyOf(b)).length - visitsOf(keyOf(a)).length || recScore(b) - recScore(a));
    return { q, left: words.slice(ws.length - cut), cands: list.slice(0, 3), one: exact.length === 1 || names.length === 1 };
  }
  return { q: words.join(' '), left: [], cands: [], one: false };
}
/** 한 줄 → 확인 카드들 [{ status: ok·pick·none, r, cands, q, date:{date,label}, time, rate, again, who, menu, dup }]. fixed = 가게가 정해진 경우 */
function lineParse(text, fixed) {
  const chunks = String(text).split(/[,，\n]|그리고/).map(x => x.trim()).filter(Boolean), cards = [];
  let date = null, pend = {};
  const val = o => Object.fromEntries(Object.entries(o).filter(([, v]) => v));
  const merge = (c, o) => { for (const [k, v] of Object.entries(val(o))) if (!c[k]) c[k] = v; };
  const menuFrom = (c, left) => { if (!c.r || c.menu) return; const mt = menuText(c.r) || ''; const w = left.find(x => x.length > 1 && mt.includes(x)); if (w) c.menu = w; };
  for (const ch of chunks) {
    let x = ' ' + ch + ' '; const o = {};
    const rt = lineRate(x); if (rt) { o.rate = rt.rate; x = x.replace(rt.src, ' '); }   // 점수 먼저 ('4.5점'이 4월 5일로 읽히지 않게)
    const dd = lineDate(x); if (dd) { o.date = dd; date = dd; x = x.replace(dd.src, ' '); }
    const tm = lineTime(x); if (tm) { o.time = tm.time; x = x.replace(tm.src, ' '); }
    for (const [a, re] of LINE_AGAIN) { const m = x.match(re); if (m) { o.again = a; x = x.replace(m[0], ' '); break; } }
    for (const [w, re] of LINE_WHO) { const m = x.match(re); if (m) { o.who = w; x = x.replace(m[0], ' '); break; } }
    const mn = x.match(/([가-힣A-Za-z]{2,})\s*(?:먹었|먹음|먹고|시켰|주문)\S*/); if (mn) { o.menu = mn[1]; x = x.replace(mn[0], ' '); }
    const words = x.replace(/[.!?~^]+/g, ' ').split(/\s+/).filter(w => w && !LINE_FILL.test(w));
    if (fixed) { if (!cards.length) cards.push(Object.assign({ status: 'ok', r: fixed }, val(o))); else merge(cards[0], o); menuFrom(cards[0], words); continue; }
    const st = words.length ? lineStore(words) : null;
    if (st && st.cands.length) { const c = Object.assign({ q: st.q, status: st.one ? 'ok' : 'pick', r: st.one ? st.cands[0] : null, cands: st.cands }, pend, val(o)); pend = {}; menuFrom(c, st.left); cards.push(c); }
    else if (st && (o.rate || o.again || !cards.length)) { cards.push(Object.assign({ q: st.q, status: 'none', cands: [] }, pend, val(o))); pend = {}; }
    else if (cards.length) merge(cards[cards.length - 1], o);
    else Object.assign(pend, val(o));
  }
  cards.forEach(c => { c.date = c.date || date || { date: today(), label: '오늘' }; c.dup = !!(c.r && V.list.some(v => v.kind === '방문' && vkey(v) === vk(keyOf(c.r)) && v.date === c.date.date)); });
  return cards;
}
function lineSheet(fixed) {
  let cards = [], tm = 0;
  const inp = h('input', 'w-full bg-transparent border-0 p-0 text-[15px] font-semibold text-toss-ink placeholder:text-toss-muted', null, { type: 'text', placeholder: fixed ? '어제 4점, 또 갈래' : '어제 소문난불백 4점, 또 갈래', maxlength: '200', enterkeyhint: 'done', 'aria-label': '한 줄 기록' });
  const list = h('div', 'flex flex-col gap-2.5'), foot = h('div', 'flex items-center gap-2');
  const ready = () => cards.filter(c => c.status === 'ok' && c.r);
  const recOf = c => ({ id: vid(), date: c.date.date, key: keyOf(c.r), name: fullName(c.r), tab: TABN[tabOf(c.r)], who: c.who || '', kind: '방문', time: c.time || '', menu: c.menu || '', memo: '', again: c.again || '', rate: c.rate ? String(c.rate) : '' });
  const fix = btn('min-h-12 px-4 rounded-2xl bg-toss-fill text-toss-ink text-[14px] font-bold inline-flex items-center gap-1 shrink-0', [ic('edit', 'text-[16px]'), h('span', '', '고쳐서 기록')], () => { const c = ready()[0]; if (!c) return; closeSheet('reuse'); visitSheet(c.r, recOf(c), 'fill'); });
  const ok = btn('', '기록', async () => {
    const vs = ready().map(recOf); if (!vs.length) return;
    closeSheet(); ordFreeze(); V.list.push(...vs); vSave(); if (window.refresh) refresh();
    toast(vs.length > 1 ? `${vs.length}곳을 방문으로 남겼어요` : '방문으로 남겼어요', '되돌리기', async () => { for (const v of vs) await delVisit(v.id); toast('되돌렸어요'); if (window.refresh) refresh(); });
    for (const v of vs) await saveVisit(v);   // 이 기기엔 바로, 시트엔 하나씩
  });
  const paintFoot = () => { const n = ready().length; ok.textContent = n ? n + '곳 기록' : '기록'; ok.disabled = !n; ok.className = 'flex-1 min-h-12 rounded-2xl text-[15px] font-bold tabular-nums ' + (n ? 'bg-toss-blue text-white' : 'bg-toss-fill text-toss-muted'); fix.hidden = !(n === 1 && cards.length === 1); };
  const cardEl = c => {
    const e = h('div', 'rounded-2xl bg-toss-fill p-4 flex flex-col gap-3');
    const offBtn = () => btn('w-full min-h-11 rounded-2xl bg-toss-blue-soft text-toss-bluet text-[14px] font-bold', '이 이름으로 기록', () => { c.r = offRow(c.q); c.status = 'ok'; draw(); paintFoot(); });
    const draw = () => {
      const dl = h('span', 'text-[12px] font-semibold text-toss-muted shrink-0 tabular-nums', dayLabel(c.date.date) + (c.date.label ? ' · ' + c.date.label : ''));
      if (c.status === 'none') return e.replaceChildren(h('div', 'flex items-start justify-between gap-2', [h('p', 'text-[14px] font-bold text-toss-ink break-keep', `'${c.q}'${josa(c.q, '은', '는').slice(c.q.length)} 목록에 없는 곳이에요`), dl]),
        offBtn(),
        btn('w-full min-h-11 rounded-2xl bg-toss-card text-toss-bluet text-[14px] font-bold inline-flex items-center justify-center gap-1.5', [ic('search', 'text-[18px]'), h('span', '', '가게 찾기')], () => { closeSheet('reuse'); SQ.q = c.q; openSearch(); }));
      if (c.status === 'pick') return e.replaceChildren(h('div', 'flex items-start justify-between gap-2', [h('p', 'text-[14px] font-bold text-toss-ink break-keep', `'${c.q}' 비슷한 가게가 ${c.cands.length}곳 있어요`), dl]),
        h('div', 'flex flex-col gap-1.5', c.cands.map(r => btn('w-full min-h-11 px-3.5 py-2 rounded-2xl bg-toss-card text-left flex items-center justify-between gap-2', [h('span', 'min-w-0', [h('span', 'block text-[14px] font-bold text-toss-ink truncate', fullName(r)), h('span', 'block text-[12px] text-toss-muted truncate', join(areaOf(r), cultOf(r)))]), h('span', 'text-[12px] font-bold text-toss-bluet shrink-0', '이 가게')],
          () => { c.r = r; c.status = 'ok'; c.dup = V.list.some(v => v.kind === '방문' && vkey(v) === vk(keyOf(r)) && v.date === c.date.date); draw(); paintFoot(); }))), offBtn());
      const r = c.r, lab = h('span', 'text-[13px] font-bold tabular-nums shrink-0 ' + (c.rate ? 'text-toss-bluet' : 'text-toss-muted'), c.rate ? c.rate.toFixed(1) + '점' : '평점 없음');
      const paw = pawPicker(c.rate, v => { c.rate = v || 0; rollSet(lab, c.rate ? c.rate.toFixed(1) + '점' : '평점 없음'); lab.className = 'text-[13px] font-bold tabular-nums shrink-0 ' + (c.rate ? 'text-toss-bluet' : 'text-toss-muted'); }, 22);
      paw.box.classList.replace('bg-toss-fill', 'bg-toss-card'); paw.box.classList.add('flex-1', 'min-w-0');
      const extra = [c.who, c.menu, c.time].filter(Boolean);
      e.replaceChildren(...[
        h('div', 'flex items-start justify-between gap-2', [h('div', 'min-w-0', [h('p', 'text-[16px] font-bold text-toss-ink truncate', fullName(r)), h('p', 'text-[12px] text-toss-muted truncate', join(areaOf(r), cultOf(r)))]), dl]),
        h('div', 'flex items-center gap-2.5', [paw.box, lab]),
        h('div', 'grid grid-cols-3 gap-2', AGAIN.map(a => btn('min-h-10 rounded-2xl text-[13px] ' + (c.again === a ? PICK_ON : 'bg-toss-card text-toss-body border border-transparent font-semibold'), a, () => { c.again = c.again === a ? '' : a; draw(); }, { 'aria-pressed': String(c.again === a) }))),
        extra.length ? h('div', 'flex items-center gap-1.5 flex-wrap', extra.map(x => h('span', 'h-7 px-2.5 rounded-lg bg-toss-card border border-toss-line text-[12px] font-semibold text-toss-body inline-flex items-center', x))) : null,
        c.dup ? h('p', 'text-[12px] font-semibold text-toss-muted', '이 날 이 가게 기록이 이미 있어요') : null].filter(Boolean));
    };
    draw(); return e;
  };
  const run = () => { cards = inp.value.trim() && S.data.db ? lineParse(inp.value, fixed) : []; list.replaceChildren(...cards.map(cardEl)); paintFoot(); };
  inp.addEventListener('input', () => { clearTimeout(tm); tm = setTimeout(run, 220); });
  inp.addEventListener('keydown', e => { if (e.key === 'Enter') { clearTimeout(tm); run(); inp.blur(); } });
  foot.append(fix, ok); paintFoot();
  sheet('한 줄로 기록', fixed ? fullName(fixed) + ' · 날짜·점수·기분을 적어 주세요' : '가게 이름, 점수, 기분을 적으면 아래에서 확인할 수 있어요', [h('label', 'flex items-center gap-2.5 bg-toss-fill rounded-2xl px-4 min-h-12', [ic('edit', 'text-[18px] text-toss-muted shrink-0'), inp]), list, foot]);
  setTimeout(() => inp.focus(), 80);
}
