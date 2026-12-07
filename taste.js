'use strict';
/* 내 기록 · 가볼만함 · 근처 유튜브 후보 (v0.8)
   - 방문 기록: 주인(쓰기 열쇠)은 시트 [찜·방문], 가족은 각자 폰(localStorage)에만
   - 가볼만함 %: '좋아할 확률'이 아니라 체크 항목 중 몇 개를 만족했는지 (모르는 항목은 빼고 따로 표시)
   - 근처 유튜브 후보: 내 위치 반경 안에 우리DB가 5곳 미만이면 우리DB에 없는 유튜브 가게를 아래에 */

const VKEY = 'matjip.visits', QKEY = 'matjip.queued';
const V = { list: [], role: null, busy: false };
const TABN = { db: '우리DB', yt: '유튜브', etc: '기타' };
const AGAIN = ['또 갈래', '한 번이면 돼', '안 맞음'];
const OLD_AGAIN = { 보통: '한 번이면 돼', 별로: '안 맞음' };   // v0.8.0 기록 이름 바꿈
const fixAgain = list => (list.forEach(v => { if (OLD_AGAIN[v.again]) v.again = OLD_AGAIN[v.again]; }), list);

function lsJ(k, d) { try { return JSON.parse(localStorage.getItem(k) || 'null') ?? d; } catch (e) { return d; } }
function lsW(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { } }
const vSave = () => lsW(VKEY, V.list);
const vid = () => 'v' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const today = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);   // 한국 날짜
const keyOf = (r, tab) => tab === 'db' ? r.식당ID : (r.키 || (r.식당 + '|' + (r.주소 || '')));
const nameOf = (r, tab) => tab === 'db' ? fullName(r) : r.식당;
const md = d => { const m = String(d || '').match(/^\d{4}-(\d{2})-(\d{2})/); return m ? `${+m[1]}/${+m[2]}` : ''; };

function lastVisit(k) {
  let best = null;
  V.list.forEach(v => { if (v.key === k && (!best || (v.date || '') > (best.date || '') || ((v.date || '') === (best.date || '') && (v.at || 0) > (best.at || 0)))) best = v; });
  return best;
}

/** 데이터를 처음 받은 뒤(또는 열쇠 종류가 바뀐 뒤) 방문 기록 불러오기 */
async function afterData() {
  if (V.busy || V.role === S.role) return;
  V.busy = true; V.role = S.role; V.list = fixAgain(lsJ(VKEY, []));
  if (S.role === 'w') {
    try {
      for (const v of V.list.filter(x => x.sync === false)) { await api(S.conn, { act: 'visit', v }); v.sync = true; }   // 못 올린 것 먼저
      const got = (await api(S.conn, { act: 'visits' })).visits || [];
      V.list = fixAgain(got.map(v => Object.assign({ sync: true }, v))); vSave();
    } catch (e) { }
  }
  V.busy = false;
  if (S.data[S.tab] && !$('main').hidden) render();
}

async function saveVisit(v) {
  v.at = Date.now();
  const i = V.list.findIndex(x => x.id === v.id);
  if (i >= 0) V.list[i] = v; else V.list.push(v);
  vSave();
  if (S.role === 'w') {
    try { await api(S.conn, { act: 'visit', v }); v.sync = true; } catch (e) { v.sync = false; $('count').textContent = '시트에 못 올림 — 이 기기엔 저장됨 (다음에 다시 올림)'; }
    vSave();
  }
}
async function delVisit(id) {
  V.list = V.list.filter(x => x.id !== id); vSave();
  if (S.role === 'w') try { await api(S.conn, { act: 'delVisit', id }); } catch (e) { }
}
const redraw = (c, r) => c.replaceWith((S.tab === 'db' ? cardDb : cardYt)(r));

