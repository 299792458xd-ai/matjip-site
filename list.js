'use strict';
/* 맛집 탭 (Stitch v2_4 리스트 · v2_1 검색 · v2_2 상세 · v2_7 시트)
   우리DB + 유튜브·기타(우리DB에 없는 가게만)를 한 점수로 섞어 정렬 */

const PAGE = 40;
const L = { scope: 'all', rad: 10, radAuto: true, radUsed: 0, cult: '', tags: [], park: false, mine: false, sort: 'rec', src: 'all', shown: PAGE };
const CULTS = [['', '전체', 'restaurant_menu'], ['한식', '한식', 'rice_bowl'], ['중식', '중식', 'f:중식'], ['일식', '일식', 'ramen_dining'], ['양식', '양식', 'dinner_dining'], ['아시안', '아시안', 'f:아시안'], ['기타·퓨전', '기타·퓨전', 'f:기타·퓨전']];
const SORTS = [['rec', '추천순 (평점·주차·내 기록 종합)'], ['near', '가까운 거리순'], ['rate', '평점 높은순 (리뷰 수 반영)'], ['recent', '최근 방문순']];
const SORT_SHORT = { rec: '추천순', near: '거리순', rate: '평점순', recent: '최근 방문순' };
const ETC_FOOD = /카페|디저트|호텔 안 식당|^식당/;   // 기타 탭에서 맛집 목록에 넣는 구분
const TEXT_COLS = ['이름', '지점', '식당', '권역', '시군', '동네', '근처키워드', '음식문화', '메뉴', '메뉴태그', '대표메뉴', '업종', '구분', '주소', '유튜버설명', '채널'];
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
  POOL = out; POOL_SRC = src;
  return out;
}
function resetPool() { POOL = null; }
const ytCount = r => { const m = String(r.평가 || '').match(/강추\s*(\d+)/); return m ? +m[1] : 0; };
const rateNum = r => Math.max(parseFloat(r.주평점) || 0, parseFloat(r.구글평점) || 0);   // 4.5↑ 필터용 (표시 숫자 기준)
/* ───── 점수 (정렬용) ─────
   평점: 카카오·구글을 각자 평균 대비 얼마나 높은지로 바꾸고 리뷰 수로 가중 평균. 리뷰 적으면 평균 쪽으로 당김.
   레빗은 지금 값이 전부 3.9라 뺌 — 진짜 값 들어오면 여기에 추가 */
const RATE_MEAN = { k: 4.0, g: 4.4 }, RATE_PRIOR = 20, RATE_CAP = 500;
const num = v => { const n = parseFloat(String(v ?? '').replace(/,/g, '')); return isFinite(n) ? n : null; };
function rateScore(r) {
  if (r._rs !== undefined) return r._rs;
  let sw = 0, ss = 0;
  for (const [p, v, n] of [['k', r.주평점, r.주평점_리뷰수], ['g', r.구글평점, r.구글_리뷰수 ?? r.구글리뷰수]]) {
    const x = num(v); if (x == null || x <= 0) continue;
    const c = num(n) || 0, m = RATE_MEAN[p];
    ss += ((x * c + m * RATE_PRIOR) / (c + RATE_PRIOR) - m) * (Math.min(c, RATE_CAP) + 1); sw += Math.min(c, RATE_CAP) + 1;
  }
  return (r._rs = sw ? ss / sw : null);
}
function ytScore(r) {
  const t = String(r.평가 || ''), g = k => +((t.match(new RegExp(k + '\\s*(\\d+)')) || [])[1] || 0);
  return 0.12 * g('강추') + 0.06 * g('좋음') - 0.12 * g('아쉬움') + 0.03 * Math.log2(num(r.언급수) || 1);
}
const PARK_PT = { shop: 0.15, near: 0.03, no: -0.12, unk: 0 };
/** 추천 점수 = 평점 + 주차 + 우리DB + 내 기록 */
function recScore(r) {
  const k = keyOf(r), rs = rateScore(r);
  let s = isDb(r) ? (rs != null ? rs : -0.15) + 0.10 : (rs != null ? rs - 0.05 : -0.25 + ytScore(r));
  s += PARK_PT[parkOf(r).k] || 0;
  const mr = myRate(k); if (mr) s += (mr - 3.5) * 0.3;
  if (markOf(k)) s += 0.10;
  const last = visitsOf(k)[0]; if (last && last.again === '비추') s -= 0.5; else if (last && last.again === '재방문') s += 0.1;
  if (/폐업/.test(r.영업상태 || '')) s -= 5;
  return s;
}
const lastDate = r => { const v = visitsOf(keyOf(r))[0]; return v ? (v.date || '') + (v.time || '') : ''; };

function passes(r, f) {
  if (f.src === 'db' && !isDb(r)) return false;
  if (f.src === 'yt' && isDb(r)) return false;
  if (f.cult && cultOf(r) !== f.cult) return false;
  if (f.tags && f.tags.length && !tagsOf(r).some(t => f.tags.includes(t))) return false;
  if (f.park && parkOf(r).k !== 'shop') return false;
  if (f.mine && !myRate(keyOf(r))) return false;
  if (f.visited === true && !visitsOf(keyOf(r)).length) return false;
  if (f.visited === false && visitsOf(keyOf(r)).length) return false;
  if (f.r45 && rateNum(r) < 4.5) return false;
  if (f.saved && !markOf(keyOf(r))) return false;
  if (f.meat && !tagsOf(r).includes('고기구이')) return false;
  return true;
}
function sortRows(rows, sort, mine) {
  const by = {
    rec: (a, b) => b._sc - a._sc,
    near: (a, b) => (km(a) ?? 1e9) - (km(b) ?? 1e9),
    rate: (a, b) => (rateScore(b) ?? -9) - (rateScore(a) ?? -9) || b._sc - a._sc,
    recent: (a, b) => lastDate(b).localeCompare(lastDate(a))
  };
  rows.forEach(r => { r._sc = recScore(r); });
  const f = mine ? (a, b) => myRate(keyOf(b)) - myRate(keyOf(a)) || by.rec(a, b) : by[sort] || by.rec;
  return rows.slice().sort(f);
}
/** 맛집 탭 목록 (내 주변이면 반경 10km, 5곳 안 되면 20 → 50km → 전체로 넓힘) */
function listRows() {
  const all = pool().filter(r => passes(r, L));
  let rad = 0, rows = all;
  if (L.scope === 'near' && S.here) {
    const within = d => d ? all.filter(r => { const k = km(r); return k != null && k <= d; }) : all;
    rad = L.rad; rows = within(rad);
    if (L.radAuto) for (const nx of [20, 50, 0]) { if (rows.length >= 5) break; if (nx && nx <= rad) continue; rad = nx; rows = within(rad); }
  }
  L.radUsed = rad;
  return sortRows(rows, L.scope === 'near' && L.sort === 'rec' ? 'near' : L.sort, L.mine);
}

