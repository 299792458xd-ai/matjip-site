'use strict';
/* 맛집 사이트 v0.7 — 데이터는 이 파일에 없음. 맛집사이트.gs 웹 앱에서 열쇠로 받음.
   오프라인 저장(IndexedDB)은 '이 기기에 저장'을 켠 기기에서만, 열쇠가 막히거나 [지우기] 하면 같이 지움 */

const SKEY = 'matjip.conn';
const URL_OK = /^https:\/\/script\.google\.com\/macros\/s\/[\w-]{20,}\/exec$/;
const KEY_OK = /^[A-Za-z0-9_-]{43}$/;
const PAGE = 60;

// 정렬: [칸, 방향(-1 큰 것 먼저), 종류(n 숫자 · d 날짜 · s 글자)]
const TABS = {
  db: {
    text: ['이름', '지점', '권역', '시군', '동네', '근처키워드', '음식문화', '메뉴', '메뉴태그', '업종', '주소'],
    food: '음식문화', park: true,
    filters: ['나라', '권역', '시군', '종합', '영업재확인'],
    sorts: { 추천순: ['정렬키', -1, 'n'], 구글평점: ['구글평점', -1, 'n'], 주평점: ['주평점', -1, 'n'], 이름순: ['이름', 1, 's'] }
  },
  yt: {
    text: ['식당', '권역', '주소', '음식문화', '메뉴태그', '업종', '평가', '유튜버설명', '채널'],
    food: '음식문화',
    filters: ['나라', '권역', '검증', '방문', '우리DB여부'],
    sorts: { 언급많은순: ['언급수', -1, 'n'], 최근순: ['최근게시일', -1, 'd'], 구글평점: ['구글평점', -1, 'n'], 이름순: ['식당', 1, 's'] }
  },
  etc: {
    text: ['식당', '구분', '권역', '주소', '평가', '유튜버설명', '채널'],
    food: '구분',
    filters: ['나라', '권역', '검증', '우리DB여부'],
    sorts: { 언급많은순: ['언급수', -1, 'n'], 최근순: ['최근게시일', -1, 'd'], 구글평점: ['구글평점', -1, 'n'], 이름순: ['식당', 1, 's'] }
  }
};

const $ = id => document.getElementById(id);
const VER = '0.7.1';   // 사이트 파일 버전 — 고칠 때마다 올림 (index.html의 ?v= 숫자와 별개)
const S = { app: '', role: 'r', tab: 'db', data: {}, sel: {}, shown: PAGE, conn: null, req: 0, here: null, rad: 0, fuzzy: [], views: {}, wantSort: '', src: {} };
const TAB_NAME = { db: '식당', yt: '유튜브', etc: '유튜브_기타' };

/* ───── 연결 정보 (열쇠는 POST 본문으로만 보냄) ───── */
function store(kind) { try { return kind === 'local' ? localStorage : sessionStorage; } catch (e) { return null; } }
function loadConn() {
  for (const k of ['session', 'local']) {
    try { const v = JSON.parse(store(k)?.getItem(SKEY) || 'null'); if (v && URL_OK.test(v.url) && KEY_OK.test(v.key)) return v; } catch (e) { }
  }
  return null;
}
function saveConn(c, keep) {
  forgetConn();
  try { store(keep ? 'local' : 'session')?.setItem(SKEY, JSON.stringify(c)); } catch (e) { }
}
// 만든 열쇠는 연결 성공 전까지 이 기기에 잠깐 보관 (지문 등록하러 다녀오는 사이 새로고침돼도 안 날아가게)
const PKEY = 'matjip.pending';
function getPending() { try { const v = JSON.parse(store('local')?.getItem(PKEY) || 'null'); return v && KEY_OK.test(v.key) ? v : null; } catch (e) { return null; } }
function setPending(v) { try { v ? store('local')?.setItem(PKEY, JSON.stringify(v)) : store('local')?.removeItem(PKEY); } catch (e) { } }
function forgetConn() { for (const k of ['session', 'local']) try { store(k)?.removeItem(SKEY); } catch (e) { } }

/* ───── 오프라인 저장본 (IndexedDB) — 연결을 이 기기에 저장한 경우만 ───── */
function offOn() { try { return localStorage.getItem('matjip.offline') !== '0' && !!localStorage.getItem(SKEY); } catch (e) { return false; } }
function idb() {
  return new Promise((ok, no) => {
    try { const r = indexedDB.open('matjip', 1); r.onupgradeneeded = () => r.result.createObjectStore('tabs'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }
    catch (e) { no(e); }
  });
}
async function offGet(tab) {
  if (!offOn()) return null;
  try {
    const db = await idb();
    return await new Promise(ok => { const q = db.transaction('tabs').objectStore('tabs').get(tab); q.onsuccess = () => ok(q.result && q.result.url === S.conn?.url ? q.result : null); q.onerror = () => ok(null); });
  } catch (e) { return null; }
}
async function offPut(tab, got) {
  if (!offOn()) return offClear();
  try { (await idb()).transaction('tabs', 'readwrite').objectStore('tabs').put({ raw: got.raw, ver: got.ver, at: Date.now(), url: S.conn.url }, tab); } catch (e) { }
}
async function offClear() { try { (await idb()).transaction('tabs', 'readwrite').objectStore('tabs').clear(); } catch (e) { } }
const when = ms => { const d = new Date(ms); return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };

function newKey() {
  const b = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
async function fingerprint(key) {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key)));
  return btoa(String.fromCharCode(...h));
}

