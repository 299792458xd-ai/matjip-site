'use strict';
/* 여행 동선 — 담기 → 순서 → 카카오 길찾기로 시간 계산(결과 그대로) → 영업시간 검사 → 저장(기기 / 쓰기 열쇠면 시트)
   저장 규칙: 내 위치 좌표는 어디에도 저장·복사 안 함 / 카카오에서 찾은 외부 장소는 이름·장소 ID·링크만 저장 (좌표·주소는 카카오 정책상 저장 금지 → 계산할 때 다시 받음) */

const DKEY = 'matjip.draft', TKEY = 'matjip.trips', STAY = 60, DAYS = '일월화수목금토';
const T = { draft: null, sheet: [], geo: new Map() };   // geo: 외부 장소 좌표 (이 화면 메모리에만)

function lsGet(k, d) { try { return JSON.parse(localStorage.getItem(k) || 'null') ?? d; } catch (e) { return d; } }
function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { } }
// 한국 날짜로 내일 (새벽에 UTC로 자르면 '오늘'이 되던 문제)
function kstDate(addDays) { const t = new Date(Date.now() + 9 * 3600e3 + (addDays || 0) * 864e5); return t.toISOString().slice(0, 10); }
function newDraft() {
  return { id: 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), name: '', date: kstDate(1), time: '09:00', start: 'first', stops: [], result: null };
}
function draft() {
  if (!T.draft) { T.draft = lsGet(DKEY, null) || newDraft(); T.draft.stops.forEach(withGeo); }
  return T.draft;
}
/** 저장용 사본: 외부 장소 좌표·주소, 출발 좌표, 카카오 주차장 결과는 뺌 */
function storable(d) {
  const c = JSON.parse(JSON.stringify(d));
  c.stops = c.stops.map(s => s.ext ? { tab: 'ext', key: s.key, kind: s.kind, label: s.label, name: s.name, ext: true, url: s.url, stay: s.stay } : s);
  if (c.result) { c.result.start = c.result.start ? { name: '내 위치' } : null; delete c.result.parking; }
  return c;
}
function withGeo(s) { const g = s.ext && T.geo.get(s.key); if (g) Object.assign(s, g); return s; }
function addExt(it) { T.geo.set(it.key, { x: it.x, y: it.y, addr: it.addr }); return it; }
function saveDraft() { const d = draft(); lsSet(DKEY, storable(d)); $('pickCount').textContent = d.stops.length ? `(${d.stops.length})` : ''; }
/** 좌표 없는 외부 장소는 카카오에서 장소 ID로 다시 찾음 */
async function ensureGeo(d) {
  for (const s of d.stops) {
    if (!s.ext || isFinite(s.x) && isFinite(s.y) && s.x && s.y) continue;
    if (withGeo(s).x) continue;
    const j = await api(S.conn, { act: 'place', id: String(s.key).replace(/^k:/, ''), name: s.name });
    if (!j.found) throw new Error(`'${s.name}' 위치를 카카오에서 다시 못 찾음 — 빼거나 다시 검색해서 넣어 줘`);
    Object.assign(s, addExt({ key: s.key, x: j.x, y: j.y, addr: j.addr }));
  }
}
const stayOf = s => s.kind === '숙소' ? 0 : STAY;   // 숙소는 그날 마지막 도착(체크인)이라 기본 0분

/* ───── 담기 ───── */
function kindOf(r, tab) {
  return window.kindOfRow ? kindOfRow(r, tab) : '식당';   // 색 = 큰 종류 (app.js와 같은 규칙)
}
function pickItem(r, tab) {
  return {
    tab, key: tab === 'db' ? r.식당ID : r.키, kind: kindOf(r, tab),
    name: tab === 'db' ? r.이름 + (r.지점 && r.지점 !== '단일' ? ' ' + r.지점 : '') : r.식당,
    x: parseFloat(r.경도), y: parseFloat(r.위도), addr: r.주소 || '', hours: r.영업시간 || '', closed: r.정기휴무 || '',
    label: (tab === 'etc' ? r.구분 : r.음식문화 || r.업종) || '',   // 이름표 글자 (한식·일식…), 색은 kind
    parkShop: r.식당주차 || '', parkNear: r.근처주차 || '',
    park: [r.주차판정 && '주차 ' + r.주차판정, r.식당주차 && '가게 ' + r.식당주차, r.근처주차 && '근처 ' + r.근처주차].filter(Boolean).join(' · '),
    naver: r.네이버지도 || '', kakao: r.카카오맵 || '', stay: kindOf(r, tab) === '숙소' ? 0 : STAY
  };
}
function pickBtn(r, tab) {
  const d = draft(), key = tab === 'db' ? r.식당ID : r.키, has = () => draft().stops.some(s => s.key === key);
  const b = el('button', 'btn trip');
  const look = () => { const on = has(); b.textContent = on ? '✓ 여행' : '＋ 여행'; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); };
  if (isNaN(parseFloat(r.위도)) || isNaN(parseFloat(r.경도))) { b.disabled = true; b.textContent = '여행'; b.title = '좌표가 없어 담을 수 없음'; return b; }
  b.onclick = () => {
    const d = draft();
    if (has()) d.stops = d.stops.filter(s => s.key !== key); else d.stops.push(pickItem(r, tab));
    d.result = null; saveDraft(); look();
  };
  look();
  return b;
}

