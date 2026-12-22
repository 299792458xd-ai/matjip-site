'use strict';
/* 맛집 탭 (Stitch v2_4 리스트 · v2_1 검색 · v2_2 상세 · v2_7 시트)
   우리DB + 유튜브·기타(우리DB에 없는 가게만)를 한 점수로 섞어 정렬 */

const PAGE = 40;
const L = { region: '', locErr: '', locBusy: false, nat: false, natFlip: new Set(), scope: 'all', rad: 10, radAuto: true, radUsed: 0, cult: '', tags: [], park: false, mine: false, sort: 'rec', src: 'all', shown: PAGE, open: null, unkOpen: false, fam: false, tripHint: null };
const CULTS = [['', '전체', 'restaurant_menu'], ['한식', '한식', 'rice_bowl'], ['중식', '중식', 'f:중식'], ['일식', '일식', 'ramen_dining'], ['양식', '양식', 'dinner_dining'], ['아시안', '아시안', 'f:아시안'], ['기타·퓨전', '기타·퓨전', 'f:기타·퓨전'], ['카페', '카페·베이커리', 'f:카페']];
const SORTS = [['rec', '추천순 (평점·주차·내 기록 종합)'], ['near', '가까운 거리순'], ['rate', '평점 높은순 (리뷰 수 반영)'], ['recent', '최근 방문순'], ['fam', '가족 평점순']];
const SORT_SHORT = { rec: '추천순', near: '거리순', rate: '평점순', recent: '최근 방문순', fam: '가족평점' };
const ETC_FOOD = /카페|디저트|호텔 안 식당|^식당/;   // 기타 탭에서 맛집 목록에 넣는 구분
const TEXT_COLS = ['이름', '한국어이름', '현지이름', '지점', '식당', '나라', '권역', '시군', '동네', '근처키워드', '음식문화', '메뉴', '메뉴목록', '메뉴태그', '대표메뉴', '업종', '구분', '주소', '한국어주소', '유튜버설명', '채널'];
const hidden = () => new Set(lsJ('matjip.hidden', []));

/* ───── 데이터 묶기 ───── */
let POOL = null, POOL_SRC = [];
function pool() {
  const src = [S.data.db, S.data.yt, S.data.etc];
  if (POOL && src.every((x, i) => x === POOL_SRC[i])) return POOL;
  const hid = hidden(), out = (S.data.db || []).filter(r => !hid.has(r.식당ID));
  const ok = r => !(r.우리DB && !/\?$/.test(r.우리DB)) && !hid.has(keyOf(r)) && r.식당;   // 우리DB에 있는 가게(확정)는 빼고
  (S.data.yt || []).forEach(r => { if (ok(r)) out.push(r); });
  (S.data.etc || []).forEach(r => { if (ok(r) && ETC_FOOD.test(r.구분 || '')) out.push(r); });
  POOL = out; POOL_SRC = src; if (out.length) warmIndex(out, TEXT_COLS);
  return out;
}
function resetPool() { POOL = null; }
/** 목록에 없는 곳(카카오에서 찾은 곳 k:…, 이름만 적은 곳 n:…)도 방문 기록을 남길 수 있게 하는 가게 줄. 이름과 열쇠만 가짐 (주소·좌표는 저장 안 함) */
const OFF = new Map();
function offRow(name, key) {
  key = key || 'n:' + nm_(name).slice(0, 60);
  if (!OFF.has(key)) OFF.set(key, { 키: key, 식당: name, 구분: '직접 기록' });
  return OFF.get(key);
}
/** 내가 기록한 '목록에 없는 곳'들 → 검색, 내 평점, 한 줄 기록에서 찾음 */
function offRows() { const m = new Map(); V.list.forEach(v => { if (v.kind === '방문' && v.name && /^[kn]:/.test(vkey(v))) m.set(v.key, v.name); }); if (m.size) pool().forEach(r => m.delete(keyOf(r)));   // 유튜브 가게 열쇠도 n: 이라서, 목록에 있는 곳은 뺌
  return [...m].map(([k, n]) => offRow(n, k)); }
/** 화면에 안 보이는 아래쪽 칸은 조금 뒤에 붙임 (누르면 바로 반응하게) */
const later = (anchor, make, ms) => setTimeout(() => { if (anchor.isConnected) anchor.after(...make()); }, ms);
const ytCount = r => { const m = String(r.평가 || '').match(/강추\s*(\d+)/); return m ? +m[1] : 0; };
/** 4.5↑ 필터용: 카카오·구글만 (타베로그·레빗은 점수 기준이 달라서 뺌 — 일본 가게 주평점은 타베로그) */
const rateNum = r => Math.max(r.나라 === '일본' ? 0 : parseFloat(r.주평점 || r.카카오평점) || 0, parseFloat(r.구글평점) || 0);
/* ───── 점수 (정렬용) ─────
   평점: 카카오·구글을 각자 평균 대비 얼마나 높은지로 바꾸고 리뷰 수로 가중 평균. 리뷰 적으면 평균 쪽으로 당김.
   레빗(r)은 리뷰 수가 없어서 리뷰 약 30개짜리 점수만큼의 무게(RATE_REVIT_W)로 넣음 — 리뷰 많은 카카오·구글이 있으면 그쪽이 더 크게 반영됨.
   레빗 평균 3.4 = 시트 [레빗가이드]에 실제로 점수가 있는 77곳의 평균 3.39 (중앙값 3.37, 범위 3.05~4.32) */
const RATE_MEAN = { k: 4.0, g: 4.4, t: 3.5, r: 3.4 }, RATE_PRIOR = 20, RATE_CAP = 500, RATE_REVIT_W = 30;   // t = 타베로그 (3.5면 잘하는 집)
const num = v => { const n = parseFloat(String(v ?? '').replace(/,/g, '')); return isFinite(n) ? n : null; };
function rateScore(r) { const p = rateParts(r); return p.sw ? p.ss / p.sw : null; }
function rateParts(r) {
  if (r._rs !== undefined) return r._rs;
  let sw = 0, ss = 0;
  const jp = r.나라 === '일본';
  for (const [p, v, n] of [[jp ? 't' : 'k', r.주평점 || (jp ? r.타베로그평점 : r.카카오평점), r.주평점_리뷰수 || (jp ? r.타베로그리뷰수 : r.카카오리뷰수)], ['g', r.구글평점, r.구글_리뷰수 ?? r.구글리뷰수], ['r', r.레빗점수, RATE_REVIT_W]]) {
    const x = num(v); if (x == null || x <= 0) continue;
    const c = num(n) || 0, m = RATE_MEAN[p];
    ss += ((x * c + m * RATE_PRIOR) / (c + RATE_PRIOR) - m) * (Math.min(c, RATE_CAP) + 1); sw += Math.min(c, RATE_CAP) + 1;
  }
  return (r._rs = { ss, sw });
}
function ytScore(r) {
  const t = String(r.평가 || ''), g = k => +((t.match(new RegExp(k + '\\s*(\\d+)')) || [])[1] || 0);
  return 0.06 * g('좋음')   // 강추는 recScore에서 모든 가게에 따로 (+0.1·명, 최대 0.3)
     - 0.12 * g('아쉬움') + 0.03 * Math.log2(num(r.언급수) || 1);
}
const PARK_PT = { shop: 0.05, deal: 0.04, near: 0.02, no: -0.04, unk: 0 };   // 동점 정리 수준 (0.15였을 땐 상위 50곳 중 38곳이 가게 주차였음)
/** 내 평점을 평점 베이즈 평균에 섞음: 무게 1회 40 · 2회 70 · 3회+ 100 (리뷰 수처럼), 기준 3.5 */
const MY_W = [0, 40, 70, 100], MY_MEAN = 3.5;
function withMine(r, k) {
  const a = myRates(k); if (!a.length) return rateScore(r);
  const mr = a.reduce((x, y) => x + y, 0) / a.length, w = MY_W[Math.min(3, a.length)];
  const p = rateParts(r), my = ((mr * w + MY_MEAN * RATE_PRIOR) / (w + RATE_PRIOR) - MY_MEAN) * (w + 1);
  return (p.ss + my) / (p.sw + w + 1);
}
/** 유튜버 강추: 1명당 +0.1, 최대 +0.3 — 우리DB 가게는 이어진 유튜브 줄에서 */
let YT_DB = null, YT_SRC = null;
function ytBest(r) {
  if (!isDb(r)) return ytCount(r);
  if (YT_SRC !== S.data.yt) { YT_SRC = S.data.yt; YT_DB = new Map(); (S.data.yt || []).forEach(x => { if (x.우리DB) YT_DB.set(x.우리DB, x); }); }
  const y = YT_DB.get(r.식당ID); return y ? ytCount(y) : 0;
}
/** 추천 점수 = 평점(내 평점 섞음) + 강추 + 주차 + 우리DB + 내 기록. 화면엔 안 띄우고 순서에만 */
function recScore(r) {
  const k = keyOf(r), rs = withMine(r, k);
  let s = isDb(r) ? (rs != null ? rs : -0.15) + 0.10 : (rs != null ? rs - 0.05 : -0.25 + ytScore(r));
  s += PARK_PT[parkOf(r).k] || 0;
  s += Math.min(0.3, 0.1 * ytBest(r));
  if (markOf(k)) s += 0.10;
  const last = visitsOf(k)[0]; if (last && last.again === '비추') s -= 0.5; else if (last && last.again === '재방문') s += 0.1;
  if (/폐업/.test(r.영업상태 || '')) s -= 5;
  return s;
}
const lastDate = r => { const v = visitsOf(keyOf(r))[0]; return v ? (v.date || '') + (v.time || '') : ''; };

function passes(r, f) {
  if (f.region && regionKeys(r).indexOf(f.region) < 0) return false;
  if (f.src === 'db' && !isDb(r)) return false;
  if (f.src === 'yt' && isDb(r)) return false;
  if (f.cult === '카페' ? !cafeOf(r) : f.cult && cultOf(r) !== f.cult) return false;   // 카페·베이커리는 업종으로
  if (f.tags && f.tags.length && !tagsOf(r).some(t => f.tags.includes(t))) return false;
  if (f.park && abroad(r)) return false;   // 해외는 주차 정보 체계가 달라 주차 필터에서 뺌
  if (f.park && !(['shop', 'deal'].includes(parkOf(r).k) || (f.park === 'near' && parkOf(r).k === 'near'))) return false;   // 'near' = 인근 공영 포함 (아이디어 7)
  if (f.mine && !myRate(keyOf(r))) return false;
  if (f.visited === true && !visitsOf(keyOf(r)).length) return false;
  if (f.visited === false && visitsOf(keyOf(r)).length) return false;
  if (f.r45 && rateNum(r) < 4.5) return false;
  if (f.rmin && rateNum(r) < f.rmin) return false;
  if (f.saved && !markOf(keyOf(r))) return false;
  if (f.meat && !tagsOf(r).includes('고기구이')) return false;
  if (f.abroad && !abroad(r)) return false;
  if (f.fam && !famWent(keyOf(r))) return false;   // 가족이 간 곳만
  if (f.open && openState(r, f.open.date, f.open.min) === 'closed') return false;   // 정보 없는 곳(unk)은 남김 → 화면에서 맨 아래 접힘 묶음 (시안 오면)
  return true;
}
/** 영업 상태 (영업 필터 계산 — 화면은 Stitch 시안 오면): 'open' | 'soon'(마감·라스트오더 SOON_MIN분 안) | 'closed' | 'unk'
    date 'YYYY-MM-DD', min 0~1439 (한국 시각). trip.js dayInfo 재사용, 전날 밤샘 영업(18:00-02:00)도 봄 */
const SOON_MIN = 60;
function openState(r, date, min) {
  const s = { hours: r.영업시간, closed: r.정기휴무 };
  if (!s.hours && !s.closed) return 'unk';
  const left = (info, at) => { const g = info.ranges.find(([a, b]) => at >= a && at < b); if (!g) return null; if (info.last != null && at >= info.last && g === info.ranges[info.ranges.length - 1]) return -1; const end = info.last != null && info.last > at && info.last <= g[1] ? info.last : g[1]; return end - at; };
  const prev = new Date(new Date(date + 'T12:00:00+09:00').getTime() - 864e5 + 9 * 3600e3).toISOString().slice(0, 10), pi = dayInfo(s, prev);
  let m = pi && !pi.off ? left(pi, min + 1440) : null;
  const info = dayInfo(s, date);
  if (m == null && info && !info.off) m = left(info, min);
  if (m != null && m < 0) return 'closed';   // 라스트오더 지남
  if (m != null) return m <= SOON_MIN ? 'soon' : 'open';
  if (!info) return /24\s*시간/.test(s.hours || '') ? 'open' : 'unk';
  return 'closed';
}
function sortRows(rows, sort, mine) {
  const by = {
    rec: (a, b) => b._sc - a._sc,
    near: (a, b) => (km(a) ?? 1e9) - (km(b) ?? 1e9),
    rate: (a, b) => (rateScore(b) ?? -9) - (rateScore(a) ?? -9) || b._sc - a._sc,
    recent: (a, b) => lastDate(b).localeCompare(lastDate(a)),
    fam: (a, b) => famRate(keyOf(b)) - famRate(keyOf(a)) || b._sc - a._sc
  };
  rows.forEach(r => { r._sc = recScore(r); });
  const f = mine ? (a, b) => myRate(keyOf(b)) - myRate(keyOf(a)) || by.rec(a, b) : by[sort] || by.rec;
  return rows.slice().sort(f);
}
/* 찜·기록·평점을 남겨도 보고 있는 동안은 순서 그대로 (바보). 그 가게가 스크롤로 화면 밖에 나가면 안 보이는 곳에서 새 자리로 옮김.
   상세를 보고 돌아온 것은 '사라진 것'이 아님. 거르는 조건·정렬·검색어를 바꾸면 바로 새 순서 */
const ORD = { list: {}, search: {} };   // { sig, keys: 마지막으로 그린 순서, nat: 원래 와야 할 순서, hold: 붙잡은 순서 }
const hereSig = () => S.here ? JSON.stringify(S.here) : '';
/** 내가 찜·기록을 바꾸기 직전에 부름 */
function ordFreeze() { Object.values(ORD).forEach(o => { if (!o.hold && o.keys) o.hold = { sig: o.sig, at: new Map(o.keys.map((k, i) => [k, i])) }; }); }
function ordHold(name, sig, rows) {
  const o = ORD[name]; o.sig = sig; o.nat = rows.map(keyOf);
  const m = o.hold && o.hold.sig === sig ? o.hold.at : null;
  if (!m || !o.nat.every(k => m.has(k))) { o.hold = null; o.keys = o.nat; return rows; }
  const out = rows.slice().sort((a, b) => m.get(keyOf(a)) - m.get(keyOf(b))); o.keys = out.map(keyOf); return out;
}
/** 스크롤이 멈췄을 때: 지금 보이는 카드들이 새 순서에서도 똑같이 이어지면(= 바뀔 카드도, 갈 자리도 안 보이면) 그때 옮김 */
function ordSettle() {
  const o = ORD[S.view], box = S.view === 'list' ? $('lList') : S.view === 'search' ? $('sList') : null;
  if (!o || !box || !o.hold || SIDE_END || SHEET) return;
  const see = [...box.querySelectorAll('[data-k]')].filter(e => { const q = e.getBoundingClientRect(); return q.bottom > 0 && q.top < window.innerHeight; });
  if (!see.length) return;
  const nat = o.skip ? o.nat.filter(k => !o.skip.has(k)) : o.nat, i = nat.indexOf(see[0].dataset.k);
  if (i < 0 || !see.every((e, j) => nat[i + j] === e.dataset.k)) return;
  const k = see[0].dataset.k, y = see[0].getBoundingClientRect().top, need = i + see.length;
  o.hold = null;
  if (S.view === 'list') { L.shown = Math.max(L.shown, need); drawList(); } else { SQ.shown = Math.max(SQ.shown, need); drawResults(); }
  const e = [...box.querySelectorAll('[data-k]')].find(x => x.dataset.k === k), d = e ? e.getBoundingClientRect().top - y : 0;
  if (Math.abs(d) > 0.5) window.scrollBy(0, d);   // 보던 카드는 보던 자리에
}
let ORD_T = 0, ORD_TOUCH = false;
const ordSoon = () => { clearTimeout(ORD_T); if (ORD.list.hold || ORD.search.hold) ORD_T = setTimeout(() => { if (!ORD_TOUCH) ordSettle(); }, 160); };
window.addEventListener('scroll', ordSoon, { passive: true });
document.addEventListener('touchstart', () => { ORD_TOUCH = true; }, { passive: true });
['touchend', 'touchcancel'].forEach(t => document.addEventListener(t, e => { if (!e.touches.length) { ORD_TOUCH = false; ordSoon(); } }, { passive: true }));
const keyed = (c, r) => { c.dataset.k = keyOf(r); return c; };
/** 맛집 탭 목록 (내 주변이면 반경 10km, 5곳 안 되면 20 → 50km → 전체로 넓힘) */
/** 영업 필터 {mode:'now'|'today'|'date', date, min} — '지금'은 그릴 때마다 지금 시각으로 */
const toMin = t => { const m = String(t || '').match(/(\d{1,2}):(\d{2})/); return m ? +m[1] * 60 + +m[2] : null; };
function openNow() { if (L.open && L.open.mode === 'now') Object.assign(L.open, { date: today(), min: toMin(hhmm()) }); }
function openLabel(o) { if (!o) return ''; if (o.mode === 'now') return '지금 영업 중'; const t = clock(o.min); return (o.mode === 'today' || o.date === today() ? '오늘 ' : `${+o.date.slice(5, 7)}/${+o.date.slice(8)} `) + t + ' 영업'; }
function listRows() {
  openNow();
  const all = (L.mine ? pool().concat(offRows()) : pool()).filter(r => passes(r, L));
  let rad = 0, rows = all;
  if (L.scope === 'near' && S.here) {
    const within = d => d ? all.filter(r => { const k = km(r); return k != null && k <= d; }) : all;
    rad = L.rad; rows = within(rad);
    if (L.radAuto) for (const nx of [20, 50, 0]) { if (rows.length >= 5) break; if (nx && nx <= rad) continue; rad = nx; rows = within(rad); }
  }
  L.radUsed = rad;
  return ordHold('list', JSON.stringify([L.scope, L.region, L.cult, L.tags, L.park, L.mine, L.sort, L.src, L.open && (L.open.mode === 'now' ? 'now' : L.open), L.fam, hereSig()]), sortRows(rows, L.scope === 'near' && L.sort === 'rec' ? 'near' : L.sort, L.mine));
}

