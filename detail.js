'use strict';
/* 상세 (Stitch 현지_통합: v2_6 국내 · v2_5 해외) */

/** 상세 화면 상태: 담은 메뉴 · 표시 언어 · 고른 요일 · 요청 문장 · 기록 칸 (가게가 바뀌면 처음부터) */
const DU = { key: '' };
function duFor(r) {
  const k = keyOf(r);
  if (DU.key !== k) Object.assign(DU, { key: k, sel: new Set(), qty: {}, ppl: 0, alg: new Set(), pay: new Set(), lang: 'bi', day: null, mode: null, req: new Set(), listOpen: true, f: { date: today(), time: hhmm(), who: '', rate: 0, again: '', menu: '', memo: '' } });
  return DU;
}
const WEEK = '월화수목금토일';   // Stitch 순서 (월~일)
/** 그 요일(0=월)의 이번 주 날짜 */
function dateOfDow(i) {
  const t = new Date(today() + 'T12:00:00+09:00'), cur = (t.getDay() + 6) % 7;
  return new Date(t.getTime() + ((i - cur + 7) % 7) * 864e5).toISOString().slice(0, 10);
}
const hm2 = m => clock(m).replace(/^24:00$/, '24:00');
/** 요일별 영업: { off, main, note, ranges } */
function dayHours(r, i) {
  const raw = String(r.영업시간 || '').split('|')[0], d = WEEK[i];
  const seg_ = raw.split(';').map(x => x.trim()).find(x => x.startsWith(d + ' '));
  if (seg_ && !/\d|휴무|휴업/.test(seg_.slice(d.length))) return null;   // '정보없음' 같은 글자는 영업시간이 아님 (미야카와 '영업' 배지 오류)
  if (seg_ && /24\s*시간/.test(seg_)) return { off: false, main: '24시간 영업', note: seg_.slice(d.length).replace(/24\s*시간(\s*영업)?/, '').replace(/^[\s,]+/, ''), ranges: [[0, 1440]], last: null };
  const info = dayInfo({ hours: r.영업시간, closed: r.정기휴무 }, dateOfDow(i));
  if (!info) return seg_ ? { off: false, main: seg_.slice(d.length).trim(), note: '', ranges: [] } : null;
  if (info.off) return { off: true, main: '정기 휴무', note: '', ranges: [] };
  if (!info.ranges.length) return { off: false, main: '시간 확인', note: '', ranges: [] };
  const rs = info.ranges, a = rs[0][0], b = rs[rs.length - 1][1];
  const note = join(info.breaks.length ? '브레이크타임 ' + info.breaks.map(([x, y]) => `${hm2(x)} – ${hm2(y)}`).join(', ') : '', info.last != null ? `${hm2(info.last)} 라스트오더` : '');
  return { off: false, main: a === 0 && b === 1440 ? '24시간 영업' : `${hm2(a)} – ${hm2(b)}`, note, ranges: rs, last: info.last };
}
/** 오늘 지금 상태 글자 */
function nowBadge(dh) {
  if (!dh || !dh.ranges.length) return dh && dh.off ? '휴무' : '시간 확인';   // 시간을 못 읽었으면 '영업'이라고 단정하지 않음
  const n = hm(...hhmm().split(':'));
  if (dh.ranges.some(([a, b]) => n >= a && n < b) || dh.ranges.some(([a, b]) => b > 1440 && n + 1440 < b)) return '영업 중';
  if (n < dh.ranges[0][0]) return '영업 전';
  if (dh.ranges.some(([, b], j) => j < dh.ranges.length - 1 && n >= b && n < dh.ranges[j + 1][0])) return '브레이크타임';
  return '영업 종료';
}
const cntText = n => { const x = +String(n || '').replace(/,/g, ''); return !x ? '' : x >= 10000 ? `(${(Math.round(x / 1000) / 10).toString()}만)` : `(${x.toLocaleString('ko-KR')})`; };

