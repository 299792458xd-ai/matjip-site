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
/** 가게별 기록 묶음. 목록을 그릴 때 가게마다 기록 전체를 훑지 않게 한 번만 묶음 — 그 순간의 작업이 끝나면 버려서 옛 값이 안 남음 */
let VIDX = null;
function vIdx() {
  if (VIDX && VIDX.src === V.list && VIDX.n === V.list.length) return VIDX;
  VIDX = { src: V.list, n: V.list.length, visit: new Map(), mark: new Map() };
  V.list.forEach(v => {
    if (v.kind === '찜') { if (!VIDX.mark.has(v.key)) VIDX.mark.set(v.key, v); return; }
    if (v.kind === '예정') return;
    const a = VIDX.visit.get(v.key); a ? a.push(v) : VIDX.visit.set(v.key, [v]);
  });
  VIDX.visit.forEach(a => a.sort((x, y) => vKey(y).localeCompare(vKey(x))));
  queueMicrotask(() => { VIDX = null; });
  return VIDX;
}
const visitsOf = k => (vIdx().visit.get(k) || []).slice();
/** 예정: 지난 지 7일 안 된 것만 (시트 줄은 안 지움) */
function plansOf(k) {
  const lim = new Date(Date.now() + 9 * 3600e3 - 7 * 864e5).toISOString().slice(0, 10);
  return V.list.filter(v => v.key === k && v.kind === '예정' && (v.date || '') >= lim).sort((a, b) => (a.date || '').localeCompare(b.date || ''));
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
  F.list.filter(v => v.key === k).sort((a, b) => String(b.date).localeCompare(String(a.date))).forEach(v => {
    const p = by[v.person] || (by[v.person] = { person: v.person, n: 0, rates: [], menu: '', memo: '' });
    p.n++; if (+v.rate > 0) p.rates.push(+v.rate); if (!p.menu && v.menu) p.menu = v.menu; if (!p.memo && v.memo) p.memo = v.memo;
  });
  return Object.values(by).map(p => Object.assign(p, { rate: avg(p.rates) }));
}
const famRate = k => avg(famOf(k).map(p => p.rate).filter(x => x > 0));
const famWent = k => F.list.some(v => v.key === k);
async function loadFamily() {
  try { const j = await api(S.conn, { act: 'family' }); F.list = j.visits || []; F.share = j.share || F.share; F.ok = true; }
  catch (e) { F.ok = false; }   // 예전 웹 앱(1.2.3 이하)이면 가족 기능 숨김
}
async function saveShare(sh) {
  try { const j = await api(S.conn, { act: 'share', share: sh }); F.share = j.share || sh; toast('공유 설정을 바꿨어요'); }
  catch (e) { toast('공유 설정을 못 바꿨어요 — 웹 앱 버전을 확인해 주세요'); }
}
const markOf = k => vIdx().mark.get(k) || null;
const tabOf = r => r.식당ID ? 'db' : r.구분 ? 'etc' : 'yt';

/** 데이터를 처음 받은 뒤(또는 열쇠 종류가 바뀐 뒤) 기록 불러오기 */
async function loadMine() {
  if (V.busy || V.role === S.role) return;
  V.busy = true; V.role = S.role; V.list = fixAgain(lsJ(VKEY, []));
  if (S.role) {
    try {
      for (const v of V.list.filter(x => x.sync !== true)) { await api(S.conn, { act: 'visit', v }); v.sync = true; vSave(); }   // 이 기기에만 있던 것 먼저 올림
      for (const id of lsJ('matjip.delq', [])) await api(S.conn, { act: 'delVisit', id });
      lsW('matjip.delq', []);
      const j = await api(S.conn, { act: 'visits' });
      V.person = j.person || ''; V.list = fixAgain((j.visits || []).map(v => Object.assign({ sync: true }, v))); vSave();
      await loadFamily();
    } catch (e) { V.local = e.message === 'readonly'; }   // 예전 웹 앱: 이 기기에만
  }
  V.busy = false;
  if (window.refresh) refresh();
}
async function saveVisit(v) {
  v.at = Date.now();
  const i = V.list.findIndex(x => x.id === v.id);
  if (i >= 0) V.list[i] = v; else V.list.push(v);
  vSave();
  if (S.role) {
    try { await api(S.conn, { act: 'visit', v }); v.sync = true; }
    catch (e) { v.sync = false; if (e.message !== 'readonly') toast('시트에 못 올렸어요 — 이 기기엔 저장됨 (다음에 다시 올림)'); }
    vSave();
  }
}
async function delVisit(id) {
  V.list = V.list.filter(x => x.id !== id); vSave();
  if (S.role) try { await api(S.conn, { act: 'delVisit', id }); } catch (e) { if (e.message !== 'readonly') lsW('matjip.delq', lsJ('matjip.delq', []).concat(id)); }
}
/** 찜(북마크) 켜고 끄기 — [찜·방문]에 종류=찜 줄 하나 */
async function toggleMark(r) {
  const k = keyOf(r), m = markOf(k);
  if (m) { await delVisit(m.id); toast('저장 해제'); }
  else { await saveVisit({ id: vid(), date: today(), key: k, name: fullName(r), tab: TABN[tabOf(r)], who: '', kind: '찜', time: '', menu: '', memo: '', again: '', rate: '' }); toast('저장했어요'); }
  if (window.refresh) refresh();
}