/* ───── 카드 (Stitch v2_4) ───── */
function parkBadge(r, size) {
  const p = parkOf(r);
  return h('span', `${size === 's' ? 'w-8 h-8' : 'w-9 h-9'} rounded-xl ${PARK_BOX[p.k]} inline-flex items-center justify-center shrink-0`, ic('local_parking', size === 's' ? 'text-[18px]' : 'text-[20px]'), { title: p.t, 'aria-label': p.t, role: 'img' });
}
function markBtn(r, cls) {
  const on = !!markOf(keyOf(r));
  return btn((cls || 'w-9 h-9 rounded-xl') + ' inline-flex items-center justify-center ' + (on ? 'bg-toss-blue-soft text-toss-bluet' : 'text-toss-muted'), ic(on ? 'bookmark-f' : 'bookmark', 'text-[22px]' + popCls('mark:' + keyOf(r))),
    e => { e.stopPropagation(); toggleMark(r); }, { 'aria-label': on ? '저장 해제' : '저장', 'aria-pressed': String(on) });
}
/** 이름 아래: 동네 한 줄(해외는 현지어 이름 · 도시) + 방문·내 평점 줄 (Stitch v2_4 통합) */
function subLine(r, opt) {
  const k = keyOf(r), vs = visitsOf(k), mr = myRate(k), nat = nameNative(r);
  const place = abroad(r) ? join(nat, areaAbroad(r)) : join(kText(km(r)), areaOf(r), opt && opt.cult ? cafeOf(r) || cultOf(r) : '');
  const parts = [];
  if (vs.length) {
    const cnt = [ic('check_circle', 'text-[14px]'), h('span', '', String(vs.length))];
    parts.push(opt && opt.expand ? btn('font-semibold text-toss-ink inline-flex items-center gap-0.5 shrink-0', cnt.concat(ic('expand_more', 'text-[15px] text-toss-muted')), opt.expand, { 'aria-label': `방문 ${vs.length}회 펼치기`, 'aria-expanded': 'false' })
      : h('span', 'inline-flex items-center gap-0.5 font-semibold text-toss-ink shrink-0', cnt, { 'aria-label': `방문 ${vs.length}회` }));
  }
  if (mr) { if (parts.length) parts.push(h('span', '', '·')); parts.push(h('span', 'inline-flex items-center gap-0.5 font-semibold text-toss-ink shrink-0', [ic('pets-f', 'text-[13px] text-toss-navy'), h('span', '', mr.toFixed(1))], { 'aria-label': `내 평점 ${mr}` })); }
  return [place ? h('p', 'text-[12.5px] font-medium text-toss-muted truncate mt-0.5', place) : null,
    parts.length ? h('div', 'flex items-center gap-1.5 text-[12px] text-toss-muted mt-1 tabular-nums whitespace-nowrap', parts) : null];
}
function visitRow(v) {
  return h('p', '', [h('span', 'font-bold text-toss-ink', mdDot(v.date) || '날짜 없음'), join('', v.who) ? ' · ' + v.who : '', v.again ? ' · ' : '',
    v.again ? h('span', 'font-bold ' + (v.again === '재방문' ? 'text-toss-bluet' : 'text-toss-ink'), v.again) : '', (v.menu || v.memo) ? ' · ' + cut(v.menu || v.memo, 24) : '']);
}
/** 현지어 메뉴 줄 (해외 가게): 메뉴목록의 현지어 이름 */
const nativeMenus = r => abroad(r) ? menuItems(r).map(m => m.nat).filter(Boolean) : [];
function card(r) {
  const k = keyOf(r), p = parkOf(r), vs = visitsOf(k), [mi, ml] = menuLabel(r), L_ = locOf(r);
  const items = menuItems(r), koMenus = items.map(m => m.ko).filter(Boolean);
  const mt = koMenus.length ? koMenus.slice(0, 3).join(', ') : menuText(r);
  const nats = nativeMenus(r), showNat = nats.length && nats.join(', ') !== mt;
  const prev = h('div', 'bg-toss-fill rounded-2xl p-3.5 flex flex-col gap-1.5 text-[13px] text-toss-body tabular-nums', vs.map(visitRow), { 'data-fl': 'c:' + k + ':p' }); prev.hidden = true;
  const expand = e => { e.stopPropagation(); const b = e.currentTarget; flowY($('vList'), () => { prev.hidden = !prev.hidden; }); b.setAttribute('aria-expanded', String(!prev.hidden)); b.setAttribute('aria-label', `방문 ${vs.length}회 ${prev.hidden ? '펼치기' : '접기'}`); const i = b.lastElementChild; if (i) i.style.transform = prev.hidden ? '' : 'rotate(180deg)'; };
  const name = fullName(r);
  const rateRow = isDb(r) || r.구글평점 || r.카카오평점
    ? h('span', 'inline-flex items-center gap-1 font-semibold text-toss-ink min-w-0 truncate', [ic('star-f', 'text-[16px] text-toss-star shrink-0'), h('span', 'truncate', rateLine(r, L.sort === 'rate') || '평점 정보 없음')])
    : h('span', 'inline-flex items-center gap-1.5 font-bold text-toss-ink min-w-0 text-[13px]', [ic('smart_display-f', 'text-[20px] text-toss-red shrink-0'), h('span', 'truncate', ytWord(r))]);
  // 현지어 메뉴 상자 (Stitch: 카드마다 보기/접기 + 머리의 [현지어]로 전체)
  let natBox = null, natBtn = null;
  if (showNat) {
    const open = () => L.natFlip.has(k) ? !L.nat : L.nat;
    const natText = nats.slice(0, 4).join(' · ');
    natBox = h('div', 'bg-toss-fill rounded-2xl px-3.5 py-2.5 flex flex-col gap-1', [
      h('div', 'flex items-center justify-between gap-2', [h('span', 'text-[11px] font-bold text-toss-bluet', '현지어 메뉴'),
        h('div', 'flex items-center gap-2', [
          btn('text-[11.5px] font-bold text-toss-navy inline-flex items-center gap-0.5 rounded-lg px-1', [ic('volume_up', 'text-[13px]'), h('span', '', '듣기')], e => { e.stopPropagation(); speak(nats.slice(0, 4).join(L_.lang.sep), L_.voice, e.currentTarget); }, { 'aria-label': '현지어 메뉴 듣기' }),
          btn('text-[11.5px] font-bold text-toss-muted', '복사', e => { e.stopPropagation(); copy(natText); })])]),
      h('p', 'text-[13px] font-medium text-toss-body leading-snug break-keep', natText)]);
    natBox.hidden = !open(); natBox.dataset.fl = 'c:' + k + ':n';
    natBtn = btn('h-8 px-2.5 rounded-xl text-[12px] font-bold inline-flex items-center gap-1 ' + (open() ? 'bg-toss-blue-soft text-toss-bluet' : 'bg-toss-fill text-toss-body'), [ic('translate', 'text-[15px]'), h('span', '', open() ? '현지어 접기' : '현지어 보기')],
      e => { e.stopPropagation(); L.natFlip.has(k) ? L.natFlip.delete(k) : L.natFlip.add(k); const o = open(); flowY($('vList'), () => { natBox.hidden = !o; }); e.currentTarget.className = e.currentTarget.className.replace(/bg-toss-\S+ text-toss-\S+/, o ? 'bg-toss-blue-soft text-toss-bluet' : 'bg-toss-fill text-toss-body'); e.currentTarget.lastChild.textContent = o ? '현지어 접기' : '현지어 보기'; },
      { 'aria-label': name + ' 현지어 메뉴 보기' });
  }
  const c = h('article', 'bg-toss-card rounded-3xl p-5 flex flex-col gap-3.5 cursor-pointer', [
    h('div', 'flex items-start justify-between gap-2.5', [
      h('div', 'flex items-start gap-3 min-w-0 flex-1', [
        h('div', 'w-12 h-12 rounded-2xl bg-toss-fill text-toss-ink flex items-center justify-center shrink-0', ic(foodIcon(r), 'text-[26px]')),
        h('div', 'min-w-0 flex-1', [h('h2', `${name.length > 12 ? 'text-[18px]' : 'text-[20px]'} font-bold text-toss-ink leading-snug line-clamp-2 break-keep`, name), ...subLine(r, { expand: vs.length ? expand : null })])
      ]),
      h('div', 'flex items-center gap-1 shrink-0', [L.open && openState(r, L.open.date, L.open.min) === 'soon' ? h('span', 'px-2.5 py-1 rounded-full bg-toss-red-soft text-toss-red text-[12px] font-bold shrink-0 whitespace-nowrap', '곧 마감') : null, L_ ? null : parkBadge(r), markBtn(r)].filter(Boolean))
    ]),
    prev,
    h('div', 'flex items-center justify-between gap-2 text-[12px] tabular-nums', [rateRow, L_ ? h('span', 'text-toss-muted font-semibold shrink-0 whitespace-nowrap', ml !== '메뉴' ? ml : cultOf(r) || '') : h('span', `${PARK_TXT[p.k]} shrink-0 whitespace-nowrap`, p.t)]),   // 해외는 차로 안 다녀서 주차 대신 음식 종류
    h('div', 'border-t border-toss-line pt-3 flex flex-col gap-2', [
      mt ? h('div', 'flex items-start gap-3', [
        h('span', 'shrink-0 inline-flex items-center gap-1 text-[13px] font-bold text-toss-muted pt-0.5', [ic(mi, 'text-[17px]'), h('span', '', ml)]),
        h('p', 'flex-1 min-w-0 text-[15px] text-toss-ink leading-relaxed font-medium break-keep', mt)
      ]) : null,   // 메뉴 모르면 '-' 대신 줄을 숨김
      natBox,
      h('div', 'flex items-center justify-between' + (natBox ? ' pt-0.5' : ''), [h('span', 'text-[13px] text-toss-muted tabular-nums', priceLine(r)),
        h('div', 'flex items-center gap-1.5', [natBtn,
          btn('w-9 h-8 rounded-xl bg-toss-fill text-toss-body inline-flex items-center justify-center', ic('more_horiz', 'text-[20px]'), e => { e.stopPropagation(); moreSheet(r); }, { 'aria-label': name + ' 더보기' })].filter(Boolean))])
    ].filter(Boolean)),
    h('div', 'grid grid-cols-2 gap-2.5 pt-0.5', [
      btn('min-h-12 px-4 rounded-2xl bg-toss-blue-soft text-toss-bluet text-[15px] font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap', [ic('directions', 'text-[20px]'), h('span', '', L_ ? '현지 길찾기' : '길찾기')], e => { e.stopPropagation(); goRoute(r); }),
      tripBtn(r)
    ])
  ].filter(Boolean));
  c.dataset.k = k; c.dataset.fl = 'c:' + k; c.dataset.grow = '';
  [...c.children].forEach((e, i, a) => { if (e !== prev) e.dataset.fl = `c:${k}:e${a.length - i}`; }); if (natBox) natBox.nextElementSibling.dataset.fl = `c:${k}:nb`;   // 펼치고 접을 때 flowY가 이음
  c.addEventListener('click', () => openDetail(r));
  return c;
}
/** 길찾기: 국내는 기본 지도 앱, 해외는 구글 지도 (현지 길찾기) */
const goRoute = (r, mode) => { const m = mode || (typeof draft === 'function' && draft().mode) || 'car'; openUrl(abroad(r) ? routeUrl(Object.assign(ptOf(r), { name: nameNative(r) || fullName(r), addr: addrNative(r) || r.주소 || '' }), m, 'google') : routeUrl(ptOf(r), m)); };   // 이동수단 전역 (Stitch 8)
/** 여행 + (담기면 인디고 틴트 '일정에 추가됨') */
function tripBtn(r, big) {
  const on = tripHas(r);
  return btn(`${big ? 'flex-1 ' : ''}min-h-12 px-3 rounded-2xl text-[15px] font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap ` + (on ? 'bg-toss-act text-toss-act-ink border border-toss-act-line' : 'bg-toss-blue text-white'),
    [ic(on ? 'check' : 'luggage', 'text-[19px]'), h('span', '', on ? '일정에 추가됨' : '여행 +')], e => { e.stopPropagation(); tripPick(r); }, { 'aria-pressed': String(on) });
}