/** 상세 그리기. 값 하나가 이상해도 빈 화면이 되지 않게: 오류면 안내와 지도 버튼 */
function drawDetail() {
  const v = $('vDetail'), k = keyOf(DETAIL), same = v.dataset.k === k; v.dataset.k = k;   // 같은 가게를 다시 그릴 때만 칸이 미끄러짐
  try { same ? flowY(v, drawDetail_) : drawDetail_(); } catch (e) {
    console.error('상세 그리기 실패', e);
    const r = DETAIL;
    $('vDetail').replaceChildren(h('div', 'p-4', h('section', 'bg-toss-card rounded-3xl p-6 flex flex-col items-center text-center gap-3', [
      h('div', 'w-12 h-12 rounded-2xl bg-toss-fill text-toss-muted flex items-center justify-center', ic('info', 'text-[26px]')),
      h('div', 'flex flex-col gap-1', [h('h2', 'text-[17px] font-bold text-toss-ink break-keep', fullName(r)), h('p', 'text-[13px] text-toss-muted break-keep', '이 가게 정보를 보여주지 못했어요.')]),
      h('div', 'grid grid-cols-2 gap-2 w-full', [btn('min-h-11 rounded-2xl bg-toss-fill text-toss-ink text-[14px] font-bold', '뒤로', () => history.back()), btn('min-h-11 rounded-2xl bg-toss-blue text-white text-[14px] font-bold', '지도에서 보기', () => openUrl(placeUrl(mapPref(), r)))])])));
  }
}
/** 상세가 열리는 동안의 자리표시 (Stitch 여행시트_상세로딩). 이름은 이미 아니까 제목 자리에 바로 넣음 → 카드 이름에서 이어짐 */
function detailSkeleton(r) {
  const bar = c => h('div', c + ' rounded-lg bg-toss-fill animate-pulse');
  const box = ws => h('div', 'mx-4 rounded-3xl bg-toss-card p-5 flex flex-col gap-3', [bar('h-4 w-24'), h('div', 'flex flex-col gap-2', ws.map(w => bar('h-3 ' + w)))]);
  $('vDetail').replaceChildren(h('div', 'flex flex-col gap-3', [
    h('section', 'bg-toss-card rounded-b-3xl px-5 pt-5 pb-6 flex flex-col gap-4', [
      h('div', 'flex items-start gap-3.5', [h('div', 'w-14 h-14 rounded-2xl bg-toss-fill animate-pulse shrink-0'),
        h('div', 'flex flex-col gap-2 flex-1 min-w-0', [h('h1', 'text-[23px] font-bold text-toss-ink leading-snug break-keep', fullName(r)), bar('h-3 w-1/2')])]),
      h('div', 'grid grid-cols-3 gap-2.5', [0, 1, 2].map(() => h('div', 'h-12 rounded-2xl bg-toss-fill animate-pulse')))]),
    box(['w-full', 'w-2/3', 'w-1/2']), box(['w-full', 'w-2/3', 'w-1/2'])], { 'aria-busy': 'true' }));
}
function drawDetail_() {
  const r = DETAIL; if (!r) return; holdY();
  const u = duFor(r), k = keyOf(r), vs = visitsOf(k), plans = plansOf(k), mr = myRate(k), p = parkOf(r), on = !!markOf(k), L_ = locOf(r);
  const nat = nameNative(r), ko = fullName(r), items = menuItems(r), [mi, ml] = menuLabel(r);
  const sec = (kids, cls) => h('section', 'mx-4 bg-toss-card rounded-3xl p-5 flex flex-col ' + (cls || 'gap-3'), kids, { 'data-grow': '' });
  const natFirst = L_ && u.lang === 'nat' && nat;

  /* ── 맨 위 요약 ── */
  const score = (label, val, cnt, href) => h(href ? 'a' : 'div', 'bg-toss-fill rounded-2xl p-3 flex flex-col gap-1', [h('span', 'text-[11px] font-semibold text-toss-muted', label),
    h('div', 'flex items-center gap-1 tabular-nums whitespace-nowrap', [ic('star-f', 'text-[16px] text-toss-star shrink-0'), h('span', 'text-[15px] font-bold text-toss-ink', val || '-'), cnt ? h('span', 'text-[11px] text-toss-muted font-medium', cntText(cnt)) : null])],
    href ? { href, target: '_blank', rel: 'noopener noreferrer' } : null);
  const kakao = r.주평점 && r.나라 !== '일본' ? r.주평점 : r.카카오평점, kakaoN = r.나라 !== '일본' ? r.주평점_리뷰수 || r.카카오리뷰수 : r.카카오리뷰수;
  const tabe = r.나라 === '일본' ? r.주평점 || r.타베로그평점 : r.타베로그평점, tabeN = r.나라 === '일본' ? r.주평점_리뷰수 || r.타베로그리뷰수 : r.타베로그리뷰수;
  const gN = r.구글_리뷰수 || r.구글리뷰수;
  let scores;
  if (L_) scores = [score('구글 지도', r.구글평점, gN, safe(r.구글맵)), tabe || r.나라 === '일본' ? score('타베로그', tabe, tabeN, safe(r.타베로그)) : r.레빗점수 ? score('레빗가이드', r.레빗점수, '', safe(r.레빗링크)) : score('유튜브', ytWord(r).replace('유튜버 ', ''), '', null)];
  else if (isDb(r) || kakao || r.구분 === '직접 기록') scores = [score('카카오맵', kakao, kakaoN, safe(r.카카오맵)), score('구글 지도', r.구글평점, gN, safe(r.구글맵))];
  else scores = [score('유튜브', ytWord(r).replace('유튜버 ', ''), '', null), score('구글 지도', r.구글평점, gN, safe(r.구글맵))];
  const mineBox = h('div', 'bg-toss-blue-soft rounded-2xl p-3 flex flex-col gap-1', [h('span', 'text-[11px] font-bold text-toss-navy', '내 평점'),
    h('div', 'flex items-center gap-1 tabular-nums', [ic('pets-f', 'text-[16px] text-toss-navy'), h('span', 'text-[16px] font-bold text-toss-navy', mr ? mr.toFixed(1) : '-'), h('span', 'text-[12px] text-toss-navy font-medium', '/5')])]);
  const meta = join(L_ ? areaAbroad(r) : (isDb(r) ? [r.권역 !== r.시군 ? r.권역 : '', r.시군, r.동네].filter(Boolean).join(' ') : areaOf(r)), ml !== '메뉴' ? ml : cultOf(r), vs.length ? `방문 ${vs.length}회` : '');
  const fxT = L_ && fxLine(L_.cur), payT = L_ ? join(r.팁 || L_.tip, r.결제) : '';
  const top = h('section', 'bg-toss-card rounded-b-3xl px-5 pt-5 pb-6 flex flex-col gap-4', [
    h('div', 'flex items-start justify-between gap-3', [
      h('div', 'flex items-start gap-3.5 min-w-0 flex-1', [h('div', 'w-14 h-14 rounded-2xl bg-toss-fill text-toss-ink flex items-center justify-center shrink-0', ic(foodIcon(r), 'text-[30px]')),
        h('div', 'min-w-0 flex-1', [
          h('h1', 'text-[23px] font-bold text-toss-ink leading-snug break-keep', natFirst ? nat : ko),
          nat ? h('p', 'text-[14px] font-semibold text-toss-body mt-0.5 break-keep', natFirst ? ko : nat) : null,
          h('p', 'text-[13px] text-toss-muted mt-1 tabular-nums break-keep', meta)])]),
      h('span', `w-10 h-10 rounded-2xl ${PARK_BOX[p.k]} inline-flex items-center justify-center shrink-0`, ic('local_parking', 'text-[22px]'), { title: p.t, role: 'img', 'aria-label': p.t })
    ]),
    L_ && nat ? h('div', 'bg-toss-fill rounded-2xl p-1 grid grid-cols-2 gap-1', [['bi', '한국어 · 현지어'], ['nat', '현지어']].map(([v, t]) => {
      const a = u.lang === v;
      return btn('min-h-9 px-2.5 rounded-xl text-[13px] inline-flex items-center justify-center gap-1 whitespace-nowrap ' + (a ? 'bg-toss-card text-toss-ink font-bold shadow-sm' : 'text-toss-muted font-semibold'),
        [v === 'bi' ? ic('translate', 'text-[16px] text-toss-bluet') : null, h('span', '', t)].filter(Boolean), () => { u.lang = v; drawDetail(); }, { 'aria-pressed': String(a) });
    }), { role: 'group', 'aria-label': '표시 언어' }) : null,
    h('div', 'grid grid-cols-3 gap-2', scores.concat(mineBox)),
    L_ && (fxT || payT) ? h('div', 'w-full bg-toss-fill rounded-2xl px-3.5 py-2.5 flex items-center justify-between gap-2 text-[12px] tabular-nums', [
      h('span', 'font-semibold text-toss-body inline-flex items-center gap-1.5 min-w-0', [ic((CUR[L_.cur] || [, , 'currency_exchange'])[2], 'text-[16px] text-toss-bluet shrink-0'), h('span', 'truncate', fxT || '환율 받는 중')]),
      payT ? h('span', 'text-toss-muted font-medium shrink-0', payT) : null]) : null
  ].filter(Boolean));

  /* ── 방문 기록 ── */
  const list = h('div', 'flex flex-col divide-y divide-toss-line text-[14px]', null, { 'data-fl': 'vlist' }), arrow = ic('expand_more', 'text-[20px] text-toss-muted');
  arrow.style.transition = 'transform 240ms cubic-bezier(0.22,1,0.36,1)'; const turn = () => { arrow.style.transform = u.listOpen ? 'rotate(180deg)' : ''; }; turn();
  list.hidden = !u.listOpen;
  plans.forEach(v => list.append(btn('py-3 flex flex-col gap-1 tabular-nums text-left w-full', [h('div', 'flex items-center gap-1.5', [h('span', 'px-2 py-0.5 rounded-lg bg-toss-blue-soft text-toss-bluet text-[12px] font-bold', (v.date || '') < today() ? '지난 예정' : '예정'), h('span', 'font-bold text-toss-ink', join(dotDate(v.date), v.who))]),
    v.memo ? h('p', 'text-toss-body text-[13px]', v.memo) : null], () => visitSheet(r, v, 'plan'), { 'aria-label': '예정 → 방문으로 바꾸기' })));
  vs.slice(0, u.allVisits ? vs.length : 2).forEach(v => list.append(btn('py-3 flex flex-col gap-1 tabular-nums text-left w-full', [
    h('div', 'flex items-center justify-between gap-2 w-full', [h('p', 'font-bold text-toss-ink', [join(dotDate(v.date) || '날짜 없음', v.who), v.again ? ' · ' : '', v.again ? h('span', v.again === '재방문' ? 'text-toss-navy' : 'text-toss-body', v.again) : '']),
      +v.rate ? h('span', 'inline-flex items-center gap-0.5 text-[13px] font-bold text-toss-ink shrink-0', [ic('pets-f', 'text-[14px] text-toss-navy'), h('span', '', (+v.rate).toFixed(1))]) : null]),
    (v.menu || v.memo) ? h('p', 'text-toss-body text-[13px]', join(v.menu, v.memo)) : null], () => visitSheet(r, v, 'edit'), { 'aria-label': '이 기록 고치기' })));
  if (vs.length > 2 && !u.allVisits) list.append(btn('py-2.5 text-[13px] font-bold text-toss-bluet text-left', `더보기 (${vs.length - 2}건)`, () => { u.allVisits = true; drawDetail(); }));   // Stitch 13: 기본 2건
  if (!plans.length && !vs.length) list.append(h('p', 'py-3 text-[13px] text-toss-muted', '아직 방문 기록이 없어요'));
  const formSec = visitForm(r, u, items);
  const visitSec = sec([h('div', 'flex items-center justify-between', [
    btn('inline-flex items-center gap-1.5 text-[17px] font-bold text-toss-ink', [ic('check_circle', 'text-[20px] text-toss-body'), h('span', '', `방문 기록 (${vs.length})`), arrow], e => { u.listOpen = !u.listOpen; e.currentTarget.setAttribute('aria-expanded', String(u.listOpen)); turn(); flowY($('vDetail'), () => { list.hidden = !u.listOpen; }); }, { 'aria-expanded': String(u.listOpen) }),
    btn('px-3.5 py-1.5 rounded-xl bg-toss-blue-soft text-toss-bluet text-[13px] font-bold', '+ 기록 남기기', () => formSec.scrollIntoView({ behavior: 'smooth', block: 'start' }))]), list, queueBtn(r)].filter(Boolean));

  /* ── 위치 · 주차 (여행 탭에서 고른 이동수단을 따라감 — Stitch 8) ── */
  const mode = u.mode || (typeof draft === 'function' && draft().mode) || 'car';   // 이 화면에서 바꾸면 이 가게 길찾기에만 적용
  const aKo = addrKo(r) || (L_ ? '' : r.주소), aNat = addrNative(r);
  const parkTone = { shop: ['bg-toss-green-soft/75', 'text-toss-green'], deal: ['bg-toss-blue-soft', 'text-toss-bluet'], near: ['bg-toss-fill', 'text-toss-ink'], no: ['bg-toss-red-soft/70', 'text-toss-red'], unk: ['bg-toss-fill', 'text-toss-muted'] }[p.k];   // 주차 4단 (Stitch v3)
  const cnt = r.식당주차_대수 || (p.t.match(/(\d+)대/) || [])[1];
  const parkTitle = p.k === 'shop' ? (cnt ? `가게 주차 ${cnt}대 가능` : '가게 주차 가능') : p.k === 'unk' ? '주차 미확인' : p.k === 'deal' ? '제휴 할인 주차' : p.k === 'near' ? '인근 유료 주차' : L_ ? '전용 주차 불가' : '주차 불가';
  const norm = x => String(x || '').replace(/^(가능|불가|있음|없음)\s*[\/—–-]\s*/, '').trim(), seen = [];
  const parkDesc = [p.k !== 'shop' && r.근처주차_이름 ? '인근 ' + r.근처주차_이름 + ' 이용' : '', r.식당주차_메모, p.k !== 'shop' ? r.근처주차_메모 : '', r.식당주차_요금].map(norm)
    .filter(x => { const k = x.replace(/\s/g, ''); if (!k || /^(가능|불가|있음|없음)$/.test(k) || parkTitle.replace(/\s/g, '').includes(k) || seen.some(y => y.includes(k) || k.includes(y))) return false; seen.push(k); return true; }).join(' · ');   // 같은 말 두 번 안 나오게
  const mapBtn = (href, icon, color, t) => href ? h('a', 'min-h-11 px-2.5 rounded-2xl bg-toss-fill text-toss-ink text-[13px] font-bold inline-flex items-center justify-center gap-1 whitespace-nowrap', [ic(icon, `text-[17px] ${color}`), h('span', '', t)], { href, target: '_blank', rel: 'noopener noreferrer' }) : null;
  const q = encodeURIComponent(aNat || nat || ko);
  const maps = L_ ? [mapBtn(placeUrl('google', r), 'public', 'text-toss-body', '구글 지도'),
      mapBtn(`https://maps.apple.com/?q=${encodeURIComponent(nat || ko)}` + (isFinite(+r.위도) && +r.위도 ? `&ll=${(+r.위도).toFixed(6)},${(+r.경도).toFixed(6)}` : `&address=${q}`), 'map', 'text-toss-bluet', '애플 지도'),
      safe(r.타베로그) ? mapBtn(safe(r.타베로그), 'star', 'text-toss-star', '타베로그') : safe(r.레빗링크) ? mapBtn(safe(r.레빗링크), 'star', 'text-toss-star', '레빗가이드') : null].filter(Boolean)
    : [mapBtn(placeUrl('kakao', r), 'location_on', 'text-toss-star', '카카오맵'), mapBtn(placeUrl('naver', r), 'map', 'text-toss-green', '네이버 지도'), mapBtn(placeUrl('google', r), 'public', 'text-toss-body', '구글 지도')];
  const copyAddr = aNat || aKo, aBox = aNat || (!L_ ? aKo : '');
  /* ── 가족 평점 (Stitch v3 기능 화면 1) — 아무도 안 간 가게는 안 보임 ── */
  const fam = F.ok ? famOf(k) : [], fr = famRate(k);
  const famSec = fam.length ? sec([
    h('div', 'flex items-center justify-between gap-2', [
      h('div', 'flex items-center gap-2', [h('h2', 'text-[17px] font-bold text-toss-ink', '가족 평점'), h('span', 'px-2 py-0.5 rounded-full bg-toss-fill text-toss-body text-[12px] font-bold tabular-nums', join(fr ? '평균 ' + fr.toFixed(1) : '', fam.length + '명'))]),
      mr ? h('span', 'inline-flex items-center gap-1 text-[12px] font-semibold text-toss-muted tabular-nums', [ic('pets-f', 'text-[14px] text-toss-navy'), h('span', '', `내 ${mr.toFixed(1)}과 별도`)]) : null]),
    h('div', 'flex flex-col gap-2', fam.map(p => h('div', 'rounded-2xl bg-toss-fill p-3.5 flex flex-col gap-2', [
      h('div', 'flex items-center justify-between gap-2', [h('div', 'flex items-center gap-2', [h('span', 'text-[15px] font-bold text-toss-ink', p.person), h('span', 'text-[12px] text-toss-muted tabular-nums', `${p.n}회 방문`)]),
        h('span', 'text-[14px] font-bold text-toss-ink tabular-nums', p.rate ? p.rate.toFixed(1) : '-')]),
      p.menu || p.memo ? h('div', 'pt-2 border-t border-toss-line flex flex-col gap-1', [p.menu ? h('p', 'text-[12px] font-semibold text-toss-body break-keep', '먹은 메뉴 · ' + cut(p.menu, 60)) : null, p.memo ? h('p', 'text-[13px] text-toss-body break-keep', cut(p.memo, 120)) : null]) : null])))
  ]) : null;
  const locSec = sec([
    h('div', 'flex items-center justify-between', [h('h2', 'text-[17px] font-bold text-toss-ink inline-flex items-center gap-1.5', [mode !== 'car' ? ic(mode === 'walk' ? 'directions_walk' : 'directions_transit', 'text-[20px] text-toss-body') : null, h('span', '', mode === 'walk' ? '위치 · 도보 안내' : mode === 'transit' ? '위치 · 대중교통 안내' : '위치 · 주차 안내')].filter(Boolean)),
      copyAddr ? btn('px-2.5 py-1 rounded-xl bg-toss-fill text-toss-body text-[12px] font-bold inline-flex items-center gap-1', [ic('content_copy', 'text-[14px]'), h('span', '', aNat ? '현지어 주소 복사' : '주소 복사')], e => copy(copyAddr, '주소를 복사했어요', e.currentTarget)) : null]),
    tabSlide(h('div', 'tabs grid grid-cols-3 gap-1 p-1 rounded-2xl bg-toss-fill', [['car', 'directions_car', '자동차'], ['walk', 'directions_walk', '도보'], ['transit', 'directions_transit', '대중교통']].map(([v, i, t]) => {
      const a = mode === v;
      return btn('min-h-9 rounded-xl text-[13px] inline-flex items-center justify-center gap-1 transition-all duration-200 ' + (a ? 'relative text-toss-ink font-bold' : 'text-toss-muted font-semibold'), [a ? tabTh('bg-toss-card shadow-sm rounded-xl') : null, ic(i, 'text-[16px] ' + (a ? 'text-toss-bluet' : '')), h('span', '', t)], () => { tabPick('dmode', MODE_I.indexOf(mode)); u.mode = v; drawDetail(); }, { 'aria-pressed': String(a) });
    }), { role: 'group', 'aria-label': '이동수단 선택' }), 'dmode', MODE_I.indexOf(mode)),
    h('div', 'flex flex-col gap-2', [
      aKo || r.가는길 ? h('p', 'text-[15px] text-toss-ink font-medium break-keep', aKo + (r.가는길 ? (aKo ? ' ' : '') + `(${r.가는길})` : '')) : !aNat ? h('p', 'text-[15px] text-toss-muted font-medium', '주소 정보 없음') : null,
      aBox ? h('div', 'pressable bg-toss-fill rounded-2xl p-3.5 flex items-center justify-between gap-3 cursor-pointer', [
        h('div', 'flex flex-col gap-1 min-w-0 flex-1', [h('span', 'text-[11px] font-bold text-toss-muted inline-flex items-center gap-1 flex-wrap', [h('span', '', aNat ? '택시·지도용 현지어 주소' : '택시·지도용 한국어 주소'), h('span', 'text-toss-bluet', '· 누르면 크게 보기')]),
          h('p', 'text-[15px] font-bold text-toss-ink leading-snug break-keep', aBox)]),
        btn('w-11 h-11 rounded-2xl bg-toss-card text-toss-navy shadow-sm inline-flex items-center justify-center shrink-0', ic('volume_up', 'text-[22px]'), e => { e.stopPropagation(); speak(aNat ? aNat : `${aKo}, ${ko}까지 가 주세요.`, aNat ? L_.voice : 'ko-KR', e.currentTarget); }, { 'aria-label': aNat ? '현지어 주소 듣기' : '한국어 주소 듣기' })
      ], { role: 'button', tabindex: '0', 'aria-label': '기사님께 보여줄 주소 크게 보기', on: { click: () => taxiSheet(r), keydown: e => { if (e.key === 'Enter') taxiSheet(r); } } }) : null
    ].filter(Boolean)),
    mode !== 'car' ? null : h('div', `${parkTone[0]} rounded-2xl p-3.5 flex items-start gap-2.5`, [ic('local_parking', `text-[20px] ${parkTone[1]} shrink-0 mt-0.5`),
      h('div', 'flex flex-col gap-0.5 min-w-0', [h('span', `text-[14px] font-bold ${parkTone[1]}`, parkTitle), parkDesc ? h('span', 'text-[13px] text-toss-body leading-snug break-keep', cut(parkDesc, 160)) : null])], { 'data-fl': 'loc:p' }),
    h('div', `grid ${maps.length === 3 ? 'grid-cols-3' : 'grid-cols-2'} gap-2 pt-0.5`, maps, { 'data-fl': 'loc:m' })
  ], 'gap-3.5');

  /* ── 대표 메뉴 (눌러서 담기) + 영업시간 ── */
  const menuSec = sec([
    h('div', 'flex items-center justify-between gap-2', [
      h('h2', 'text-[17px] font-bold text-toss-ink inline-flex items-center gap-1.5', [ic(mi, 'text-[20px] text-toss-body'), h('span', '', '대표 메뉴'), ml && ml !== '메뉴' ? h('span', 'px-2 py-0.5 rounded-lg bg-toss-fill text-toss-muted text-[12px] font-bold', ml) : null]),
      !L_ && priceLine(r) ? h('span', 'text-[12px] font-semibold text-toss-muted tabular-nums', priceLine(r).replace(/^1인 (약 )?/, '1인 약 ')) : null]),
    priceBox(r),   // 해외: 가격 두 줄
    items.length ? h('div', 'flex flex-col gap-2 text-[14px]', items.map((m, i) => menuRow(r, u, m, i, L_, natFirst))) : h('p', 'text-[14px] text-toss-muted', '메뉴 정보가 아직 없어요'),
    orderCard(r, u, items, L_),
    hoursBlock(r, u)
  ].filter(Boolean), 'gap-3.5');

  /* ── 유튜브 (시트 자료) ── */
  const yt = isDb(r) ? (S.data.yt || []).find(x => x.우리DB === r.식당ID) : r;
  const videos = yt ? (yt.시각링크 || yt.영상링크 || '').split(/\s+/).filter(x => safe(x)).slice(0, 4) : [];
  const ytSec = videos.length ? sec([h('h2', 'text-[17px] font-bold text-toss-ink inline-flex items-center gap-1.5', [ic('smart_display-f', 'text-[20px] text-toss-red'), h('span', '', '유튜브')]),
    h('p', 'text-[13px] text-toss-body break-keep', join(yt.채널, ytWord(yt), yt.최근게시일)),
    h('div', 'grid grid-cols-2 gap-2', videos.map((x, i) => h('a', 'min-h-11 px-3 rounded-2xl bg-toss-fill text-toss-ink text-[14px] font-bold inline-flex items-center justify-center gap-1.5', [ic('smart_display', 'text-[18px] text-toss-red'), h('span', '', '영상 ' + (i + 1))], { href: safe(x), target: '_blank', rel: 'noopener noreferrer' })))]) : null;

  Object.entries({ top, visit: visitSec, fam: famSec, loc: locSec, menu: menuSec, form: formSec, yt: ytSec }).forEach(([n, e]) => { if (e) e.dataset.fl = n; });
  const low = [menuSec, formSec, ytSec, h('div', 'h-4')].filter(Boolean), main = h('main', 'flex flex-col gap-3', [top, visitSec, famSec, locSec].concat(LITE ? [] : low).filter(Boolean));
  if (LITE) setTimeout(() => { if (main.isConnected) main.append(...low); }, 240);
  $('vDetail').replaceChildren(
    h('header', 'sticky top-0 z-20 bg-toss-card border-b border-toss-line/60 px-4 h-14 flex items-center justify-between', [
      btn('min-h-10 min-w-10 rounded-full text-toss-ink inline-flex items-center justify-center', ic('arrow_back_ios_new', 'text-[20px]'), () => history.back(), { 'aria-label': '뒤로 가기' }),
      h('span', 'text-[17px] font-bold text-toss-ink truncate px-2 max-w-[200px]', ko),
      h('div', 'flex items-center gap-1', [
        btn('min-h-10 min-w-10 rounded-full inline-flex items-center justify-center ' + (on ? 'text-toss-bluet' : 'text-toss-muted'), ic(on ? 'bookmark-f' : 'bookmark', 'text-[21px]' + popCls('mark:' + keyOf(r))), () => toggleMark(r), { 'aria-label': on ? '저장 해제' : '저장', 'aria-pressed': String(on) }),
        btn('min-h-10 min-w-10 rounded-full text-toss-body inline-flex items-center justify-center', ic('ios_share', 'text-[20px]'), async () => { const t = shareText(r); try { if (navigator.share) return void await navigator.share({ text: t }); } catch (e) { if (e.name === 'AbortError') return; } copy(t, '가게 정보를 복사했어요'); }, { 'aria-label': '공유' })])
    ]),
    main,
    h('div', 'fixed bottom-0 left-0 right-0 max-w-md mx-auto bg-toss-card border-t border-toss-line/80 rounded-t-3xl px-4 py-3 grid grid-cols-2 gap-2.5 z-20', [
      btn('min-h-12 px-4 rounded-2xl bg-toss-blue-soft text-toss-bluet text-[15px] font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap', [ic('directions', 'text-[20px]'), h('span', '', L_ ? '현지 길찾기' : '길찾기')], () => goRoute(r, mode)),
      tripBtn(r)
    ])
  );
  if (L_) loadFx();
}