/* ───── 카드 (Stitch v2_4) ───── */
function parkBadge(r, size) {
  const p = parkOf(r);
  return h('span', `${size === 's' ? 'w-8 h-8' : 'w-9 h-9'} rounded-xl ${PARK_BOX[p.k]} inline-flex items-center justify-center shrink-0`, ic('local_parking', size === 's' ? 'text-[18px]' : 'text-[20px]'), { title: p.t, 'aria-label': p.t, role: 'img' });
}
function markBtn(r, cls) {
  const on = !!markOf(keyOf(r));
  return btn((cls || 'w-9 h-9 rounded-xl') + ' inline-flex items-center justify-center ' + (on ? 'bg-toss-blue-soft text-toss-bluet' : 'text-toss-muted'), ic(on ? 'bookmark-f' : 'bookmark', 'text-[22px]'),
    e => { e.stopPropagation(); toggleMark(r); }, { 'aria-label': on ? '저장 해제' : '저장', 'aria-pressed': String(on) });
}
function subLine(r, opt) {
  const k = keyOf(r), vs = visitsOf(k), mr = myRate(k), parts = [h('span', 'truncate', join(kText(km(r)), areaOf(r), opt && opt.cult ? cafeOf(r) || cultOf(r) : ''))];
  if (vs.length) {
    parts.push(h('span', '', '·'));
    const cnt = [ic('check_circle', 'text-[14px]'), h('span', '', String(vs.length))];
    parts.push(opt && opt.expand ? btn('font-semibold text-toss-ink inline-flex items-center gap-0.5 shrink-0', cnt.concat(ic('expand_more', 'text-[15px] text-toss-muted')), opt.expand, { 'aria-label': `방문 ${vs.length}회 펼치기`, 'aria-expanded': 'false' })
      : h('span', 'inline-flex items-center gap-0.5 font-semibold text-toss-ink shrink-0', cnt, { 'aria-label': `방문 ${vs.length}회` }));
  }
  if (mr) parts.push(h('span', '', '·'), h('span', 'inline-flex items-center gap-0.5 font-semibold text-toss-ink shrink-0', [ic('pets-f', 'text-[13px] text-toss-navy'), h('span', '', mr.toFixed(1))], { 'aria-label': `내 평점 ${mr}` }));
  return h('div', 'flex items-center gap-1.5 min-w-0 text-[12px] text-toss-muted mt-0.5 tabular-nums whitespace-nowrap', parts);
}
function visitRow(v) {
  return h('p', '', [h('span', 'font-bold text-toss-ink', mdDot(v.date) || '날짜 없음'), join('', v.who) ? ' · ' + v.who : '', v.again ? ' · ' : '',
    v.again ? h('span', 'font-bold ' + (v.again === '재방문' ? 'text-toss-bluet' : 'text-toss-ink'), v.again) : '', (v.menu || v.memo) ? ' · ' + cut(v.menu || v.memo, 24) : '']);
}
function card(r) {
  const k = keyOf(r), p = parkOf(r), vs = visitsOf(k), [mi, ml] = menuLabel(r), mt = menuText(r);
  const prev = h('div', 'bg-toss-fill rounded-2xl p-3.5 flex flex-col gap-1.5 text-[13px] text-toss-body tabular-nums', vs.slice(0, 3).map(visitRow)); prev.hidden = true;
  const expand = e => { e.stopPropagation(); prev.hidden = !prev.hidden; e.currentTarget.setAttribute('aria-expanded', String(!prev.hidden)); };
  const name = fullName(r);
  const rateRow = isDb(r)
    ? h('span', 'inline-flex items-center gap-1 font-semibold text-toss-ink min-w-0 truncate', [ic('star-f', 'text-[16px] text-toss-star shrink-0'), h('span', 'truncate', rateLine(r) || '평점 정보 없음')])
    : h('span', 'inline-flex items-center gap-1.5 font-bold text-toss-ink min-w-0 text-[13px]', [ic('smart_display-f', 'text-[20px] text-toss-red shrink-0'), h('span', 'truncate', ytWord(r))]);
  const c = h('article', 'bg-toss-card rounded-3xl p-5 flex flex-col gap-3.5 cursor-pointer', [
    h('div', 'flex items-start justify-between gap-2.5', [
      h('div', 'flex items-start gap-3 min-w-0 flex-1', [
        h('div', 'w-12 h-12 rounded-2xl bg-toss-fill text-toss-ink flex items-center justify-center shrink-0', ic(foodIcon(r), 'text-[26px]')),
        h('div', 'min-w-0 flex-1', [h('h2', `${name.length > 12 ? 'text-[18px]' : 'text-[20px]'} font-bold text-toss-ink leading-snug line-clamp-2 break-keep`, name), subLine(r, { expand: vs.length ? expand : null })])
      ]),
      h('div', 'flex items-center gap-1 shrink-0', [parkBadge(r), markBtn(r)])
    ]),
    prev,
    h('div', 'flex items-center justify-between gap-2 text-[12px] tabular-nums', [rateRow, h('span', `${PARK_TXT[p.k]} shrink-0 whitespace-nowrap`, p.t)]),
    h('div', 'border-t border-toss-line pt-3 flex flex-col gap-2', [
      h('div', 'flex items-start gap-3', [
        h('span', 'shrink-0 inline-flex items-center gap-1 text-[13px] font-bold text-toss-muted pt-0.5', [ic(mi, 'text-[17px]'), h('span', '', ml)]),
        h('p', 'flex-1 min-w-0 text-[15px] text-toss-ink leading-relaxed font-medium break-keep', mt || '-')
      ]),
      h('div', 'flex items-center justify-between', [h('span', 'text-[13px] text-toss-muted tabular-nums', priceOf(r)),
        btn('w-9 h-8 rounded-xl bg-toss-fill text-toss-body inline-flex items-center justify-center', ic('more_horiz', 'text-[20px]'), e => { e.stopPropagation(); moreSheet(r); }, { 'aria-label': name + ' 더보기' })])
    ]),
    h('div', 'grid grid-cols-2 gap-2.5 pt-0.5', [
      btn('min-h-12 px-4 rounded-2xl bg-toss-blue-soft text-toss-bluet text-[16px] font-bold inline-flex items-center justify-center gap-1.5', [ic('directions', 'text-[20px]'), h('span', '', '길찾기')], e => { e.stopPropagation(); openUrl(routeUrl(ptOf(r))); }),
      tripBtn(r)
    ])
  ]);
  c.addEventListener('click', () => openDetail(r));
  return c;
}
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
  if (L.park) chip('주차 가능', () => { L.park = false; });
  if (L.mine) chip('내 평점', () => { L.mine = false; });
  if (L.cult) chip(L.cult, () => { L.cult = ''; });
  L.tags.forEach(t => chip(t, () => { L.tags = L.tags.filter(x => x !== t); }));
  if (L.src !== 'all') chip(L.src === 'db' ? '우리DB만' : '유튜브만', () => { L.src = 'all'; });
  if (L.sort !== 'rec') chip(SORT_SHORT[L.sort], () => { L.sort = 'rec'; });
  return out;
}
function quad(icon, label, on, act, fillIcon) {
  return btn('h-14 flex flex-col items-center justify-center gap-1 rounded-2xl border transition-colors ' + (on ? 'bg-toss-act text-toss-act-ink border-toss-act-line' : 'bg-toss-fill text-toss-body border-transparent'),
    [ic(icon, 'text-[20px] ' + (on ? '' : fillIcon ? 'text-toss-navy' : '')), h('span', 'text-[12px] whitespace-nowrap ' + (on ? 'font-bold' : 'font-semibold'), label)], act, { 'aria-pressed': String(on) });
}
function topBar(title, icon) {
  return h('div', 'flex items-center justify-between gap-2', [
    h('div', 'flex items-center gap-2 min-w-0', [h('span', 'w-8 h-8 rounded-xl bg-toss-blue-soft text-toss-bluet inline-flex items-center justify-center shrink-0', ic(icon, 'text-[20px]')), h('span', 'text-[18px] font-bold text-toss-ink whitespace-nowrap', title)]),
    h('div', 'flex items-center gap-1.5 shrink-0', [
      btn('min-h-9 px-3 rounded-full bg-toss-fill text-toss-ink text-[13px] font-bold inline-flex items-center gap-1 whitespace-nowrap', [ic('map', 'text-[15px] text-toss-green'), h('span', '', '기본 지도: ' + MAPS[mapPref()]), ic('expand_more', 'text-[15px] text-toss-muted')], mapSheet),
      btn('min-h-9 min-w-9 rounded-full bg-toss-fill text-toss-body inline-flex items-center justify-center shrink-0', ic('settings', 'text-[20px]'), settingsSheet, { 'aria-label': '설정' })
    ])
  ]);
}
function drawHead(n) {
  const near = L.scope === 'near' && S.here;
  const title = !S.data.db ? '맛집 불러오는 중' : near ? `내 주변 맛집 ${n}곳` : `맛집 ${n}곳`;
  const sum = join(L.park && '주차', L.mine ? '내 평점순' : SORT_SHORT[near && L.sort === 'rec' ? 'near' : L.sort], near && L.radUsed && `${L.radUsed}km 안`, near && !L.radUsed && '전체로 넓힘');
  const chips = activeChips();
  const total = pool().length;
  const head = h('header', 'bg-toss-card px-5 pt-5 pb-4 rounded-b-3xl flex flex-col gap-3.5', [
    topBar('맛집', 'restaurant-f'),
    h('div', 'flex items-baseline justify-between gap-2', [h('h1', 'text-[23px] leading-snug font-bold text-toss-ink break-keep tabular-nums', title), h('span', 'text-[12px] font-semibold text-toss-muted shrink-0', sum)]),
    h('label', 'flex items-center gap-2.5 bg-toss-fill rounded-2xl px-4 min-h-12 cursor-text', [ic('search', 'text-[20px] text-toss-muted'),
      h('input', 'w-full bg-transparent border-0 p-0 text-[15px] text-toss-ink placeholder:text-toss-muted', null, { type: 'search', readonly: true, placeholder: '가게, 동네, 메뉴 이름으로 검색', 'aria-label': '검색 열기', on: { focus: e => { e.target.blur(); openSearch(); }, click: openSearch } })]),
    seg([['near', '내 주변 보기', 'near_me'], ['all', `전체 지역 (${total})`, 'public']], L.scope, v => v === 'near' ? goNear() : (L.scope = 'all', L.shown = PAGE, drawList())),
    h('div', 'grid grid-cols-4 gap-1.5', [
      quad('pets-f', '내 평점', L.mine, () => { L.mine = !L.mine; L.shown = PAGE; drawList(); }, true),
      quad('restaurant_menu', L.tags.length ? `메뉴 ${L.tags.length} ▾` : '메뉴 ▾', !!L.tags.length || L.src !== 'all', menuSheet),
      quad('sort', SORT_SHORT[L.sort] + ' ▾', L.sort !== 'rec', sortSheet),
      quad('local_parking', '주차', L.park, () => { L.park = !L.park; L.shown = PAGE; drawList(); })
    ]),
    h('div', 'flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-0.5', CULTS.map(([v, t, i]) => {
      const on = L.cult === v;
      return btn('shrink-0 h-9 px-3 rounded-full text-[12px] inline-flex items-center gap-1 ' + (on ? 'bg-toss-sel text-toss-sel-ink font-bold' : 'bg-toss-fill text-toss-ink font-semibold'), [ic(i, 'text-[15px]'), h('span', '', t)], () => { L.cult = v; L.shown = PAGE; drawList(); }, { 'aria-pressed': String(on) });
    })),
    chips.length ? h('div', 'flex items-center justify-between gap-2 pt-2 border-t border-toss-line', [
      h('div', 'flex items-center gap-1.5 overflow-x-auto no-scrollbar', [h('span', 'text-[11px] font-bold text-toss-muted shrink-0 mr-0.5', '적용됨')].concat(chips)),
      btn('shrink-0 text-[12px] font-semibold text-toss-muted whitespace-nowrap', '초기화', resetFilters)
    ]) : null
  ]);
  $('lHead').replaceWith(Object.assign(head, { id: 'lHead' }));
}
function resetFilters() { Object.assign(L, { cult: '', tags: [], park: false, mine: false, sort: 'rec', src: 'all', shown: PAGE }); drawList(); }