/* ───── 맛집 탭 머리 ───── */
function activeChips() {
  const out = [];
  const chip = (t, off) => out.push(btn('shrink-0 h-7 px-2.5 rounded-full bg-toss-act text-toss-act-ink border border-toss-act-line text-[12px] font-bold inline-flex items-center gap-1 whitespace-nowrap', [h('span', '', t), ic('close', 'text-[14px]')], () => { off(); L.shown = PAGE; drawList(); }, { 'aria-label': t + ' 해제' }));
  if (L.region) chip(regionName(L.region), () => { L.region = ''; });
  if (L.park) chip(L.park === 'near' ? '주차 · 인근 공영 포함' : '가게 주차', () => { L.park = false; });
  if (L.mine) chip('내 평점', () => { L.mine = false; });
  if (L.cult) chip(L.cult, () => { L.cult = ''; });
  L.tags.forEach(t => chip(t, () => { L.tags = L.tags.filter(x => x !== t); }));
  if (L.src !== 'all') chip(L.src === 'db' ? '검증한 가게만' : '유튜브 가게만', () => { L.src = 'all'; });
  if (L.sort !== 'rec') chip(SORT_SHORT[L.sort], () => { L.sort = 'rec'; });
  if (L.open) chip(openLabel(L.open), () => { L.open = null; });
  if (L.fam) chip('가족이 간 곳', () => { L.fam = false; });
  return out;
}
function quad(icon, label, on, act, fillIcon) {
  return btn('h-14 flex flex-col items-center justify-center gap-1 rounded-2xl border transition-colors ' + (on ? 'bg-toss-act text-toss-act-ink border-toss-act-line' : 'bg-toss-fill text-toss-body border-transparent'),
    [ic(icon, 'text-[20px] ' + (on ? '' : fillIcon ? 'text-toss-navy' : '')), h('span', 'text-[12px] whitespace-nowrap ' + (on ? 'font-bold' : 'font-semibold'), label)], act, { 'aria-pressed': String(on) });
}
/* ───── 맨 위 아이콘 놀이 (바보 아이디어) ───── */
const TRIP_SCENES = {   // 64x36, 바닥 y=30. 선 그림
  바다: '<circle cx="50" cy="10" r="4"/><path d="M13 24h18l-3.500 4.500h-11zM22 24V7M22 8l7.500 12.500H22M19.500 12l-5 8.500h5M4 31q3-3 6 0t6 0 6 0 6 0 6 0 6 0 6 0 6 0 6 0"/>',
  산: '<path d="M3 30l17-20 10 12L41 6l20 24zM15.500 15.500l3 2.500 2.500-2 3 1M35 14.500l3.500 3 3-2.500 3 2.500 3-2.500"/>',
  에펠탑: '<path d="M32 2.500V7M31 7c-.5 10-4 17.500-9.500 23M33 7c.5 10 4 17.500 9.500 23M29.500 15.500h5M26.500 22.500h11M27 30q5-8 10 0M6 30h52M10 30v-3a3 3 0 0 1 6 0v3M49 30v-3a3 3 0 0 1 6 0v3"/>',
  경복궁: '<path d="M16 11q6-.5 8-5.500h16q2 5 8 5.500zM24 11v4M40 11v4M7 21.500q7-.5 11-6.500h28q4 6 11 6.500zM15 21.500V30M26 21.500V30M38 21.500V30M49 21.500V30M10 30h44"/>',
  남산타워: '<path d="M4 30q14-1 21-7t14 0 21 7M31 21v-8M33 21v-8M32 6V2M30.500 9V6h3v3"/><rect x="26.500" y="9" width="11" height="4" rx="1.500"/>',
  후지산: '<path d="M22 30L41 9.500h7L63 30M37 14l3.500 3 3.500-2.500 3.500 2.500 4-3M2.500 12q11 2.500 22 0M5.500 17.500h16M8.500 13.500V30M18.500 13.500V30M2 30h61"/>',
  피라미드: '<path d="M4 30L23 8l19 22zM23 8l6 22M36 23l8-9 15 16H42"/><circle cx="54" cy="8" r="3"/>',
  야자수: '<path d="M10 30q22-7 44 0M31 27q0-8 4-15M35 12q-6-6-13 0M35 12q-7-1-9 7M35 12q5-7 13-1M35 12q7 0 8 7M35 12q-1-6 3-8"/><circle cx="12" cy="10" r="3.500"/>',
  빅벤: '<path d="M27 30V11h10v19M25.500 11h13M28 11l4-8.500L36 11M27 21.500h10M6 30h52M8 30v-6h19M37 24h19v6M13 27v-1M20 27v-1M43 27v-1M50 27v-1"/><circle cx="32" cy="16.200" r="2.800"/>',
  첨성대: '<path d="M27 6.500h10M26 9.500h12M28 9.500c0 8-1 13-4.500 20.500M36 9.500c0 8 1 13 4.500 20.500M29.500 15.500h5v4.500h-5zM26.500 24h11M6 30h52M9 30q5-6 11 0M46 30q5-6 11 0"/>',
  한옥: '<path d="M8 17q8-1.500 12-9h24q4 7.500 12 9zM14 17v13M50 17v13M24 17v13M40 17v13M24 23.500h16M32 17v13M14 24h10M40 24h10M6 30h52M22 12.500h20"/>',
  도시: '<path d="M8 30V15h10v15M18 30V6h11v24M29 30V18h9v12M38 30V10h12v20M50 30V20h7v10M4 30h56M44 10V5M21.500 11h4M21.500 16h4M21.500 21h4M42 15h4M42 20h4M12 20h2M12 25h2"/>',
  오사카성: '<path d="M25 9q5-.5 7-5.500 2 5 7 5.500zM27 9v3.500M37 9v3.500M19 17q6-.5 8-4.500h10q2 4 8 4.500zM22 17v3.500M42 17v3.500M14 25q6-.5 8-4.500h20q2 4 8 4.500zM17 25l-3 5M47 25l3 5M8 30h48M28 25v5M36 25v5"/>',
  눈마을: '<path d="M8 30V20l9-8 9 8v10M5.500 22L17 11.500 28.500 22M14.500 30v-6h5v6M48 30V26M41 26l7-8 7 8zM43 19l5-6 5 6M4 30h56M36 6v4M34 8h4M44.500 4v3M43 5.500h3M30 13v3M28.500 14.500h3M57 9v3M55.500 10.500h3"/>',
  타이베이: '<path d="M32 2v5M30.500 7h3v3h-3zM28 14l1-4h6l1 4zM27.500 18l1-4h7l1 4zM27 22l1-4h8l1 4zM26.500 26l1-4h9l1 4zM25 30l1.500-4h11l1.500 4M6 30h52M10 30v-8h8v8M46 30V20h8v10"/>',
  LA야자수: '<path d="M4 30h56M22 30a10 10 0 0 1 20 0M32 16v-2.500M22 20l-2-2M42 20l2-2M13 30q1-10 0-21M13 9q-4-4-8 0M13 9q4-4 8 0M13 9q-5 0-6 5M13 9q5 0 6 5M52 30q-1-8 0-17M52 13q-4-4-8 0M52 13q4-4 8 0M52 13q-5 0-6 5M52 13q5 0 6 5M26 26h12"/>',
  자유의여신상: '<path d="M23 30v-6h16v6M26 24l2-12h6l2 12M34 12.500l5-8M38 5.500l2.500-2.500 1 3zM28 14l-3 3 3 3M6 30h52M44 30v-9h5v9M49 30V17h6v13"/><circle cx="31" cy="9" r="2.200"/><path d="M28 6.500l-1.500-2M31 5.500V3M34 6.500l1-1.500"/>',
  금문교: '<path d="M3 24h58M18 30V6h4v24M42 30V6h4v24M18 11h4M18 17h4M42 11h4M42 17h4M22 7q10 26 20 0M18 7Q13 19 3 23M46 7q5 12 15 16M27 16.500V24M32 20v4M37 16.500V24M4 30h56"/>',
  콜로세움: '<path d="M8 30V13q12-5 26-4v5q12 1 22 5v11zM8 19q24-4 48 5M14 30v-5a2 2 0 0 1 4 0v5M23 30v-5a2 2 0 0 1 4 0v5M32 30v-5a2 2 0 0 1 4 0v5M41 30v-4a2 2 0 0 1 4 0v4M14 16.500v-1M20 15.500v-1.500M26 15v-1.500M4 30h56"/>',
  오페라하우스: '<path d="M5 30h54M9 26h46v4M12 26q0-9 10-14 3 7 0 14M22 26q0-13 12-19 4 10 0 19M34 26q1-10 10-14 3 7 0 14M44 26q1-6 7-9 2 5 0 9"/>',
  태국사원: '<path d="M32 2v6M29 14q2-2 3-6 1 4 3 6M27 19l2-5h6l2 5M24 25l3-6h10l3 6M21 30l3-5h16l3 5M12 14v5M10 24l2-5 2 5M8 30l2-6h4l2 6M52 14v5M50 24l2-5 2 5M48 30l2-6h4l2 6M4 30h56"/>',
  만리장성: '<path d="M3 30q9-9 17-10M3 24q8-7 17-8M20 24V11h12v13M18 11V8h3v1.500h3V8h4v1.500h3V8h3v3zM24 24v-5a2 2 0 0 1 4 0v5M32 16q12 0 17-7l12-3M32 21q14 0 20-7l9-3M20 20q0 6-6 10M32 21q4 5 14 9M3 30h58"/>',
  마리나베이: '<path d="M8 8q24-4 50 0l-3 3H13zM15 11l-3 19M21 11l1 19M29 11l-2 19M35 11l2 19M43 11l-1 19M49 11l4 19M12 30h10M27 30h10M42 30h11M4 30h56"/>',
  사그라다: '<path d="M14 30V14l2.500-9L19 14v16M23 30V10l2.500-8L28 10v20M36 30V10l2.500-8L41 10v20M45 30V14l2.500-9L50 14v16M28 17l4-5 4 5M29.500 30v-5a2.500 2.500 0 0 1 5 0v5M16.500 18v3M25.500 14v3M38.500 14v3M47.500 18v3M8 30h48"/><circle cx="32" cy="19.500" r="1.500"/>',
  타지마할: '<path d="M32 2v3M25 15q-3-6 7-10 10 4 7 10M22 30V15h20v15M28.500 30v-6q0-3 3.500-4.500 3.500 1.500 3.500 4.500v6M14 30V20h8M42 20h8v10M15 20q0-3 3-4 3 1 3 4M43 20q0-3 3-4 3 1 3 4M7 30V9M10 30V9M5.500 9q0-3 3-4 3 1 3 4zM54 30V9M57 30V9M52.500 9q0-3 3-4 3 1 3 4zM3 30h58"/>',
  열기구: '<path d="M25 21q-9-6-6-13 3-5 10-5t10 5q3 7-6 13zM26 21l1 3M32 21l-1 3M26.500 24h5v3.500h-5zM29 3q-5 8-1 18M29 3q5 8 1 18M48 17q-5-3-3-7 2-3 5-3t5 3q2 4-3 7zM48.500 17v3h3v-3M3 30l6-7 5 5 4-3 6 5M36 30l5-5 5 4 6-6 8 7"/>',
  풍차: '<path d="M26 30l2.500-15h7L38 30M28.500 15q3.500-5 7 0M32 14L22 4M32 14L42 4M32 14L22 24M32 14l10 10M22 4l-2 2.500 8 8M42 4l2.500 2-8 8M30 30v-4h4v4M4 30h56M10 30v-5M10 25q-2.500-1-2-4 2 1 2 2 0-1 2-2 .5 3-2 4M50 30v-5M50 25q-2.500-1-2-4 2 1 2 2 0-1 2-2 .5 3-2 4"/>',
  유럽성: '<path d="M14 30V16M20 30V16M13 16h8L17 8zM26 30V11M34 30V11M25 11h10L30 2zM42 30V17M48 30V17M41 17h8l-4-7zM20 21h6M34 21h8M28 30v-4a2 2 0 0 1 4 0v4M30 15v2M17 20v2M45 21v2M4 30h56M52 30q4-5 8 0"/>',
  /* 광역시·시트에 있는 지역 (바보 12/23) */
  광안대교: '<path d="M17 27V8h4v19M17 13h4M41 27V8h4v19M41 13h4M2 20h60M2 23h60M21 9q10 18 20 0M17 9q-5 8-14 10.500M45 9q5 8 14 10.500M26 15.500V20M31 18v2M36 15.500V20M28 5q2-2 3 0 1-2 3 0"/><path d="M3 31q3-3 6 0t6 0 6 0 6 0 6 0 6 0 6 0 6 0 6 0"/>',
  대구타워: '<path d="M20.500 30L22 16M27.500 30L26 16M19 16l-2-5h14l-2 5zM19.500 11q4.500-4.500 9 0M24 8.500V2M46 19l-5 11M46 19l5 11M46 11v16M38 19h16M40.300 13.300l11.400 11.400M51.700 13.300L40.300 24.700"/><circle cx="46" cy="19" r="8"/><path d="M4 30h56"/>',
  인천대교: '<path d="M18 27V8M46 27V8M2 22h60M18 9L5 22M18 9l-8 13M18 9l-4 13M18 9l4 13M18 9l8 13M18 9l12 13M46 9L34 22M46 9l-8 13M46 9l-4 13M46 9l4 13M46 9l8 13M46 9l13 13M26 9.500l11-4q2-.5 2 .8-.3 1-2 1.600l-9 3.200zM32 7.300l-3.500-3.300M33.500 9.300l-1 4"/><path d="M3 31q3-3 6 0t6 0 6 0 6 0 6 0 6 0 6 0 6 0 6 0"/>',
  무등산: '<path d="M12 30V18l2.500-2 3 1.500M17.500 30V11l2.500-2 3 1.500M23 30V14l2.500-2 3 1.500M28.500 30V6.500L31 4.500l3 1.500M34 30V6M34 11l2.500-2 3 2v19M39.500 15l2.500-1.500 3 2V30M45 20l2.500-1.500 3 2V30M31 4.500v8M20 9v7M36.500 9v7M3 30h58M3 26q4 0 6 4M53 30q2-4 8-4"/>',
  한빛탑: '<path d="M27 30l3-13.500M37 30l-3-13.500M32 16.500V30M29.500 11.600L32 2l2.500 9.600M3 30q9-17 18 0M43 30q9-17 18 0M8 24v6M12 21.500V30M16 24v6M48 24v6M52 21.500V30M56 24v6"/><ellipse cx="32" cy="14" rx="8" ry="2.500"/><path d="M4 30h56"/>',
  고래: '<path d="M8 21q2-9 15-9 11 0 16 6 4 4 8 1 0-4-4-6 4-1 6.500 1.500 1.500-3 5.500-3.500 0 4-4.500 6.500-1 8.500-10.500 9.500H18q-9 0-10-6zM9 22.500q8 3 17 .5M22 9V7M22 7q-1-3-4-2.500M22 7q1-3 4-2.500"/><circle cx="16" cy="18" r="0.7"/><path d="M3 31q3-3 6 0t6 0 6 0 6 0 6 0 6 0 6 0 6 0 6 0"/>',
  이응다리: '<ellipse cx="32" cy="15" rx="26" ry="8"/><ellipse cx="32" cy="15" rx="20" ry="4.800"/><path d="M6 15v4q3 8 26 8t26-8v-4M14 25v4M24 27v3M40 27v3M50 25v4M4 31q3-2 6 0M54 31q3-2 6 0M29 31q3-2 6 0"/>',
  산토리니: '<path d="M21 17a8 8 0 0 1 16 0M19 17h20v13M19 17v13M29 9V4.500M27.500 6h3M26.500 30v-5a2.500 2.500 0 0 1 5 0v5M7 30v-8h12M11 26h3M43 30V13h9v17M43 13q4.500-6 9 0M45.500 22v-4a2 2 0 0 1 4 0v4zM52 23h6v7"/><circle cx="10" cy="9" r="3"/><path d="M4 30h56"/>',
  파르테논: '<path d="M9 13L32 3.500 55 13zM11 13v3.500h42V13M14 16.500V27M17 16.500V27M21 16.500V27M24 16.500V27M28 16.500V27M31 16.500V27M35 16.500V27M38 16.500V27M42 16.500V27M45 16.500V27M48 16.500V27M51 16.500V27M10 27h44M6 30h52"/>',
  곤돌라: '<path d="M7 13q-3 1-1.500 4Q7 26 17 26h27q10 0 12-13l3-1M8 21q5 1.500 12 1.500h22q8 0 13-3M43 9.500V17l-2.500 5.500M43 17l2.500 5.500M43 12l6 1.500M53 5l-7 17.500M39.500 5.500h7M18 22V4h3.500v18M18 9l3.500-2.500M18 14l3.500-2.500M18 19l3.500-2.500M27 22q0-4 3-4h3q3 0 3 4"/><circle cx="43" cy="7.5" r="1.8"/><path d="M3 31q3-3 6 0t6 0 6 0 6 0 6 0 6 0 6 0 6 0 6 0"/>',
  피렌체두오모: '<path d="M23 20Q23 9 34 6q11 3 11 14zM34 6v14M29 20q0-9 5-14 5 5 5 14M32.500 6V3.500h3V6M34 3.500v-2M21 20h26v10M21 20v10M9 30V8h8v22M8 8h10M9 15h8M9 22h8M13 11v1.500M13 18v1.500M47 24q5-6 10 0v6"/><circle cx="34" cy="25" r="2"/><path d="M4 30h56"/>',
  피사: '<g transform="rotate(9 32 30)"><path d="M26 30.900V7h12v22M25 7h14M26 12h12M26 16.500h12M26 21h12M26 25.500h12M28.500 7V3h7v4M30 12v4.500M34 12v4.500M30 16.500V21M34 16.500V21M30 21v4.500M34 21v4.500M30 7v5M34 7v5"/></g><path d="M4 30h56M12 30v-4M12 26q-5-1-3.500-6 1.500-4 3.500-5 2 1 3.500 5 1.500 5-3.500 6M49 30v-3M49 27q-4-1-2.500-5 1-3 2.500-4 1.500 1 2.500 4 1.500 4-2.500 5"/>',
  도쿄타워: '<path d="M32 1.500V7M30.500 7h3L36 17M30.500 7L28 17M26 17h12v3H26zM28 20l-7 10M36 20l7 10M24.500 25h15M28 20l11.500 5M36 20l-11.500 5M29 12.500h6M26 30q6-6 12 0M6 30V18h9v12M9 21.500h3M9 25.500h3M49 30V15h8v15M52 19h2M52 23h2"/><path d="M4 30h56"/>',
  도리이: '<path d="M9 6q23 4 46 0l-2 4.500q-21 3-42 0zM14 17h36M18 11.500V30M22 11.800V30M42 11.800V30M46 11.500V30M32 12.500V17M25.500 21h13M28 21v9M36 21v9M26.500 24h11"/><path d="M4 30h56"/>',
  정크선: '<path d="M17 24h27l-3 4H20zM31 24V4M30 5q-10 6-11 16h11zM33 8q8 5 9 13h-9zM25 9.500h5M21 15h9M33 13h5.500M33 17h8M3 26V15h5v11M8 19h5v7M48 26V11h5v15M53 26V7l4-3v22M57 16h4v10"/><path d="M3 31q3-3 6 0t6 0 6 0 6 0 6 0 6 0 6 0 6 0 6 0"/>',
  두바이: '<path d="M34 30V3q15 8 16 27M34 10h7.500M34 16h11.500M34 22h13.500M34 3h-3v27M16 30V17h2v-7h1.500V3M23 30V17h-2v-7h-1.500M12 30v-7h4M27 30v-7h-4M18 17h3M18 10h3"/><path d="M4 30h56"/>',
  할롱베이: '<path d="M3 27q0-14 4-17 5-2 7 5 1 5 2 12M16 21q2-6 5-6 4 0 5 12M44 27q0-15 5-19 6-3 8 6 2 5 3 13M8 15q1 3 3 4M50 13q0 4 3 6M27.500 25h13l-2 3h-9zM34 25V11M33 12q-5 4-5 10h5zM35.500 14q4 3 4 8h-4z"/><path d="M3 31q3-3 6 0t6 0 6 0 6 0 6 0 6 0 6 0 6 0 6 0"/>',
  발리사원: '<path d="M28 30V4l-3 4v5h-4v5h-4v5h-4v7M36 30V4l3 4v5h4v5h4v5h4v7M25 13h3M21 18h7M17 23h11M36 13h3M36 18h7M36 23h11M28 27.500h8"/><path d="M4 30h56"/>',
  앙코르와트: '<path d="M26.500 20q0-10 5.500-17 5.500 7 5.500 17M28 12h8M27 16h10M13 22q0-7 3.500-12 3.500 5 3.500 12M14 17h5M44 22q0-7 3.500-12 3.500 5 3.500 12M45 17h5M20 22v-2h24v2M6 30v-8h52v8M11 26v4M16 26v4M21 26v4M43 26v4M48 26v4M53 26v4M29 30v-5a3 3 0 0 1 6 0v5"/><path d="M4 30h56"/>',
  수원화성: '<path d="M19 11q5-.5 7-5h12q2 4.500 7 5zM22 11v3.500M42 11v3.500M16 19q6-.5 8-4.500h16q2 4 8 4.500zM8 30V22h48v8M8 22v-2.500h3V22M14 22v-2.500M50 22v-2.500M53 22v-2.500h3V22M27 30v-3a5 5 0 0 1 10 0v3M32 11v3.500"/><path d="M4 30h56"/>',
  공룡: '<path d="M7 24q7 1 10-4 4-8 13-8 6 0 8-5 2-4 7-4h5q4 0 4 3.500T50 10h-4q-1 9-6 12v8h-4v-6h-8v6h-4v-7q-8 5-17 1zM24 13l-1-3 3.500 1.500.5-3 3 3"/><circle cx="47" cy="6" r="0.6"/><path d="M4 30h56"/>',
  독일마을: '<path d="M6 27V17l6-6 6 6v10M4 19l8-8 8 8M10 27v-5h4v5M24 27V13l7-7 7 7v14M22 15l9-9 9 9M29 27v-6h4v6M28 15.500h6M44 27V17l6-6 6 6v10M42 19l8-8 8 8M48 27v-5h4v5"/><path d="M3 31q3-3 6 0t6 0 6 0 6 0 6 0 6 0 6 0 6 0 6 0"/>',
  겨레의탑: '<path d="M30 30V4Q20 14 17 30M34 30V4q10 10 13 26M30 12q-5 7-7 18M34 12q5 7 7 18M8 30v-5h6v5M50 30v-5h6v5"/><path d="M4 30h56"/>',
  울산바위: '<path d="M3 27l5-11 3 2 3-8 4 3 3-7 4 4 3-3 4 9 3 2 3 8M14 10l1 6M21 6l1 7M28 7l0 7"/><circle cx="49" cy="14" r="8"/><path d="M49 6v16M41 14h16M43.300 8.300l11.400 11.400M54.700 8.300L43.300 19.700M49 14l-4.500 13M49 14l4.500 13"/><path d="M3 31q3-3 6 0t6 0 6 0 6 0 6 0 6 0 6 0 6 0 6 0"/>',
  두물머리: '<path d="M18 27V17M18 21l-4-4M18 20l4-4M11 18q-5-1-4-6 0-4 4-4 1-5 7-5t7 5q4 0 4 4 1 5-4 6-7 2-14 0zM6 27h24M37 25h19l-3 3.500H40zM47 25V9M47 10l-8 11h8M39 21l1 0"/><path d="M3 31q3-3 6 0t6 0 6 0 6 0 6 0 6 0 6 0 6 0 6 0"/>',
  광한루: '<path d="M14 13q7-.5 9-6h18q2 5.500 9 6zM18 13v7M27 13v7M37 13v7M46 13v7M14 20h36M16 17h32M6 30v-3q26-8 52 0v3M12 30a4 4 0 0 1 8 0M23 30a4 4 0 0 1 8 0M33 30a4 4 0 0 1 8 0M44 30a4 4 0 0 1 8 0M20 20v3.300M44 20v3.300"/><path d="M4 30h56"/>',
  성곽: '<path d="M21 9q5-.5 7-5h8q2 4.500 7 5zM24 9v6M40 9v6M32 9v6M22 15h20M3 30q8-1 12-7l6-4v-4M61 30q-8-1-12-7l-6-4v-4M7 25.500v-3h3M13 21v-3h3M57 25.500v-3h-3M51 21v-3h-3M28 30v-4a4 4 0 0 1 8 0v4"/><path d="M4 30h56"/>',
  롤러코스터: '<path d="M4 27q5 0 8-9T21 6q6 0 8 10 2 11 9 11 9 0 9-9t-7-9-7 9q0 9 14 9h13M12 18v12M21 6v24M29 16v14M56 27v3M16 10v20M18 3.500l5 0v3h-5z"/><path d="M4 30h56"/>',
  항구: '<path d="M36 27V6M44 27V6M34 6H8M8 6l28-4 14 4H34M36 13h8M36 20h8M14 6v7M10 13h8v5h-8zM5 21h26l-3 6H8zM9 21v-3M22 21v-4h6v4"/><path d="M3 31q3-3 6 0t6 0 6 0 6 0 6 0 6 0 6 0 6 0 6 0"/>',
  소나무: '<path d="M16 27q-1-8 4-14M10 13q-5 0-4-4 1-3 5-3 2-4 8-3 6-1 7 3 4 0 4 4-1 3-5 3-8 1-15 0zM19 17q4 0 7-1M8 27h16M40 27a9 9 0 0 1 18 0M49 14.500V12M39 18l-2-2M59 18l2-2"/><path d="M3 31q3-3 6 0t6 0 6 0 6 0 6 0 6 0 6 0 6 0 6 0"/>',
  튤립: '<path d="M16 30V17M10 8l3 3 3-5 3 5 3-3v5q0 4-6 4t-6-4zM16 28q-6 0-7-6 6 0 7 6M32 30V14M26 5l3 3 3-5 3 5 3-3v5q0 4-6 4t-6-4zM32 27q6 0 7-6-6 0-7 6M48 30V17M42 8l3 3 3-5 3 5 3-3v5q0 4-6 4t-6-4zM48 28q6 0 7-6-6 0-7 6"/><path d="M4 30h56"/>',
  풍력바다: '<path d="M18 10v17M36 13v14M52 10v17M18 10v-8M18 10l7.0 4M18 10l-7.0 4M36 13v-7M36 13l6.1 3.5M36 13l-6.1 3.5M52 10v-8M52 10l7.0 4M52 10l-7.0 4"/><path d="M3 31q3-3 6 0t6 0 6 0 6 0 6 0 6 0 6 0 6 0 6 0"/>',
  등대: '<path d="M27 27l2-15h8l2 15M27.500 12h11M30 12V7h6v5M29 7q4-5 8 0zM28.500 17h9M27.700 22h10.600M41 8l8-3M41 10.500h8M25 8l-8-3M25 10.500h-8M20 27q2-3 6-3M40 24q4 0 6 3"/><path d="M3 31q3-3 6 0t6 0 6 0 6 0 6 0 6 0 6 0 6 0 6 0"/>',
  촉석루: '<path d="M15 11q7-.5 9-6h16q2 5.500 9 6zM19 11v8M28 11v8M36 11v8M45 11v8M15 19h34M17 15.500h30M10 27q1-6 5-8M54 27q-1-6-5-8M22 22l-2 5M32 21.500V25M42 22l2 5"/><path d="M3 31q3-3 6 0t6 0 6 0 6 0 6 0 6 0 6 0 6 0 6 0"/>',
  도자기: '<path d="M28 4h8M28.500 4q0 3-1.500 4-8 4-6 12 1 6 5 10h12q4-4 5-10 2-8-6-12-1.500-1-1.500-4M22 14h20M23.500 23.500h17M25 19l3-2.500 3 2.500 3-2.500 3 2.500 2.500-2M10 30v-7q-3-2-1-5h6q2 3-1 5v7M50 30v-7q-3-2-1-5h6q2 3-1 5v7"/><path d="M4 30h56"/>',
  기차: '<path d="M10 25V9h14v16M8 9h18M13 13h8v5h-8zM24 14h22q4 0 4 5v6H10M42 14V8M40 8h4M32 14v-3h4v3M50 25l5 0-4-4M41 4q2-3 5-1 3-2 5 1"/><circle cx="16" cy="27" r="3"/><circle cx="30" cy="27" r="3"/><circle cx="42" cy="27" r="3"/><path d="M4 30h56"/>',
  유람선: '<path d="M6 20h50l-5 7H13zM13 20v-5h34l3 5M19 15v-4h20l3 5M26 11V5h6v6M26 8h6M18 17.500h2M25 17.500h2M32 17.500h2M39 17.500h2"/><path d="M3 31q3-3 6 0t6 0 6 0 6 0 6 0 6 0 6 0 6 0 6 0"/>',
  자작나무: '<path d="M10 30V3M15 30V3M23 30V3M28 30V3M36 30V3M41 30V3M49 30V3M54 30V3M10 10h2.500M15 17h-2.500M10 23h2.500M23 8h2.500M28 14h-2.500M23 21h2.500M36 11h2.500M41 18h-2.500M36 25h2.500M49 7h2.500M54 14h-2.500M49 21h2.500M15 10l4-4M36 9l-4-4M54 9l4-4"/><path d="M4 30h56"/>',
  풍력산: '<path d="M3 30q12-13 24-8 12-9 34 8M14 11v12M32 9v11M50 13v9M14 11v-7M14 11l6.1 3.5M14 11l-6.1 3.5M32 9v-7M32 9l6.1 3.5M32 9l-6.1 3.5M50 13v-7M50 13l6.1 3.5M50 13l-6.1 3.5"/>',
  서핑: '<path d="M4 27q10 0 15-9Q25 6 38 6q10 0 13 8-7-4-12 0-5 5 2 13M24 17q5-7 12-7M22 23q3-4 6-5M52 27q-3-9 3-18 5 9 2 18M54.800 14v13"/><path d="M3 31q3-3 6 0t6 0 6 0 6 0 6 0 6 0 6 0 6 0 6 0"/>',
  가로수길: '<path d="M8 30V22M8 23L3 23 8 4l5 19zM20 30v-6M20 24h-4l4-14 4 14zM56 30V22M56 23h5L56 4l-5 19zM44 30v-6M44 24h4l-4-14-4 14zM28 30l3.500-12M36 30l-3.500-12M32 28v-2M32 23v-1.500"/><circle cx="32" cy="11" r="3"/><path d="M4 30h56"/>',
  케이블카: '<path d="M3 5l58 6M22 7v5M14 12h16v9H14zM14 16.500h16M22 12v4.500M47 9.700v3M42 12.700h10v6H42zM3 27l8-3 6 3M34 27l10-5 14 5"/><path d="M3 31q3-3 6 0t6 0 6 0 6 0 6 0 6 0 6 0 6 0 6 0"/>',
  폭포: '<path d="M5 30V9l6-2 4 2 5-2 4 2v21M59 30V9l-6-2-4 2-5-2-4 2v21M24 9q8-3 16 0M28 9v15M32 9v18M36 9v15M11 7v12M17 9v9M47 9v12M53 7v10M22 30q3-4 6-1 4-3 8 0 3-3 6 1"/><path d="M4 30h56"/>',
  바람개비: '<path d="M14 14V30M14 14L14.0 6.0L18.8 9.2zM14 14L22.0 14.0L18.8 18.8zM14 14L14.0 22.0L9.2 18.8zM14 14L6.0 14.0L9.2 9.2z"/><path d="M34 10V30M34 10L34.0 3.0L38.2 5.8zM34 10L41.0 10.0L38.2 14.2zM34 10L34.0 17.0L29.8 14.2zM34 10L27.0 10.0L29.8 5.8z"/><path d="M52 15V30M52 15L52.0 8.0L56.2 10.8zM52 15L59.0 15.0L56.2 19.2zM52 15L52.0 22.0L47.8 19.2zM52 15L45.0 15.0L47.8 10.8z"/><path d="M4 30h56"/>',
  한우: '<path d="M14 13h26q3 0 5-3l1-3 3 2h4l3-2v4l2 6q0 3-4 3h-4l-5 3v7h-4v-6H22v6h-4v-7q-4-2-4-10zM14 14q-5 1-5 9M52 9l-1-4M48 9l-2-4M26 13q0 5 4 5t4-5"/><circle cx="51.5" cy="13" r="0.6"/><path d="M4 30h56"/>',
  스키점프: '<path d="M10 30V7h7v23M8 7h11M10 4h5v3M17 9q8 2 13 11 4 7 14 8l17 2M10 14h7M10 21h7M22 12v18M27 17v13M38 15.500l12-4.500M40 17.500l12-4.500M44 14l5-6.500"/><circle cx="51" cy="5.5" r="1.4"/><path d="M4 30h56"/>',
  석탑: '<path d="M32 2v4M30 4h4M27 9l2-3h6l2 3zM28.500 9v2.500M35.500 9v2.500M24 14.500l3-3h10l3 3zM27 14.500V17M37 14.500V17M21 20l4-3h14l4 3zM25.500 20v3M38.500 20v3M18 26l5-3h18l5 3zM22 26v4M42 26v4M32 26v4M8 30q4-6 8 0M48 30q4-6 8 0"/><path d="M4 30h56"/>',
  냄비: '<path d="M12 14h40v9q0 6-7 6H19q-7 0-7-6zM12 17H7v4h5M52 17h5v4h-5M16 14q2-4 6-2 3-4 7-1 4-3 7 0 4-2 6 1 4-1 6 2M24 7q-2-2 0-4M32 6q-2-2 0-4M40 7q-2-2 0-4M12 19h40"/><path d="M4 30h56"/>',
  동굴: '<path d="M4 30Q6 8 24 6q22-4 32 10 4 6 4 14M16 30q0-16 16-16t16 16M24 15.500l1.500 5 2-6M34 14l1.500 6 2.500-5M28 30l2-8M36 30l-2-8M27 27h10M29 24.500h6"/><path d="M4 30h56"/>',
  강산: '<path d="M3 21l12-13 8 8 9-11 13 14 6-6 10 8M12 11.500l3 2 2-2M29 9l3 2.500 3-2.500M22 25h15l-2.500 3.500H25zM30 25v-7l5 5"/><path d="M3 31q3-3 6 0t6 0 6 0 6 0 6 0 6 0 6 0 6 0 6 0"/>',
  돌하르방: '<path d="M24 11q0-7 8-7t8 7M21 11h22M24 11v7q-4 2-4 7v5h24v-5q0-5-4-7v-7M31 14.500v2.500h2.500M28 19h8M22 24h8M42 27h-8"/><circle cx="28.3" cy="14.3" r="1.3"/><circle cx="36.5" cy="14.3" r="1.3"/><path d="M3 30q3-7 9-7M52 23q6 0 9 7"/><path d="M4 30h56"/>',
  나선전망대: '<path d="M20 30l2-22M44 30L42 8M20 8h24M20 8q12-6 24 0M21.500 12q10 5 21 0M21 17.500q11 5 22 0M20.500 23q11 5 23 0M42.500 12L21 17.500M43 17.500L20.500 23M43.500 23L22 28M8 30v-5M8 25q-4-2-2-6 1-3 2-4 1 1 2 4 2 4-2 6M55 30v-5M55 25q-4-2-2-6 1-3 2-4 1 1 2 4 2 4-2 6"/><path d="M4 30h56"/>',
  만화: '<path d="M32 9v20M32 9Q22 4 8 7v20q14-3 24 2 10-5 24-2V7Q42 4 32 9M13 11h6v5h-6zM22 11.500l5 1v5l-5-1zM13 20l14 2M37 13q0-3 7-3.500t7 3-6 4l-3 3v-2.700q-5-.3-5-3.800M37 23l14-2"/><path d="M4 30h56"/>',
  전망탑: '<path d="M30 30V14M34 30V14M22 14h20l-3-6H25zM22 14q10 4 20 0M27 8q5-4 10 0M32 6V1.500M4 30q10-1 16-6 12-6 24 0 6 5 16 6M30 20h4M30 25h4"/>',
  트램: '<path d="M14 11h36q3 0 3 3v12H11V14q0-3 3-3zM11 20h42M16 14h7v6h-7zM28 14h8v6h-8zM41 14h7v6h-7zM32 11l-5-5 6-3M4 3h56M14 23h2M48 23h2"/><circle cx="20" cy="27.5" r="2.3"/><circle cx="44" cy="27.5" r="2.3"/><path d="M4 30h56"/>',
  게르: '<path d="M14 19q8-9 18-10 10 1 18 10M14 19v11M50 19v11M14 19h36M29 9V6.500h6V9M28 30v-7h8v7M14 23h14M36 23h14M20 19v4M44 19v4M3 22q5-4 8-1M53 21q4-3 8 1"/><circle cx="54" cy="8" r="3"/><path d="M4 30h56"/>',
  빙하: '<path d="M3 27V15l4-3 3 2 4-5 4 3 4-5 4 4 5-3 4 5 4-4 4 5 3-2 1 5v10M10 14v6M18 12v9M26 11v7M35 13v8M43 14v6M50 27q1-3 4-3t4 3M5 8l5-4 4 2"/><path d="M3 31q3-3 6 0t6 0 6 0 6 0 6 0 6 0 6 0 6 0 6 0"/>',
  마추픽추: '<path d="M24 14.500L35 2.500l5 7 3-1 7 9.500M35 2.500l1 6M3 30v-4h9v-4h9v-4h26v4h7v4h7v4M12 26h42M21 22h26M26 18v-3.500l3-2.500 3 2.500V18M37 18v-3h5v3"/><path d="M4 30h56"/>',
  마터호른: '<path d="M3 30l12-10 6 3L33 3l4 6 3 0 6 13 5-3 10 11M27 13l5 2 2-3 4 3M33 3l-2 8M6 30v-4l4-3 4 3v4M50 27l4-3 4 3v3"/><path d="M4 30h56"/>',
  빈관람차: '<circle cx="32" cy="14" r="11.5"/><path d="M32 2.500v23M20.500 14h23M23.900 5.900l16.200 16.200M40.100 5.900L23.900 22.100M32 14l-7 16M32 14l7 16M30 1h4v3h-4zM18.500 12.500h4v3h-4zM41.500 12.500h4v3h-4zM7 30v-9l4-4 4 4v9M50 30V20h7v10M53.500 20v-5"/><path d="M4 30h56"/>',
  부다페스트: '<path d="M26 14q0-7 6-8 6 1 6 8M32 6V1.500M24 14h16v5M24 14v5M6 27v-8h52v8M12 19v-7l1.500-4 1.500 4v7M49 19v-7l1.500-4 1.500 4v7M20 19v-4l1-3 1 3M42 19v-4l1-3 1 3M11 23v4M16 23v4M21 23v4M43 23v4M48 23v4M53 23v4M28 27v-5q4-4 8 0v5"/><path d="M3 31q3-3 6 0t6 0 6 0 6 0 6 0 6 0 6 0 6 0 6 0"/>',
  카를교: '<path d="M3 17h40M3 20h40M5 27a5 5 0 0 1 10 0M18 27a5 5 0 0 1 10 0M31 27a5 5 0 0 1 10 0M45 27V11h11v16M43 11h15L52.500 3h-4zM47.500 27v-6a3 3 0 0 1 6 0v6M49 14h3M10 17v-4M23 17v-4M36 17v-4"/><circle cx="10" cy="11.5" r="1.3"/><circle cx="23" cy="11.5" r="1.3"/><circle cx="36" cy="11.5" r="1.3"/><path d="M3 31q3-3 6 0t6 0 6 0 6 0 6 0 6 0 6 0 6 0 6 0"/>',
  브란덴부르크: '<path d="M12 13h40v4H12zM18 13v-3h28v3M14 17v13M18 17v13M23 17v13M27 17v13M37 17v13M41 17v13M46 17v13M50 17v13M27 10V7h10v3M29 7l-2-3M32 7V3M35 7l2-3M6 30v-8h8M50 22h8v8"/><path d="M4 30h56"/>',
  우유니: '<path d="M3 21h58M8 21l8-7 7 4 10-9 9 8 6-4 8 8M33 9l2 4M12 26l5-3 6 1 3 3-4 3h-6zM26 27h10M36 27l4-3 6 0 5 3-4 3h-7zM51 27h8M3 27h9"/><circle cx="52" cy="6" r="3"/>',
  거북: '<path d="M14 23q3-13 17-13t17 13zM14 23h36q5 0 7-4 1-4-2-5-4 0-6 6M18 23l-3 7h6l2-7M41 23l2 7h5l-2-7M14 23l-5 2M24 12.500l3 5M38 12.500l-3 5M27 17.500h8M27 17.500L23 23M35 17.500L39 23"/><circle cx="54.5" cy="16.7" r="0.6"/><path d="M4 30h56"/>',
  모아이: '<path d="M9 30V18l1-4h9l1 4v2l2 5-3 1V30M9 18h11M13 22h3M14 29h4"/><path d="M25 30V12l1-4h9l1 4v2l2 5-3 1V30M25 12h11M29 16h3M30 23h4"/><path d="M43 30V16l1-4h9l1 4v2l2 5-3 1V30M43 16h11M47 20h3M48 27h4"/><path d="M4 30h56"/>',
  예수상: '<path d="M10 10q12-1.500 19-1.500M54 10q-12-1.500-19-1.500M10 10v2.500q12 0 18 1.500M54 10v2.500q-12 0-18 1.500M28 14l-.500 9h9L36 14M32 14v9M3 30q14 0 22-7h14q8 7 22 7"/><circle cx="32" cy="5.5" r="2.7"/>',
  치첸이트사: '<path d="M6 30h52M9 30v-4h46v4M14 26v-4h36v4M19 22v-4h26v4M24 18v-4h16v4M27 14V8h10v6M25.500 8h13M31 14v-3h2v3M29 14l-2 16M35 14l2 16"/><circle cx="53" cy="8" r="3"/>',
  CN타워: '<path d="M30.500 30l1-13M34.500 30l-1-13M27 17l-1-3.500h13L38 17zM29 13.500q3.500-3 7 0M32.500 12V2M31 7h3M42 30v-4q7-7 14 0v4M42 26h14M6 30V16h7v14M16 30V20h7v10M9 20h1M9 24h1M19 24h1"/><path d="M4 30h56"/>',
  성바울성당: '<path d="M14 30V19h36v11M18 19v-7h28v7M23 12l9-8 9 8M32 4V1.500M20 30v-8M26 30v-8M38 30v-8M44 30v-8M29.500 30v-5a2.500 2.500 0 0 1 5 0v5M24 19v-7M40 19v-7M30 17v-2a2 2 0 0 1 4 0v2M12 19h40"/><path d="M4 30h56"/>',
  판다: '<circle cx="32" cy="14" r="9.5"/><circle cx="23.5" cy="6" r="3"/><circle cx="40.5" cy="6" r="3"/><path d="M26.500 14q1-3 3-2t0 4-3-2M37.500 14q-1-3-3-2t0 4 3-2M30.500 18.500q1.500 1.500 3 0M22 30q0-5 4-7.500M42 30q0-5-4-7.500M52 30V4M52 11q4-1 6-4M52 18q-4-1-6-4M12 30V6M12 14q-4-1-6-4M12 21q4-1 6-4"/><path d="M4 30h56"/>'
};
/** 지역 → 풍경 (위에서부터 처음 맞는 것, 여러 개면 그중 무작위) */
const SCENE_RULES = [
  [/^경기 광주/, ['성곽']], [/^부산/, ['광안대교']], [/^대구/, ['대구타워']], [/^인천/, ['인천대교']], [/^광주/, ['무등산']], [/^대전/, ['한빛탑']], [/^울산/, ['고래']], [/^세종/, ['이응다리']], [/^(제주|서귀포)/, ['돌하르방', '야자수']],
  [/^(수원|경기$)/, ['수원화성']], [/^화성/, ['공룡']], [/^남해/, ['독일마을']], [/^천안/, ['겨레의탑']], [/^속초/, ['울산바위']], [/^양평/, ['두물머리']], [/^남원/, ['광한루']], [/^(오산|공주|성남|충남$)/, ['성곽']], [/^용인/, ['롤러코스터']], [/^평택/, ['항구']], [/^강릉/, ['소나무']], [/^(고양|양주)/, ['튤립']], [/^안산/, ['풍력바다']], [/^(시흥|고성)/, ['등대']],
  [/^진주/, ['촉석루']], [/^(이천|여주)/, ['도자기']], [/^의왕/, ['기차']], [/^김포/, ['유람선']], [/^인제/, ['자작나무']], [/^태백/, ['풍력산']], [/^양양/, ['서핑']], [/^가평/, ['가로수길']], [/^춘천/, ['케이블카']], [/^연천/, ['폭포']], [/^파주/, ['바람개비']], [/^횡성/, ['한우']], [/^평창/, ['스키점프']], [/^충주/, ['석탑']], [/^의정부/, ['냄비']], [/^광명/, ['동굴']], [/^(남양주|홍천)/, ['강산']], [/^안양/, ['나선전망대']], [/^부천/, ['만화']], [/^구리/, ['전망탑']], [/^동두천/, ['산']],
  [/^전북$/, ['한옥']], [/^경북$/, ['첨성대']], [/^(경남|전남)$/, ['바다']],
  [/산토리니/, ['산토리니']], [/^그리스 아테네/, ['파르테논']], [/^그리스/, ['산토리니', '파르테논']], [/베네치아|베니스/, ['곤돌라']], [/피렌체/, ['피렌체두오모']], [/^이탈리아 피사/, ['피사']], [/^일본 (도쿄|동경)/, ['도쿄타워']], [/^일본 교토/, ['도리이']], [/홍콩/, ['정크선']], [/마카오/, ['성바울성당']], [/두바이|아랍에미리트/, ['두바이']], [/^베트남$|하노이|하롱|할롱/, ['할롱베이']], [/^인도네시아/, ['발리사원']], [/^캄보디아/, ['앙코르와트']],
  [/^포르투갈/, ['트램']], [/^몽골/, ['게르']], [/^아르헨티나/, ['빙하']], [/^페루/, ['마추픽추']], [/^스위스/, ['마터호른']], [/^오스트리아/, ['빈관람차']], [/^헝가리/, ['부다페스트']], [/^체코/, ['카를교']], [/^독일$|베를린/, ['브란덴부르크']], [/^볼리비아/, ['우유니']], [/^에콰도르/, ['거북']], [/^칠레/, ['모아이']], [/^브라질/, ['예수상']], [/^멕시코/, ['치첸이트사']], [/^캐나다$|토론토/, ['CN타워']], [/^중국 (청두|성도)/, ['판다']], [/^프랑스 니스/, ['바다']],
  [/로스앤젤레스|로스엔젤레스|로스앤젤러스|^미국 LA/, ['LA야자수']], [/샌프란시스코/, ['금문교']], [/라스베이거스|라스베가스|시카고|시애틀/, ['도시']], [/^미국 (?!하와이|호놀룰루|괌|사이판)|^미국$/, ['자유의여신상']], [/하와이|호놀룰루/, ['야자수']],
  [/베네치아|이탈리아|바티칸/, ['콜로세움']], [/^호주|^뉴질랜드/, ['오페라하우스']], [/^태국 (?!푸켓|푸껫|코사무이|끄라비)|^태국$|캄보디아|라오스|미얀마/, ['태국사원']], [/상하이|상해|홍콩|마카오|선전|광저우|두바이|아랍에미리트/, ['도시']], [/^중국/, ['만리장성']], [/싱가포르/, ['마리나베이']],
  [/스페인/, ['사그라다']], [/^인도( |$)/, ['타지마할']], [/튀르키예|터키/, ['열기구']], [/네덜란드/, ['풍차']], [/독일|체코|오스트리아|헝가리|폴란드/, ['유럽성']],
  [/이집트/, ['피라미드']], [/프랑스/, ['에펠탑']], [/영국/, ['빅벤']], [/대만/, ['타이베이']], [/삿포로|오타루|홋카이도|하코다테|후라노|노보리베츠|아사히카와/, ['눈마을']],
  [/오키나와|나하|태국|베트남|필리핀|괌|하와이|사이판|인도네시아|말레이시아|싱가포르|몰디브/, ['야자수']], [/일본 (오사카|교토|나라|고베|히메지|나고야|구마모토)/, ['오사카성']], [/일본/, ['후지산']], [/스위스|네팔|캐나다|노르웨이/, ['산']],
  [/^서울/, ['경복궁', '남산타워']], [/^경주/, ['첨성대']], [/^(전주|안동|공주|부여)/, ['한옥']], [/^(제주|서귀포)/, ['야자수', '바다']],
  [/^(부산|인천|울산|강릉|속초|동해|삼척|양양|고성|포항|영덕|울진|울릉|여수|순천|목포|완도|진도|통영|거제|남해|사천|창원|태안|보령|서산|당진|군산|부안|강화|옹진)/, ['바다']],
  [/^(평창|정선|태백|인제|홍천|춘천|영월|횡성|화천|양구|가평|양평|무주|진안|장수|구례|산청|함양|거창|제천|단양|보은|괴산|강원|충북)/, ['산']]];