/** 메뉴 한 줄: 누르면 담기/빼기. 해외는 현지어 이름 · 현지 가격(≈원) · 듣기 */
function menuRow(r, u, m, i, L_, natFirst) {
  const on = u.sel.has(i), n = priceNum(m.price), cur = m.price ? curOf(m.price, r) : '';
  const krw = L_ && n != null && cur !== 'KRW' ? krwText(toKrw(n, cur)) : '';
  const big = natFirst && m.nat ? m.nat : m.ko || m.nat, small = natFirst && m.nat ? m.ko : m.ko ? m.nat : '';
  const row = h('div', 'menu-row rounded-2xl border px-3 py-3 flex items-center justify-between gap-2.5 cursor-pointer ' + (on ? 'border-toss-blue/30 bg-toss-blue-soft/60' : 'border-toss-line bg-toss-fill/50'), [
    h('div', 'flex items-center gap-2.5 min-w-0 flex-1', [
      ic(on ? 'check_circle-f' : 'radio_button_unchecked', 'text-[22px] shrink-0 ' + (on ? 'text-toss-bluet' : 'text-toss-muted/60')),
      h('div', 'flex flex-col gap-0.5 min-w-0 flex-1', [
        h('div', 'flex items-center gap-1.5 flex-wrap min-w-0', [h('span', 'font-bold text-toss-ink break-keep', big), m.rec ? h('span', 'px-2 py-0.5 rounded-lg bg-toss-card text-toss-bluet text-[11px] font-bold', '추천') : null]),
        small ? h('span', 'text-[12.5px] text-toss-muted break-keep', small) : null])]),
    h('div', 'flex items-center gap-2 shrink-0', [
      m.price ? h('div', 'text-right tabular-nums', [h('span', 'font-bold text-toss-ink block', n != null && cur !== 'KRW' && L_ ? curText(n, cur) : m.price.replace(/\s+/g, '')), krw ? h('span', 'text-[11.5px] text-toss-muted', krw) : null]) : null,
      (L_ ? m.nat : m.ko) ? btn('w-10 h-10 rounded-xl bg-toss-card text-toss-navy shadow-sm inline-flex items-center justify-center shrink-0', ic('volume_up', 'text-[20px]'), e => { e.stopPropagation(); L_ ? speak(m.nat, L_.voice, e.currentTarget) : speak(m.ko + ' 주세요.', 'ko-KR', e.currentTarget); }, { 'aria-label': (m.ko || m.nat) + ' 듣기' }) : null
    ].filter(Boolean))
  ], { role: 'button', tabindex: '0', 'aria-pressed': String(on), 'aria-label': (m.ko || m.nat) + (on ? ' 담음' : ' 담기') });
  const tog = () => { on ? u.sel.delete(i) : u.sel.add(i); drawDetail(); };
  row.addEventListener('click', tog);
  row.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); tog(); } });
  return row;
}
/** 담은 메뉴 합계 (원화 또는 현지 화폐) — 수량 반영 */
function orderSum(r, items, sel, qty) {
  const picked = [...sel].sort((a, b) => a - b).map(i => items[i] && Object.assign({ i, n: (qty && qty[i]) || 1 }, items[i])).filter(Boolean);
  let tot = 0, cur = '', ok = picked.length > 0;
  picked.forEach(m => { const n = priceNum(m.price); if (n == null) { ok = false; return; } const c = curOf(m.price, r); if (cur && c !== cur) ok = false; cur = c; tot += n * m.n; });
  return { picked, tot: ok ? tot : null, cur };
}
/** 주문 문장: 인원 → 메뉴(수량) → 알레르기. 결제·계산서는 따로 pay (Stitch 12). 국내 가게는 한국어 = 현지어 */
const PAYCH = [{ t: '카드 되나요', set: 'pay', i: 0 }, { t: '계산서 주세요', set: 'req', i: 3 }, { t: '따로 계산', set: 'pay', i: 2 }];
function orderText(r, items, u) {
  const L0 = locOf(r), lo = L0 || KR, X = extraOf(lo), { picked } = orderSum(r, items, u.sel, u.qty);
  const end = t => /[。.!?？！]$/.test(t) || /[ก-๙]$/.test(t) ? t : /[a-zà-ÿ]$/i.test(t) ? t + '.' : /[가-힣]$/.test(t) ? t + '.' : t + '。';
  const nats = picked.map(m => m.n > 1 ? X.qty(m.nat || m.ko, m.n) : m.nat || m.ko), kos = picked.map(m => (m.ko || m.nat) + (m.n > 1 ? ` ${m.n}개` : ''));
  const alg = [...u.alg].sort();
  const nat = [u.ppl ? X.ppl(u.ppl) : '', picked.length ? lo.lang.order(nats.join(lo.lang.sep)) : ''].concat(alg.map(i => X.alg(X.algs[i]))).filter(Boolean).join(' ');
  const ko = !L0 ? '' : [u.ppl ? `${u.ppl}명이에요.` : '', picked.length ? kos.join(', ') + ' 주세요.' : ''].concat(alg.map(i => `${ALG_KO[i]} 알레르기가 있어요.`)).filter(Boolean).join(' ');
  const pc = PAYCH.filter(c => u[c.set].has(c.i));
  const pay = { nat: pc.map(c => c.set === 'pay' ? X.pay[c.i] : end(lo.lang.req[c.i])).join(' '), ko: !L0 ? '' : pc.map(c => c.set === 'pay' ? PAY_KO[c.i] : REQ_KO[c.i] + '.').join(' ') };
  return { nat, ko, pay };
}
function orderCard(r, u, items, L_) {
  if (!u.sel.size) return null;
  const lo = L_ || KR, { picked, tot, cur } = orderSum(r, items, u.sel, u.qty);
  const totT = tot == null ? '' : cur === 'KRW' ? won(tot) + '원' : curText(tot, cur);
  const t = orderText(r, items, u);
  const sm = e => { e.stopPropagation(); };
  const box = h('div', 'pressable bg-toss-blue-soft/70 rounded-2xl p-3.5 flex flex-col gap-2 cursor-pointer', [
    h('span', 'text-[12px] font-bold text-toss-navy inline-flex items-center gap-1 tabular-nums flex-wrap', [ic('receipt_long', 'text-[15px] shrink-0'), h('span', '', `담은 메뉴 ${picked.length}개` + (totT ? ' · ' + totT : '')), h('span', 'text-toss-bluet shrink-0', '· 누르면 크게 보기')]),
    h('p', 'text-[15px] font-bold text-toss-ink leading-snug break-keep whitespace-pre-line', t.nat || '인원·메뉴를 정하면 문장이 나와요'),
    h('div', 'flex items-end justify-between gap-2 pt-0.5', [
      h('p', 'text-[12px] text-toss-body leading-snug min-w-0 break-keep', L_ ? t.ko : '점원에게 주문서를 크게 보여줄 수 있어요'),
      h('div', 'flex items-center gap-1.5 shrink-0', [
        btn('min-h-8 px-2.5 rounded-xl bg-toss-card text-toss-navy text-[12px] font-bold inline-flex items-center gap-1 shadow-sm whitespace-nowrap', [ic('volume_up', 'text-[15px]'), h('span', '', '듣기')], e => { sm(e); speak(t.nat, lo.voice, e.currentTarget); }, { 'aria-label': '주문 문장 듣기' }),
        btn('min-h-8 px-2.5 rounded-xl bg-toss-card text-toss-navy text-[12px] font-bold inline-flex items-center gap-1 shadow-sm whitespace-nowrap', [ic('content_copy', 'text-[14px]'), h('span', '', '복사')], e => { sm(e); copy(t.nat, '주문 문장을 복사했어요', e.currentTarget); })])])
  ], { role: 'button', tabindex: '0', 'aria-label': '점원에게 보여줄 주문서 크게 보기', 'data-fl': 'order' });
  box.addEventListener('click', () => clerkSheet(r)); box.addEventListener('keydown', e => { if (e.key === 'Enter') clerkSheet(r); });
  return box;
}
/** 점원에게 보여주는 주문서 (가운데 모달 · Stitch 12). 해외·국내 같은 구조 */
function clerkSheet(r) {
  const u = duFor(r), L0 = locOf(r), lo = L0 || KR, items = menuItems(r);
  const chip = (t, a, fn) => btn('px-3 py-1.5 rounded-xl text-[12px] whitespace-nowrap ' + (a ? 'bg-toss-blue-soft text-toss-navy border border-toss-blue/40 font-bold' : 'bg-toss-fill text-toss-body border border-transparent font-semibold'), t, fn, { 'aria-pressed': String(a) });
  const pill = (icon, t, fn, cls) => btn(cls || 'h-7 px-2 rounded-full bg-toss-card text-toss-navy text-[11px] font-bold inline-flex items-center gap-1 shrink-0 shadow-sm whitespace-nowrap', [ic(icon, 'text-[13px]'), h('span', '', t)], fn);
  const step = (v, set, label, fmt, small) => h('div', 'flex items-center gap-2.5 tabular-nums', [
    btn('w-8 h-8 rounded-xl ' + (small ? 'bg-toss-fill' : 'bg-toss-card shadow-sm') + ' text-toss-ink font-bold inline-flex items-center justify-center', '−', () => set(Math.max(0, v - 1)), { 'aria-label': label + ' 줄이기' }),
    h('span', 'text-[14px] font-bold text-toss-ink ' + (small ? 'min-w-[20px]' : 'min-w-[32px]') + ' text-center', fmt ? fmt(v) : String(v)),
    btn('w-8 h-8 rounded-xl ' + (small ? 'bg-toss-fill' : 'bg-toss-card shadow-sm') + ' text-toss-ink font-bold inline-flex items-center justify-center', '+', () => set(Math.min(30, v + 1)), { 'aria-label': label + ' 늘리기' })]);
  const reset = btn('h-8 px-2.5 rounded-full bg-toss-fill text-toss-body text-[12px] font-bold inline-flex items-center gap-1 whitespace-nowrap', [ic('restart_alt', 'text-[15px]'), h('span', '', '처음부터')], () => {   // 한 번에 비우고 되돌리기 (두 번 누르기는 느린 탭에서 풀려서 뺌)
    const back = { sel: new Set(u.sel), qty: Object.assign({}, u.qty), ppl: u.ppl, alg: new Set(u.alg), pay: new Set(u.pay), req: new Set(u.req) };
    Object.assign(u, { sel: new Set(), qty: {}, ppl: 0, alg: new Set(), pay: new Set(), req: new Set() }); draw();
    toast('주문서를 비웠어요', '되돌리기', () => { Object.assign(u, back); if (SHEET) draw(); else drawDetail(); });
  });
  const draw = () => {
    const { picked, tot, cur } = orderSum(r, items, u.sel, u.qty), t = orderText(r, items, u);
    const totK = tot != null && cur !== 'KRW' ? krwText(toKrw(tot, cur)) : '';
    const body = [
      h('div', 'bg-toss-blue-soft/80 rounded-2xl p-4 flex flex-col gap-2', [
        h('p', 'text-[18px] font-bold text-toss-ink leading-snug break-keep whitespace-pre-line', t.nat || '메뉴를 담거나 인원을 정해 주세요'),
        t.ko ? h('div', 'flex items-center justify-between gap-2', [h('p', 'text-[12.5px] text-toss-body min-w-0 flex-1 break-keep', t.ko), pill('volume_up', '한국어', e => speak(t.ko, 'ko-KR', e.currentTarget))]) : null,
        h('div', 'mt-1 grid grid-cols-2 gap-2', [
          btn('min-h-11 rounded-xl bg-toss-blue text-white text-[14px] font-bold inline-flex items-center justify-center gap-1.5', [ic('volume_up', 'text-[19px]'), h('span', '', lo.lang.name + ' 듣기')], e => speak(t.nat, lo.voice, e.currentTarget)),
          btn('min-h-11 rounded-xl bg-toss-card text-toss-ink text-[14px] font-bold inline-flex items-center justify-center gap-1.5 shadow-sm', [ic('content_copy', 'text-[18px]'), h('span', '', '주문서 복사')], e => copy(t.nat, '주문서를 복사했어요', e.currentTarget))])
      ].filter(Boolean)),
      h('div', 'flex items-center justify-between bg-toss-fill rounded-2xl px-3.5 py-2.5', [h('span', 'text-[13px] font-bold text-toss-ink', '인원'), step(u.ppl, v => { u.ppl = v; draw(); }, '인원', v => v ? v + '명' : '안 넣음')]),
      picked.length ? h('div', 'flex flex-col divide-y divide-toss-line', picked.map(m => { const n = priceNum(m.price), c = m.price ? curOf(m.price, r) : '';
        const sub = join(L0 && m.nat ? m.ko : '', n != null ? (c === 'KRW' ? won(n) + '원' : curText(n, c) + (toKrw(n, c) ? ` (${krwText(toKrw(n, c))})` : '')) : '');
        return h('div', 'py-2.5 flex items-center justify-between gap-2', [h('div', 'flex flex-col gap-0.5 min-w-0 flex-1', [h('span', 'text-[16px] font-bold text-toss-ink leading-snug break-keep', m.nat || m.ko), sub ? h('span', 'text-[12.5px] font-medium text-toss-body break-keep', sub) : null]),
          step(m.n, v => { if (v === 0) u.sel.delete(m.i); else u.qty[m.i] = v; draw(); }, (m.ko || m.nat) + ' 수량', null, true)]); })) : null,
      tot != null ? h('div', 'bg-toss-fill rounded-2xl px-4 py-3 flex items-center justify-between tabular-nums', [h('span', 'text-[14px] font-bold text-toss-body', '예상 합계'),
        h('div', 'text-right', [h('span', 'text-[18px] font-bold text-toss-ink', cur === 'KRW' ? won(tot) + '원' : curText(tot, cur)), totK ? h('span', 'text-[12px] text-toss-muted ml-1', `(${totK})`) : null])]) : null,
      h('div', 'flex flex-col gap-2', [h('span', 'text-[12px] font-bold text-toss-muted', '알레르기 빼기 요청'),
        h('div', 'flex flex-wrap gap-1.5', ['땅콩', '갑각류', '우유', '밀', '달걀'].map((x, i) => chip(x, u.alg.has(i), () => { u.alg.has(i) ? u.alg.delete(i) : u.alg.add(i); draw(); })))]),
      h('div', 'border-t border-toss-line pt-3 flex flex-col gap-2', [
        h('div', 'flex items-center justify-between', [h('span', 'text-[12px] font-bold text-toss-muted', '계산서 · 결제 문장 (계산할 때)'),
          t.pay.nat ? pill('volume_up', '듣기', e => speak(t.pay.nat, lo.voice, e.currentTarget), 'h-7 px-2.5 rounded-full bg-toss-blue-soft text-toss-bluet text-[11.5px] font-bold inline-flex items-center gap-1') : null]),
        h('div', 'flex flex-wrap gap-1.5', PAYCH.map(c => chip(c.t, u[c.set].has(c.i), () => { const s = u[c.set]; s.has(c.i) ? s.delete(c.i) : s.add(c.i); draw(); }))),
        t.pay.nat ? h('div', 'bg-toss-fill rounded-2xl px-3.5 py-2.5 flex flex-col gap-1', [h('p', 'text-[15px] font-bold text-toss-ink break-keep', t.pay.nat),
          t.pay.ko ? h('div', 'flex items-center justify-between gap-2', [h('p', 'text-[12px] text-toss-body break-keep', t.pay.ko), pill('volume_up', '한국어', e => speak(t.pay.ko, 'ko-KR', e.currentTarget))]) : null].filter(Boolean)) : null
      ].filter(Boolean))
    ].filter(Boolean);
    const st = SHEET && SHEET.box.firstChild ? SHEET.box.firstChild.scrollTop : 0;   // 칩을 눌러도 보던 자리 그대로
    const bx = sheet('담은 메뉴 · ' + (nameNative(r) || fullName(r)), '점원에게 보여주는 주문서' + (L0 ? '' : ' · 크게 보기'), body, { center: true, onClose: () => drawDetail(), action: reset });   // 닫으면 상세 미리보기도 같은 내용으로
    if (st) bx.firstChild.scrollTop = st;
  };
  draw();
}
/** 기사님께 보여주는 주소 (가운데 크게) */
function taxiSheet(r) {
  const L_ = locOf(r), lo = L_ || KR, aNat = L_ ? addrNative(r) : addrKo(r) || r.주소 || '', nat = nameNative(r) || fullName(r);
  const line = lo.lang.taxi(nat), say = aNat + (lo.lang.sep === '、' ? '、' : ', ') + line;
  sheet(fullName(r), '기사님께 보여주는 주소', [
    h('div', 'bg-toss-blue-soft/80 rounded-2xl p-4 flex flex-col gap-2', [
      h('p', 'text-[22px] font-bold text-toss-ink leading-snug select-all break-keep', aNat),
      h('p', 'text-[14px] font-semibold text-toss-body break-keep', line + (!L_ && r.가는길 ? ` (${r.가는길})` : '')),
      L_ ? h('div', 'flex items-start justify-between gap-2', [h('p', 'text-[12px] text-toss-muted break-keep', join(addrKo(r), '') + ` (${fullName(r)}까지 가 주세요)`), btn('shrink-0 px-2 py-1 rounded-lg text-[12px] font-bold text-toss-navy inline-flex items-center gap-0.5', [ic('volume_up', 'text-[15px]'), h('span', '', '한국어')], e => speak(join(addrKo(r), '') + ` ${fullName(r)}까지 가 주세요`, 'ko-KR', e.currentTarget), { 'aria-label': '한국어로 듣기' })]) : null].filter(Boolean)),
    h('div', 'grid grid-cols-2 gap-2', [
      btn('min-h-11 rounded-2xl bg-toss-blue text-white text-[14px] font-bold inline-flex items-center justify-center gap-1.5', [ic('volume_up', 'text-[18px]'), h('span', '', L_ ? lo.lang.name + '로 들려주기' : '한국어로 들려주기')], e => speak(say, lo.voice, e.currentTarget)),
      btn('min-h-11 rounded-2xl bg-toss-fill text-toss-ink text-[14px] font-bold inline-flex items-center justify-center gap-1.5', [ic('content_copy', 'text-[18px]'), h('span', '', '주소 복사')], () => copy(aNat, '주소를 복사했어요'))])
  ], { center: true });
}
/** 영업 상태 카드 + 요일별 (요일 누르면 위 카드가 그날로) */
function hoursBlock(r, u) {
  if (!r.영업시간 && !r.정기휴무 && !phoneOf(r)) return null;
  const known = [0, 1, 2, 3, 4, 5, 6].some(i => dayHours(r, i));
  const todayI = (new Date(today() + 'T12:00:00+09:00').getDay() + 6) % 7, sel = u.day == null ? todayI : u.day;
  const days = [0, 1, 2, 3, 4, 5, 6].map(i => dayHours(r, i));
  const d = days[sel], closed = !!(d && d.off), tag = i => i === todayI ? '오늘' : i === (todayI + 1) % 7 ? '내일' : '';
  const badge = !d ? '정보 없음' : closed ? '휴무' : sel === todayI ? nowBadge(d) : sel === (todayI + 1) % 7 ? '영업 예정' : '영업';
  const checked = r.영업_조회일 ? mdDot(String(r.영업_조회일).slice(0, 10)) : '';
  const metaT = (tag(sel) ? `${tag(sel)}(${WEEK[sel]})` : `${WEEK[sel]}요일`) + (checked && sel !== todayI ? ` · ${checked} 확인` : '');
  const stale = r.영업재확인 === '재확인 필요' || (r.영업_조회일 && (Date.now() - new Date(String(r.영업_조회일).slice(0, 10)).getTime()) > 30 * 864e5);
  const tone = !d || badge === '시간 확인' ? ['bg-toss-fill border-transparent', 'bg-toss-muted', 'text-toss-muted'] : closed ? ['bg-toss-red-soft/75 border-toss-red/15', 'bg-toss-red', 'text-toss-red'] : ['bg-toss-green-soft/75 border-toss-green/15', 'bg-toss-green', 'text-toss-green'];   // 모르면 회색
  const card = d || known ? h('div', `${tone[0]} border rounded-2xl px-4 py-3.5 flex flex-col gap-1.5`, [
    h('div', 'flex items-center justify-between gap-2 tabular-nums', [
      h('div', 'flex items-center gap-2 min-w-0', [h('span', `px-2.5 py-1 rounded-full ${tone[1]} text-white text-[11.5px] font-bold inline-flex items-center gap-1.5 shrink-0 leading-none`, [h('span', 'w-1.5 h-1.5 rounded-full bg-white'), h('span', '', badge)]),
        h('span', 'text-[15px] font-bold text-toss-ink truncate', d ? d.main : '영업시간 정보 없음')]),
      h('span', `text-[12px] font-semibold ${tone[2]} shrink-0`, metaT)]),
    d && d.note ? h('p', 'text-[12.5px] font-semibold text-toss-ink/85 leading-snug break-keep', d.note) : null,
    r.예약_방법 ? h('div', 'border-t border-toss-line pt-2 mt-0.5 flex items-center justify-between gap-2 text-[12px]', [h('span', 'font-bold text-toss-muted shrink-0', '예약 방법'), h('span', 'font-bold text-toss-ink text-right break-keep', String(r.예약_방법))]) : null,
    !closed && !abroad(r) && holiOf(dateOfDow(sel)) ? h('p', 'text-[12.5px] font-semibold text-toss-ink/85 leading-snug break-keep', `${tag(sel) ? tag(sel) + '은' : dayLabel(dateOfDow(sel)) + '은'} 공휴일(${holiOf(dateOfDow(sel))})이라 쉬거나 시간이 다를 수 있어요.`) : null,
    stale ? h('p', 'text-[12px] text-toss-muted leading-snug break-keep', `확인한 지 ${checked ? '오래돼서' : '오래돼서'} 실제 영업시간과 다를 수 있어요.` + (checked ? ` (${checked} 확인)` : '')) : null
  ].filter(Boolean), { 'data-fl': 'h:c' }) : null;
  const list = known ? h('div', 'flex flex-col gap-0.5 text-[13px] tabular-nums', days.map((x, i) => {
    const a = i === sel, pill = tag(i) || (a ? '선택' : '');
    const row = h('div', 'flex items-center justify-between gap-3 border rounded-2xl px-3 py-2 -mx-3 font-semibold cursor-pointer ' + (a ? 'bg-toss-blue-soft/75 border-toss-blue/15 text-toss-navy' : 'border-transparent ' + (x && x.off ? 'text-toss-muted' : 'text-toss-body')), [   // 고른 날은 색·배경만 바뀜 (메모는 위 카드에)
      h('span', 'inline-flex items-center gap-1.5 shrink-0', [h('span', '', WEEK[i]), pill ? h('span', `px-1.5 py-0.5 rounded-md ${a ? 'bg-toss-blue text-white' : 'bg-toss-fill text-toss-muted'} text-[10.5px] font-bold leading-none`, pill) : null]),
      h('span', 'text-right min-w-0' + (a ? ' text-toss-ink' : ''), x ? x.main : '-')
    ], { role: 'button', tabindex: '0', 'aria-pressed': String(a), 'aria-label': WEEK[i] + '요일 영업시간' });
    const pick = () => { u.day = i; drawDetail(); };
    row.addEventListener('click', pick); row.addEventListener('keydown', e => { if (e.key === 'Enter') pick(); });
    return row;
  }), { 'data-fl': 'h:l' }) : null;
  const ph = phoneOf(r);
  return h('div', 'border-t border-toss-line pt-4 flex flex-col gap-3.5', [card, list,
    h('div', 'border-t border-toss-line pt-2.5 flex items-center justify-between gap-3 text-[14px]', [h('span', 'text-toss-muted font-semibold', '가게 전화번호'),
      ph ? h('a', 'font-bold text-toss-bluet tabular-nums', ph, { href: 'tel:' + ph.replace(/[^\d+]/g, '') }) : h('span', 'text-toss-muted', '-')], { 'data-fl': 'h:p' })].filter(Boolean), { 'data-fl': 'hours' });
}
/** 방문 기록 남기기 (상세 안, Stitch A-2) */
function visitForm(r, u, items) {
  const f = u.f;
  const pick = (list, key, cls) => h('div', 'grid grid-cols-3 gap-2', list.map(x => {
    const a = f[key] === x;
    return btn('min-h-10 rounded-2xl text-[13px] inline-flex items-center justify-center gap-1 ' + (a ? 'bg-toss-act text-toss-act-ink border border-toss-act-line font-bold' : 'bg-toss-fill text-toss-body font-semibold') + (cls || ''),
      x === '기타' ? [ic('more_horiz', 'text-[16px]'), h('span', '', x)] : x, () => { f[key] = a ? '' : x; drawDetail(); }, { 'aria-pressed': String(a) });
  }));
  const paw = pawPicker(f.rate, v => { f.rate = v; rollSet(lab, v ? `${v.toFixed(1)} / 5.0` : '안 매김'); });
  const lab = h('span', 'text-[13px] font-bold text-toss-navy tabular-nums', f.rate ? `${(+f.rate).toFixed(1)} / 5.0` : '안 매김');
  const inp = (key, ph, type) => h('input', 'w-full min-h-11 rounded-2xl bg-toss-fill border-0 px-3.5 text-[14px] text-toss-ink placeholder:text-toss-muted', null, { type: type || 'text', placeholder: ph, value: f[key] || '', on: { input: e => { f[key] = e.target.value; } } });
  const field = (t, key, type) => h('label', 'bg-toss-fill rounded-2xl p-3.5 flex flex-col gap-0.5', [h('span', 'text-[12px] font-semibold text-toss-muted', t),
    h('input', 'bg-transparent border-0 p-0 text-[15px] font-bold text-toss-ink tabular-nums w-full', null, { type, value: f[key], on: { input: e => { f[key] = e.target.value; } } })]);
  const save = btn('w-full min-h-12 rounded-2xl bg-toss-blue text-white text-[15px] font-bold', '방문 기록 저장', async () => {
    const sent = await morphBtn(save, () => saveVisit({ id: vid(), date: f.date || today(), key: keyOf(r), name: fullName(r), tab: TABN[tabOf(r)], who: f.who === '기타' ? (f.whoEtc || '').trim() || '기타' : f.who, kind: '방문', time: f.time || '', menu: f.menu.trim(), memo: f.memo.trim(), again: f.again, rate: f.rate ? String(f.rate) : '' }));
    u.f = { date: today(), time: hhmm(), who: '', rate: 0, again: '', menu: '', memo: '' }; u.listOpen = true;
    if (sent) toast('방문 기록을 저장했어요');
    if (DETAIL !== r || S.view !== 'detail') return;
    const bot = () => { const e = $('vDetail').querySelector('[data-fl=form]'); return e ? e.getBoundingClientRect().bottom : 0; }, y0 = bot();
    $('vDetail').dataset.k = ''; drawDetail(); const dy = bot() - y0; if (y0 && Math.abs(dy) > 1) window.scrollBy(0, dy);   // 저장한 자리 그대로 (위에 기록이 한 줄 늘어도)
  });
  return h('section', 'mx-4 bg-toss-card rounded-3xl p-5 flex flex-col gap-4 border border-toss-line shadow-sm scroll-mt-16', [
    h('div', 'flex items-center justify-between', [h('h2', 'text-[17px] font-bold text-toss-ink', '방문 기록 남기기'), h('span', 'text-[12px] text-toss-muted font-semibold', '내 기억 메모')]),
    h('div', 'grid grid-cols-2 gap-2.5', [field('날짜', 'date', 'date'), field('시각', 'time', 'time')]),
    h('div', 'flex flex-col gap-2', [h('span', 'text-[12px] font-bold text-toss-muted', '누구랑'), pick(WHO, 'who'),
      f.who === '기타' ? h('input', 'w-full min-h-11 rounded-2xl bg-toss-fill border-0 px-3.5 text-[14px] text-toss-ink placeholder:text-toss-muted', null, { type: 'text', placeholder: '누구랑 갔는지 적기 (예: 사촌, 동아리)', maxlength: '20', value: f.whoEtc || '', 'data-fl': 'f:etc', on: { input: e => { f.whoEtc = e.target.value; } } }) : null].filter(Boolean)),
    h('div', 'flex flex-col gap-2', [h('div', 'flex items-center justify-between', [h('span', 'text-[12px] font-bold text-toss-muted', ['내 평점 ', h('span', 'font-medium', '(0.5점 단위)')]), lab]), paw.box], { 'data-fl': 'f:r' }),
    h('div', 'flex flex-col gap-2', [h('span', 'text-[12px] font-bold text-toss-muted', '만족도'), pick(['재방문', '경험', '비추'], 'again')], { 'data-fl': 'f:a' }),
    inp('menu', '먹은 메뉴 (예: ' + (items.slice(0, 2).map(m => m.ko || m.nat).join(', ') || '대표 메뉴') + ')'),
    inp('memo', '메모 한 줄'),
    save
  ].map((e, i) => { if (i > 4) e.dataset.fl = 'f:' + i; return e; }), { 'data-grow': '' });
}
