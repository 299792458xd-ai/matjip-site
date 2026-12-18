'use strict';
/* 여행 탭 (Stitch v2_5 타임라인 · v2_7 시트 5~10)
   담기 → 순서(꾹 눌러 끌기) → 카카오 길찾기로 시간 계산(결과 그대로) → 영업시간 검사 → 여행 중 체크
   저장: 여행은 이 기기에 / 쓰기 열쇠면 시트 [여행] 탭에도 (직접 누를 때만)
   카카오 정책: 카카오에서 찾은 외부 장소는 이름·장소 ID·링크만 저장 (좌표·주소는 계산할 때 다시 받음). 내 위치 좌표는 어디에도 저장 안 함 */

const TKEY = 'matjip.trips', CKEY = 'matjip.cur', OLD_DKEY = 'matjip.draft', STAY = 60, DAYS = '일월화수목금토', RECALC_MS = 3500;
const T = { list: null, sheet: [], geo: new Map(), tab: 'line', edit: false, pending: false, busy: false, timer: 0, msg: '' };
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
  c.stops = c.stops.map(s => s.ext ? { tab: 'ext', key: s.key, kind: s.kind, label: s.label, name: s.name, ext: true, url: s.url, stay: s.stay, from: s.from, memo: s.memo } : s);
  if (c.result) { c.result.start = c.result.start ? { name: '내 위치' } : null; delete c.result.parking; }
  return c;
}
function withGeo(s) { const g = s.ext && T.geo.get(s.key); if (g) Object.assign(s, g); return s; }
function addExt(it) { T.geo.set(it.key, { x: it.x, y: it.y, addr: it.addr }); return it; }
function trips() {
  if (T.list) return T.list;
  T.list = lsJ(TKEY, []);
  const old = lsJ(OLD_DKEY, null);   // v0.9 초안 → 여행 목록으로 옮김
  if (old && old.stops && old.stops.length && !T.list.some(t => t.id === old.id)) T.list.unshift(old);
  try { localStorage.removeItem(OLD_DKEY); } catch (e) { }
  T.list.forEach(t => { t.mode = t.mode || 'car'; t.stops.forEach(withGeo); });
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
function useTrip(t) { if (!trips().includes(t)) trips().unshift(t); lsW(CKEY, t.id); T.edit = false; saveDraft(); }

/* ───── 담기 (맛집 탭 카드·상세에서) ───── */
const kindOfRow = r => !r.구분 ? '식당' : /카페|디저트/.test(r.구분) ? '카페' : /관광|시장/.test(r.구분) ? '관광' : /숙소/.test(r.구분) ? '숙소' : /식당/.test(r.구분) ? '식당' : '기타';
function pickItem(r) {
  const kind = r.식당ID ? (cafeOf(r) ? '카페' : '식당') : kindOfRow(r);
  return { tab: r.식당ID ? 'db' : r.구분 ? 'etc' : 'yt', key: keyOf(r), kind, name: fullName(r),
    x: parseFloat(r.경도), y: parseFloat(r.위도), addr: r.주소 || '', hours: r.영업시간 || '', closed: r.정기휴무 || '',
    label: cultOf(r) || r.구분 || '', area: areaOf(r), menu: cut(menuText(r), 30), rate: rateLine(r).split(' · ')[0] || '',
    park: parkOf(r).k, parkText: parkOf(r).t, stay: kind === '숙소' ? 0 : STAY };
}
const inTrip = (t, k) => t.stops.some(s => s.key === k || s.from === k);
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
  const k = keyOf(r);
  if (inTrip(t, k)) { t.stops = t.stops.filter(s => s.key !== k && s.from !== k); changed(t); toast(`${t.name || '여행'}에서 뺐어요`); return refresh(); }
  if (coordOf(r)) { t.stops.push(pickItem(r)); changed(t, true, '장소 추가'); toast(`${t.name || '여행'}에 담았어요 · ${t.stops.length}곳`); return refresh(); }
  // 좌표가 없으면 카카오에서 이름+주소로 찾음: 주소가 맞는 곳이 하나면 바로 담고, 아니면 고르게 함
  toast('카카오에서 위치 찾는 중…');
  try {
    const area = (r.주소 || '').split(/\s+/).slice(0, 2).join(' ') || r.권역 || r.동네 || '';
    const j = await api(S.conn, { act: 'search', q: (fullName(r) + ' ' + area).trim() });
    const nm = x => String(x || '').replace(/[\s·()（）\-]/g, '').toLowerCase();
    const ps = j.places || [], hit = ps.filter(p => sameAddr(r.주소, p.addr) && (nm(p.name).includes(nm(r.이름 || r.식당)) || nm(r.이름 || r.식당).includes(nm(p.name))));
    const put = p => { const it = Object.assign(pickItem(r), addExt({ tab: 'ext', key: 'k:' + p.id, from: k, x: +p.x, y: +p.y, addr: p.addr, ext: true, url: p.url })); t.stops.push(it); changed(t, true, '장소 추가'); toast('담았어요'); refresh(); };
    if (hit.length === 1) return put(hit[0]);
    const list = (hit.length ? hit : ps).slice(0, 4);
    if (!list.length) return toast('카카오에서 못 찾았어요');
    sheet('어느 곳이 맞아요?', hit.length ? '같은 주소가 여러 곳' : '주소가 딱 맞는 곳이 없어요', [h('div', 'flex flex-col gap-2', list.map(p => btn('w-full p-3.5 rounded-2xl bg-toss-fill text-left', [h('p', 'text-[15px] font-bold text-toss-ink', p.name), h('p', 'text-[12px] text-toss-muted', p.addr)], () => { closeSheet(); put(p); })))]);
  } catch (e) { toast(e.message === 'quota' ? '오늘 카카오 검색 한도를 다 썼어요' : '카카오 검색 실패 — 다시 눌러 줘'); }
}
/** 우리 주소와 카카오 주소가 같은 곳인지: 같은 낱말이 3개 이상이고 그중 번지(숫자)가 있음 */
function sameAddr(a, b) {
  const ta = String(a || '').split(/\s+/).filter(x => x.length > 1), tb = String(b || '').split(/\s+/), com = ta.filter(x => tb.includes(x));
  return com.length >= 3 && com.some(x => /\d/.test(x));
}
/** 바뀌면: 결과 지우고 저장, 여행 탭이 보이면 3.5초 뒤 다시 계산 */
function changed(t, recalc, why) {
  t = t || draft(); t.result = null; saveDraft();
  if (t === draft()) T.msg = '';   // 예전 오류 문구가 남지 않게
  if (t === draft() && recalc) { T.why = why || '순서 변경됨'; T.pending = true; clearTimeout(T.timer); T.timer = setTimeout(() => { T.pending = false; if (S.view === 'trip') calc(); }, RECALC_MS); }
}

