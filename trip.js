'use strict';
/* 여행 탭 (Stitch v2_5 타임라인 · v2_7 시트 5~10)
   담기 → 순서(꾹 눌러 끌기) → 카카오 길찾기로 시간 계산(결과 그대로) → 영업시간 검사 → 여행 중 체크
   저장: 여행은 이 기기에 / 쓰기 열쇠면 시트 [여행] 탭에도 (직접 누를 때만)
   일차(1.2.7): 장소마다 uid(카드 구분, 같은 장소를 여러 번 담을 수 있음)와 day(몇 일차). 날마다 따로 계산. 결과는 d.stops와 같은 순서(v:2)
   카카오 정책: 카카오에서 찾은 외부 장소는 이름·장소 ID·링크만 저장 (좌표·주소는 계산할 때 다시 받음). 내 위치 좌표는 어디에도 저장 안 함 */

const TKEY = 'matjip.trips', CKEY = 'matjip.cur', OLD_DKEY = 'matjip.draft', STAY = 60, DAYS = '일월화수목금토', RECALC_MS = 3500;
const T = { list: null, sheet: [], geo: new Map(), tab: 'line', day: 0, miss: new Map(), edit: false, pending: false, busy: false, timer: 0, msg: '' };
const KIND_LOOK = {   // Stitch v2_5: 종류별 색
  식당: ['restaurant', 'bg-toss-blue-soft text-toss-bluet', 'text-toss-bluet'], 카페: ['local_cafe', 'bg-toss-amber-soft text-toss-amber', 'text-toss-amber'],
  관광: ['attractions', 'bg-toss-teal-soft text-toss-teal', 'text-toss-teal'], 숙소: ['hotel', 'bg-toss-purple-soft text-toss-purple', 'text-toss-purple'],
  주차: ['local_parking', 'bg-toss-slate-soft text-toss-slate', 'text-toss-slate'], 기타: ['more_horiz', 'bg-toss-slate-soft text-toss-slate', 'text-toss-slate']
};
const look = k => KIND_LOOK[k] || KIND_LOOK.기타;
const MODES = [['car', '자동차', 'directions_car'], ['walk', '도보', 'directions_walk'], ['transit', '대중교통', 'directions_transit']];

function kstDate(add) { return new Date(Date.now() + 9 * 3600e3 + (add || 0) * 864e5).toISOString().slice(0, 10); }
function newTrip(name, date, mode) {
  return { id: 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), name: name || '', date: date || kstDate(1), time: '09:00', start: 'first', mode: mode || 'car', stops: [], result: null };
}
/** 저장용 사본: 외부 장소 좌표·주소, 출발 좌표, 카카오 주차장 결과는 뺌 */
function storable(d) {
  const c = JSON.parse(JSON.stringify(d));
  c.stops = c.stops.map(s => s.ext ? { tab: 'ext', key: s.key, kind: s.kind, label: s.label, name: s.name, ext: true, url: s.url, stay: s.stay, from: s.from, memo: s.memo, uid: s.uid, day: s.day, plan: s.plan } : s);
  if (c.result) delete c.result.parking;
  if (c.byMode) Object.values(c.byMode).forEach(x => { if (x.result) delete x.result.parking; });
  return c;
}
const newUid = () => 'u' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const dayOf = s => s.day || 1;
const nDays = d => Math.max(1, d.days || 1, ...d.stops.map(dayOf));
const addDate = (ds, n) => ds ? new Date(Date.parse(ds + 'T12:00:00+09:00') + n * 864e5 + 9 * 3600e3).toISOString().slice(0, 10) : '';
const dayDate = (d, k) => addDate(d.date, k - 1);
const dayTime = (d, k) => k === 1 ? d.time : (d.times && d.times[k]) || '09:00';
function setDayTime(d, k, v) { if (k === 1) d.time = v; else (d.times = d.times || {})[k] = v; }
const located = s => isFinite(s.x) && isFinite(s.y) && !!s.x && !!s.y;
const inKr = p => p && p.x >= 124 && p.x <= 132 && p.y >= 33 && p.y <= 39;
/** 장소마다 uid·일차를 채우고 일차 순으로 맞춤. old = 예전(1.2.6까지) 저장본: 장소키를 uid로 써서 여행 중 체크가 이어짐 */
function norm(d, old) {
  const used = new Set();
  d.stops.forEach(s => { if (!s.uid || used.has(s.uid)) s.uid = old && !used.has(s.key) ? s.key : newUid(); used.add(s.uid); s.day = dayOf(s); });
  d.stops = d.stops.map((s, i) => [s, i]).sort((a, b) => a[0].day - b[0].day || a[1] - b[1]).map(x => x[0]);
  if (d.result && d.result.v !== 2) { d.result = null; delete d.byMode; }
  return d;
}
/** '지금 시간·지금 위치에서 시작' — 그날만 유효 */
const nowOf = d => d.now && d.now.date === today() && d.stops.some(s => s.uid === d.now.uid) ? d.now : null;
function withGeo(s) { const g = s.ext && T.geo.get(s.key); if (g) Object.assign(s, g); return s; }
function addExt(it) { T.geo.set(it.key, { x: it.x, y: it.y, addr: it.addr }); return it; }
function trips() {
  if (T.list) return T.list;
  T.list = lsJ(TKEY, []);
  const old = lsJ(OLD_DKEY, null);   // v0.9 초안 → 여행 목록으로 옮김
  if (old && old.stops && old.stops.length && !T.list.some(t => t.id === old.id)) T.list.unshift(old);
  try { localStorage.removeItem(OLD_DKEY); } catch (e) { }
  T.list.forEach(t => { t.mode = t.mode || 'car'; norm(t, true); t.stops.forEach(withGeo); });
  return T.list;
}
function draft() {
  const l = trips(), id = lsJ(CKEY, '');
  let d = l.find(t => t.id === id);
  if (!d) { d = l[0] || newTrip('', '', 'car'); if (!l.includes(d)) l.unshift(d); lsW(CKEY, d.id); }
  return d;
}
function saveDraft() {
  lsW(TKEY, trips().filter(t => t.stops.length || t.name || t.id === lsJ(CKEY, '')).slice(0, 40).map(storable));
  const n = draft().stops.length, b = $('tabTripN'); if (b) b.textContent = n ? String(n) : '';
}
function useTrip(t) { if (!trips().includes(t)) trips().unshift(t); norm(t); lsW(CKEY, t.id); T.edit = false; T.day = 0; saveDraft(); }

