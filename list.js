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
  POOL = out; POOL_SRC = src;
  return out;
}
function resetPool() { POOL = null; }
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
/** 맛집 탭 목록 (내 주변이면 반경 10km, 5곳 안 되면 20 → 50km → 전체로 넓힘) */
/** 영업 필터 {mode:'now'|'today'|'date', date, min} — '지금'은 그릴 때마다 지금 시각으로 */
const toMin = t => { const m = String(t || '').match(/(\d{1,2}):(\d{2})/); return m ? +m[1] * 60 + +m[2] : null; };
function openNow() { if (L.open && L.open.mode === 'now') Object.assign(L.open, { date: today(), min: toMin(hhmm()) }); }
function openLabel(o) { if (!o) return ''; if (o.mode === 'now') return '지금 영업 중'; const t = clock(o.min); return (o.mode === 'today' || o.date === today() ? '오늘 ' : `${+o.date.slice(5, 7)}/${+o.date.slice(8)} `) + t + ' 영업'; }
function listRows() {
  openNow();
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
  const prev = h('div', 'bg-toss-fill rounded-2xl p-3.5 flex flex-col gap-1.5 text-[13px] text-toss-body tabular-nums', vs.map(visitRow)); prev.hidden = true;
  const expand = e => { e.stopPropagation(); prev.hidden = !prev.hidden; const b = e.currentTarget; b.setAttribute('aria-expanded', String(!prev.hidden)); b.setAttribute('aria-label', `방문 ${vs.length}회 ${prev.hidden ? '펼치기' : '접기'}`); const i = b.lastElementChild; if (i) i.style.transform = prev.hidden ? '' : 'rotate(180deg)'; };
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
    natBox.hidden = !open();
    natBtn = btn('h-8 px-2.5 rounded-xl text-[12px] font-bold inline-flex items-center gap-1 ' + (open() ? 'bg-toss-blue-soft text-toss-bluet' : 'bg-toss-fill text-toss-body'), [ic('translate', 'text-[15px]'), h('span', '', open() ? '현지어 접기' : '현지어 보기')],
      e => { e.stopPropagation(); L.natFlip.has(k) ? L.natFlip.delete(k) : L.natFlip.add(k); const o = open(); natBox.hidden = !o; e.currentTarget.className = e.currentTarget.className.replace(/bg-toss-\S+ text-toss-\S+/, o ? 'bg-toss-blue-soft text-toss-bluet' : 'bg-toss-fill text-toss-body'); e.currentTarget.lastChild.textContent = o ? '현지어 접기' : '현지어 보기'; },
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
  c.dataset.k = k; c.addEventListener('click', () => openDetail(r, c));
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
function topBar(title, icon) {
  return h('div', 'flex items-center justify-between gap-2', [
    h('div', 'flex items-center gap-2 min-w-0', [h('span', 'w-8 h-8 rounded-xl bg-toss-blue text-white inline-flex items-center justify-center shrink-0', ic(icon, 'text-[19px]')), h('span', 'text-[18px] font-bold text-toss-ink whitespace-nowrap', title)]),
    h('div', 'flex items-center gap-1.5 shrink-0', [
      btn('min-h-9 px-3 rounded-full bg-toss-fill text-toss-ink text-[13px] font-bold inline-flex items-center gap-1 whitespace-nowrap', [ic('map', 'text-[15px] text-toss-bluet'), h('span', '', '기본 지도: ' + MAPS[mapPref()]), ic('expand_more', 'text-[15px] text-toss-muted')], mapSheet),
      btn('min-h-9 min-w-9 rounded-full bg-toss-fill text-toss-body inline-flex items-center justify-center shrink-0', ic('settings', 'text-[20px]'), settingsSheet, { 'aria-label': '설정' })
    ])
  ]);
}
function drawHead(n) {
  const near = L.scope === 'near' && S.here;
  const chips = activeChips();
  const title = !S.data.db ? '맛집 불러오는 중' : near ? `내 주변 맛집 ${n}곳` : L.region && chips.length === 1 ? `${regionName(L.region)} 맛집 ${n}곳` : chips.length ? `조건에 맞는 맛집 ${n}곳` : `전체 맛집 ${n}곳`;
  const total = pool().length;
  const head = h('header', 'bg-toss-card px-5 pt-5 pb-4 rounded-b-3xl flex flex-col gap-3.5', [
    topBar('맛집', 'pets-f'),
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
    h('div', 'relative', [h('div', 'flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-0.5 pr-8', CULTS.map(([v, t, i]) => {
      const on = L.cult === v;
      return btn('shrink-0 h-9 px-3 rounded-full text-[12px] inline-flex items-center gap-1 ' + (on ? 'bg-toss-sel text-toss-sel-ink font-bold' : 'bg-toss-fill text-toss-ink font-semibold'), [ic(i, 'text-[15px]'), h('span', '', t)], () => { L.cult = v; L.shown = PAGE; drawList(); }, { 'aria-pressed': String(on) });
    })), h('div', 'pointer-events-none absolute right-0 top-0 bottom-0 w-10 bg-gradient-to-l from-toss-card via-toss-card/85 to-transparent flex items-center justify-end pr-0.5', ic('chevron_right', 'text-[18px] text-toss-muted'), { 'aria-hidden': 'true' })]),
    chips.length ? h('div', 'flex items-center justify-between gap-2 pt-2 border-t border-toss-line', [
      h('div', 'flex items-center gap-1.5 overflow-x-auto no-scrollbar', [h('span', 'text-[11px] font-bold text-toss-muted shrink-0 mr-0.5', '적용됨')].concat(chips)),
      btn('shrink-0 text-[12px] font-semibold text-toss-muted whitespace-nowrap', '초기화', resetFilters)
    ]) : null
  ]);
  $('lHead').replaceWith(Object.assign(head, { id: 'lHead' }));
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
  const box = $('lList');
  if (!S.data.db) { LSIG = ''; drawHead(0); box.replaceChildren(S.err ? stateBox('err', S.err) : stateBox('load')); return; }
  let rows = listRows(), unk = [];
  if (L.open) { unk = rows.filter(r => openState(r, L.open.date, L.open.min) === 'unk'); if (unk.length) rows = rows.filter(r => !unk.includes(r)); }   // 영업시간 모르는 곳은 맨 아래 접힘 묶음
  drawHead(rows.length);   // 헤더 숫자 = 영업 확인된 곳만 (정보 없는 곳은 아래 묶음에 따로)
  const hint = L.tripHint && !L.open ? h('div', 'bg-toss-blue-soft rounded-2xl px-4 py-3 flex items-center justify-between gap-2.5', [   // 여행에서 넘어왔을 때 (Stitch v3)
    h('p', 'text-[13px] font-semibold text-toss-ink break-keep leading-snug', `${+L.tripHint.date.slice(5, 7)}/${+L.tripHint.date.slice(8)}(${DAYS[new Date(L.tripHint.date + 'T12:00:00+09:00').getDay()]}) ${clock(L.tripHint.min)} 기준으로 영업 중인 곳만 볼까요?`),
    h('div', 'flex items-center gap-1 shrink-0', [btn('w-8 h-8 rounded-xl text-toss-muted inline-flex items-center justify-center', ic('close', 'text-[18px]'), () => { L.tripHint = null; drawList(); }, { 'aria-label': '안내 닫기' }),
    btn('shrink-0 h-8 px-3 rounded-xl bg-toss-blue text-white text-[12px] font-bold whitespace-nowrap', '보기', () => { const x = L.tripHint; L.open = { mode: x.date === today() ? 'today' : 'date', date: x.date, min: x.min }; L.tripHint = null; L.shown = PAGE; drawList(); })])]) : null;
  const note0 = L.locErr || L.locBusy ? locNotice() : S.src.db ? h('p', 'px-1 text-[12px] font-semibold text-toss-muted', S.src.db) : null;
  const note = hint || note0;
  if (note) note.dataset.note = '1';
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
  const list = rows.slice(0, L.shown).map(card);
  if (stag) list.slice(0, 8).forEach((e, i) => { e.classList.add('m-stag'); e.style.animationDelay = i * 30 + 'ms'; });
  // 우리DB 다음에 유튜브 가게가 시작하는 곳에 구분 줄
  const more = moreBox(rows.length, L.shown, PAGE, () => { L.shown += PAGE; drawList(); }); if (more) list.push(more);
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
  const pick = k => { L.region = k; L.scope = 'all'; L.locErr = ''; L.shown = PAGE; closeSheet(); drawList(); window.scrollTo(0, 0); };
  const chip = (k, t, n) => { const on = L.region === k;
    return btn('min-h-11 px-2 rounded-2xl text-[13px] inline-flex items-center justify-center gap-1 tabular-nums ' + (on ? 'bg-toss-act text-toss-act-ink border border-toss-act-line font-bold' : 'bg-toss-fill text-toss-ink font-semibold'), [h('span', 'truncate', t), h('span', 'text-[11px] font-medium opacity-70', String(n))], () => pick(k), { 'aria-pressed': String(on) }); };
  const kr = Object.keys(SIDO).filter(x => cnt['K:' + x]).map(x => chip('K:' + x, x, cnt['K:' + x]));
  const nations = Object.keys(cnt).filter(k => k.startsWith('N:')).sort((a, b) => cnt[b] - cnt[a]);
  const ab = [];
  nations.forEach(k => { const n = k.slice(2); ab.push(chip(k, n, cnt[k])); Object.keys(cnt).filter(c => c.startsWith('C:' + n + ':')).forEach(c => ab.push(chip(c, regionName(c), cnt[c]))); });
  const sec = (t, kids) => kids.length ? h('div', 'flex flex-col gap-2', [h('span', 'text-[12px] font-bold text-toss-muted', t), h('div', 'grid grid-cols-3 gap-2', kids)]) : null;
  sheet('지역 골라 보기', '내 위치 없이도 이 지역 가게만 모아 봐요', [
    btn('w-full min-h-11 rounded-2xl text-[14px] ' + (!L.region ? 'bg-toss-act text-toss-act-ink border border-toss-act-line font-bold' : 'bg-toss-fill text-toss-ink font-semibold'), `전체 지역 (${base.length})`, () => pick('')),
    sec('국내', kr), sec('해외', ab)].filter(Boolean), { from: true });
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
  L.locBusy = true; L.locErr = ''; drawList(); toast('내 위치 찾는 중…', null, null, true);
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
    h('p', 'text-[12px] text-toss-muted text-center', `사이트 v${VER} · 웹 앱 ${S.app ? 'v' + S.app : '연결 전'}` + (S.role === 'w' ? ' · 쓰기 열쇠' : S.conn ? ' · 가족(읽기) 열쇠' : '')),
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
  ], { from: true });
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
  ], { from: true });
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
    row('delete', '내 목록에서 빼기 (숨김)', () => { lsW('matjip.hidden', [...hidden(), keyOf(r)]); resetPool(); refresh(); toast('목록에서 뺐어요 — 설정에서 다시 볼 수 있어요'); }, true)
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
function openSearch() { show('search'); drawSearch(true); }
function sFilter() {
  const f = Object.assign({}, SQ.f);
  QUICK.forEach(([t, , cond]) => { if (SQ.f[t]) Object.assign(f, cond); });
  if (SQ.f.방문함 && SQ.f.미방문) delete f.visited;
  return f;
}
function sResults() {
  const nl = nlRead(SQ.q), f = Object.assign(sFilter(), nl.f), near = SQ.f.near || nl.near;
  let rows = pool().filter(r => passes(r, f));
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
  const out = sortRows(found.rows, near && S.here ? 'near' : 'rec', SQ.f.mine || nl.f.mine).sort((a, b) => openT(b) - openT(a) || tier(b) - tier(a));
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
  const v = $('vSearch');
  const tg = (id, icon, label, color, fill) => {
    const on = !!SQ.f[id];
    return btn('h-9 px-3 rounded-full text-[12px] inline-flex items-center gap-1 whitespace-nowrap transition-colors ' + (on ? PICK_ON : 'bg-toss-fill text-toss-ink font-semibold'),
      [ic(fill ? icon + '-f' : icon, 'text-[15px] ' + (on ? '' : color)), h('span', '', label)], () => {
        if (id === 'near' && !S.here) return goNearThen(() => { SQ.f.near = true; drawSearch(); });
        SQ.f[id] = !on; SQ.shown = S_PAGE; drawSearch();
      }, { 'aria-pressed': String(on) });
  };
  const inp = h('input', 'w-full bg-transparent border-0 p-0 text-[15px] font-medium text-toss-ink placeholder:text-toss-muted', null, { type: 'search', value: SQ.q, placeholder: '부산 주차되는 돼지국밥 지금 영업', enterkeyhint: 'search', 'aria-label': '검색어', id: 'sInput' });
  // 최근 검색 저장: 엔터 · 키보드 내림(blur) · 결과 누름 · 검색 화면 나갈 때 — 결과 있는 검색어만
  let qT = 0;   // 글자마다 다시 찾지 않고 손을 멈추면 찾음 (치는 중 버벅임)
  inp.addEventListener('input', () => { SQ.q = inp.value; SQ.shown = S_PAGE; clearTimeout(qT); qT = setTimeout(drawResults, 140); });
  inp.addEventListener('blur', () => { saveRecentQ(); drawRecent(); });
  inp.addEventListener('keydown', e => { if (e.key === 'Enter') { saveRecentQ(); inp.blur(); drawRecent(); } });
  const rec = h('div', 'flex items-center gap-1.5 overflow-x-auto no-scrollbar');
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
        return btn('shrink-0 h-9 px-3 rounded-full text-[12px] inline-flex items-center gap-1 whitespace-nowrap transition-colors ' + (on ? PICK_ON : 'bg-toss-fill text-toss-ink font-semibold'), [ic(i, 'text-[15px]'), h('span', '', t)], () => { SQ.f[t] = !on; SQ.shown = S_PAGE; drawSearch(); }, { 'aria-pressed': String(on) });
      }))]),
      btn('w-full min-h-11 px-4 rounded-2xl bg-toss-fill text-toss-body text-[13px] font-semibold flex items-center justify-between gap-2 text-left', [h('span', 'inline-flex items-center gap-2 min-w-0', [ic('edit_note', 'text-[18px] text-toss-bluet shrink-0'), h('span', 'truncate', '한 줄로 방문 기록 (예: 어제 소문난불백 4점, 또 갈래)')]), h('span', 'text-toss-bluet font-bold shrink-0', '열기')], () => lineSheet())   // Stitch 10차 9
    ]),
    h('main', 'px-4 flex flex-col gap-2.5', null, { id: 'sList' }));
  drawResults();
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
  c.addEventListener('click', () => { saveRecentQ(); openDetail(r, c); });
  return c;
}
function drawResults() {
  const box = $('sList'); if (!box) return;
  if (!S.data.db) return box.replaceChildren(stateBox('load'));
  const { rows, fuzzy, tagOnly, nl, unk, rest } = sResults();
  const any = SQ.q.trim() || Object.values(SQ.f).some(Boolean), shown = Math.min(rows.length, SQ.shown);
  const nb = $('sNl');
  if (nb) {   // 알아들은 조건 칩 (×로 그 말만 빠짐)
    nb.hidden = !nl.chips.length;
    nb.replaceChildren(...(nl.chips.length ? [h('div', 'flex items-center gap-1.5 overflow-x-auto no-scrollbar', [h('span', 'text-[12px] font-bold text-toss-muted shrink-0 mr-0.5', '알아들은 조건')].concat(nl.chips.map(c => {
      const needLoc = c.t === '가까운 곳' && !S.here;
      return h('span', 'shrink-0 h-8 pl-3 pr-1.5 rounded-full bg-toss-act text-toss-act-ink border border-toss-act-line text-[12px] font-bold inline-flex items-center gap-0.5 whitespace-nowrap', [
        needLoc ? btn('', c.t + ' · 위치 켜기', () => goNearThen(drawResults)) : h('span', '', c.t),
        btn('w-6 h-6 rounded-full inline-flex items-center justify-center', ic('close', 'text-[14px]'), () => nlDrop(c.src), { 'aria-label': c.t + ' 빼기' })]);
    }))), rest.length ? h('p', 'text-[12px] font-semibold text-toss-muted truncate', `+ 남은 검색어 '${rest.join(' ')}'`) : null].filter(Boolean) : []));
  }
  const say = unk.length ? `'${unk.join(' ')}'${josa(unk[unk.length - 1], '은', '는').slice(unk[unk.length - 1].length)} 못 알아들어서 빼고 찾았어요` : '';
  box.replaceChildren(
    h('div', 'flex items-center justify-between px-1 pt-0.5', [rollKeep(h('span', 'text-[13px] font-bold text-toss-muted tabular-nums'), 'search', any ? `검색 결과 ${rows.length}곳` : `전체 ${rows.length}곳`),
      h('div', 'flex items-center gap-2.5 min-w-0', [h('span', 'text-[12px] font-semibold text-toss-muted truncate', SQ.f.near ? '내 위치 · 10km 안' : fuzzy.length ? `'${fuzzy.join(' ')}' 비슷한 말로 찾음` : ''),
        rows.some(r => nativeMenus(r).length) ? btn('text-[12px] font-bold text-toss-bluet shrink-0 inline-flex items-center gap-1 whitespace-nowrap', [ic('translate', 'text-[15px]'), h('span', '', SQ.f.nat ? '현지어 닫기' : '현지어')], () => { SQ.f.nat = !SQ.f.nat; SQ.natFlip = new Set(); drawResults(); }, { 'aria-pressed': String(!!SQ.f.nat) }) : null].filter(Boolean))]),
    say ? h('p', 'px-1 text-[12px] font-semibold text-toss-muted break-keep', say) : '',
    ...(rows.length ? rows.slice(0, shown).flatMap((r, i) => i === tagOnly && i > 0 ? [h('p', 'px-1 pt-2 text-[12px] font-bold text-toss-muted break-keep', `메뉴 분류로만 묶인 가게 ${rows.length - i}곳 (메뉴판엔 없을 수 있어요)`), sCard(r)] : [sCard(r)])
        .concat(moreBox(rows.length, shown, S_PAGE, () => { SQ.shown += S_PAGE; drawResults(); }) || [])
      : [stateBox('empty', nl.chips.length ? '조건 칩의 ×를 눌러 하나씩 빼 보세요.' : '검색어나 빠른 조건을 바꿔 보세요.')]));
  if (!rows.length && !SQ.none) shakeEl(box.lastElementChild.firstElementChild);   // 결과가 없어진 순간 한 번만 (글자마다 흔들지 않게)
  SQ.none = !rows.length;
}