/* ───── 상태 화면 (Stitch v2_3) ───── */
function stateBox(kind, msg) {
  if (kind === 'load') return h('section', 'bg-toss-card rounded-3xl p-5 flex flex-col gap-3', [
    h('div', 'flex items-center gap-2 text-[13px] font-semibold text-toss-muted', [h('span', 'w-4 h-4 rounded-full border-2 border-toss-line border-t-toss-blue animate-spin inline-block'), h('span', '', msg || '맛집 목록을 불러오는 중...')]),
    h('div', 'flex items-center gap-3 animate-pulse', [h('div', 'w-11 h-11 rounded-2xl bg-toss-fill shrink-0'), h('div', 'flex-1 flex flex-col gap-2', [h('div', 'h-4 w-2/3 rounded-lg bg-toss-fill'), h('div', 'h-3 w-1/2 rounded-lg bg-toss-fill')])]),
    h('div', 'h-10 rounded-2xl bg-toss-fill animate-pulse')]);
  if (kind === 'empty') return h('section', 'bg-toss-card rounded-3xl p-6 flex flex-col items-center text-center gap-3', [
    h('div', 'w-12 h-12 rounded-2xl bg-toss-fill text-toss-muted flex items-center justify-center', ic('search_off', 'text-[26px]')),
    h('div', 'flex flex-col gap-1', [h('h2', 'text-[17px] font-bold text-toss-ink', '조건에 맞는 맛집이 없어요'), h('p', 'text-[13px] text-toss-muted', msg || '선택한 필터나 검색어를 바꾸면 더 많은 가게가 나와요.')]),
    btn('min-h-11 px-5 rounded-2xl bg-toss-blue-soft text-toss-bluet text-[14px] font-bold', '필터 초기화', () => { resetFilters(); if (S.view === 'search') { SQ.f = {}; drawSearch(); } })]);
  return h('section', 'bg-toss-card rounded-3xl p-6 flex flex-col items-center text-center gap-3', [
    h('div', 'w-12 h-12 rounded-2xl bg-toss-red-soft text-toss-red flex items-center justify-center', ic('wifi_off', 'text-[26px]')),
    h('div', 'flex flex-col gap-1', [h('h2', 'text-[17px] font-bold text-toss-ink', '데이터를 불러오지 못했어요'), h('p', 'text-[13px] text-toss-muted break-keep', msg || '네트워크 상태를 확인한 뒤 다시 시도해 주세요.')]),
    btn('min-h-11 px-6 rounded-2xl bg-toss-sel text-toss-sel-ink text-[14px] font-bold inline-flex items-center gap-1.5', [ic('refresh', 'text-[18px]'), h('span', '', '재시도')], () => loadAll(true))]);
}