/* ───── 발자국 평점 (0.5점 단위) — Stitch v2_2 ───── */
function pawPicker(val, onChange, size) {
  let cur = +val || 0;
  const label = h('span', 'text-[13px] font-bold text-toss-navy tabular-nums');
  const fills = [], slots = [];
  for (let i = 0; i < 5; i++) {
    const f = h('span', 'paw-fill absolute inset-0 flex items-center justify-center pointer-events-none', ic('pets-f', `text-[${size || 24}px] text-toss-navy`));
    fills.push(f);
    slots.push(h('div', 'relative flex-1 min-h-9 inline-flex items-center justify-center', [ic('pets-f', `text-[${size || 24}px] text-toss-muted/30`), f]));
  }
  const paint = () => {
    label.textContent = cur ? `${cur.toFixed(1)} / 5.0` : '안 매김';
    fills.forEach((f, i) => { const d = cur - i; f.style.clipPath = d >= 1 ? 'inset(0 0 0 0)' : d >= 0.5 ? 'inset(0 50% 0 0)' : 'inset(0 100% 0 0)'; });
  };
  const set = v => { cur = v <= 0 ? 0 : Math.max(0.5, Math.min(5, Math.round(v * 2) / 2)); paint(); onChange(cur); };
  const track = h('div', 'flex-1 flex items-center justify-between touch-none select-none cursor-pointer', slots, { role: 'slider', 'aria-label': '내 평점', 'aria-valuemin': '0', 'aria-valuemax': '5', tabindex: '0' });
  let drag = false;
  const at = x => { const b = track.getBoundingClientRect(); set(Math.ceil(Math.max(0.05, Math.min(1, (x - b.left) / b.width)) * 10) / 2); };
  track.addEventListener('pointerdown', e => { drag = true; try { track.setPointerCapture(e.pointerId); } catch (x) { } at(e.clientX); });
  track.addEventListener('pointermove', e => { if (drag) at(e.clientX); });
  track.addEventListener('pointerup', () => { drag = false; });
  track.addEventListener('pointercancel', () => { drag = false; });
  track.addEventListener('keydown', e => { if (e.key === 'ArrowRight') set(cur + 0.5); if (e.key === 'ArrowLeft') set(cur - 0.5); });
  const step = (d, t) => btn('w-8 h-8 rounded-xl bg-toss-card text-toss-body text-[16px] font-bold shadow-sm inline-flex items-center justify-center shrink-0', t, () => set(cur + d), { 'aria-label': `0.5점 ${d > 0 ? '높이기' : '낮추기'}` });
  paint();
  return { label, box: h('div', 'bg-toss-fill rounded-2xl px-2 py-2 flex items-center justify-between gap-1', [step(-0.5, '−'), track, step(0.5, '+')]) };
}

/** 방문 기록 남기기 시트 (Stitch v2_2 A-2). mode: new · edit · plan(예정 → 방문) · quick(여행 중 빠른 기록) */
function visitSheet(r, rec, mode, after) {
  const k = keyOf(r);
  const n = rec ? Object.assign({}, rec) : { id: vid(), date: '', key: k, name: fullName(r), tab: TABN[tabOf(r)], who: '', time: '', menu: '', memo: '', again: '', rate: '' };
  if (mode !== 'edit') n.date = mode === 'plan' && n.date && n.date <= today() ? n.date : today();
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
    n.menu = menu.value.trim(); n.memo = memo.value.trim(); ok.disabled = true;
    await saveVisit(n); closeSheet(); toast('방문 기록 저장'); if (after) after(); if (window.refresh) refresh();
  });
  const body = [
    h('div', 'grid grid-cols-2 gap-2.5', [field('날짜', d), field('시각', t)]),
    h('div', 'flex flex-col gap-2', [h('span', 'text-[12px] font-bold text-toss-muted', '누구랑'), whoBox, etc]),
    h('div', 'flex flex-col gap-2', [h('div', 'flex items-center justify-between', [h('span', 'text-[12px] font-bold text-toss-muted', ['내 평점 ', h('span', 'font-medium', '(0.5점 단위)')]), paw.label]), paw.box]),
    h('div', 'flex flex-col gap-2', [h('span', 'text-[12px] font-bold text-toss-muted', '만족도'), againBox]),
    menu, memo, ok
  ];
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