/* ───── 담기 (맛집 탭 카드·상세에서) ───── */
const kindOfRow = r => !r.구분 ? '식당' : /카페|디저트/.test(r.구분) ? '카페' : /관광|시장/.test(r.구분) ? '관광' : /숙소/.test(r.구분) ? '숙소' : /식당/.test(r.구분) ? '식당' : '기타';
const rowKind = r => r.구분 ? kindOfRow(r) : cafeOf(r) ? '카페' : '식당';
function pickItem(r) {
  const kind = rowKind(r);
  return { tab: r.식당ID ? 'db' : r.구분 ? 'etc' : 'yt', key: keyOf(r), kind, name: fullName(r),
    x: parseFloat(r.경도), y: parseFloat(r.위도), addr: r.주소 || '', hours: r.영업시간 || '', closed: r.정기휴무 || '',
    label: cultOf(r) || r.구분 || '', area: areaOf(r), menu: cut(menuText(r), 30), rate: rateLine(r).split(' · ')[0] || '',
    park: parkOf(r).k, parkText: parkOf(r).t, stay: kind === '숙소' ? 0 : STAY };
}
const inCount = (t, k) => t.stops.filter(s => s.key === k || s.from === k).length;
const inTrip = (t, k) => inCount(t, k) > 0;
/** 새 장소가 들어갈 일차: 보고 있는 일차, '전체'면 마지막 장소가 있는 일차 */
function targetDay(d) { return T.day && d === draft() ? Math.min(T.day, nDays(d)) : d.stops.length ? dayOf(d.stops[d.stops.length - 1]) : 1; }
/** 코스에 넣기 (같은 장소도 또 넣을 수 있음) */
function putStop(d, it, o) {
  o = o || {}; it.uid = newUid(); it.day = o.day || targetDay(d);
  const at = d.stops.findIndex(s => dayOf(s) > it.day);
  d.stops.splice(at < 0 ? d.stops.length : at, 0, it); ENTER.add(it.uid); changed(d, true, '장소 추가');
  return it;
}
function tripHas(r) { return inTrip(draft(), keyOf(r)); }
/** [여행 +]: 여행이 하나면 바로 넣고 빼기, 여러 개면 고르는 시트 (Stitch v2_7 #5) */
function tripPick(r) {
  const others = trips().filter(t => t !== draft() && (t.stops.length || t.name));
  if (!others.length) return tripToggle(draft(), r);
  const k = keyOf(r), status = t => t.go ? '여행 중' : (t.date || '') >= today() ? '예정' : '지난 여행';
  sheet('어느 여행에 담을까요?', null, [
    h('div', 'flex flex-col gap-2', [draft()].concat(others).slice(0, 8).map(t => {
      const has = inTrip(t, k);
      return btn('w-full p-3.5 rounded-2xl flex items-center justify-between gap-2 ' + (has ? 'bg-toss-blue-soft text-toss-bluet' : 'bg-toss-fill text-toss-ink'), [
        h('div', 'text-left min-w-0', [h('p', 'text-[15px] font-bold truncate', t.name || '새 여행'), h('p', 'text-[12px] ' + (has ? 'font-medium' : 'text-toss-muted'), `${status(t)} · ${dotDate(t.date)} · 장소 ${t.stops.length}곳`)]),
        h('span', 'h-7 px-2.5 rounded-xl text-[12px] font-bold inline-flex items-center justify-center shrink-0 ' + (has ? 'bg-toss-card text-toss-bluet' : 'bg-toss-blue text-white'), has ? '포함됨 · 빼기' : '+ 담기')
      ], () => { closeSheet(); tripToggle(t, r); });
    })),
    btn('w-full min-h-11 rounded-2xl bg-toss-fill text-toss-ink text-[14px] font-bold inline-flex items-center justify-center gap-1.5', [ic('add', 'text-[18px] text-toss-bluet'), h('span', '', '새 여행 만들어서 담기')], () => { closeSheet('reuse'); newTripSheet(r); })
  ]);
}
async function tripToggle(t, r) {
  const k = keyOf(r), n = inCount(t, k);
  if (n > 1) return toast(`${n}번 담겨 있어요 — 여행 탭 [편집]에서 밀어서 빼 주세요`);
  if (n) { t.stops = t.stops.filter(s => s.key !== k && s.from !== k); changed(t, true, '장소 빠짐'); toast(`${t.name || '여행'}에서 뺐어요`); return refresh(); }
  const it = await itemOf(r); if (!it) return;
  putStop(t, it); toast(`${t.name || '여행'}에 담았어요 · ${t.stops.length}곳`); refresh();
}
const nm_ = x => String(x || '').replace(/[\s·()（）\-&,.']/g, '').toLowerCase();
/** 가게 줄 → 코스에 넣을 장소. 좌표가 없으면 카카오에서 이름+주소로 찾음: 딱 맞는 곳이 하나면 바로, 아니면 고르게 함 */
async function itemOf(r) {
  if (coordOf(r)) return pickItem(r);
  toast('카카오에서 위치 찾는 중…', null, null, true);
  let f;
  try { f = await kakaoFind(fullName(r), r.주소 || '', r.권역 || r.동네 || ''); }
  catch (e) { toast(e.message === 'quota' ? '오늘 카카오 검색 한도를 다 썼어요' : '카카오 검색 실패 — 다시 눌러 주세요'); return null; }
  hideToast();
  const make = p => Object.assign(pickItem(r), addExt({ tab: 'ext', key: 'k:' + p.id, from: keyOf(r), x: +p.x, y: +p.y, addr: p.addr, ext: true, url: p.url }));
  if (f.hit.length === 1) return make(f.hit[0]);
  const list = (f.hit.length ? f.hit : f.all).slice(0, 6);
  if (!list.length) { toast('카카오에 없는 이름이에요 — 여행 탭 [지도에서 찾기]로 다른 이름을 넣어 보세요'); return null; }
  return new Promise(ok => sheet('어느 곳이 맞아요?', f.hit.length ? '맞는 곳이 여러 곳이에요' : '주소가 딱 맞는 곳이 없어요',
    [h('div', 'flex flex-col gap-2', list.map(p => btn('w-full p-3.5 rounded-2xl bg-toss-fill text-left', [h('p', 'text-[15px] font-bold text-toss-ink', p.name), h('p', 'text-[12px] text-toss-muted', p.addr)], () => { ok(make(p)); closeSheet(); })))], { onClose: () => ok(null) }));
}
/** 카카오에서 가게 찾기: 좁은 검색어부터 점점 넓게(이름+동네 → 이름만 → 지점·괄호 뗀 이름). 맞는 곳이 나오면 멈춤.
    전엔 '이름+주소 앞 두 마디' 한 번만 찾아서, 지점 이름이나 괄호가 붙으면 '못 찾았어요'가 떴음 */
async function kakaoFind(name, addr, area) {
  const a = addr.split(/\s+/).filter(Boolean), a2 = a.slice(0, 2).join(' ') || area, gu = a[1] || area;
  const bare = name.replace(/\(.*?\)|（.*?）/g, ' ').replace(/\s+\S*점$/, '').replace(/\s+/g, ' ').trim() || name;
  const qs = [...new Set([name + ' ' + a2, bare + ' ' + a2, bare + ' ' + gu, name, bare].map(x => x.trim().slice(0, 40)))].filter(x => x.length >= 2);
  const all = new Map(); let hit = [];
  for (const q of qs) {
    const j = await api(S.conn, { act: 'search', q });
    (j.places || []).forEach(p => { if (!all.has(p.id)) all.set(p.id, p); });
    const ps = [...all.values()], like = p => nm_(p.name).includes(nm_(bare)) || nm_(bare).includes(nm_(p.name));
    hit = ps.filter(p => like(p) && sameAddr(addr, p.addr));
    if (!hit.length && gu) { const eq = ps.filter(p => nm_(p.name) === nm_(name) && String(p.addr).split(/\s+/).includes(gu)); if (eq.length === 1) hit = eq; }   // 번지 표기가 달라도 이름과 구가 같은 곳이 하나뿐이면
    if (hit.length) break;
  }
  return { hit, all: [...all.values()] };
}
const SIDO_S = { 경상남: '경남', 경상북: '경북', 전라남: '전남', 전라북: '전북', 충청남: '충남', 충청북: '충북', 강원: '강원', 경기: '경기', 제주: '제주' };
const addrTok = a => String(a || '').replace(/\(.*?\)/g, ' ').split(/[\s,]+/).filter(x => x.length > 1 || /\d/.test(x))
  .map((x, i) => i ? x : x.replace(/(특별자치시|특별자치도|특별시|광역시)$/, '').replace(/^(.+)도$/, (m, p) => SIDO_S[p] || m));
/** 우리 주소와 카카오 주소가 같은 곳인지: 같은 낱말이 3개 이상이고 그중 번지(숫자)가 있음 */
function sameAddr(a, b) {
  const tb = addrTok(b), com = addrTok(a).filter(x => tb.includes(x));
  return com.length >= 3 && com.some(x => /\d/.test(x));
}
/** 바뀌면: 결과 지우고 저장, 여행 탭이 보이면 3.5초 뒤 다시 계산 */
function changed(t, recalc, why) {
  t = t || draft(); norm(t); t.result = staleOf(t);
  if (!t.stops.length) { delete t.days; delete t.times; if (t === draft()) T.day = 0; }   // 다 빼면 숨은 빈 일차가 남지 않게
  saveDraft();
  if (t === draft()) T.msg = '';   // 예전 오류 문구가 남지 않게
  if (t === draft() && recalc) { T.why = why || '순서 변경됨'; T.pending = true; clearTimeout(T.timer); T.timer = setTimeout(() => { T.pending = false; if (S.view === 'trip') calc(); }, RECALC_MS); }
}

/** 바뀐 코스에 예전 결과를 uid로 옮겨 둠 (다시 계산할 때까지 흐리게). 시간·구간 줄이 한꺼번에 사라졌다 나타나며 출렁이지 않게 */
function staleOf(t) {
  const r = t.result; if (!r || !r.uids) return null;
  const at = new Map(r.uids.map((u, i) => [u, i])), n = t.stops.length;
  const o = Object.assign({}, r, { stale: true, uids: t.stops.map(x => x.uid), legs: Array(n).fill(null), times: Array(n).fill(null), parking: Array(n).fill(null), starts: {} });
  t.stops.forEach((x, i) => {
    const j = at.get(x.uid); if (j == null) return;
    o.times[i] = r.times[j]; o.parking[i] = (r.parking || [])[j] || null;   // 주차장은 저장하지 않아서(카카오 정책) 다시 열면 없음
    const pv = t.stops[i - 1]; if (pv && dayOf(pv) === dayOf(x) && at.get(pv.uid) === j - 1) o.legs[i] = r.legs[j];
    if (r.starts && r.starts[j]) o.starts[i] = r.starts[j];
  });
  return o;
}
/** 저장·복사에 쓸 결과 (흐린 옛 결과는 안 씀) */
const resOf = d => d.result && !d.result.stale ? d.result : null;
const pastDay = (d, k) => !!d.date && dayDate(d, k) < today();
const pastAll = d => pastDay(d, nDays(d));
/** 계산이 끝나 다시 그릴 때 손가락이 화면에 닿아 있으면 뗀 뒤에 (누르던 카드가 바뀌어 엉뚱한 게 눌리지 않게) */
let DT_WAIT = false;
function drawTripSoon() { if (T.down) DT_WAIT = true; else flipRows(drawTrip); }
document.addEventListener('pointerdown', () => { T.down = true; }, true);
const tUp = () => { T.down = false; if (DT_WAIT) { DT_WAIT = false; setTimeout(drawTrip, 80); } };
document.addEventListener('pointerup', tUp, true); document.addEventListener('pointercancel', tUp, true);
const dayLabel = ds => ds ? `${+ds.slice(5, 7)}.${+ds.slice(8, 10)}(${DAYS[new Date(ds + 'T12:00:00+09:00').getDay()]})` : '날짜 없음';
/** 직선 60km 넘는 이웃 구간 (서울↔대전 같은 실수 잡기) */
function farLegs(d) {
  const out = [], pts = d.stops.map(withGeo).filter(s => isFinite(s.x) && isFinite(s.y) && s.x && s.y);
  for (let i = 1; i < pts.length; i++) { if (dayOf(pts[i]) !== dayOf(pts[i - 1]) || (T.day && dayOf(pts[i]) !== T.day)) continue; const k = geoKm([pts[i - 1].y, pts[i - 1].x], [pts[i].y, pts[i].x]); if (k > 60) out.push([pts[i - 1], pts[i], k]); }
  return out;
}
/** 코스에서 빼기 (되돌리기 가능) */
function removeStop(d, uid) {
  const s = d.stops.find(x => x.uid === uid); if (!s) return;
  const el = [...document.querySelectorAll('#tStops .trip-item')].find(x => x.dataset.uid === uid);
  document.querySelectorAll('#tStops [data-for]').forEach(x => { if (x.dataset.for === uid) leaveEl(x, () => { }); });
  leaveEl(el, () => {
    const at = d.stops.indexOf(s); if (at < 0) return;
    d.stops.splice(at, 1); changed(d, true, '장소 빠짐'); drawTrip();
    toast(`'${s.name}' 뺐어요`, '되돌리기', () => { d.stops.splice(at, 0, s); ENTER.add(s.uid); changed(d, true, '장소 다시 넣음'); drawTrip(); });
  });
}

/* ───── 영업시간 검사 (시트 [영업시간]·[정기휴무] 글자 그대로 읽음) ───── */
const hm = (h_, m) => +h_ * 60 + +m;
const clock = m => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const RANGE = /(\d{1,2}):(\d{2})\s*[-~]\s*(?:다음\s*날\s*|익일\s*)?(\d{1,2}):(\d{2})/g;
function ranges_(t) { return [...String(t).matchAll(RANGE)].map(m => { const a = hm(m[1], m[2]); let b = hm(m[3], m[4]); if (b <= a) b += 1440; return [a, b]; }); }
/** 그날 영업 구간. 예: '월 11:20-22:00, 브레이크 14:30-17:00, 라스트오더 21:20' → 11:20-14:30, 17:00-22:00 */
function dayInfo(s, dateStr) {
  const day = DAYS[new Date(dateStr + 'T12:00:00+09:00').getDay()];
  if (s.closed && (new RegExp(day + '요일').test(s.closed) || String(s.closed).split(/[,\s]+/).includes(day))) return { off: true };
  if (!s.hours) return null;
  const seg_ = s.hours.split('|')[0].split(';').map(x => x.trim()).find(x => x.startsWith(day + ' '));
  if (!seg_) return null;
  let open = [], brk = [], last = null;
  for (const part of seg_.slice(day.length).split(',')) {
    const lo = part.match(/라스트\s*오더\s*(\d{1,2}):(\d{2})/);
    if (lo) { last = hm(lo[1], lo[2]); continue; }
    if (/브레이크|휴게|쉬는/.test(part)) brk.push(...ranges_(part).filter(([a, b]) => b - a < 1440));   // '00:00-00:00'은 브레이크 없음 (하루 종일로 읽혀 영업시간이 사라졌음)
    else open.push(...ranges_(part));
  }
  if (!open.length) return /휴무|휴업/.test(seg_) ? { off: true } : null;
  for (const [x, y] of brk) open = open.flatMap(([a, b]) => x >= b || y <= a ? [[a, b]] : [[a, x], [y, b]].filter(([p, q]) => q > p));
  if (!open.length) return null;
  if (last != null && last < open[0][0]) last += 1440;   // 라스트오더 00:30 같은 자정 넘김
  return { ranges: open, breaks: brk, last };
}
/** 도착 시각 기준 경고 [글자, 기다릴 분] — 시각이 없으면(도보·대중교통) 휴무만 */
function warnings(s, arrive, dateStr) {
  if (s.kind === '숙소' || s.kind === '주차') return [];
  const info = dayInfo(s, dateStr);
  if (!info) return [];
  if (info.off) return [['그날 휴무']];
  if (!arrive) return [];
  let a = hm(...arrive.slice(11).split(':'));
  const inR = x => info.ranges.find(([p, q]) => x >= p && x < q);
  let r = inR(a); if (!r && inR(a + 1440)) { a += 1440; r = inR(a); }
  const l = a + (+s.stay || 0);
  if (!r) {
    const br = info.breaks.find(([p, q]) => a >= p && a < q);
    const next = info.ranges.map(([x]) => x).filter(x => x > a).sort((p, q) => p - q)[0];
    const what = br ? `브레이크타임 (${clock(br[0])}-${clock(br[1])})` : `영업시간 아님 (${info.ranges.map(([x, y]) => clock(x) + '-' + clock(y)).join(', ')})`;
    return [[`도착 ${clock(a)} — ${what}`, next != null ? next - a : null]];
  }
  const w = [];
  if (info.last != null && a > info.last) w.push([`라스트오더 ${clock(info.last)} 지남`]);
  if (l > r[1]) w.push([`머무는 중 ${info.breaks.some(([p]) => p === r[1]) ? '브레이크' : '마감'} ${clock(r[1])}`]);
  return w;
}

/* ───── 계산 ───── */
/** 카카오 외부 장소의 좌표를 다시 받음 (저장 안 하니까). 못 찾은 장소만 돌려주고 나머지는 계속 계산 */
async function ensureGeo(d) {
  const lost = [];
  for (const s of d.stops.slice()) {
    if (!s.ext || located(s) || withGeo(s).x) continue;
    if (Date.now() - (T.miss.get(s.key) || 0) < 12e4) { lost.push(s); continue; }   // 방금 못 찾은 곳을 또 부르지 않음
    const nb = d.stops.find(x => x !== s && located(x) && inKr(x)), row = rowOfStop(s);
    const j = await api(S.conn, { act: 'place', id: String(s.key).replace(/^k:/, ''), name: s.name, hint: row ? String(row.주소 || '').split(/\s+/).slice(0, 2).join(' ') : '', near: nb ? { x: nb.x, y: nb.y } : null });
    if (!j.found) { T.miss.set(s.key, Date.now()); lost.push(s); continue; }
    Object.assign(s, addExt({ key: s.key, x: j.x, y: j.y, addr: j.addr }));
  }
  return lost;
}
function here() {
  return new Promise((ok, no) => {
    if (S.here) return ok({ x: S.here[1], y: S.here[0], name: '내 위치' });
    if (!navigator.geolocation) return no(new Error('위치를 못 써요'));
    navigator.geolocation.getCurrentPosition(p => { S.here = [p.coords.latitude, p.coords.longitude]; ok({ x: S.here[1], y: S.here[0], name: '내 위치' }); },
      () => no(new Error('위치를 못 가져왔어요 (권한 확인)')), { timeout: 15000, maximumAge: 300000 });
  });
}
const flat = (a, b) => { const R = Math.PI / 180, x = (b.x - a.x) * Math.cos((a.y + b.y) / 2 * R), y = b.y - a.y; return Math.hypot(x, y); };
/** 시간 계산: 일차마다 따로. 자동차는 카카오 결과 그대로, 도보·대중교통은 직선거리 어림.
    결과 v:2 = d.stops와 같은 순서의 legs(그 장소로 들어오는 구간)·times·parking, starts = 내 위치에서 출발하는 자리 */
async function calc() {
  const d = draft();
  if (!d.stops.length || T.busy) return;
  T.busy = true; T.msg = ''; drawTripSoon();
  let redo = false;
  try {
    const lost = await ensureGeo(d), sig = routeSig(d), stops = d.stops.slice(), n = stops.length, now = nowOf(d), msgs = [];
    const out = { v: 2, mode: d.mode, uids: stops.map(s => s.uid), legs: Array(n).fill(null), times: Array(n).fill(null), parking: Array(n).fill(null), starts: {}, lost: lost.map(s => s.uid), parkSrc: 'kakao', at: new Date().toISOString() };
    let meP = null;   // 내 위치 실패 → 시간을 다 지우지 않고 첫 장소부터 계산
    const me = () => meP || (meP = here().catch(() => { msgs.push('내 위치를 못 가져와서 첫 장소부터 계산했어요 (위치 권한 확인)'); return null; }));
    if (lost.length) msgs.push(`${lost.map(s => `'${s.name}'`).join(', ')} 위치를 못 찾아서 빼고 계산했어요`);
    for (let k = 1; k <= nDays(d); k++) {
      let idx = stops.map((s, i) => i).filter(i => dayOf(stops[i]) === k), date = dayDate(d, k), time = dayTime(d, k), start = null;
      const ni = now ? stops.findIndex(s => s.uid === now.uid) : -1;
      if (!idx.length) continue;
      if (idx.includes(ni)) { idx = idx.filter(i => i >= ni); date = now.date; time = now.time; start = await me(); }
      else if (d.start === 'here' && k === dayOf(stops[0])) start = await me();
      const ok = idx.filter(i => located(withGeo(stops[i]))); if (!ok.length) continue;
      const pts = (start ? [start] : []).concat(ok.map(i => stops[i])), off = start ? 1 : 0;
      const abroadDay = d.mode === 'car' && pts.some(p => !inKr(p));   // 카카오 길찾기는 국내만
      let legs, times, parking = [];
      if (d.mode !== 'car' || abroadDay || pts.length < 2) {
        legs = pts.slice(1).map((p, i) => { const line = Math.round(geoKm([pts[i].y, pts[i].x], [p.y, p.x]) * 10) / 10; return { ok: true, est: true, line, min: estMin(line, d.mode) }; });
        times = estTimes(date, time, pts, legs, !!start);
        if (abroadDay && pts.length > 1) msgs.push('해외는 카카오 길찾기가 안 돼서 직선거리로 어림했어요');
      } else if (ok.length > 12) { msgs.push(`${k}일차가 12곳을 넘어서 시간을 계산하지 못했어요`); continue; }
      else {
        const j = await api(S.conn, { act: 'route', date, time, start, priority: d.pri || 'RECOMMEND', noToll: !!d.noToll, stops: ok.map(i => ({ x: stops[i].x, y: stops[i].y, name: stops[i].name, stay: stops[i].stay })) });
        legs = j.legs; times = j.times; parking = j.parking || []; out.parkSrc = j.parkSrc || 'kakao';
        const bad = legs.filter(l => !l.ok).length;
        if (bad) msgs.push(`조회 실패 구간 ${bad}개 — 그 뒤 시간은 비워 둠 (추정으로 안 채움)`);
      }
      if (start) out.starts[ok[0]] = time;
      ok.forEach((i, j) => { out.times[i] = times[j + off] || null; out.parking[i] = parking[j + off] || null; const l = legs[j + off - 1]; if (l) out.legs[i] = l; });
    }
    if (routeSig(d) !== sig || d.mode !== out.mode) redo = !T.pending;   // 계산하는 사이에 코스가 바뀜 → 옛 결과를 붙이지 않음
    else { d.result = out; T.msg = [...new Set(msgs)].join(' · '); saveDraft(); }
  } catch (e) {
    T.msg = { nokakao: '카카오 키(KAKAO_KEY)가 스크립트 속성에 없어요', quota: '오늘 길찾기 호출 한도를 다 썼어요 — 내일 다시', request: '길찾기를 못 했어요 — 국내 장소인지, 날짜·출발 시각이 맞는지 확인해 주세요.', net: '인터넷 연결 확인' }[e.message] || e.message || '계산 실패';
  }
  T.busy = false;
  if (redo) return calc();
  if (draft() !== d) T.msg = '';
  drawTripSoon();
}
/** 이동수단 바꾸기: 시간을 지우지 않고 바로 다시 계산 (카드 출렁임 없게).
    도보·대중교통은 기기에서 바로 어림, 자동차는 같은 코스로 계산해 둔 게 있으면 그대로 */
function routeSig(d) { const w = nowOf(d); return [d.date, d.start, d.pri || '', d.noToll ? 1 : 0, w ? w.uid + w.time : ''].concat(Array.from({ length: nDays(d) }, (_, i) => dayTime(d, i + 1)), d.stops.map(s => s.uid + ':' + s.key + ':' + s.day + ':' + s.stay)).join('|'); }
function switchMode(d, v) {
  if (d.result && d.result.mode && !d.result.stale) { d.byMode = d.byMode || {}; d.byMode[d.result.mode] = { sig: routeSig(d), result: d.result }; }
  d.mode = v;
  const keep = d.byMode && d.byMode[v];
  if (keep && keep.sig === routeSig(d)) { d.result = keep.result; saveDraft(); return drawTrip(); }
  saveDraft();
  if (v !== 'car' && d.stops.length && !T.busy) return calc();   // 기기 안 계산이라 바로 끝남
  T.why = '이동 수단 바뀜'; drawTrip(); calc();
}
/** 직선거리 → 분 (어림): 도보 4.5km/h에 길 굽음 1.3배, 대중교통 22km/h·1.4배 + 갈아타기·기다림 12분, 자동차(해외) 35km/h·1.3배 */
function estMin(line, mode) { return mode === 'walk' ? Math.max(1, Math.round(line * 1.3 / 4.5 * 60)) : mode === 'car' ? Math.max(1, Math.round(line * 1.3 / 35 * 60 + 3)) : Math.max(8, Math.round(line * 1.4 / 22 * 60 + 12)); }
function estTimes(date, time, pts, legs, hasStart) {
  const fmt = ms => { const x = new Date(ms + 9 * 3600e3).toISOString(); return x.slice(0, 10) + ' ' + x.slice(11, 16); };
  const stay = pts.map((p, i) => hasStart && i === 0 ? 0 : +p.stay || 0), out = [];
  let t = new Date(date + 'T' + time + ':00+09:00').getTime();
  out.push({ arrive: fmt(t), leave: fmt(t + stay[0] * 6e4) }); t += stay[0] * 6e4;
  for (let i = 1; i < pts.length; i++) { const a = t + legs[i - 1].min * 6e4; out.push({ arrive: fmt(a), leave: fmt(a + stay[i] * 6e4) }); t = a + stay[i] * 6e4; }
  return out;
}
/** 최적화: 일차 안에서만 순서를 바꿈 (고른 일차, '전체'면 일차마다). 카카오 실제 운전 시간, 실패하면 직선거리.
    숙소: 그날 첫 장소면 그대로 첫 장소(체크아웃), 나머지 숙소는 맨 끝 */
async function autoOrder() {
  const d = draft(), days = T.day ? [T.day] : Array.from({ length: nDays(d) }, (_, i) => i + 1);
  if (T.busy) return;
  if (!days.some(k => d.stops.filter(s => dayOf(s) === k).length > 1)) return toast('하루에 두 곳 이상 담아야 해요');
  T.busy = true; drawTrip();
  let line = false;
  try {
    await ensureGeo(d);
    const me = d.start === 'here' ? await here().catch(() => null) : null, firstDay = dayOf(d.stops[0]);   // 위치 실패면 첫 장소부터
    for (const k of days) {
      const all = d.stops.filter(s => dayOf(s) === k), bad = all.filter(s => !located(s)), ok = all.filter(located);
      const head = ok.length > 1 && ok[0].kind === '숙소' ? ok.shift() : null, tail = ok.filter(s => s.kind === '숙소'), rest = ok.filter(s => s.kind !== '숙소');
      const from = head || (k === firstDay ? me : null), st = from && { x: from.x, y: from.y, name: from.name };
      let done = rest;
      if (rest.length >= 2) {
        try { const j = await api(S.conn, { act: 'order', start: st, stops: rest.map(s => ({ x: s.x, y: s.y, name: s.name })) }); done = j.order.map(i => rest[i]); }
        catch (e) { line = true; const left = rest.slice(); done = []; let cur = st || left.shift(); if (!st) done.push(cur); while (left.length) { left.sort((p, q) => flat(cur, p) - flat(cur, q)); cur = left.shift(); done.push(cur); } }
      }
      const order = (head ? [head] : []).concat(done, tail, bad).filter(s => d.stops.includes(s));
      d.stops = d.stops.filter(s => !order.includes(s)).concat(order); norm(d);
    }
    d.result = staleOf(d); saveDraft(); toast(line ? '카카오 조회 실패 — 직선거리로 순서를 정했어요' : '실제 운전 시간 기준으로 순서를 정했어요');
  } catch (e) { toast(e.message); }
  T.busy = false; calc();
}

/* ───── 끌기: 카드를 0.4초 누르면 그 일차 안에서 순서 이동, 편집 중 손잡이를 잡으면 바로 끌리고 다른 일차로도 감.
   밀어서 빼기는 편집 중에만 ───── */
const HOLD_MS = 400;
function dragSort(box, onDrop, onSwipe) {
  let tm = 0, st = null, raf = 0, lastY = 0;
  /* 바보가 고른 D: 지나가면 옆 카드가 통통 비켜나고, 놓으면 제자리에 쏙 들어감.
     자리는 집은 순간의 위치(offsetTop, 비켜난 만큼은 빼고)로만 계산 → 경계에서 떨리지 않음 */
  const SPRING = 'cubic-bezier(0.34,1.5,0.64,1)', DROP_MS = 340, GAP = 12;
  const measure = () => {
    st.kids = [...box.children].filter(x => x !== st.li && !x.classList.contains('swipe-bg') && !x.classList.contains('go-card')).map(e => ({ e, top: e.offsetTop, h: e.offsetHeight, card: e.classList.contains('trip-item'), head: e.classList.contains('day-head') }));
    st.top = st.li.offsetTop; st.h = st.li.offsetHeight;
    const all = st.kids.filter(x => x.card || x.head), day = st.li.dataset.day;
    st.items = all.filter(x => st.free ? x !== (all[0].head ? all[0] : null) : x.card && x.e.dataset.day === day);   // 맨 앞 일차 제목보다 위로는 못 감
    st.first = st.free && all[0] && all[0].head ? all[0].e.dataset.day : day;
  };
  /** 지금 들고 있는 자리 → { k: 앞에 있는 것 수, day, before: 이 카드 앞 } */
  const slot = () => {
    const y = st.top + st.dy, k = st.items.filter(x => { const mid = x.top + x.h / 2; return x.top > st.top ? y + st.h > mid : y >= mid; }).length;
    const head = st.items.slice(0, k).reverse().find(x => x.head), nx = st.items[k];
    return { k, day: head ? head.e.dataset.day : st.first, before: nx && nx.card ? nx.e : null };
  };
  /** 비켜날 칸과 놓을 자리. 이동 시간 줄은 바로 아래 카드와 같이 움직임 */
  const shift = k => {
    const k0 = st.items.filter(x => x.top < st.top).length, d = st.h + GAP;
    let lo = Infinity, hi = -Infinity, by = 0, to = st.top;
    if (k > k0) { const last = st.items[k - 1]; lo = st.top; hi = last.top; by = -d; to = last.top + last.h - st.h; }
    else if (k < k0) { let f = st.kids.indexOf(st.items[k]); while (f > 0 && !st.kids[f - 1].card && !st.kids[f - 1].head) f--; lo = st.kids[f].top; hi = st.top; by = d; to = lo; }
    st.kids.forEach(x => { const on = by && x.top >= lo && x.top <= hi; x.e.style.transition = calm() ? '' : `transform ${DROP_MS}ms ${SPRING}, opacity 160ms ease`; x.e.style.transform = on ? `translateY(${by}px)` : ''; });
    return to;
  };
  const place = () => {
    st.dy = lastY - st.y + window.scrollY - st.sy; st.li.style.transform = `translateY(${st.dy}px) scale(1.03)`;
    const s = slot(); if (s.k !== st.k) { st.k = s.k; st.to = shift(s.k); }
  };
  const loop = () => { if (!st || !st.on || st.drop) return; const hh = window.innerHeight; if (lastY < 90) window.scrollBy(0, -14); else if (lastY > hh - 120) window.scrollBy(0, 14); place(); raf = requestAnimationFrame(loop); };
  const end = () => {
    clearTimeout(tm); cancelAnimationFrame(raf); box.classList.remove('dragging');
    if (st) { if (st.on) T.noClick = Date.now() + 400; if (st.bg) st.bg.remove(); if (st.tag) st.tag.remove(); if (st.fly) st.fly.cancel(); st.li.classList.remove('lift'); st.li.style.transform = ''; (st.kids || []).forEach(x => { x.e.style.transition = ''; x.e.style.transform = ''; }); }
    st = null;
  };
  /** 놓기: 제자리로 들어간 뒤 저장. 다시 그려지며 이동 시간 줄이 바뀌어도 카드는 보던 자리에서 이어서 움직임 */
  const drop = () => {
    place(); const s = slot(), me = st, uid = st.li.dataset.uid; me.drop = true; cancelAnimationFrame(raf); if (me.tag) me.tag.remove();
    const done = () => {
      if (st !== me) return;
      const was = new Map([...document.querySelectorAll('#tStops .trip-item')].map(x => [x.dataset.uid, x.getBoundingClientRect().top]));
      end(); onDrop(uid, +s.day, s.before ? s.before.dataset.uid : null);
      if (!calm()) document.querySelectorAll('#tStops .trip-item').forEach(x => { const y = was.get(x.dataset.uid), dy = y == null ? 0 : y - x.getBoundingClientRect().top; if (Math.abs(dy) > 1) x.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], { duration: 200, easing: 'cubic-bezier(0.22,1,0.36,1)' }); });
    };
    if (calm()) return done();
    me.fly = me.li.animate([{ transform: `translateY(${me.dy}px) scale(1.03)` }, { transform: `translateY(${me.to - me.top}px)` }], { duration: DROP_MS, easing: SPRING, fill: 'both' });
    setTimeout(done, DROP_MS);
  };
  const lift = () => {
    if (!T.edit) { T.edit = true; box.querySelectorAll('.edit-only').forEach(x => { x.hidden = false; }); box.querySelectorAll('.view-only').forEach(x => { x.hidden = true; }); const eb = $('tEditBtn'); if (eb) eb.replaceWith(editBtn()); }
    st.on = true; st.li.classList.add('lift'); box.classList.add('dragging');
    st.tag = h('span', 'lift-tag', '순서 옮기는 중'); st.li.append(st.tag); measure(); st.dy = 0; st.to = st.top; st.k = slot().k; try { st.li.setPointerCapture(st.id); } catch (x) { }
    if (navigator.vibrate) navigator.vibrate(12);
    loop();
  };
  box.addEventListener('pointerdown', e => {
    if (e.button > 0 || st) return;
    const li = e.target.closest('.trip-item'); if (!li || e.target.closest('button,input,a')) return;
    st = { li, id: e.pointerId, x: e.clientX, y: e.clientY, sy: window.scrollY, on: false, free: T.edit && !!e.target.closest('.drag-h') }; lastY = e.clientY;
    if (st.free) lift(); else tm = setTimeout(lift, HOLD_MS);
  });
  box.addEventListener('pointermove', e => {
    if (!st || st.drop || e.pointerId !== st.id) return;
    lastY = e.clientY;
    const dx = e.clientX - st.x, dy = e.clientY - st.y;
    if (st.sw) { st.li.style.transform = `translateX(${dx < 0 ? dx : rubber(dx, 24)}px)`; return; }   // 오른쪽으로는 고무줄
    // 왼쪽으로 밀어서 빼기: 편집 중에만. 화면 왼쪽 가장자리(뒤로 가기 제스처)는 건드리지 않음
    if (T.edit && !st.on && st.x > 28 && dx < -12 && Math.abs(dx) > Math.abs(dy) * 1.5) {
      clearTimeout(tm); st.sw = true; try { st.li.setPointerCapture(st.id); } catch (x) { }
      st.bg = h('div', 'swipe-bg rounded-3xl bg-toss-red-soft text-toss-red text-[14px] font-bold', '빼기'); st.bg.style.top = st.li.offsetTop + 'px'; st.bg.style.height = st.li.offsetHeight + 'px'; box.append(st.bg);
      return;
    }
    if (!st.on && Math.hypot(dx, dy) > 8) end();
  });
  box.addEventListener('touchmove', e => { if (st && (st.on || st.sw)) e.preventDefault(); }, { passive: false });
  box.addEventListener('contextmenu', e => { if (st) e.preventDefault(); });
  box.addEventListener('pointerup', e => {
    if (!st || st.drop || e.pointerId !== st.id) return;
    if (st.sw) {
      const { li, bg } = st, dx = e.clientX - st.x; st = null; T.noClick = Date.now() + 400;
      li.style.transition = 'transform 200ms cubic-bezier(0.22,1,0.36,1)';
      if (dx < -90) { li.style.transform = 'translateX(-110%)'; setTimeout(() => { bg.remove(); onSwipe(li.dataset.uid); }, 190); }
      else { li.style.transform = ''; setTimeout(() => { li.style.transition = ''; bg.remove(); }, 220); }
      return;
    }
    if (st.on) drop(); else end(); });
  box.addEventListener('pointercancel', () => { if (st && !st.drop) end(); });
}
function moveStop(uid, day, before) {
  const d = draft(), was = d.stops.map(s => s.uid + s.day).join(), m = d.stops.find(s => s.uid === uid); if (!m) return;
  const rest = d.stops.filter(s => s !== m), oldDay = m.day; let at = before ? rest.findIndex(s => s.uid === before) : rest.findIndex(s => dayOf(s) > day);
  if (at < 0) at = rest.length;
  m.day = day; rest.splice(at, 0, m);
  if (rest.map(s => s.uid + s.day).join() === was) return;
  delete m.plan; d.stops = rest; changed(d, true, oldDay !== day ? `${day}일차로 옮김` : '순서 변경됨'); drawTrip();
}