/** 카드 아래 '내 기록' 줄 */
function visitLine(c, r, tab) {
  if (NO_MAP.test(r.구분 || '')) return;
  const k = keyOf(r, tab); if (!k) return;
  const v = lastVisit(k), box = el('div', 'visit');
  const base = () => v ? Object.assign({}, v) : { id: vid(), date: '', key: k, name: nameOf(r, tab), tab: TABN[tab], menu: '', memo: '', again: '' };
  if (S.check) {   // 간 곳 체크 모드: 한 번 누르기 (날짜 없이 '예전에 가봄')
    box.append(el('span', 'note', v ? '가봄' : '가봤어?'));
    AGAIN.forEach(a => {
      const on = !!(v && v.again === a), b = el('button', 'small vpick' + (on ? ' on' : ''), a);
      b.setAttribute('aria-pressed', String(on));
      b.onclick = async () => { const n = base(); n.again = on ? '' : a; await saveVisit(n); redraw(c, r); };
      box.append(b);
    });
  } else if (v) {
    box.append(el('span', 'vtxt', join(v.date ? md(v.date) + ' 방문' : '가본 곳', v.again, v.menu && cut(v.menu, 30))));
    const e = el('button', 'small ghost', '수정'); e.onclick = () => openForm(c, box, r, tab, v); box.append(e);
  } else {
    const b = el('button', 'small ghost', '갔음 기록'); b.onclick = () => openForm(c, box, r, tab, null); box.append(b);
  }
  // 유튜브·기타에서 또 갈래 + 우리DB에 없음 → 우리DB 후보로 (주인만)
  if (tab !== 'db' && v && v.again === '또 갈래' && !r.우리DB && S.role === 'w') {
    const sent = lsJ(QKEY, []).includes(k), q = el('button', 'small' + (sent ? ' ghost' : ''), sent ? '우리DB 후보로 보냄' : '우리DB 후보로 보내기');
    q.disabled = sent;
    q.onclick = async () => {
      q.disabled = true; q.textContent = '보내는 중…';
      try {
        await api(S.conn, { act: 'queue', q: { key: k, name: r.식당, addr: r.주소, country: r.나라, area: r.권역, food: r.음식문화 || r.구분, tags: r.메뉴태그, video: (r.영상링크 || '').split(/\s+/)[0], again: v.again, memo: join(v.menu, v.memo) } });
        lsW(QKEY, lsJ(QKEY, []).concat(k)); q.textContent = '우리DB 후보로 보냄 ([편입후보] 탭)';
      } catch (e) { q.disabled = false; q.textContent = '못 보냄 — 다시'; }
    };
    box.append(q);
  }
  c.append(box);
}

/** 방문 기록 입력 (카드 안에서 펼침 — 팝업 없음) */
function openForm(c, box, r, tab, v) {
  const n = v ? Object.assign({}, v) : { id: vid(), date: today(), key: keyOf(r, tab), name: nameOf(r, tab), tab: TABN[tab], menu: '', memo: '', again: '' };
  const f = el('div', 'vform');
  const d = el('input'); d.type = 'date'; d.value = n.date || ''; d.setAttribute('aria-label', '간 날짜');
  const picks = el('div', 'row');
  const pb = AGAIN.map(a => { const b = el('button', 'small vpick' + (n.again === a ? ' on' : ''), a); b.setAttribute('aria-pressed', String(n.again === a)); b.onclick = () => { n.again = n.again === a ? '' : a; pb.forEach(x => { const on = x.textContent === n.again; x.classList.toggle('on', on); x.setAttribute('aria-pressed', String(on)); }); }; return b; });
  picks.append(...pb);
  const menu = el('input'); menu.placeholder = '먹은 메뉴 (대충)'; menu.value = n.menu || ''; menu.maxLength = 120; menu.setAttribute('aria-label', '먹은 메뉴');
  const memo = el('input'); memo.placeholder = '메모 (맛·양·웨이팅 등)'; memo.value = n.memo || ''; memo.maxLength = 200; memo.setAttribute('aria-label', '메모');
  const btns = el('div', 'row');
  const ok = el('button', 'small primary', '저장'), no = el('button', 'small ghost', '취소');
  ok.onclick = async () => { n.date = d.value; n.menu = menu.value.trim(); n.memo = memo.value.trim(); ok.disabled = true; await saveVisit(n); redraw(c, r); };
  no.onclick = () => redraw(c, r);
  btns.append(ok, no);
  if (v) {   // 지우기는 두 번 눌러야 (실수 방지, 확인 팝업 없이)
    let armed = 0; const del = el('button', 'small danger', '기록 지우기');
    del.onclick = async () => { if (Date.now() - armed > 4000) { armed = Date.now(); del.textContent = '한 번 더 누르면 지움'; return; } await delVisit(v.id); redraw(c, r); };
    btns.append(del);
  }
  f.append(el('label', 'fld', '간 날짜'), d, picks, menu, memo, btns);
  box.replaceWith(f);
}