const dayLabel = ds => ds ? `${+ds.slice(5, 7)}.${+ds.slice(8, 10)}(${DAYS[new Date(ds + 'T12:00:00+09:00').getDay()]})` : '날짜 없음';
/** 직선 60km 넘는 이웃 구간 (서울↔대전 같은 실수 잡기) */
function farLegs(d) {
  const out = [], pts = d.stops.map(withGeo).filter(s => isFinite(s.x) && isFinite(s.y) && s.x && s.y);
  for (let i = 1; i < pts.length; i++) { const k = geoKm([pts[i - 1].y, pts[i - 1].x], [pts[i].y, pts[i].x]); if (k > 60) out.push([pts[i - 1], pts[i], k]); }
  return out;
}
/** 코스에서 빼기 (되돌리기 가능) */
function removeStop(d, i) {
  const s0 = d.stops[i]; if (!s0) return;
  const el = [...document.querySelectorAll('#tStops .trip-item')].find(x => x.dataset.key === s0.key);
  leaveEl(el, () => {
    const at = d.stops.indexOf(s0); if (at < 0) return;
    const [s] = d.stops.splice(at, 1); changed(d, true, '장소 빠짐'); drawTrip();
    toast(`'${s.name}' 뺐어요`, '되돌리기', () => { d.stops.splice(at, 0, s); ENTER.add(s.key); changed(d, true, '장소 다시 넣음'); drawTrip(); });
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
    (/브레이크|휴게|쉬는/.test(part) ? brk : open).push(...ranges_(part));
  }
  if (!open.length) return /휴무|휴업/.test(seg_) ? { off: true } : null;
  for (const [x, y] of brk) open = open.flatMap(([a, b]) => x >= b || y <= a ? [[a, b]] : [[a, x], [y, b]].filter(([p, q]) => q > p));
  if (last != null && open.length && last < open[0][0]) last += 1440;   // 라스트오더 00:30 같은 자정 넘김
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
async function ensureGeo(d) {
  for (const s of d.stops) {
    if (!s.ext || (isFinite(s.x) && isFinite(s.y) && s.x && s.y)) continue;
    if (withGeo(s).x) continue;
    const j = await api(S.conn, { act: 'place', id: String(s.key).replace(/^k:/, ''), name: s.name });
    if (!j.found) throw new Error(`'${s.name}' 위치를 카카오에서 다시 못 찾았어요 — 빼거나 다시 담아 줘`);
    Object.assign(s, addExt({ key: s.key, x: j.x, y: j.y, addr: j.addr }));
  }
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
/** 시간 계산: 자동차는 카카오 결과 그대로. 도보·대중교통은 아직 시간 계산 안 함(직선거리만, 길찾기는 지도앱) */
async function calc() {
  const d = draft();
  if (!d.stops.length || T.busy) return;
  T.busy = true; T.msg = ''; drawTrip();
  try {
    let start = null, noHere = false;   // 내 위치 실패 → 시간을 다 지우지 않고 첫 장소부터 계산
    if (d.start === 'here') try { start = await here(); } catch (e) { noHere = true; }
    await ensureGeo(d);
    const inKr = p => p && p.x >= 124 && p.x <= 132 && p.y >= 33 && p.y <= 39;
    const abroadTrip = d.mode === 'car' && d.stops.map(withGeo).some(p => !inKr(p));   // 카카오 길찾기는 국내만
    const one = d.mode === 'car' && d.stops.length + (start ? 1 : 0) < 2;   // 구간이 없으면 API 안 부름
    if (d.mode !== 'car' || abroadTrip || one) {   // 도보·대중교통 (+ 해외·1곳 자동차): 직선거리 어림: 직선거리로 시간 어림 (예상 표시) → 영업시간 경고도 계속 봄
      const pts = (start ? [start] : []).concat(d.stops.map(withGeo));
      const legs = pts.slice(1).map((p, i) => { const line = Math.round(geoKm([pts[i].y, pts[i].x], [p.y, p.x]) * 10) / 10; return isFinite(line) ? { ok: true, est: true, line, min: estMin(line, d.mode) } : { ok: false, line: null }; });
      if (abroadTrip) T.msg = '해외는 카카오 길찾기가 안 돼서 직선거리로 어림했어요';
      d.result = { start, mode: d.mode, legs, times: estTimes(d, pts, legs, !!start), at: new Date().toISOString() };
    } else {
      const j = await api(S.conn, { act: 'route', date: d.date, time: d.time, start, priority: d.pri || 'RECOMMEND', noToll: !!d.noToll, stops: d.stops.map(s => ({ x: s.x, y: s.y, name: s.name, stay: s.stay })) });
      d.result = { start, mode: 'car', legs: j.legs, times: j.times, parking: j.parking || null, parkSrc: j.parkSrc || 'kakao', at: new Date().toISOString() };
      const bad = j.legs.filter(l => !l.ok).length;
      if (bad) T.msg = `조회 실패 구간 ${bad}개 — 그 뒤 시간은 비워 둠 (추정으로 안 채움)`;
    }
    if (noHere) T.msg = join('내 위치를 못 가져와서 첫 장소부터 계산했어요 (위치 권한 확인)', T.msg);
    saveDraft();
  } catch (e) {
    T.msg = { nokakao: '카카오 키(KAKAO_KEY)가 스크립트 속성에 없어요', quota: '오늘 길찾기 호출 한도를 다 썼어요 — 내일 다시', request: '길찾기를 못 했어요 — 국내 장소인지, 날짜·출발 시각이 맞는지 확인해 주세요.', net: '인터넷 연결 확인' }[e.message] || e.message || '계산 실패';
  }
  T.busy = false; drawTrip();
}
/** 이동수단 바꾸기: 시간을 지우지 않고 바로 다시 계산 (카드 출렁임 없게).
    도보·대중교통은 기기에서 바로 어림, 자동차는 같은 코스로 계산해 둔 게 있으면 그대로 */
function routeSig(d) { return [d.date, d.time, d.start, d.pri || '', d.noToll ? 1 : 0].concat(d.stops.map(s => s.key + ':' + s.stay)).join('|'); }
function switchMode(d, v) {
  if (d.result && d.result.mode) { d.byMode = d.byMode || {}; d.byMode[d.result.mode] = { sig: routeSig(d), result: d.result }; }
  d.mode = v;
  const keep = d.byMode && d.byMode[v];
  if (keep && keep.sig === routeSig(d)) { d.result = keep.result; saveDraft(); return drawTrip(); }
  saveDraft();
  if (v !== 'car') return calc();   // 기기 안 계산이라 바로 끝남
  T.why = '이동 수단 바뀜'; drawTrip(); calc();
}
/** 직선거리 → 분 (어림): 도보 4.5km/h에 길 굽음 1.3배, 대중교통 22km/h·1.4배 + 갈아타기·기다림 12분 */
function estMin(line, mode) { return mode === 'walk' ? Math.max(1, Math.round(line * 1.3 / 4.5 * 60)) : Math.max(8, Math.round(line * 1.4 / 22 * 60 + 12)); }
function estTimes(d, pts, legs, hasStart) {
  const fmt = ms => { const x = new Date(ms + 9 * 3600e3).toISOString(); return x.slice(0, 10) + ' ' + x.slice(11, 16); };
  const stay = pts.map((p, i) => hasStart && i === 0 ? 0 : +p.stay || 0), out = [];
  let t = new Date(d.date + 'T' + d.time + ':00+09:00').getTime();
  out.push({ arrive: fmt(t), leave: fmt(t + stay[0] * 6e4) }); t += stay[0] * 6e4;
  for (let i = 1; i < pts.length; i++) { const l = legs[i - 1]; if (!l.ok) { for (; i < pts.length; i++) out.push({ arrive: '', leave: '' }); break; } const a = t + l.min * 6e4; out.push({ arrive: fmt(a), leave: fmt(a + stay[i] * 6e4) }); t = a + stay[i] * 6e4; }
  return out;
}
/** 최적화: 카카오 실제 운전 시간(지금 교통)으로 순서, 실패하면 직선거리 */
async function autoOrder() {
  const d = draft();
  if (d.stops.length < 2) return toast('두 곳 이상 담아야 해요');
  T.busy = true; drawTrip();
  try {
    const start = d.start === 'here' ? await here().catch(() => null) : null;   // 위치 실패면 첫 장소부터
    await ensureGeo(d);
    const stay = d.stops.filter(s => s.kind === '숙소'), rest = d.stops.filter(s => s.kind !== '숙소');   // 숙소는 늘 맨 끝
    if (rest.length >= 2) {
      try { const j = await api(S.conn, { act: 'order', start, stops: rest.map(s => ({ x: s.x, y: s.y, name: s.name })) }); d.stops = j.order.map(i => rest[i]).concat(stay); toast('실제 운전 시간 기준으로 순서를 정했어요'); }
      catch (e) { const out = [], left = rest.slice(); let cur = start || left.shift(); if (!start) out.push(cur); while (left.length) { left.sort((p, q) => flat(cur, p) - flat(cur, q)); cur = left.shift(); out.push(cur); } d.stops = out.concat(stay); toast('카카오 조회 실패 — 직선거리로 순서를 정했어요'); }
    } else d.stops = rest.concat(stay);
    d.result = null; saveDraft();
  } catch (e) { toast(e.message); }
  T.busy = false; calc();
}

/* ───── 꾹 눌러 끌기: 카드 어디든 0.4초 누르면 편집 모드로 바뀌고 손가락에 붙음 ───── */
const HOLD_MS = 400;
function dragSort(box, onDrop, onSwipe) {
  let tm = 0, st = null, raf = 0, lastY = 0;
  const items = () => [...box.querySelectorAll('.trip-item')];
  const others = () => items().filter(x => x !== st.li);
  const slot = () => others().filter(x => { const r = x.getBoundingClientRect(); return lastY > r.top + r.height / 2; }).length;
  const mark = () => { const o = others(), k = slot(); o.forEach((x, i) => { x.classList.toggle('dropbefore', i === k); x.classList.toggle('dropafter', k === o.length && i === o.length - 1); }); };
  const place = () => { st.li.style.transform = `translateY(${lastY - st.y + window.scrollY - st.sy}px)`; mark(); };
  const loop = () => { if (!st || !st.on) return; const hh = window.innerHeight; if (lastY < 90) window.scrollBy(0, -14); else if (lastY > hh - 120) window.scrollBy(0, 14); place(); raf = requestAnimationFrame(loop); };
  const end = () => { clearTimeout(tm); cancelAnimationFrame(raf); if (st) { if (st.on) T.noClick = Date.now() + 400; st.li.classList.remove('lift'); st.li.style.transform = ''; st.li.style.opacity = ''; items().forEach(x => x.classList.remove('dropbefore', 'dropafter')); } st = null; };
  box.addEventListener('pointerdown', e => {
    if (e.button > 0 || st) return;
    const li = e.target.closest('.trip-item'); if (!li || e.target.closest('button:not(.drag),input,a')) return;
    st = { li, id: e.pointerId, x: e.clientX, y: e.clientY, sy: window.scrollY, on: false }; lastY = e.clientY;
    tm = setTimeout(() => {
      if (!T.edit) { T.edit = true; box.querySelectorAll('.edit-only').forEach(x => { x.hidden = false; }); box.querySelectorAll('.view-only').forEach(x => { x.hidden = true; }); const eb = $('tEditBtn'); if (eb) eb.replaceWith(editBtn()); }
      st.on = true; li.classList.add('lift'); try { li.setPointerCapture(st.id); } catch (x) { }
      if (navigator.vibrate) navigator.vibrate(12);
      loop();
    }, HOLD_MS);
  });
  box.addEventListener('pointermove', e => {
    if (!st || e.pointerId !== st.id) return;
    lastY = e.clientY;
    const dx = e.clientX - st.x, dy = e.clientY - st.y;
    if (st.sw) { st.li.style.transform = `translateX(${Math.min(0, dx)}px)`; st.li.style.opacity = String(Math.max(0.35, 1 + Math.min(0, dx) / 300)); return; }
    // 왼쪽으로 밀어서 빼기 (아이디어 1) — 화면 왼쪽 가장자리(뒤로 가기 제스처)는 건드리지 않음
    if (!st.on && onSwipe && st.x > 28 && dx < -12 && Math.abs(dx) > Math.abs(dy) * 1.5) { clearTimeout(tm); st.sw = true; try { st.li.setPointerCapture(st.id); } catch (x) { } return; }
    if (!st.on && Math.hypot(dx, dy) > 8) end();
  });
  box.addEventListener('touchmove', e => { if (st && st.on) e.preventDefault(); }, { passive: false });
  box.addEventListener('contextmenu', e => { if (st) e.preventDefault(); });
  box.addEventListener('pointerup', e => {
    if (!st || e.pointerId !== st.id) return;
    if (st.sw) {
      const li = st.li, dx = e.clientX - st.x, i = items().indexOf(li); st = null; T.noClick = Date.now() + 400;
      li.style.transition = 'transform 200ms cubic-bezier(0.22,1,0.36,1), opacity 200ms ease';
      if (dx < -90) { li.style.transform = 'translateX(-110%)'; li.style.opacity = '0'; setTimeout(() => onSwipe(i), 190); }
      else { li.style.transform = ''; li.style.opacity = ''; setTimeout(() => { li.style.transition = ''; }, 220); }
      return;
    }
    if (st.on) { const from = items().indexOf(st.li), to = slot(); end(); if (to !== from) onDrop(from, to); } else end(); });
  box.addEventListener('pointercancel', end);
}
function moveStop(from, to) { const d = draft(), [m] = d.stops.splice(from, 1); d.stops.splice(to, 0, m); changed(d, true); drawTrip(); }

/* ───── 여행 중 ───── */
const hhmm = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(11, 16);
function stopTime(i) {
  const d = draft(), r = d.result, t = r && r.times && r.times[(r.start ? 1 : 0) + i];
  if (!t || !t.arrive || !d.go) return t;
  // 여행 중 (아이디어 5): 지금 장소부터는 '지금 시각' 기준으로 늦어진 만큼 뒤로 밀어서 봄
  const cur = d.stops.findIndex(s => !d.go.done[s.key]);
  if (cur < 0 || i < cur) return t;
  const ct = r.times[(r.start ? 1 : 0) + cur], ms = x => new Date(x.replace(' ', 'T') + ':00+09:00').getTime();
  if (!ct || !ct.arrive) return t;
  if (d.date !== today()) return t;   // 여행 날짜가 오늘일 때만 '지금 시각'으로 밀기 (예전엔 다른 날짜도 밀어서 늘 지금 시각이 됐음)
  const late = Date.now() - ms(ct.arrive);
  if (late <= 60e3 || late > 12 * 3600e3) return t;   // 12시간 넘게 늦으면 일정 자체가 안 맞는 것 — 밀지 않음
  const f = x => { if (!x) return x; const y = new Date(ms(x) + late + 9 * 3600e3).toISOString(); return y.slice(0, 10) + ' ' + y.slice(11, 16); };
  return { arrive: f(t.arrive), leave: f(t.leave), live: Math.round(late / 6e4) };
}
function setDone(s, v) { const g = draft().go; g.last = g.last || []; if (v) { g.done[s.key] = v; g.last.push(s.key); } else delete g.done[s.key]; g.ask = null; saveDraft(); drawTrip(); }
function rowOfStop(s) {
  const k = s.from || (s.ext ? '' : s.key); if (!k) return null;
  return [S.data.db, S.data.yt, S.data.etc].map(l => (l || []).find(r => keyOf(r) === k)).find(Boolean) || null;
}
/** 여행 중 카드 (Stitch v2_5): 체크 → 그 자리에 기록 패널 → 저장/나중에 → 다음 장소로 넘어감 */
function focusCard() {
  const d = draft(), g = d.go, n = d.stops.length, cnt = d.stops.filter(s => g.done[s.key]).length;
  const i = d.stops.findIndex(s => !g.done[s.key]), s = d.stops[i];
  const pct = Math.round(100 * cnt / Math.max(1, n)), from = T.barFrom != null ? T.barFrom : pct; T.barFrom = null;
  const bar = h('div', 'bar-fill h-full rounded-full bg-toss-blue'); bar.style.width = from + '%';
  if (from !== pct) requestAnimationFrame(() => requestAnimationFrame(() => { bar.style.width = pct + '%'; }));
  const t = s && stopTime(i), legIn = s && d.result && d.result.legs[(d.result.start ? 0 : -1) + i];
  const row = s && rowOfStop(s), recOpen = s && g.rec === s.key;
  const body = h('div', 'stop-swap flex flex-col gap-3.5' + (T.swapIn ? ' swapping' : ''));
  if (T.swapIn) { T.swapIn = false; requestAnimationFrame(() => requestAnimationFrame(() => body.classList.remove('swapping'))); }
  /** 다음 장소로: 지금 내용이 왼쪽으로 살짝 사라지고, 다음 장소가 들어옴 */
  const advance = v => { g.rec = null; T.recDraft = null; T.barFrom = pct; body.classList.add('swapping'); setTimeout(() => { T.swapIn = true; setDone(s, v); }, 190); };
  const check = () => {
    if (!s) return;
    if (row && !V.list.some(v => v.key === keyOf(row) && v.date === today() && v.kind === '방문')) { g.rec = s.key; T.recFresh = true; saveDraft(); drawTrip(); }
    else advance('done');
  };
  let panel = null;
  if (recOpen) {
    const rec = T.recDraft && T.recDraft.key === s.key ? T.recDraft : (T.recDraft = { key: s.key, rate: 0, memo: '' });   // 다시 그려져도 입력 유지
    const val = h('span', 'text-[13px] font-bold text-toss-bluet tabular-nums shrink-0', rec.rate ? `${rec.rate.toFixed(1)} / 5` : '안 매김');
    const paw = pawPicker(rec.rate, v => { rec.rate = v; val.textContent = v ? `${v.toFixed(1)} / 5` : '안 매김'; }, 22);
    const memo = h('input', 'w-full h-10 rounded-xl bg-toss-fill border-0 px-3 text-[13px] text-toss-ink placeholder:text-toss-muted', null, { type: 'text', placeholder: '한줄 메모 남기기 (선택)', maxlength: '200', value: rec.memo, on: { input: e => { rec.memo = e.target.value; } } });
    const save = btn('min-h-10 px-2 rounded-xl bg-toss-blue text-white text-[13px] font-bold whitespace-nowrap', '저장하고 다음으로', async () => {
      save.disabled = true;
      await saveVisit({ id: vid(), date: today(), key: keyOf(row), name: fullName(row), tab: TABN[tabOf(row)], who: '', kind: '방문', time: hhmm(), menu: '', memo: memo.value.trim(), again: '', rate: rec.rate ? String(rec.rate) : '' });
      toast('방문 기록 저장 · 누구랑·만족도는 상세에서 고칠 수 있어요'); advance('done');
    });
    panel = h('div', 'acc' + (T.recFresh ? ' shut' : ''), h('div', '', h('div', 'bg-toss-card rounded-2xl p-4 flex flex-col gap-3 shadow-sm border border-toss-blue/25', [
      h('div', 'flex items-center justify-between gap-2', [
        h('div', 'flex items-center gap-1.5 min-w-0', [h('span', 'w-5 h-5 rounded-full bg-toss-green-soft text-toss-green inline-flex items-center justify-center shrink-0', ic('check', 'text-[14px]')), h('span', 'text-[13px] font-bold text-toss-ink truncate', s.name + ' · 방문 기록')]),
        val]),
      paw.box, memo,
      h('div', 'grid grid-cols-2 gap-2', [btn('min-h-10 px-2 rounded-xl bg-toss-fill text-toss-body text-[13px] font-semibold whitespace-nowrap', '나중에 · 다음으로', () => advance('done')), save])
    ])));
    if (T.recFresh) { T.recFresh = false; requestAnimationFrame(() => requestAnimationFrame(() => panel.classList.remove('shut'))); }
  }
  body.append(...[
    s ? h('div', 'flex items-center justify-between gap-2', [
      h('div', 'flex items-center gap-3 min-w-0', [h('div', 'w-12 h-12 rounded-2xl bg-toss-card text-toss-bluet flex items-center justify-center shrink-0 shadow-sm', ic(look(s.kind)[0], 'text-[26px]')),
        h('div', 'min-w-0', [h('h2', 'text-[19px] font-bold text-toss-ink break-keep', s.name), h('p', 'text-[13px] text-toss-body mt-0.5', join(s.kind, legIn && legIn.ok ? (legIn.est ? `${d.mode === 'walk' ? '걸어서' : '대중교통'} 약 ${fmtMin(legIn.min)}` : `차로 ${fmtMin(legIn.min)}`) + ' 거리' : '', d.mode === 'car' ? s.parkText : ''))])]),
      btn('min-h-10 px-3.5 rounded-2xl bg-toss-card text-toss-bluet text-[14px] font-bold inline-flex items-center gap-1 shrink-0 shadow-sm', [ic('directions', 'text-[18px]'), h('span', '', '길찾기')], () => openUrl(routeUrl(withGeo(s), d.mode)))])
      : h('p', 'text-[15px] font-bold text-toss-ink', '모든 일정을 마쳤어요'),
    s ? (() => { const w = warnings(s, d.date === today() ? d.date + ' ' + hhmm() : t && t.arrive, d.date), /* 여행 중엔 지금 시각으로 */ di = dayInfo(s, d.date); return w.length || di ? h('p', 'text-[13px] font-semibold ' + (w.length ? 'text-toss-red' : 'text-toss-body'), w.length ? w.map(x => x[0]).join(' · ') : di.off ? '오늘 휴무' : '영업 ' + di.ranges.map(r => clock(r[0]) + '–' + clock(r[1])).join(', ') + (di.last != null ? ` · 라스트오더 ${clock(di.last)}` : '')) : null; })() : null,
    h('div', 'grid grid-cols-3 gap-2 pt-0.5', [
      btn('min-h-11 rounded-2xl text-[14px] font-bold inline-flex items-center justify-center gap-1 ' + (recOpen ? 'bg-toss-act text-toss-act-ink border border-toss-act-line' : 'bg-toss-blue text-white'), [ic('check', 'text-[18px]'), h('span', '', recOpen ? '체크함' : '체크')], check, { disabled: !s || recOpen }),
      btn('min-h-11 rounded-2xl bg-toss-card text-toss-body text-[14px] font-semibold', '건너뛰기', () => s && advance('skip'), { disabled: !s }),
      btn('min-h-11 rounded-2xl bg-toss-card text-toss-body text-[14px] font-semibold', '되돌리기', () => {
        if (g.rec) { g.rec = null; saveDraft(); return drawTrip(); }
        const k = (g.last || []).pop(); if (!k) return toast('되돌릴 게 없어요'); delete g.done[k]; T.barFrom = pct; saveDraft(); drawTrip(); })]),
    panel].filter(Boolean));
  return h('section', 'bg-toss-focus rounded-3xl p-5 flex flex-col gap-3.5 border-[2.5px] border-toss-blue shadow-sm', [
    h('div', 'flex flex-col gap-2', [
      h('div', 'flex items-center justify-between', [
        h('span', 'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-toss-blue text-white text-[12px] font-bold', [h('span', 'w-1.5 h-1.5 rounded-full bg-white animate-pulse'), h('span', '', s ? `여행 중 · ${i + 1} / ${n}번째 장소` : `여행 중 · ${n}곳 다 마침`)]),
        t && t.arrive ? h('span', 'text-[13px] font-bold text-toss-bluet tabular-nums', '도착 예정 ' + t.arrive.slice(11) + (t.live ? ` (지금 기준 +${fmtMin(t.live)})` : '')) : null]),
      h('div', 'w-full h-1.5 rounded-full bg-toss-blue/15 overflow-hidden', bar)]),
    body
  ]);
}

/* ───── 그리기 ───── */
function editBtn() {
  return btn('min-h-8 px-2.5 rounded-full text-[12px] font-bold inline-flex items-center gap-1 shadow-sm transition-colors ' + (T.edit ? 'bg-toss-act text-toss-act-ink border border-toss-act-line' : 'bg-toss-card text-toss-ink'),
    [ic(T.edit ? 'check' : 'edit', 'text-[15px]'), h('span', '', T.edit ? '완료' : '편집')], () => { T.edit = !T.edit; drawTrip(); }, { id: 'tEditBtn' });
}
const fmtMin = m => m >= 60 ? `${Math.floor(m / 60)}시간${m % 60 ? ' ' + (m % 60) + '분' : ''}` : m + '분';
function legLine(l, mode) {
  const icon = { car: 'directions_car', walk: 'directions_walk', transit: 'directions_transit' }[mode] || 'directions_car';
  const t = l.ok && l.est ? `${mode === 'walk' ? '걸어서' : '대중교통'} 약 ${fmtMin(l.min)} · 직선 ${l.line}km (어림)` : l.ok ? `차로 ${l.min}분 · ${l.km}km 이동` + (l.toll ? ` · 통행료 ${won(l.toll)}원` : '') : l.line != null ? `직선 ${l.line}km · ${mode === 'walk' ? '도보' : '대중교통'} 시간은 길찾기에서` : `이동 시간 모름 (${l.why || '조회 실패'})`;
  const line = h('div', 'flex items-center gap-2 px-5 text-[13px] font-semibold text-toss-muted tabular-nums', [ic(icon, 'text-[18px] text-toss-bluet'), h('span', 'break-keep', t)]);
  if (mode !== 'walk' || !l.ok || !l.est || l.min <= 60) return line;
  const d = draft(), sw = (v, t, cls) => btn('h-7 px-2.5 rounded-xl text-[11.5px] font-bold ' + cls, t, () => switchMode(d, v));   // Stitch 12: 도보 1시간 넘으면 전환 제안
  return h('div', 'flex flex-col gap-1.5', [line, h('div', 'mx-5 bg-toss-blue-soft rounded-2xl p-3 flex items-center justify-between gap-2', [h('span', 'text-[12px] font-bold text-toss-bluet break-keep', '도보 1시간이 넘는 구간이에요'),
    h('div', 'flex items-center gap-1 shrink-0', [sw('transit', '대중교통', 'bg-toss-card text-toss-ink shadow-sm'), sw('car', '자동차', 'bg-toss-blue text-white')])])]);
}
function stopCard(s, i) {
  const d = draft(), r = d.result, [icon, box, ink] = look(s.kind), t = stopTime(i), gs = d.go && d.go.done[s.key];
  const near = r && r.parking && r.parking[(r.start ? 1 : 0) + i];
  const w = gs ? [] : warnings(s, t && t.arrive, d.date);   // 이미 도착(완료)한 곳은 영업 경고 안 띄움
  const bottomLeft = s.kind === '주차' ? h('span', 'inline-flex items-center gap-1 text-[13px] font-bold text-toss-green tabular-nums', [ic('local_parking', 'text-[18px]'), h('span', '', s.fee || '주차장')])
    : s.kind === '숙소' ? h('span', 'inline-flex items-center gap-1 text-[13px] font-semibold text-toss-ink tabular-nums', [ic('schedule', 'text-[18px] text-toss-purple'), h('span', '', t && t.arrive ? '도착 ' + t.arrive.slice(11) : '체크인')])
    : s.rate ? h('span', 'inline-flex items-center gap-1 text-[13px] font-semibold text-toss-ink tabular-nums', [ic('star-f', 'text-[18px] text-toss-star'), h('span', '', s.rate)])
    : h('span', 'inline-flex items-center gap-1 text-[13px] font-semibold text-toss-muted tabular-nums', [ic('schedule', 'text-[18px]'), h('span', '', `머무는 시간 ${s.stay}분`)]);
  const c = h('article', 'trip-item bg-toss-card rounded-3xl p-5 flex flex-col gap-3 select-none' + (gs ? ' done-stop' : '') + enterCls(s.key), [
    h('div', 'flex items-start justify-between gap-3', [
      h('div', 'flex items-start gap-3 min-w-0', [
        h('span', 'edit-only text-toss-muted shrink-0 self-center', ic('drag_indicator', 'text-[20px]'), { hidden: !T.edit }),
        h('div', `w-12 h-12 rounded-2xl ${box} flex items-center justify-center shrink-0`, ic(icon, 'text-[26px]')),
        h('div', 'min-w-0', [
          h('div', 'flex items-center gap-1.5 flex-wrap', [
            t && t.arrive ? h('span', `text-[13px] font-bold ${ink} tabular-nums`, t.arrive.slice(11)) : h('span', `text-[13px] font-bold ${ink} tabular-nums`, `${i + 1}번째`),
            h('span', `px-2 py-0.5 rounded-xl ${box} text-[12px] font-bold shrink-0`, s.kind === '주차' ? '주차장' : s.kind),
            s.park === 'shop' ? h('span', 'inline-flex items-center gap-0.5 px-2 py-0.5 rounded-xl bg-toss-green-soft text-toss-green text-[12px] font-bold shrink-0', [ic('local_parking', 'text-[14px]'), h('span', '', '주차 가능')]) : null,
            gs ? h('span', 'px-2 py-0.5 rounded-xl bg-toss-fill text-toss-muted text-[12px] font-bold shrink-0', gs === 'skip' ? '건너뜀' : '도착 완료') : null]),
          h('h2', 'text-[18px] font-bold mt-0.5 break-keep ' + (gs ? 'text-toss-body line-through' : 'text-toss-ink'), s.name),   // 지난 장소: 줄 긋고 영업 경고 숨김 (Stitch v3)
          h('p', 'text-[14px] text-toss-muted mt-0.5 break-keep', join(s.area || (s.addr || '').split(' ').slice(0, 2).join(' '), s.menu || s.label, s.ext ? '카카오 장소' : '')),
          s.memo ? h('p', 'text-[13px] text-toss-body mt-1 break-keep', '메모 · ' + s.memo) : null
        ])
      ]),
      btn('view-only min-h-10 min-w-10 rounded-2xl bg-toss-fill text-toss-body inline-flex items-center justify-center shrink-0', ic('more_horiz', 'text-[22px]'), () => stopSheet(s, i), { 'aria-label': s.name + ' 메뉴', hidden: T.edit }),
      btn('edit-only min-h-10 min-w-10 rounded-xl bg-toss-fill text-toss-muted inline-flex items-center justify-center shrink-0', ic('delete', 'text-[23px]'), () => removeStop(d, i), { 'aria-label': s.name + ' 삭제', hidden: !T.edit })
    ]),
    w.length ? h('p', 'text-[13px] font-semibold text-toss-red break-keep', w.map(x => x[0]).join(' · ')) : null,
    near && near.length && s.park !== 'shop' ? h('p', 'text-[12px] text-toss-body break-keep', '근처 주차장 · ' + near.slice(0, 2).map(q => join(q.name + ' ' + q.dist + 'm', q.fee)).join(' / ')) : null,
    h('div', 'flex items-center justify-between gap-2 pt-2 border-t border-toss-line', [bottomLeft,
      btn('min-h-10 px-3.5 rounded-2xl bg-toss-blue-soft text-toss-bluet text-[14px] font-bold inline-flex items-center gap-1 shrink-0', [ic('directions', 'text-[18px]'), h('span', '', '길찾기')], () => openUrl(routeUrl(withGeo(s), d.mode)), { 'aria-label': s.name + ' 길찾기' })])
  ]);
  c.dataset.key = s.key;   // 빼기 모션이 이 카드를 찾음
  c.addEventListener('click', e => {   // 카드 누르면 가게 상세 (끌기·밀기 직후는 무시)
    if (T.edit || Date.now() < (T.noClick || 0) || e.target.closest('button,a,input')) return;
    const row = rowOfStop(s); if (row) openDetail(row);
  });
  return c;
}
function settingsPanel() {
  const d = draft(), lab = t => h('span', 'text-[12px] font-semibold text-toss-muted', t);
  const dt = h('input', 'bg-transparent border-0 p-0 text-[15px] font-bold text-toss-ink tabular-nums w-full', null, { type: 'date', value: d.date, on: { change: e => { d.date = e.target.value; changed(d); } } });
  const tm = h('input', 'bg-transparent border-0 p-0 text-[15px] font-bold text-toss-ink tabular-nums w-full', null, { type: 'time', value: d.time, on: { change: e => { d.time = e.target.value; changed(d); } } });
  const nm = h('input', 'w-full bg-transparent border-0 p-0 text-[15px] font-bold text-toss-ink', null, { value: d.name, maxlength: '40', placeholder: '여행 이름 (예: 속초 당일치기)', on: { input: e => { d.name = e.target.value; saveDraft(); } } });
  const toll = btn('w-full min-h-11 px-3.5 rounded-2xl flex items-center justify-between text-[14px] font-semibold ' + (d.noToll ? PICK_ON : 'bg-toss-fill text-toss-ink'), [h('span', '', '유료도로 피하기'), ic(d.noToll ? 'check_circle-f' : 'check_circle', 'text-[20px]')], () => { d.noToll = !d.noToll; changed(d); drawTrip(); });
  return h('section', 'px-4 flex flex-col gap-3', h('div', 'bg-toss-card rounded-3xl p-5 flex flex-col gap-3.5', [
    h('h2', 'text-[17px] font-bold text-toss-ink', '출발 · 일정 설정'),
    h('label', 'bg-toss-fill rounded-2xl p-3.5 flex flex-col gap-1', [lab('여행 이름'), nm]),
    h('div', 'grid grid-cols-2 gap-2.5', [h('label', 'bg-toss-fill rounded-2xl p-3.5 flex flex-col gap-1', [lab('여행 날짜'), dt]), h('label', 'bg-toss-fill rounded-2xl p-3.5 flex flex-col gap-1', [lab('출발 시각'), tm])]),
    h('div', 'flex flex-col gap-2', [lab('출발지'), seg([['here', '내 위치에서', 'near_me'], ['first', '첫 장소에서', 'location_on']], d.start, v => { d.start = v; changed(d); drawTrip(); })]),
    d.mode === 'car' ? h('div', 'flex flex-col gap-2', [lab('경로'), seg([['RECOMMEND', '추천'], ['TIME', '빠른 길'], ['DISTANCE', '짧은 길']], d.pri || 'RECOMMEND', v => { d.pri = v; changed(d); drawTrip(); }), toll]) : null,
    h('p', 'text-[12px] text-toss-muted break-keep', '내 위치는 계산할 때만 쓰고 저장하지 않아요. 이동 시간은 카카오 길찾기 결과 그대로예요.'),
    btn('w-full min-h-12 rounded-2xl bg-toss-blue text-white text-[15px] font-bold', '설정 적용하고 코스로 돌아가기', () => { T.tab = 'line'; drawTrip(); calc(); })
  ]));
}
function drawTrip() {
  if (S.view !== 'trip') return;
  const d = draft(), r = d.result, n = d.stops.length;
  const q = h('input', 'w-full bg-transparent border-0 p-0 text-[15px] text-toss-ink placeholder:text-toss-muted', null, { type: 'search', placeholder: '코스에 추가할 장소 검색', enterkeyhint: 'search', maxlength: '40', 'aria-label': '장소 검색' });
  q.addEventListener('keydown', e => { if (e.key === 'Enter' && q.value.trim()) { q.blur(); addSheet(q.value.trim()); } });
  const qGo = btn('min-h-12 px-4 rounded-2xl bg-toss-blue text-white text-[14px] font-bold shrink-0 whitespace-nowrap', '검색', () => { const v = q.value.trim(); q.blur(); addSheet(v || undefined); }, { 'aria-label': '장소 검색' });
  const CHIPS = [['식당', 'restaurant', 'text-toss-bluet', 'FD6'], ['카페', 'local_cafe', 'text-toss-amber', 'CE7'], ['숙소', 'hotel', 'text-toss-purple', 'AD5'], ['관광', 'attractions', 'text-toss-teal', 'AT4'], ['기타', 'more_horiz', 'text-toss-slate', '']];
  const head = h('header', 'bg-toss-card px-5 pt-5 pb-4 rounded-b-3xl flex flex-col gap-3.5', [
    topBar('여행', 'luggage'),
    h('div', 'flex items-center justify-between gap-2', [
      btn('inline-flex items-center gap-1 text-left min-w-0', [h('h1', 'text-[23px] leading-snug font-bold text-toss-ink truncate', d.name || '새 여행'), ic('expand_more', 'text-[22px] text-toss-muted shrink-0')], tripsSheet, { 'aria-label': '내 여행 목록' }),
      btn('h-8 px-3 rounded-full bg-toss-blue-soft text-toss-bluet text-[12px] font-bold inline-flex items-center gap-1 shrink-0 whitespace-nowrap', [ic('add', 'text-[16px]'), h('span', '', '새 여행')], () => newTripSheet())]),
    seg([['line', `일정 코스 (${n})`, 'timeline'], ['set', '출발 · 경로 설정', 'tune']], T.tab, v => { T.tab = v; drawTrip(); }),
    h('div', 'grid grid-cols-3 gap-1 p-1 rounded-2xl bg-toss-fill', MODES.map(([v, t, i]) => {
      const on = d.mode === v;
      return btn('min-h-9 rounded-xl text-[13px] inline-flex items-center justify-center gap-1 ' + (on ? 'bg-toss-card text-toss-ink font-bold shadow-sm' : 'text-toss-muted font-semibold'), [ic(i, 'text-[16px] ' + (on ? 'text-toss-bluet' : '')), h('span', '', t)],
        () => { if (d.mode === v) return; switchMode(d, v); }, { 'aria-pressed': String(on) });
    })),
    h('div', 'flex items-center gap-2', [h('label', 'flex-1 flex items-center gap-2 bg-toss-fill rounded-2xl px-3.5 min-h-12 min-w-0', [ic('search', 'text-[20px] text-toss-muted shrink-0'), q]), qGo]),   // 검색 버튼 (Stitch v3 기능 화면 2)
    h('div', 'grid grid-cols-5 gap-1.5', CHIPS.map(([t, i, c, code]) => btn('h-9 px-1.5 rounded-full bg-toss-fill text-toss-ink text-[12px] font-bold inline-flex items-center justify-center gap-1 whitespace-nowrap', [ic(i, 'text-[15px] ' + c), h('span', '', t)],
      () => code ? nearSheet(code, t) : addSheet(q.value.trim() || '', true)))),
  ]);
  const main = h('main', 'px-4 flex flex-col gap-3');
  if (!n) main.append(h('section', 'bg-toss-card rounded-3xl p-6 flex flex-col items-center text-center gap-3', [
    h('div', 'w-12 h-12 rounded-2xl bg-toss-blue-soft text-toss-bluet flex items-center justify-center', ic('luggage', 'text-[26px]')),
    h('div', 'flex flex-col gap-1', [h('h2', 'text-[17px] font-bold text-toss-ink', '코스에 담은 곳이 없어요'), h('p', 'text-[13px] text-toss-muted break-keep', '맛집 카드의 [여행 +]나 위 검색·카테고리로 장소를 넣어 주세요.')])]));
  else {
    if (d.go) main.append(focusCard());
    const legs = r ? r.legs : [], tot = legs.filter(l => l.ok).reduce((a, l) => a + (l.min || 0), 0);
    const first = r && r.times && r.times[0];
    main.append(h('div', 'flex items-center justify-between gap-2 px-1 pt-1 tabular-nums', [
      h('p', 'text-[12.5px] font-semibold text-toss-body inline-flex items-center gap-1 min-w-0 whitespace-nowrap', [ic(MODES.find(m => m[0] === d.mode)[2], 'text-[16px]'),
        h('span', 'truncate', join(dayLabel(d.date), `${(first && (r.start ? first.leave : first.arrive) || '').slice(11) || d.time} 출발`, tot ? '이동 ' + fmtMin(tot) : ''))]),
      h('div', 'flex items-center gap-1.5 shrink-0', [editBtn(), btn('text-[13px] font-bold text-toss-bluet inline-flex items-center gap-0.5 shrink-0', [ic('route', 'text-[16px]'), h('span', '', '최적화')], autoOrder, { disabled: n < 2 })])]));
    // 첫 장소가 그 시각에 안 열었으면 출발을 늦추자고 제안 (아이디어 5)
    if (!d.go && d.stops[0]) { const t0 = stopTime(0), w0 = t0 && t0.arrive ? warnings(d.stops[0], t0.arrive, d.date).find(x => x[1] > 0) : null;
      if (w0) { const nt = clock(hm(...d.time.split(':')) + w0[1]);
        main.append(h('div', 'bg-toss-blue-soft/70 rounded-2xl px-4 py-3 flex items-center justify-between gap-3', [h('p', 'text-[13px] font-semibold text-toss-ink break-keep', `${josa(d.stops[0].name, '은', '는')} ${t0.arrive.slice(11)}에 아직 안 열어요. 출발을 ${nt}로 늦출까요?`),
          btn('shrink-0 min-h-9 px-3 rounded-xl bg-toss-blue text-white text-[13px] font-bold', `${nt} 출발`, () => { d.time = nt; changed(d, true, '출발 시각 바뀜'); drawTrip(); })])); } }
    const far = farLegs(d);
    if (far.length) main.append(h('p', 'px-1 text-[13px] font-semibold text-toss-red break-keep inline-flex items-start gap-1', [ic('info', 'text-[16px] shrink-0 mt-px'), h('span', '', '멀리 떨어진 구간 · ' + far.map(([p, q, k]) => `${p.name} → ${q.name} ${Math.round(k)}km`).join(', ') + ' — 동선을 확인해 주세요')]));
    const busy = T.busy || T.pending;
    main.append(h('div', 'flex items-center justify-between px-1 gap-2', [
      busy ? h('div', 'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-toss-card text-[12px] font-semibold text-toss-body shadow-sm', [h('span', 'w-3.5 h-3.5 rounded-full border-2 border-toss-line border-t-toss-blue animate-spin inline-block'), h('span', '', T.pending ? (T.why || '바뀐 내용') + ' · 곧 다시 계산해요' : '시간·경로 다시 계산 중...')])
        : T.msg ? h('span', 'text-[12px] font-semibold text-toss-red break-keep', T.msg)
        : !r ? btn('inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-toss-card text-[12px] font-bold text-toss-bluet shadow-sm', [ic('refresh', 'text-[15px]'), h('span', '', '시간 계산')], calc) : h('span'),
      h('span', 'text-[12px] text-toss-muted font-medium shrink-0', '꾹 눌러서 순서 이동')]));
    if (d.stops.length && !d.go) main.append(   // Stitch 9: '여행 준비 중'이면 늘 보임 (시간 계산 전·실패여도)
      btn('w-full min-h-12 rounded-2xl bg-toss-blue text-white text-[15px] font-bold inline-flex items-center justify-center gap-1.5', [ic('near_me', 'text-[18px]'), h('span', '', '여행 시작하기')], () => { d.go = { done: {}, ask: null, last: [] }; saveDraft(); drawTrip(); window.scrollTo(0, 0); }));
    const box = h('div', 'flex flex-col gap-3', null, { id: 'tStops' });
    if (r && r.start) box.append(h('div', 'flex items-center gap-2 px-5 text-[13px] font-bold text-toss-ink', [ic('near_me', 'text-[18px] text-toss-bluet'), h('span', '', '내 위치에서 출발' + (r.times && r.times[0] ? ' ' + r.times[0].leave.slice(11) : ''))]), legs[0] ? legLine(legs[0], r.mode) : '');
    d.stops.forEach((s, i) => {
      box.append(stopCard(s, i));
      const l = r && legs[(r.start ? 1 : 0) + i];
      if (l && i < n - 1) box.append(legLine(l, r.mode));
    });
    dragSort(box, moveStop, i => removeStop(draft(), i));
    main.append(box);
    if (d.go) main.append(confirmBtn('end:' + d.id, 'w-full min-h-11 rounded-2xl bg-toss-fill text-toss-body text-[14px] font-bold', '여행 끝내기', '한 번 더 누르면 끝내요 (체크 기록 지워짐)', () => {
      const go = d.go; d.go = null; saveDraft(); drawTrip(); toast('여행을 끝냈어요', '되돌리기', () => { d.go = go; saveDraft(); drawTrip(); });
    }));
    main.append(h('div', 'grid grid-cols-2 gap-2.5', [
      btn('min-h-12 px-4 rounded-2xl bg-toss-card text-toss-ink text-[15px] font-bold inline-flex items-center justify-center gap-1.5', [ic('content_copy', 'text-[18px] text-toss-bluet'), h('span', '', '일정 요약 복사')], () => copy(asText(), '일정을 복사했어요')),
      btn('min-h-12 px-4 rounded-2xl bg-toss-blue text-white text-[15px] font-bold inline-flex items-center justify-center gap-1.5', [ic('edit_note', 'text-[18px]'), h('span', '', '프롬프트 작성')], promptSheet)]));
  }
  $('vTrip').replaceChildren(h('div', 'flex flex-col gap-3', [head, T.tab === 'set' ? settingsPanel() : main]));
  if (T.tab === 'line' && n && !d.result && !T.busy && !T.pending && !T.msg && S.conn) calc();   // 결과가 없으면 열 때 한 번 계산
}

/* ───── 시트들 ───── */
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
function addSheet(q, kakaoFirst, at) {
  const inp = h('input', 'w-full bg-transparent border-0 p-0 text-[14px] font-medium text-toss-ink placeholder:text-toss-muted', null, { type: 'search', value: q || '', placeholder: '가게·장소 이름', enterkeyhint: 'search', maxlength: '40' });
  const res = h('div', 'flex flex-col gap-2');
  const d = draft();
  const addRow = (title, sub, it, rr) => {
    const has = () => d.stops.some(s => s.key === it.key || (rr && s.from === keyOf(rr)));
    const b = btn('h-7 px-2.5 rounded-xl text-[12px] font-bold inline-flex items-center justify-center shrink-0');
    const lk = () => { const on = has(); b.className = 'h-7 px-2.5 rounded-xl text-[12px] font-bold inline-flex items-center justify-center shrink-0 ' + (on ? 'bg-toss-card text-toss-bluet' : 'bg-toss-blue text-white'); b.textContent = on ? '담김' : '+ 담기'; };
    b.onclick = () => { if (has()) return; const before = new Set(d.stops); if (rr) { if (at != null) { const it2 = pickItem(rr); d.stops.splice(at, 0, it2); changed(d, true); } else tripToggle(d, rr); } else { const x = addExt(Object.assign({}, it)); if (at != null) d.stops.splice(at, 0, x); else d.stops.push(x); changed(d, true); } const nw = d.stops.find(s => !before.has(s)); if (nw) ENTER.add(nw.key); lk(); drawTrip(); };
    lk();
    return h('div', 'p-3.5 rounded-2xl bg-toss-fill flex items-center justify-between gap-2', [h('div', 'min-w-0', [h('p', 'text-[15px] font-bold text-toss-ink truncate', title), h('p', 'text-[12px] text-toss-muted truncate', sub)]), b]);
  };
  let nameHit = false;   // 내 DB에 이름이 맞는 곳이 없으면 카카오 결과를 위로 (예: '경복궁')
  const kakao = async () => {
    const qq = inp.value.trim(); if (qq.length < 2) return toast('두 글자 이상 넣어 줘');
    res.querySelectorAll('.kk').forEach(x => x.remove());
    const kbox = h('div', 'kk flex flex-col gap-2'), wait = h('p', 'text-[13px] text-toss-muted', '카카오에서 찾는 중…'); kbox.append(wait);
    if (nameHit) res.append(kbox); else res.prepend(kbox);
    try {
      const j = await api(S.conn, { act: 'search', q: qq }); wait.remove();
      if (!j.places.length) return kbox.append(h('p', 'text-[13px] text-toss-muted', '카카오 검색 결과 없음'));
      j.places.forEach(p => { const kind = KIND[p.code] || '기타'; const row = addRow(p.name, join('카카오', p.cat || kind, p.addr), { tab: 'ext', key: 'k:' + p.id, kind, label: p.cat || kind, name: p.name, x: +p.x, y: +p.y, addr: p.addr, hours: '', closed: '', ext: true, url: p.url, stay: kind === '숙소' ? 0 : STAY }); kbox.append(row); });
    } catch (e) { wait.textContent = e.message === 'quota' ? '오늘 카카오 검색 한도를 다 썼어요' : '카카오 검색 실패'; }
  };
  const local = () => {
    res.replaceChildren();
    const qq = inp.value.trim();
    const f = qq ? search(pool(), qq, TEXT_COLS) : { rows: [] }, named = f.rows.filter(r => f.nameHit && f.nameHit.has(r));
    nameHit = named.length > 0;
    if (qq) (nameHit ? named : f.rows).slice(0, nameHit ? 6 : 3).forEach(r => res.append(addRow(fullName(r), join(areaOf(r), isDb(r) ? '검증한 가게' : '유튜브 가게', cultOf(r) || cafeOf(r), abroad(r) ? '' : parkOf(r).t), { key: keyOf(r) }, r)));
    res.append(h('div', 'p-3.5 rounded-2xl bg-toss-fill flex items-center justify-between gap-2', [h('div', 'min-w-0', [h('p', 'text-[15px] font-bold text-toss-ink', '지도에서 찾기'), h('p', 'text-[12px] text-toss-muted', '내 DB에 없는 곳은 카카오 검색으로 추가')]),
      btn('h-7 px-2.5 rounded-xl bg-toss-card text-toss-bluet text-[12px] font-bold inline-flex items-center justify-center shrink-0', '카카오 검색', kakao)]));
  };
  inp.addEventListener('keydown', e => { if (e.key === 'Enter') { local(); if (kakaoFirst || !nameHit) kakao(); } });
  inp.addEventListener('input', local);
  sheet('코스에 장소 추가', at != null ? `${at + 1}번째 자리에 넣기` : null, [h('div', 'flex items-center gap-2 bg-toss-fill rounded-2xl px-3.5 min-h-11', [ic('search', 'text-[18px] text-toss-muted'), inp]), res]);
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
    else { await ensureGeo(d); pts = d.stops.filter(s => !(g && g.done[s.key])).map(withGeo).filter(s => isFinite(s.x) && s.x); if (!pts.length) pts = d.stops.map(withGeo).filter(s => isFinite(s.x) && s.x); }
  } catch (e) { toast(e.message + ' — 이름으로 찾아볼게요'); return addSheet(label, true); }
  if (!pts.length) return addSheet(label, true);
  const scope = pts.length === 1 ? (pts[0].name || '내 위치') + ' 기준 1km' : `${g ? '남은 ' : ''}코스 ${pts.length}곳 기준 1km`;
  const own = h('div', 'flex flex-col gap-2'), res = h('div', 'flex flex-col gap-2', h('p', 'text-[13px] text-toss-muted', '카카오에서 찾는 중…'));
  sheet(`근처 ${label}`, scope, [own, res]);
  const nearest = (y, x) => { let best = null; pts.forEach(p => { const k = geoKm([p.y, p.x], [y, x]); if (!best || k < best[0]) best = [k, p]; }); return best; };
  const addBtn = (has, add) => { const b = btn('h-7 px-2.5 rounded-xl text-[12px] font-bold inline-flex items-center justify-center shrink-0 ' + (has() ? 'bg-toss-card text-toss-bluet' : 'bg-toss-blue text-white'), has() ? '담김' : '+ 담기', () => {
    if (has()) return; add(); b.className = b.className.replace('bg-toss-blue text-white', 'bg-toss-card text-toss-bluet'); b.textContent = '담김'; }); return b; };
  // 1) 내가 모은 가게 (검증한 가게·유튜브) — 식당·카페만
  const want = code === 'FD6' ? r => !cafeOf(r) && !/관광|숙소|쇼핑|교통|체험/.test(r.구분 || '') : code === 'CE7' ? r => !!cafeOf(r) || /카페|디저트/.test(r.구분 || '') : null;
  if (want) {
    const mine = pool().filter(want).map(r => { const pt = ptOf(r); if (!pt || !isFinite(pt.y) || !pt.y) return null; const nb = nearest(pt.y, pt.x); return nb && nb[0] <= 1 ? [r, nb] : null; })
      .filter(Boolean).sort((a, b) => (b[0]._sc ?? recScore(b[0])) - (a[0]._sc ?? recScore(a[0]))).slice(0, 6);
    if (mine.length) own.append(h('p', 'px-1 text-[12px] font-bold text-toss-muted', '내가 모은 가게'), ...mine.map(([r, [k, p]]) => h('div', 'p-3.5 rounded-2xl bg-toss-blue-soft/60 flex items-center justify-between gap-2', [
      h('div', 'min-w-0', [h('p', 'text-[15px] font-bold text-toss-ink truncate', fullName(r)), h('p', 'text-[12px] text-toss-muted truncate', join(`${p.name || '내 위치'}에서 ${Math.round(k * 1000)}m`, rateLine(r) || ytWord(r)))]),
      addBtn(() => inTrip(d, keyOf(r)), () => tripToggle(d, r))])));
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
      const it = { tab: 'ext', key: 'k:' + q.id, kind: KIND[q.code] || KIND[code] || '기타', label: q.cat, name: q.name, x: +q.x, y: +q.y, addr: q.addr, hours: '', closed: '', ext: true, url: q.url, stay: code === 'AD5' ? 0 : STAY };
      res.append(h('div', 'p-3.5 rounded-2xl bg-toss-fill flex items-center justify-between gap-2', [h('div', 'min-w-0', [h('p', 'text-[15px] font-bold text-toss-ink truncate', q.name), h('p', 'text-[12px] text-toss-muted truncate', join(`${p.name || '내 위치'}에서 ${Math.round(k * 1000)}m`, q.cat))]),
        addBtn(() => d.stops.some(s => s.key === it.key), () => { d.stops.push(addExt(Object.assign({}, it))); ENTER.add(it.key); changed(d, true, '장소 추가'); drawTrip(); })]));
    });
  } catch (e) { res.replaceChildren(h('p', 'text-[13px] text-toss-muted', e.message === 'request' ? '웹 앱이 예전 버전이에요 — 새 버전 배포 필요' : '카카오 찾기 실패')); }
}
/** 코스 카드 ⋯ (Stitch v2_7 #9) */
function stopSheet(s, i) {
  const d = draft(), t = stopTime(i);
  const stay = h('input', 'w-20 min-h-10 rounded-xl bg-toss-card border-0 px-2 text-center text-[15px] font-bold text-toss-ink tabular-nums', null, { type: 'number', min: '0', max: '600', step: '10', value: String(s.stay), 'aria-label': '머무는 분' });
  const memo = h('input', 'w-full min-h-11 rounded-2xl bg-toss-fill border-0 px-3.5 text-[14px] text-toss-ink placeholder:text-toss-muted', null, { value: s.memo || '', maxlength: '60', placeholder: '메모 (예: 창가 자리 확인)' });
  const row = (icon, txt, f, red) => btn('w-full min-h-11 px-3.5 rounded-2xl flex items-center gap-2.5 ' + (red ? 'bg-toss-red-soft text-toss-red' : 'bg-toss-fill text-toss-ink'), [ic(icon, 'text-[20px] ' + (red ? '' : 'text-toss-body')), h('span', '', txt)], f);
  sheet(s.name + (t && t.arrive ? ' · ' + t.arrive.slice(11) : ''), null, [h('div', 'flex flex-col gap-1.5 text-[15px] font-semibold', [
    h('div', 'w-full min-h-11 px-3.5 py-2 rounded-2xl bg-toss-fill text-toss-ink flex items-center justify-between gap-2.5', [h('span', 'inline-flex items-center gap-2.5', [ic('schedule', 'text-[20px] text-toss-body'), h('span', '', '머무는 시간')]), h('span', 'inline-flex items-center gap-1.5', [stay, h('span', 'text-[13px] text-toss-muted', '분')])]),
    h('div', 'flex items-center gap-2', [ic('edit_note', 'text-[20px] text-toss-body shrink-0 ml-3.5'), memo]),
    btn('w-full min-h-11 rounded-2xl bg-toss-blue text-white text-[14px] font-bold', '저장', () => { s.stay = Math.max(0, Math.min(600, +stay.value || 0)); s.memo = memo.value.trim(); closeSheet(); changed(d, true); drawTrip(); }),
    rowOfStop(s) ? row('info', '가게 상세 보기', () => { closeSheet('reuse'); openDetail(rowOfStop(s)); }) : null,
    row('swap_horiz', '다른 장소로 교체', () => { d.stops.splice(i, 1); changed(d); closeSheet('reuse'); addSheet('', false, i); }),
    row('delete', '이번 코스에서 빼기', () => { removeStop(d, i); closeSheet(); }, true)
  ].filter(Boolean))]);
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
  const stops = t.stops.filter(s => s.kind !== '출발').map(s => {
    if (/^k:/.test(s.key)) return withGeo({ tab: 'ext', key: s.key, kind: s.kind, name: s.name, ext: true, url: 'https://place.map.kakao.com/' + s.key.slice(2), hours: '', closed: '', stay: stayNum(s), memo: s.memo || '' });
    const r = look_.get(s.key);
    return Object.assign(r ? pickItem(r) : { key: s.key, kind: s.kind, name: s.name, x: +s.x, y: +s.y, addr: '', hours: '', closed: '' }, { stay: stayNum(s), memo: s.memo || '' });
  });
  return { id: t.id, name: t.name, date: t.date, time: t.time, start: first ? 'here' : 'first', mode: 'car', stops, result: null };
}
async function loadSheet() {
  if (S.role !== 'w') { T.sheet = []; return; }
  try { T.sheet = (await api(S.conn, { act: 'trips' })).trips || []; T.sheetLoaded = true; } catch (e) { T.sheet = []; }
}
async function saveSheet() {
  const d = draft(), r = d.result;
  if (!r || !r.times || !r.times.length) return toast('자동차 시간 계산이 끝난 뒤에 저장할 수 있어요');
  const pts = (r.start ? [{ kind: '출발', key: '', name: '내 위치', stay: 0 }] : []).concat(d.stops);
  const stops = pts.map((p, i) => {
    const l = r.legs[i - 1], noXY = (i === 0 && r.start) || p.ext;   // 내 위치·카카오 외부 장소는 좌표 안 보냄
    return { kind: p.kind, key: p.key, name: p.name, x: noXY ? '' : p.x, y: noXY ? '' : p.y, stay: i === 0 && r.start ? 0 : p.stay, arrive: (r.times[i] || {}).arrive || '', memo: p.memo || '',
      legMin: l && l.ok ? l.min : '', legKm: l && l.ok ? (l.km ?? l.line ?? '') : '', legMode: l ? (!l.ok ? '실패' : l.est ? r.mode + '·어림' : l.mode || r.mode) : '' };
  });
  toast('시트에 저장 중…');
  try { await api(S.conn, { act: 'saveTrip', trip: { id: d.id, name: d.name, date: d.date, time: d.time, stops } }); toast('시트 [여행] 탭에 저장했어요'); T.sheetLoaded = false; closeSheet(); }
  catch (e) { toast(e.message === 'readonly' ? '이 기기는 읽기 열쇠라 시트 저장이 안 돼요' : '시트 저장 실패'); }
}