/* ───── 여행 중 ───── */
const hhmm = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(11, 16);
function stopTime(i) {
  const d = draft(), r = d.result, t = r && r.times[i];
  if (!t || !t.arrive || !d.go) return t;
  // 여행 중 (아이디어 5): 지금 장소부터는 '지금 시각' 기준으로 늦어진 만큼 뒤로 밀어서 봄
  const cur = d.stops.findIndex(s => !d.go.done[s.uid]);
  if (cur < 0 || i < cur || dayOf(d.stops[i]) !== dayOf(d.stops[cur])) return t;
  const ct = r.times[cur], ms = x => new Date(x.replace(' ', 'T') + ':00+09:00').getTime();
  if (!ct || !ct.arrive || ct.arrive.slice(0, 10) !== today()) return t;   // 그날이 오늘일 때만 '지금 시각'으로 밀기
  const late = Date.now() - ms(ct.arrive);
  if (late <= 60e3 || late > 12 * 3600e3) return t;   // 12시간 넘게 늦으면 일정 자체가 안 맞는 것 — 밀지 않음
  const f = x => { if (!x) return x; const y = new Date(ms(x) + late + 9 * 3600e3).toISOString(); return y.slice(0, 10) + ' ' + y.slice(11, 16); };
  return { arrive: f(t.arrive), leave: f(t.leave), live: Math.round(late / 6e4) };
}
/** 그 장소에 가는 날짜 (영업시간 검사용) */
const stopDate = (d, s) => { const w = nowOf(d), a = w && d.stops.find(x => x.uid === w.uid); return a && dayOf(a) === dayOf(s) ? w.date : dayDate(d, dayOf(s)); };
function setDone(s, v) { const g = draft().go; g.last = g.last || []; if (v) { g.done[s.uid] = v; g.last.push(s.uid); } else delete g.done[s.uid]; g.ask = null; saveDraft(); drawTrip(); }
function rowOfStop(s) {
  const k = s.from || (s.ext ? '' : s.key); if (!k) return null;
  return [S.data.db, S.data.yt, S.data.etc].map(l => (l || []).find(r => keyOf(r) === k)).find(Boolean) || null;
}
/** 가게 줄. 목록에 없는 곳이면 기록용 줄 (숙소·주차장은 빼고) */
const visitRowOf = s => rowOfStop(s) || (s.kind === '숙소' || s.kind === '주차' ? null : offRow(s.name, s.from || s.key));
/** 상세를 열 수 있는 줄: 목록에 있거나, 없어도 내가 기록한 곳 */
const openRowOf = s => { const r = visitRowOf(s); return r && (rowOfStop(s) || visitsOf(keyOf(r)).length) ? r : null; };
/** 지금 가는 곳 = 여행 중 카드가 그 칸을 대신함 (바보가 고른 B). 다 마쳤으면 null */
const goStop = d => d.go ? d.stops.find(s => !d.go.done[s.uid]) || null : null;
/** 다시 그린 뒤 목록 칸이 제자리에서 스르륵 옮겨 가고, 새로 들어온 칸은 서서히 보임 */
function flipRows(run) { return flowY($('vTrip'), run); }
/** 여행 시작하기: 첫 가게 칸이 그 자리에서 여행 중 카드로 변함 (바보가 고른 B) */
function startTrip(d, me) {
  const old = [...document.querySelectorAll('#tStops .trip-item')].find(x => x.dataset.uid === d.stops[0].uid) || me, a = old.getBoundingClientRect(), move = !calm();
  const ghosts = move ? [me, document.querySelector('.go-late'), old === me ? null : old].filter(Boolean).map(e => { const r = e.getBoundingClientRect(), g = e.cloneNode(true); g.inert = true; g.classList.add('go-ghost'); Object.assign(g.style, { top: r.top + 'px', left: r.left + 'px', width: r.width + 'px', height: r.height + 'px' }); return g; }) : [];
  d.go = { done: {}, ask: null, last: [] }; T.depart = Date.now(); saveDraft(); drawTrip();
  const c = document.querySelector('.go-card'); if (!c) return;
  const b = c.getBoundingClientRect(), t = b.top - 12;
  if (t < 0) window.scrollBy({ top: t, behavior: move ? 'smooth' : 'auto' });   // 카드가 위로 가려졌을 때만 보이게
  if (!move) return;
  const o = { duration: 420, easing: 'cubic-bezier(0.32,0.72,0,1)' }, card = 'rgb(' + getComputedStyle(document.documentElement).getPropertyValue('--card') + ')';
  c.classList.add('growing');
  c.animate([{ marginTop: a.top - b.top + 'px', height: a.height + 'px', backgroundColor: card, borderColor: card }, { marginTop: '0px', height: b.height + 'px' }], o).onfinish = () => c.classList.remove('growing');
  [...c.children].forEach(x => x.animate([{ opacity: 0 }, { opacity: 0, offset: 0.28 }, { opacity: 1, offset: 0.8 }, { opacity: 1 }], { duration: 420 }));
  ghosts.forEach(g => { document.body.append(g); g.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 110, easing: 'ease-out', fill: 'forwards' }).onfinish = () => g.remove(); });
}
/** 여행 중 카드 (Stitch v2_5): 체크 → 그 자리에 기록 패널 → 저장/나중에 → 다음 장소로 넘어감 */
function focusCard() {
  const d = draft(), g = d.go, n = d.stops.length, cnt = d.stops.filter(s => g.done[s.uid]).length;
  const i = d.stops.findIndex(s => !g.done[s.uid]), s = d.stops[i];
  const pct = Math.round(100 * cnt / Math.max(1, n)), from = T.barFrom != null ? T.barFrom : pct; T.barFrom = null;
  const bar = h('div', 'bar-fill h-full rounded-full bg-toss-blue'); bar.style.width = from + '%';
  if (from !== pct) requestAnimationFrame(() => requestAnimationFrame(() => { bar.style.width = pct + '%'; }));
  const t = s && stopTime(i), legIn = s && d.result && d.result.legs[i];
  const row = s && openRowOf(s), vrow = s && visitRowOf(s), recOpen = s && g.rec === s.uid;
  const body = h('div', 'flex flex-col gap-4'), info = h('div', 'flex flex-col gap-3'), sw = T.swap; T.swap = null;   // 버튼은 안 움직이고 장소 정보만 바뀜 (바보)
  /** 다음 장소로: 다녀온 곳은 왼쪽으로 나가고 다음 곳이 오른쪽에서 옴 (바보가 고른 A). 되돌리기는 반대로 */
  const swapTo = dir => { T.swap = { dir, info, panel }; T.swapAt = Date.now(); T.barFrom = pct; };
  const busy = () => Date.now() - (T.swapAt || 0) < 320;   // 넘어가는 중에 또 눌러 두 곳이 넘어가는 것 막기
  const advance = v => { if (busy()) return; g.rec = null; T.recDraft = null; swapTo(1); flipRows(() => setDone(s, v)); };
  const check = () => {
    if (!s || busy()) return;
    if (vrow && !V.list.some(v => vkey(v) === vk(keyOf(vrow)) && v.date === today() && v.kind === '방문')) { g.rec = s.uid; T.recFresh = true; saveDraft(); drawTrip(); }
    else advance('done');
  };
  let panel = null;
  if (recOpen) {
    const rec = T.recDraft && T.recDraft.key === s.uid ? T.recDraft : (T.recDraft = { key: s.uid, rate: 0, memo: '' });   // 다시 그려져도 입력 유지
    const val = h('span', 'text-[13px] font-bold text-toss-bluet tabular-nums shrink-0', rec.rate ? `${rec.rate.toFixed(1)} / 5` : '안 매김');
    const paw = pawPicker(rec.rate, v => { rec.rate = v; rollSet(val, v ? `${v.toFixed(1)} / 5` : '안 매김'); }, 22);
    const memo = h('input', 'w-full h-10 rounded-xl bg-toss-fill border-0 px-3 text-[13px] text-toss-ink placeholder:text-toss-muted', null, { type: 'text', placeholder: '한줄 메모 남기기 (선택)', maxlength: '200', value: rec.memo, on: { input: e => { rec.memo = e.target.value; } } });
    const save = btn('min-h-10 px-2 rounded-xl bg-toss-blue text-white text-[13px] font-bold whitespace-nowrap', '저장하고 다음으로', async () => {
      const sent = await morphBtn(save, () => saveVisit({ id: vid(), date: today(), key: keyOf(vrow), name: fullName(vrow), tab: TABN[tabOf(vrow)], who: '', kind: '방문', time: hhmm(), menu: '', memo: memo.value.trim(), again: '', rate: rec.rate ? String(rec.rate) : '' }));
      if (sent) toast('방문 기록 저장 · 누구랑·만족도는 상세에서 고칠 수 있어요'); advance('done');
    });
    panel = h('div', 'acc go-panel' + (T.recFresh ? ' shut' : ''), h('div', '', h('div', 'bg-toss-card rounded-2xl p-4 flex flex-col gap-3 shadow-sm border border-toss-blue/25', [
      h('div', 'flex items-center justify-between gap-2', [
        h('div', 'flex items-center gap-1.5 min-w-0', [h('span', 'w-5 h-5 rounded-full bg-toss-green-soft text-toss-green inline-flex items-center justify-center shrink-0', ic('check', 'text-[14px]')), h('span', 'text-[13px] font-bold text-toss-ink truncate', s.name + ' · 방문 기록')]),
        val]),
      paw.box, memo,
      h('div', 'grid grid-cols-2 gap-2', [btn('min-h-10 px-2 rounded-xl bg-toss-fill text-toss-body text-[13px] font-semibold whitespace-nowrap', '나중에 · 다음으로', () => advance('done')), save])
    ])));
    if (T.recFresh) { T.recFresh = false; requestAnimationFrame(() => requestAnimationFrame(() => panel.classList.remove('shut'))); }
  }
  info.append(...[
    s ? h('div', 'go-row flex items-center justify-between gap-2', [
      h('div', 'flex items-center gap-3 min-w-0' + (row ? ' cursor-pointer' : ''), [h('div', 'w-12 h-12 rounded-2xl bg-toss-card text-toss-bluet flex items-center justify-center shrink-0 shadow-sm', ic(look(s.kind)[0], 'text-[26px]')),
        h('div', 'min-w-0', [h('h2', 'text-[20px] font-bold text-toss-ink truncate', s.name), h('p', 'text-[13px] text-toss-body mt-0.5 truncate', join(nDays(d) > 1 ? dayOf(s) + '일차' : '', s.kind, legIn && legIn.ok ? (legIn.est ? `${HOW[d.mode]} 약 ${fmtMin(legIn.min)}` : `차로 ${fmtMin(legIn.min)}`) + ' 거리' : '', d.mode === 'car' ? s.parkText : ''))])], row ? { on: { click: () => openDetail(row) } } : null),
      btn('min-h-10 px-3.5 rounded-2xl bg-toss-card text-toss-bluet text-[14px] font-bold inline-flex items-center gap-1 shrink-0 shadow-sm', [ic('directions', 'text-[18px]'), h('span', '', '길찾기')], () => openUrl(routeUrl(withGeo(s), d.mode)))])
      : h('div', 'go-row flex items-center justify-between gap-2', [h('p', 'text-[15px] font-bold text-toss-ink break-keep', '모든 일정을 마쳤어요 · 다녀온 곳 기록할까요?'),
        btn('min-h-10 px-3.5 rounded-2xl bg-toss-blue text-white text-[14px] font-bold shrink-0 whitespace-nowrap', '기록하기', () => tripVisitSheet(d))]),
    s ? (() => { const dt = stopDate(d, s), w = warnings(s, dt === today() ? dt + ' ' + hhmm() : t && t.arrive, dt), /* 여행 중엔 지금 시각으로 */ di = dayInfo(s, dt); return w.length || di ? h('p', 'go-note text-[13px] font-semibold ' + (w.length ? 'text-toss-red' : 'text-toss-body'), w.length ? w.map(x => x[0]).join(' · ').replace(/(\d)-(?=\d)/g, '$1\u2060–\u2060') : di.off ? '오늘 휴무' : '영업 ' + di.ranges.map(r => clock(r[0]) + '–' + clock(r[1])).join(', ') + (di.last != null ? ` · 라스트오더 ${clock(di.last)}` : '')) : h('p', 'text-[13px]', '\u00a0'); })() : h('p', 'text-[13px]', '\u00a0')].filter(Boolean));   // 영업 정보가 없어도 한 줄은 비워 둠 → 버튼 자리가 안 바뀜
  const view = h('div', 'go-view', info); if (s && departing()) view.append(departStrip(d));
  body.append(...[view,
    h('div', 'grid grid-cols-3 gap-2', [
      btn('min-h-12 rounded-2xl text-[14px] font-bold inline-flex items-center justify-center gap-1 ' + (recOpen ? 'bg-toss-act text-toss-act-ink border border-toss-act-line' : 'bg-toss-blue text-white'), [ic('check', 'text-[18px]'), h('span', '', recOpen ? '체크함' : '체크')], check, { disabled: !s || recOpen }),
      btn('min-h-12 rounded-2xl bg-toss-card text-toss-body text-[14px] font-semibold', '건너뛰기', () => s && advance('skip'), { disabled: !s }),
      btn('min-h-12 rounded-2xl bg-toss-card text-toss-body text-[14px] font-semibold', '되돌리기', () => {
        if (g.rec) { g.rec = null; saveDraft(); return drawTrip(); }
        if (busy()) return;
        const k = (g.last || []).pop(); if (!k) return toast('되돌릴 게 없어요'); delete g.done[k]; swapTo(-1); saveDraft(); flipRows(drawTrip); })]),
    panel].filter(Boolean));
  if (sw && !calm()) {
    const o = { duration: 300, easing: 'cubic-bezier(0.22,1,0.36,1)', fill: 'both' }, x = 60 * sw.dir, old = sw.info;
    old.inert = true; old.classList.add('go-old'); view.append(old);
    old.animate([{ transform: 'none', opacity: 1 }, { transform: `translateX(${-x}px)`, opacity: 0 }], o);
    info.animate([{ transform: `translateX(${x}px)`, opacity: 0 }, { transform: 'none', opacity: 1 }], { ...o, fill: 'backwards' });
    if (sw.panel) { sw.panel.inert = true; body.append(sw.panel); requestAnimationFrame(() => requestAnimationFrame(() => sw.panel.classList.add('shut'))); }   // 기록 칸은 접히면서 사라짐
    setTimeout(() => { old.remove(); if (sw.panel) sw.panel.remove(); }, 340);
  }
  return h('section', 'go-card bg-toss-focus rounded-3xl p-5 flex flex-col gap-4 border-[2.5px] border-toss-blue shadow-sm', [
    h('div', 'flex flex-col gap-3', [
      h('div', 'flex items-center justify-between gap-2', [   // 늘 한 줄 → 아래 버튼이 안 밀림
        h('span', 'text-[14px] font-bold text-toss-ink tabular-nums whitespace-nowrap shrink-0', s ? `${i + 1} / ${n}번째 장소` : `${n}곳 다 마침`),   // '여행 중'은 맨 위 띠에 (바보)
        t && t.arrive ? h('span', 'text-[14px] font-bold text-toss-bluet tabular-nums truncate min-w-0', '도착 예정 ' + t.arrive.slice(11) + (t.live ? ` (지금 기준 +${fmtMin(t.live)})` : '')) : null,
        s ? btn('go-more text-toss-body', ic('more_horiz', 'text-[22px]'), () => stopSheet(s, i), { 'aria-label': s.name + ' 메뉴' }) : null].filter(Boolean)),
      h('div', 'w-full h-1.5 rounded-full bg-toss-blue/15 overflow-hidden', bar)]),
    body
  ]);
}