/* ───── 가볼만함 % ───── */
const tagsOf = r => String(r.메뉴태그 || '').split(',').map(x => x.trim()).filter(Boolean);
const coordOf = r => { const a = parseFloat(r.위도), b = parseFloat(r.경도); return isNaN(a) || isNaN(b) ? null : [a, b]; };
function geoKm(p, q) {
  const R = Math.PI / 180, x = Math.sin((q[0] - p[0]) * R / 2) ** 2 + Math.cos(p[0] * R) * Math.cos(q[0] * R) * Math.sin((q[1] - p[1]) * R / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(x));
}
const won = s => { const m = String(s || '').replace(/,/g, '').match(/(\d{4,7})\s*원/g); return m ? m.map(x => parseInt(x, 10)).filter(n => n >= 3000 && n <= 500000) : []; };
const kText = d => d < 1 ? Math.round(d * 1000) + 'm' : (d < 10 ? d.toFixed(1) : Math.round(d)) + 'km';
const manwon = n => (n / 10000).toFixed(n % 10000 ? 1 : 0) + '만';

let IDX = null;   // 우리DB 묶음 (메뉴태그·음식문화별)
function dbIndex() {
  const db = S.data.db; if (!db) return null;
  if (IDX && IDX.src === db) return IDX;
  const byTag = new Map(), byFood = new Map();
  db.forEach(d => {
    tagsOf(d).forEach(t => { if (!byTag.has(t)) byTag.set(t, []); byTag.get(t).push(d); });
    if (d.음식문화) { if (!byFood.has(d.음식문화)) byFood.set(d.음식문화, []); byFood.get(d.음식문화).push(d); }
  });
  return IDX = { src: db, byTag, byFood };
}
/** 내가 또 갈래/안 맞음 준 가게들의 메뉴태그·음식문화 */
function myTypes() {
  const good = new Set(), bad = new Set(), rows = [].concat(S.data.db || [], S.data.yt || [], S.data.etc || []);
  const look = new Map(rows.map(r => [r.식당ID || r.키 || (r.식당 + '|' + (r.주소 || '')), r]));
  V.list.forEach(v => {
    const r = look.get(v.key); if (!r || !v.again || v.again === '한 번이면 돼') return;
    const set = v.again === '또 갈래' ? good : bad;
    (tagsOf(r).length ? tagsOf(r) : [r.음식문화 || r.구분].filter(Boolean)).forEach(t => set.add(t));
  });
  return { good, bad };
}