/* ───── 카카오 장소 검색 (DB에 없는 곳) ───── */
const KIND = { FD6: '식당', CE7: '카페', AT4: '관광', CT1: '관광', AD5: '숙소', PK6: '주차' };
async function findPlace() {
  const q = $('tQ').value.trim(), box = $('tFound');
  if (q.length < 2) return msg('두 글자 이상 넣어 줘');
  box.replaceChildren(el('p', 'note', '카카오에서 찾는 중…'));
  try {
    const j = await api(S.conn, { act: 'search', q });
    box.replaceChildren();
    if (!j.places.length) return box.append(el('p', 'note', '검색 결과 없음'));
    j.places.forEach(p => {
      const kind = KIND[p.code] || '기타';
      const it = { tab: 'ext', key: 'k:' + p.id, kind, name: p.name, x: +p.x, y: +p.y, addr: p.addr, hours: '', closed: '', park: '', ext: true, url: p.url, stay: kind === '숙소' ? 0 : STAY };
      const row = el('div', 'found');
      row.dataset.kind = it.kind;
      const info = el('div'); const nb = el('div', 'thead'); nb.append(el('b', '', p.name), el('span', 'kchip', it.kind)); info.append(nb, el('small', '', join(p.cat, p.addr)));
      const b = el('button', 'btn trip');
      const has = () => draft().stops.some(s => s.key === it.key);
      const look = () => { b.textContent = has() ? '✓ 여행' : '＋ 여행'; b.classList.toggle('on', has()); };
      b.onclick = () => { const d = draft(); if (has()) d.stops = d.stops.filter(s => s.key !== it.key); else d.stops.push(addExt(Object.assign({}, it))); d.result = null; saveDraft(); look(); drawTrip(); };
      look(); row.append(info, b); box.append(row);
    });
  } catch (e) { box.replaceChildren(el('p', 'note', e.message === 'request' ? '웹 앱이 예전 버전이야 — 새 버전 배포 필요' : '검색 실패')); }
}

/* ───── 영업시간 검사 (시트 [영업시간]·[정기휴무] 글자 그대로 읽음) ───── */
const hm = (h, m) => +h * 60 + +m;
function dayInfo(s, dateStr) {
  const day = DAYS[new Date(dateStr + 'T12:00:00+09:00').getDay()];
  if (s.closed && new RegExp(day + '요일').test(s.closed)) return { off: true };
  if (!s.hours) return null;
  const seg = s.hours.split('|')[0].split(';').map(x => x.trim()).find(x => x.startsWith(day + ' '));
  if (!seg) return null;
  const ranges = [...seg.matchAll(/(\d{1,2}):(\d{2})\s*[-~]\s*(\d{1,2}):(\d{2})/g)]
    .map(m => { const a = hm(m[1], m[2]); let b = hm(m[3], m[4]); if (b <= a) b += 1440; return [a, b]; });
  const lo = seg.match(/라스트\s*오더\s*(\d{1,2}):(\d{2})/);
  if (!ranges.length) return /휴무|휴업/.test(seg) ? { off: true } : null;
  return { ranges, last: lo ? hm(lo[1], lo[2]) : null };
}
const clock = m => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
function warnings(s, arrive, leave, dateStr) {
  if (!arrive) return [];
  const info = dayInfo(s, dateStr), a = hm(...arrive.slice(11).split(':')), l = a + (+s.stay || 0);
  if (s.kind === '숙소') return [];
  if (s.ext) return [['gray', '외부 장소 — 영업시간 직접 확인']];
  if (!info) return s.kind === '식당' ? [['gray', '영업시간 정보 없음']] : [];
  if (info.off) return [['warn', '그날 휴무']];
  const r = info.ranges.find(([x, y]) => a >= x && a < y);
  if (!r) {
    const next = info.ranges.map(([x]) => x).filter(x => x > a).sort((p, q) => p - q)[0];   // 너무 일찍 도착 → 문 여는 시각까지 늦추기
    return [['warn', `도착 ${clock(a)} — 영업시간 아님 (${info.ranges.map(([x, y]) => clock(x) + '-' + clock(y)).join(', ')})`, next != null ? next - a : null]];
  }
  const w = [];
  if (info.last != null && a > info.last) w.push(['warn', `라스트오더 ${clock(info.last)} 지남`]);
  if (l > r[1]) w.push(['warn', `머무는 중 마감 ${clock(r[1])}`]);
  return w;
}