/* ───── 그리기 ───── */
function editBtn() {
  return btn('min-h-8 px-2.5 rounded-full text-[12px] font-bold inline-flex items-center gap-1 shadow-sm transition-colors ' + (T.edit ? 'bg-toss-act text-toss-act-ink border border-toss-act-line' : 'bg-toss-card text-toss-ink'),
    [ic(T.edit ? 'check' : 'edit', 'text-[15px]'), h('span', '', T.edit ? '완료' : '편집')], () => { T.edit = !T.edit; flipRows(drawTrip); }, { id: 'tEditBtn' });
}
const fmtMin = m => m >= 60 ? `${Math.floor(m / 60)}시간${m % 60 ? ' ' + (m % 60) + '분' : ''}` : m + '분';
const HOW = { car: '차로', walk: '걸어서', transit: '대중교통' };
function legLine(l, mode, stale, uid) {
  const e = legLine_(l, mode); if (stale) e.classList.add('opacity-50'); e.dataset.for = uid || ''; e.dataset.fl = 'l:' + uid; return e;
}
function legLine_(l, mode) {
  const icon = { car: 'directions_car', walk: 'directions_walk', transit: 'directions_transit' }[mode] || 'directions_car';
  const t = l.same ? '같은 곳 · 이동 없음' : l.ok && l.est ? `${HOW[mode]} 약 ${fmtMin(l.min)} · 직선 ${l.line}km (어림)` : l.ok ? `차로 ${l.min}분 · ${l.km}km 이동` + (l.toll ? ` · 통행료 ${won(l.toll)}원` : '') : l.line != null ? `직선 ${l.line}km · ${mode === 'walk' ? '도보' : '대중교통'} 시간은 길찾기에서` : `이동 시간 모름 (${l.why || '조회 실패'})`;
  const line = h('div', 'flex items-center gap-2 px-5 text-[13px] font-semibold text-toss-muted tabular-nums', [ic(icon, 'text-[18px] text-toss-bluet'), h('span', 'break-keep', t)]);
  if (mode !== 'walk' || !l.ok || !l.est || l.min <= 60) return line;
  const d = draft(), sw = (v, t, cls) => btn('h-7 px-2.5 rounded-xl text-[11.5px] font-bold ' + cls, t, () => switchMode(d, v));   // Stitch 12: 도보 1시간 넘으면 전환 제안
  return h('div', 'flex flex-col gap-1.5', [line, h('div', 'mx-5 bg-toss-blue-soft rounded-2xl p-3 flex items-center justify-between gap-2', [h('span', 'text-[12px] font-bold text-toss-bluet break-keep', '도보 1시간이 넘는 구간이에요'),
    h('div', 'flex items-center gap-1 shrink-0', [sw('transit', '대중교통', 'bg-toss-card text-toss-ink shadow-sm'), sw('car', '자동차', 'bg-toss-blue text-white')])])]);
}
/** 붙여넣은 일정의 예정 시각보다 늦게 도착하면 알림 */
function planLate(s, t) {
  if (!s.plan || !t || !t.arrive) return [];
  const m = hm(...t.arrive.slice(11).split(':')) - hm(...s.plan.split(':'));
  return m > 5 && m < 720 ? [[`예정 ${s.plan}보다 ${fmtMin(m)} 늦어요`]] : [];
}
function stopCard(s, i) {
  const fl = 'i:' + s.uid + ':';   // flowY가 칸을 잇는 이름
  const d = draft(), r = d.result, [icon, box, ink] = look(s.kind), t = stopTime(i), gs = d.go && d.go.done[s.uid], lost = r && (r.lost || []).includes(s.uid);
  const near = r && r.parking && r.parking[i];
  const w = gs || pastDay(d, dayOf(s)) ? [] : (lost ? [['위치를 못 찾았어요 — ⋯ 메뉴에서 다른 장소로 교체해 주세요']] : []).concat(planLate(s, t), warnings(s, t && t.arrive, stopDate(d, s)));   // 이미 도착(완료)한 곳은 영업 경고 안 띄움
  const bottomLeft = s.kind === '주차' ? h('span', 'inline-flex items-center gap-1 text-[13px] font-bold text-toss-green tabular-nums', [ic('local_parking', 'text-[18px]'), h('span', '', s.fee || '주차장')])
    : s.kind === '숙소' ? h('span', 'inline-flex items-center gap-1 text-[13px] font-semibold text-toss-ink tabular-nums', [ic('schedule', 'text-[18px] text-toss-purple'), h('span', '', t && t.arrive ? '도착 ' + t.arrive.slice(11) : '체크인')])
    : s.rate ? h('span', 'inline-flex items-center gap-1 text-[13px] font-semibold text-toss-ink tabular-nums', [ic('star-f', 'text-[18px] text-toss-star'), h('span', '', s.rate)])
    : h('span', 'inline-flex items-center gap-1 text-[13px] font-semibold text-toss-muted tabular-nums', [ic('schedule', 'text-[18px]'), h('span', '', `머무는 시간 ${s.stay}분`)]);
  const c = h('article', 'trip-item bg-toss-card rounded-3xl p-5 flex flex-col gap-3 select-none' + (gs ? ' done-stop' : '') + enterCls(s.uid), [
    h('div', 'flex items-start justify-between gap-3', [
      h('div', 'flex items-start gap-3 min-w-0', [
        h('span', 'edit-only drag-h text-toss-muted shrink-0 self-center', ic('drag_indicator', 'text-[20px]'), { hidden: !T.edit, 'data-fl': fl + 'h' }),
        h('div', `w-12 h-12 rounded-2xl ${box} flex items-center justify-center shrink-0`, ic(icon, 'text-[26px]'), { 'data-fl': fl + 'i' }),
        h('div', 'min-w-0', [
          h('div', 'flex items-center gap-1.5 flex-wrap', [
            t && t.arrive ? h('span', `text-[13px] font-bold ${ink} tabular-nums` + (r && r.stale ? ' opacity-50' : ''), t.arrive.slice(11)) : h('span', `text-[13px] font-bold ${ink} tabular-nums`, `${d.stops.slice(0, i + 1).filter(x => dayOf(x) === dayOf(s)).length}번째`),
            h('span', `px-2 py-0.5 rounded-xl ${box} text-[12px] font-bold shrink-0`, s.kind === '주차' ? '주차장' : s.kind),
            s.park === 'shop' ? h('span', 'inline-flex items-center gap-0.5 px-2 py-0.5 rounded-xl bg-toss-green-soft text-toss-green text-[12px] font-bold shrink-0', [ic('local_parking', 'text-[14px]'), h('span', '', '주차 가능')]) : null,
            gs ? h('span', 'px-2 py-0.5 rounded-xl bg-toss-fill text-toss-muted text-[12px] font-bold shrink-0', gs === 'skip' ? '건너뜀' : '도착 완료') : null]),
          h('h2', 'text-[18px] font-bold mt-0.5 break-keep ' + (gs ? 'text-toss-body line-through' : 'text-toss-ink'), s.name),   // 지난 장소: 줄 긋고 영업 경고 숨김 (Stitch v3)
          h('p', 'text-[14px] text-toss-muted mt-0.5 break-keep', join(s.area || (s.addr || '').split(' ').slice(0, 2).join(' '), s.menu || s.label, s.ext ? '카카오 장소' : '')),
          s.memo ? h('p', 'text-[13px] text-toss-body mt-1 break-keep', '메모 · ' + s.memo) : null
        ], { 'data-fl': fl + 't' })
      ]),
      btn('view-only min-h-10 min-w-10 rounded-2xl bg-toss-fill text-toss-body inline-flex items-center justify-center shrink-0', ic('more_horiz', 'text-[22px]'), () => stopSheet(s, i), { 'aria-label': s.name + ' 메뉴', hidden: T.edit, 'data-fl': fl + 'm' }),
      btn('edit-only min-h-10 min-w-10 rounded-xl bg-toss-fill text-toss-muted inline-flex items-center justify-center shrink-0', ic('delete', 'text-[23px]'), () => removeStop(d, s.uid), { 'aria-label': s.name + ' 삭제', hidden: !T.edit, 'data-fl': fl + 'd' })
    ]),
    w.length ? h('p', 'text-[13px] font-semibold text-toss-red break-keep', w.map(x => x[0]).join(' · ')) : null,
    near && near.length && s.park !== 'shop' ? h('p', 'text-[12px] text-toss-body break-keep', '근처 주차장 · ' + near.slice(0, 2).map(q => join(q.name + ' ' + q.dist + 'm', q.fee)).join(' / ')) : null,
    h('div', 'flex items-center justify-between gap-2 pt-2 border-t border-toss-line', [bottomLeft,
      btn('min-h-10 px-3.5 rounded-2xl bg-toss-blue-soft text-toss-bluet text-[14px] font-bold inline-flex items-center gap-1 shrink-0', [ic('directions', 'text-[18px]'), h('span', '', '길찾기')], () => openUrl(routeUrl(withGeo(s), d.mode)), { 'aria-label': s.name + ' 길찾기' })], { 'data-fl': fl + 'b' })
  ], { 'data-fl': 'i:' + s.uid, 'data-grow': '' });
  c.dataset.uid = s.uid; c.dataset.day = dayOf(s);   // 끌기·빼기가 이 카드를 찾음
  c.addEventListener('click', e => {   // 카드 누르면 가게 상세 (끌기·밀기 직후는 무시)
    if (T.edit || Date.now() < (T.noClick || 0) || e.target.closest('button,a,input')) return;
    const row = openRowOf(s); if (row) openDetail(row);
  });
  return c;
}
function settingsPanel() {
  const d = draft(), lab = t => h('span', 'text-[12px] font-semibold text-toss-muted', t);
  const dt = h('input', 'bg-transparent border-0 p-0 text-[15px] font-bold text-toss-ink tabular-nums w-full', null, { type: 'date', value: d.date, on: { change: e => { if (!e.target.value) return; d.date = e.target.value; d.now = null; changed(d); } } });
  const tm = h('input', 'bg-transparent border-0 p-0 text-[15px] font-bold text-toss-ink tabular-nums w-full', null, { type: 'time', value: d.time, on: { change: e => { if (!e.target.value) return; d.time = e.target.value; d.now = null; changed(d); } } });
  const nm = h('input', 'w-full bg-transparent border-0 p-0 text-[15px] font-bold text-toss-ink', null, { value: d.name, maxlength: '40', placeholder: '여행 이름 (예: 속초 당일치기)', on: { input: e => { d.name = e.target.value; saveDraft(); } } });
  const toll = btn('w-full min-h-11 px-3.5 rounded-2xl flex items-center justify-between text-[14px] font-semibold ' + (d.noToll ? PICK_ON : 'bg-toss-fill text-toss-ink'), [h('span', '', '유료도로 피하기'), ic(d.noToll ? 'check_circle-f' : 'check_circle', 'text-[20px]')], () => { d.noToll = !d.noToll; changed(d); drawTrip(); });
  return h('section', 'px-4 flex flex-col gap-3', h('div', 'bg-toss-card rounded-3xl p-5 flex flex-col gap-3.5', [
    h('h2', 'text-[17px] font-bold text-toss-ink', '출발 · 일정 설정'),
    h('label', 'bg-toss-fill rounded-2xl p-3.5 flex flex-col gap-1', [lab('여행 이름'), nm]),
    h('div', 'grid grid-cols-2 gap-2.5', [h('label', 'bg-toss-fill rounded-2xl p-3.5 flex flex-col gap-1', [lab('여행 날짜'), dt]), h('label', 'bg-toss-fill rounded-2xl p-3.5 flex flex-col gap-1', [lab(nDays(d) > 1 ? '1일차 출발' : '출발 시각'), tm])]),
    h('div', 'flex flex-col gap-2', [lab('출발지'), seg([['here', '내 위치에서', 'near_me'], ['first', '첫 장소에서', 'location_on']], d.start, v => { d.start = v; changed(d); drawTrip(); })]),
    d.mode === 'car' ? h('div', 'flex flex-col gap-2', [lab('경로'), seg([['RECOMMEND', '추천'], ['TIME', '빠른 길'], ['DISTANCE', '짧은 길']], d.pri || 'RECOMMEND', v => { d.pri = v; changed(d); drawTrip(); }), toll], { 'data-fl': 'set:car' }) : null,
    h('p', 'text-[12px] text-toss-muted break-keep', '내 위치는 계산할 때만 쓰고 저장하지 않아요. 이동 시간은 카카오 길찾기 결과 그대로예요.', { 'data-fl': 'set:p' }),
    btn('w-full min-h-12 rounded-2xl bg-toss-blue text-white text-[15px] font-bold', '설정 적용하고 코스로 돌아가기', () => { T.tab = 'line'; drawTrip(); calc(); }, { 'data-fl': 'set:b' })
  ], { 'data-fl': 'set', 'data-grow': '' }));
}
function drawTrip() {
  if (S.view !== 'trip') return; holdY();
  const d = draft(); if (d.now && !nowOf(d)) { d.now = null; d.result = null; }   // 어제 누른 '지금 시작'은 풀림
  const r = d.result, n = d.stops.length, days = nDays(d); if (T.day > days) T.day = 0;
  const q = h('input', 'w-full bg-transparent border-0 p-0 text-[15px] text-toss-ink placeholder:text-toss-muted', null, { type: 'search', placeholder: '코스에 추가할 장소 검색', enterkeyhint: 'search', maxlength: '40', 'aria-label': '장소 검색' });
  q.addEventListener('keydown', e => { if (e.key === 'Enter' && q.value.trim()) { q.blur(); addSheet(q.value.trim()); } });
  const qGo = btn('min-h-12 px-4 rounded-2xl bg-toss-blue text-white text-[14px] font-bold shrink-0 whitespace-nowrap', '검색', () => { const v = q.value.trim(); q.blur(); addSheet(v || undefined); }, { 'aria-label': '장소 검색' });
  const CHIPS = [['식당', 'restaurant', 'text-toss-bluet', 'FD6'], ['카페', 'local_cafe', 'text-toss-amber', 'CE7'], ['숙소', 'hotel', 'text-toss-purple', 'AD5'], ['관광', 'attractions', 'text-toss-teal', 'AT4'], ['기타', 'more_horiz', 'text-toss-slate', '']];
  const head = h('header', 'bg-toss-card px-5 pt-5 pb-4 rounded-b-3xl flex flex-col gap-3.5', [
    tripTop(d),
    seg([['line', `일정 코스 (${n})`, 'timeline'], ['set', '출발 · 경로 설정', 'tune']], T.tab, v => { T.tab = v; drawTrip(); }),
    tabSlide(h('div', 'tabs grid grid-cols-3 gap-1 p-1 rounded-2xl bg-toss-fill', MODES.map(([v, t, i]) => {
      const on = d.mode === v;
      return btn('min-h-9 rounded-xl text-[13px] inline-flex items-center justify-center gap-1 ' + (on ? 'relative text-toss-ink font-bold' : 'text-toss-muted font-semibold'), [on ? tabTh('bg-toss-card shadow-sm rounded-xl') : null, ic(i, 'text-[16px] ' + (on ? 'text-toss-bluet' : '')), h('span', '', t)],
        () => { if (d.mode === v) return; tabPick('mode', MODE_I.indexOf(d.mode)); flipRows(() => { switchMode(d, v); }); }, { 'aria-pressed': String(on) });
    })), 'mode', MODE_I.indexOf(d.mode)),
    h('div', 'flex items-center gap-2', [h('label', 'flex-1 flex items-center gap-2 bg-toss-fill rounded-2xl px-3.5 min-h-12 min-w-0', [ic('search', 'text-[20px] text-toss-muted shrink-0'), q]), qGo]),   // 검색 버튼 (Stitch v3 기능 화면 2)
    h('div', 'grid grid-cols-5 gap-1.5', CHIPS.map(([t, i, c, code]) => btn('h-9 px-1.5 rounded-full bg-toss-fill text-toss-ink text-[12px] font-bold inline-flex items-center justify-center gap-1 whitespace-nowrap', [ic(i, 'text-[15px] ' + c), h('span', '', t)],
      () => code ? nearSheet(code, t) : addSheet(q.value.trim() || '', true)))),
  ]);
  const main = h('main', 'px-4 flex flex-col gap-3');
  if (!n) main.append(h('section', 'bg-toss-card rounded-3xl p-6 flex flex-col items-center text-center gap-3', [
    h('div', 'w-12 h-12 rounded-2xl bg-toss-blue-soft text-toss-bluet flex items-center justify-center', ic('luggage', 'text-[26px]')),
    h('div', 'flex flex-col gap-1', [h('h2', 'text-[17px] font-bold text-toss-ink', '코스에 담은 곳이 없어요'), h('p', 'text-[13px] text-toss-muted break-keep', '맛집 카드의 [여행 +]나 위 검색·카테고리로 장소를 넣어 주세요.')]),
    btn('min-h-11 px-5 rounded-2xl bg-toss-blue-soft text-toss-bluet text-[14px] font-bold', '일정 붙여넣기', planSheet)]));
  else {
    const pastN = Array.from({ length: days }, (_, i) => i + 1).filter(k => pastDay(d, k));
    if (!d.go && pastN.length) main.append(pastBanner(d, pastN));
    const legs = r ? r.legs : [], tot = legs.filter((l, i) => l && l.ok && (!T.day || dayOf(d.stops[i]) === T.day)).reduce((a, l) => a + (l.min || 0), 0);
    const info = h('div', 'flex flex-col gap-2'); main.append(info);   // 날짜 ~ 순서 안내: 한 덩어리로 좁게 (바보)
    info.append(h('div', 'flex items-center justify-between gap-2 px-1 tabular-nums', [
      h('p', 'text-[12.5px] font-semibold text-toss-body inline-flex items-center gap-1 min-w-0 whitespace-nowrap', [ic(MODES.find(m => m[0] === d.mode)[2], 'text-[16px]'),
        h('span', 'truncate', join(days > 1 && !T.day ? `전체 ${days}일` : dayLabel(dayDate(d, T.day || 1)), days > 1 || tot ? '' : `${dayTime(d, 1)} 출발`, tot ? '이동 ' + fmtMin(tot) : ''))]),
      h('div', 'flex items-center gap-1.5 shrink-0', [editBtn(), btn('text-[13px] font-bold text-toss-bluet inline-flex items-center gap-0.5 shrink-0', [ic('route', 'text-[16px]'), h('span', '', '최적화')], autoOrder, { disabled: n < 2 })])]));
    const slot = h('div', 'shrink-0 flex items-center justify-end px-1');   // 하루짜리는 안내·계산 중 표시가 일차 칩 오른쪽 자리에 (한 줄 줄임, 계산해도 안 튐)
    info.append(days > 1 ? dayChips(d) : h('div', 'flex items-center gap-2', [h('div', 'min-w-0 flex-1', dayChips(d)), slot]));
    if (days === 1) info.append(...dayNotes(d, 1));
    // 그날 첫 장소가 그 시각에 안 열었으면 출발을 늦추자고 제안 (아이디어 5)
    if (!d.go && !nowOf(d)) for (let k = 1; k <= days; k++) {
      const i0 = d.stops.findIndex(s => dayOf(s) === k), s0 = d.stops[i0], t0 = s0 && stopTime(i0), w0 = t0 && t0.arrive ? warnings(s0, t0.arrive, dayDate(d, k)).find(x => x[1] > 0) : null;
      if (!w0 || (T.day && T.day !== k) || pastDay(d, k)) continue;
      const nt = clock(hm(...dayTime(d, k).split(':')) + w0[1]);
      info.append(h('div', 'go-late bg-toss-blue-soft/70 rounded-2xl px-4 py-2.5 flex items-center justify-between gap-3', [h('p', 'text-[13px] font-semibold text-toss-ink break-keep', `${josa(s0.name, '은', '는')} ${t0.arrive.slice(11)}에 아직 안 열어요. 출발을 ${nt}로 늦출까요?`),
        btn('shrink-0 min-h-9 px-3 rounded-xl bg-toss-blue text-white text-[13px] font-bold', `${nt} 출발`, () => { setDayTime(d, k, nt); changed(d, true, '출발 시각 바뀜'); drawTrip(); })]));
      break;
    }
    const far = farLegs(d);
    if (far.length) info.append(h('p', 'px-1 text-[13px] font-semibold text-toss-red break-keep inline-flex items-start gap-1', [ic('info', 'text-[16px] shrink-0 mt-px'), h('span', '', '멀리 떨어진 구간 · ' + far.map(([p, q, k]) => `${p.name} → ${q.name} ${Math.round(k)}km`).join(', ') + ' — 동선을 확인해 주세요')]));
    const busy = T.busy || T.pending;
    if (days === 1) slot.append(busy ? h('span', 'inline-flex items-center gap-1.5 text-[12px] font-semibold text-toss-body', [h('span', 'w-3.5 h-3.5 rounded-full border-2 border-toss-line border-t-toss-blue animate-spin inline-block'), h('span', '', '계산 중')])
      : !T.msg && (!r || r.stale) ? btn('h-8 px-3 rounded-full bg-toss-card text-[12px] font-bold text-toss-bluet inline-flex items-center gap-1', [ic('refresh', 'text-[15px]'), h('span', '', '시간 계산')], calc)
        : h('span', 'text-[12px] text-toss-muted font-medium', T.edit ? '밀어서 빼기' : '꾹 눌러서 순서 이동'));
    if (days === 1 && T.msg && !busy) info.append(h('p', 'px-1 text-[12px] font-semibold text-toss-red break-keep', T.msg));
    if (days > 1) info.append(h('div', 'trip-stat flex items-center justify-between px-1 gap-2', [   // 높이 고정: 계산이 시작·끝날 때 아래 코스가 튀지 않게
      busy ? h('div', 'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-toss-card text-[12px] font-semibold text-toss-body shadow-sm', [h('span', 'w-3.5 h-3.5 rounded-full border-2 border-toss-line border-t-toss-blue animate-spin inline-block'), h('span', '', T.pending ? (T.why || '바뀐 내용') + ' · 곧 다시 계산해요' : '시간·경로 다시 계산 중...')])
        : T.msg ? h('span', 'text-[12px] font-semibold text-toss-red break-keep', T.msg)
        : !r || r.stale ? btn('inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-toss-card text-[12px] font-bold text-toss-bluet shadow-sm', [ic('refresh', 'text-[15px]'), h('span', '', '시간 계산')], calc) : h('span'),
      h('span', 'text-[12px] text-toss-muted font-medium shrink-0', T.edit ? (days > 1 ? '손잡이로 이동 · 밀어서 빼기' : '밀어서 빼기') : '꾹 눌러서 순서 이동')]));
    if (d.stops.length && !d.go && !pastAll(d)) main.append(   // Stitch 9: '여행 준비 중'이면 늘 보임 (시간 계산 전·실패여도)
      btn('w-full min-h-12 rounded-2xl bg-toss-blue text-white text-[15px] font-bold inline-flex items-center justify-center gap-1.5', [ic('near_me', 'text-[18px]'), h('span', '', '여행 시작하기')], e => startTrip(d, e.currentTarget)));
    const box = h('div', 'flex flex-col gap-3', null, { id: 'tStops' }), rec = !d.go && !T.edit ? recCard(d) : null;
    // 여행 중: 카드는 늘 맨 위 칸 (버튼 자리가 안 바뀜). 지금 일차를 먼저 보여 주고, 지난 일차는 맨 아래로
    const now = goStop(d), last = d.go && d.stops.find(s => s.uid === (d.go.last || []).at(-1)), goDay = d.go ? dayOf(now || last || d.stops[0]) : 1;
    const order = Array.from({ length: days }, (_, i) => (goDay - 1 + i) % days + 1).filter(k => !T.day || T.day === k);
    if (d.go && !order.includes(goDay)) box.append(focusCard());
    for (const k of order) {
      if (days > 1) box.append(dayHead(d, k));
      if (d.go && k === goDay) box.append(focusCard());
      d.stops.forEach((s, i) => {
        if (dayOf(s) !== k || (s === now && !T.edit)) return;   // 지금 가는 곳은 카드가 그 칸. 편집 중에는 옮기고 뺄 수 있게 칸도 보임
        const from = r && r.starts[i], l = r && legs[i];
        if (from) box.append(h('div', 'flex items-center justify-between gap-2 px-5 tabular-nums', [h('span', 'inline-flex items-center gap-2 text-[13px] font-bold text-toss-ink', [ic('near_me', 'text-[18px] text-toss-bluet'), h('span', '', `내 위치에서 ${from} 출발`)]),
          nowOf(d) && nowOf(d).uid === s.uid ? btn('text-[12px] font-bold text-toss-muted', '원래 일정으로', () => { d.now = null; changed(d); calc(); }) : null].filter(Boolean), { 'data-for': s.uid, 'data-fl': 'f:' + s.uid }));
        if (l) box.append(legLine(l, r.mode, r.stale, s.uid));
        box.append(stopCard(s, i));
      });
      if (rec && rec.dataset.day === String(k) && days > 1 && !T.day) box.append(rec);   // 전체 보기: 추천 카드는 기준 일차 마지막 장소 바로 아래 (Stitch 10차 4)
    }
    dragSort(box, moveStop, uid => removeStop(draft(), uid));
    main.append(box);
    if (rec && !rec.isConnected) main.append(rec);
    if (d.go) main.append(confirmBtn('end:' + d.id, 'w-full min-h-11 rounded-2xl bg-toss-fill text-toss-body text-[14px] font-bold', '여행 끝내기', '한 번 더 누르면 끝내요 (체크 기록 지워짐)', () => {
      const go = d.go; d.go = null; saveDraft(); drawTrip(); toast('여행을 끝냈어요', '되돌리기', () => { d.go = go; saveDraft(); drawTrip(); });
    }));
    if (d.date && d.date <= today()) main.append(btn('w-full min-h-12 px-4 rounded-2xl bg-toss-card text-toss-ink text-[15px] font-bold inline-flex items-center justify-center gap-1.5', [ic('check_circle', 'text-[18px] text-toss-bluet'), h('span', '', '다녀온 곳 기록')], () => tripVisitSheet(d)));
    main.append(btn('w-full min-h-12 px-4 rounded-2xl bg-toss-card text-toss-ink text-[15px] font-bold inline-flex items-center justify-center gap-1.5', [ic('add', 'text-[18px] text-toss-bluet'), h('span', '', '일정 붙여넣기')], planSheet));
    main.append(h('div', 'grid grid-cols-2 gap-2.5', [
      btn('min-h-12 px-4 rounded-2xl bg-toss-card text-toss-ink text-[15px] font-bold inline-flex items-center justify-center gap-1.5', [ic('content_copy', 'text-[18px] text-toss-bluet'), h('span', '', '일정 요약 복사')], () => copy(asText(), '일정을 복사했어요')),
      btn('min-h-12 px-4 rounded-2xl bg-toss-blue text-white text-[15px] font-bold inline-flex items-center justify-center gap-1.5', [ic('edit_note', 'text-[18px]'), h('span', '', '프롬프트 작성')], promptSheet)]));
  }
  [...main.children].forEach((e, i, a) => { if (e.id !== 'tStops') e.dataset.fl = 'm:' + (e.classList.contains('gap-2') && i < 2 ? 'info' : i < [...a].findIndex(x => x.id === 'tStops') ? 'top' + i : 'end' + (a.length - i)); });
  $('vTrip').replaceChildren(h('div', 'flex flex-col gap-3', [head, T.tab === 'set' ? settingsPanel() : main]));
  if (T.tab === 'line' && n) loadDays(d);
  if (T.tab === 'line' && n && (!d.result || d.result.stale) && !pastAll(d) && !T.busy && !T.pending && !T.msg && S.conn) calc();   // 결과가 없으면 열 때 한 번 계산
}