/** 시군 칸이 없는 해외 가게: 주소에 적힌 도시 */
const CITY_IN = [[/成都/, '청두'], [/Chicago/i, '시카고'], [/New York/i, '뉴욕'], [/Barcelona/i, '바르셀로나'], [/ Nice\b/, '니스'], [/東京|Tokyo/i, '도쿄']];
/** 담은 장소 하나 → 지역 이름 ('속초', '서울', '일본 도쿄'). 모르면 '' */
function placeOf(s) {
  const r = rowOfStop(s); if (r && abroad(r)) return [r.나라, r.시군 || (CITY_IN.find(([re]) => re.test(r.주소 || '')) || [])[1]].filter(Boolean).join(' ');
  const a = String(s.addr || (r && r.주소) || s.area || '').trim(), sido = sidoOf({ 주소: a }); if (!sido) return '';
  const g = (a.split(/\s+/)[1] || '').match(/^([가-힣]{2,})[시군]$/);
  return g ? (g[1] === '광주' ? '경기 광주' : g[1]) : sido;   // 경기도 광주 ≠ 광주광역시
}
const SCENE_NAME = { 바다: '여수', 산: '정선', 에펠탑: '파리', 경복궁: '서울', 남산타워: '서울', 후지산: '일본', 피라미드: '이집트', 야자수: '제주', 빅벤: '런던', 첨성대: '경주', 한옥: '전주', 도시: '도시', 오사카성: '오사카', 눈마을: '삿포로', 타이베이: '대만', LA야자수: '로스앤젤레스', 자유의여신상: '뉴욕', 금문교: '샌프란시스코', 콜로세움: '로마', 오페라하우스: '시드니', 태국사원: '방콕', 만리장성: '베이징', 마리나베이: '싱가포르', 사그라다: '바르셀로나', 타지마할: '인도', 열기구: '튀르키예', 풍차: '네덜란드', 유럽성: '독일',
  광안대교: '부산', 대구타워: '대구', 인천대교: '인천', 무등산: '광주', 한빛탑: '대전', 고래: '울산', 이응다리: '세종', 곤돌라: '베네치아', 산토리니: '산토리니', 파르테논: '아테네', 피렌체두오모: '피렌체', 피사: '피사', 도쿄타워: '도쿄', 도리이: '교토', 정크선: '홍콩', 두바이: '두바이', 할롱베이: '하노이', 발리사원: '발리', 앙코르와트: '씨엠립', 수원화성: '수원', 공룡: '화성', 독일마을: '남해', 겨레의탑: '천안', 울산바위: '속초', 두물머리: '양평', 광한루: '남원', 성곽: '공주', 롤러코스터: '용인', 항구: '평택', 소나무: '강릉', 튤립: '고양', 풍력바다: '안산', 등대: '시흥', 촉석루: '진주', 도자기: '이천', 기차: '의왕', 유람선: '김포', 자작나무: '인제', 풍력산: '태백', 서핑: '양양', 가로수길: '가평', 케이블카: '춘천', 폭포: '연천', 바람개비: '파주', 한우: '횡성', 스키점프: '평창', 석탑: '충주', 냄비: '의정부', 동굴: '광명', 강산: '홍천', 돌하르방: '제주', 나선전망대: '안양', 만화: '부천', 전망탑: '구리', 트램: '리스본', 게르: '몽골', 빙하: '아르헨티나', 마추픽추: '페루', 마터호른: '스위스', 빈관람차: '빈', 부다페스트: '부다페스트', 카를교: '프라하', 브란덴부르크: '베를린', 우유니: '볼리비아', 거북: '에콰도르', 모아이: '칠레', 예수상: '브라질', 치첸이트사: '멕시코', CN타워: '토론토', 성바울성당: '마카오', 판다: '청두' };