/** 유튜브 가게 한 곳의 체크 항목 → { pct, ok, known, unk, items:[[상태 ✓✗?, 글]], similar } */
function fitOf(r) {
  const items = [], ix = dbIndex(), tags = tagsOf(r), here = coordOf(r);
  // 1. 우리DB에 같은 종류(근처)
  let similar = [];
  if (!ix) items.push(['?', '우리DB 비교 중…']);
  else if (!tags.length && !r.음식문화) items.push(['?', '메뉴 정보 없음 — 우리DB와 비교 못 함']);
  else {
    const pool = new Set(); tags.forEach(t => (ix.byTag.get(t) || []).forEach(d => pool.add(d)));
    const loose = !pool.size;   // 메뉴태그가 없으면 음식문화로만 (같은 시군일 때만 인정)
    if (loose) (ix.byFood.get(r.음식문화) || []).forEach(d => pool.add(d));
    similar = [...pool].filter(d => d.식당ID !== r.우리DB).map(d => {
      const c = coordOf(d), km_ = here && c ? geoKm(here, c) : null;
      const sameTown = d.시군 && String(r.주소 || '').includes(d.시군);
      return { d, km: km_, near: km_ != null ? km_ <= 5 : sameTown };
    }).filter(x => x.near && (!loose || x.km == null || x.km <= 2)).sort((a, b) => (a.km ?? 99) - (b.km ?? 99)).slice(0, 3);
    const what = tags[0] || r.음식문화;
    items.push(similar.length ? ['✓', `우리DB에 비슷한 ${what} ${similar.length}곳` + (similar[0].km != null ? ` · 가장 가까운 ${similar[0].d.이름} ${kText(similar[0].km)}` : '')]
      : ['✗', `근처 우리DB엔 같은 종류(${what}) 없음`]);
  }
  // 2. 유튜버 여러 명
  const ch = [...new Set(String(r.채널 || '').split(',').map(x => x.trim()).filter(Boolean))];
  items.push(ch.length >= 2 ? ['✓', `유튜버 ${ch.length}명이 소개`] : ['✗', '유튜버 1명만 소개']);
  // 3. 광고·협찬 아님
  items.push(r.광고 ? ['✗', r.광고] : ['✓', '광고·협찬 표시 없음']);
  // 4. 가격대 (양쪽에 값이 있을 때만)
  const yp = won(r.가격), dp = similar.map(x => parseInt(String(x.d.가격1인 || '').replace(/[^\d]/g, ''), 10)).filter(n => n > 0);
  if (yp.length && dp.length) {
    const y = Math.min(...yp), m = dp.sort((a, b) => a - b)[dp.length >> 1];
    items.push(y <= m * 1.5 && y >= m * 0.5 ? ['✓', `가격대 비슷 (약 ${manwon(y)} · 우리DB ${manwon(m)})`] : ['✗', `가격대 다름 (약 ${manwon(y)} · 우리DB ${manwon(m)})`]);
  } else items.push(['?', '가격 비교 정보 없음']);
  // 5. 가까움 (내 위치 켰을 때만 항목이 생김)
  if (S.here) { const d = km(r), lim = S.rad || 10; items.push(d == null ? ['?', '좌표 없음 — 거리 모름'] : d <= lim ? ['✓', `가까움 ${kText(d)}`] : ['✗', `멀다 ${kText(d)} (${lim}km 밖)`]); }
  // 6. 내 기록 (또 갈래/안 맞음이 있을 때만 항목이 생김)
  const my = myTypes(), own = tags.length ? tags : [r.음식문화].filter(Boolean);
  if (my.good.size || my.bad.size) {
    if (own.some(t => my.good.has(t))) items.push(['✓', '내가 또 갈래 한 가게랑 같은 종류']);
    else if (own.some(t => my.bad.has(t))) items.push(['✗', '내가 안 맞는다고 한 가게랑 같은 종류']);
  }
  const ok = items.filter(x => x[0] === '✓').length, known = items.filter(x => x[0] !== '?').length, unk = items.length - known;
  // 메뉴 비교(1번)를 못 하면 나머지가 다 맞아도 숫자를 안 냄 — 광고·거리만으로 높은 % 가 나오지 않게
  const core = items[0][0] !== '?';
  return { pct: core && known >= 2 ? Math.round(100 * ok / known) : null, ok, known, unk, items, similar };
}