/** 일차 고르는 칩 (Stitch 여행코스_일차추천) */
function dayChips(d) {
  const n = nDays(d), chip = (t, on, f) => btn('shrink-0 h-8 px-3 rounded-full text-[13px] inline-flex items-center whitespace-nowrap ' + (on ? 'tab-up relative text-toss-act-ink border border-transparent font-bold' : 'bg-toss-card text-toss-body border border-transparent font-semibold'), [on ? tabTh('edge bg-toss-act border border-toss-act-line rounded-full') : null, fixW(t)], f, { 'aria-pressed': String(on) });
  const go = k => { if (n > 1) tabPick('day', T.day); T.day = k; drawTrip(); };
  const x0 = $('tDays') ? $('tDays').scrollLeft : 0;
  queueMicrotask(() => {   // 다시 그려도 밀어 둔 자리 그대로. 고른 일차가 가려져 있으면 보이게만
    const w = $('tDays'); if (!w) return; w.scrollLeft = x0;
    const b = w.querySelector('[aria-pressed=true]'); if (!b) return;
    const l = b.offsetLeft - w.offsetLeft - 16, r = l + b.offsetWidth + 32 - w.clientWidth;
    if (w.scrollLeft > l) w.scrollLeft = l; else if (w.scrollLeft < r) w.scrollLeft = r;
  });
  return tabSlide(h('div', 'chip-row flex items-center gap-1.5 overflow-x-auto no-bar', (n > 1 ? [chip('전체', !T.day, () => go(0))] : []).concat(Array.from({ length: n }, (_, i) => chip(`${i + 1}일차`, n === 1 || T.day === i + 1, () => go(i + 1))),
    btn('shrink-0 h-8 px-3 rounded-full bg-toss-card text-toss-bluet text-[13px] font-bold inline-flex items-center gap-0.5 whitespace-nowrap', [ic('add', 'text-[15px]'), h('span', '', '일차')], () => { if (n >= 14) return toast('14일차까지 만들 수 있어요'); d.days = n + 1; saveDraft(); flipRows(() => go(n + 1)); }, { 'aria-label': '일차 추가' })), { id: 'tDays' }), 'day', n > 1 ? T.day : 0);
}
/** 일차 빼기: 그날 장소도 함께 빠지고 뒤 일차가 하루씩 당겨짐 (시작 날짜는 그대로, 되돌리기 가능) */
function dropDay(d, k) {
  const n = nDays(d); if (n < 2) return;
  const old = d.stops.map(s => [s, dayOf(s)]), tm = Array.from({ length: n }, (_, i) => dayTime(d, i + 1)), now = d.now, cut = old.filter(x => x[1] === k).length;
  const times = a => { d.times = {}; a.forEach((v, i) => setDayTime(d, i + 1, v)); };
  d.stops = d.stops.filter(s => dayOf(s) !== k); d.stops.forEach(s => { if (dayOf(s) > k) s.day = dayOf(s) - 1; });
  d.now = null; changed(d, true, '일차 빠짐'); d.days = n - 1; times(tm.filter((_, i) => i !== k - 1)); T.day = 0; saveDraft(); drawTrip();
  toast(`${k}일차를 뺐어요` + (cut ? ` · 장소 ${cut}곳도 함께` : ''), '되돌리기', () => {
    const had = new Set(old.map(x => x[0])), added = d.stops.filter(s => !had.has(s));   // 그 사이 담은 곳은 지킴
    old.forEach(([s, day]) => { s.day = day; }); d.stops = old.map(x => x[0]).concat(added); d.days = n; times(tm); d.now = now;
    changed(d, true, '일차 다시 넣음'); d.days = n; times(tm); saveDraft(); drawTrip();
  });
}
function dayHead(d, k) {
  const n = d.stops.filter(s => dayOf(s) === k).length;
  const e = h('div', 'day-head flex flex-col gap-2 rounded-2xl', [h('div', 'flex items-center justify-between gap-2 px-1 tabular-nums', [
    h('h2', 'text-[16px] font-bold text-toss-ink', `${k}일차 · ${dayLabel(dayDate(d, k))} · ${n}곳`),
    h('div', 'flex items-center gap-3 shrink-0', [!d.go ? btn('min-h-9 text-[13px] font-bold text-toss-muted whitespace-nowrap', '일차 빼기', () => dropDay(d, k), { 'aria-label': `${k}일차 빼기` }) : null,
      pastDay(d, k) && n ? btn('h-7 px-2.5 rounded-full bg-toss-fill text-toss-muted text-[12px] font-bold', '다녀온 기록', () => tripVisitSheet(d, k))
        : btn('min-h-9 text-[13px] font-semibold text-toss-body', dayTime(d, k) + ' 출발', () => timeSheet(d, k), { 'aria-label': `${k}일차 출발 시각 바꾸기` })].filter(Boolean))]),
    ...dayNotes(d, k),
    n ? null : h('p', 'bg-toss-card rounded-3xl p-5 text-[13px] text-toss-muted text-center break-keep', '이 날은 아직 비어 있어요. 장소를 담거나 편집에서 손잡이로 끌어 오세요.')].filter(Boolean));
  e.dataset.day = k; return e;
}
/* 그날 공휴일 · 날씨 · 근처 행사 (웹 앱 1.2.8). 못 받았거나 예보가 없는 날은 아무것도 안 보임 */
const DAYKEY = 'matjip.dayinfo';
let DAYINFO = lsJ(DAYKEY, {}), dayBusy = false;
function dayAsk(d, k) {
  const date = dayDate(d, k); if (!date || date < today()) return null;
  const on = d.stops.filter(s => dayOf(s) === k).map(withGeo).filter(s => located(s) && inKr(s)); if (!on.length) return null;
  const at = [...new Set(on.map(s => (+s.y).toFixed(2) + ',' + (+s.x).toFixed(2)))].slice(0, 12), addr = (on.find(s => s.addr) || {}).addr || '';   // 1km쯤으로 뭉뚱그려 보냄
  return { id: date + '|' + at.join('|'), q: { date, at: at.map(p => p.split(',').map(Number)), addr: String(addr).split(' ').slice(0, 2).join(' ') } };
}
async function loadDays(d) {
  if (dayBusy || !S.conn) return;
  const ask = Array.from({ length: nDays(d) }, (_, i) => dayAsk(d, i + 1)).filter(a => a && !(DAYINFO[a.id] && Date.now() - DAYINFO[a.id].got < 3 * 3600e3)).slice(0, 14); if (!ask.length) return;
  dayBusy = true; const got = Date.now(), put = (a, v) => { DAYINFO[a.id] = Object.assign({ got }, v); };
  try { const j = await api(S.conn, { act: 'dayinfo', days: ask.map(a => a.q) }); ask.forEach((a, i) => put(a, j.days[i])); }
  catch (e) { ask.forEach(a => put(a, { got: got - 2.5 * 3600e3 })); }   // 실패하면 30분 뒤 다시
  Object.keys(DAYINFO).forEach(id => { if (got - DAYINFO[id].got > 864e5) delete DAYINFO[id]; });
  lsW(DAYKEY, DAYINFO); dayBusy = false;
  if (S.view === 'trip' && ask.some(a => DAYINFO[a.id].w || (DAYINFO[a.id].ev || []).length)) flipRows(drawTrip);
}
function dayNotes(d, k) {
  const date = dayDate(d, k), a = dayAsk(d, k); if (!a) return [];
  const v = DAYINFO[a.id] || {}, w = v.w, ev = v.ev || [], hol = holiOf(date), line = 'px-1 text-[12.5px] font-semibold text-toss-body break-keep tabular-nums';
  return [
    hol ? h('p', line, `공휴일(${hol})이라 쉬거나 시간이 다른 가게가 있을 수 있어요`) : null,
    w ? h('p', line, join(w.sky, w.lo != null ? (w.rest ? '남은 시간 ' : '') + `${w.lo}~${w.hi}°` : '', `비·눈 확률 ${w.pop}%`)) : null,
    ev.length ? btn('self-start px-1 min-h-9 text-[13px] font-bold text-toss-bluet text-left', `근처 행사 ${ev.length}곳 보기`, () => festSheet(date, ev)) : null].filter(Boolean);
}
function festSheet(date, ev) {
  const md = s => `${+s.slice(4, 6)}.${+s.slice(6)}`;
  sheet('근처 행사', `${dayLabel(date)} · 코스에서 15km 안 · 한국관광공사`, [h('div', 'flex flex-col gap-2', ev.map(x => btn('w-full text-left p-3.5 rounded-2xl bg-toss-fill flex flex-col gap-0.5', [
    h('p', 'text-[15px] font-bold text-toss-ink break-keep', x.name), h('p', 'text-[12px] text-toss-muted break-keep tabular-nums', join(`${md(x.from)}~${md(x.to)}`, x.km + 'km', x.addr))],
    () => { closeSheet('reuse'); addSheet(x.name, true); }, { 'aria-label': x.name + ' 카카오에서 찾기' })))]);
}
function timeSheet(d, k) {
  const tm = h('input', 'w-full min-h-12 rounded-2xl bg-toss-fill border-0 px-3.5 text-[15px] font-bold text-toss-ink tabular-nums', null, { type: 'time', value: dayTime(d, k), 'aria-label': '출발 시각' });
  sheet(`${k}일차 출발 시각`, null, [tm, btn('w-full min-h-12 rounded-2xl bg-toss-blue text-white text-[15px] font-bold', '저장', () => { if (tm.value) { setDayTime(d, k, tm.value); d.now = null; changed(d, true, '출발 시각 바뀜'); } closeSheet(); drawTrip(); })]);
}