/* ───── 상세 (Stitch v2_2) ───── */
let DETAIL = null;
/** 상세 열기. from = 누른 카드 → 카드 이름이 상세 제목으로 이어짐 (View Transitions, 안 되는 브라우저·동작 줄이기면 바로 바뀜) */
function openDetail(r, from) {
  // 자리표시를 먼저 띄우고 내용은 그다음 화면에 그림 → 누르면 바로 반응하고, 내용은 부드럽게 들어옴
  const go = () => { DETAIL = r; show('detail'); const v = $('vDetail'); v.classList.remove('view-in'); drawDetail(); window.scrollTo(0, 0);
    if (calm()) return;
    const m = v.querySelector('main'); if (m) [...m.children].forEach((x, i) => { if (i || !t) x.classList.add('m-rise'); }); };   // 이름이 이어지는 맨 위 칸은 그대로
  const t = from && from.querySelector && from.querySelector('h2');
  if (!t || !document.startViewTransition || calm()) return go();
  t.style.viewTransitionName = 'shop-name'; DETAIL_FROM = from.dataset.k || null;
  document.startViewTransition(() => { t.style.viewTransitionName = ''; go(); const h1 = document.querySelector('#vDetail h1'); if (h1) h1.style.viewTransitionName = 'shop-name'; })
    .finished.finally(() => { const h1 = document.querySelector('#vDetail h1'); if (h1) h1.style.viewTransitionName = ''; });
}
let DETAIL_FROM = null;
/** 상세에서 뒤로: 제목이 원래 카드 이름 자리로 돌아감 */
function backTransition(run) {
  const h1 = document.querySelector('#vDetail h1'), card = DETAIL_FROM; DETAIL_FROM = null;
  if (!h1 || !card || !document.startViewTransition || calm() || S.view !== 'detail') return run();
  h1.style.viewTransitionName = 'shop-name';
  document.startViewTransition(() => { h1.style.viewTransitionName = ''; run(); const t = cardH2(card); if (t) t.style.viewTransitionName = 'shop-name'; })
    .finished.finally(() => { const t = cardH2(card); if (t) t.style.viewTransitionName = ''; });
}
function cardH2(k) { const c = [...document.querySelectorAll('[data-k]')].find(e => e.dataset.k === k && e.offsetParent); return c && c.querySelector('h2');
}
/** 영업시간: 요일별 줄, 오늘은 진하게 + '오늘' 표시 */
