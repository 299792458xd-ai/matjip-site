'use strict';
/* 여행 동선 — 담기 → 순서 → 카카오 길찾기로 시간 계산(결과 그대로) → 영업시간 검사 → 저장(기기 / 쓰기 열쇠면 시트) */

const DKEY = 'matjip.draft', TKEY = 'matjip.trips', STAY = 60, DAYS = '일월화수목금토';
const T = { draft: null, sheet: [] };

function lsGet(k, d) { try { return JSON.parse(localStorage.getItem(k) || 'null') ?? d; } catch (e) { return d; } }
function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { } }
function newDraft() {
  const t = new Date(Date.now() + 864e5);
  return { id: 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), name: '', date: t.toISOString().slice(0, 10), time: '09:00', start: 'first', stops: [], result: null };
}
function draft() { return T.draft || (T.draft = lsGet(DKEY, null) || newDraft()); }
function saveDraft() { const d = draft(); lsSet(DKEY, d); $('pickCount').textContent = d.stops.length ? `(${d.stops.length})` : ''; }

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
    naver: r.네이버지도 || '', stay: STAY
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
      const it = { tab: 'ext', key: 'k:' + p.id, kind: KIND[p.code] || '기타', name: p.name, x: +p.x, y: +p.y, addr: p.addr, hours: '', closed: '', park: '', ext: true, url: p.url, stay: STAY };
      const row = el('div', 'found');
      row.dataset.kind = it.kind;
      const info = el('div'); const nb = el('div', 'thead'); nb.append(el('b', '', p.name), el('span', 'kchip', it.kind)); info.append(nb, el('small', '', join(p.cat, p.addr)));
      const b = el('button', 'btn trip');
      const has = () => draft().stops.some(s => s.key === it.key);
      const look = () => { b.textContent = has() ? '✓ 여행' : '＋ 여행'; b.classList.toggle('on', has()); };
      b.onclick = () => { const d = draft(); if (has()) d.stops = d.stops.filter(s => s.key !== it.key); else d.stops.push(Object.assign({}, it)); d.result = null; saveDraft(); look(); drawTrip(); };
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
  if (s.ext) return [['gray', '외부 장소 — 영업시간 직접 확인']];
  if (!info) return s.kind === '식당' ? [['gray', '영업시간 정보 없음']] : [];
  if (info.off) return [['warn', '그날 휴무']];
  const r = info.ranges.find(([x, y]) => a >= x && a < y);
  if (!r) return [['warn', `도착 ${clock(a)} — 영업시간 아님 (${info.ranges.map(([x, y]) => clock(x) + '-' + clock(y)).join(', ')})`]];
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
  while (rest.length) { rest.sort((p, q) => dist(cur, p) - dist(cur, q)); cur = rest.shift(); out.push(cur); }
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
    const j = await api(S.conn, { act: 'route', date: d.date, time: d.time, start,
      stops: d.stops.map(s => ({ x: s.x, y: s.y, name: s.name, stay: s.stay })) });
    d.result = { start, legs: j.legs, times: j.times, parking: j.parking || null, at: new Date().toISOString() };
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
  if (mobile) {   // 네이버지도 앱 길찾기 (자동차)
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
  st.onchange = () => { s.stay = Math.max(0, Math.min(600, +st.value || 0)); d.result = null; saveDraft(); drawTrip(); };
  const stayRow = el('div', 'tstay'); stayRow.append(el('span', 'note', '머무는 시간'), st, el('span', 'note', '분'));
  li.append(stayRow);
  const box = el('div', 'tbtns');
  const mv = (dx) => { const j = i + dx; if (j < 0 || j >= d.stops.length) return; [d.stops[i], d.stops[j]] = [d.stops[j], d.stops[i]]; d.result = null; saveDraft(); drawTrip(); };
  [['위로', () => mv(-1)], ['아래로', () => mv(1)], ['삭제', () => { d.stops.splice(i, 1); d.result = null; saveDraft(); drawTrip(); }]]
    .forEach(([t, f]) => { const b = el('button', 'small' + (t === '삭제' ? ' danger' : ''), t); b.onclick = f; box.append(b); });
  li.append(box);
  return li;
}
function bigTime(label, hhmm) { const s = el('span', 'tt'); s.append(document.createTextNode(label + ' '), el('b', '', hhmm)); return s; }
function drawResult() {
  const d = draft(), r = d.result, box = $('tResult');
  box.replaceChildren();
  if (!r) return;
  box.append(el('h3', 'ttitle', (d.name || '여행') + ' 시간표'), el('p', 'note', `${d.date} · 이동 시간은 카카오 길찾기 결과 그대로`));
  const pts = (r.start ? [r.start] : []).concat(d.stops), times = r.times;
  pts.forEach((p, i) => {
    if (i > 0) {
      const l = r.legs[i - 1], line = el('div', 'leg');
      line.append(el('span', '', l.ok ? `차로 ${l.min}분 · ${l.km}km` + (l.mode === 'live' ? ' (지금 교통)' : '') : `이동 시간 모름 (${l.why || '조회 실패'})`));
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
    else tr.append(bigTime('도착', t.arrive.slice(11)), bigTime('출발', t.leave.slice(11)));
    card.append(tr);
    if (!isStart) warnings(p, t.arrive, t.leave, d.date).forEach(([c, w]) => card.append(el('p', 'twarn ' + c, w)));
    // 주차: 가게 주차(시트) / 주변 주차장(카카오, 참고) / 확인 안 된 것 — 줄을 나눔
    const near = r.parking && r.parking[i];
    if (!isStart && (p.parkShop || near)) {
      const pb = el('div', 'tpark');
      if (p.parkShop) pb.append(el('b', '', '가게 주차 ' + p.parkShop));
      if (near && near.length) {
        const ln = el('span', ''); ln.append(document.createTextNode('주변 주차장 · '));
        near.forEach((q, k) => { const a = el('a', '', `${q.name} ${q.dist}m`); const u = safe(q.url); if (u) { a.href = u; a.target = '_blank'; a.rel = 'noopener noreferrer'; } if (k) ln.append(document.createTextNode(' · ')); ln.append(a); });
        pb.append(ln, el('small', '', '요금·빈자리·도보 경로는 확인 안 됨'));
      } else if (near) pb.append(el('span', '', '주변 500m 안 주차장 못 찾음'));
      card.append(pb);
    }
    box.append(card);
  });
}
function drawList() {
  const box = $('tList'); box.replaceChildren();
  const dev = lsGet(TKEY, []), rows = dev.map(t => ['기기', t]).concat(T.sheet.map(t => ['시트', t]));
  if (!rows.length) return box.append(el('p', 'note', '없음'));
  rows.forEach(([where, t]) => {
    const row = el('div', 'row tlist');
    row.append(el('span', 'tag', where), el('span', '', `${t.date} ${t.name || '(이름 없음)'} · ${t.stops.length}곳`));
    const open = el('button', 'ghost', '열기'); open.onclick = () => { T.draft = where === '기기' ? JSON.parse(JSON.stringify(t)) : fromSheet(t); saveDraft(); drawTrip(); window.scrollTo(0, 0); };
    const del = el('button', 'ghost', '삭제'); del.onclick = () => delTrip(where, t);
    row.append(open);
    if (where === '기기' || S.role === 'w') row.append(del);
    box.append(row);
  });
}
function drawTrip() {
  const d = draft();
  $('tName').value = d.name; $('tDate').value = d.date; $('tTime').value = d.time; $('tStart').value = d.start;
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
  const stops = t.stops.filter(s => s.kind !== '출발').map(s => Object.assign(look.get(s.key) || { key: s.key, kind: s.kind, name: s.name, x: +s.x, y: +s.y, addr: '', hours: '', closed: '', park: '' }, { stay: +s.stay || STAY }));
  return { id: t.id, name: t.name, date: t.date, time: t.time, start: first ? 'here' : 'first', stops, result: null };
}
function saveDev() {
  const d = draft(), list = lsGet(TKEY, []).filter(t => t.id !== d.id);
  list.unshift(JSON.parse(JSON.stringify(d))); lsSet(TKEY, list.slice(0, 30)); drawList(); msg('이 기기에 저장함');
}
async function saveSheet() {
  const d = draft(), r = d.result;
  if (!r) return msg('[시간 계산] 먼저');
  const pts = (r.start ? [Object.assign({ kind: '출발', key: '', stay: 0 }, r.start)] : []).concat(d.stops);
  const stops = pts.map((p, i) => {
    const l = r.start ? r.legs[i - 1] : r.legs[i - 1];
    return { kind: p.kind, key: p.key, name: p.name, x: p.x, y: p.y, stay: i === 0 && r.start ? 0 : p.stay, arrive: (r.times[i] || {}).arrive || '',
      legMin: l && l.ok ? l.min : '', legKm: l && l.ok ? l.km : '', legMode: l ? (l.ok ? l.mode : '실패') : '' };
  });
  msg('시트에 저장 중…');
  try { await api(S.conn, { act: 'saveTrip', trip: { id: d.id, name: d.name, date: d.date, time: d.time, stops } }); msg('시트 [여행] 탭에 저장함'); loadSheet(); }
  catch (e) { msg(e.message === 'readonly' ? '이 기기는 읽기 열쇠라 시트 저장 안 됨' : '시트 저장 실패'); }
}
async function delTrip(where, t) {
  if (where === '기기') { lsSet(TKEY, lsGet(TKEY, []).filter(x => x.id !== t.id)); return drawList(); }
  try { await api(S.conn, { act: 'delTrip', id: t.id }); loadSheet(); } catch (e) { msg('시트 삭제 실패'); }
}
async function loadSheet() {
  let why = '';
  try { T.sheet = (await api(S.conn, { act: 'trips' })).trips || []; }
  catch (e) { T.sheet = []; why = e.message === 'request' ? '웹 앱이 예전 버전이야 — Apps Script 새 버전 배포 필요' : '시트 여행 목록 못 불러옴'; }
  $('tSaveSheet').hidden = S.role !== 'w';
  $('tConn').textContent = why || (S.role === 'w' ? '연결됨 · 쓰기 열쇠 (시트 저장 가능)' : '연결됨 · 읽기 열쇠 (기기 저장만 — 내 기기면 스크립트 속성 KEY_ → WKEY_)');
  drawList();
}

/* ───── 복사 ───── */
function copy(t, ok) { navigator.clipboard?.writeText(t).then(() => msg(ok), () => msg('복사 실패')); }
function asText() {
  const d = draft(), r = d.result;
  if (!r) return d.stops.map((s, i) => `${i + 1}. ${s.name}${s.addr ? ' (' + s.addr + ')' : ''}`).join('\n');
  const pts = (r.start ? [r.start] : []).concat(d.stops), out = [`${d.name || '여행'} · ${d.date}`];
  pts.forEach((p, i) => {
    if (i > 0) { const l = r.legs[i - 1]; out.push(l.ok ? `   🚗 ${l.min}분 ${l.km}km` : '   🚗 (시간 모름)'); }
    const t = r.times[i] || {};
    out.push((t.arrive ? (i === 0 && r.start ? t.leave.slice(11) + ' 출발' : t.arrive.slice(11) + '~' + t.leave.slice(11)) : '--:--') + ' ' + p.name + (p.addr ? ' (' + p.addr + ')' : ''));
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

장소 (이름 | 좌표 위도,경도 | 주소 | 머무는 분 | 시트 영업시간 | 정기휴무 | 주차)
${d.start === 'here' && S.here ? `0. 내 위치 | ${S.here[0].toFixed(5)},${S.here[1].toFixed(5)}\n` : ''}${d.stops.map((s, i) => `${i + 1}. ${s.name} | ${s.y},${s.x} | ${s.addr} | ${s.stay} | ${s.hours || '없음'} | ${s.closed || '없음'} | ${s.park || '없음'}`).join('\n')}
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
bind('tOrder', 'onclick', async () => {
  if (draft().start === 'here') { try { orderNear(await here()); } catch (e) { msg(e.message); } } else orderNear(null);
});
bind('tCalc', 'onclick', () => { T.edit = false; calc(); });
bind('tEdit', 'onclick', () => { T.edit = !T.edit; drawTrip(); });
bind('tFind', 'onclick', findPlace);
bind('tQ', 'onkeydown', e => { if (e.key === 'Enter') findPlace(); });
bind('tText', 'onclick', () => copy(asText(), '일정 텍스트 복사함'));
bind('tAI', 'onclick', () => copy(asPrompt(), 'AI 프롬프트 복사함 — GPT 등에 붙여넣기'));
bind('tSaveDev', 'onclick', saveDev);
bind('tSaveSheet', 'onclick', saveSheet);
bind('tNew', 'onclick', () => { if (draft().stops.length) saveDev(); T.draft = newDraft(); drawTrip(); msg('새 여행 (이전 여행은 기기에 저장해 둠)'); });
saveDraft();