/** 지난 날짜 여행 안내 (Stitch 10차 5) */
function pastBanner(d, pastN) {
  const days = nDays(d), all = pastN.length === days, todayK = Array.from({ length: days }, (_, i) => i + 1).find(k => dayDate(d, k) === today());
  const t = all ? `이미 지난 여행이에요 · ${dayLabel(d.date)}` : `${pastN.length === 1 ? '1일차는' : pastN[pastN.length - 1] + '일차까지'} 지났어요` + (todayK ? ` · 오늘은 ${todayK}일차예요` : '');
  return h('div', 'bg-toss-card rounded-2xl px-4 py-3 flex items-center justify-between gap-3', [
    h('p', 'text-[13px] font-semibold text-toss-body inline-flex items-center gap-1.5 min-w-0 break-keep', [ic('schedule', 'text-[18px] text-toss-muted shrink-0'), h('span', '', t)]),
    btn('shrink-0 min-h-9 px-3 rounded-xl bg-toss-card border border-toss-line text-toss-bluet text-[13px] font-bold whitespace-nowrap', '날짜 바꾸기', () => dateSheet(d))]);
}
function dateSheet(d) {
  const dt = h('input', 'w-full min-h-12 rounded-2xl bg-toss-fill border-0 px-3.5 text-[15px] font-bold text-toss-ink tabular-nums', null, { type: 'date', value: d.date || today(), 'aria-label': '여행 날짜' });
  sheet('여행 날짜 바꾸기', nDays(d) > 1 ? '1일차 날짜예요. 다음 일차는 하루씩 뒤로 따라가요' : null, [dt, btn('w-full min-h-12 rounded-2xl bg-toss-blue text-white text-[15px] font-bold', '저장', () => { if (dt.value) { d.date = dt.value; d.now = null; changed(d, true, '날짜 바뀜'); } closeSheet(); drawTrip(); })]);
}
/** 여행에 넣은 가게를 한 번에 방문 기록 (Stitch 10차 7). only = 그 일차만. 카카오에서 찾은 곳·목록에 없는 곳도 이름으로 기록 */
function tripVisitSheet(d, only) {
  const res = d.result, seen = new Set(), items = [], checked = d.go && Object.keys(d.go.done).length;
  d.stops.forEach((s, i) => {
    if ((only && dayOf(s) !== only) || s.kind === '숙소' || s.kind === '주차') return;
    const date = stopDate(d, s); if (!date || date > today()) return;
    const row = visitRowOf(s);
    const k = keyOf(row); if (seen.has(k + date)) return; seen.add(k + date);
    const t = res && res.times[i], done = V.list.some(v => v.kind === '방문' && vkey(v) === vk(k) && v.date === date);
    items.push({ row, date, day: dayOf(s), time: t && t.arrive ? t.arrive.slice(11) : '', done, on: !done && (!checked || d.go.done[s.uid] === 'done'), rate: 0, again: '' });
  });
  if (!items.length) return toast('기록할 수 있는 곳이 없어요');
  const ok = btn('', '');
  const count = () => { const n = items.filter(x => x.on).length; rollSet(ok, n + '곳 기록'); ok.disabled = !n; ok.className = 'w-full min-h-12 rounded-2xl text-[15px] font-bold tabular-nums ' + (n ? 'bg-toss-blue text-white' : 'bg-toss-fill text-toss-muted'); };
  const card = x => {
    const e = h('div', 'rounded-2xl bg-toss-fill p-3.5 flex flex-col gap-3');
    const draw = () => {
      const mark = h('span', 'w-6 h-6 rounded-lg inline-flex items-center justify-center shrink-0 ' + (x.on ? 'bg-toss-blue text-white' : x.done ? 'bg-toss-line text-toss-muted' : 'bg-toss-card border border-toss-line text-toss-card') + (x.on ? popCls('chk:' + keyOf(x.row) + x.date, 'm-press-s') : ''), ic('check', 'text-[16px]'));
      const top = btn('w-full flex items-center gap-2.5 text-left', [mark, h('span', 'flex-1 min-w-0 text-[15px] font-bold truncate ' + (x.done ? 'text-toss-muted' : 'text-toss-ink'), fullName(x.row)),
        x.done ? h('span', 'h-7 px-2.5 rounded-full bg-toss-card border border-toss-line text-toss-muted text-[12px] font-bold inline-flex items-center shrink-0', '기록됨') : h('span', 'text-[12px] font-semibold text-toss-muted tabular-nums shrink-0', join(dayLabel(x.date), x.time))],
        () => { if (x.done) return; x.on = !x.on; if (x.on) popMark('chk:' + keyOf(x.row) + x.date); draw(); count(); }, { 'aria-pressed': String(x.on), disabled: x.done });
      if (!x.on) return e.replaceChildren(top);
      const val = h('span', 'text-[13px] font-bold tabular-nums shrink-0 ' + (x.rate ? 'text-toss-bluet' : 'text-toss-muted'), x.rate ? x.rate.toFixed(1) + '점' : '평점 없음');
      const paw = pawPicker(x.rate, v => { x.rate = v || 0; rollSet(val, x.rate ? x.rate.toFixed(1) + '점' : '평점 없음'); val.className = 'text-[13px] font-bold tabular-nums shrink-0 ' + (x.rate ? 'text-toss-bluet' : 'text-toss-muted'); }, 22);
      paw.box.classList.replace('bg-toss-fill', 'bg-toss-card'); paw.box.classList.add('flex-1', 'min-w-0');
      e.replaceChildren(top, h('div', 'flex items-center gap-2.5', [paw.box, val]),
        h('div', 'grid grid-cols-3 gap-2', AGAIN.map(a => btn('min-h-10 rounded-2xl text-[13px] ' + (x.again === a ? PICK_ON : 'bg-toss-card text-toss-body border border-transparent font-semibold'), a, () => { x.again = x.again === a ? '' : a; draw(); }, { 'aria-pressed': String(x.again === a) }))));
    };
    draw(); return e;
  };
  const many = new Set(items.map(x => x.day)).size > 1 || nDays(d) > 1, body = [];
  let cur = 0;
  items.forEach(x => { if (many && x.day !== cur) { cur = x.day; body.push(h('p', 'px-1 pt-1 text-[13px] font-bold text-toss-muted tabular-nums', `${x.day}일차 · ${dayLabel(x.date)}`)); } body.push(card(x)); });
  ok.onclick = () => {
    const pick = items.filter(x => x.on); if (!pick.length) return;
    const vs = pick.map(x => ({ id: vid(), date: x.date, key: keyOf(x.row), name: fullName(x.row), tab: TABN[tabOf(x.row)], who: '', kind: '방문', time: x.time, menu: '', memo: '', again: x.again, rate: x.rate ? String(x.rate) : '' }));
    closeSheet(); toast(`${vs.length}곳을 방문으로 남겼어요`, '되돌리기', async () => { for (const v of vs) await delVisit(v.id); toast('되돌렸어요'); if (window.refresh) refresh(); });
    ordFreeze(); V.list.push(...vs); vSave(); drawTrip();
    (async () => { for (const v of vs) await saveVisit(v); if (window.refresh) refresh(); })();   // 이 기기엔 바로, 시트엔 하나씩 올림
  };
  count(); body.push(ok);
  const ds = [...new Set(items.map(x => x.date))];
  sheet('다녀온 곳 기록', `${dayLabel(ds[0])}${ds.length > 1 ? '~' + dayLabel(ds[ds.length - 1]) : ''} · ${items.length}곳`, body);
}

/* ───── 자동 추천: 종류 → 다음 종류 규칙, 마지막 장소에서 가까운 순 + 평점 ───── */
const NEXT_KIND = { 식당: '카페', 카페: '관광', 관광: '식당', 숙소: '식당', 주차: '식당', 기타: '식당' };   // 실제 동선 자료(닷 조사)가 오면 이 표만 바꿈
const KIND_CODE = { 식당: 'FD6', 카페: 'CE7', 관광: 'AT4', 숙소: 'AD5' };
function recRows(d, base, kind, at) {
  const hid = hidden(), R = d.mode === 'car' ? 5 : 1.5, seen = new Set(d.stops.flatMap(s => [s.key, s.from]));
  const src = kind === '식당' || kind === '카페' ? pool() : (S.data.etc || []).filter(r => !hid.has(keyOf(r)));
  return src.map(r => { const c = coordOf(r); return c ? [r, geoKm([base.y, base.x], c)] : null; })
    .filter(x => x && x[1] <= R && rowKind(x[0]) === kind && !seen.has(keyOf(x[0])) && !/폐업/.test(x[0].영업상태 || '') && !(at && openState(x[0], at.slice(0, 10), hm(...at.slice(11).split(':'))) === 'closed'))
    .sort((a, b) => Math.floor(a[1] * 2) - Math.floor(b[1] * 2) || recScore(b[0]) - recScore(a[0])).slice(0, 3);   // 500m 단위로 가까운 순, 그 안에서 평점 좋은 순
}
function recCard(d) {
  const k = T.day || dayOf(d.stops[d.stops.length - 1]), on = d.stops.map((s, i) => [withGeo(s), i]).filter(([s]) => dayOf(s) === k && located(s)), last = on[on.length - 1];
  if (!last || !S.data.db || pastDay(d, k)) return null;
  const [base, bi] = last, t = d.result && d.result.times[bi], many = nDays(d) > 1;
  if (T.recBase !== base.uid) { T.recBase = base.uid; T.recKind = null; T.recAt = Date.now(); }
  const kind = T.recKind || NEXT_KIND[base.kind] || '식당', rows = recRows(d, base, kind, t && t.leave), [icon, box] = look(kind);
  const e = h('section', 'bg-toss-card rounded-3xl p-5 flex flex-col gap-3 border border-toss-act-line', [
    many ? h('span', 'self-start px-2.5 py-1 rounded-full bg-toss-act text-toss-act-ink text-[12px] font-bold break-keep', `${k}일차 · ${base.name} 다음`) : null,
    h('div', 'flex items-start justify-between gap-2', [h('div', 'min-w-0', [h('h2', 'text-[18px] font-bold text-toss-ink break-keep', `다음은 ${kind} 어때요?`), h('p', 'text-[13px] text-toss-muted mt-0.5 break-keep', base.name + ' 근처 · 평점 좋은 순')]),
      btn('h-8 px-3 rounded-full bg-toss-fill text-toss-body text-[12px] font-bold inline-flex items-center gap-0.5 shrink-0', [h('span', '', kind), ic('expand_more', 'text-[15px]')], () => sheet('어떤 곳을 추천할까요?', null, [seg(Object.keys(KIND_CODE).map(x => [x, x]), kind, x => { T.recKind = x; closeSheet(); drawTrip(); })]), { 'aria-label': '추천 종류 바꾸기' })]),
    h('div', 'flex flex-col', rows.map(([r, km_]) => btn('w-full py-2 flex items-center gap-3 text-left', [h('div', `w-10 h-10 rounded-2xl ${box} flex items-center justify-center shrink-0`, ic(icon, 'text-[20px]')),
      h('div', 'min-w-0 flex-1', [h('p', 'text-[15px] font-bold text-toss-ink truncate', fullName(r)), h('p', 'text-[13px] text-toss-muted tabular-nums truncate', join(kText(km_), rateLine(r).split(' · ')[0] || ytWord(r), parkOf(r).k === 'unk' ? '' : parkOf(r).t))]),
      h('span', 'h-8 px-2.5 rounded-xl bg-toss-blue text-white text-[12px] font-bold inline-flex items-center shrink-0 whitespace-nowrap', many ? `${k}일차 +` : '담기 +')],
      () => { if (Date.now() - T.recAt < 500) return; const it = putStop(d, pickItem(r), { day: k }); drawTrip(); toast(`'${it.name}' 담았어요`, '되돌리기', () => { d.stops = d.stops.filter(s => s !== it); changed(d, true, '장소 빠짐'); drawTrip(); }); }))   // 방금 바뀐 목록을 잘못 누르지 않게 0.5초
      .concat(rows.length ? [] : [h('p', 'text-[13px] text-toss-muted break-keep', `${d.mode === 'car' ? '5km' : '1.5km'} 안에 모아 둔 ${kind} 중 맞는 곳이 없어요.`)])),
    btn('w-full min-h-11 rounded-2xl bg-toss-fill text-toss-ink text-[14px] font-bold', '카카오에서 더 찾기', () => nearSheet(KIND_CODE[kind], kind))].filter(Boolean));
  e.dataset.day = k; return e;
}