/** 웹 앱에 요청 (열쇠는 본문으로만) */
async function api(conn, body) {
  const res = await fetch(conn.url, {
    method: 'POST', body: JSON.stringify(Object.assign({ key: conn.key }, body)),
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'follow',
    signal: AbortSignal.timeout ? AbortSignal.timeout(45000) : undefined
  }).catch(e => { throw new Error(e.name === 'TimeoutError' ? 'timeout' : 'net'); });
  if (!res.ok) throw new Error('http');
  const j = await res.json();
  if (!j.ok) throw new Error(j.error || 'server');
  if (j.role) S.role = j.role;
  if (j.app) S.app = j.app;
  return j;
}

async function fetchRaw(conn, want, fresh) {
  const j = await api(conn, { want, fresh: !!fresh });
  return { raw: j.rows, ver: j.ver || 0 };
}
function parseRows({ cols, data }) {
  const seen = new Map(), out = [];
  data.forEach(a => {
    const r = {};
    cols.forEach((c, i) => { r[c] = a[i] == null ? '' : String(a[i]); });
    // 우리DB 칸 'KR-중구-035?' = 이름만 비슷한 후보(지점 미확인) — 확정과 구분
    if ('우리DB' in r) r.우리DB여부 = !r.우리DB ? '없음' : /\?$/.test(r.우리DB) ? '우리DB 후보(지점 확인)' : '우리DB에 있음';
    // 같은 키(같은 매장)가 시트에 두 번 있으면 카드 하나로: 영상 합치고 언급수는 큰 값
    const k = r.키 && r.키 + '|' + (r.주소 || '');
    if (k && seen.has(k)) {
      const p = seen.get(k);
      p.영상링크 = [...new Set((p.영상링크 + ' ' + r.영상링크).split(/\s+/).filter(Boolean))].join(' ');
      p.언급수 = String(Math.max(+p.언급수 || 0, +r.언급수 || 0));
      return;
    }
    if (k) seen.set(k, r);
    out.push(r);
  });
  return out;
}