/* ───── 순서 ───── */
const dist = (a, b) => { const R = Math.PI / 180, x = (b.x - a.x) * Math.cos((a.y + b.y) / 2 * R), y = b.y - a.y; return Math.hypot(x, y); };
function orderNear(start) {
  const d = draft(), rest = d.stops.slice(), out = [];
  let cur = start || rest.shift();
  if (!start) out.push(cur);
  while (rest.length) { rest.sort((p, q) => (p.kind === '숙소') - (q.kind === '숙소') || dist(cur, p) - dist(cur, q)); cur = rest.shift(); out.push(cur); }
  d.stops = out; d.result = null; saveDraft(); drawTrip();
}
function here() {
  return new Promise((ok, no) => {
    if (S.here) return ok({ x: S.here[1], y: S.here[0], name: '내 위치' });
    if (!navigator.geolocation) return no(new Error('위치를 못 씀'));
    navigator.geolocation.getCurrentPosition(p => { S.here = [p.coords.latitude, p.coords.longitude]; ok({ x: S.here[1], y: S.here[0], name: '내 위치' }); },
      () => no(new Error('위치를 못 가져옴 (권한 확인)')), { timeout: 15000, maximumAge: 300000 });
  });
}

/* ───── 시간 계산: 카카오 결과 그대로 ───── */
async function calc() {
  const d = draft();
  if (!d.stops.length) return msg('담은 장소가 없음');
  msg('카카오 길찾기 조회 중…');
  try {
    const start = d.start === 'here' ? await here() : null;
    await ensureGeo(d);
    const j = await api(S.conn, { act: 'route', date: d.date, time: d.time, start, priority: d.pri || 'RECOMMEND', noToll: !!d.noToll,
      stops: d.stops.map(s => ({ x: s.x, y: s.y, name: s.name, stay: s.stay })) });
    d.result = { start, legs: j.legs, times: j.times, parking: j.parking || null, parkSrc: j.parkSrc || 'kakao', at: new Date().toISOString() };
    saveDraft(); drawTrip();
    const bad = j.legs.filter(l => !l.ok).length;
    msg(bad ? `조회 실패 구간 ${bad}개 — 그 뒤 시간은 비워 둠 (추정으로 안 채움). [AI 프롬프트 복사]로 확인 가능` : '카카오 길찾기 결과 그대로 계산함');
  } catch (e) {
    msg({ nokakao: '카카오 키(KAKAO_KEY)가 스크립트 속성에 없음', quota: '오늘 길찾기 호출 한도 다 씀 — 내일 다시', request: '날짜·시각·좌표 확인' }[e.message] || e.message || '계산 실패');
  }
}