function drawList() {
  if (S.view !== 'list') return;
  const box = $('lList');
  if (!S.data.db) { drawHead(0); box.replaceChildren(S.err ? stateBox('err', S.err) : stateBox('load')); return; }
  const rows = listRows();
  drawHead(rows.length);
  const note = S.src.db ? h('p', 'px-1 text-[12px] font-semibold text-toss-muted', S.src.db) : null;
  if (!rows.length) return box.replaceChildren(...[note, stateBox('empty', L.scope === 'near' ? '내 주변에 맞는 곳이 없어요. 전체 지역으로 바꿔 보세요.' : '')].filter(Boolean));
  const list = rows.slice(0, L.shown).map(card);
  // 우리DB 다음에 유튜브 가게가 시작하는 곳에 구분 줄
  if (rows.length > L.shown) list.push(btn('min-h-12 rounded-2xl bg-toss-card text-toss-ink text-[15px] font-bold', `더 보기 (${rows.length - L.shown}곳 더)`, () => { L.shown += PAGE; drawList(); }));
  box.replaceChildren(...[note].concat(list).filter(Boolean));
}

function goNear() {
  if (S.here) { L.scope = 'near'; L.shown = PAGE; return drawList(); }
  if (!navigator.geolocation) return toast('이 브라우저는 위치를 못 써요');
  toast('내 위치 찾는 중…');
  navigator.geolocation.getCurrentPosition(p => {
    S.here = [p.coords.latitude, p.coords.longitude];   // 위치는 이 화면 메모리에만, 어디에도 안 보냄
    L.scope = 'near'; L.rad = 10; L.radAuto = true; L.shown = PAGE; refresh();
  }, err => toast({ 1: '위치 권한이 꺼져 있어요 — 폰 설정에서 이 사이트 위치 허용', 2: '지금 위치를 못 잡았어요 — 잠시 뒤 다시', 3: '위치 찾는 데 시간 초과 — 다시 눌러 줘' }[err.code] || '위치를 못 가져왔어요'),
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
    hid ? btn('w-full min-h-11 px-3.5 rounded-2xl bg-toss-fill text-toss-ink text-[15px] font-semibold flex items-center gap-2.5', [ic('refresh', 'text-[20px] text-toss-body'), h('span', '', `목록에서 뺀 가게 ${hid}곳 다시 보기`)], () => { lsW('matjip.hidden', []); resetPool(); closeSheet(); refresh(); toast('다시 보이게 했어요'); }) : null,
    btn('w-full min-h-11 px-3.5 rounded-2xl bg-toss-fill text-toss-ink text-[15px] font-semibold flex items-center gap-2.5', [ic('key', 'text-[20px] text-toss-body'), h('span', '', '연결 · 데이터 · 가족 초대')], () => { closeSheet('reuse'); openSetup(''); }),
    h('p', 'text-[12px] text-toss-muted text-center', `사이트 v${VER} · 웹 앱 ${S.app ? 'v' + S.app : '연결 전'}` + (S.role === 'w' ? ' · 쓰기 열쇠' : S.conn ? ' · 가족(읽기) 열쇠' : ''))
  ]);
}
function sortSheet() {
  sheet('정렬 기준', null, [h('div', 'flex flex-col divide-y divide-toss-line text-[15px]', SORTS.map(([v, t]) =>
    btn('py-3 flex items-center justify-between ' + (L.sort === v ? 'text-toss-bluet font-bold' : 'text-toss-ink font-medium'), [h('span', '', t), L.sort === v ? ic('check', 'text-[20px]') : null], () => {
      L.sort = v; L.shown = PAGE; closeSheet(); if (v === 'near' && !S.here) goNear(); else drawList();
    })))]);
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
  const drawSrc = () => srcSeg.replaceChildren(seg([['all', '전체'], ['db', '우리DB만'], ['yt', '유튜브만']], src, v => { src = v; drawSrc(); }));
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
    row('content_copy', '가게 정보 · 주소 복사', () => copy(shareText(r), '가게 정보 복사했어요')),
    row('delete', '내 목록에서 빼기 (숨김)', () => { lsW('matjip.hidden', [...hidden(), keyOf(r)]); resetPool(); refresh(); toast('목록에서 뺐어요 — 설정에서 다시 볼 수 있어요'); }, true)
  ])]);
}
function shareText(r) {
  return [fullName(r), r.주소, menuText(r) && '메뉴: ' + menuText(r), parkOf(r).t, placeUrl(mapPref(), r)].filter(Boolean).join('\n');
}