/** 유튜브 카드 제목 아래: '가볼만함 75%' (누르면 근거) */
function fitBox(c, r) {
  if (!S.data.db) loadQuiet('db');
  const f = fitOf(r), wrap = el('div', 'fitwrap');
  const b = el('button', 'fit', f.pct == null ? '가볼만함 · 근거 부족' : `가볼만함 ${f.pct}%`);
  b.setAttribute('aria-expanded', 'false');
  wrap.append(b, el('span', 'note', f.pct == null ? '' : `${f.known}개 중 ${f.ok}개` + (f.unk ? ` · ${f.unk}개 모름` : '')));
  const list = el('ul', 'fitlist'); list.hidden = true;
  f.items.forEach(([s, t]) => { const li = el('li', s === '✓' ? 'ok' : s === '✗' ? 'no' : 'unk'); li.append(el('b', '', s), document.createTextNode(' ' + t)); list.append(li); });
  if (f.similar.length) list.append(el('li', 'sim', '비교한 우리DB: ' + f.similar.map(x => x.d.이름 + (x.km != null ? ` ${kText(x.km)}` : '')).join(' · ')));
  list.append(el('li', 'note', '좋아할 확률이 아니라, 위 항목 중 몇 개를 만족했는지예요'));
  b.onclick = () => { list.hidden = !list.hidden; b.setAttribute('aria-expanded', String(!list.hidden)); };
  c.append(wrap, list);
}

/** 다른 탭 데이터를 조용히 받아 둠 (가볼만함·근처 후보용) */
const LOADING = {};
async function loadQuiet(tab) {
  if (S.data[tab] || LOADING[tab] || !S.conn) return;
  LOADING[tab] = true;
  try {
    const saved = await offGet(tab);
    const got = saved || await fetchRaw(S.conn, tab, false);
    if (!S.data[tab]) { S.data[tab] = parseRows(got.raw); if (!saved) offPut(tab, got); }
    if (!$('main').hidden) render();
  } catch (e) { } finally { LOADING[tab] = false; }
}
const loadYtQuiet = () => loadQuiet('yt');

/** 우리DB 탭 + 내 위치: 반경 안 우리DB가 5곳 미만이면 근처 유튜브 후보(우리DB에 없는 곳)를 아래에 */
function nearYt(rows) {
  const box = $('nearYt'); box.hidden = true; box.replaceChildren();
  if (!S.here || !S.rad) return;
  const inside = rows.filter(r => { const d = km(r); return d != null && d <= S.rad; }).length;
  if (inside >= 5) return;
  if (!S.data.yt) return void loadQuiet('yt');
  const lim = Math.max(S.rad, 10);
  const cand = S.data.yt.filter(r => !r.우리DB && !NO_MAP.test(r.구분 || '')).map(r => ({ r, d: km(r) })).filter(x => x.d != null && x.d <= lim)
    .map(x => Object.assign(x, { f: fitOf(x.r) })).sort((a, b) => (b.f.pct ?? -1) - (a.f.pct ?? -1) || a.d - b.d).slice(0, 5);
  if (!cand.length) return;
  box.append(el('h2', '', `근처 유튜브 후보 · 우리DB엔 없음 (${lim}km 안)`));
  cand.forEach(({ r, d, f }) => {
    const row = el('div', 'nyrow'), h = el('div', 'nyhead');
    h.append(el('b', '', r.식당), (r.음식문화 || r.메뉴태그) ? kchip(r.음식문화 || tagsOf(r)[0], '식당') : '', el('span', 'tag', f.pct == null ? '근거 부족' : `가볼만함 ${f.pct}%`));
    row.append(h, el('p', 'sub', join(kText(d), r.채널, r.광고)));
    const links = el('div', 'links'); mapLinks(links, r, r.식당, (r.주소 || '').split(' ').slice(0, 2).join(' ') || r.권역, null); row.append(links);
    box.append(row);
  });
  box.append(el('p', 'note', '가봤는데 좋으면 유튜브 탭에서 [갔음 기록] → 또 갈래 → [우리DB 후보로 보내기]'));
  box.hidden = false;
}