let SCENE_LAST = '';
/** 이번에 갈 곳: 고른 일차(전체면 모두)에 담은 지역 중 하나. 담은 게 없으면 아무 데나. 방금 나온 것은 되도록 피함 */
function nextScene() {
  const d = draft(), at = [...new Set(d.stops.filter(s => !T.day || dayOf(s) === T.day).map(placeOf).filter(Boolean))];
  const all = at.length ? at.flatMap(name => ((SCENE_RULES.find(([re]) => re.test(name)) || [0, ['도시']])[1]).map(sc => [sc, name])) : Object.keys(TRIP_SCENES).filter(k => k !== '도시').map(k => [k, SCENE_NAME[k]]);
  const list = all.length > 1 ? all.filter(x => x.join() !== SCENE_LAST) : all, x = list[Math.floor(Math.random() * list.length)]; SCENE_LAST = x.join(); return x;
}
const LOGO = 'sq-btn bg-toss-blue text-white inline-flex items-center justify-center shrink-0';
/** 누르기·떼기를 이어 줌. down()은 눌림 동작을 틀고, up()은 뗀 뒤 동작. 톡 쳐도 눌림(hold ms)은 끝까지 */
function pressPlay(box, hold, down, up) {
  let run = null, t0 = 0; const play = list => { if (run) run.forEach(x => x.cancel()); run = list; };
  box.style.touchAction = 'manipulation';
  box.addEventListener('pointerdown', () => { if (calm()) return; t0 = performance.now(); play([]); play(down()); run.held = true; });
  const end = () => { if (!run || !run.held) return; const b = run; b.held = false; setTimeout(() => { if (run === b) { play([]); play(up()); } }, Math.max(0, hold - (performance.now() - t0))); };
  ['pointerup', 'pointercancel', 'pointerleave'].forEach(e => box.addEventListener(e, end));
}
/** 맛집 발자국: 네모는 그대로, 발자국만 쑥 눌렸다 말랑하게 */
function pawLogo(title) {
  const m = ic('pets-f', 'text-[23px]'), box = h('span', LOGO, m, { role: 'img', 'aria-label': title }); box.style.overflow = 'hidden';
  pressPlay(box, 110, () => [m.animate([{ transform: 'none' }, { transform: 'scale(0.74, 0.62)' }], { duration: 110, easing: 'ease-out', fill: 'forwards' })],
    () => [m.animate(['scale(0.74, 0.62)', 'scale(1.06, 1.2)', 'scale(1.1, 0.9)', 'scale(0.95, 1.06)', 'scale(1.02, 0.98)', 'none'].map(transform => ({ transform, easing: 'ease-in-out' })), 620)]);
  let n = 0, last = 0;   // 7번 연타하면 왕발자국 (바보)
  box.addEventListener('pointerup', () => { const now = performance.now(); n = now - last < 600 ? n + 1 : 1; last = now; if (n >= 7 && !calm()) { n = 0; bigPaw(box); } });
  return box;
}
/** 왕발자국 말랑이 (바보): 발가락 넷과 발바닥이 따로 눌리고, 끌면 늘어났다가 놓으면 출렁. 파란 네모도 젤리인데 발가락보다 조금 단단함. 바깥을 누르거나 뒤로 가면 작아져 제자리로 */
const PAW_BITS = [[170, -575], [355, -745], [605, -745], [790, -575], [480, -235]];
function bigPaw(from) {
  if (document.querySelector('.big-paw')) return;
  const stage = h('div', 'big-paw-box text-white'), back = h('div', 'big-paw', stage, { role: 'dialog', 'aria-modal': 'true', 'aria-label': '왕발자국. 바깥을 누르면 닫혀요' });
  stage.innerHTML = '<svg viewBox="0 -960 960 960" fill="currentColor" aria-hidden="true"><path class="big-paw-body"/>' + PAW_BITS.slice(0, 4).map(([x, y]) => `<circle cx="${x}" cy="${y}" r="92"/>`).join('') + '<path d="M266-75q-42 0-69-31.53-27-31.52-27-74.47 0-42 25.5-74.5T250-318q22-22 41-46.5t36-50.5q29-44 65-82t88-38q52 0 88.5 38t65.5 83q17 26 35.5 50t40.5 46q29 30 54.5 62.5T790-181q0 42.95-27 74.47Q736-75 694-75q-54 0-107-9t-107-9q-54 0-107 9t-107 9Z"/></svg>';
  const svg = stage.firstChild, skin = svg.firstChild, bits = [...svg.children].slice(1).map((el, i) => ({ el, c: PAW_BITS[i], v: [0, 0, 1, 1], s: [0, 0, 0, 0], to: [0, 0, 1, 1] }));   // v = 밀린 거리 x·y, 크기 x·y
  const rim = Array.from({ length: 36 }, (_, i) => { const a = i / 36 * 2 * Math.PI, f = n => Math.sign(n) * Math.pow(Math.abs(n), 0.52) * 667; return { c: [480 + f(Math.cos(a)), -480 + f(Math.sin(a))], v: [0, 0], s: [0, 0], to: [0, 0] }; });   // 파란 네모의 테두리 점들
  const touch = new Map(); let raf = 0, t0 = 0, open = true, at = performance.now();
  const near2 = (c, p) => Math.exp(-((c[0] - p.x) ** 2 + (c[1] - p.y) ** 2) / 200000);   // 손가락에 가까울수록 1
  const goal = () => { rim.forEach(b => {
    b.to = [0, 0]; const ux = (480 - b.c[0]) / 667, uy = (-480 - b.c[1]) / 667;
    touch.forEach(p => { const g = near2(b.c, p), k = p.i < 0 ? 1 : 0.45, pull = (0.1 + 0.9 * g) * k, dent = (64 * g - 12 * (1 - g)) * k;   // 누른 쪽은 들어가고 나머지는 살짝 부풂
      b.to[0] += rubber(p.dx, 210) * pull + ux * dent; b.to[1] += rubber(p.dy, 210) * pull + uy * dent; }); });
  bits.forEach((b, i) => {
    b.to = [0, 0, 1, 1];
    touch.forEach(p => {
      if (p.i < 0) { const g = 0.12 + 0.6 * near2(b.c, p); b.to[0] += rubber(p.dx, 210) * g; b.to[1] += rubber(p.dy, 210) * g; b.to[2] *= 1 - 0.05 * g; b.to[3] *= 1 - 0.08 * g; return; }   // 네모를 잡으면 발가락도 딸려 옴
      const me = i === p.i, d = Math.hypot(b.c[0] - bits[p.i].c[0], b.c[1] - bits[p.i].c[1]) || 1, near = me ? 1 : 0.28;
      b.to[0] += rubber(p.dx, 230) * near + (me ? 0 : (b.c[0] - bits[p.i].c[0]) / d * 16); b.to[1] += rubber(p.dy, 230) * near + (me ? 0 : (b.c[1] - bits[p.i].c[1]) / d * 16);   // 옆 젤리는 살짝 밀려남
      b.to[2] *= me ? 0.84 : 1.02; b.to[3] *= me ? 0.7 : 0.98; }); }); };
  const drawSkin = () => { const P = rim.map(b => [b.c[0] + b.v[0], b.c[1] + b.v[1]]), n = P.length, at = i => P[(i + n) % n], f = x => x.toFixed(1);
    skin.setAttribute('d', 'M' + P[0].map(f).join(' ') + P.map((p, i) => { const a = at(i - 1), b = at(i + 1), c = at(i + 2); return `C${f(p[0] + (b[0] - a[0]) / 6)} ${f(p[1] + (b[1] - a[1]) / 6)} ${f(b[0] - (c[0] - p[0]) / 6)} ${f(b[1] - (c[1] - p[1]) / 6)} ${f(b[0])} ${f(b[1])}`; }).join('') + 'Z'); };
  const draw = b => { const [x, y, sx, sy] = b.v, far = Math.hypot(x, y), st = 1 + far / 520, a = Math.atan2(y, x) * 180 / Math.PI, [cx, cy] = b.c;
    b.el.setAttribute('transform', `translate(${cx + x} ${cy + y}) rotate(${a}) scale(${st} ${1 / Math.sqrt(st)}) rotate(${-a}) scale(${sx} ${sy}) translate(${-cx} ${-cy})`); };
  const step = t => { const dt = Math.min(0.032, (t - t0) / 1000 || 0.016); t0 = t; let live = touch.size > 0;
    const move = (b, K, C) => { for (let j = 0; j < b.v.length; j++) { b.s[j] += ((b.to[j] - b.v[j]) * K - b.s[j] * C) * dt / 2; b.v[j] += b.s[j] * dt / 2; if (Math.abs(b.s[j]) > (j < 2 ? 1 : 0.004) || Math.abs(b.to[j] - b.v[j]) > (j < 2 ? 0.5 : 0.002)) live = true; } };
    for (let k = 0; k < 2; k++) { bits.forEach(b => move(b, 432, 11.4)); rim.forEach(b => move(b, 460, 15)); }   // 네모가 더 단단함: 빨리 돌아오고 덜 출렁
    bits.forEach(draw); drawSkin(); raf = live && back.isConnected ? requestAnimationFrame(step) : 0; };
  const wake = () => { goal(); if (!raf) { t0 = performance.now(); raf = requestAnimationFrame(step); } };
  const spot = e => { const r = svg.getBoundingClientRect(), k = 960 / r.width; return [(e.clientX - r.left) * k, (e.clientY - r.top) * k - 960]; };
  stage.addEventListener('pointerdown', e => { const [x, y] = spot(e); let i = 0, best = 1e9; PAW_BITS.forEach(([cx, cy], n) => { const d = Math.hypot(x - cx, y - cy) - (n === 4 ? 190 : 92); if (d < best) { best = d; i = n; } });
    if (best > 40) i = -1; try { stage.setPointerCapture(e.pointerId); } catch (x) { } touch.set(e.pointerId, { i, x, y, dx: 0, dy: 0 }); wake(); });
  stage.addEventListener('pointermove', e => { const p = touch.get(e.pointerId); if (!p) return; const [x, y] = spot(e); p.dx = x - p.x; p.dy = y - p.y; wake(); });
  ['pointerup', 'pointercancel'].forEach(k => stage.addEventListener(k, e => { if (touch.delete(e.pointerId)) wake(); }));
  const small = () => { const a = from.isConnected ? from.getBoundingClientRect() : null, b = stage.getBoundingClientRect(); return a && a.width ? `translate(${a.left + a.width / 2 - b.left - b.width / 2}px, ${a.top + a.height / 2 - b.top - b.height / 2}px) scale(${a.width / b.width})` : 'scale(0.1)'; };
  const layer = { close: how => { if (!open) return; open = false; touch.clear(); back.style.pointerEvents = 'none'; document.documentElement.style.overflow = ''; removeEventListener('keydown', esc);
    stage.animate([{ transform: 'none' }, { transform: small() }], { duration: 260, easing: 'cubic-bezier(0.5,0,0.7,0.4)', fill: 'forwards' }); back.classList.add('bye'); setTimeout(() => back.remove(), 270); dropLayer(layer, how); } };
  const esc = e => { if (e.key === 'Escape') { e.preventDefault(); layer.close(); } };
  back.addEventListener('click', e => { if (e.target === back && performance.now() - at > 700) layer.close(); });   // 연타하던 손가락에 바로 닫히지 않게
  addEventListener('keydown', esc); document.body.append(back); pushLayer(layer); document.documentElement.style.overflow = 'hidden';
  stage.animate([{ transform: small() }, { transform: 'none' }], { duration: 520, easing: 'cubic-bezier(0.34,1.45,0.64,1)' });
  bits.forEach((b, i) => { b.s[2] = -3.5; b.s[3] = 5 + i * 0.4; }); drawSkin(); setTimeout(wake, 260);   // 다 커지면서 한 번 출렁
}
/** 캐리어가 길의 p(0~1)만큼 갔을 때가 전체 시간의 어디쯤인지 */
function rollAt(p) { let a = 0, b = 1; for (let i = 0; i < 20; i++) { const m = (a + b) / 2; m * m * (3 - 2 * m) < p ? a = m : b = m; } return a; }
/** 띠에 보일 [풍경, 지역 이름] (바보). 여행 중이면 지금 갈 곳, 시작 전이면 고른 일차의 첫 장소. 다시 그려도 같은 그림.
    여행 중인데 지역을 모르면 지어내지 않고 이름을 비움, 시작 전에 담은 곳이 없으면 아무 데나 */
function goPlace(d) {
  const s = d.go ? d.stops.find(x => !d.go.done[x.uid]) || d.stops[d.stops.length - 1] : d.stops.find(x => (!T.day || dayOf(x) === T.day) && placeOf(x)), name = (s && placeOf(s)) || '', key = (d.go ? 'go ' : '') + name;
  if (!T.scene || T.sceneKey !== key) { T.sceneKey = key; const l = (SCENE_RULES.find(([re]) => name && re.test(name)) || [0, ['도시']])[1]; T.scene = !name && !d.go ? nextScene() : [l[Math.floor(Math.random() * l.length)], name]; }
  const r = s && rowOfStop(s); T.nation = !name ? '' : r && abroad(r) ? r.나라 : '대한민국';
  return T.scene;
}
/** 풍경 + 지역 이름 + 도착해 서 있는 캐리어. 가만히 있을 때의 모습이 곧 도착한 모습 */
function roadStrip(cls, [sc, name]) {
  const front = ic('luggage'), side = h('span', 'bag-side', ic('luggage-side')), bag = h('span', 'road-bag', [front, side]), scene = h('span', 'road-scene'), el = h('span', 'road bg-toss-blue text-white ' + cls, null, { 'aria-hidden': 'true' });
  const words = h('span', 'road-name'), show = ([sc, full]) => {
    const name = full.split(' ').slice(full.includes(' ') ? 1 : 0).join(' ');   // 나라는 띠 위쪽에 있으니 지역만 (바보)
    scene.innerHTML = `<svg viewBox="0 0 64 36" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${TRIP_SCENES[sc]}</svg>`;
    const put = t => words.replaceChildren(...[...t].map(c => h('span', '', c === ' ' ? '\u00a0' : c))), len = () => words.lastChild ? words.lastChild.offsetLeft + words.lastChild.offsetWidth - words.firstChild.offsetLeft : 0, over = () => len() > words.clientWidth;
    const fit = () => { if (over()) el.classList.add('long'); if (over() && name.includes(' ')) put(name.split(' ').pop()); if (over()) words.style.fontSize = Math.max(10, Math.floor(parseFloat(getComputedStyle(words).fontSize) * words.clientWidth / len())) + 'px'; };   // 긴 이름: 풍경을 조금 줄이고 → 마지막 말만 → 글자를 줄임
    el.classList.remove('long');
    words.style.fontSize = ''; put(name); words.isConnected ? fit() : Promise.resolve().then(fit); };
  show([sc, name]);
  el.append(scene, words, bag);
  return Object.assign(el, { p: { front, side, bag, scene, words, show } });
}
/** 캐리어가 왼쪽에서 굴러와 도착. again = 이미 서 있던 캐리어가 오른쪽으로 나갔다가 다시 옴 */
function rollIn(el, again) {
  const { front, side, bag, scene, words } = el.p, D = again ? 380 : 0, ms = D + 1650, at = t => t / ms, X = bag.offsetLeft, off = el.clientWidth - X + 8, LEAN = 'rotate(32deg)', flat = 'scaleX(0)', z = 'translateY(8px)';
  const pre = again ? [{ transform: 'none', easing: 'ease-in' }, { transform: `translateX(${off}px)`, offset: at(D) }] : [];
  return [bag.animate([...pre, { transform: `translateX(${-X - 44}px)`, offset: at(D), easing: 'cubic-bezier(0.36,0,0.64,1)' }, { transform: 'none', offset: at(D + 1150) }, { transform: 'none' }], ms),
    scene.animate([...(again ? [{ transform: 'none', opacity: 1 }, { transform: 'none', opacity: 0, offset: at(220) }] : []), { transform: 'translateX(124px)', opacity: again ? 0 : 1, offset: at(D) }, { transform: 'translateX(124px)', opacity: 1, offset: at(D + 60), easing: 'cubic-bezier(0.3,0.1,0.25,1)' }, { transform: 'none', opacity: 1, offset: at(D + 1050) }, { transform: 'none', opacity: 1 }], ms),
    side.animate([{ transform: LEAN, opacity: 1 }, { transform: LEAN, opacity: 1, offset: at(D + 1080), easing: 'ease-in' }, { transform: 'rotate(-4deg)', opacity: 1, offset: at(D + 1220) }, { transform: 'none', opacity: 1, offset: at(D + 1290) }, { transform: flat, opacity: 1, offset: at(D + 1380) }, { transform: flat, opacity: 1 }], ms),
    front.animate([{ transform: flat }, { transform: flat, offset: at(D + 1330), easing: 'cubic-bezier(0.34,1.5,0.64,1)' }, { transform: 'none', offset: at(D + 1560) }, { transform: 'none' }], ms),
    ...[...words.children].map(c => { const t = D + 1150 * rollAt(Math.min(0.99, (words.offsetLeft + c.offsetLeft + c.offsetWidth + 44) / (X + 44)));
      return c.animate([...(again ? [{ transform: 'none', opacity: 1 }, { transform: 'none', opacity: 0, offset: at(220) }] : []), { transform: z, opacity: 0, offset: at(again ? 221 : 0) }, { transform: z, opacity: 0, offset: at(t), easing: 'cubic-bezier(0.34,1.5,0.64,1)' }, { transform: 'none', opacity: 1, offset: at(t + 200) }, { transform: 'none', opacity: 1 }], ms); })];
}
/** 시작 전: 왼쪽에 서 있던 캐리어가 여행지까지 다녀옴 */
function rollTrip(el) {
  const { front, side, bag, scene, words } = el.p, ms = 3000, at = t => t / ms, X = scene.offsetLeft - bag.offsetWidth - 8 - bag.offsetLeft, LEAN = 'rotate(32deg)', flat = 'scaleX(0)', z = 'translateY(8px)', go = `translateX(${X}px)`, dim = getComputedStyle(scene).opacity;
  return [bag.animate([{ transform: 'none', easing: 'cubic-bezier(0.36,0,0.64,1)' }, { transform: go, offset: at(1100) }, { transform: go, offset: at(2500), easing: 'cubic-bezier(0.22,1,0.36,1)' }, { transform: 'none' }], ms),
    scene.animate([{ opacity: dim }, { opacity: 1, offset: at(900) }, { opacity: 1, offset: at(2500) }, { opacity: dim }], ms),
    side.animate([{ transform: LEAN, opacity: 1 }, { transform: LEAN, opacity: 1, offset: at(1030), easing: 'ease-in' }, { transform: 'rotate(-4deg)', opacity: 1, offset: at(1170) }, { transform: 'none', opacity: 1, offset: at(1240) }, { transform: flat, opacity: 1, offset: at(1330) }, { transform: flat, opacity: 1 }], ms),
    front.animate([{ transform: flat }, { transform: flat, offset: at(1280), easing: 'cubic-bezier(0.34,1.5,0.64,1)' }, { transform: 'none', offset: at(1510) }, { transform: 'none' }], ms),
    ...[...words.children].map(c => { const t = 1100 * rollAt(Math.min(0.99, (words.offsetLeft + c.offsetLeft + c.offsetWidth - bag.offsetLeft) / X));
      return c.animate([{ transform: z, opacity: 0 }, { transform: z, opacity: 0, offset: at(t), easing: 'cubic-bezier(0.34,1.5,0.64,1)' }, { transform: 'none', opacity: 1, offset: at(t + 200) }, { transform: 'none', opacity: 1, offset: at(2430) }, { transform: 'none', opacity: 0, offset: at(2560) }, { transform: 'none', opacity: 0 }], ms); })];
}
/** 여행 화면 맨 위 (바보): 아이콘 줄과 여행 이름 줄을 하나로. 왼쪽 띠 = 여행 이름(누르면 내 여행 목록) + 캐리어·풍경, 오른쪽 = 지도·설정·새 여행 */
function tripTop(d) {
  const pl = goPlace(d), el = roadStrip('road-top' + (d.go ? '' : ' wait'), pl), { front, side, scene, bag, words, show } = el.p;
  pressPlay(el, 230, () => { const o = { duration: 230, easing: 'ease-out', fill: 'forwards' }; return [
    front.animate([{ transform: 'none' }, { transform: 'scaleX(0)', offset: 0.35 }, { transform: 'scaleX(0)' }], o),
    side.animate([{ transform: 'scaleX(0)', opacity: 1 }, { transform: 'scaleX(0)', opacity: 1, offset: 0.15 }, { transform: 'none', opacity: 1, offset: 0.55 }, { transform: 'rotate(32deg)', opacity: 1 }], o)]; },
  () => { if (d.go) return rollIn(el, true); show(T.scene = nextScene()); return rollTrip(el); });
  if (d.go && departing()) [scene, bag, words].forEach(x => x.animate([{ opacity: 0 }, { opacity: 1 }], 300));
  const title = T.nation || d.name || '새 여행';   // 위 = 나라, 아래 = 지역 (바보). 나라를 모르면 여행 이름
  const name = btn('trip-name text-white' + (d.go ? ' on' : ''), [h('h1', 'text-[22px] font-bold truncate', title), ic('expand_more', 'text-[20px] shrink-0')], tripsSheet, { 'aria-label': title + ' · ' + (d.name || '새 여행') + ' · 내 여행 목록' });
  return h('div', 'trip-top', [h('div', 'trip-band', [el, name, d.go ? h('span', 'trip-on', [h('span', 'w-1.5 h-1.5 rounded-full bg-white animate-pulse'), h('span', '', '여행 중')]) : null].filter(Boolean)),
    h('div', 'trip-acts', [mapBtn(), setBtn(), btn('sq-btn bg-toss-blue-soft text-toss-bluet text-[12px] font-bold gap-1 whitespace-nowrap', [ic('add', 'text-[16px]'), h('span', '', '새 여행')], () => newTripSheet())])]);
}
const mapBtn = () => btn('sq-btn bg-toss-fill text-toss-body', ic('map', 'text-[20px]'), mapSheet, { 'aria-label': '기본 지도 바꾸기 (지금 ' + MAPS[mapPref()] + ')' });   // 아이콘만 (바보)
const setBtn = () => btn('sq-btn bg-toss-fill text-toss-body', ic('settings', 'text-[20px]'), settingsSheet, { 'aria-label': '설정' });
/** [여행 시작하기]를 방금 누름 */
const departing = () => Date.now() - (T.depart || 0) < 600 && !calm();
/** 여행 중 카드의 첫 가게 자리에 캐리어가 먼저 도착하고, 그다음 가게가 보임. 누르면 바로 넘어감 */
function departStrip(d) {
  const el = roadStrip('road-card', goPlace(d)), bye = () => { if (el._bye) return; el._bye = true; el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 220, fill: 'forwards' }); setTimeout(() => el.remove(), 220); };
  T.depart = 0; el.animate([{ opacity: 0 }, { opacity: 1 }], 200); el.addEventListener('click', bye); Promise.resolve().then(() => { if (el.isConnected) rollIn(el); }); setTimeout(bye, 2150);
  return el;
}
function topBar(title) {   // 맛집 화면 맨 위. 글자 없이 발자국만 (바보)
  return h('div', 'flex items-center justify-between gap-2', [pawLogo(title), h('div', 'flex items-center gap-1.5 shrink-0', [mapBtn(), setBtn()])]);
}
function drawHead(n) {
  const cr = $('lCult'), cx = cr ? cr.scrollLeft : 0;   // 음식 칩 줄은 밀어 둔 자리 그대로
  const near = L.scope === 'near' && S.here;
  const chips = activeChips();
  const title = !S.data.db ? '맛집 불러오는 중' : near ? `내 주변 맛집 ${n}곳` : L.region && chips.length === 1 ? `${regionName(L.region)} 맛집 ${n}곳` : chips.length ? `조건에 맞는 맛집 ${n}곳` : `전체 맛집 ${n}곳`;
  const total = pool().length;
  const head = h('header', 'bg-toss-card px-5 pt-5 pb-4 rounded-b-3xl flex flex-col gap-3.5', [
    topBar('맛집'),
    h('div', 'flex items-baseline justify-between gap-2', [rollKeep(h('h1', 'text-[23px] leading-snug font-bold text-toss-ink break-keep tabular-nums'), 'list', title),
      btn('text-[12px] font-bold text-toss-bluet shrink-0 inline-flex items-center gap-1 whitespace-nowrap', [ic('translate', 'text-[15px]'), h('span', '', L.nat ? '현지어 닫기' : '현지어')], () => { L.nat = !L.nat; L.natFlip = new Set(); drawList(); }, { 'aria-pressed': String(!!L.nat), 'aria-label': '해외 가게 현지어 메뉴 모두 ' + (L.nat ? '닫기' : '펼치기') })]),
    h('label', 'flex items-center gap-2.5 bg-toss-fill rounded-2xl px-4 min-h-12 cursor-text', [ic('search', 'text-[20px] text-toss-muted'),
      h('input', 'w-full bg-transparent border-0 p-0 text-[15px] text-toss-ink placeholder:text-toss-muted', null, { type: 'search', readonly: true, placeholder: '가게, 동네, 메뉴, 현지어(一蘭, 鮨) 검색', 'aria-label': '검색 열기', on: { focus: e => { e.target.blur(); openSearch(); }, click: openSearch } })]),
    seg([['near', '내 주변 보기', 'near_me'], ['all', L.region ? `${regionName(L.region)} ▾` : `전체 지역 (${total}) ▾`, 'public']], L.scope, v => v === 'near' ? goNear() : L.scope === 'all' ? regionSheet() : (L.scope = 'all', L.shown = PAGE, drawList())),
    h('div', 'grid grid-cols-4 gap-1.5', [
      quad('pets-f', '내 평점', L.mine, () => { L.mine = !L.mine; L.shown = PAGE; drawList(); }, true),
      quad('restaurant_menu', L.tags.length ? `메뉴 ${L.tags.length} ▾` : '메뉴 ▾', !!L.tags.length || L.src !== 'all', menuSheet),
      quad('sort', SORT_SHORT[L.sort] + ' ▾', L.sort !== 'rec' || !!L.open || L.fam, sortSheet),
      quad('local_parking', L.park === 'near' ? '공영 포함' : '주차', !!L.park, () => { L.park = !L.park ? true : L.park === true ? 'near' : false; L.shown = PAGE; drawList(); })   // 누를 때마다: 가게 주차 → 인근 공영 포함 → 끔
    ]),
    h('div', 'relative', [tabSlide(h('div', 'tabs chip-row-h flex items-center gap-1.5 overflow-x-auto no-scrollbar', CULTS.map(([v, t, i]) => {
      const on = L.cult === v;
      return btn('shrink-0 h-9 px-3 rounded-full text-[12px] inline-flex items-center gap-1 ' + (on ? 'tab-up relative text-toss-sel-ink font-bold' : 'bg-toss-fill text-toss-ink font-semibold'), [on ? tabTh('bg-toss-sel rounded-full') : null, ic(i, 'text-[15px]'), fixW(t)], () => { if (!on) tabPick('cult', CULTS.findIndex(c => c[0] === L.cult)); L.cult = v; L.shown = PAGE; drawList(); }, { 'aria-pressed': String(on) });
    }), { id: 'lCult', 'data-v': L.cult }), 'cult', CULTS.findIndex(c => c[0] === L.cult)), h('div', 'pointer-events-none absolute right-0 top-0 bottom-0 w-10 bg-gradient-to-l from-toss-card via-toss-card/85 to-transparent flex items-center justify-end pr-0.5', ic('chevron_right', 'text-[18px] text-toss-muted'), { 'aria-hidden': 'true' })]),
    chips.length ? h('div', 'flex items-center justify-between gap-2 pt-2 border-t border-toss-line', [
      h('div', 'flex items-center gap-1.5 overflow-x-auto no-scrollbar', [h('span', 'text-[11px] font-bold text-toss-muted shrink-0 mr-0.5', '적용됨')].concat(chips)),
      btn('shrink-0 text-[12px] font-semibold text-toss-muted whitespace-nowrap', '초기화', resetFilters)
    ]) : null
  ]);
  const h0 = $('lHead').offsetHeight;
  $('lHead').replaceWith(Object.assign(head, { id: 'lHead' })); growEl(head, h0, $('lList'));   // '적용됨' 줄이 생기고 없어질 때
  const w = $('lCult'), b = cx && w.querySelector('[aria-pressed=true]'); if (cx) w.scrollLeft = cx;
  if (b) { const l = b.offsetLeft - w.offsetLeft, e = l + b.offsetWidth - w.clientWidth; if (w.scrollLeft > l) w.scrollLeft = l; else if (w.scrollLeft < e) w.scrollLeft = e; }   // 고른 칩이 가려져 있으면 보이게만
}
function resetFilters() { Object.assign(L, { region: '', cult: '', tags: [], park: false, mine: false, sort: 'rec', src: 'all', shown: PAGE, open: null, unkOpen: false, fam: false }); drawList(); }