/* ───── 검색 화면 (Stitch v2_1) ───── */
const SQ = { q: '', f: {} };
const QUICK = [['한식', 'rice_bowl', { cult: '한식' }], ['일식', 'ramen_dining', { cult: '일식' }], ['양식', 'dinner_dining', { cult: '양식' }], ['중식', 'f:중식', { cult: '중식' }],
  ['고기·구이', 'outdoor_grill', { meat: true }], ['방문함', 'check_circle', { visited: true }], ['미방문', 'explore', { visited: false }], ['4.5+', 'star', { r45: true }], ['저장됨', 'bookmark', { saved: true }]];
const recent = () => lsJ('matjip.recent', []);
function addRecent(q) { q = q.trim(); if (q.length < 1) return; lsW('matjip.recent', [q].concat(recent().filter(x => x !== q)).slice(0, 10)); }
function openSearch() { show('search'); drawSearch(true); }
function sFilter() {
  const f = Object.assign({}, SQ.f);
  QUICK.forEach(([t, , cond]) => { if (SQ.f[t]) Object.assign(f, cond); });
  if (SQ.f.방문함 && SQ.f.미방문) delete f.visited;
  return f;
}
function sResults() {
  let rows = pool().filter(r => passes(r, sFilter()));
  if (SQ.f.near && S.here) rows = rows.filter(r => { const d = km(r); return d != null && d <= 10; });
  const found = search(rows, SQ.q, TEXT_COLS);
  const hit = found.nameHit;
  return { rows: sortRows(found.rows, SQ.f.near ? 'near' : 'rec', SQ.f.mine).sort((a, b) => hit ? hit.has(b) - hit.has(a) : 0), fuzzy: found.fuzzy };
}
function drawSearch(focus) {
  const v = $('vSearch');
  const tg = (id, icon, label, color, fill) => {
    const on = !!SQ.f[id];
    return btn('h-9 px-3 rounded-full text-[12px] inline-flex items-center gap-1 whitespace-nowrap transition-colors ' + (on ? PICK_ON : 'bg-toss-fill text-toss-ink font-semibold'),
      [ic(fill ? icon + '-f' : icon, 'text-[15px] ' + (on ? '' : color)), h('span', '', label)], () => {
        if (id === 'near' && !S.here) return goNearThen(() => { SQ.f.near = true; drawSearch(); });
        SQ.f[id] = !on; drawSearch();
      }, { 'aria-pressed': String(on) });
  };
  const inp = h('input', 'w-full bg-transparent border-0 p-0 text-[15px] font-medium text-toss-ink placeholder:text-toss-muted', null, { type: 'search', value: SQ.q, placeholder: '가게, 동네, 메뉴 이름으로 검색', enterkeyhint: 'search', 'aria-label': '검색어' });
  let recT = 0;   // 폰은 엔터를 잘 안 눌러서: 1.5초 멈추면 최근 검색에 저장 (두 글자 이상)
  inp.addEventListener('input', () => { SQ.q = inp.value; drawResults(); clearTimeout(recT); recT = setTimeout(() => { if (SQ.q.trim().length >= 2) addRecent(SQ.q); }, 1500); });
  inp.addEventListener('blur', () => { if (SQ.q.trim().length >= 2) addRecent(SQ.q); drawRecent(); });
  inp.addEventListener('keydown', e => { if (e.key === 'Enter') { addRecent(SQ.q); inp.blur(); drawRecent(); } });
  const rec = h('div', 'flex items-center gap-1.5 overflow-x-auto no-scrollbar');
  const drawRecent = () => rec.replaceChildren(...(recent().length ? recent().map(q => h('span', 'shrink-0 h-8 pl-3 pr-1.5 rounded-full border border-toss-line bg-toss-card text-toss-body text-[12px] font-medium inline-flex items-center gap-0.5 whitespace-nowrap', [
    btn('', q, () => { SQ.q = q; inp.value = q; drawResults(); }),
    btn('w-5 h-5 rounded-full text-toss-muted inline-flex items-center justify-center', ic('close', 'text-[14px]'), () => { lsW('matjip.recent', recent().filter(x => x !== q)); drawRecent(); }, { 'aria-label': q + ' 지우기' })])) : [h('span', 'text-[12px] text-toss-muted', '아직 없어요')]));
  drawRecent();
  v.replaceChildren(
    h('header', 'bg-toss-card px-5 pt-4 pb-3.5 rounded-b-3xl flex flex-col gap-3', [
      h('div', 'flex items-center gap-2', [btn('min-h-11 min-w-11 rounded-2xl text-toss-ink inline-flex items-center justify-center shrink-0 -ml-2', ic('arrow_back', 'text-[22px]'), () => history.back(), { 'aria-label': '뒤로' }),
        h('label', 'flex-1 flex items-center gap-2.5 bg-toss-fill rounded-2xl px-4 min-h-12', [ic('search', 'text-[20px] text-toss-muted'), inp])]),
      h('div', 'flex items-center justify-between gap-2', [
        h('div', 'flex items-center gap-1.5', [tg('near', 'near_me', '내 위치', 'text-toss-bluet'), tg('park', 'local_parking', '주차', 'text-toss-green'), tg('mine', 'pets', '내 평점', 'text-toss-navy', true)]),
        btn('h-9 w-9 rounded-full bg-toss-fill text-toss-body inline-flex items-center justify-center shrink-0', ic('restart_alt', 'text-[18px]'), () => { SQ.f = {}; SQ.q = ''; drawSearch(); }, { 'aria-label': '필터 초기화', title: '필터 초기화' })]),
      h('div', 'flex flex-col gap-1.5', [h('div', 'flex items-center justify-between', [h('span', 'text-[12px] font-bold text-toss-muted', '최근 검색'), btn('text-[12px] font-semibold text-toss-muted', '전체 삭제', () => { lsW('matjip.recent', []); drawRecent(); })]), rec]),
      h('div', 'flex flex-col gap-1.5', [h('span', 'text-[12px] font-bold text-toss-muted', '빠른 조건'), h('div', 'flex items-center gap-1.5 overflow-x-auto no-scrollbar', QUICK.map(([t, i]) => {
        const on = !!SQ.f[t];
        return btn('shrink-0 h-9 px-3 rounded-full text-[12px] inline-flex items-center gap-1 whitespace-nowrap transition-colors ' + (on ? PICK_ON : 'bg-toss-fill text-toss-ink font-semibold'), [ic(i, 'text-[15px]'), h('span', '', t)], () => { SQ.f[t] = !on; drawSearch(); }, { 'aria-pressed': String(on) });
      }))])
    ]),
    h('main', 'px-4 flex flex-col gap-2.5', null, { id: 'sList' }));
  drawResults();
  if (focus) setTimeout(() => inp.focus(), 50);
}
function goNearThen(f) {
  if (!navigator.geolocation) return toast('이 브라우저는 위치를 못 써요');
  navigator.geolocation.getCurrentPosition(p => { S.here = [p.coords.latitude, p.coords.longitude]; f(); }, () => toast('위치를 못 가져왔어요 (권한 확인)'), { timeout: 15000, maximumAge: 300000 });
}
function sCard(r) {
  const p = parkOf(r), [mi] = menuLabel(r);
  const c = h('article', 'bg-toss-card rounded-3xl p-4 flex flex-col gap-2.5 cursor-pointer', [
    h('div', 'flex items-center justify-between gap-3', [
      h('div', 'flex items-center gap-3 min-w-0 flex-1', [h('div', 'w-11 h-11 rounded-2xl bg-toss-fill text-toss-ink flex items-center justify-center shrink-0', ic(foodIcon(r), 'text-[22px]')),
        h('div', 'min-w-0 flex-1', [h('h2', 'text-[17px] font-bold text-toss-ink truncate', fullName(r)), subLine(r, { cult: true })])]),
      h('div', 'flex items-center gap-1.5 shrink-0', [parkBadge(r, 's'), ic('chevron_right', 'text-[20px] text-toss-muted')])]),
    h('div', 'flex items-center justify-between gap-2 text-[12px] tabular-nums pt-2 border-t border-toss-line', [
      isDb(r) ? h('span', 'inline-flex items-center gap-1 font-semibold text-toss-ink min-w-0 truncate', [ic('star-f', 'text-[15px] text-toss-star shrink-0'), h('span', 'truncate', rateLine(r) || '평점 정보 없음')])
        : h('span', 'inline-flex items-center gap-1 font-semibold text-toss-ink min-w-0 truncate', [ic('smart_display-f', 'text-[16px] text-toss-red shrink-0'), h('span', 'truncate', ytWord(r))]),
      h('span', PARK_TXT[p.k] + ' shrink-0 whitespace-nowrap', p.t)]),
    menuText(r) ? h('p', 'flex items-center gap-1.5 text-[13px] text-toss-body min-w-0 break-keep', [ic(mi, 'text-[15px] shrink-0'), h('span', 'truncate', menuText(r))]) : null
  ]);
  c.addEventListener('click', () => { if (SQ.q.trim()) addRecent(SQ.q); openDetail(r); });
  return c;
}
function drawResults() {
  const box = $('sList'); if (!box) return;
  if (!S.data.db) return box.replaceChildren(stateBox('load'));
  const { rows, fuzzy } = sResults();
  const any = SQ.q.trim() || Object.values(SQ.f).some(Boolean);
  box.replaceChildren(
    h('div', 'flex items-center justify-between px-1 pt-0.5', [h('span', 'text-[13px] font-bold text-toss-muted tabular-nums', any ? `검색 결과 ${rows.length}곳` : `전체 ${rows.length}곳`),
      h('span', 'text-[12px] font-semibold text-toss-muted', SQ.f.near ? '내 위치 · 10km 안' : fuzzy.length ? `'${fuzzy.join(' ')}' 비슷한 말로 찾음` : '')]),
    ...(rows.length ? rows.slice(0, 60).map(sCard) : [stateBox('empty', '검색어나 빠른 조건을 바꿔 보세요.')]));
}