/* ───── 화면 조각 ───── */
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null && text !== '') e.textContent = text;
  return e;
}
function safe(u) {
  try { const x = new URL(String(u).trim()); return x.protocol === 'https:' ? x.href : ''; } catch (e) { return ''; }
}
function link(box, label, href, cls) {
  href = safe(href);
  if (!href) return;
  const a = el('a', 'btn ' + (cls || ''), label);
  a.href = href; a.target = '_blank'; a.rel = 'noopener noreferrer';
  box.append(a);
}
/** 두 좌표 사이 직선거리(km) */
function km(r) {
  const la = parseFloat(r.위도), lo = parseFloat(r.경도);
  if (!S.here || isNaN(la) || isNaN(lo)) return null;
  const R = Math.PI / 180, dLa = (la - S.here[0]) * R, dLo = (lo - S.here[1]) * R;
  const x = Math.sin(dLa / 2) ** 2 + Math.cos(S.here[0] * R) * Math.cos(la * R) * Math.sin(dLo / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(x));
}
const kmText = r => { const d = km(r); return d == null ? '' : d < 1 ? Math.round(d * 1000) + 'm' : (d < 10 ? d.toFixed(1) : Math.round(d)) + 'km'; };
/** '2026-09-27' → '9/27 확인(67일 전)' */
function checked(d) {
  const m = String(d || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return '확인일 없음';
  const days = Math.floor((Date.now() - new Date(+m[1], m[2] - 1, +m[3])) / 864e5);
  return `${+m[2]}/${+m[3]} 확인` + (days > 0 ? `(${days}일 전)` : '');
}
const join = (...a) => a.filter(Boolean).join(' · ');
const cut = (s, n) => (s && s.length > n ? s.slice(0, n) + '…' : s || '');

/** 네이버 지도: 플레이스 번호가 있으면 그 가게로, 없으면 이름+지역 검색 */
function naverId(v) {
  const raw = String(v || '').trim();
  if (/^\d{5,}$/.test(raw)) return raw;
  try {
    const u = new URL(raw);
    if (!/(^|\.)naver\.com$/.test(u.hostname)) return '';
    const m = u.pathname.match(/\/(\d{5,})(\/|$)/);
    return m ? m[1] : '';
  } catch (e) { return ''; }
}
function naverUrl(r, name, area) {
  const id = naverId(r.네이버지도);
  return id ? 'https://map.naver.com/p/entry/place/' + id
            : 'https://map.naver.com/p/search/' + encodeURIComponent((name + ' ' + area).trim());
}
// 지도에 그 매장이 '찍힌' 링크인지, 그냥 검색인지 버튼 이름으로 구분
const isPlace = {
  google: u => /\/maps\/place\/|[?&]cid=|maps\.app\.goo\.gl|goo\.gl\/maps/.test(u),
  kakao: u => /place\.map\.kakao\.com\/\d+/.test(u)
};
const NO_MAP = /비장소|추출잡음|제품·메뉴|기타서비스/;   // 갈 수 있는 장소가 아닌 항목
const MAPS = { naver: '네이버', kakao: '카카오', google: '구글' };
function mapPref() { try { const v = localStorage.getItem('matjip.map') || ''; return MAPS[v] ? v : ''; } catch (e) { return ''; } }
/** 카드 버튼 줄: 여행 · 네이버 · 카카오 · 구글 (매장 상세 = 중간 톤 채움, 검색 결과 = 연한 색).
 *  '내 지도 앱'을 정했으면 그 앱 큰 버튼 하나 + 나머지는 작은 글자 링크로 → 돌려줌 */
function mapLinks(box, r, name, area, pick) {
  if (NO_MAP.test(r.구분 || '')) { box.append(el('span', 'note', '방문 장소 아님 — 지도 없음')); return []; }
  area = area || '';
  const q = encodeURIComponent((name + ' ' + area).trim());
  const kr = !r.나라 || r.나라 === '한국', nid = naverId(r.네이버지도);
  const kk = safe(r.카카오맵), gg = safe(r.구글맵), kp = kk && isPlace.kakao(kk), gp = gg && isPlace.google(gg);
  const all = [];   // [종류, 주소, 매장 상세인지]
  if (kr || nid) all.push(['naver', naverUrl(r, name, area), !!nid]);
  if (kr) all.push(['kakao', kk || 'https://map.kakao.com/?q=' + q, kp]);
  all.push(['google', gg || 'https://www.google.com/maps/search/?api=1&query=' + q, gp]);
  const pref = mapPref(), main = pref && all.find(a => a[0] === pref);
  if (pick) box.append(pick);
  if (main) {
    box.classList.add('one');
    link(box, MAPS[main[0]] + (main[2] ? ' 지도' : ' 지도 검색'), main[1], main[0] + ' big' + (main[2] ? '' : ' s'));
  } else all.forEach(([k, u, place]) => link(box, MAPS[k], u, k + (place ? '' : ' s')));
  box.querySelectorAll('a.btn').forEach(x => x.setAttribute('aria-label', x.textContent + (x.classList.contains('s') ? ' 검색 결과' : ' 매장 상세')));
  return main ? all.filter(a => a !== main).map(([k, u, place]) => [MAPS[k] + (place ? '' : ' 검색'), u]) : [];
}
/** 작은 글자 링크 줄 (영상·타베로그·레빗) */
function subLinks(card, list) {
  const box = el('div', 'sublinks');
  list.forEach(([t, u]) => { u = safe(u); if (!u) return; const a = el('a', '', t); a.href = u; a.target = '_blank'; a.rel = 'noopener noreferrer'; box.append(a); });
  if (box.childNodes.length) card.append(box);
}
function more(card, pairs) {
  const rows = pairs.filter(p => p[1]);
  if (!rows.length) return;
  const d = el('details'); d.append(el('summary', '', '더보기'));
  const dl = el('dl');
  rows.forEach(([k, v]) => dl.append(el('dt', '', k), el('dd', '', v)));
  d.append(dl); card.append(d);
}

/** 종류 이름표: 글자는 음식문화(한식·일식…)나 구분, 색은 큰 종류(식당·카페·관광·숙소) — 여행 탭과 같은 모양 */
function kindOfRow(r, tab) {
  if (tab !== 'etc') return '식당';
  return /카페|디저트/.test(r.구분) ? '카페' : /관광|시장/.test(r.구분) ? '관광' : /숙소/.test(r.구분) ? '숙소' : /식당/.test(r.구분) ? '식당' : '기타';
}
function kchip(text, kind) { const s = el('span', 'kchip', text); s.dataset.kind = kind; return s; }
const pickOf = (r, tab) => window.pickBtn && !NO_MAP.test(r.구분 || '') ? pickBtn(r, tab) : null;
const fullName = r => r.이름 + (r.지점 && r.지점 !== '단일' ? ' ' + r.지점 : '');

function cardDb(r) {
  const c = el('article', 'card');
  const h = el('h3'); h.append(el('span', '', fullName(r)));
  if (r.음식문화 || r.업종) h.append(kchip(r.음식문화 || r.업종, '식당'));
  if (r.종합) h.append(el('span', 'tag ' + (r.종합 === '통과' ? 'good' : ''), r.종합));
  c.append(h);
  c.append(el('p', 'sub', join(kmText(r), [r.권역, r.시군, r.동네].filter(Boolean).join(' '), r.가격1인 && '1인 ' + r.가격1인 + '원')));
  // 주차: 가게 자체 / 주변 주차장(후보, 도보 미확인) / 판정 — 따로 읽히게
  const pb = el('div', 'parkbox'), top = el('div', 'ptop');
  top.append(el('b', '', '가게 주차 ' + (r.식당주차 || '정보 없음')));
  if (r.주차판정) top.append(el('small', r.주차판정 === '통과' ? 'ok' : '', '주차 ' + r.주차판정));
  pb.append(top);
  if (r.근처주차) pb.append(el('span', '', '주변 후보 ' + r.근처주차 + ' · 도보 미확인'));
  c.append(pb);
  const open = el('p', 'line'), txt = t => document.createTextNode(t);
  // 인허가(행안부)는 '신고 기준'이라 방문 확인과 따로 씀: 폐업이면 경고, 최근 '영업'이면 재확인 경고를 끔
  const pd = String(r.인허가확인일 || '').match(/^(\d{4})-(\d{2})-(\d{2})/), pmd = pd ? `${+pd[2]}/${+pd[3]}` : '';
  const permitOk = r.인허가상태 === '영업' && pd && (Date.now() - new Date(+pd[1], pd[2] - 1, +pd[3])) / 864e5 <= 30;
  if (/폐업/.test(r.인허가상태 || '')) open.append(el('b', 'warnTxt', '폐업 신고됨' + (/추정/.test(r.인허가상태) ? ' (추정)' : '')), txt(` · 행안부 인허가 ${pmd} 기준`));
  else if (r.영업상태 === '영업중') {
    const stale = r.영업재확인 === '재확인 필요' && !permitOk;
    open.append(el('b', stale ? 'warnTxt' : '', stale ? '영업 중 · 재확인 필요' : '영업 중'), txt(' · ' + checked(r.영업_조회일)));
    if (permitOk) open.append(txt(` · 인허가 영업 ${pmd}`));
  }
  else open.append(el('b', 'warnTxt', r.영업상태 ? r.영업상태 + ' — 확인 필요' : '영업 미확인'));
  if (r.정기휴무 && r.정기휴무 !== '없음') open.append(document.createTextNode(' · 휴무 ' + r.정기휴무));
  c.append(open);
  if (r.메뉴) c.append(el('p', 'menu', '대표 메뉴 · ' + cut(r.메뉴, 60)));
  const main = r.나라 === '일본' ? '타베로그' : '카카오';
  const rate = join(r.주평점 && `${main} ${r.주평점}${r.주평점_리뷰수 ? ' (' + r.주평점_리뷰수 + ')' : ''}`,
    r.구글평점 && `구글 ${r.구글평점}${r.구글_리뷰수 ? ' (' + r.구글_리뷰수 + ')' : ''}`, r.레빗점수 && '레빗 ' + r.레빗점수);
  if (rate) c.append(el('p', 'rate', rate));
  const b = el('div', 'links'), others = mapLinks(b, r, fullName(r), r.동네 || r.시군 || r.권역, pickOf(r, 'db')); c.append(b);
  subLinks(c, others.concat([['타베로그', r.타베로그], ['레빗', r.레빗링크]]));
  more(c, [['주소', r.주소], ['영업시간', r.영업시간], ['주차 메모', join(r.식당주차_메모, r.근처주차_메모)], ['평점 메모', join(r.주평점구간, r.구글구간, r.평점충돌)],
    ['1인', r['1인이용']], ['예약', r.예약], ['웨이팅', r.웨이팅], ['태그', r.메뉴태그], ['메모', r.메모], ['ID', r.식당ID]]);
  return c;
}

function cardYt(r) {
  const c = el('article', 'card');
  const h = el('h3'); h.append(el('span', '', r.식당));
  const kind = S.tab === 'etc' ? r.구분 : (r.음식문화 || r.업종);
  if (kind) h.append(kchip(kind, kindOfRow(r, S.tab)));
  if (r.검증) h.append(el('span', 'tag ' + (r.검증 === '확인' ? 'good' : ''), r.검증));
  if (r.우리DB && !/\?$/.test(r.우리DB)) h.append(el('span', 'tag good', '우리DB'));
  c.append(h);
  if (/\?$/.test(r.우리DB || '')) c.append(el('p', 'hint warnTxt', '우리DB 후보 — 지점 확인 필요'));
  c.append(el('p', 'sub', join(kmText(r), [r.나라 !== '한국' && r.나라, r.권역].filter(Boolean).join(' '),
    r.채널 && r.채널 + (Number(r.언급수) > 1 ? ` 외 ${r.언급수}회` : ''), r.최근게시일)));
  if (r.평가) c.append(el('p', 'line', cut(r.평가, 120)));
  const etc = join(r.가격, r.웨이팅 && '웨이팅 ' + r.웨이팅, r.영업언급, r.구글평점 && `구글 ${r.구글평점}${r.구글리뷰수 ? ' (' + r.구글리뷰수 + ')' : ''}`);
  if (etc) c.append(el('p', 'rate', etc));
  const b = el('div', 'links');
  const others = mapLinks(b, r, r.식당, (r.주소 || '').split(' ').slice(0, 2).join(' ') || r.권역, pickOf(r, S.tab));
  c.append(b);
  subLinks(c, others.concat((r.시각링크 || r.영상링크 || '').split(/\s+/).filter(Boolean).slice(0, 3).map((u, i) => ['▶ 영상 ' + (i + 1), u])));
  more(c, [['주소', r.주소], ['유튜버 설명', r.유튜버설명], ['최근 영상', r.최근영상], ['방문', r.방문], ['태그', r.메뉴태그], ['우리DB', r.우리DB]]);
  return c;
}

/* ───── 거르기·정렬 ───── */
function match(r, skip) {
  return Object.entries(S.sel).every(([f, v]) => f === skip || !v || r[f] === v);
}

/** 필터 칸마다 '다른 필터에 맞는 줄'로 개수를 셈 → 권역 고르면 시군도 그 권역 것만 뜸 */
function counts(rows, f) {
  const cnt = new Map();
  rows.forEach(r => { if (r[f] && match(r, f)) cnt.set(r[f], (cnt.get(r[f]) || 0) + 1); });
  return [...cnt].sort((a, b) => b[1] - a[1]);
}
function fillSelect(s, f, label, rows) {
  const list = counts(rows, f);
  s.replaceChildren(new Option(label, ''));
  list.forEach(([k, n]) => s.append(new Option(`${k} (${n})`, k)));
  if (S.sel[f] && !list.some(x => x[0] === S.sel[f])) s.append(new Option(`${S.sel[f]} (0)`, S.sel[f]));
  s.value = S.sel[f] || '';
}
/** 빠른 줄(음식 종류·주차 통과) + 접힌 조건. 개수는 '다른 조건에 맞는 줄' 기준 → 권역 고르면 시군도 그 권역 것만 */
function buildFilters() {
  const t = TABS[S.tab], rows = S.data[S.tab] || [], box = $('selects');
  fillSelect($('qFood'), t.food, t.food === '구분' ? '종류 전체' : '음식 종류', rows);
  $('qFood').classList.toggle('on', !!S.sel[t.food]);
  $('qPark').hidden = !t.park;
  $('qPark').setAttribute('aria-pressed', String(S.sel.주차판정 === '통과'));
  $('qPark').textContent = (S.sel.주차판정 === '통과' ? '✓ ' : '') + '주차 통과';
  box.replaceChildren();
  t.filters.forEach(f => {
    if (!rows.some(r => r[f])) return;
    const s = el('select'); s.dataset.f = f; s.setAttribute('aria-label', f.replace('여부', ''));   // 화면 읽기용 이름
    fillSelect(s, f, f.replace('여부', '') + ' 전체', rows);
    s.onchange = () => { S.sel[f] = s.value; S.shown = PAGE; buildFilters(); render(); };
    box.append(s);
  });
  const n = t.filters.filter(f => S.sel[f]).length + (S.here && S.rad ? 1 : 0);
  $('condN').textContent = n ? String(n) : '';
  $('btnCond').classList.toggle('on', n > 0);
}

function filtered() {
  const t = TABS[S.tab];
  const [col, dir, kind] = $('sort').value === '가까운순' ? ['_km', 1, 'n'] : t.sorts[$('sort').value] || Object.values(t.sorts)[0];
  const key = r => {
    if (col === '_km') return km(r);
    const v = r[col] || '';
    if (kind === 'n') { const n = parseFloat(v.replace(/,/g, '')); return isNaN(n) ? null : n; }
    return v || null;
  };
  let base = (S.data[S.tab] || []).filter(r => match(r));
  S.nocoord = 0;
  if (S.here && S.rad) base = base.filter(r => { const d = km(r); if (d == null) S.nocoord++; return d != null && d <= S.rad; });
  const found = search(base, $('q').value, t.text);
  S.fuzzy = found.fuzzy;
  const out = found.rows;
  return out.sort((a, b) => {
    const x = key(a), y = key(b);
    if (x === null || y === null) return (x === null) - (y === null);   // 빈 값은 늘 맨 뒤
    if (kind === 'n') return dir * (x - y);
    if (kind === 'd') return dir * (x < y ? -1 : x > y ? 1 : 0);
    return dir * x.localeCompare(y, 'ko', { numeric: true });
  });
}

function render() {
  const rows = filtered(), make = S.tab === 'db' ? cardDb : cardYt;
  $('count').textContent = (S.src[S.tab] ? S.src[S.tab] + ' · ' : '') + `${rows.length}곳` + (S.here && S.rad ? ` (내 위치 ${S.rad}km 안${S.nocoord ? ` · 좌표 없는 ${S.nocoord}곳 빠짐` : ''})` : '') +
    (!rows.length && $('q').value.trim() ? ' · 검색 결과 없음' : S.fuzzy.length ? ` · '${S.fuzzy.join(' ')}' 정확히 맞는 게 없어서 비슷한 말로 찾음` : '');
  $('list').replaceChildren(...rows.slice(0, S.shown).map(make));
  $('more').hidden = rows.length <= S.shown;
  document.querySelector('.legend').hidden = !$('list').querySelector('a.btn.s');
}

function setSorts() {
  const so = $('sort'); so.replaceChildren();
  Object.keys(TABS[S.tab].sorts).forEach(k => so.append(new Option(k, k)));
  if (S.here) so.append(new Option('가까운순', '가까운순'));
}

async function show(tab, reload) {
  const id = ++S.req, conn = S.conn;
  if (tab !== S.tab) {   // 탭마다 검색어·필터·정렬을 기억했다가 돌아오면 그대로
    if (S.tab) S.views[S.tab] = { q: $('q').value, sel: S.sel, sort: $('sort').value };
    const v = S.views[tab] || {};
    $('q').value = v.q || ''; S.sel = v.sel || {}; S.wantSort = v.sort || '';
  }
  S.tab = tab; S.shown = PAGE;
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
  const had = !!S.data[tab];
  const paint = keep => { setSorts(); if (keep) { $('sort').value = keep; if (!$('sort').value) $('sort').selectedIndex = 0; } buildFilters(); render(); };
  if (had && !reload) { paint(S.wantSort); S.wantSort = ''; return; }
  const keepSort = reload ? $('sort').value : S.wantSort;
  S.wantSort = '';
  const saved = had ? null : await offGet(tab);   // 이 기기 저장본이 있으면 먼저 보여주고 뒤에서 확인
  if (id !== S.req || conn !== S.conn) return;
  if (saved) { S.data[tab] = parseRows(saved.raw); S.src[tab] = '저장본 ' + when(saved.at) + ' · 확인 중'; paint(keepSort); }
  else if (had) $('count').textContent = '새로 받는 중…';
  else { $('count').textContent = '받는 중…'; $('list').replaceChildren(); $('selects').replaceChildren(); $('more').hidden = true; }
  try {
    if (saved && saved.ver) {   // 시트가 그대로면 안 받음
      const v = (await api(conn, { act: 'ver' })).ver;
      if (id !== S.req || conn !== S.conn) return;
      if (v && v === saved.ver) { S.src[tab] = ''; setPending(null); return void render(); }
    }
    const got = await fetchRaw(conn, tab, reload);
    if (id !== S.req || conn !== S.conn) return;   // 그사이 다른 탭·연결로 바뀜
    S.data[tab] = parseRows(got.raw); S.src[tab] = ''; setPending(null); offPut(tab, got);
    if (saved) { buildFilters(); render(); } else paint(keepSort);
  } catch (e) {
    if (id !== S.req || conn !== S.conn) return;
    if (e.message === 'key') { offClear(); return fail(e); }   // 열쇠가 막히면 저장본도 지움
    if (saved) { S.src[tab] = '오프라인 · 저장본 ' + when(saved.at); return void render(); }
    // 이미 보던 목록이 있으면 그대로 두고 알림만
    if (had) return void ($('count').textContent = '새로 받기 실패 — 보던 목록 그대로 · ' + msgOf(e));
    return fail(e);
  }
}

function msgOf(e) {
  return { key: '열쇠가 등록 안 됐거나 지워졌음 (스크립트 속성 KEY_… 확인)', request: '잘못된 요청',
    schema: `시트 [${TAB_NAME[S.tab] || ''}] 탭 칸 이름이 바뀌었음 — Apps Script 실행 기록에 빠진 칸 이름 있음`,
    server: '시트 읽기 실패', timeout: '45초 동안 응답 없음 — 다시 시도', http: '웹 앱 응답 오류 — 배포 설정 확인' }[e.message] || '연결 실패 (주소·인터넷 확인)';
}

function fail(e) {
  $('count').textContent = '';
  openSetup(msgOf(e));
}

function openSetup(msg) {
  $('setup').hidden = false; $('main').hidden = true; $('trip').hidden = true; $('dataBox').hidden = !S.conn;
  const p = getPending();
  $('inUrl').value = S.conn?.url || p?.url || $('inUrl').value;
  $('inKey').value = p ? p.key : ''; $('fp').hidden = !p;
  if (p) $('fpVal').textContent = p.fp;
  $('setMsg').textContent = (msg || '') + (p ? ' · 아까 만든 열쇠 그대로 있음 — 이 지문이 스크립트 속성 값과 같은지 확인' : '');
  try { $('inOffline').checked = localStorage.getItem('matjip.offline') !== '0'; } catch (e) { }
  $('inMap').value = mapPref();
  // 버전: 사이트 파일 · 웹 앱(gs). 웹 앱이 옛날이면 새 버전 배포가 안 된 것
  $('verLine').textContent = `사이트 v${VER} · 웹 앱 ${S.app ? 'v' + S.app : S.conn ? '옛 버전(v0.7 이전) — 새 버전 배포 필요' : '연결 전'}`;
  $('whoBox').hidden = !(S.conn && S.role === 'w');
  if (!$('whoBox').hidden) drawWho();
}
/** 접속 기록 (쓰기 열쇠만): 기기 이름 · 마지막 접속 */
async function drawWho() {
  const box = $('whoList'); box.replaceChildren(el('p', 'note', '불러오는 중…'));
  try {
    const list = (await api(S.conn, { act: 'who' })).who || [];
    box.replaceChildren(...list.map(w => {
      const m = w.at ? Math.round((Date.now() - w.at) / 60000) : null;
      const row = el('div', 'who'); row.append(el('b', '', w.name), el('span', 'tag' + (m != null && m < 6 ? ' good' : ''),
        m == null ? '기록 없음' : m < 6 ? '지금 접속 중' : m < 60 ? m + '분 전' : m < 1440 ? Math.round(m / 60) + '시간 전' : Math.round(m / 1440) + '일 전'));
      if (w.w) row.append(el('small', 'note', '쓰기'));
      return row;
    }));
  } catch (e) { box.replaceChildren(el('p', 'note', e.message === 'request' ? '웹 앱이 예전 버전이야 — 새 버전 배포 필요' : '못 불러옴')); }
}
function resetView() { S.data = {}; S.sel = {}; S.views = {}; $('list').replaceChildren(); $('selects').replaceChildren(); }

/* ───── 시작 ───── */
$('tabs').onclick = e => {
  const t = e.target.closest('button')?.dataset?.tab;
  if (!t || !S.conn) return;
  if (t === 'trip') return openTrip();
  closeTrip(); show(t);
};
$('btnSet').onclick = () => { openSetup(S.conn ? '연결됨 — 다른 기기에 쓸 열쇠는 [열쇠 복사]' : ''); if (S.conn) { $('fp').hidden = false; $('fpVal').textContent = ''; } };
let newKeyArmed = 0;
$('btnNewKey').onclick = async () => {
  if (getPending() && Date.now() - newKeyArmed > 5000) {
    newKeyArmed = Date.now();
    return void ($('setMsg').textContent = '이미 만든 열쇠가 있음. 새로 만들면 등록한 지문이 안 맞게 됨 — 정말 새로 만들려면 5초 안에 한 번 더');
  }
  const k = newKey();
  $('inKey').value = k; $('inKey').type = 'password';
  const fp = await fingerprint(k);
  setPending({ key: k, fp, url: $('inUrl').value.trim() });
  $('fpVal').textContent = fp; $('fp').hidden = false;
  $('setMsg').textContent = '지문을 스크립트 속성에 등록한 다음 [연결]';
};
$('btnCopyFp').onclick = () => navigator.clipboard?.writeText($('fpVal').textContent).then(() => { $('setMsg').textContent = '지문 복사됨'; }, () => { });
$('btnCopyKey').onclick = () => navigator.clipboard?.writeText($('inKey').value || S.conn?.key || '').then(() => { $('setMsg').textContent = '열쇠 복사됨 — 남한테 보이지 않는 곳에 보관'; }, () => { });
$('btnGo').onclick = () => {
  const url = $('inUrl').value.trim();
  // 열쇠 칸이 비었으면 '같은 주소일 때만' 이전 열쇠를 다시 씀 (다른 주소로 열쇠가 새지 않게)
  const key = $('inKey').value.trim() || (S.conn && S.conn.url === url ? S.conn.key : '');
  if (!URL_OK.test(url)) return void ($('setMsg').textContent = '주소는 https://script.google.com/macros/s/…/exec 꼴');
  if (!KEY_OK.test(key)) return void ($('setMsg').textContent =
    !key ? '열쇠 칸이 비었음 — 보관해 둔 열쇠를 붙여넣거나 [열쇠 만들기]'
    : /=$|[+/]/.test(key) ? '그건 지문이야. 지문 말고 열쇠(43글자, = 없음)를 넣어야 함'
    : `열쇠 꼴이 아님 (지금 ${key.length}글자, 열쇠는 43글자) — 복사할 때 앞뒤가 잘렸거나 다른 글자가 붙었는지 확인`);
  S.conn = { url, key }; resetView();
  saveConn(S.conn, $('inKeep').checked);
  $('inKey').value = ''; $('setup').hidden = true; $('main').hidden = false;
  S.tab = ''; show('db');
};
$('btnForget').onclick = () => { forgetConn(); setPending(null); offClear(); S.conn = null; S.req++; resetView(); openSetup('이 기기에서 지웠음 (오프라인 저장본도)'); };
$('inOffline').onchange = () => { try { localStorage.setItem('matjip.offline', $('inOffline').checked ? '1' : '0'); } catch (e) { } if (!$('inOffline').checked) offClear(); };
$('btnOffClear').onclick = () => { offClear(); $('setMsg').textContent = '오프라인 저장본 지웠음'; };
$('inMap').onchange = () => { try { localStorage.setItem('matjip.map', $('inMap').value); } catch (e) { } if (S.data[S.tab]) render(); };
$('btnWho').onclick = drawWho;
// 접속 기록용: 화면을 보고 있을 때만 5분마다 한 번 (데이터는 안 받음)
setInterval(() => { if (S.conn && document.visibilityState === 'visible' && navigator.onLine !== false) api(S.conn, { act: 'ping' }).catch(() => { }); }, 300000);
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => { });
$('q').oninput = () => { S.shown = PAGE; render(); };
$('sort').onchange = () => { S.shown = PAGE; render(); };
$('btnReset').onclick = () => { $('q').value = ''; S.sel = {}; $('sort').selectedIndex = 0; S.shown = PAGE; buildFilters(); render(); };
function locOff() {
  S.here = null; S.rad = 0; $('rad').value = '0'; $('rad').hidden = true; locLook(false);
  const s = $('sort').value; setSorts(); $('sort').value = s === '가까운순' ? '' : s;
  if (!$('sort').value) $('sort').selectedIndex = 0;
  S.shown = PAGE; buildFilters(); render();
}
function locLook(on) { const b = $('btnLoc'); b.textContent = on ? '✓ 내 위치' : '📍 내 위치'; b.classList.toggle('active', on); b.setAttribute('aria-pressed', String(on)); }
$('btnLoc').onclick = () => {
  if (S.here) return locOff();   // 켜져 있으면 끔
  if (!navigator.geolocation) return void ($('count').textContent = '이 브라우저는 위치를 못 씀');
  $('btnLoc').textContent = '찾는 중…';
  navigator.geolocation.getCurrentPosition(p => {
    S.here = [p.coords.latitude, p.coords.longitude];   // 위치는 이 화면 메모리에만, 어디에도 안 보냄
    locLook(true); $('rad').hidden = false; buildFilters();
    setSorts(); $('sort').value = '가까운순'; S.shown = PAGE; render();
  }, err => {
    locLook(false);
    $('count').textContent = { 1: '위치 권한이 꺼져 있음 (설정 → 개인정보 보호 → 위치 서비스 → Safari 웹 사이트)', 2: '지금 위치를 못 잡음 — 잠시 뒤 다시', 3: '위치 찾는 데 시간 초과 — 다시 눌러 봐' }[err.code] || '위치를 못 가져옴';
  }, { enableHighAccuracy: false, timeout: 15000, maximumAge: 300000 });
};
$('rad').onchange = () => { S.rad = Number($('rad').value); S.shown = PAGE; buildFilters(); render(); };
$('btnReload').onclick = () => { $('setup').hidden = true; if (S.tab === 'trip' || !S.tab) S.tab = 'db'; $('main').hidden = false; show(S.tab, true); };
$('qFood').onchange = () => { S.sel[TABS[S.tab].food] = $('qFood').value; S.shown = PAGE; buildFilters(); render(); };
$('qPark').onclick = () => { S.sel.주차판정 = S.sel.주차판정 === '통과' ? '' : '통과'; S.shown = PAGE; buildFilters(); render(); };
$('btnCond').onclick = () => { const o = $('cond').hidden; $('cond').hidden = !o; $('btnCond').setAttribute('aria-expanded', String(o)); };
$('more').onclick = () => { S.shown += PAGE; render(); };

// trip.js(담기 버튼)까지 다 읽은 뒤 시작
addEventListener('DOMContentLoaded', () => {
  S.conn = loadConn();
  if (S.conn) { $('main').hidden = false; S.tab = ''; show('db'); } else openSetup('처음이면 웹 앱 주소 넣고 [열쇠 만들기]');
});