/* ───── 상태 화면 (Stitch v2_3) ───── */
function stateBox(kind, msg) {
  if (kind === 'load') return h('section', 'bg-toss-card rounded-3xl p-5 flex flex-col gap-3', [
    h('div', 'flex items-center gap-2 text-[13px] font-semibold text-toss-muted', [h('span', 'w-4 h-4 rounded-full border-2 border-toss-line border-t-toss-blue animate-spin inline-block'), h('span', '', msg || '맛집 목록을 불러오는 중...')]),
    h('div', 'flex items-center gap-3 animate-pulse', [h('div', 'w-11 h-11 rounded-2xl bg-toss-fill shrink-0'), h('div', 'flex-1 flex flex-col gap-2', [h('div', 'h-4 w-2/3 rounded-lg bg-toss-fill'), h('div', 'h-3 w-1/2 rounded-lg bg-toss-fill')])]),
    h('div', 'h-10 rounded-2xl bg-toss-fill animate-pulse')]);
  if (kind === 'closed') return h('section', 'bg-toss-card rounded-3xl p-6 flex flex-col items-center text-center gap-3', [   // Stitch v3 기능 화면 1: 영업 필터 빈 결과
    h('div', 'w-12 h-12 rounded-2xl bg-toss-fill text-toss-body flex items-center justify-center', ic('schedule', 'text-[24px]')),
    h('div', 'flex flex-col gap-1', [h('h2', 'text-[17px] font-bold text-toss-ink break-keep', `${openLabel(L.open).replace(/ 영업( 중)?$/, '')}에 영업 중인 가게가 없어요`.replace('지금에', '지금')), h('p', 'text-[13px] text-toss-muted break-keep', '영업시간이 확인된 가게 중 그 시각에 열려 있는 곳이 없어요.')]),
    h('div', 'grid grid-cols-2 gap-2 w-full pt-1', [btn('min-h-11 rounded-2xl bg-toss-fill text-toss-ink text-[14px] font-bold', '시간 바꾸기', sortSheet),
      btn('min-h-11 rounded-2xl bg-toss-blue text-white text-[14px] font-bold', '영업 필터 풀기', () => { L.open = null; L.shown = PAGE; drawList(); })])]);
  if (kind === 'empty') return h('section', 'bg-toss-card rounded-3xl p-6 flex flex-col items-center text-center gap-3', [
    h('div', 'w-12 h-12 rounded-2xl bg-toss-fill text-toss-muted flex items-center justify-center', ic('search_off', 'text-[26px]')),
    h('div', 'flex flex-col gap-1', [h('h2', 'text-[17px] font-bold text-toss-ink', '조건에 맞는 맛집이 없어요'), h('p', 'text-[13px] text-toss-muted', msg || '선택한 필터나 검색어를 바꾸면 더 많은 가게가 나와요.')]),
    btn('min-h-11 px-5 rounded-2xl bg-toss-blue-soft text-toss-bluet text-[14px] font-bold', '필터 초기화', () => { resetFilters(); if (S.view === 'search') { SQ.f = {}; drawSearch(); } })]);
  return h('section', 'bg-toss-card rounded-3xl p-6 flex flex-col items-center text-center gap-3', [
    h('div', 'w-12 h-12 rounded-2xl bg-toss-red-soft text-toss-red flex items-center justify-center', ic('wifi_off', 'text-[26px]')),
    h('div', 'flex flex-col gap-1', [h('h2', 'text-[17px] font-bold text-toss-ink', '데이터를 불러오지 못했어요'), h('p', 'text-[13px] text-toss-muted break-keep', msg || '네트워크 상태를 확인한 뒤 다시 시도해 주세요.')]),
    btn('min-h-11 px-6 rounded-2xl bg-toss-sel text-toss-sel-ink text-[14px] font-bold inline-flex items-center gap-1.5', [ic('refresh', 'text-[18px]'), h('span', '', '재시도')], () => loadAll(true))]);
}

let LSIG = '', FSIG = '';
/** 목록 끝 (Stitch 10차 6): 'N곳 중 M곳 보는 중' + 더 보기 / 다 보면 끝 표시 (한 쪽뿐이면 안 띄움) */
function moreBox(total, shown, page, more) {
  if (total <= page) return null;
  if (shown >= total) return h('p', 'py-3 text-[13px] font-semibold text-toss-muted inline-flex items-center justify-center gap-1.5 tabular-nums', [ic('check_circle', 'text-[16px] text-toss-bluet'), h('span', '', `${total}곳을 모두 봤어요`)]);
  return h('section', 'bg-toss-card rounded-3xl p-4 flex flex-col items-center gap-3', [h('p', 'text-[13px] font-semibold text-toss-muted tabular-nums', `${total}곳 중 ${shown}곳 보는 중`),
    btn('w-full min-h-12 rounded-2xl bg-toss-blue-soft text-toss-bluet text-[15px] font-bold inline-flex items-center justify-center gap-1', [h('span', '', '더 보기'), ic('expand_more', 'text-[18px]')], more)]);
}
function drawList() {
  if (S.view !== 'list') return;
  holdY(); const box = $('lList');
  if (!S.data.db) { LSIG = ''; drawHead(0); box.replaceChildren(S.err ? stateBox('err', S.err) : stateBox('load')); return; }
  let rows = listRows(), unk = [];
  if (L.open) { unk = rows.filter(r => openState(r, L.open.date, L.open.min) === 'unk'); if (unk.length) rows = rows.filter(r => !unk.includes(r)); }   // 영업시간 모르는 곳은 맨 아래 접힘 묶음
  ORD.list.skip = unk.length ? new Set(unk.map(keyOf)) : null;
  drawHead(rows.length);   // 헤더 숫자 = 영업 확인된 곳만 (정보 없는 곳은 아래 묶음에 따로)
  const hint = L.tripHint && !L.open ? h('div', 'bg-toss-blue-soft rounded-2xl px-4 py-3 flex items-center justify-between gap-2.5', [   // 여행에서 넘어왔을 때 (Stitch v3)
    h('p', 'text-[13px] font-semibold text-toss-ink break-keep leading-snug', `${+L.tripHint.date.slice(5, 7)}/${+L.tripHint.date.slice(8)}(${DAYS[new Date(L.tripHint.date + 'T12:00:00+09:00').getDay()]}) ${clock(L.tripHint.min)} 기준으로 영업 중인 곳만 볼까요?`),
    h('div', 'flex items-center gap-1 shrink-0', [btn('w-8 h-8 rounded-xl text-toss-muted inline-flex items-center justify-center', ic('close', 'text-[18px]'), () => { L.tripHint = null; drawList(); }, { 'aria-label': '안내 닫기' }),
    btn('shrink-0 h-8 px-3 rounded-xl bg-toss-blue text-white text-[12px] font-bold whitespace-nowrap', '보기', () => { const x = L.tripHint; L.open = { mode: x.date === today() ? 'today' : 'date', date: x.date, min: x.min }; L.tripHint = null; L.shown = PAGE; drawList(); })])]) : null;
  const note0 = L.locErr || L.locBusy ? locNotice() : S.src.db ? h('p', 'px-1 text-[12px] font-semibold text-toss-muted', S.src.db) : null;
  const note = hint || note0;
  if (note) { note.dataset.note = '1'; note.dataset.fl = 'note'; }
  const sig = [JSON.stringify(L, (k, v) => v instanceof Set ? [...v] : v), rows.length, unk.length, FX.got || 0, hint ? 1 : 0,
    rows.slice(0, L.shown).map(r => { const k = keyOf(r); return k + ':' + visitsOf(k).length + ':' + myRate(k) + ':' + (markOf(k) ? 1 : 0) + ':' + (tripHas(r) ? 1 : 0); }).join(',')].join('|');
  const fsig = JSON.stringify([L.scope, L.region, L.cult, L.tags, L.park, L.mine, L.sort, L.src, L.open, L.fam]), stag = FSIG && FSIG !== fsig && !calm();   // 거르는 조건을 바꿨을 때만 차례로 등장
  FSIG = fsig;
  if (sig === LSIG && box.firstElementChild && !hint) {   // 목록은 그대로 → 안내 줄('저장본 · 확인 중' 등)만
    const old = box.querySelector(':scope > [data-note]');
    if (note) old ? old.replaceWith(note) : box.prepend(note); else if (old) old.remove();
    return;
  }
  LSIG = sig;
  const unkBox = unk.length ? h('section', 'bg-toss-card rounded-3xl p-4 flex flex-col gap-2', [
    btn('w-full flex items-center justify-between text-[14px] font-bold text-toss-body px-1 py-1', [h('span', '', `영업시간 정보 없는 곳 ${unk.length}곳`), ic(L.unkOpen ? 'expand_less' : 'expand_more', 'text-[18px] text-toss-muted')], () => { L.unkOpen = !L.unkOpen; drawList(); }, { 'aria-expanded': String(L.unkOpen) })
  ].concat(L.unkOpen ? unk.slice(0, PAGE).map(card) : [])) : null;
  if (!rows.length) LSIG = '';
  if (!rows.length && L.open) return box.replaceChildren(...[note, stateBox('closed'), unkBox].filter(Boolean));
  if (!rows.length) return box.replaceChildren(...[note, stateBox('empty', L.mine && !pool().some(r => myRate(keyOf(r))) ? '아직 내 평점을 매긴 가게가 없어요. 가게 상세의 방문 기록에서 발자국으로 평점을 남겨 보세요.' : L.scope === 'near' ? '내 주변에 맞는 곳이 없어요. 전체 지역으로 바꿔 보세요.' : L.region ? `${regionName(L.region)}에 맞는 곳이 없어요. 다른 지역이나 조건으로 바꿔 보세요.` : '')].filter(Boolean));
  const mk = (a, b) => rows.slice(a, b).map(r => keyed(card(r), r)), end = L.shown, lite = stag && window.scrollY < 400 && Math.min(rows.length, end) > 8;
  const list = mk(0, lite ? 8 : end); if (lite) later(list[7], () => mk(8, end), 60);
  if (stag) list.slice(0, 8).forEach((e, i) => { e.classList.add('m-stag'); e.style.animationDelay = i * 70 + 'ms'; });
  // 우리DB 다음에 유튜브 가게가 시작하는 곳에 구분 줄
  const mb = () => moreBox(rows.length, L.shown, PAGE, () => { const a = L.shown; L.shown += PAGE; LSIG = ''; const old = more; more = mb(); old.replaceWith(...mk(a, L.shown), more); });   // 더 보기: 새 카드만 붙임
  let more = mb(); if (more) list.push(more);
  box.replaceChildren(...[note].concat(list, unkBox).filter(Boolean));
}

/* ───── 지역 골라 보기 (아이디어 2): 국내는 시·도, 해외는 나라 → 도시 ───── */
const SIDO = { 서울: /^서울/, 경기: /^경기/, 인천: /^인천/, 부산: /^부산/, 대구: /^대구/, 대전: /^대전/, 광주: /^광주/, 울산: /^울산/, 세종: /^세종/, 강원: /^강원/,
  충북: /^충(청)?북/, 충남: /^충(청)?남/, 전북: /^전(라)?북/, 전남: /^전(라)?남/, 경북: /^경(상)?북/, 경남: /^경(상)?남/, 제주: /^제주/ };