/* ───── 시트들 ───── */
/** 결과 박스: 전체를 누르면 담기, 누를 때마다 한 번 더 ('2번 담김') */
function pickBox(d, title, sub, key, add_) {
  const b = btn(''); let busy = false;
  const paint_ = () => {
    const n = inCount(d, key);
    b.className = 'w-full text-left p-3.5 rounded-2xl flex items-center justify-between gap-2 ' + (n ? 'bg-toss-blue-soft' : 'bg-toss-fill');
    b.replaceChildren(h('div', 'min-w-0', [h('p', 'text-[15px] font-bold text-toss-ink truncate', title), h('p', 'text-[12px] text-toss-muted truncate', sub)]), n ? h('span', 'text-[12px] font-bold text-toss-bluet shrink-0', n > 1 ? n + '번 담김' : '담김') : '');
    b.setAttribute('aria-label', `${title} 담기${n ? `, ${n}번 담김` : ''}`);
  };
  b.onclick = async () => { if (busy) return; busy = true; try { if (await add_() !== false) drawTrip(); } finally { busy = false; paint_(); } };
  paint_(); return b;
}
/** 카카오 검색 결과 → 코스에 넣을 장소 */
function extItem(p, code) { const kind = KIND[p.code] || KIND[code] || '기타'; return { tab: 'ext', key: 'k:' + p.id, kind, label: p.cat || kind, name: p.name, x: +p.x, y: +p.y, addr: p.addr, hours: '', closed: '', ext: true, url: p.url, stay: kind === '숙소' ? 0 : STAY }; }
function tripsSheet() {
  const status = t => t.go ? ['여행 중', 'bg-toss-blue text-white'] : (t.date || '') >= today() ? ['예정', 'bg-toss-card text-toss-body'] : ['완료', 'bg-toss-card text-toss-muted'];
  const dev = trips().filter(t => t.stops.length || t.name);
  const rows = dev.map(t => {
    const cur = t === draft(), [st, sc] = status(t);
    return btn('w-full p-3.5 rounded-2xl flex items-center justify-between gap-2 ' + (cur ? 'bg-toss-blue-soft text-toss-bluet' : 'bg-toss-fill text-toss-ink'), [
      h('div', 'text-left min-w-0', [h('p', 'text-[15px] font-bold truncate', t.name || '새 여행'), h('p', 'text-[12px] ' + (cur ? 'font-medium' : 'text-toss-muted'), `${dotDate(t.date)} · 장소 ${t.stops.length}곳`)]),
      h('span', `h-7 px-2.5 rounded-xl ${sc} text-[12px] font-bold inline-flex items-center justify-center shrink-0`, st)], () => { useTrip(t); closeSheet(); drawTrip(); });
  });
  const body = [rows.length ? h('div', 'flex flex-col gap-2', rows) : h('p', 'text-[13px] text-toss-muted', '이 기기에 저장된 여행이 없어요')];
  if (S.role === 'w') {
    body.push(h('p', 'text-[12px] font-bold text-toss-muted pt-1', '시트 [여행] 탭'));
    body.push(T.sheet.length ? h('div', 'flex flex-col gap-2', T.sheet.map(t => btn('w-full p-3.5 rounded-2xl bg-toss-fill text-toss-ink flex items-center justify-between gap-2', [
      h('div', 'text-left min-w-0', [h('p', 'text-[15px] font-bold truncate', t.name || '새 여행'), h('p', 'text-[12px] text-toss-muted', `${dotDate(t.date)} · 장소 ${t.stops.filter(s => s.kind !== '출발').length}곳`)]),
      h('span', 'h-7 px-2.5 rounded-xl bg-toss-card text-toss-body text-[12px] font-bold inline-flex items-center justify-center shrink-0', '열기')], () => { const x = fromSheet(t), had = trips().find(y => y.id === x.id); useTrip(had ? Object.assign(had, x) : x); closeSheet(); drawTrip(); }))) : h('p', 'text-[13px] text-toss-muted', '없어요'));
    body.push(btn('w-full min-h-11 rounded-2xl bg-toss-blue-soft text-toss-bluet text-[14px] font-bold inline-flex items-center justify-center gap-1.5', [ic('sync', 'text-[18px]'), h('span', '', '지금 여행 시트에 저장')], saveSheet));
  } else body.push(h('p', 'text-[12px] text-toss-muted', '가족 모드 · 여행은 이 폰에만 저장돼요'));
  const cur = draft();
  const del = confirmBtn('del:' + cur.id, 'w-full min-h-11 rounded-2xl bg-toss-red-soft text-toss-red text-[14px] font-bold', '지금 여행 지우기', '한 번 더 누르면 이 기기에서 지워요', () => {
    const at = trips().indexOf(cur); T.list = trips().filter(t => t !== cur); lsW(CKEY, ''); saveDraft(); closeSheet(); drawTrip();
    toast(`'${cur.name || '새 여행'}' 지웠어요`, '되돌리기', () => { trips().splice(Math.max(0, at), 0, cur); useTrip(cur); drawTrip(); });
  });
  if (cur.stops.length || cur.name) body.push(del);
  sheet('내 여행 목록', null, body);
  if (S.role === 'w' && !T.sheetLoaded) loadSheet().then(() => { if (SHEET && SHEET.box.getAttribute('aria-label') === '내 여행 목록') tripsSheet(); });
}
function newTripSheet(r) {
  let mode = 'car';
  const nm = h('input', 'w-full min-h-11 rounded-2xl bg-toss-fill border-0 px-3.5 text-[15px] font-bold text-toss-ink placeholder:text-toss-muted', null, { placeholder: '여행 이름 (예: 강릉 1박 2일)', maxlength: '40' });
  const dt = h('input', 'bg-transparent border-0 p-0 text-[14px] font-bold text-toss-ink tabular-nums w-full', null, { type: 'date', value: kstDate(1) });
  const mb = h('div');
  const drawM = () => mb.replaceChildren(seg(MODES.map(([v, t]) => [v, t]), mode, v => { mode = v; drawM(); }));
  drawM();
  sheet('새 여행 만들기', null, [nm,
    h('label', 'bg-toss-fill rounded-2xl p-3 flex flex-col gap-0.5', [h('span', 'text-[12px] font-semibold text-toss-muted', '출발일'), dt]),
    h('div', 'flex flex-col gap-1.5', [h('span', 'text-[12px] font-semibold text-toss-muted', '기본 이동수단'), mb]),
    btn('w-full min-h-12 rounded-2xl bg-toss-blue text-white text-[15px] font-bold', '여행 만들기', () => {
      const t = newTrip(nm.value.trim(), dt.value, mode); useTrip(t); closeSheet();
      if (r) tripToggle(t, r); else { if (S.view !== 'trip') show('trip'); drawTrip(); }
    })]);
  setTimeout(() => nm.focus(), 50);
}
/** 코스에 장소 추가: 내 맛집 DB에서 먼저, [지도에서 찾기]는 카카오 (Stitch v2_7 #8) */
function addSheet(q, kakaoFirst, swap) {
  const inp = h('input', 'w-full bg-transparent border-0 p-0 text-[14px] font-medium text-toss-ink placeholder:text-toss-muted', null, { type: 'search', value: q || '', placeholder: '가게·장소 이름', enterkeyhint: 'search', maxlength: '40' });
  const res = h('div', 'flex flex-col gap-2');
  const d = draft();
  /** 교체(swap)면 그 자리에 바꿔 넣고 닫음, 아니면 담기 */
  const put = it => { if (!it) return false; if (swap) { const at = d.stops.indexOf(swap); if (at >= 0) { d.stops[at] = Object.assign(it, { uid: newUid(), day: swap.day }); ENTER.add(it.uid); changed(d, true, '장소 교체'); } closeSheet(); } else putStop(d, it); };
  const addRow = (title, sub, key, make) => pickBox(d, title, sub, key, async () => put(await make()));
  let nameHit = false;   // 내 DB에 이름이 맞는 곳이 없으면 카카오 결과를 위로 (예: '경복궁')
  const kakao = async () => {
    const qq = inp.value.trim(); if (qq.length < 2) { shakeEl(inp.closest('label') || inp); return toast('두 글자 이상 넣어 줘'); }
    res.querySelectorAll('.kk').forEach(x => x.remove());
    const kbox = h('div', 'kk flex flex-col gap-2'), wait = h('p', 'text-[13px] text-toss-muted', '카카오에서 찾는 중…'); kbox.append(wait);
    if (nameHit) res.append(kbox); else res.prepend(kbox);
    try {
      const j = await api(S.conn, { act: 'search', q: qq }); wait.remove();
      if (!j.places.length) return kbox.append(h('p', 'text-[13px] text-toss-muted', '카카오 검색 결과 없음'));
      j.places.forEach(p => kbox.append(addRow(p.name, join('카카오', p.cat || KIND[p.code], p.addr), 'k:' + p.id, () => addExt(extItem(p)))));
    } catch (e) { wait.textContent = e.message === 'quota' ? '오늘 카카오 검색 한도를 다 썼어요' : '카카오 검색 실패'; }
  };
  const local = () => {
    res.replaceChildren();
    const qq = inp.value.trim();
    const f = qq ? search(pool(), qq, TEXT_COLS) : { rows: [] }, named = f.rows.filter(r => f.nameHit && f.nameHit.has(r));
    nameHit = named.length > 0;
    if (qq) (nameHit ? named : f.rows).slice(0, nameHit ? 6 : 3).forEach(r => res.append(addRow(fullName(r), join(areaOf(r), isDb(r) ? '검증한 가게' : '유튜브 가게', cultOf(r) || cafeOf(r), abroad(r) ? '' : parkOf(r).t), keyOf(r), () => itemOf(r))));
    res.append(h('div', 'p-3.5 rounded-2xl bg-toss-fill flex items-center justify-between gap-2', [h('div', 'min-w-0', [h('p', 'text-[15px] font-bold text-toss-ink', '지도에서 찾기'), h('p', 'text-[12px] text-toss-muted', '내 DB에 없는 곳은 카카오 검색으로 추가')]),
      btn('h-7 px-2.5 rounded-xl bg-toss-card text-toss-bluet text-[12px] font-bold inline-flex items-center justify-center shrink-0', '카카오 검색', kakao)]));
  };
  inp.addEventListener('keydown', e => { if (e.key === 'Enter') { local(); if (kakaoFirst || !nameHit) kakao(); } });
  inp.addEventListener('input', local);
  sheet('코스에 장소 추가', swap ? `'${swap.name}' 대신 넣을 곳` : nDays(d) > 1 ? `${targetDay(d)}일차에 담아요` : null, [h('div', 'flex items-center gap-2 bg-toss-fill rounded-2xl px-3.5 min-h-11', [ic('search', 'text-[18px] text-toss-muted'), inp]), res]);
  local(); if ((kakaoFirst || !nameHit) && inp.value.trim().length >= 2) kakao(); else setTimeout(() => inp.focus(), 50);
}
const KIND = { FD6: '식당', CE7: '카페', AT4: '관광', CT1: '관광', AD5: '숙소', PK6: '주차' };
/** 카테고리 칩: 마지막 장소(없으면 내 위치) 근처 1km를 카카오에서 */
/** 근처 찾기 (아이디어 6): 코스 전체(여행 중이면 남은 장소) 기준, 내가 모은 가게 먼저 → 카카오 */
async function nearSheet(code, label) {
  const d = draft(), g = d.go;
  let pts;
  try {
    if (!d.stops.length) { if (!S.here) toast('코스가 비어서 내 위치 기준으로 찾는 중…'); const p = await here(); pts = [Object.assign({ name: '내 위치' }, p)]; }
    else { await ensureGeo(d); pts = d.stops.filter(s => (!T.day || dayOf(s) === T.day) && !(g && g.done[s.uid])).map(withGeo).filter(s => isFinite(s.x) && s.x); if (!pts.length) pts = d.stops.map(withGeo).filter(s => isFinite(s.x) && s.x); }
  } catch (e) { toast(e.message + ' — 이름으로 찾아볼게요'); return addSheet(label, true); }
  if (!pts.length) return addSheet(label, true);
  const scope = pts.length === 1 ? (pts[0].name || '내 위치') + ' 기준 1km' : `${g ? '남은 ' : ''}코스 ${pts.length}곳 기준 1km`;
  const own = h('div', 'flex flex-col gap-2'), res = h('div', 'flex flex-col gap-2', h('p', 'text-[13px] text-toss-muted', '카카오에서 찾는 중…'));
  sheet(`근처 ${label}`, scope, [own, res]);
  const nearest = (y, x) => { let best = null; pts.forEach(p => { const k = geoKm([p.y, p.x], [y, x]); if (!best || k < best[0]) best = [k, p]; }); return best; };
  // 1) 내가 모은 가게 (검증한 가게·유튜브) — 식당·카페만
  const want = code === 'FD6' ? r => !cafeOf(r) && !/관광|숙소|쇼핑|교통|체험/.test(r.구분 || '') : code === 'CE7' ? r => !!cafeOf(r) || /카페|디저트/.test(r.구분 || '') : null;
  if (want) {
    const mine = pool().filter(want).map(r => { const pt = ptOf(r); if (!pt || !isFinite(pt.y) || !pt.y) return null; const nb = nearest(pt.y, pt.x); return nb && nb[0] <= 1 ? [r, nb] : null; })
      .filter(Boolean).sort((a, b) => (b[0]._sc ?? recScore(b[0])) - (a[0]._sc ?? recScore(a[0]))).slice(0, 6);
    if (mine.length) own.append(h('p', 'px-1 text-[12px] font-bold text-toss-muted', '내가 모은 가게'), ...mine.map(([r, [k, p]]) => pickBox(d, fullName(r), join(`${p.name || '내 위치'}에서 ${Math.round(k * 1000)}m`, rateLine(r) || ytWord(r)), keyOf(r), async () => { const it = await itemOf(r); if (!it) return false; putStop(d, it); })));
  }
  // 2) 카카오: 코스 앞·가운데·끝 최대 3곳에서 찾아 합침
  try {
    const probe = pts.length <= 3 ? pts : [pts[0], pts[Math.floor(pts.length / 2)], pts[pts.length - 1]];
    const all = {};
    for (const p of probe) {
      const j = await api(S.conn, { act: 'near', cat: code, x: p.x, y: p.y, name: p.name });
      j.places.forEach(q => { const nb = nearest(+q.y, +q.x); if (!all[q.id] || nb[0] < all[q.id].k) all[q.id] = { q, k: nb[0], p: nb[1] }; });
    }
    const list = Object.values(all).sort((a, b) => a.k - b.k).slice(0, 10);
    res.replaceChildren();
    if (!list.length) return res.append(h('p', 'text-[13px] text-toss-muted', '1km 안에 없어요'));
    res.append(h('p', 'px-1 pt-1 text-[12px] font-bold text-toss-muted', '카카오 검색'));
    list.forEach(({ q, k, p }) => {
      res.append(pickBox(d, q.name, join(`${p.name || '내 위치'}에서 ${Math.round(k * 1000)}m`, q.cat), 'k:' + q.id, () => { putStop(d, addExt(extItem(q, code))); }));
    });
  } catch (e) { res.replaceChildren(h('p', 'text-[13px] text-toss-muted', e.message === 'request' ? '웹 앱이 예전 버전이에요 — 새 버전 배포 필요' : '카카오 찾기 실패')); }
}
/** 코스 카드 ⋯ (Stitch 여행시트_상세로딩). 빼기는 편집에서 밀어서 */
function stopSheet(s, i) {
  const d = draft(), t = stopTime(i), was = +s.stay || 0; let stay = was;
  const val = h('span', 'w-14 text-center text-[16px] font-bold text-toss-ink tabular-nums', stay + '분');
  const memo = h('textarea', 'w-full rounded-2xl bg-toss-card border border-toss-line p-3.5 text-[14px] text-toss-ink placeholder:text-toss-muted', null, { rows: '2', maxlength: '200', placeholder: '예약번호, 주문할 메뉴', 'aria-label': '메모' }); memo.value = s.memo || '';
  const memoV = () => memo.value.replace(/\s*\n\s*/g, ' / ').trim();
  const save = btn('', [ic('check', 'text-[18px]'), h('span', '', '저장')], () => { const re = stay !== (+s.stay || 0); s.stay = stay; s.memo = memoV(); closeSheet(); if (re) changed(d, true, '머무는 시간 바뀜'); else saveDraft(); drawTrip(); });
  const paint_ = () => { const on = stay !== was || memoV() !== (s.memo || '');   // 바꾸고 저장 안 한 상태면 저장 버튼이 켜짐
    val.className = 'w-14 text-center text-[16px] font-bold tabular-nums ' + (stay !== was ? 'text-toss-bluet' : 'text-toss-ink');
    save.className = 'w-full min-h-12 rounded-2xl text-[15px] font-bold inline-flex items-center justify-center gap-1.5 ' + (on ? 'bg-toss-blue text-white' : 'bg-toss-card border border-toss-line text-toss-muted'); };
  memo.addEventListener('input', paint_);
  const step = (n, label, txt) => btn('w-10 h-10 rounded-xl bg-toss-card border border-toss-line text-toss-ink text-[18px] font-bold inline-flex items-center justify-center', txt, () => { stay = Math.max(0, Math.min(600, (n > 0 ? Math.floor(stay / 10) : Math.ceil(stay / 10)) * 10 + n)); val.textContent = stay + '분'; paint_(); }, { 'aria-label': label });
  const row = (icon, txt, f) => btn('w-full min-h-12 px-4 flex items-center gap-3 bg-toss-card text-toss-ink text-[15px] font-semibold text-left', [ic(icon, 'text-[20px] text-toss-bluet'), h('span', 'flex-1', txt), ic('chevron_right', 'text-[18px] text-toss-muted')], f);
  paint_();
  sheet(s.name + (t && t.arrive ? ' · ' + t.arrive.slice(11) + ' 도착' : ''), null, [
    h('div', 'bg-toss-fill rounded-2xl p-4 flex flex-col gap-3', [
      h('div', 'flex items-center justify-between gap-2', [h('span', 'text-[15px] font-bold text-toss-ink', '머무는 시간'), h('span', 'inline-flex items-center gap-2', [step(-10, '10분 줄이기', '−'), val, step(10, '10분 늘리기', '+')])]),
      h('div', 'flex flex-col gap-1.5', [h('span', 'text-[12px] font-bold text-toss-muted', '메모'), memo]),
      save]),
    h('div', 'rounded-2xl border border-toss-line divide-y divide-toss-line overflow-hidden', [
      row('near_me', '지금 시간·지금 위치에서 시작', () => { s.stay = stay; s.memo = memoV(); startNow(d, s); }),   // 바꾼 머무는 시간이 사라지지 않게
      openRowOf(s) ? row('storefront', '가게 상세 보기', () => { closeSheet('reuse'); openDetail(openRowOf(s)); }) : visitRowOf(s) ? row('edit_note', '방문 기록 남기기', () => { closeSheet('reuse'); visitSheet(visitRowOf(s), null, 'new'); }) : null,
      inKr(s) || !located(s) ? row('directions_car', '카카오T 택시 부르기', () => callTaxi(withGeo(s))) : null,
      row('swap_horiz', '다른 장소로 교체', () => { closeSheet('reuse'); addSheet('', false, s); })
    ].filter(Boolean))]);
}
/** 이 장소부터 지금 시각·내 위치 기준으로 다시 계산. 앞 장소는 시간 없이 남음 (여행 중이면 건너뜀으로) */
function startNow(d, s) {
  S.here = null; d.now = { uid: s.uid, date: today(), time: hhmm() };
  if (d.go) for (const x of d.stops) { if (x === s) break; if (!d.go.done[x.uid]) { d.go.done[x.uid] = 'skip'; (d.go.last = d.go.last || []).push(x.uid); } }
  closeSheet(); clearTimeout(T.timer); T.pending = false; d.result = null; saveDraft(); calc();
}
/** 카카오T 앱 열기. 목적지를 넣는 앱 주소는 공식 문서가 없어서, 안 채워질 때를 위해 이름·주소도 복사해 둠 */
function callTaxi(p) {
  if (!mobile()) return toast('카카오T는 휴대폰에서 열 수 있어요');
  copy([p.name, p.ext ? '' : p.addr].filter(Boolean).join(' '), '목적지를 복사했어요 — 카카오T에 안 들어가 있으면 붙여넣어 주세요');
  setTimeout(() => { location.href = 'kakaot://taxi/set' + (located(p) ? '?' + new URLSearchParams({ dest_lat: p.y, dest_lng: p.x }) : ''); }, 350);
}