/* ───── 그리기 ───── */
function msg(t) { $('tMsg').textContent = t; }
function legLink(a, b) {
  const mobile = /iPhone|iPad|Android/.test(navigator.userAgent);
  const x = el('a', 'btn naver', '네이버 길찾기');
  x.rel = 'noopener noreferrer';
  if (mobile && isFinite(a.x) && isFinite(b.x) && a.x && b.x) {   // 네이버지도 앱 길찾기 (자동차) — 좌표 없으면(다시 연 '내 위치') 검색으로
    const q = new URLSearchParams({ slat: a.y, slng: a.x, sname: a.name, dlat: b.y, dlng: b.x, dname: b.name, appname: location.hostname });
    x.href = 'nmap://route/car?' + q;
  } else { x.href = 'https://map.naver.com/p/search/' + encodeURIComponent(b.name + ' ' + (b.addr || '')); x.target = '_blank'; }
  return x;
}
function stopRow(s, i) {
  const d = draft(), li = el('li', 'tstop'); li.dataset.kind = s.kind;
  const head = el('div', 'thead'); head.append(el('span', 'num', String(i + 1)), el('b', '', s.name), el('span', 'kchip', s.label || s.kind));
  if (s.ext) head.append(el('span', 'tag', '외부'));
  li.append(head);
  const st = el('input'); st.type = 'number'; st.min = 0; st.max = 600; st.step = 10; st.value = s.stay; st.className = 'stay'; st.setAttribute('aria-label', '머무는 분');
  // 입력 중엔 값만 저장 — 목록을 다시 그리면 바로 누른 [위로/아래로]가 사라져서 첫 클릭이 씹혔음
  st.oninput = () => { s.stay = Math.max(0, Math.min(600, +st.value || 0)); if (d.result) { d.result = null; $('tResult').replaceChildren(); } saveDraft(); };
  const stayRow = el('div', 'tstay'); stayRow.append(el('span', 'note', '머무는 시간'), st, el('span', 'note', '분'));
  li.append(stayRow);
  const box = el('div', 'tbtns');
  const mv = (dx) => { const j = i + dx; if (j < 0 || j >= d.stops.length) return; [d.stops[i], d.stops[j]] = [d.stops[j], d.stops[i]]; d.result = null; saveDraft(); drawTrip(); };
  [['위로', () => mv(-1)], ['아래로', () => mv(1)], ['삭제', () => { d.stops.splice(i, 1); d.result = null; saveDraft(); drawTrip(); }]]
    .forEach(([t, f]) => { const b = el('button', 'small' + (t === '삭제' ? ' danger' : ''), t); b.onclick = f; box.append(b); });
  li.append(box);
  return li;
}
/** 동선 그림: 바탕 지도 없이 점·선만 (외부 스크립트·키 없음 → 오프라인도 됨). 누르면 카카오맵 길찾기로 */
const SVG = 'http://www.w3.org/2000/svg';
function svg(tag, attr, text) { const e = document.createElementNS(SVG, tag); Object.entries(attr).forEach(([k, v]) => e.setAttribute(k, v)); if (text != null) e.textContent = text; return e; }
function kakaoRoute(pts) {   // 카카오맵 웹 길찾기 링크 (이름,위도,경도 / … 차례대로)
  return 'https://map.kakao.com/link/by/car/' + pts.map(p => encodeURIComponent(String(p.name).replace(/[,/]/g, ' ')) + ',' + (+p.y).toFixed(6) + ',' + (+p.x).toFixed(6)).join('/');
}
function drawMap(box, pts, hasStart) {
  const ok = pts.every(p => isFinite(p.x) && isFinite(p.y) && p.x && p.y);
  if (!ok || pts.length < 2) return;
  const all = pts;
  // 출발지가 장소들보다 훨씬 멀면(서울→속초 같은) 장소들이 한 점에 뭉치니 그림에서는 출발을 뺌
  const rest = hasStart ? pts.slice(1) : pts, span = Math.max(...rest.map(p => Math.max(...rest.map(q => dist(p, q))))), far = hasStart && rest.length > 1 && dist(pts[0], rest[0]) > 4 * span;
  if (far) { pts = rest; hasStart = false; }
  // 웹 메르카토르: 화면(W×H)에 다 들어가는 가장 큰 줌을 골라 오픈스트리트맵 바탕 이미지(256px 조각)를 깔고 그 위에 점·선
  const W = 680, H = 420, pad = 56, T = 256;
  const mx = (x, z) => (x + 180) / 360 * T * 2 ** z;
  const my = (y, z) => { const s = Math.sin(y * Math.PI / 180); return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * T * 2 ** z; };
  let z = 17;
  while (z > 5) {
    const X = pts.map(p => mx(p.x, z)), Y = pts.map(p => my(p.y, z));
    if (Math.max(...X) - Math.min(...X) <= W - 2 * pad && Math.max(...Y) - Math.min(...Y) <= H - 2 * pad) break;
    z--;
  }
  // 줌 사이 크기는 조각을 최대 2배까지 키워서 꽉 차게 (화면에는 절반쯤으로 줄어 보여서 흐리지 않음)
  const X0 = pts.map(p => mx(p.x, z)), Y0 = pts.map(p => my(p.y, z));
  const sc = Math.max(1, Math.min(2, (W - 2 * pad) / (Math.max(...X0) - Math.min(...X0) || 1), (H - 2 * pad) / (Math.max(...Y0) - Math.min(...Y0) || 1)));
  const X = X0.map(v => v * sc), Y = Y0.map(v => v * sc), TS = T * sc;
  const left = (Math.min(...X) + Math.max(...X)) / 2 - W / 2, top = (Math.min(...Y) + Math.max(...Y)) / 2 - H / 2;
  const at = i => [X[i] - left, Y[i] - top];
  const wrap = el('div', 'tmapwrap'), tiles = el('div', 'ttiles');
  const pct = (v, of) => (v / of * 100).toFixed(3) + '%';
  for (let tx = Math.floor(left / TS); tx * TS < left + W; tx++) for (let ty = Math.floor(top / TS); ty * TS < top + H; ty++) {
    if (ty < 0 || ty >= 2 ** z) continue;
    const im = document.createElement('img');
    im.alt = ''; im.decoding = 'async'; im.loading = 'lazy'; im.referrerPolicy = 'strict-origin';   // 오픈스트리트맵 이용 규칙: 출처 사이트 주소만 보냄
    im.src = `https://tile.openstreetmap.org/${z}/${((tx % 2 ** z) + 2 ** z) % 2 ** z}/${ty}.png`;
    im.onerror = () => im.remove();   // 오프라인이면 바탕 없이 선만
    Object.assign(im.style, { left: pct(tx * TS - left, W), top: pct(ty * TS - top, H), width: pct(TS, W), height: pct(TS, H) });
    tiles.append(im);
  }
  const g = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'tmap', role: 'img', 'aria-label': '동선 지도 — 누르면 카카오맵 길찾기' });
  g.append(svg('polyline', { points: pts.map((_, i) => at(i).join(',')).join(' '), class: 'tline' }));
  pts.forEach((p, i) => {
    const [x, y] = at(i), start = hasStart && i === 0;
    g.append(svg('rect', { x: x - 26, y: y - 26, width: 52, height: 52, rx: 14, class: start ? 'tdot start' : 'tdot' }));
    g.append(svg('text', { x, y: y + 10, class: 'tdotn' }, start ? '출' : String(hasStart ? i : i + 1)));
  });
  wrap.append(tiles, g, el('span', 'tosm', '© OpenStreetMap'));
  const a = el('a', 'tmapbox'); a.href = kakaoRoute(all); a.target = '_blank'; a.rel = 'noopener noreferrer';
  a.append(wrap, el('span', 'note', (far ? '출발지는 멀어서 지도에서 뺌 (길찾기에는 들어감) · ' : '') + '지도를 누르면 카카오맵에서 이 순서 그대로 길찾기' + (hasStart || far ? ' — 출발 위치도 카카오에 같이 넘어가요' : '')));
  box.append(a);
}
function bigTime(label, hhmm) { const s = el('span', 'tt'); s.append(document.createTextNode(label + ' '), el('b', '', hhmm)); return s; }
function drawResult() {
  const d = draft(), r = d.result, box = $('tResult');
  box.replaceChildren();
  if (!r) return;
  let fixShown = false;
  const ok = r.legs.filter(l => l.ok), sum = (k) => ok.reduce((a, l) => a + (l[k] || 0), 0);
  const total = ok.length ? `총 이동 ${sum('min')}분 · ${Math.round(sum('km') * 10) / 10}km` + (sum('toll') ? ` · 통행료 ${sum('toll').toLocaleString()}원` : '') : '';
  const pri = { RECOMMEND: '추천 경로', TIME: '빠른 길', DISTANCE: '짧은 길' }[d.pri || 'RECOMMEND'] + (d.noToll ? ' · 유료도로 피함' : '');
  box.append(el('h3', 'ttitle', (d.name || '여행') + ' 시간표'), el('p', 'note', `${d.date} · ${pri} · 이동 시간은 카카오 길찾기 결과 그대로`));
  if (total) box.append(el('p', 'ttotal', total));
  const start = r.start && (r.start.x ? r.start : S.here ? { x: S.here[1], y: S.here[0], name: '내 위치' } : r.start);
  const pts = (start ? [start] : []).concat(d.stops), times = r.times;
  drawMap(box, pts, !!start);
  pts.forEach((p, i) => {
    if (i > 0) {
      const l = r.legs[i - 1], line = el('div', 'leg');
      line.append(el('span', '', l.ok ? `차로 ${l.min}분 · ${l.km}km` + (l.toll ? ` · 통행료 ${l.toll.toLocaleString()}원` : '') + (l.mode === 'live' ? ' (지금 교통)' : '') : `이동 시간 모름 (${l.why || '조회 실패'})`));
      line.append(legLink(pts[i - 1], p));
      box.append(line);
    }
    const t = times[i] || {}, card = el('div', 'tcard'), isStart = i === 0 && r.start;
    card.dataset.kind = isStart ? '출발' : p.kind;
    const nm = el('div', 'tname'); nm.append(el('span', 'num', isStart ? '출발' : String(r.start ? i : i + 1)), el('b', '', p.name));
    if (!isStart) nm.append(el('span', 'kchip', p.label || p.kind));
    if (p.ext) nm.append(el('span', 'tag', '외부'));
    card.append(nm);
    const tr = el('div', 'ttimes');
    if (!t.arrive) tr.append(el('span', 'note', '시간 모름'));
    else if (isStart) tr.append(bigTime('출발', t.leave.slice(11)));
    else if (p.kind === '숙소' && i === pts.length - 1) tr.append(bigTime('도착', t.arrive.slice(11)));
    else tr.append(bigTime('도착', t.arrive.slice(11)), bigTime('출발', t.leave.slice(11)));
    card.append(tr);
    if (!isStart) warnings(p, t.arrive, t.leave, d.date).forEach(([c, w, delta]) => {
      card.append(el('p', 'twarn ' + c, w));
      if (delta > 0 && !fixShown) {   // 한 번 눌러서 출발 시각을 늦추고 다시 계산 (맨 처음 걸리는 곳 하나만)
        fixShown = true;
        const nt = hm(...d.time.split(':')) + delta;
        if (nt < 1440) { const b = el('button', 'small fix', `출발을 ${clock(nt)}로 늦추고 다시 계산`); b.onclick = () => { d.time = clock(nt); d.result = null; drawTrip(); calc(); }; card.append(b); }
      }
    });
    if (!isStart) {   // 이 장소 근처 카페·식당 찾아서 바로 다음 순서로 담기
      const nb = el('div', 'nearbtns'), list = el('div', 'nearlist'), at = r.start ? i - 1 : i;
      [['근처 카페', 'CE7'], ['근처 식당', 'FD6']].forEach(([label, cat]) => {
        const b = el('button', 'small', label); b.onclick = () => findNear(p, cat, at, list); nb.append(b);
      });
      card.append(nb, list);
    }
    // 주차: 가게 주차(시트) / 주변 주차장(카카오, 참고) / 확인 안 된 것 — 줄을 나눔
    const near = r.parking && r.parking[i];
    if (!isStart && (p.parkShop || near)) {
      const pb = el('div', 'tpark');
      if (p.parkShop) pb.append(el('b', '', '가게 주차 ' + p.parkShop));
      if (near && near.length && r.parkSrc === 'public') {   // 공공데이터: 노상 뺀 500m 안 3곳, 요금·운영시간 있음
        near.forEach(q => {
          const ln = el('div', 'plot');
          ln.append(el('span', '', `${q.name} · ${q.dist}m`), el('small', '', join(q.se, q.cnt && q.cnt + '면', q.fee || '요금 정보 없음', q.week && '평일 ' + q.week)));
          pb.append(ln);
        });
        pb.append(el('small', '', '공공데이터 기준 · 빈자리·도보 경로는 확인 안 됨'));
      } else if (near && near.length) {
        const ln = el('span', ''); ln.append(document.createTextNode('주변 주차장 · '));
        near.forEach((q, k) => { const a = el('a', '', `${q.name} ${q.dist}m`); const u = safe(q.url); if (u) { a.href = u; a.target = '_blank'; a.rel = 'noopener noreferrer'; } if (k) ln.append(document.createTextNode(' · ')); ln.append(a); });
        pb.append(ln, el('small', '', '요금·빈자리·도보 경로는 확인 안 됨'));
      } else if (near) pb.append(el('span', '', '주변 500m 안 주차장 못 찾음'));
      card.append(pb);
    }
    box.append(card);
  });
}
async function findNear(p, cat, at, box) {
  box.replaceChildren(el('p', 'note', '카카오에서 찾는 중…'));
  try {
    const j = await api(S.conn, { act: 'near', cat, x: p.x, y: p.y, name: p.name });
    box.replaceChildren();
    if (!j.places.length) return box.append(el('p', 'note', '1km 안에 없음'));
    j.places.slice(0, 6).forEach(q => {
      const it = addExt({ tab: 'ext', key: 'k:' + q.id, kind: KIND[q.code] || '기타', label: q.cat || KIND[q.code], name: q.name, x: +q.x, y: +q.y, addr: q.addr, hours: '', closed: '', park: '', ext: true, url: q.url, stay: STAY });
      const row = el('div', 'found'); row.dataset.kind = it.kind;
      const info = el('div'); const nb = el('div', 'thead'); nb.append(el('b', '', q.name), el('span', 'kchip', it.label)); info.append(nb, el('small', '', join(q.dist + 'm', q.addr)));
      const b = el('button', 'btn trip', '＋ 여행');
      b.onclick = () => { const d = draft(); if (d.stops.some(s => s.key === it.key)) return; d.stops.splice(at + 1, 0, it); d.result = null; saveDraft(); drawTrip(); msg(`${q.name}을(를) ${at + 2}번째로 넣음 — [시간 계산] 다시`); };
      row.append(info, b); box.append(row);
    });
  } catch (e) { box.replaceChildren(el('p', 'note', e.message === 'request' ? '웹 앱이 예전 버전이야 — 새 버전 배포 필요' : '찾기 실패')); }
}

