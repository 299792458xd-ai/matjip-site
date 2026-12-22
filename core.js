'use strict';
/* 맛집 사이트 v1.0 — 공통 (연결·데이터·화면 조각·시트)
   데이터는 이 파일에 없음. 맛집사이트.gs 웹 앱에서 열쇠로 받음.
   오프라인 저장(IndexedDB)은 '이 기기에 저장'을 켠 기기에서만, 열쇠가 막히거나 [지우기] 하면 같이 지움 */

const VER = '1.2.11';   // 사이트 파일 버전
const SKEY = 'matjip.conn', PKEY = 'matjip.pending';
const URL_OK = /^https:\/\/script\.google\.com\/macros\/s\/[\w-]{20,}\/exec$/;
const KEY_OK = /^[A-Za-z0-9_-]{43}$/;
const $ = id => document.getElementById(id);
const S = { conn: null, role: 'r', app: '', data: {}, src: {}, here: null, view: 'list', req: 0 };
const TAB_NAME = { db: '식당', yt: '유튜브', etc: '유튜브_기타' };

/* ───── 저장소 ───── */
function store(kind) { try { return kind === 'local' ? localStorage : sessionStorage; } catch (e) { return null; } }
function lsJ(k, d) { try { return JSON.parse(localStorage.getItem(k) || 'null') ?? d; } catch (e) { return d; } }
function lsW(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { } }
function loadConn() {
  for (const k of ['session', 'local']) {
    try { const v = JSON.parse(store(k)?.getItem(SKEY) || 'null'); if (v && URL_OK.test(v.url) && KEY_OK.test(v.key)) return v; } catch (e) { }
  }
  return null;
}
function forgetConn() { for (const k of ['session', 'local']) try { store(k)?.removeItem(SKEY); } catch (e) { } }
function saveConn(c, keep) { forgetConn(); try { store(keep ? 'local' : 'session')?.setItem(SKEY, JSON.stringify(c)); } catch (e) { } }
// 만든 열쇠는 연결 성공 전까지 이 기기에 잠깐 보관 (지문 등록하러 다녀오는 사이 새로고침돼도 안 날아가게)
function getPending() { try { const v = JSON.parse(store('local')?.getItem(PKEY) || 'null'); return v && KEY_OK.test(v.key) ? v : null; } catch (e) { return null; } }
function setPending(v) { try { v ? store('local')?.setItem(PKEY, JSON.stringify(v)) : store('local')?.removeItem(PKEY); } catch (e) { } }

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
async function fetchRaw(conn, want, fresh) { const j = await api(conn, { want, fresh: !!fresh }); return { raw: j.rows, ver: j.ver || 0 }; }
function parseRows({ cols, data }) {
  const seen = new Map(), out = [];
  data.forEach(a => {
    const r = {};
    cols.forEach((c, i) => { r[c] = a[i] == null ? '' : String(a[i]); });
    // 우리DB 칸 'KR-중구-035?' = 이름만 비슷한 후보(지점 미확인). 나라가 다른 후보는 버림
    if (/\?$/.test(r.우리DB || '') && r.나라) {
      const pre = { 한국: 'KR-', 일본: 'JP-' }[r.나라];
      r.우리DB = String(r.우리DB).split(/[\s,]+/).filter(x => x && (pre ? x.startsWith(pre) : !/^(KR|JP)-/.test(x))).join(' ');
    }
    // 같은 키(같은 매장)가 두 번 있으면 하나로: 영상 합치고 언급수는 큰 값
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
function msgOf(e) {
  return { key: '열쇠가 등록 안 됐거나 지워졌어요 (스크립트 속성 KEY_… 확인)', request: '잘못된 요청 — 웹 앱이 예전 버전이면 새 버전 배포',
    schema: '시트 칸 이름이 바뀌었어요 — Apps Script 실행 기록 확인', server: '시트 읽기 실패', timeout: '45초 동안 응답 없음 — 다시 시도',
    http: '웹 앱 응답 오류 — 배포 설정 확인', quota: '오늘 카카오 호출 한도를 다 썼어요', readonly: '가족 열쇠는 시트에 못 써요' }[e.message] || '연결 실패 — 인터넷 확인';
}

/* ───── 화면 조각 ───── */
/** h('div', 'class', [자식…], {속성}) — 글자는 textContent로만 (시트 값이 HTML로 안 읽히게) */
function h(tag, cls, kids, attr) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (attr) for (const [k, v] of Object.entries(attr)) { if (v == null || v === false) continue; if (k === 'on') Object.entries(v).forEach(([ev, f]) => e.addEventListener(ev, f)); else e.setAttribute(k, v === true ? '' : v); }
  add(e, kids);
  return e;
}
function add(e, kids) {
  if (kids == null || kids === false) return e;
  (Array.isArray(kids) ? kids : [kids]).forEach(k => { if (k == null || k === false || k === '') return; e.append(k instanceof Node ? k : document.createTextNode(String(k))); });
  return e;
}
/** 아이콘: 크기·색은 cls (text-[20px] text-toss-blue …). 그림은 icons.js의 고정 SVG만 씀 */
function ic(name, cls) {
  const s = document.createElement('span');
  s.className = 'ico ' + (cls || '');
  s.setAttribute('aria-hidden', 'true');
  s.innerHTML = ICONS[name] || ICONS['f:' + name] || ICONS.restaurant;   // ICONS = 이 사이트 파일에 든 고정 SVG (외부 값 아님)
  return s;
}
const btn = (cls, kids, on, attr) => h('button', cls, kids, Object.assign({ type: 'button', on: on ? { click: on } : null }, attr));

function safe(u) { try { const x = new URL(String(u).trim()); return x.protocol === 'https:' ? x.href : ''; } catch (e) { return ''; } }
const join = (...a) => a.filter(Boolean).join(' · ');
const cut = (s, n) => (s && s.length > n ? s.slice(0, n) + '…' : s || '');
const today = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);   // 한국 날짜
const dotDate = d => String(d || '').replace(/-/g, '.');
const mdDot = d => { const m = String(d || '').match(/^\d{4}-(\d{2})-(\d{2})/); return m ? `${m[1]}.${m[2]}` : ''; };
const won = n => Number(n).toLocaleString('ko-KR');
const fullName = r => {   // 이름에 이미 지점이 들어 있으면(本店=본점) 안 붙임. 해외 가게는 한국어 이름
  if (abroad(r)) return nameKo(r);
  if (!r.이름) return r.식당 || '';
  const b = r.지점 && r.지점 !== '단일' ? r.지점 : '';
  return b && !r.이름.includes(b) && !(b === '본점' && /本店/.test(r.이름)) ? r.이름 + ' ' + b : r.이름;
};
const isDb = r => !!r.식당ID;
/** 전화: [전화번호] 칸이 없으면 메모의 '전화 02-…'에서 */
const phoneOf = r => r.전화번호 || ((String(r.메모 || '').match(/(?:전화|☎|tel)\s*[:：]?\s*((?:0\d{1,2}|1\d{3})[-\s]?\d{3,4}(?:[-\s]?\d{4})?)/i) || [])[1] || '');
const keyOf = r => r.식당ID || r.키 || (r.식당 + '|' + (r.주소 || ''));

/** 두 좌표 사이 직선거리(km) */
function geoKm(p, q) {
  const R = Math.PI / 180, x = Math.sin((q[0] - p[0]) * R / 2) ** 2 + Math.cos(p[0] * R) * Math.cos(q[0] * R) * Math.sin((q[1] - p[1]) * R / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(x));
}
const coordOf = r => { const a = parseFloat(r.위도), b = parseFloat(r.경도); return isNaN(a) || isNaN(b) ? null : [a, b]; };
function km(r) { const c = coordOf(r); return !S.here || !c ? null : geoKm(S.here, c); }
const kText = d => d == null ? '' : d < 1 ? Math.round(d * 1000) + 'm' : (d < 10 ? d.toFixed(1) : Math.round(d)) + 'km';

/* ───── 가게 정보 읽기 (카드·상세·검색이 같이 씀) ───── */
const CULT_MAT = { 한식: 'rice_bowl', 일식: 'ramen_dining', 양식: 'dinner_dining' };   // Stitch: 이 셋은 Material, 나머지는 음식 SVG
const tagsOf = r => String(r.메뉴태그 || '').split(',').map(x => x.trim()).filter(Boolean);
const cultOf = r => r.음식문화 || (/카페|디저트|베이커리|빵/.test(r.업종 || r.구분 || '') ? '기타·퓨전' : '');
function cafeOf(r) { const s = (r.업종 || '') + ' ' + (r.구분 || ''); return /베이커리|빵/.test(s) ? '베이커리' : /카페|커피|디저트/.test(s) ? '카페' : ''; }
/** 카드 왼쪽 큰 아이콘: 메뉴태그 그림 → 카페 → 음식문화 */
function foodIcon(r) {
  const t = tagsOf(r).find(x => ICONS['f:' + x]); if (t) return 'f:' + t;
  const c = cafeOf(r); if (c) return 'f:' + c;
  const k = cultOf(r); return CULT_MAT[k] || (ICONS['f:' + k] ? 'f:' + k : 'restaurant');
}
/** 메뉴 줄 이름표: [그림, 글자] */
function menuLabel(r) {
  const t = tagsOf(r).find(x => ICONS['f:' + x]) || tagsOf(r)[0];
  if (t) return [ICONS['f:' + t] ? 'f:' + t : 'f:' + (cultOf(r) || '식당'), t];
  const c = cafeOf(r); if (c) return ['f:' + c, c];
  const k = cultOf(r); return [ICONS['f:' + k] ? 'f:' + k : 'restaurant', k || '메뉴'];
}
/** 주차 상태: shop(가게 주차 · 초록) / near(가게 불가 + 근처 있음 · 빨강) / no(불가 · 빨강) / unk(조사 필요 · 회색) */
/** 주차 4단 (Stitch v3): shop 전용 / deal 제휴 할인 / near 인근 유료 / unk 미확인 (+ no: 가게도 인근도 없음) */
const PARK_DEAL = /제휴|할인|무료\s*지원|주차\s*지원|주차권|도장|영수증/;
const parkOf = r => r._pk || (r._pk = parkOf_(r));   // 시트 값은 안 바뀌니 가게마다 한 번만 판정
function parkOf_(r) {
  if (!isDb(r)) return { k: 'unk', t: '주차 미확인' };
  const memo = r.식당주차_메모 || '', n = (memo.match(/(\d{1,3})\s*대(?!당|기|까지|\s*당)/) || [])[1];   // '1대당 2시간' 은 대수가 아님
  if (/근처|인근|건너|맞은편|공영|타워|빌딩/.test(memo) && PARK_DEAL.test(memo)) return { k: 'deal', t: '제휴 할인 주차' };   // '근처 주차장 이용, 영수증 할인' = 가게 주차 아님
  if (r.식당주차 === '가능') return { k: 'shop', t: (r.식당주차_대수 || r.주차대수) ? `가게 주차 ${r.식당주차_대수 || r.주차대수}대` : n && !/근처|건너|맞은편|공영/.test(memo.split(n)[0].slice(-12)) ? `가게 주차 ${n}대` : /발렛/.test(memo) ? '가게 주차 · 발렛' : '가게 주차 가능' };
  if (PARK_DEAL.test([memo, r.식당주차_요금, r.근처주차_메모].join(' '))) return { k: 'deal', t: '제휴 할인 주차' };
  if (r.근처주차 === '가능') return { k: 'near', t: r.식당주차 === '불가' ? '인근 유료 주차' : '가게 주차 모름 · 인근 유료' };
  if (r.식당주차 === '불가') return { k: 'no', t: '주차 불가' };
  return { k: 'unk', t: '주차 미확인' };
}
const PARK_BOX = { shop: 'bg-toss-green-soft text-toss-green', deal: 'bg-toss-blue-soft text-toss-bluet', near: 'bg-toss-fill text-toss-body', no: 'bg-toss-red-soft text-toss-red', unk: 'bg-toss-fill text-toss-muted' };
const PARK_TXT = { shop: 'font-semibold text-toss-green', deal: 'font-semibold text-toss-bluet', near: 'font-medium text-toss-body', no: 'font-medium text-toss-red', unk: 'font-medium text-toss-muted' };
/** 외부 평점 한 줄: 카카오(일본은 타베로그) · 구글 · 레빗 */
/** 외부 평점 한 줄. withCnt면 리뷰 수까지 (평점순일 때): '카카오 4.7(74) · 구글 5.0(41)' */
function rateLine(r, withCnt) {
  const n = v => { const x = +String(v || '').replace(/,/g, ''); return withCnt && x ? `(${x >= 10000 ? (Math.round(x / 1000) / 10) + '만' : x.toLocaleString('ko-KR')})` : ''; };
  const g = r.구글평점 && `구글 ${r.구글평점}${n(r.구글_리뷰수 || r.구글리뷰수)}`, rv = r.레빗점수 && `레빗 ${r.레빗점수}`;
  if (abroad(r)) { const jp = r.나라 === '일본', t = r.타베로그평점 || (jp ? r.주평점 : ''); return join(g, t && `타베로그 ${t}${n(r.타베로그리뷰수 || (jp ? r.주평점_리뷰수 : ''))}`, rv); }   // 해외: 구글 먼저 (Stitch 통합)
  const k = r.주평점 || r.카카오평점; return join(k && `카카오 ${k}${n(r.주평점_리뷰수 || r.카카오리뷰수)}`, g, rv);
}
/** 유튜브 평가 '강추 2 · 좋음 1' → 유튜버 몇 명이 뭐라 했나 */
function ytWord(r) {
  if (r.구분 === '직접 기록') return '목록에 없는 곳';
  const m = [...String(r.평가 || '').matchAll(/(\S+?)\s*(\d+)/g)];
  const ch = new Set(String(r.채널 || '').split(',').map(x => x.trim()).filter(Boolean)).size;
  const best = m.find(x => x[1] === '강추');
  if (best) return `유튜버 ${best[2]}명 강추`;
  if (m.length) return `유튜버 ${m[0][2]}명 ${m[0][1]}`;
  return ch ? `유튜버 ${ch}명 소개` : '유튜브 소개';
}
/** 동네 표기: '마포구 서교동' · '부산 수영구' · '화성 동탄구'. 시트에 동네가 없으면 주소에서 한 단계 더 읽음 */
/** 동네 표기 통일 (Stitch 4): 동을 알면 '구·시 + 동'(마포구 서교동), 모르면 '시·도 + 구·시'(부산 수영구 · 강원 속초시). 길 이름은 안 씀 */
function areaOf(r) {
  if (abroad(r)) return areaAbroad(r);
  const a = String(r.주소 || '').split(/\s+/).filter(Boolean);
  const sido = typeof sidoOf === 'function' ? sidoOf(r) : '';
  const gu = a.find((x, i) => i <= 2 && /(구|군|시)$/.test(x) && !/^(서울|부산|대구|인천|광주|대전|울산|세종)/.test(x)) || '';
  const dong = (isDb(r) && r.동네 && /(동|\d가|읍|면|리)$/.test(r.동네) ? r.동네 : '') || a.find((x, i) => i >= 1 && i <= 4 && /^[가-힣]+(\d*동|\d+가|읍|면)$/.test(x)) || (String(r.주소 || '').match(/\(([가-힣]+\d*동)[,)]/) || [])[1] || '';
  const cityGu = gu || (isDb(r) && r.시군 && r.시군 !== sido ? r.시군 : '');
  if (dong && cityGu) return cityGu + ' ' + dong;
  if (sido && cityGu) return sido + ' ' + cityGu;
  return [sido || r.권역 || '', cityGu, dong].filter(Boolean).join(' ').trim();
}
const priceOf = r => { const p = String(r.가격1인 || '').replace(/[^\d]/g, ''); return p ? `1인 ${won(p)}원` : ''; };
/** 메뉴 글자 나누기: 쉼표·;·| 로 나누되 괄호 안 쉼표는 안 나눔 ('곱도리탕(곱창전골+찜닭, …)'이 잘리지 않게) */
function splitMenu(s) {
  const t = String(s || ''), open = '([{（【', close = ')]}）】', stack = [];
  for (let i = 0; i < t.length; i++) { if (open.includes(t[i])) stack.push(i); else if (close.includes(t[i])) stack.pop(); }
  const lone = new Set(stack);   // 안 닫힌 여는 괄호 ('곱도리탕(곱창전골+찜닭, …') 는 괄호로 안 침
  const out = []; let cur = '', dep = 0;
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (open.includes(ch) && !lone.has(i)) dep++;
    else if (close.includes(ch)) dep = Math.max(0, dep - 1);
    const num = ch === ',' && /\d/.test(t[i - 1] || '') && /^\d{3}(?!\d)/.test(t.slice(i + 1));   // '27,500원' 의 천 단위 쉼표는 안 나눔
    if (dep === 0 && !num && /[,;|\n、]/.test(ch)) { if (cur.trim()) out.push(cur.trim()); cur = ''; } else cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out.map(x => (x.match(/[([（]/g) || []).length > (x.match(/[)\]）]/g) || []).length ? x.replace(/[([（]([^)\]）]*)$/, ' $1').trim() : x);   // 짝 없는 '(' 는 빈칸으로
}
function menuText(r) {
  if (r.대표메뉴) return r.대표메뉴;
  const it = splitMenu(r.메뉴);
  return it.length ? it.slice(0, 3).join(', ') + (it.length > 3 ? ` 외 ${it.length - 3}` : '') : '';
}

/* ───── 지도 앱 ───── */
const MAPS = { naver: '네이버', kakao: '카카오', google: '구글' };
function mapPref() { try { const v = localStorage.getItem('matjip.map') || ''; return MAPS[v] ? v : 'naver'; } catch (e) { return 'naver'; } }
const mobile = () => /iPhone|iPad|Android/.test(navigator.userAgent);
function naverId(v) {
  const raw = String(v || '').trim();
  if (/^\d{5,}$/.test(raw)) return raw;
  try { const u = new URL(raw); if (!/(^|\.)naver\.com$/.test(u.hostname)) return ''; const m = u.pathname.match(/\/(\d{5,})(\/|$)/); return m ? m[1] : ''; } catch (e) { return ''; }
}
/** 가게 페이지: 시트에 링크가 있으면 그 가게, 없으면 이름+동네 검색 */
function placeUrl(kind, r) {
  const q = encodeURIComponent((fullName(r) + ' ' + (r.동네 || r.시군 || String(r.주소 || '').split(' ').slice(0, 2).join(' '))).trim());
  if (kind === 'naver') { const id = naverId(r.네이버지도); return id ? 'https://map.naver.com/p/entry/place/' + id : 'https://map.naver.com/p/search/' + q; }
  if (kind === 'kakao') return safe(r.카카오맵) || 'https://map.kakao.com/?q=' + q;
  return safe(r.구글맵) || 'https://www.google.com/maps/search/?api=1&query=' + q;
}
/** 길찾기 (기본 지도 앱). p = { name, y, x, addr } */
function routeUrl(p, mode, kind) {
  kind = kind || mapPref(); mode = mode || 'car';
  const ok = isFinite(p.x) && isFinite(p.y) && p.x && p.y, nm = String(p.name || '').replace(/[,/]/g, ' ');
  if (kind === 'kakao') return ok ? `https://map.kakao.com/link/to/${encodeURIComponent(nm)},${(+p.y).toFixed(6)},${(+p.x).toFixed(6)}` : 'https://map.kakao.com/?q=' + encodeURIComponent(nm + ' ' + (p.addr || ''));
  if (kind === 'google') return ok ? `https://www.google.com/maps/dir/?api=1&destination=${(+p.y).toFixed(6)},${(+p.x).toFixed(6)}&travelmode=${{ car: 'driving', walk: 'walking', transit: 'transit' }[mode] || 'driving'}` : 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(nm + ' ' + (p.addr || ''));
  if (mobile() && ok) return `nmap://route/${{ car: 'car', walk: 'walk', transit: 'public' }[mode] || 'car'}?` + new URLSearchParams({ dlat: p.y, dlng: p.x, dname: p.name, appname: location.hostname });
  return 'https://map.naver.com/p/search/' + encodeURIComponent(nm + ' ' + (p.addr || ''));
}
const ptOf = r => ({ name: fullName(r), y: parseFloat(r.위도), x: parseFloat(r.경도), addr: r.주소 || '' });
function openUrl(u) { if (!u) return; if (/^nmap:/.test(u)) { location.href = u; return; } const w = window.open(u, '_blank', 'noopener,noreferrer'); if (w) w.opener = null; }

/* ───── 뒤로 가기 (폰 뒤로 버튼) ─────
   시트·상세·검색을 열 때마다 기록을 한 칸 쌓고, 뒤로 가면 위에서부터 닫음 */
const H = { stack: [], pend: 0, spare: false };
function pushLayer(layer) {
  if (H.spare) { H.spare = false; history.replaceState({ d: H.stack.length + 1 }, ''); }   // 방금 닫은 시트 자리를 이어 씀
  else history.pushState({ d: H.stack.length + 1 }, '');
  H.stack.push(layer);
}
function dropLayer(layer, how) {
  const i = H.stack.lastIndexOf(layer); if (i < 0) return;
  H.stack.splice(i, 1);
  if (how === 'pop') return;
  if (how === 'reuse') { H.spare = true; setTimeout(() => { if (H.spare) { H.spare = false; H.pend++; history.back(); } }, 0); return; }
  H.pend++; history.back();
}
addEventListener('keydown', e => { if (e.key === 'Escape' && SHEET) { e.preventDefault(); closeSheet(); } });   // PC: Esc로 시트 닫기
addEventListener('popstate', e => {
  if (H.pend) { H.pend--; return; }
  const d = (e.state && e.state.d) || 0;
  while (H.stack.length > d) { const l = H.stack.pop(); l.close('pop'); }
});

/* ───── 바텀시트 · 알림 ───── */
let SHEET = null;
/** Stitch 시트: 손잡이 + 제목 (+ 작은 설명) + 닫기 */
function sheet(title, label, body, opt) {
  opt = opt || {};
  let layer = null;
  const re = !!SHEET, h0 = re && !opt.center && !SHEET.center ? SHEET.box.offsetHeight : 0;
  if (SHEET) { layer = SHEET.layer; SHEET.back.remove(); SHEET.box.remove(); }   // 시트 → 시트: 기록 칸은 그대로, 다시 올라오는 움직임 없이
  const back = h('div', (re ? '' : 'scrim-in ') + 'fixed inset-0 bg-toss-scrim/40 z-30 max-w-md mx-auto', null, { on: { click: () => closeSheet() } });
  let box;
  if (opt.center) {   // 가운데 크게 띄우기 (Stitch v2_5 점원·기사님께 보여주기)
    const panel = h('section', 'modal-in pointer-events-auto w-full max-w-md bg-toss-card flex flex-col gap-4 overflow-y-auto ' + (opt.full ? 'h-[100dvh] max-h-[100dvh] p-5 pt-6' : 'rounded-3xl p-5 shadow-2xl max-h-[90vh]'), [
      h('div', 'flex items-center justify-between gap-2', [
        h('div', 'flex flex-col min-w-0', [label ? h('span', 'text-[12px] font-bold text-toss-bluet', label) : null, h('h2', 'text-[18px] font-bold text-toss-ink break-keep', title)]),
        h('div', 'flex items-center gap-1.5 shrink-0', [opt.action || null, btn('w-9 h-9 rounded-full bg-toss-fill text-toss-body inline-flex items-center justify-center shrink-0', ic('close', 'text-[20px]'), () => closeSheet(), { 'aria-label': '닫기' })].filter(Boolean))])
    ].concat(body), { role: 'dialog', 'aria-modal': 'true', 'aria-label': typeof title === 'string' ? title : title.textContent });
    box = h('div', 'fixed inset-0 z-40 flex items-center justify-center pointer-events-none max-w-md mx-auto ' + (opt.full ? 'p-0' : 'p-3'), panel);   // full: 점원에게 보여줄 땐 화면 가득
    back.className = 'scrim-in fixed inset-0 bg-toss-ink/65 z-30 max-w-md mx-auto';   // 흐림 효과는 폰에서 버벅여서 뺌
  } else box = h('section', (re ? '' : 'sheet-in ') + 'fixed bottom-0 left-0 right-0 max-w-md mx-auto bg-toss-card rounded-t-3xl p-5 pb-7 z-40 flex flex-col gap-3.5 shadow-2xl max-h-[85vh] overflow-y-auto', [
    h('div', 'sheet-grab shrink-0', h('div', 'w-10 h-1 rounded-full bg-toss-line mx-auto')),
    h('div', 'sheet-grab flex items-center justify-between gap-2', [
      h('div', 'min-w-0', [h('h2', 'text-[18px] font-bold text-toss-ink break-keep', title), label ? h('p', 'text-[12px] font-medium text-toss-muted mt-0.5 break-keep', label) : null]),
      btn('text-[13px] font-bold text-toss-muted shrink-0', '닫기', () => closeSheet())
    ])
  ].concat(body), { role: 'dialog', 'aria-modal': 'true', 'aria-label': typeof title === 'string' ? title : title.textContent });
  document.body.append(back, box);
  const dh = h0 ? box.offsetHeight - h0 : 0;   // 열린 채로 칸이 늘고 줄면 위쪽 끝이 미끄러짐
  if (Math.abs(dh) > 1 && !calm()) box.animate([{ transform: `translateY(${dh}px)`, boxShadow: `0 ${Math.max(0, -dh)}px 0 rgb(var(--card))` }, { transform: 'none', boxShadow: '0 0 0 rgb(var(--card))' }], { duration: 240, easing: 'cubic-bezier(0.22,1,0.36,1)' });
  if (!opt.center) sheetDrag(box);
  if (!layer) { layer = { close: how => closeSheet(how) }; pushLayer(layer); }
  SHEET = { back, box, layer, onClose: opt.onClose, center: !!opt.center };
  document.documentElement.style.overflow = 'hidden';   // 창 뒤 화면이 같이 스크롤되지 않게
  return box;
}
/** 손잡이·제목 줄을 끌어내리면 닫힘, 덜 끌면 제자리로 (Stitch 10차 3) */
function sheetDrag(box) {
  let y0 = null, dy = 0, id = 0, t0 = 0, moved = false;
  box.addEventListener('pointerdown', e => {
    if (e.button > 0 || box.scrollTop > 2 || !e.target.closest('.sheet-grab') || e.target.closest('button,input,textarea,a,select')) return;
    y0 = e.clientY; dy = 0; moved = false; id = e.pointerId; t0 = Date.now();
  });
  box.addEventListener('pointermove', e => {
    if (y0 == null || e.pointerId !== id) return;
    const raw = e.clientY - y0; dy = Math.max(0, raw);
    if (moved || Math.abs(raw) > 4) { moved = true; box.classList.add('sheet-pull'); try { box.setPointerCapture(id); } catch (x) { } box.style.transition = 'none'; box.style.transform = `translateY(${raw < 0 ? rubber(raw, 32) : raw}px)`; }   // 위로는 고무줄
  });
  const up = e => {
    if (y0 == null || e.pointerId !== id) return;
    y0 = null; const fast = dy > 40 && dy / Math.max(1, Date.now() - t0) > 0.6;
    if (dy > 110 || fast) { box.style.transition = 'transform 250ms cubic-bezier(0.3,0.45,0.5,1)';   // 놓는 순간 확 튀지 않게 손가락 속도로 이어짐
      box.style.transform = 'translateY(100%)'; if (SHEET && SHEET.box === box) closeSheet(); }
    else if (moved) { box.style.transition = 'transform 220ms cubic-bezier(0.22,1,0.36,1)'; box.style.transform = ''; setTimeout(() => { if (y0 == null) { box.style.transition = ''; box.classList.remove('sheet-pull'); } }, 240); }
    dy = 0;
  };
  box.addEventListener('pointerup', up); box.addEventListener('pointercancel', up);
}
/** how: 'pop'(뒤로 버튼으로 닫힘) · 'reuse'(바로 다른 화면·시트를 열 때) · 비움(그냥 닫기) */
function closeSheet(how) {
  if (!SHEET) return;
  const s = SHEET; SHEET = null;
  document.documentElement.style.overflow = '';
  s.back.classList.add('scrim-out'); s.box.classList.add(s.center ? 'scrim-out' : 'sheet-out');
  s.back.style.pointerEvents = s.box.style.pointerEvents = 'none';
  setTimeout(() => { s.back.remove(); s.box.remove(); }, 270);   // 아래로 내려가며 닫힘
  dropLayer(s.layer, how);
  if (s.onClose) s.onClose();
}
/** 2단 확인 (Stitch 14): 첫 탭 → 빨간 '한 번 더 누르면 …', 5초 뒤 원래대로. 화면이 다시 그려져도 상태 유지 (key로 기억) */
/** 받침 따라 조사: josa('미티', '은', '는') → '미티는' (한글이 아니면 '은(는)') */
function josa(w, a, b) { const ch = String(w).trim().slice(-1), c = ch.charCodeAt(0) - 0xAC00; return w + (c >= 0 && c < 11172 ? (c % 28 ? a : b) : `${a}(${b})`); }
const ARM = {};
function confirmBtn(key, cls, label, armedLabel, fn, attrs) {
  const on = () => ARM[key] > Date.now();
  const b = btn(cls, on() ? armedLabel : label, () => {
    if (on()) { delete ARM[key]; return fn(); }
    ARM[key] = Date.now() + 5000; paint_();   // 3초는 빨간 글자 읽다가 풀려 버림
    setTimeout(() => { if (!on()) paint_(); }, 5050);
  }, attrs);
  const paint_ = () => { if (!b.isConnected) return; b.textContent = on() ? armedLabel : label; b.classList.toggle('arm-red', on()); };
  if (on()) { b.classList.add('arm-red'); setTimeout(() => { if (!on()) paint_(); }, ARM[key] - Date.now() + 50); }
  return b;
}

/* ───── 목록 모션 (motion-tokens.css) ───── */
const ENTER = new Set();   // 다음에 그릴 때 m-enter 를 붙일 키 (추가·되돌리기)
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
/** 그릴 때: 이 키가 방금 들어온 줄이면 들어오는 모션 */
function enterCls(key) { return ENTER.delete(key) && !calm() ? ' m-enter' : ''; }
/** 줄 빼기: 높이를 접으며 사라진 뒤 fn() (모션 끔이면 바로) */
function leaveEl(el, fn) {
  if (!el || !el.isConnected || calm()) return fn();
  const gap = parseFloat(getComputedStyle(el.parentElement).rowGap) || 0;
  el.style.height = el.offsetHeight + 'px'; el.classList.add('m-leave');
  requestAnimationFrame(() => requestAnimationFrame(() => { el.style.height = '0px'; el.style.marginBottom = -gap + 'px'; el.classList.add('m-gone'); }));
  let done = false; const end = () => { if (!done) { done = true; fn(); } };
  el.addEventListener('transitionend', e => { if (e.target === el && e.propertyName === 'height') end(); });
  setTimeout(end, 400);   // transitionend 가 안 올 때
}

/* ───── 1.2.9 모션: 어디서 왔고 어디로 가는지 ───── */
/** 탭 표시가 앞 자리에서 미끄러져 옴. tabPick(누를 때) → 다시 그린 뒤 tabSlide. 중간에 또 그려도 이어서 움직임 */
const TABM = {}, TAB_MS = 260;
function tabPick(key, i) { TABM[key] = { i, t: 0 }; }
function tabSlide(wrap, key, cur) {
  const m = TABM[key]; if (!m || m.i === cur || calm()) return wrap;
  const now = performance.now(); m.t = m.t || now; const past = now - m.t;
  if (past >= TAB_MS) { delete TABM[key]; return wrap; }
  queueMicrotask(() => {   // 화면에 붙은 뒤, 그려지기 전
    const a = wrap.children[m.i], b = wrap.children[cur], th = b && b.querySelector('.tab-th');
    if (!wrap.isConnected || !a || !th || !b.offsetWidth) return;
    const o = { duration: TAB_MS, easing: 'cubic-bezier(0.22,1,0.36,1)' };
    [th.animate([{ transform: `translateX(${a.offsetLeft - b.offsetLeft}px) scaleX(${a.offsetWidth / b.offsetWidth})` }, { transform: 'none' }], o),
      th.animate([{ scale: '1 1' }, { scale: '1.1 0.94', offset: 0.35 }, { scale: '1 1' }], { duration: TAB_MS })].forEach(x => { x.currentTime = past; });
  });
  return wrap;
}
const MODE_I = ['car', 'walk', 'transit'];
const tabTh = cls => h('span', 'tab-th ' + cls, null, { 'aria-hidden': 'true' });
/** 저장 버튼: 동그란 로딩으로 줄었다가 체크. job이 false를 돌려주면(실패) 체크 없이 원래대로 */
async function morphBtn(b, job) {
  if (b.dataset.busy) return false;
  const kids = [...b.childNodes], w = b.offsetWidth, hh = b.offsetHeight, soft = calm();
  b.dataset.busy = '1'; b.disabled = true; b.setAttribute('aria-busy', 'true');
  b.style.maxWidth = w + 'px'; b.style.minHeight = hh + 'px'; b.classList.add('morph'); b.replaceChildren(h('span', 'morph-spin animate-spin', null, { role: 'status', 'aria-label': '저장 중' }));
  if (!soft) { void b.offsetWidth; b.style.maxWidth = hh + 'px'; }
  const back = () => { b.replaceChildren(...kids); b.style.maxWidth = w + 'px'; b.classList.remove('morph'); b.disabled = false; b.removeAttribute('aria-busy'); delete b.dataset.busy; setTimeout(() => { if (!b.dataset.busy) b.style.maxWidth = b.style.minHeight = ''; }, 240); };
  let ok;
  try { [ok] = await Promise.all([job(), new Promise(r => setTimeout(r, soft ? 0 : 260))]); } catch (e) { back(); throw e; }
  if (ok === false) { back(); return false; }
  b.replaceChildren(ic('check', 'morph-ok text-[22px]')); b.setAttribute('aria-label', '저장됨');
  await new Promise(r => setTimeout(r, soft ? 0 : 380));
  return true;
}

/* ───── 1.2.10 모션: 눌림 피드백 · 흔들기 · 숫자 넘어감 · 고무줄 ───── */
/** 찜·체크: 방금 켠 것만 꾹 눌림. popMark(켤 때) → 그릴 때 popCls */
const POP = {};
const popMark = key => { POP[key] = performance.now(); };
const popCls = (key, cls) => POP[key] && performance.now() - POP[key] < 300 && !calm() ? ' ' + (cls || 'm-press') : '';
/** 헤더 높이가 바뀔 때 아래 목록이 툭 튀지 않고 밀려 옴. 높이를 매 프레임 바꾸면 카드 전체를 다시 배치해서 버벅이므로 위치(transform)만 움직임.
    from = 바뀌기 전 높이, below = 헤더 아래 목록 */
function growEl(el, from, below) {
  const d = el.offsetHeight - from; if (!from || !el.offsetHeight || Math.abs(d) < 2 || calm()) return;
  const o = { duration: 240, easing: 'cubic-bezier(0.22,1,0.36,1)' };
  if (below) { if (below._grow) below._grow.cancel(); below._grow = below.animate([{ transform: `translateY(${-d}px)` }, { transform: 'none' }], o); }
  if (d > 0) el.animate([{ clipPath: `inset(0 0 ${d}px 0 round 0 0 24px 24px)` }, { clipPath: 'inset(0 0 0 0 round 0 0 24px 24px)' }], o);
  else el.animate([{ boxShadow: `0 ${-d}px 0 rgb(var(--card))` }, { boxShadow: '0 0 0 rgb(var(--card))' }], o);
}
/** 다시 그려서 내용이 짧아져도 보던 자리 그대로 (바보: 필터를 눌렀을 때 화면이 끌려 올라가는 게 불쾌함).
    그리기 전에 지금 보는 곳까지 화면 길이를 잡아 두고, 위로 올리면 그만큼 풀어 줌 */
let HOLD = 0;
/** 다시 그릴 때 아래 칸이 툭 튀지 않고 미끄러지게 (바보: 모션을 주던지 틀에서 바뀌던지).
    root 안의 [data-fl=이름] 칸을 이름으로 이어서 예전 자리 → 새 자리로 옮김. 새로 생긴 칸은 옅게 나타나고, data-grow 칸은 바닥이 늘고 줄어듦 */
function flowY(root, run) {
  if (calm() || !root || !root.offsetHeight) return run();
  const all = () => [...root.querySelectorAll('[data-fl]')], at = e => { const b = e.getBoundingClientRect(); return { x: b.left, y: b.top + window.scrollY, h: b.height }; };
  const was = new Map(all().map(e => [e.dataset.fl, at(e)]).filter(x => x[1].h)), ret = run();
  if (!was.size || !root.offsetHeight) return ret;
  const els = all(); els.forEach(e => { (e._flow || []).forEach(a => a.cancel()); e._flow = []; });
  const now = new Map(els.map(e => [e, at(e)])), mv = new Map(), top = window.scrollY - 100, bot = window.scrollY + window.innerHeight + 100, o = { duration: 240, easing: 'cubic-bezier(0.22,1,0.36,1)' };
  els.forEach(e => {
    const n = now.get(e), w = was.get(e.dataset.fl), p = e.parentElement.closest('[data-fl]'), pd = (p && mv.get(p)) || { x: 0, y: 0 };
    const d = w && n.h ? { x: w.x - n.x, y: w.y - n.y } : pd; mv.set(e, d);
    if (!n.h || ((n.y > bot || n.y + n.h < top) && (!w || w.y > bot || w.y + w.h < top))) return;   // 화면 밖은 그대로
    if (!w) { if (!p || was.has(p.dataset.fl)) e._flow.push(e.animate([{ opacity: 0 }, {}], o)); return; }
    const x = d.x - pd.x, y = d.y - pd.y;
    if (Math.abs(x) > 1 || Math.abs(y) > 1) e._flow.push(e.animate([{ transform: `translate(${x}px, ${y}px)` }, { transform: 'none' }], o));
    if ('grow' in e.dataset) growEl(e, w.h);
  });
  return ret;
}
const holdBox = () => $('vList').parentElement;
function holdY() {
  const y = Math.min(window.scrollY, document.documentElement.scrollHeight - window.innerHeight); if (y <= 0) return;
  HOLD = y + window.innerHeight; holdBox().style.minHeight = HOLD + 'px';
}
function freeY() { if (HOLD) { HOLD = 0; holdBox().style.minHeight = ''; } }
window.addEventListener('scroll', () => {
  if (!HOLD) return; const y = window.scrollY + window.innerHeight;
  if (window.scrollY <= 0) freeY(); else if (y < HOLD) { HOLD = y; holdBox().style.minHeight = y + 'px'; }
}, { passive: true });
/** 굵어져도 폭이 그대로인 칩 글자 (옆 칩이 밀리지 않게) */
const fixW = t => h('span', 'fix-w', t, { 'data-t': t });
/** 잘못 넣은 칸을 고개 젓듯 천천히 흔듦 (바보가 고름) */
function shakeEl(el) {
  if (!el || calm()) return;
  el.animate([0, -9, 9, -6, 0].map(x => ({ transform: `translateX(${x}px)` })), { duration: 520, easing: 'cubic-bezier(0.22,1,0.36,1)' });
}
/** 글 속 첫 숫자가 통째로 살짝 넘어감 (바보가 고름). 커지면 아래에서, 작아지면 위에서. past = 이미 지난 시간(ms) */
const ROLL_MS = 200, NUM = /\d[\d.]*/;
function roll(el, was, now, past) {
  const a = NUM.exec(was || ''), b = NUM.exec(now);
  if (!a || !b || a[0] === b[0] || calm()) return void (el.textContent = now);
  const n = h('span', 'inline-block', b[0]), y = parseFloat(b[0]) > parseFloat(a[0]) ? 8 : -8;
  el.replaceChildren(now.slice(0, b.index), n, now.slice(b.index + b[0].length));
  const k = n.animate([{ transform: `translateY(${y}px)`, opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: ROLL_MS, easing: 'cubic-bezier(0.22,1,0.36,1)' });
  if (past) k.currentTime = past;
}
/** 화면에 있는 글 바꾸기 */
function rollSet(el, text) { const was = el._txt == null ? el.textContent : el._txt; el._txt = text; if (was !== text) roll(el, was, text); }
/** 매번 새로 그리는 글: key로 앞 값을 기억 */
const ROLLK = {};
function rollKeep(el, key, text) {
  const now = performance.now(); let k = ROLLK[key];
  if (!k || k.to !== text) k = ROLLK[key] = { from: k && k.to, to: text, t: now };
  if (k.from && now - k.t < ROLL_MS) roll(el, k.from, text, now - k.t); else el.textContent = text;
  return el;
}
/** 고무줄: 끝을 넘겨 끌수록 덜 따라옴 (최대 max px) */
const rubber = (d, max) => Math.sign(d) * max * (1 - 1 / (Math.abs(d) * 0.55 / max + 1));
const inSheet = el => !!SHEET && SHEET.box.contains(el);

let toastT = 0;
/** 알림. act·fn을 주면 오른쪽에 버튼 (예: 되돌리기) */
/** keep=true면 hideToast()가 올 때까지 남음 (위치 찾는 중처럼 오래 걸리는 일) */
function hideToast() { toastOut($('toast')); clearTimeout(toastT); }
/** 토스트가 뚝 사라지지 않고 아래로 살짝 내려가며 사라짐 (Stitch 10차 3, 220ms) */
function toastOut(e) {
  if (!e || e.hidden) return;
  if (calm()) { e.hidden = true; return; }
  e.classList.add('toast-out'); clearTimeout(e._out);
  e._out = setTimeout(() => { e.hidden = true; e.classList.remove('toast-out'); }, 220);
}
function toast(t, act, fn, keep) {
  let e = $('toast');
  if (!e) { e = h('div', 'toast fixed left-1/2 -translate-x-1/2 bottom-24 z-50 max-w-[92%] px-4 py-2.5 rounded-full bg-[#191F28] text-white text-[13px] font-semibold shadow-lg break-keep flex items-center gap-3', null, { id: 'toast', role: 'status' }); document.body.append(e); }   // Stitch 14: 어두운 알약
  e.replaceChildren(...[h('span', 'text-center flex-1', t), act ? btn('shrink-0 px-2.5 py-1 rounded-full text-[#A5B4FC] text-[13px] font-bold', act, () => { toastOut(e); fn(); }) : null].filter(Boolean));
  clearTimeout(e._out); e.classList.remove('toast-out');
  e.hidden = false; clearTimeout(toastT); if (!keep) toastT = setTimeout(() => toastOut(e), act ? 5000 : 2600);
}
/** 복사: 클립보드 → 안 되면 예전 방식. 누른 버튼(el)에도 '복사됨' 표시 */
function copy(t, ok, el) {
  const done = () => { toast(ok || '복사했어요'); if (el && el.isConnected) { const old = [...el.childNodes]; el.replaceChildren(ic('check', 'text-[15px]'), h('span', '', '복사됨')); setTimeout(() => { if (el.isConnected) el.replaceChildren(...old); }, 1500); } };
  const legacy = () => { const ta = h('textarea', 'fixed -left-[9999px] top-0', t); document.body.append(ta); ta.select(); let r = false; try { r = document.execCommand('copy'); } catch (e) { } ta.remove(); r ? done() : toast('복사 실패 — 길게 눌러 직접 복사'); };
  if (!navigator.clipboard) return legacy();
  let settled = false;
  navigator.clipboard.writeText(t).then(() => { settled = true; done(); }, () => { settled = true; legacy(); });
  setTimeout(() => { if (!settled) { settled = true; legacy(); } }, 1200);   // 권한 창에서 멈추면 예전 방식으로
}

/* 선택 칩 공통 모양 (Stitch: 선택 = 인디고 틴트 + 테두리) */
const PICK_ON = 'bg-toss-act text-toss-act-ink border border-toss-act-line font-bold';
const PICK_OFF = 'bg-toss-fill text-toss-body border border-transparent font-semibold';
/** 세그먼트(2~3칸) — 고른 칸은 흰 카드 */
function seg(items, cur, onPick, cls) {
  const key = items.map(x => x[0]).join(), at = items.findIndex(x => x[0] === cur);
  return tabSlide(h('div', 'tabs grid gap-1 p-1 rounded-2xl bg-toss-fill ' + (cls || `grid-cols-${items.length}`), items.map(([v, label, icon]) => {
    const on = v === cur;
    return btn('min-h-10 rounded-xl text-[14px] inline-flex items-center justify-center gap-1.5 ' + (on ? 'relative text-toss-ink font-bold' : 'text-toss-muted font-semibold'),
      [on ? tabTh('bg-toss-card shadow-sm rounded-xl') : null, icon ? ic(icon, 'text-[17px] ' + (on ? 'text-toss-bluet' : '')) : null, h('span', '', label)], () => { tabPick(key, at); onPick(v); }, { 'aria-pressed': String(on) });
  })), key, at);
}