/* ───── 일정 붙여넣기: 안내문 복사 → 외부 AI가 정해진 형식으로 → 붙여넣기 → 내 목록·카카오와 맞춤 → 미리보기 → 추가 (Stitch 여행시트_상세로딩) ───── */
const PLAN_GUIDE = () => `아래 내 여행 이야기를 일정 목록으로 바꿔 줘. 다른 말은 쓰지 말고 이 형식의 줄만 출력해.

날짜 | 시간 | 장소 | 메모

규칙
- 한 줄에 장소 하나. 칸은 | 로 나눔
- 날짜는 2026-12-26처럼, 시간은 24시간제 10:00처럼. 시간을 모르면 앞뒤 일정에 맞게 정함
- 장소는 지도에서 검색되는 정식 이름. 앞에 지역을 붙이고 지점 이름도 씀 (예: 부산 벡스코)
- 예약번호, 주문할 메뉴, 주의할 점은 메모에. 없으면 비움
- 이동이나 휴식처럼 장소가 아닌 줄은 빼기
- 같은 곳을 두 번 가면 두 줄로 씀
- 오늘은 ${today()}. 연도가 없으면 가장 가까운 앞날로

내 여행 이야기:
`;
function readDate(t, base) {
  const f = (y, a, b) => `${y}-${String(a).padStart(2, '0')}-${String(b).padStart(2, '0')}`, good = (a, b) => +a >= 1 && +a <= 12 && +b >= 1 && +b <= 31;
  let m = String(t).match(/(\d{4})\s*[-./년]\s*(\d{1,2})\s*[-./월]\s*(\d{1,2})/);
  if (m) return good(m[2], m[3]) ? f(m[1], m[2], m[3]) : '';
  m = String(t).match(/(?:^|[^\d:])(\d{1,2})\s*[-./월]\s*(\d{1,2})(?![\d:])/);
  if (!m || !good(m[1], m[2])) return '';
  const y = +(base || today()).slice(0, 4), x = f(y, m[1], m[2]);
  return x < addDate(today(), -60) ? f(y + 1, m[1], m[2]) : x;   // 연도 없는 1월 일정 → 내년
}
function readTime(t) {
  const m = String(t).match(/(오전|오후)?\s*(\d{1,2})\s*(?::\s*(\d{2})|시\s*(?:(\d{1,2})\s*분|(반))?)/); if (!m) return '';
  let x = +m[2]; if (m[1] === '오후' && x < 12) x += 12; if (m[1] === '오전' && x === 12) x = 0;
  return x > 23 ? '' : `${String(x).padStart(2, '0')}:${String(m[3] || m[4] || (m[5] ? 30 : 0)).padStart(2, '0')}`;
}
/** 붙여넣은 글 → [{date,time,name,memo}] (날짜·시간순). 표·글머리·굵은 글씨가 섞여도 읽음 */
function parsePlan(txt, base) {
  const out = []; let date = '', prev = '';
  for (let line of String(txt).split(/\r?\n/)) {
    line = line.replace(/\*\*|`/g, '').replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '').trim().replace(/^\|/, '').replace(/\|$/, '').trim();
    if (!line || /^[\s|:\-–=]+$/.test(line)) continue;
    const c = line.split(/\s*[|\t]\s*/);
    if (c.length > 1 && !readDate(c[0], base) && readTime(c[0])) c.unshift('');   // 날짜 칸이 없는 줄
    if (c.length < 3) { const dt = line.length < 30 && readDate(line, base); if (dt) { date = dt; prev = ''; } continue; }   // '12월 26일' 같은 머리 줄
    const dt = readDate(c[0], base), name = c[2].replace(/\[(.*?)\]\(.*?\)/, '$1').trim();
    if (!name || /^(장소|장소명|-)$/.test(name)) continue;
    if (dt && dt !== date) { date = dt; prev = ''; }
    const time = readTime(c[1]);
    out.push({ date: date || base || today(), time, sort: time || prev, name: name.slice(0, 60), memo: c.slice(3).join(' · ').replace(/^(-|없음)$/, '').trim().slice(0, 200) });
    prev = time || prev;
  }
  return out.map((p, i) => [p, i]).sort((a, b) => a[0].date.localeCompare(b[0].date) || a[0].sort.localeCompare(b[0].sort) || a[1] - b[1]).map(x => x[0]).slice(0, 40);
}
/** 한 줄을 장소와 맞춤: 내 목록에 이름이 같은 곳이 하나면 그곳(영업시간까지 있음), 아니면 카카오. 여러 곳이면 고르게 둠 */
async function matchPlan(p) {
  const w = p.name.split(/\s+/), short = w.length > 1 ? w.slice(1).join(' ') : p.name, full = nm_(p.name), tail = nm_(short);
  const own = pool().concat((S.data.etc || []).filter(r => !ETC_FOOD.test(r.구분 || ''))).filter(r => { const x = nm_(fullName(r)); return coordOf(r) && (x === full || (x === tail && String(r.주소 || '').includes(w[0]))); });
  if (own.length === 1) return Object.assign(p, { state: 'ok', it: pickItem(own[0]) });
  let ps = [];
  for (const q of new Set([p.name, p.name.replace(/\(.*?\)/g, ' ').replace(/\s+/g, ' ').trim(), short].map(x => x.slice(0, 40)))) { if (q.length < 2) continue; ps = (await api(S.conn, { act: 'search', q })).places || []; if (ps.length) break; }
  const eq = ps.filter(x => nm_(x.name) === full || nm_(x.name) === tail), like = ps.filter(x => nm_(x.name).includes(tail) || full.includes(nm_(x.name)));
  const one = eq.length === 1 ? eq[0] : !eq.length && like.length === 1 ? like[0] : null;
  if (one) return Object.assign(p, { state: 'ok', it: extItem(one) });
  return Object.assign(p, { state: like.length ? 'many' : 'none', cands: eq.length ? eq : like.length ? like : ps });
}
function planSheet() {
  const ta = h('textarea', 'w-full rounded-2xl bg-toss-fill border-0 p-3.5 text-[14px] text-toss-ink placeholder:text-toss-muted', null, { rows: '7', placeholder: '2026-12-26 | 10:00 | 부산 벡스코 | 전시 입장권 2장', 'aria-label': 'AI가 준 일정', on: { input: () => { T.planText = ta.value; } } });
  ta.value = T.planText || '';
  const note = h('p', 'text-[13px] font-semibold text-toss-red break-keep'); note.hidden = true;
  const go = btn('w-full min-h-12 rounded-2xl bg-toss-blue text-white text-[15px] font-bold', '미리보기', async () => {
    const rows = parsePlan(ta.value, draft().date), say = t => { note.textContent = t; note.hidden = false; shakeEl(ta); };
    if (!rows.length) return say('읽을 수 있는 줄이 없어요. 날짜 | 시간 | 장소 | 메모 형식인지 확인해 주세요.');
    go.disabled = true; note.hidden = true; let n = 0;
    const box = SHEET && SHEET.box, tick = () => { go.textContent = `장소 찾는 중… ${n} / ${rows.length}`; }; tick();
    try {
      const left = rows.slice(); await Promise.all([0, 1, 2].map(async () => { while (left.length) { await matchPlan(left.shift()); n++; tick(); } }));
      if (SHEET && SHEET.box === box) { T.plan = rows; planPreview(); }   // 기다리다 닫았으면 안 띄움
    } catch (e) { go.disabled = false; go.textContent = '미리보기'; say(e.message === 'quota' ? '오늘 카카오 검색 한도를 다 썼어요' : '카카오 검색에 실패했어요. 다시 눌러 주세요.'); }
  });
  sheet('일정 붙여넣기', null, [
    h('div', 'flex items-center justify-between gap-2', [h('span', 'text-[15px] font-bold text-toss-ink', 'AI에 보낼 안내문'), btn('min-h-9 px-3.5 rounded-xl bg-toss-fill text-toss-ink text-[12px] font-bold inline-flex items-center gap-1', '복사', e => copy(PLAN_GUIDE(), '안내문을 복사했어요. AI에 붙여넣고 여행 이야기를 이어 적어 주세요', e.currentTarget))]),
    ta, note, go]);
}
const dayGap = (a, b) => Math.round((Date.parse(a) - Date.parse(b)) / 864e5);
/** 지금 여행과 날짜가 많이 다르면 새 여행으로 */
function planFresh(d, rows) { return d.stops.length > 0 && (!d.date || dayGap(rows[0].date, d.date) < -6 || dayGap(rows[rows.length - 1].date, d.date) > 13); }
function planPreview() {
  const rows = T.plan, d = draft(), bad = rows.filter(p => p.state !== 'ok').length, ok = rows.length - bad, fresh = planFresh(d, rows), day1 = fresh || !d.stops.length || rows[0].date < d.date ? rows[0].date : d.date;
  const list = []; let cur = '';
  rows.forEach(p => {
    if (p.date !== cur) { cur = p.date; list.push(h('p', 'text-[13px] font-semibold text-toss-body tabular-nums pt-1', `${dayGap(p.date, day1) + 1}일차 · ${dayLabel(p.date)}`)); }
    const has = p.state === 'ok', sub = has ? join((p.it.addr || '').split(' ').slice(0, 4).join(' '), p.memo) : p.state === 'many' ? `${p.cands.length}곳 중에서 고르기` : '못 찾았어요';
    list.push(btn('w-full text-left p-3.5 rounded-2xl bg-toss-fill flex items-center justify-between gap-2', [
      h('div', 'min-w-0', [h('p', 'flex items-center gap-2 min-w-0', [h('span', 'text-[13px] font-semibold tabular-nums shrink-0 ' + (has ? 'text-toss-bluet' : 'text-toss-body'), p.time || '--:--'), h('span', 'text-[15px] font-bold text-toss-ink truncate', has ? p.it.name : p.name)]),
        h('p', 'text-[13px] truncate ' + (p.state === 'none' ? 'font-semibold text-toss-red' : 'text-toss-muted'), sub)]),
      has ? null : h('span', 'h-8 px-3 rounded-xl text-[12px] font-bold inline-flex items-center shrink-0 ' + (p.state === 'many' ? 'bg-toss-blue-soft text-toss-bluet' : 'bg-toss-card text-toss-ink'), p.state === 'many' ? '고르기' : '직접 고르기')].filter(Boolean), () => planPick(p), { 'aria-label': `${has ? p.it.name : p.name} 장소 바꾸기` }));
  });
  sheet('이렇게 넣을까요?', join(bad ? `${rows.length}곳 중 ${bad}곳은 골라 주세요 (안 고르면 빼고 넣어요)` : '', fresh ? '지금 여행과 날짜가 멀어서 새 여행으로 만들어요' : '') || null, [
    h('div', 'flex flex-col gap-2', list),
    h('div', 'grid grid-cols-2 gap-2.5', [btn('min-h-12 rounded-2xl bg-toss-fill text-toss-ink text-[15px] font-bold', '취소', () => closeSheet()),
      btn('min-h-12 rounded-2xl bg-toss-blue text-white text-[15px] font-bold', `${ok}곳 추가`, planApply, { disabled: !ok })])]);
}
function planPick(p) {
  const res = h('div', 'flex flex-col gap-2');
  const inp = h('input', 'w-full bg-transparent border-0 p-0 text-[14px] font-medium text-toss-ink', null, { type: 'search', value: p.name, enterkeyhint: 'search', maxlength: '40', 'aria-label': '장소 이름' });
  const draw = ps => res.replaceChildren(...(ps.length ? ps.map(x => btn('w-full p-3.5 rounded-2xl bg-toss-fill text-left', [h('p', 'text-[15px] font-bold text-toss-ink', x.name), h('p', 'text-[12px] text-toss-muted', join(x.cat, x.addr))], () => { p.it = extItem(x); p.state = 'ok'; planPreview(); })) : [h('p', 'text-[13px] text-toss-muted break-keep', '결과가 없어요. 이름을 짧게 바꿔서 찾아보세요.')]));
  const find = async () => { const q = inp.value.trim(); if (q.length < 2) return; inp.blur(); res.replaceChildren(h('p', 'text-[13px] text-toss-muted', '카카오에서 찾는 중…')); try { draw((await api(S.conn, { act: 'search', q })).places || []); } catch (e) { res.replaceChildren(h('p', 'text-[13px] text-toss-muted', e.message === 'quota' ? '오늘 카카오 검색 한도를 다 썼어요' : '카카오 검색 실패')); } };
  inp.addEventListener('keydown', e => { if (e.key === 'Enter') find(); });
  sheet('어느 곳이 맞아요?', p.name, [
    h('div', 'flex items-center gap-2', [h('label', 'flex-1 min-w-0 flex items-center gap-2 bg-toss-fill rounded-2xl px-3.5 min-h-11', [ic('search', 'text-[18px] text-toss-muted shrink-0'), inp]), btn('min-h-11 px-4 rounded-2xl bg-toss-blue text-white text-[14px] font-bold shrink-0', '검색', find)]),
    res, btn('w-full min-h-11 rounded-2xl bg-toss-fill text-toss-body text-[14px] font-bold', '미리보기로 돌아가기', planPreview)]);
  if (p.cands && p.cands.length) draw(p.cands); else if (p.state === 'ok') find(); else draw([]);
}
function planApply() {
  const rows = T.plan.filter(p => p.state === 'ok'); let d = draft();
  if (planFresh(d, T.plan)) { d = newTrip('', rows[0].date, d.mode); useTrip(d); }
  else if (!d.stops.length) { d.date = rows[0].date; d.days = 1; d.times = {}; }
  else if (rows[0].date < d.date) {   // 지금 여행보다 앞 날짜 → 기존 일차를 뒤로 밂 (날짜는 그대로)
    const n = dayGap(d.date, rows[0].date), old = nDays(d), tm = Array.from({ length: old }, (_, i) => dayTime(d, i + 1));
    d.stops.forEach(s => { s.day = dayOf(s) + n; }); d.date = rows[0].date; d.times = {}; d.time = '09:00'; tm.forEach((v, i) => setDayTime(d, i + 1 + n, v)); d.days = old + n;
  }
  const had = new Set(d.stops.map(dayOf)), seen = new Set(), m = x => hm(...x.split(':'));
  rows.forEach((p, i) => {
    const it = Object.assign({}, p.it, { uid: newUid(), day: dayGap(p.date, d.date) + 1, memo: p.memo }), nx = rows[i + 1];
    if (it.ext) addExt(it);
    if (p.time) it.plan = p.time;
    // 머무는 시간 = 다음 일정까지 남은 시간 - 어림한 이동 시간 (10분 단위)
    if (nx && nx.date === p.date && p.time && nx.time && m(nx.time) > m(p.time)) it.stay = Math.max(10, Math.min(600, Math.floor((m(nx.time) - m(p.time) - (located(it) && located(nx.it) ? estMin(geoKm([it.y, it.x], [nx.it.y, nx.it.x]), d.mode) : 20)) / 10) * 10));
    if (!had.has(it.day) && !seen.has(it.day) && p.time) setDayTime(d, it.day, p.time);
    seen.add(it.day); d.stops.push(it); ENTER.add(it.uid);
  });
  T.plan = null; T.planText = ''; T.day = 0; T.tab = 'line'; d.now = null; changed(d, true, '일정 추가'); closeSheet(); drawTrip(); toast(`${rows.length}곳을 넣었어요`);
}
/** 프롬프트 + AI 고르기 (API 연결 없음 — 복사하고 그 사이트를 엶). 마지막 선택은 이 기기에 기억 */
const AIS = [['chatgpt', 'ChatGPT', 'https://chatgpt.com/'], ['gemini', 'Gemini', 'https://gemini.google.com/app'], ['claude', 'Claude', 'https://claude.ai/new']];
function promptSheet() {
  let ai = lsJ('matjip.ai', 'chatgpt'); if (!AIS.some(a => a[0] === ai)) ai = 'chatgpt';
  const text = asPrompt(), segBox = h('div');
  const go = btn('w-full min-h-12 rounded-2xl bg-toss-blue text-white text-[15px] font-bold inline-flex items-center justify-center gap-1.5');
  const drawSeg = () => { segBox.replaceChildren(seg(AIS.map(([v, t]) => [v, t]), ai, v => { ai = v; lsW('matjip.ai', v); drawSeg(); })); go.replaceChildren(ic('content_copy', 'text-[18px]'), h('span', '', `복사하고 ${AIS.find(a => a[0] === ai)[1]} 열기`)); };
  drawSeg();
  go.onclick = () => { copy(text, '프롬프트 복사했어요 — 붙여넣기 하세요'); openUrl(AIS.find(a => a[0] === ai)[2]); };
  sheet('여행 코스 프롬프트', '복사해서 내 AI에 붙여넣기', [
    h('div', 'bg-toss-fill rounded-2xl p-4 text-[13px] text-toss-body leading-relaxed break-keep whitespace-pre-wrap max-h-[40vh] overflow-y-auto', text),
    h('div', 'flex flex-col gap-1.5', [h('span', 'text-[12px] font-bold text-toss-muted', '어느 AI로 열까요?'), segBox]),
    go, btn('w-full min-h-11 rounded-2xl bg-toss-fill text-toss-ink text-[14px] font-bold', '복사만 하기', () => copy(text, '프롬프트 복사했어요'))]);
}

/* ───── 시트 [여행] 탭 (쓰기 열쇠만) ───── */
function fromSheet(t) {
  const look_ = new Map([S.data.db, S.data.yt, S.data.etc].flatMap(l => l || []).map(r => [keyOf(r), r]));
  const first = t.stops[0] && t.stops[0].kind === '출발';
  const stayNum = s => s.stay === '' || s.stay == null || isNaN(+s.stay) ? (s.kind === '숙소' ? 0 : STAY) : +s.stay;
  const times = {};
  const stops = t.stops.filter(s => s.kind !== '출발').map(s => {
    const day = s.date && t.date ? Math.max(1, dayGap(s.date, t.date) + 1) : 1; if (day > 1 && s.time) times[day] = s.time;   // 줄마다 그날 날짜·출발 시각이 있음 (웹 앱 1.2.5부터)
    if (/^k:/.test(s.key)) return withGeo({ tab: 'ext', key: s.key, kind: s.kind, name: s.name, ext: true, url: 'https://place.map.kakao.com/' + s.key.slice(2), hours: '', closed: '', stay: stayNum(s), memo: s.memo || '', day });
    const r = look_.get(s.key);
    return Object.assign(r ? pickItem(r) : { key: s.key, kind: s.kind, name: s.name, x: +s.x, y: +s.y, addr: '', hours: '', closed: '' }, { stay: stayNum(s), memo: s.memo || '', day });
  });
  return { id: t.id, name: t.name, date: t.date, time: t.time, times, start: first ? 'here' : 'first', mode: 'car', stops, result: null, go: null, now: null, days: 1 };
}
async function loadSheet() {
  if (S.role !== 'w') { T.sheet = []; return; }
  try { T.sheet = (await api(S.conn, { act: 'trips' })).trips || []; T.sheetLoaded = true; } catch (e) { T.sheet = []; }
}
const oldApp = () => !S.app || S.app.localeCompare('1.2.5', undefined, { numeric: true }) < 0;   // 일차·13곳 이상 저장은 웹 앱 1.2.5부터
async function saveSheet(ev) {
  const b = ev.currentTarget;
  const d = draft(), r = resOf(d);
  if (!r || !r.times.some(Boolean)) return toast('시간 계산이 끝난 뒤에 저장할 수 있어요');
  if (oldApp() && (nDays(d) > 1 || d.stops.length > 12)) return toast('여러 날 여행을 시트에 저장하려면 웹 앱을 새 버전으로 배포해야 해요');
  const stops = d.stops.map((s, i) => {
    const l = r.legs[i];   // 카카오 외부 장소는 좌표 안 보냄
    return { kind: s.kind, key: s.key, name: s.name, x: s.ext ? '' : s.x, y: s.ext ? '' : s.y, stay: s.stay, arrive: (r.times[i] || {}).arrive || '', memo: s.memo || '', date: dayDate(d, dayOf(s)), time: dayTime(d, dayOf(s)),
      legMin: l && l.ok ? l.min : '', legKm: l && l.ok ? (l.km ?? l.line ?? '') : '', legMode: l ? (!l.ok ? '실패' : l.est ? r.mode + '·어림' : l.mode || r.mode) : '' };
  });
  if (d.start === 'here') stops.unshift({ kind: '출발', key: '', name: '내 위치', x: '', y: '', stay: 0, arrive: '', memo: '', date: stops[0].date, time: stops[0].time, legMin: '', legKm: '', legMode: '' });   // 내 위치 좌표는 안 보냄
  try { await morphBtn(b, () => api(S.conn, { act: 'saveTrip', trip: { id: d.id, name: d.name, date: d.date, time: d.time, stops } })); toast('시트 [여행] 탭에 저장했어요'); T.sheetLoaded = false; if (inSheet(b)) closeSheet(); }
  catch (e) { toast(e.message === 'readonly' ? '이 기기는 읽기 열쇠라 시트 저장이 안 돼요' : '시트 저장 실패'); }
}

/* ───── 복사 ───── */
function asText() {
  const d = draft(), r = resOf(d), days = nDays(d), out = [`${d.name || '여행'} · ${d.date}${days > 1 ? ` ~ ${dayDate(d, days)}` : ''}`]; let cur = 0;
  d.stops.forEach((s, i) => {
    if (days > 1 && dayOf(s) !== cur) { cur = dayOf(s); out.push('', `[${cur}일차 · ${dayLabel(dayDate(d, cur))}]`); }
    const t = (r && r.times[i]) || {}, l = r && r.legs[i];
    if (r && r.starts[i]) out.push(`${r.starts[i]} 출발 · 내 위치`);
    if (l) { const mk = { walk: '🚶', transit: '🚇' }[r.mode] || '🚗';   // 도보·대중교통은 어림값(직선거리) 표시
      out.push(!l.ok ? `   ${mk} (시간 모름)` : l.est ? `   ${mk} 약 ${fmtMin(l.min)} · 직선 ${l.line}km (어림)` : `   ${mk} ${l.min}분` + (l.km != null ? ` ${l.km}km` : '')); }
    out.push((t.arrive ? t.arrive.slice(11) + '~' + t.leave.slice(11) : r ? '--:--' : `${i + 1}.`) + ' ' + s.name + (s.addr && !s.ext ? ` (${s.addr})` : '') + (s.memo ? ` — ${s.memo}` : ''));
  });
  return out.join('\n');
}
function asPrompt() {
  const d = draft(), day = DAYS[new Date(d.date + 'T12:00:00+09:00').getDay()], how = { car: '자동차', walk: '도보', transit: '대중교통' }[d.mode] || '자동차';
  const nd = nDays(d), span = nd > 1 ? Array.from({ length: nd }, (_, i) => `${i + 1}일차 ${dayLabel(dayDate(d, i + 1))} ${dayTime(d, i + 1)} 출발`).join(' / ') : `${d.date} (${day}) · 출발: ${d.time}`;
  return `# ${nd > 1 ? nd + '일' : '하루'} ${how} 동선 짜기
날짜: ${span} · 출발지: ${d.start === 'here' ? '내 위치(출발 동네만 물어볼 것)' : '1번 장소'}
규칙
- 이동 시간은 카카오맵 또는 네이버지도 ${how} 길찾기에서 '그 구간 출발 시각' 기준으로 확인한 값을 그대로 쓸 것. 추정하거나 임의로 늘리지 말 것. 확인 못 하면 '모름'
- 각 장소 머무는 시간은 아래 적힌 분 그대로
- 각 장소의 그날 영업시간·휴무·라스트오더를 지도에서 확인하고, 도착 시각에 영업 안 하면 순서를 바꾸거나 경고
- 방문 순서는 바꿔도 되지만 바꾼 이유를 쓸 것
- 웨이팅·주차 팁과 근처 대안 장소 2곳도 추천
출력: 표 하나 (순서 | 장소 | 도착 | 출발 | 직전 구간 이동(분·km, 출처) | 영업 확인 결과 | 주차)

장소 (이름 | 좌표 위도,경도 또는 카카오맵 링크 | 주소 | 머무는 분 | 시트 영업시간 | 정기휴무 | 주차 | 메모)
${d.stops.map((s, i) => `${i + 1}. ${nd > 1 ? `[${dayOf(s)}일차] ` : ''}${s.name} | ${s.ext ? s.url || '카카오 검색' : s.y + ',' + s.x} | ${s.ext ? '' : s.addr} | ${s.stay} | ${s.hours || '없음'} | ${s.closed || '없음'} | ${s.parkText || '없음'} | ${s.memo || ''}`).join('\n')}
`;
}