/** 순서 자동: 카카오 실제 운전 시간(지금 교통)으로, 10km 밖은 직선거리. 실패하면 직선거리로만 */
async function autoOrder() {
  const d = draft();
  if (d.stops.length < 2) return msg('두 곳 이상 담아야 해');
  msg('카카오로 순서 계산 중…');
  try {
    const start = d.start === 'here' ? await here() : null;
    await ensureGeo(d);
    const stay = d.stops.filter(s => s.kind === '숙소'), rest = d.stops.filter(s => s.kind !== '숙소');   // 숙소는 늘 맨 끝
    if (rest.length < 2) { d.stops = rest.concat(stay); d.result = null; saveDraft(); drawTrip(); return msg('숙소는 맨 끝에 둠'); }
    const j = await api(S.conn, { act: 'order', start, stops: rest.map(s => ({ x: s.x, y: s.y, name: s.name })) });
    d.stops = j.order.map(i => rest[i]).concat(stay); d.result = null; saveDraft(); drawTrip();
    const line = j.how.filter(h => h === 'line').length;
    msg('실제 운전 시간(지금 교통) 기준으로 순서 정함' + (line ? ` · 10km 넘게 떨어진 ${line}곳은 직선거리로 정함` : '') + ' — [시간 계산]으로 확인');
  } catch (e) {
    if (e.message === 'request') return msg('웹 앱이 예전 버전이야 — 새 버전 배포 필요');
    if (/다시 못 찾음/.test(e.message)) return msg(e.message);
    try { orderNear(d.start === 'here' ? await here() : null); msg('카카오 조회 실패 — 직선거리로 순서 정함'); } catch (x) { msg(x.message); }
  }
}