/* ───── 상세 (Stitch v2_2) ───── */
let DETAIL = null;
function openDetail(r) { DETAIL = r; show('detail'); drawDetail(); window.scrollTo(0, 0); }
/** 영업시간: 요일별 줄, 오늘은 진하게 + '오늘' 표시 */
function hoursRow(r) {
  const raw = String(r.영업시간 || ''), [main, note] = raw.split('|'), td = DAYS[new Date(today() + 'T12:00:00+09:00').getDay()];
  const lines = (main || '').split(';').map(x => x.trim()).filter(Boolean);
  const box = h('div', 'flex flex-col gap-1 text-right tabular-nums', lines.length ? lines.map(l => {
    const on = l.startsWith(td + ' '), day = l.split(' ')[0], [main_, ...rest] = l.slice(day.length).split(',').map(x => x.trim().replace(/(다음\s*날|익일)\s*/g, ''));
    return h('div', 'flex flex-col items-end', [
      h('p', on ? 'text-toss-ink font-bold' : 'text-toss-body font-medium', [on ? h('span', 'mr-1.5 px-1.5 py-0.5 rounded-md bg-toss-blue-soft text-toss-bluet text-[11px] font-bold', '오늘') : null, day + ' ' + main_.replace(/\s*-\s*/g, '–')]),
      rest.length ? h('p', 'text-[12px] text-toss-muted break-keep', rest.join(' · ')) : null]);
  }).concat(note ? [h('p', 'text-[12px] text-toss-muted break-keep', note.trim())] : []) : [h('p', 'text-toss-muted', '-')]);
  return h('div', 'py-2.5 flex items-start justify-between gap-3', [h('span', 'text-toss-muted font-semibold shrink-0', '영업시간'), box]);
}
function drawDetail() {
  const r = DETAIL; if (!r) return;
  const k = keyOf(r), vs = visitsOf(k), plans = plansOf(k), mr = myRate(k), p = parkOf(r), on = !!markOf(k), jp = r.나라 === '일본';
  const sec = (kids, cls) => h('section', 'mx-4 bg-toss-card rounded-3xl p-5 flex flex-col ' + (cls || 'gap-3'), kids);
  const scoreBox = (label, val, cnt, href) => h(href ? 'a' : 'div', 'bg-toss-fill rounded-2xl p-3 flex flex-col gap-1', [h('span', 'text-[11px] font-semibold text-toss-muted', label),
    h('div', 'flex items-center gap-1 tabular-nums', [ic('star-f', 'text-[16px] text-toss-star'), h('span', 'text-[16px] font-bold text-toss-ink', val || '-'), cnt ? h('span', 'text-[12px] text-toss-muted font-medium', `(${cnt})`) : null])],
    href ? { href, target: '_blank', rel: 'noopener noreferrer' } : null);
  const scores = isDb(r) ? [scoreBox(jp ? '타베로그' : '카카오맵', r.주평점, r.주평점_리뷰수, jp ? safe(r.타베로그) : safe(r.카카오맵)), scoreBox(r.레빗점수 && !r.구글평점 ? '레빗' : '구글 지도', r.구글평점 || r.레빗점수, r.구글평점 ? r.구글_리뷰수 : '', safe(r.구글맵) || safe(r.레빗링크))]
    : [scoreBox('유튜브', ytWord(r).replace('유튜버 ', ''), '', null), scoreBox('구글 지도', r.구글평점, r.구글리뷰수, safe(r.구글맵))];
  const mine = h('div', 'bg-toss-blue-soft rounded-2xl p-3 flex flex-col gap-1', [h('span', 'text-[11px] font-bold text-toss-navy', '내 평점'),
    h('div', 'flex items-center gap-1 tabular-nums', [ic('pets-f', 'text-[16px] text-toss-navy'), h('span', 'text-[16px] font-bold text-toss-navy', mr ? mr.toFixed(1) : '-'), h('span', 'text-[12px] text-toss-navy font-medium', '/5')])]);
  // 방문 기록
  const list = h('div', 'flex flex-col divide-y divide-toss-line text-[14px]');
  plans.forEach(v => list.append(btn('py-3 flex flex-col gap-1 tabular-nums text-left', [h('div', 'flex items-center gap-1.5', [h('span', 'px-2 py-0.5 rounded-lg bg-toss-blue-soft text-toss-bluet text-[12px] font-bold', (v.date || '') < today() ? '지난 예정' : '예정'), h('span', 'font-bold text-toss-ink', join(dotDate(v.date), v.who))]),
    v.memo ? h('p', 'text-toss-body text-[13px]', v.memo) : null, h('p', 'text-[12px] text-toss-bluet font-semibold', '눌러서 방문으로 바꾸기')], () => visitSheet(r, v, 'plan'))));
  vs.forEach(v => list.append(btn('py-3 flex flex-col gap-1 tabular-nums text-left w-full', [
    h('div', 'flex items-center justify-between gap-2 w-full', [h('p', 'font-bold text-toss-ink', [join(dotDate(v.date) || '날짜 없음', v.who, v.time), v.again ? ' · ' : '', v.again ? h('span', v.again === '재방문' ? 'text-toss-navy' : 'text-toss-body', v.again) : '']),
      +v.rate ? h('span', 'inline-flex items-center gap-0.5 text-[13px] font-bold text-toss-ink shrink-0', [ic('pets-f', 'text-[14px] text-toss-navy'), h('span', '', (+v.rate).toFixed(1))]) : null]),
    (v.menu || v.memo) ? h('p', 'text-toss-body text-[13px]', join(v.menu, v.memo)) : null], () => visitSheet(r, v, 'edit'), { 'aria-label': '이 기록 고치기' })));
  if (!plans.length && !vs.length) list.append(h('p', 'py-3 text-[13px] text-toss-muted', '아직 방문 기록이 없어요'));
  const fold = btn('inline-flex items-center gap-1.5 text-[17px] font-bold text-toss-ink', [ic('check_circle', 'text-[20px] text-toss-body'), h('span', '', `방문 기록 (${vs.length})`), ic('expand_more', 'text-[20px] text-toss-muted')], () => { list.hidden = !list.hidden; });
  // 주차 안내
  const memo = join(r.식당주차_메모, p.k !== 'shop' ? r.근처주차_메모 : '');
  const parkTone = { shop: ['bg-toss-green-soft/70', 'text-toss-green'], near: ['bg-toss-red-soft/70', 'text-toss-red'], no: ['bg-toss-red-soft/70', 'text-toss-red'], unk: ['bg-toss-fill', 'text-toss-muted'] }[p.k];
  const mapBtn = (kind, icon, t) => h('a', 'min-h-11 px-3 rounded-2xl bg-toss-fill text-toss-ink text-[14px] font-bold inline-flex items-center justify-center gap-1.5', [ic(icon, 'text-[18px]'), h('span', '', t)], { href: placeUrl(kind, r), target: '_blank', rel: 'noopener noreferrer' });
  // 메뉴 · 영업
  const items = String(r.대표메뉴 || '').split(/\s*[,;]\s*/).filter(Boolean), prices = String(r.메뉴가격 || '');
  const priceFor = m => { const x = prices.split(/\s*;\s*/).find(s => s.includes(m)); const n = x && x.match(/([\d,]{3,})\s*원/); return n ? n[1] + '원' : '-'; };
  const info = (t, v, muted) => h('div', 'py-2.5 flex items-start justify-between gap-3', [h('span', 'text-toss-muted font-semibold shrink-0', t), h('span', (muted ? 'text-toss-muted' : 'text-toss-ink font-semibold') + ' text-right break-keep whitespace-pre-line', v || '-')]);
  const menuRows = items.length ? items.map((m, i) => h('div', 'py-2.5 flex items-center justify-between gap-3', [h('div', 'flex items-center gap-1.5 min-w-0', [h('span', 'font-bold text-toss-ink break-keep', m), i === 0 ? h('span', 'px-2 py-0.5 rounded-lg bg-toss-blue-soft text-toss-bluet text-[12px] font-bold shrink-0', '추천') : null]), h('span', 'font-bold text-toss-ink tabular-nums shrink-0', priceFor(m))]))
    : [h('div', 'py-2.5', h('p', 'text-toss-ink font-medium break-keep', menuText(r) || '-'))];
  const openTxt = isDb(r) ? (/폐업/.test(r.인허가상태 || '') ? '폐업 신고됨' : r.영업상태 === '영업중' ? '영업 중' + (r.영업_조회일 ? ` (${dotDate(String(r.영업_조회일).slice(0, 10))} 확인)` : '') + (r.영업재확인 === '재확인 필요' ? '\n확인한 지 오래돼서 가기 전에 한 번 더 보기' : '') : r.영업상태 || '') : r.영업언급 || '';
  const yt = isDb(r) ? (S.data.yt || []).find(x => x.우리DB === r.식당ID) : r;
  const videos = yt ? (yt.시각링크 || yt.영상링크 || '').split(/\s+/).filter(u => safe(u)).slice(0, 4) : [];
  const [mi, ml] = menuLabel(r);
  $('vDetail').replaceChildren(
    h('header', 'sticky top-0 z-20 bg-toss-card/90 backdrop-blur-xl border-b border-toss-line/60 px-4 h-14 flex items-center justify-between', [
      btn('min-h-10 min-w-10 rounded-full text-toss-ink inline-flex items-center justify-center', ic('arrow_back_ios_new', 'text-[20px]'), () => history.back(), { 'aria-label': '뒤로 가기' }),
      h('span', 'text-[17px] font-bold text-toss-ink truncate px-2', fullName(r)),
      h('div', 'flex items-center gap-1', [
        btn('min-h-10 min-w-10 rounded-full inline-flex items-center justify-center ' + (on ? 'text-toss-bluet' : 'text-toss-body'), ic(on ? 'bookmark-f' : 'bookmark', 'text-[21px]'), () => toggleMark(r), { 'aria-label': on ? '저장 해제' : '저장', 'aria-pressed': String(on) }),
        btn('min-h-10 min-w-10 rounded-full text-toss-body inline-flex items-center justify-center', ic('ios_share', 'text-[20px]'), async () => { const t = shareText(r); try { if (navigator.share) return void await navigator.share({ text: t }); } catch (e) { if (e.name === 'AbortError') return; } copy(t, '가게 정보 복사했어요'); }, { 'aria-label': '공유' })])
    ]),
    h('main', 'flex flex-col gap-3', [
      h('section', 'bg-toss-card rounded-b-3xl px-5 pt-5 pb-6 flex flex-col gap-4', [
        h('div', 'flex items-start justify-between gap-3', [
          h('div', 'flex items-start gap-3.5 min-w-0 flex-1', [h('div', 'w-14 h-14 rounded-2xl bg-toss-fill text-toss-ink flex items-center justify-center shrink-0', ic(foodIcon(r), 'text-[30px]')),
            h('div', 'min-w-0 flex-1', [h('h1', 'text-[24px] font-bold text-toss-ink leading-snug break-keep', fullName(r)), h('p', 'text-[14px] text-toss-muted mt-0.5 tabular-nums break-keep', join(isDb(r) ? join(r.권역 !== r.시군 ? r.권역 : '', r.시군, r.동네).replace(/ · /g, ' ') : areaOf(r), cultOf(r) || cafeOf(r), vs.length && `방문 ${vs.length}회`, kText(km(r))))])]),
          h('span', `w-10 h-10 rounded-2xl ${PARK_BOX[p.k]} inline-flex items-center justify-center shrink-0`, ic('local_parking', 'text-[22px]'), { title: p.t, role: 'img', 'aria-label': p.t })
        ]),
        h('div', 'grid grid-cols-3 gap-2', scores.concat(mine))
      ]),
      sec([h('div', 'flex items-center justify-between', [fold, btn('px-3.5 py-1.5 rounded-xl bg-toss-blue-soft text-toss-bluet text-[13px] font-bold', '+ 기록 남기기', () => visitSheet(r, null, 'new'))]), list, queueBtn(r)]),
      sec([
        h('div', 'flex items-center justify-between', [h('h2', 'text-[17px] font-bold text-toss-ink', '위치 · 주차 안내'), r.주소 ? btn('px-2.5 py-1 rounded-xl bg-toss-fill text-toss-body text-[12px] font-bold inline-flex items-center gap-1', [ic('content_copy', 'text-[14px]'), h('span', '', '주소 복사')], () => copy(r.주소, '주소 복사했어요')) : null]),
        h('p', 'text-[15px] text-toss-ink font-medium break-keep', r.주소 || '주소 정보 없음'),
        h('div', `${parkTone[0]} rounded-2xl p-3.5 flex items-start gap-2.5`, [ic('local_parking', `text-[20px] ${parkTone[1]} shrink-0 mt-0.5`), h('div', 'flex flex-col gap-0.5 min-w-0', [h('span', `text-[14px] font-bold ${parkTone[1]}`, p.t), memo ? h('span', 'text-[13px] text-toss-body leading-snug break-keep', cut(memo, 160)) : null])]),
        h('div', 'grid gap-2 pt-0.5 ' + (jp ? 'grid-cols-2' : 'grid-cols-3'), jp ? [mapBtn('google', 'public', '구글 지도'), r.타베로그 && safe(r.타베로그) ? h('a', 'min-h-11 px-3 rounded-2xl bg-toss-fill text-toss-ink text-[14px] font-bold inline-flex items-center justify-center gap-1.5', [ic('open_in_new', 'text-[18px]'), h('span', '', '타베로그')], { href: safe(r.타베로그), target: '_blank', rel: 'noopener noreferrer' }) : mapBtn('naver', 'map', '네이버 지도')]
          : [mapBtn('naver', 'map', '네이버'), mapBtn('kakao', 'location_on', '카카오맵'), mapBtn('google', 'public', '구글')])
      ], 'gap-3.5'),
      sec([
        h('div', 'flex items-center justify-between gap-2', [h('h2', 'text-[17px] font-bold text-toss-ink inline-flex items-center gap-1.5', [ic(mi, 'text-[20px] text-toss-body'), h('span', '', '대표 메뉴'), h('span', 'px-2 py-0.5 rounded-lg bg-toss-fill text-toss-muted text-[12px] font-bold', ml)]), h('span', 'text-[12px] font-semibold text-toss-muted shrink-0', priceOf(r))]),
        h('div', 'flex flex-col divide-y divide-toss-line text-[14px]', menuRows.concat([
          isDb(r) ? info('영업', openTxt) : null,
          isDb(r) ? hoursRow(r) : null,
          isDb(r) ? info('정기휴무', r.정기휴무, !r.정기휴무) : null,
          r.예약 ? info('예약', r.예약) : null,
          phoneOf(r) ? h('div', 'py-2.5 flex items-start justify-between gap-3', [h('span', 'text-toss-muted font-semibold shrink-0', '전화번호'), h('a', 'text-toss-bluet font-bold tabular-nums', phoneOf(r), { href: 'tel:' + phoneOf(r).replace(/[^\d]/g, '') })]) : info('전화번호', '', true)].filter(Boolean)))
      ]),
      videos.length ? sec([h('h2', 'text-[17px] font-bold text-toss-ink inline-flex items-center gap-1.5', [ic('smart_display-f', 'text-[20px] text-toss-red'), h('span', '', '유튜브')]),
        h('p', 'text-[13px] text-toss-body break-keep', join(yt.채널, ytWord(yt), yt.최근게시일)),
        yt.유튜버설명 ? h('p', 'text-[13px] text-toss-muted break-keep', cut(yt.유튜버설명, 140)) : null,
        h('div', 'grid grid-cols-2 gap-2', videos.map((u, i) => h('a', 'min-h-11 px-3 rounded-2xl bg-toss-fill text-toss-ink text-[14px] font-bold inline-flex items-center justify-center gap-1.5', [ic('smart_display', 'text-[18px] text-toss-red'), h('span', '', '영상 ' + (i + 1))], { href: safe(u), target: '_blank', rel: 'noopener noreferrer' })))]) : null,
      r.메모 && isDb(r) ? sec([h('h2', 'text-[17px] font-bold text-toss-ink', '메모'), h('p', 'text-[13px] text-toss-body break-keep whitespace-pre-line', cut(r.메모, 400))]) : null,
      h('div', 'h-4')
    ]),
    h('div', 'fixed bottom-0 left-0 right-0 max-w-md mx-auto bg-toss-card/90 backdrop-blur-xl border-t border-toss-line/80 rounded-t-3xl px-4 py-3 flex items-center gap-2.5 z-20', [
      btn('min-h-12 px-5 rounded-2xl bg-toss-blue-soft text-toss-bluet text-[16px] font-bold inline-flex items-center justify-center gap-1.5 shrink-0', [ic('directions', 'text-[20px]'), h('span', '', '길찾기')], () => openUrl(routeUrl(ptOf(r)))),
      tripBtn(r, true)
    ])
  );
}