function sidoOf(r) {
  if (r._sido !== undefined) return r._sido;
  const t = String(r.주소 || '').trim().split(/\s+/)[0] || '';
  let k = Object.keys(SIDO).find(x => SIDO[x].test(t));
  if (!k) k = Object.keys(SIDO).find(x => SIDO[x].test(r.권역 || '') || SIDO[x].test(r.시군 || ''));
  return (r._sido = k || '');
}
/** 이 가게가 속한 지역 키들: 'K:서울' / 'N:일본' + 'C:일본:삿포로' */
function regionKeys(r) {
  if (abroad(r)) return ['N:' + r.나라].concat(r.시군 ? ['C:' + r.나라 + ':' + r.시군] : []);
  const k = sidoOf(r); return k ? ['K:' + k] : [];
}
const regionName = k => k ? k.split(':').pop() : '';
function regionSheet() {
  const base = pool().filter(r => passes(r, Object.assign({}, L, { region: '' }))), cnt = {};
  base.forEach(r => regionKeys(r).forEach(k => { cnt[k] = (cnt[k] || 0) + 1; }));
  const pick = k => { L.region = k; L.scope = 'all'; L.locErr = ''; L.shown = PAGE; closeSheet(); drawList(); };
  const chip = (k, t, n) => { const on = L.region === k;
    return btn('min-h-11 px-2 rounded-2xl text-[13px] inline-flex items-center justify-center gap-1 tabular-nums ' + (on ? 'bg-toss-act text-toss-act-ink border border-toss-act-line font-bold' : 'bg-toss-fill text-toss-ink font-semibold'), [h('span', 'truncate', t), h('span', 'text-[11px] font-medium opacity-70', String(n))], () => pick(k), { 'aria-pressed': String(on) }); };
  const kr = Object.keys(SIDO).filter(x => cnt['K:' + x]).map(x => chip('K:' + x, x, cnt['K:' + x]));
  const nations = Object.keys(cnt).filter(k => k.startsWith('N:')).sort((a, b) => cnt[b] - cnt[a]);
  const ab = [];
  nations.forEach(k => { const n = k.slice(2); ab.push(chip(k, n, cnt[k])); Object.keys(cnt).filter(c => c.startsWith('C:' + n + ':')).forEach(c => ab.push(chip(c, regionName(c), cnt[c]))); });
  const sec = (t, kids) => kids.length ? h('div', 'flex flex-col gap-2', [h('span', 'text-[12px] font-bold text-toss-muted', t), h('div', 'grid grid-cols-3 gap-2', kids)]) : null;
  sheet('지역 골라 보기', '내 위치 없이도 이 지역 가게만 모아 봐요', [
    btn('w-full min-h-11 rounded-2xl text-[14px] ' + (!L.region ? 'bg-toss-act text-toss-act-ink border border-toss-act-line font-bold' : 'bg-toss-fill text-toss-ink font-semibold'), `전체 지역 (${base.length})`, () => pick('')),
    sec('국내', kr), sec('해외', ab)].filter(Boolean));
}
/** 위치 실패 안내 (사라지지 않음): 다시 시도 / 지역 고르기 */
function locNotice() {
  if (L.locBusy) return h('section', 'bg-toss-card rounded-3xl p-6 flex flex-col items-center text-center gap-3', [   // Stitch 13 E-7a
    h('div', 'w-12 h-12 rounded-2xl bg-toss-blue-soft text-toss-bluet flex items-center justify-center relative', [ic('my_location', 'text-[26px]'), h('span', 'w-2.5 h-2.5 rounded-full bg-toss-blue ring-2 ring-toss-card absolute -top-0.5 -right-0.5 animate-pulse')]),
    h('div', 'flex flex-col gap-1', [h('h2', 'text-[17px] font-bold text-toss-ink break-keep', '내 위치를 찾는 중이에요'), h('p', 'text-[13px] text-toss-muted break-keep', '주변 맛집을 불러오고 있어요. 잠시만 기다려 주세요.')]),
    btn('w-full min-h-11 px-4 rounded-2xl bg-toss-bg text-toss-ink text-[14px] font-bold inline-flex items-center justify-center gap-1.5 mt-1', [ic('close', 'text-[18px] text-toss-muted'), h('span', '', '그만 찾기')], () => { L.locBusy = false; hideToast(); drawList(); toast('위치 찾기를 멈췄어요'); })]);
  return h('section', 'bg-toss-card rounded-3xl p-5 flex flex-col gap-3', [
    h('div', 'flex items-start gap-3', [h('div', 'w-12 h-12 rounded-2xl bg-toss-red-soft text-toss-red flex items-center justify-center shrink-0', ic('near_me', 'text-[24px]')),
      h('div', 'flex flex-col gap-1 min-w-0', [h('h2', 'text-[16px] font-bold text-toss-ink', '내 위치를 못 찾았어요'), h('p', 'text-[13px] text-toss-muted break-keep', L.locErr + ' 지역을 골라서 볼 수도 있어요.')])]),
    h('div', 'grid grid-cols-2 gap-2', [btn('min-h-11 rounded-2xl bg-toss-blue text-white text-[14px] font-bold', '지역 고르기', regionSheet),
      btn('min-h-11 rounded-2xl bg-toss-fill text-toss-body text-[14px] font-bold', '다시 시도', () => { L.locErr = ''; goNear(); })])]);
}
function goNear() {
  if (S.here) { L.scope = 'near'; L.region = ''; L.shown = PAGE; return drawList(); }
  if (!navigator.geolocation) return toast('이 브라우저는 위치를 못 써요');
  L.locBusy = true; L.locErr = ''; flowY($('vList'), drawList); toast('내 위치 찾는 중…', null, null, true);
  navigator.geolocation.getCurrentPosition(p => {
    if (!L.locBusy) return;   // 그만 찾기를 누른 뒤에 온 위치는 버림
    L.locBusy = false; hideToast();
    S.here = [p.coords.latitude, p.coords.longitude];   // 위치는 이 화면 메모리에만, 어디에도 안 보냄
    L.scope = 'near'; L.region = ''; L.locErr = ''; L.rad = 10; L.radAuto = true; L.shown = PAGE; refresh();
  }, err => { if (!L.locBusy) return; L.locBusy = false; hideToast(); L.locErr = { 1: '위치 권한이 꺼져 있어요. 폰 설정에서 이 사이트의 위치를 허용해 주세요.', 2: '지금 위치를 잡지 못했어요. 잠시 뒤 다시 시도해 주세요.', 3: '위치를 찾는 데 시간이 너무 걸렸어요.' }[err.code] || '위치를 가져오지 못했어요.'; drawList(); },
  { enableHighAccuracy: false, timeout: 15000, maximumAge: 300000 });
}
/* ───── 시트들 (Stitch v2_7) ───── */
function mapSheet() {
  const cur = mapPref(), row = (k, icon, color, t) => btn('w-full min-h-12 px-4 rounded-2xl flex items-center justify-between ' + (cur === k ? 'bg-toss-blue-soft text-toss-bluet' : 'bg-toss-fill text-toss-ink'),
    [h('span', 'inline-flex items-center gap-2.5 text-[15px] ' + (cur === k ? 'font-bold' : 'font-semibold'), [ic(icon, 'text-[20px] ' + color), h('span', '', t)]), cur === k ? ic('check_circle', 'text-[20px]') : null],
    () => { try { localStorage.setItem('matjip.map', k); } catch (e) { } closeSheet(); refresh(); });
  sheet('기본 지도 앱 선택', '길찾기·지도 버튼이 이 앱으로 열려요', [h('div', 'flex flex-col gap-2', [row('naver', 'map', 'text-toss-green', '네이버 지도'), row('kakao', 'location_on', 'text-toss-amber', '카카오맵'), row('google', 'public', 'text-toss-body', '구글 지도')])]);
}
function settingsSheet() {
  const big = document.documentElement.classList.contains('big'), hid = hidden().size;
  const lab = t => h('span', 'text-[12px] font-bold text-toss-muted', t);
  sheet('화면 · 앱 설정', null, [
    h('div', 'flex flex-col gap-2', [lab('글자 · 버튼 크기'), seg([['n', '기본'], ['b', '크게 보기']], big ? 'b' : 'n', v => { setBig(v === 'b'); settingsSheet(); })]),
    h('div', 'flex flex-col gap-2', [lab('화면 테마'), seg([['system', '시스템'], ['light', '라이트'], ['dark', '다크']], getTheme(), v => { setTheme(v); settingsSheet(); })]),
    F.ok ? h('div', 'flex flex-col gap-2', [lab('가족 평점 공유'),   // Stitch v3 기능 화면 2
      ...[['rate', '내 평점·방문을 다른 가족에게 공유', '내가 남긴 평점과 방문 횟수가 가족에게 보여요.'], ['memo', '내 메모·먹은 메뉴도 공유', '방문 기록에 적은 메모와 먹은 메뉴까지 함께 보여요.']].map(([k, t, d]) => {
        const on = !!F.share[k];
        return h('div', 'rounded-2xl bg-toss-fill p-4 flex items-center justify-between gap-3', [
          h('div', 'min-w-0 flex-1 flex flex-col gap-1', [h('span', 'text-[15px] font-bold text-toss-ink', t), h('span', 'text-[12px] text-toss-muted break-keep', d)]),
          btn('w-12 h-7 rounded-full p-0.5 flex items-center shrink-0 ' + (on ? 'bg-toss-blue justify-end' : 'bg-toss-line justify-start'), h('span', 'w-6 h-6 rounded-full bg-white shadow-sm'),
            async () => { await saveShare(Object.assign({}, F.share, { [k]: !on })); settingsSheet(); }, { role: 'switch', 'aria-checked': String(on), 'aria-label': t })]);
      }),
      h('p', 'text-[12px] text-toss-muted break-keep px-1', '기록은 관리자가 관리하는 시트에 저장돼요.')]) : null,
    hid ? btn('w-full min-h-11 px-3.5 rounded-2xl bg-toss-fill text-toss-ink text-[15px] font-semibold flex items-center gap-2.5', [ic('refresh', 'text-[20px] text-toss-body'), h('span', '', `목록에서 뺀 가게 ${hid}곳 다시 보기`)], () => { lsW('matjip.hidden', []); resetPool(); closeSheet(); refresh(); toast('다시 보이게 했어요'); }) : null,
    btn('w-full min-h-11 px-3.5 rounded-2xl bg-toss-fill text-toss-ink text-[15px] font-semibold flex items-center gap-2.5', [ic('key', 'text-[20px] text-toss-body'), h('span', '', '연결 · 데이터 · 가족 초대')], () => { closeSheet('reuse'); openSetup(''); }),
    h('p', 'text-[12px] text-toss-muted text-center', `사이트 v${VER} · 웹 앱 ${S.app ? 'v' + S.app : '연결 전'}` + (V.err ? ' · 기록 못 받음 (' + V.err + ')' : V.person ? ` · 기록 ${V.person} ${V.list.length}개` + (V.list.some(v => v.sync !== true) ? `, 못 올린 것 ${V.list.filter(v => v.sync !== true).length}개` : '') : '') + (S.role === 'w' ? ' · 쓰기 열쇠' : S.conn ? ' · 가족(읽기) 열쇠' : '')),
    h('a', 'text-[11px] text-toss-muted text-center underline-offset-2 underline', '환율 출처: ExchangeRate-API', { href: 'https://www.exchangerate-api.com', target: '_blank', rel: 'noopener noreferrer' })
  ]);
}
/** 정렬 · 영업 시트 (Stitch v3 기능 화면 1). 가족 평점순·가족이 간 곳만은 가족 공유가 생기면 넣음 */
function sortSheet(tmp) {
  openNow();
  const t = tmp && tmp.sort ? tmp : { sort: L.sort, fam: L.fam, open: L.open ? Object.assign({}, L.open) : null };
  const re = () => sortSheet(t), lab = x => h('span', 'text-[12px] font-bold text-toss-muted', x);
  const tab = (mode, label, big) => { const on = t.open && t.open.mode === mode;
    return btn((big ? 'w-full min-h-12 px-4 text-[15px] flex items-center justify-between ' : 'min-h-11 text-[14px] ') + 'rounded-2xl border ' + (on ? 'bg-toss-act text-toss-act-ink border-toss-act-line font-bold' : 'bg-toss-fill text-toss-body border-transparent font-semibold'),
      big ? [h('span', 'inline-flex items-center gap-2', [ic('schedule', 'text-[20px]'), h('span', '', label)]), on ? ic('check', 'text-[20px]') : null] : label,
      () => { t.open = on ? null : { mode, date: mode === 'date' && t.open ? t.open.date : today(), min: mode === 'now' ? toMin(hhmm()) : t.open && t.open.mode !== 'now' ? t.open.min : 19 * 60 }; re(); }, { 'aria-pressed': String(on) }); };
  const field = (label, input) => h('label', 'bg-toss-fill rounded-2xl px-3.5 py-2.5 flex flex-col gap-0.5', [h('span', 'text-[11px] font-bold text-toss-muted', label), input]);
  const inp = (type, val, set) => h('input', 'w-full bg-transparent border-0 p-0 text-[15px] font-bold text-toss-ink tabular-nums', null, { type, value: val, on: { change: e => { set(e.target.value); } } });
  const picker = t.open && t.open.mode !== 'now' ? h('div', 'grid grid-cols-2 gap-2', [
    t.open.mode === 'date' ? field('날짜', inp('date', t.open.date, v => { if (v) t.open.date = v; })) : field('날짜', h('span', 'text-[15px] font-bold text-toss-ink', '오늘')),
    field('방문 시각', inp('time', clock(t.open.min), v => { const m = toMin(v); if (m != null) t.open.min = m; }))]) : null;
  sheet('정렬 · 영업', `맛집 · ${SORT_SHORT[t.sort]} ▾`, [
    h('div', 'flex flex-col gap-1', [lab('정렬'), h('div', 'flex flex-col divide-y divide-toss-line text-[15px]', SORTS.filter(([v]) => v !== 'fam' || F.ok).map(([v, x]) =>
      btn('py-3 flex items-center justify-between ' + (t.sort === v ? 'text-toss-bluet font-bold' : 'text-toss-ink font-medium'), [h('span', '', x), t.sort === v ? ic('check', 'text-[20px]') : null], () => { t.sort = v; re(); }, { 'aria-pressed': String(t.sort === v) })))]),
    F.ok ? h('div', 'flex flex-col gap-2 pt-3 border-t border-toss-line', [lab('거르기'), btn('w-full min-h-12 px-4 rounded-2xl border flex items-center justify-between text-[15px] ' + (t.fam ? 'bg-toss-act text-toss-act-ink border-toss-act-line font-bold' : 'bg-toss-fill text-toss-body border-transparent font-semibold'),
      [h('span', '', '가족이 간 곳만'), t.fam ? ic('check_circle', 'text-[20px]') : null], () => { t.fam = !t.fam; re(); }, { 'aria-pressed': String(!!t.fam) })]) : null,
    h('div', 'flex flex-col gap-2 pt-3 border-t border-toss-line', [lab('영업'), tab('now', '지금 영업 중', true),
      h('div', 'grid grid-cols-2 gap-2', [tab('today', '오늘 특정 시각'), tab('date', '날짜 + 시각')]), picker].filter(Boolean)),
    btn('w-full min-h-12 rounded-2xl bg-toss-blue text-white text-[15px] font-bold', '적용하기', () => {
      L.sort = t.sort; L.open = t.open; L.fam = !!t.fam; L.tripHint = null; L.unkOpen = false; L.shown = PAGE; closeSheet(); if (L.sort === 'near' && !S.here) goNear(); else drawList(); })
  ]);
}
/** 세부 메뉴: 시트에 실제 있는 메뉴태그로 만듦 (태그가 늘면 저절로 늘어남). 묶음 이름은 그 태그가 가장 많이 붙은 음식문화 */
function menuSheet() {
  const by = new Map();
  pool().forEach(r => tagsOf(r).forEach(t => { const c = cultOf(r) || '기타·퓨전', m = by.get(t) || new Map(); m.set(c, (m.get(c) || 0) + 1); by.set(t, m); }));
  const groups = new Map([['한식', []], ['중식', []], ['일식', []], ['양식', []], ['아시안', []], ['기타·퓨전', []]]);
  [...by].forEach(([t, m]) => { const c = [...m].sort((a, b) => b[1] - a[1])[0][0]; (groups.get(c) || groups.get('기타·퓨전')).push([t, [...m.values()].reduce((a, b) => a + b, 0)]); });
  let pick = L.tags.slice(), src = L.src;
  const apply = btn('col-span-2 min-h-11 rounded-2xl bg-toss-blue text-white text-[15px] font-bold');
  const sync = () => { apply.textContent = pick.length ? `${pick.length}개 적용하기` : '전체 보기'; };
  const chip = t => {
    const b = btn('h-11 px-2 rounded-2xl text-[13px] tracking-tight whitespace-nowrap inline-flex items-center justify-center gap-0.5 transition-colors', h('span', '', t));
    const look = () => { const on = pick.includes(t); b.className = 'h-11 px-2 rounded-2xl text-[13px] tracking-tight whitespace-nowrap inline-flex items-center justify-center gap-0.5 transition-colors ' + (on ? PICK_ON : PICK_OFF.replace('text-toss-body', 'text-toss-ink')); b.setAttribute('aria-pressed', String(on)); };
    b.onclick = () => { pick = pick.includes(t) ? pick.filter(x => x !== t) : pick.concat(t); look(); sync(); };
    look(); return b;
  };
  const srcSeg = h('div');
  const drawSrc = () => srcSeg.replaceChildren(seg([['all', '전체'], ['db', '검증한 가게만'], ['yt', '유튜브 가게만']], src, v => { src = v; drawSrc(); }));
  drawSrc(); sync();
  apply.onclick = () => { L.tags = pick; L.src = src; L.shown = PAGE; closeSheet(); drawList(); };
  sheet(h('span', '', ['세부 메뉴 선택 ', h('span', 'text-[14px] font-semibold text-toss-muted', `(${by.size}종 · 복수 선택)`)]), null, [
    h('div', 'flex flex-col gap-1.5', [h('p', 'text-[12px] font-bold text-toss-muted', '보기'), srcSeg]),
    h('div', 'flex flex-col gap-2.5', [...groups].filter(g => g[1].length).map(([g, list]) => h('div', '', [
      h('p', 'text-[12px] font-bold text-toss-muted mb-1.5', g === '아시안' || g === '기타·퓨전' ? g : g),
      h('div', 'grid grid-cols-3 gap-1.5', list.sort((a, b) => b[1] - a[1]).map(([t]) => chip(t)))]))),
    h('div', 'grid grid-cols-3 gap-2 pt-1', [btn('min-h-11 rounded-2xl bg-toss-fill text-toss-body text-[14px] font-bold', '초기화', () => { pick = []; src = 'all'; closeSheet(); L.tags = []; L.src = 'all'; drawList(); }), apply])
  ]);
}
/** 카드 ⋯ 더보기 */
function moreSheet(r) {
  const row = (icon, t, f, red) => btn('w-full min-h-11 px-3.5 rounded-2xl flex items-center gap-2.5 ' + (red ? 'bg-toss-red-soft text-toss-red' : 'bg-toss-fill text-toss-ink'), [ic(icon, 'text-[20px] ' + (red ? '' : 'text-toss-body')), h('span', '', t)], () => { closeSheet('reuse'); f(); });
  sheet(fullName(r), null, [h('div', 'flex flex-col gap-1.5 text-[15px] font-semibold', [
    row('info', '상세 정보 보기', () => openDetail(r)),
    row('check_circle', '방문 기록 남기기', () => visitSheet(r, null, 'new')),
    row('luggage', tripHas(r) ? '여행 일정에서 빼기' : '여행 일정에 담기', () => tripPick(r)),
    abroad(r) ? null : row('directions_car', '카카오T 택시 부르기', () => callTaxi(ptOf(r))),
    row('content_copy', '가게 정보 · 주소 복사', () => copy(shareText(r), '가게 정보 복사했어요')),
    row('delete', '내 목록에서 빼기 (숨김)', () => { lsW('matjip.hidden', [...hidden(), keyOf(r)]); resetPool(); flowY($('vList'), refresh); toast('목록에서 뺐어요 — 설정에서 다시 볼 수 있어요'); }, true)
  ].filter(Boolean))]);
}
function shareText(r) {
  return [fullName(r), r.주소, menuText(r) && '메뉴: ' + menuText(r), parkOf(r).t, placeUrl(mapPref(), r)].filter(Boolean).join('\n');
}

/* ───── 검색 화면 (Stitch v2_1) ───── */
const SQ = { q: '', f: {}, natFlip: new Set(), shown: 60 };
const S_PAGE = 60;
// 맛집 목록 대분류 칩과 같은 순서 → 해외 → 내 기록 조건
const QUICK = [['한식', 'rice_bowl', { cult: '한식' }], ['중식', 'f:중식', { cult: '중식' }], ['일식', 'ramen_dining', { cult: '일식' }], ['양식', 'dinner_dining', { cult: '양식' }], ['아시안', 'f:아시안', { cult: '아시안' }], ['기타·퓨전', 'f:기타·퓨전', { cult: '기타·퓨전' }], ['카페·베이커리', 'f:카페', { cult: '카페' }], ['해외', 'public', { abroad: true }],
  ['방문함', 'check_circle', { visited: true }], ['미방문', 'explore', { visited: false }], ['4.5+', 'star', { r45: true }], ['저장됨', 'bookmark', { saved: true }]];
const recent = () => lsJ('matjip.recent', []);
function addRecent(q) {
  q = q.trim(); if (q.length < 1) return;
  // 친 도중 글자('미야')가 남지 않게: 새 검색어의 앞부분인 예전 검색어는 지움
  lsW('matjip.recent', [q].concat(recent().filter(x => x !== q && !(q.startsWith(x) && x.length < q.length))).slice(0, 10));
}
/** 결과가 있는 검색어만 최근 검색에 (0건은 안 남김) */
function saveRecentQ() { if (S.view === 'search' && SQ.q.trim() && sResults().rows.length) addRecent(SQ.q); }
function openSearch() { sideMove('in', () => { show('search'); drawSearch(true); window.scrollTo(0, 0); }); }   // 상세와 같은 옆으로 살짝 (빈 화면이 끼지 않게)
function sFilter() {
  const f = Object.assign({}, SQ.f);
  QUICK.forEach(([t, , cond]) => { if (SQ.f[t]) Object.assign(f, cond); });
  if (SQ.f.방문함 && SQ.f.미방문) delete f.visited;
  return f;
}
function sResults() {
  const nl = nlRead(SQ.q), f = Object.assign(sFilter(), nl.f), near = SQ.f.near || nl.near;
  let rows = (SQ.q.trim() || f.mine ? pool().concat(offRows()) : pool()).filter(r => passes(r, f));
  if (near && S.here) rows = rows.filter(r => { const d = km(r); return d != null && d <= 10; });
  let words = nl.rest, found = search(rows, words.join(' '), TEXT_COLS), unk = [];
  if (!found.rows.length && words.length && rows.length) {   // 0곳이면 혼자서도 아무것도 안 맞는 말('분위기 좋은')을 빼고 다시
    const keep = [];
    for (const w of words) { const w2 = w.replace(/(집|에서|으로|로|은|는|이|가|을|를|도|만|랑|하고)$/, ''); const hitW = [w, w2].find(x => x && search(rows, x, TEXT_COLS).rows.length); hitW ? keep.push(hitW) : unk.push(w); }
    if (!keep.length && !nl.chips.length) unk = [];   // 알아들은 게 하나도 없으면 전체를 보여주지 않고 '없어요'
    if (unk.length) { words = keep; found = search(rows, words.join(' '), TEXT_COLS); }
  }
  const hit = found.nameHit, mh = found.menuHit, tier = r => !hit ? 0 : hit.has(r) ? 2 : mh.has(r) ? 1 : 0;
  const openT = f.open ? r => ({ open: 2, soon: 2, unk: 1 }[openState(r, f.open.date, f.open.min)] || 0) : () => 0;   // 영업 조건이면 영업시간 모르는 곳은 아래로
  const out = ordHold('search', JSON.stringify([SQ.q, SQ.f, hereSig()]), sortRows(found.rows, near && S.here ? 'near' : 'rec', SQ.f.mine || nl.f.mine).sort((a, b) => openT(b) - openT(a) || tier(b) - tier(a)));
  SQ.openAt = f.open || null;
  return { rows: out, fuzzy: found.fuzzy, tagOnly: hit && !f.open ? out.findIndex(r => tier(r) === 0) : -1, nl, unk, rest: words };   // 이름 → 실제 메뉴 → 분류만 맞은 가게
}
/* ───── 말로 검색 (Stitch 10차 8): 정해 둔 말만 알아듣고 조건 칩으로. 나머지 말은 이름·메뉴로 찾음 (AI 없음) ───── */
const NL_FILL = /^(맛집|맛집들|식당|가게|곳|집|데|추천|추천해줘|찾아줘|알려줘|보여줘|좀|있는|하는|되는|된|하고|에서|중|중인|곳만|거|것|요|해줘|줘)$/;
const NL_SIDO = { 서울: '서울', 서울시: '서울', 서울특별시: '서울', 경기: '경기', 경기도: '경기', 인천: '인천', 인천시: '인천', 부산: '부산', 부산시: '부산', 부산광역시: '부산', 대구: '대구', 대구시: '대구', 대전: '대전', 대전시: '대전', 광주: '광주', 광주시: '광주', 울산: '울산', 울산시: '울산', 세종: '세종', 세종시: '세종',
  강원: '강원', 강원도: '강원', 충북: '충북', 충청북도: '충북', 충남: '충남', 충청남도: '충남', 전북: '전북', 전라북도: '전북', 전남: '전남', 전라남도: '전남', 경북: '경북', 경상북도: '경북', 경남: '경남', 경상남도: '경남', 제주: '제주', 제주도: '제주' };