function drawList() {
  const box = $('tList'); box.replaceChildren();
  const dev = lsGet(TKEY, []), rows = dev.map(t => ['기기', t]).concat(T.sheet.map(t => ['시트', t]));
  if (!rows.length) return box.append(el('p', 'note', '없음'));
  rows.forEach(([where, t]) => {
    const row = el('div', 'row tlist');
    row.append(el('span', 'tag', where), el('span', '', `${t.date} ${t.name || '(이름 없음)'} · ${t.stops.length}곳`));
    const open = el('button', 'ghost', '열기'); open.onclick = () => { T.draft = where === '기기' ? JSON.parse(JSON.stringify(t)) : fromSheet(t); T.draft.stops.forEach(withGeo); saveDraft(); drawTrip(); window.scrollTo(0, 0); };
    const del = el('button', 'ghost', '삭제'); del.onclick = () => delTrip(where, t);
    row.append(open);
    if (where === '기기' || S.role === 'w') row.append(del);
    box.append(row);
  });
}
function drawTrip() {
  const d = draft();
  $('tName').value = d.name; $('tDate').value = d.date; $('tTime').value = d.time; $('tStart').value = d.start;
  $('tPri').value = d.pri || 'RECOMMEND'; $('tNoToll').checked = !!d.noToll;
  $('tStops').replaceChildren(...d.stops.map(stopRow));
  // 계산이 끝나면 편집 목록은 접고 시간표를 주인공으로 (같은 정보가 두 번 안 보이게)
  const fold = !!d.result && !T.edit;
  $('tStops').hidden = fold; $('tOrder').hidden = fold;
  $('tEdit').hidden = !d.result;
  $('tEdit').textContent = fold ? `담은 ${d.stops.length}곳 순서·머무는 시간 바꾸기 ▾` : '접기 ▴';
  $('tSaveSheet').hidden = S.role !== 'w';
  drawResult(); drawList(); saveDraft();
}