/* ───── 복사 ───── */
function asText() {
  const d = draft(), r = d.result, ad = s => s.addr && !s.ext ? ' (' + s.addr + ')' : '';
  if (!r || !r.times || !r.times.length) return [`${d.name || '여행'} · ${d.date}`].concat(d.stops.map((s, i) => `${i + 1}. ${s.name}${ad(s)}`)).join('\n');
  const pts = (r.start ? [{ name: '내 위치' }] : []).concat(d.stops), out = [`${d.name || '여행'} · ${d.date}`];
  pts.forEach((p, i) => {
    if (i > 0) {   // 도보·대중교통은 어림값(직선거리) — 🚗·km 대신 그 수단 표시
      const l = r.legs[i - 1] || {}, mk = { walk: '🚶', transit: '🚇' }[r.mode] || '🚗';
      out.push(!l.ok ? `   ${mk} (시간 모름)` : l.est ? `   ${mk} 약 ${fmtMin(l.min)} · 직선 ${l.line}km (어림)` : `   ${mk} ${l.min}분` + (l.km != null ? ` ${l.km}km` : ''));
    }
    const t = r.times[i] || {};
    out.push((t.arrive ? (i === 0 && r.start ? t.leave.slice(11) + ' 출발' : t.arrive.slice(11) + '~' + t.leave.slice(11)) : '--:--') + ' ' + p.name + ad(p));
  });
  return out.join('\n');
}
function asPrompt() {
  const d = draft(), day = DAYS[new Date(d.date + 'T12:00:00+09:00').getDay()], how = { car: '자동차', walk: '도보', transit: '대중교통' }[d.mode] || '자동차';
  return `# 하루 ${how} 동선 짜기
날짜: ${d.date} (${day}) · 출발: ${d.time} · 출발지: ${d.start === 'here' ? '내 위치(출발 동네만 물어볼 것)' : '1번 장소'}
규칙
- 이동 시간은 카카오맵 또는 네이버지도 ${how} 길찾기에서 '그 구간 출발 시각' 기준으로 확인한 값을 그대로 쓸 것. 추정하거나 임의로 늘리지 말 것. 확인 못 하면 '모름'
- 각 장소 머무는 시간은 아래 적힌 분 그대로
- 각 장소의 그날 영업시간·휴무·라스트오더를 지도에서 확인하고, 도착 시각에 영업 안 하면 순서를 바꾸거나 경고
- 방문 순서는 바꿔도 되지만 바꾼 이유를 쓸 것
- 웨이팅·주차 팁과 근처 대안 장소 2곳도 추천
출력: 표 하나 (순서 | 장소 | 도착 | 출발 | 직전 구간 이동(분·km, 출처) | 영업 확인 결과 | 주차)

장소 (이름 | 좌표 위도,경도 또는 카카오맵 링크 | 주소 | 머무는 분 | 시트 영업시간 | 정기휴무 | 주차 | 메모)
${d.stops.map((s, i) => `${i + 1}. ${s.name} | ${s.ext ? s.url || '카카오 검색' : s.y + ',' + s.x} | ${s.ext ? '' : s.addr} | ${s.stay} | ${s.hours || '없음'} | ${s.closed || '없음'} | ${s.parkText || '없음'} | ${s.memo || ''}`).join('\n')}
`;
}