const NL_CULT = { 한식: '한식', 중식: '중식', 중국집: '중식', 중화요리: '중식', 일식: '일식', 양식: '양식', 아시안: '아시안', 카페: '카페', 베이커리: '카페', 빵집: '카페', 디저트: '카페' };
const NL_RULES = [   // [정규식, 조건 만들기] — 위에서부터, 맞은 말은 지우고 다음으로
  [/(오늘|내일)?\s*(밤|저녁|오후|아침|오전|낮|새벽)?\s*(\d{1,2})\s*시(?:\s*(반|\d{1,2}\s*분))?\s*(?:에|까지|쯤|이후)?\s*(?:영업|열(?:린|려\s*있는|는)|문\s*연|하는)(?:\s*중인?|\s*하는)?/, m => {
    let hh = +m[3]; const mm = m[4] === '반' ? 30 : m[4] ? parseInt(m[4]) : 0;
    if (/밤|저녁|오후/.test(m[2] || '') && hh < 12) hh += 12; else if (m[2] === '낮' && hh < 6) hh += 12;
    if (hh > 23) return null;
    const tm = m[1] === '내일', date = tm ? kstDate(1) : today();
    return { f: { open: { mode: tm ? 'date' : 'today', date, min: hh * 60 + mm } }, t: `${tm ? '내일' : '오늘'} ${m[2] ? m[2] + ' ' : ''}${+m[3]}시${mm ? (mm === 30 ? ' 반' : ' ' + mm + '분') : ''} 영업` };
  }],
  [/(?:지금|현재)\s*(?:영업(?:\s*중인?|하는)?|열(?:린|려\s*있는)|문\s*연|오픈한?)|영업\s*중인?|영업하는|열려\s*있는|문\s*연\s*곳/, () => ({ f: { open: { mode: 'now', date: today(), min: toMin(hhmm()) } }, t: '지금 영업' })],
  [/주차장?\s*(?:되는|돼는|가능한?|있는|편한|할\s*수\s*있는)?/, () => ({ f: { park: true }, t: '주차' })],
  [/(?:평점|별점)?\s*([2-4](?:\.\d)?)\s*점?\s*(?:이상|넘는|넘은|\+)/, m => ({ f: { rmin: Math.min(5, +m[1]) }, t: `${m[1]} 이상` })],
  [/(?:평점|별점)\s*(?:좋은|높은)|평점\s*좋/, () => ({ f: { rmin: 4.5 }, t: '4.5 이상' })],
  [/안\s*가\s*본|못\s*가\s*본|미방문|처음\s*가는|안\s*간\s*곳/, () => ({ f: { visited: false }, t: '안 가본 곳' })],
  [/가\s*본|방문한|갔던|다녀온|가봤던/, () => ({ f: { visited: true }, t: '가본 곳' })],
  [/저장한|저장된|찜한|찜해\s*둔|북마크한?/, () => ({ f: { saved: true }, t: '저장한 곳' })],
  [/내\s*평점/, () => ({ f: { mine: true }, t: '내 평점' })],
  [/(?:내\s*)?(?:주변|근처|가까운|가까이|내\s*위치)/, () => ({ near: true, t: '가까운 곳' })],
  [/해외/, () => ({ f: { abroad: true }, t: '해외' })]
];
let NL_GEO = null, NL_GEO_SRC = null;
/** 해외 나라·도시 이름 → 지역 키 (데이터에 있는 것만) */
function nlGeo() {
  const p = pool(); if (NL_GEO && NL_GEO_SRC === p) return NL_GEO;
  const g = {}; p.forEach(r => { if (!abroad(r)) return; if (r.나라) g[r.나라] = 'N:' + r.나라; if (r.시군 && r.시군.length > 1) g[r.시군] = 'C:' + r.나라 + ':' + r.시군; });
  NL_GEO = g; NL_GEO_SRC = p; return g;
}
/** 검색어 → { f: 조건, near, chips: [{t, src}], rest: 남은 말 } */
function nlRead(text) {
  let q = ' ' + String(text || '') + ' ';
  const out = { f: {}, near: false, chips: [], rest: [] };
  const take = (c, src) => { if (!c) return; Object.assign(out.f, c.f || {}); if (c.near) out.near = true; out.chips.push({ t: c.t, src: src.trim() }); };
  for (const [re, mk] of NL_RULES) { const m = q.match(re); if (m && m[0].trim()) { const c = mk(m); if (c) { take(c, m[0]); q = q.replace(m[0], ' '); } } }
  const geo = S.data.db ? nlGeo() : {};
  for (const w0 of q.trim().split(/\s+/).filter(Boolean)) {
    const w = w0.replace(/(에서|에|의|쪽|지역|근처)$/, '') || w0;
    if (!out.f.region && (NL_SIDO[w] || NL_SIDO[w0])) { const k = NL_SIDO[w] || NL_SIDO[w0]; take({ f: { region: 'K:' + k }, t: k }, w0); continue; }
    if (!out.f.region && (geo[w] || geo[w0])) { const k = geo[w] || geo[w0]; take({ f: { region: k }, t: regionName(k) }, w0); continue; }
    if (!out.f.cult && NL_CULT[w0]) { take({ f: { cult: NL_CULT[w0] }, t: NL_CULT[w0] === '카페' ? '카페·베이커리' : NL_CULT[w0] }, w0); continue; }
    if (NL_FILL.test(w0)) continue;
    out.rest.push(w0);
  }
  return out;
}
/** 칩 ×: 그 말만 검색어에서 지움 */
function nlDrop(src) { SQ.q = SQ.q.replace(src, ' ').replace(/\s+/g, ' ').trim(); SQ.shown = S_PAGE; const i = $('sInput'); if (i) i.value = SQ.q; drawResults(); }
function drawSearch(focus) {
  const v = $('vSearch'); holdY();
  const tg = (id, icon, label, color, fill) => {
    const on = !!SQ.f[id];
    return btn('h-9 px-3 rounded-full text-[12px] inline-flex items-center gap-1 whitespace-nowrap transition-colors ' + (on ? PICK_ON : 'bg-toss-fill text-toss-ink border border-transparent font-semibold'),
      [ic(fill ? icon + '-f' : icon, 'text-[15px] ' + (on ? '' : color)), fixW(label)], () => {
        if (id === 'near' && !S.here) return goNearThen(() => { SQ.f.near = true; drawSearch(); });
        SQ.f[id] = !on; SQ.shown = S_PAGE; drawSearch();
      }, { 'aria-pressed': String(on) });
  };
  const inp = h('input', 'w-full bg-transparent border-0 p-0 text-[15px] font-medium text-toss-ink placeholder:text-toss-muted', null, { type: 'search', value: SQ.q, placeholder: '부산 주차되는 돼지국밥 지금 영업', enterkeyhint: 'search', 'aria-label': '검색어', id: 'sInput' });
  // 최근 검색 저장: 엔터 · 키보드 내림(blur) · 결과 누름 · 검색 화면 나갈 때 — 결과 있는 검색어만
  let qT = 0;   // 글자마다 다시 찾지 않고 손을 멈추면 찾음 (치는 중 버벅임)
  inp.addEventListener('input', () => { SQ.q = inp.value; SQ.shown = S_PAGE; clearTimeout(qT); qT = setTimeout(() => drawResults(60), 140); });
  inp.addEventListener('blur', () => { saveRecentQ(); drawRecent(); });
  inp.addEventListener('keydown', e => { if (e.key === 'Enter') { saveRecentQ(); inp.blur(); drawRecent(); } });
  const rec = h('div', 'min-h-8 flex items-center gap-1.5 overflow-x-auto no-scrollbar');   // 비어 있을 때도 칩과 같은 높이
  let recSig = '';
  const drawRecent = (force) => { const sig = JSON.stringify(recent()); if (!force && sig === recSig) return; recSig = sig; drawRecent_(); rec.scrollLeft = 0; };   // 같은 목록이면 다시 안 그림 (키보드가 내려가며 칩이 바뀌어 첫 탭이 씹히던 것)
  const drawRecent_ = () => rec.replaceChildren(...(recent().length ? recent().map(q => h('span', 'shrink-0 h-8 pl-3 pr-1.5 rounded-full border border-toss-line bg-toss-card text-toss-body text-[12px] font-medium inline-flex items-center gap-0.5 whitespace-nowrap', [
    btn('', q, () => { SQ.q = q; inp.value = q; drawResults(); }),
    btn('w-5 h-5 rounded-full text-toss-muted inline-flex items-center justify-center', ic('close', 'text-[14px]'), () => { lsW('matjip.recent', recent().filter(x => x !== q)); drawRecent(); }, { 'aria-label': q + ' 지우기' })])) : [h('span', 'text-[12px] text-toss-muted', '아직 없어요')]));
  drawRecent();
  v.replaceChildren(
    h('header', 'bg-toss-card px-5 pt-4 pb-3.5 rounded-b-3xl flex flex-col gap-3', [
      h('div', 'flex items-center gap-2', [btn('min-h-11 min-w-11 rounded-2xl text-toss-ink inline-flex items-center justify-center shrink-0 -ml-2', ic('arrow_back', 'text-[22px]'), () => history.back(), { 'aria-label': '뒤로' }),
        h('label', 'flex-1 flex items-center gap-2.5 bg-toss-fill rounded-2xl px-4 min-h-12', [ic('search', 'text-[20px] text-toss-muted'), inp])]),
      h('div', 'flex flex-col gap-1.5', null, { id: 'sNl', hidden: true }),
      h('div', 'flex items-center justify-between gap-2', [
        h('div', 'flex items-center gap-1.5', [tg('near', 'near_me', '내 위치', 'text-toss-bluet'), tg('park', 'local_parking', '주차', 'text-toss-green'), tg('mine', 'pets', '내 평점', 'text-toss-navy', true)]),
        btn('h-9 w-9 rounded-full bg-toss-fill text-toss-body inline-flex items-center justify-center shrink-0', ic('restart_alt', 'text-[18px]'), () => { SQ.f = {}; SQ.q = ''; drawSearch(); }, { 'aria-label': '필터 초기화', title: '필터 초기화' })]),
      h('div', 'flex flex-col gap-1.5', [h('div', 'flex items-center justify-between', [h('span', 'text-[12px] font-bold text-toss-muted', '최근 검색'), btn('text-[12px] font-semibold text-toss-muted', '전체 삭제', () => { lsW('matjip.recent', []); drawRecent(); })]), rec]),
      h('div', 'flex flex-col gap-1.5', [h('span', 'text-[12px] font-bold text-toss-muted', '빠른 조건'), h('div', 'flex items-center gap-1.5 overflow-x-auto no-scrollbar', QUICK.map(([t, i]) => {
        const on = !!SQ.f[t];
        return btn('shrink-0 h-9 px-3 rounded-full text-[12px] inline-flex items-center gap-1 whitespace-nowrap transition-colors ' + (on ? PICK_ON : 'bg-toss-fill text-toss-ink border border-transparent font-semibold'), [ic(i, 'text-[15px]'), fixW(t)], () => { SQ.f[t] = !on; SQ.shown = S_PAGE; drawSearch(); }, { 'aria-pressed': String(on) });
      }))]),
      btn('w-full min-h-11 px-4 rounded-2xl bg-toss-fill text-toss-body text-[13px] font-semibold flex items-center justify-between gap-2 text-left', [h('span', 'inline-flex items-center gap-2 min-w-0', [ic('edit_note', 'text-[18px] text-toss-bluet shrink-0'), h('span', 'truncate', '한 줄로 방문 기록 (예: 소문난불백 4점)')]), h('span', 'text-toss-bluet font-bold shrink-0', '열기')], () => lineSheet())   // Stitch 10차 9
    ]),
    h('main', 'px-4 flex flex-col gap-2.5', null, { id: 'sList' }));
  drawResults(focus ? 260 : 60);
  if (focus) setTimeout(() => inp.focus(), 50);
}
function goNearThen(f) {
  if (!navigator.geolocation) return toast('이 브라우저는 위치를 못 써요');
  toast('내 위치 찾는 중…', null, null, true);   // 7초 넘게 아무 반응 없던 것 — 끝날 때까지 남김
  navigator.geolocation.getCurrentPosition(p => { hideToast(); S.here = [p.coords.latitude, p.coords.longitude]; f(); }, err => toast(err.code === 1 ? '위치 권한이 꺼져 있어요 — 폰 설정에서 허용해 주세요' : '위치를 못 가져왔어요. 잠시 뒤 다시 시도해 주세요'), { timeout: 15000, maximumAge: 300000 });
}
function sCard(r) {
  const p = parkOf(r), [mi] = menuLabel(r), L_ = locOf(r), k = keyOf(r);
  const items = menuItems(r), ko = items.map(m => m.ko).filter(Boolean), mt = ko.length ? ko.slice(0, 3).join(', ') : menuText(r);
  const nats = nativeMenus(r), showNat = nats.length && nats.join(', ') !== mt;
  const os = SQ.openAt ? openState(r, SQ.openAt.date, SQ.openAt.min) : '', ob = os === 'open' ? h('span', 'px-2 py-0.5 rounded-lg bg-toss-act text-toss-act-ink text-[12px] font-bold shrink-0', '영업 중') : os === 'soon' ? h('span', 'px-2 py-0.5 rounded-lg bg-toss-red-soft text-toss-red text-[12px] font-bold shrink-0', '곧 마감') : null;
  let box = null, tbtn = null;
  if (showNat) {
    const open = () => SQ.natFlip.has(k) ? !SQ.f.nat : !!SQ.f.nat, t = nats.slice(0, 4).join(' · ');
    box = h('div', 'bg-toss-fill rounded-2xl px-3 py-2 flex flex-col gap-1', [
      h('div', 'flex items-center justify-between gap-2', [h('span', 'text-[11px] font-bold text-toss-bluet', '현지어 메뉴'), h('div', 'flex items-center gap-2', [
        btn('text-[11.5px] font-bold text-toss-navy inline-flex items-center gap-0.5 rounded-lg px-1', [ic('volume_up', 'text-[13px]'), h('span', '', '듣기')], e => { e.stopPropagation(); speak(nats.slice(0, 4).join(L_.lang.sep), L_.voice, e.currentTarget); }),
        btn('text-[11.5px] font-bold text-toss-muted', '복사', e => { e.stopPropagation(); copy(t); })])]),
      h('p', 'text-[13px] font-medium text-toss-body leading-snug break-keep', t)]);
    box.hidden = !open();
    box.addEventListener('click', e => e.stopPropagation());
    tbtn = btn('shrink-0 h-7 px-2.5 rounded-xl text-[11.5px] font-bold inline-flex items-center gap-1 ' + (open() ? 'bg-toss-blue-soft text-toss-bluet' : 'bg-toss-fill text-toss-body'), [ic('translate', 'text-[14px]'), h('span', '', '현지어')],
      e => { e.stopPropagation(); SQ.natFlip.has(k) ? SQ.natFlip.delete(k) : SQ.natFlip.add(k); box.hidden = !open(); e.currentTarget.className = e.currentTarget.className.replace(/bg-toss-\S+ text-toss-\S+/, open() ? 'bg-toss-blue-soft text-toss-bluet' : 'bg-toss-fill text-toss-body'); }, { 'aria-label': fullName(r) + ' 현지어 메뉴' });
  }
  const c = h('article', 'bg-toss-card rounded-3xl p-4 flex flex-col gap-2.5 cursor-pointer', [
    h('div', 'flex items-start justify-between gap-3', [
      h('div', 'flex items-start gap-3 min-w-0 flex-1', [h('div', 'w-11 h-11 rounded-2xl bg-toss-fill text-toss-ink flex items-center justify-center shrink-0', ic(foodIcon(r), 'text-[22px]')),
        h('div', 'min-w-0 flex-1', [h('h2', 'text-[17px] font-bold text-toss-ink truncate', fullName(r)), ...subLine(r, { cult: true })])]),
      h('div', 'flex items-center gap-1.5 shrink-0', [markOf(k) ? h('span', 'w-8 h-8 rounded-xl bg-toss-blue-soft text-toss-bluet inline-flex items-center justify-center shrink-0', ic('bookmark-f', 'text-[18px]'), { role: 'img', 'aria-label': '저장한 가게' }) : null, L_ ? null : parkBadge(r, 's'), ic('chevron_right', 'text-[20px] text-toss-muted')].filter(Boolean))]),
    h('div', 'flex items-center justify-between gap-2 text-[12px] tabular-nums pt-2 border-t border-toss-line', [
      isDb(r) || r.구글평점 || r.카카오평점 ? h('span', 'inline-flex items-center gap-1 font-semibold text-toss-ink min-w-0 truncate', [ic('star-f', 'text-[15px] text-toss-star shrink-0'), h('span', 'truncate', rateLine(r) || '평점 정보 없음')])
        : h('span', 'inline-flex items-center gap-1 font-semibold text-toss-ink min-w-0 truncate', [ic('smart_display-f', 'text-[16px] text-toss-red shrink-0'), h('span', 'truncate', ytWord(r))]),
      L_ ? h('span', 'text-toss-muted font-semibold shrink-0 whitespace-nowrap', cultOf(r) || '') : h('span', PARK_TXT[p.k] + ' shrink-0 whitespace-nowrap', p.t)]),
    mt || tbtn || ob ? h('div', 'flex items-center justify-between gap-2', [mt ? h('p', 'flex items-center gap-1.5 text-[13px] text-toss-body min-w-0 break-keep', [ic(mi, 'text-[16px] text-toss-muted shrink-0'), h('span', 'truncate', mt)]) : h('span', ''), ob, tbtn].filter(Boolean)) : null,
    box
  ].filter(Boolean));
  c.addEventListener('click', () => { saveRecentQ(); openDetail(r); });
  return c;
}
/** wait = 위 10곳만 먼저 그리고 나머지를 붙일 때까지(ms). 뒤로 돌아올 때는 자리를 맞춰야 해서 한 번에 */
function drawResults(wait) {
  const box = $('sList'); if (!box) return; holdY();
  if (!S.data.db) return box.replaceChildren(stateBox('load'));
  const { rows, fuzzy, tagOnly, nl, unk, rest } = sResults();
  const any = SQ.q.trim() || Object.values(SQ.f).some(Boolean), shown = Math.min(rows.length, SQ.shown);
  const nb = $('sNl');
  if (nb) {   // 알아들은 조건 칩 (×로 그 말만 빠짐)
    const hd = nb.parentElement, h0 = hd.offsetHeight; queueMicrotask(() => growEl(hd, h0, box));
    nb.hidden = !nl.chips.length;
    nb.replaceChildren(...(nl.chips.length ? [h('div', 'flex items-center gap-1.5 overflow-x-auto no-scrollbar', [h('span', 'text-[12px] font-bold text-toss-muted shrink-0 mr-0.5', '알아들은 조건')].concat(nl.chips.map(c => {
      const needLoc = c.t === '가까운 곳' && !S.here;
      return h('span', 'shrink-0 h-8 pl-3 pr-1.5 rounded-full bg-toss-act text-toss-act-ink border border-toss-act-line text-[12px] font-bold inline-flex items-center gap-0.5 whitespace-nowrap', [
        needLoc ? btn('', c.t + ' · 위치 켜기', () => goNearThen(() => drawResults())) : h('span', '', c.t),
        btn('w-6 h-6 rounded-full inline-flex items-center justify-center', ic('close', 'text-[14px]'), () => nlDrop(c.src), { 'aria-label': c.t + ' 빼기' })]);
    }))), rest.length ? h('p', 'text-[12px] font-semibold text-toss-muted truncate', `+ 남은 검색어 '${rest.join(' ')}'`) : null].filter(Boolean) : []));
  }
  const say = unk.length ? `'${unk.join(' ')}'${josa(unk[unk.length - 1], '은', '는').slice(unk[unk.length - 1].length)} 못 알아들어서 빼고 찾았어요` : '';
  const cut_ = wait > 0 && shown > 10 ? 10 : shown, els = (a, b) => rows.slice(a, b).flatMap((r, j) => { const i = a + j, e = keyed(sCard(r), r); return i === tagOnly && i > 0 ? [h('p', 'px-1 pt-2 text-[12px] font-bold text-toss-muted break-keep', `메뉴 분류로만 묶인 가게 ${rows.length - i}곳 (메뉴판엔 없을 수 있어요)`), e] : [e]; });
  const first = els(0, cut_); if (cut_ < shown) later(first[first.length - 1], () => els(cut_, shown), wait);
  box.replaceChildren(
    h('div', 'flex items-center justify-between px-1 pt-0.5', [rollKeep(h('span', 'text-[13px] font-bold text-toss-muted tabular-nums'), 'search', any ? `검색 결과 ${rows.length}곳` : `전체 ${rows.length}곳`),
      h('div', 'flex items-center gap-2.5 min-w-0', [h('span', 'text-[12px] font-semibold text-toss-muted truncate', SQ.f.near ? '내 위치 · 10km 안' : fuzzy.length ? `'${fuzzy.join(' ')}' 비슷한 말로 찾음` : ''),
        rows.some(r => nativeMenus(r).length) ? btn('text-[12px] font-bold text-toss-bluet shrink-0 inline-flex items-center gap-1 whitespace-nowrap', [ic('translate', 'text-[15px]'), h('span', '', SQ.f.nat ? '현지어 닫기' : '현지어')], () => { SQ.f.nat = !SQ.f.nat; SQ.natFlip = new Set(); drawResults(); }, { 'aria-pressed': String(!!SQ.f.nat) }) : null].filter(Boolean))]),
    say ? h('p', 'px-1 text-[12px] font-semibold text-toss-muted break-keep', say) : '',
    ...(rows.length ? first.concat(moreBox(rows.length, shown, S_PAGE, () => { SQ.shown += S_PAGE; drawResults(); }) || [])
      : [stateBox('empty', nl.chips.length ? '조건 칩의 ×를 눌러 하나씩 빼 보세요.' : '검색어나 빠른 조건을 바꿔 보세요.')]));
}

/* ───── 상세 (Stitch v2_2) ───── */
let DETAIL = null;
/** 상세 열기·닫기: 옆으로 살짝 (바보가 고른 E). 화면은 누르는 즉시 바꾸고, 앞 화면을 잠깐 고정해 겹쳐 둠.
    브라우저의 View Transitions는 늦게 시작돼 빨리 뒤로 가면 화면이 꼬여서 안 씀 */
let SIDE_END = null;   // 움직이는 중이면 바로 끝내기 (paint가 먼저 부름)
function sideMove(dir, run) {
  const el = () => $('v' + S.view[0].toUpperCase() + S.view.slice(1));
  if (SIDE_END) SIDE_END();
  const a = el(), q = a.getBoundingClientRect(); run(); const b = el(); b.classList.remove('view-in');   // 원래 있던 올라오는 움직임과 겹치지 않게
  if (calm() || a === b) return;
  const inn = dir === 'in', top = inn ? b : a, bot = inn ? a : b, o = { duration: inn ? 220 : 180, easing: 'cubic-bezier(0.22,1,0.36,1)', fill: 'both' };
  a.classList.remove('view-in'); a.hidden = false; a.inert = true; a.classList.add('side-old'); Object.assign(a.style, { top: q.top + 'px', left: q.left + 'px', width: q.width + 'px' });
  const box = a.parentElement; top.classList.add('side-top'); [document.body, box].forEach(e => e.classList.add('side-clip'));
  const f = [{ transform: 'translateX(28px)' }, { transform: 'none' }], p = [{ opacity: 0 }, { opacity: 1 }], g = [{ transform: 'none' }, { transform: 'translateX(-14px)' }];
  if (!inn) [f, g, p].forEach(z => z.reverse());
  const x = [top.animate(p, o)].concat([...top.children].map(c => c.animate(f, o)), [...bot.children].map(c => c.animate(g, o)));   // 화면째로 밀면 아래 고정 막대가 튀어서 칸마다 밀음
  SIDE_END = () => {
    SIDE_END = null; x.forEach(k => k.cancel());
    a.hidden = a !== el(); a.inert = false; a.classList.remove('side-old'); Object.assign(a.style, { top: '', left: '', width: '' });
    top.classList.remove('side-top'); [document.body, box].forEach(e => e.classList.remove('side-clip'));
  };
  const end = SIDE_END; setTimeout(() => { if (SIDE_END === end) end(); }, o.duration + 20);
}
/** 하단 탭 전환 (바보): 맛집은 왼쪽, 여행은 오른쪽에 나란히 있는 듯 화면이 통째로 미끄러짐. 하단 막대는 가만히 */
function pageSlide(run) {
  if (SIDE_END) SIDE_END();
  const el = () => S.view === 'list' ? $('vList') : S.view === 'trip' ? $('vTrip') : null;
  const a = el(); if (a) a.getAnimations({ subtree: true }).forEach(x => { if (x.effect.getComputedTiming().endTime !== Infinity) x.finish(); });   // 자라던 칸은 먼저 끝내고 미끄러짐
  const q = a && a.getBoundingClientRect(); run(); const b = el();
  if (!a || !b || a === b || calm()) return;
  b.classList.remove('view-in');
  const to = b === $('vTrip') ? 1 : -1, box = a.parentElement, o = { duration: 320, easing: 'cubic-bezier(0.32,0.72,0,1)', fill: 'both' };
  a.classList.remove('view-in'); a.hidden = false; a.inert = true; a.classList.add('side-old'); Object.assign(a.style, { top: q.top + 'px', left: q.left + 'px', width: q.width + 'px' });
  box.classList.add('tab-clip');
  const x = [a.animate([{ transform: 'none' }, { transform: `translateX(${-100 * to}%)` }], o), b.animate([{ transform: `translateX(${100 * to}%)` }, { transform: 'none' }], o)];
  const end = SIDE_END = () => {
    SIDE_END = null; x.forEach(k => k.cancel());
    a.hidden = a !== el(); a.inert = false; a.classList.remove('side-old'); Object.assign(a.style, { top: '', left: '', width: '' });
    box.classList.remove('tab-clip');
  };
  setTimeout(() => { if (SIDE_END === end) end(); }, o.duration + 20);
}
let LITE = false;   // 상세를 여는 순간엔 위쪽 칸만, 아래(메뉴·기록 폼)는 다 들어온 뒤에
function openDetail(r) { sideMove('in', () => { DETAIL = r; show('detail'); LITE = true; try { drawDetail(); } finally { LITE = false; } window.scrollTo(0, 0); }); }
function backTransition(run) { if (!['detail', 'search'].includes(S.view) || BASE.jump) return run(); sideMove('out', run); }
/** 영업시간: 요일별 줄, 오늘은 진하게 + '오늘' 표시 */