/* ───── 저장·불러오기 ───── */
function allRows() { return ['db', 'yt', 'etc'].flatMap(t => (S.data[t] || []).map(r => [t, r])); }
function fromSheet(t) {
  const look = new Map(allRows().map(([tab, r]) => [tab === 'db' ? r.식당ID : r.키, pickItem(r, tab)]));
  const first = t.stops[0] && t.stops[0].kind === '출발';
  const stayNum = s => s.stay === '' || s.stay == null || isNaN(+s.stay) ? stayOf(s) : +s.stay;   // 0분도 0분 그대로
  const stops = t.stops.filter(s => s.kind !== '출발').map(s => {
    if (/^k:/.test(s.key)) return withGeo({ tab: 'ext', key: s.key, kind: s.kind, name: s.name, ext: true, url: 'https://place.map.kakao.com/' + s.key.slice(2), hours: '', closed: '', park: '', stay: stayNum(s) });
    return Object.assign(look.get(s.key) || { key: s.key, kind: s.kind, name: s.name, x: +s.x, y: +s.y, addr: '', hours: '', closed: '', park: '' }, { stay: stayNum(s) });
  });
  return { id: t.id, name: t.name, date: t.date, time: t.time, start: first ? 'here' : 'first', stops, result: null };
}
function saveDev() {
  const d = draft(); delete d.gone;   // 직접 저장하면 다시 살아있는 여행
  const list = lsGet(TKEY, []).filter(t => t.id !== d.id);
  list.unshift(storable(d)); lsSet(TKEY, list.slice(0, 30)); drawList(); msg('이 기기에 저장함');
}
async function saveSheet() {
  const d = draft(), r = d.result;
  if (!r) return msg('[시간 계산] 먼저');
  const pts = (r.start ? [{ kind: '출발', key: '', name: '내 위치', stay: 0 }] : []).concat(d.stops);
  const stops = pts.map((p, i) => {
    const l = r.start ? r.legs[i - 1] : r.legs[i - 1];
    const noXY = i === 0 && r.start || p.ext;   // 내 위치·카카오 외부 장소는 좌표 안 보냄
    return { kind: p.kind, key: p.key, name: p.name, x: noXY ? '' : p.x, y: noXY ? '' : p.y, stay: i === 0 && r.start ? 0 : p.stay, arrive: (r.times[i] || {}).arrive || '',
      legMin: l && l.ok ? l.min : '', legKm: l && l.ok ? l.km : '', legMode: l ? (l.ok ? l.mode : '실패') : '' };
  });
  msg('시트에 저장 중…');
  try { await api(S.conn, { act: 'saveTrip', trip: { id: d.id, name: d.name, date: d.date, time: d.time, stops } }); msg('시트 [여행] 탭에 저장함'); loadSheet(); }
  catch (e) { msg(e.message === 'readonly' ? '이 기기는 읽기 열쇠라 시트 저장 안 됨' : '시트 저장 실패'); }
}
async function delTrip(where, t) {
  if (where === '기기') {
    lsSet(TKEY, lsGet(TKEY, []).filter(x => x.id !== t.id));
    if (draft().id === t.id) { draft().id = newDraft().id; draft().gone = true; saveDraft(); }   // 열어 둔 초안은 지운 저장본과 끊음 → [새 여행]이 되살리지 않음
    return drawList();
  }
  try { await api(S.conn, { act: 'delTrip', id: t.id }); loadSheet(); } catch (e) { msg('시트 삭제 실패'); }
}
async function loadSheet() {
  let why = '';
  if (S.role !== 'w') { T.sheet = []; $('tSaveSheet').hidden = true; $('tConn').textContent = '가족 모드 · 여행은 이 폰에만 저장돼요'; return drawList(); }
  try { T.sheet = (await api(S.conn, { act: 'trips' })).trips || []; }
  catch (e) { T.sheet = []; why = e.message === 'request' ? '웹 앱이 예전 버전이야 — Apps Script 새 버전 배포 필요' : '시트 여행 목록 못 불러옴'; }
  $('tSaveSheet').hidden = S.role !== 'w';
  $('tConn').textContent = why || '연결됨 · 쓰기 열쇠 (시트 저장 가능)';
  drawList();
}

/* ───── 복사 ───── */
function copy(t, ok) { navigator.clipboard?.writeText(t).then(() => msg(ok), () => msg('복사 실패')); }
function asText() {
  const d = draft(), r = d.result;
  const ad = s => s.addr && !s.ext ? ' (' + s.addr + ')' : '';
  if (!r) return d.stops.map((s, i) => `${i + 1}. ${s.name}${ad(s)}`).join('\n');
  const pts = (r.start ? [{ name: '내 위치' }] : []).concat(d.stops), out = [`${d.name || '여행'} · ${d.date}`];
  pts.forEach((p, i) => {
    if (i > 0) { const l = r.legs[i - 1]; out.push(l.ok ? `   🚗 ${l.min}분 ${l.km}km` : '   🚗 (시간 모름)'); }
    const t = r.times[i] || {};
    out.push((t.arrive ? (i === 0 && r.start ? t.leave.slice(11) + ' 출발' : t.arrive.slice(11) + '~' + t.leave.slice(11)) : '--:--') + ' ' + p.name + ad(p));
  });
  return out.join('\n');
}
function asPrompt() {
  const d = draft(), day = DAYS[new Date(d.date + 'T12:00:00+09:00').getDay()];
  return `# 하루 자동차 동선 짜기
날짜: ${d.date} (${day}) · 출발: ${d.time} · 출발지: ${d.start === 'here' ? '내 위치(아래 첫 줄)' : '1번 장소'}
규칙
- 이동 시간은 카카오맵 또는 네이버지도 자동차 길찾기에서 '그 구간 출발 시각' 기준으로 확인한 값을 그대로 쓸 것. 추정하거나 임의로 늘리지 말 것. 확인 못 하면 '모름'
- 각 장소 머무는 시간은 아래 적힌 분 그대로
- 각 장소의 그날 영업시간·휴무·라스트오더를 지도에서 확인하고, 도착 시각에 영업 안 하면 순서를 바꾸거나 경고
- 방문 순서는 바꿔도 되지만 바꾼 이유를 쓸 것
출력: 표 하나 (순서 | 장소 | 도착 | 출발 | 직전 구간 이동(분·km, 출처) | 영업 확인 결과 | 주차)

장소 (이름 | 좌표 위도,경도 또는 카카오맵 링크 | 주소 | 머무는 분 | 시트 영업시간 | 정기휴무 | 주차)
${d.start === 'here' ? '0. 내 위치 (좌표는 일부러 뺌 — 출발 동네만 물어볼 것)\n' : ''}${d.stops.map((s, i) => `${i + 1}. ${s.name} | ${s.ext ? s.url || '카카오 검색' : s.y + ',' + s.x} | ${s.ext ? '' : s.addr} | ${s.stay} | ${s.hours || '없음'} | ${s.closed || '없음'} | ${s.park || '없음'}`).join('\n')}
`;
}

/* ───── 화면 전환·버튼 ───── */
function openTrip() {
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === 'trip'));
  $('main').hidden = true; $('trip').hidden = false; $('tConn').textContent = '연결 확인 중…'; drawTrip(); loadSheet();
}
function closeTrip() { $('trip').hidden = true; $('main').hidden = false; }

const bind = (id, ev, f) => { $(id)[ev] = f; };
bind('tName', 'oninput', () => { draft().name = $('tName').value; saveDraft(); });
bind('tDate', 'onchange', () => { draft().date = $('tDate').value; draft().result = null; drawTrip(); });
bind('tTime', 'onchange', () => { draft().time = $('tTime').value; draft().result = null; drawTrip(); });
bind('tStart', 'onchange', () => { draft().start = $('tStart').value; draft().result = null; drawTrip(); });
bind('tOrder', 'onclick', autoOrder);
bind('tPri', 'onchange', () => { draft().pri = $('tPri').value; draft().result = null; drawTrip(); });
bind('tNoToll', 'onchange', () => { draft().noToll = $('tNoToll').checked; draft().result = null; drawTrip(); });
bind('tCalc', 'onclick', () => { T.edit = false; calc(); });
bind('tEdit', 'onclick', () => { T.edit = !T.edit; drawTrip(); });
bind('tFind', 'onclick', findPlace);
bind('tQ', 'onkeydown', e => { if (e.key === 'Enter') findPlace(); });
bind('tText', 'onclick', () => copy(asText(), '일정 텍스트 복사함'));
bind('tAI', 'onclick', () => copy(asPrompt(), 'AI 프롬프트 복사함 — GPT 등에 붙여넣기'));
bind('tSaveDev', 'onclick', saveDev);
bind('tSaveSheet', 'onclick', saveSheet);
bind('tNew', 'onclick', () => {
  const d = draft(), keep = d.stops.length && !d.gone;   // 지운 여행에서 온 초안은 다시 저장 안 함
  if (keep) saveDev();
  T.draft = newDraft(); saveDraft(); drawTrip(); msg(keep ? '새 여행 (이전 여행은 기기에 저장해 둠)' : '새 여행');
});
saveDraft();
