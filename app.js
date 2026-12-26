'use strict';
/* 화면 전환 · 데이터 받기 · 연결 화면 · 시작 */

/* ───── 화면 전환: 아래 탭 2개(맛집·여행) + 그 위에 뜨는 화면(검색·상세·연결) ───── */
const VIEWS = ['list', 'trip', 'search', 'detail', 'setup'];
const BASE = { tab: 'list' };
function show(v) {
  if (S.view === 'search' && v !== 'search' && window.saveRecentQ) saveRecentQ();   // 검색 화면을 떠날 때 마지막 검색어 저장
  const over = v === 'search' || v === 'detail' || v === 'setup';
  if (over) {
    const prev = S.view, y = window.scrollY;
    pushLayer({ close: () => { if (S.view === 'search' && window.saveRecentQ) saveRecentQ(); const back = () => { S.view = prev; paint(); refresh(); window.scrollTo(0, y); }; if ((S.view === 'detail' || S.view === 'search') && window.backTransition) backTransition(back); else { S.view = prev; paint(); refresh(); requestAnimationFrame(() => window.scrollTo(0, y)); } } });
  } else BASE.tab = v;
  S.view = v; paint();
}
function paint() {
  if (SIDE_END) SIDE_END();
  freeY();
  VIEWS.forEach(x => { const e = $('v' + x[0].toUpperCase() + x.slice(1)); if (!e) return; const on = x === S.view; if (on && e.hidden) { e.classList.remove('view-in'); void e.offsetWidth; e.classList.add('view-in'); } e.hidden = !on; });
  $('nav').hidden = !(S.view === 'list' || S.view === 'trip');
  $('nav').querySelectorAll('button').forEach(b => {
    const on = b.dataset.tab === S.view;
    b.className = 'flex flex-col items-center justify-center gap-1 ' + (on ? 'text-toss-ink' : 'text-toss-muted');
    b.querySelector('.ico').className = 'ico text-[24px] ' + (on ? 'text-toss-bluet' : '');
    b.querySelector('.lab').className = 'lab text-[12px] ' + (on ? 'font-bold' : 'font-medium');
    b.setAttribute('aria-current', on ? 'page' : 'false');
  });
}
/** 지금 화면을 다시 그림 (기록·찜·데이터가 바뀌었을 때) */
function refresh() {
  if (S.view === 'list') drawList();
  else if (S.view === 'search') drawResults();
  else if (S.view === 'detail') drawDetail();
  else if (S.view === 'trip') drawTrip();
  const n = draft().stops.length; $('tabTripN').textContent = n ? String(n) : '';
}
/** 여행 탭에서 맛집 탭으로 올 때: 오늘 이후 날짜의 여행이면 다음 식당 도착 시각(없으면 12:00) 기준 영업 안내 */
function tripHintOf() {
  const d = draft();
  if (!d.date || dayDate(d, nDays(d)) < today() || !d.stops.length) return null;
  const i = d.stops.findIndex(s => s.kind === '식당' && stopDate(d, s) >= today() && !(d.go && d.go.done[s.uid])), t = i >= 0 && stopTime(i);
  const m = t && t.arrive ? toMin(t.arrive.slice(11)) : null;
  return { date: i >= 0 ? stopDate(d, d.stops[i]) : d.date < today() ? today() : d.date, min: m != null ? m : 12 * 60 };
}
function goTab(t) {
  if (!S.conn) return;
  BASE.jump = true;   // 탭으로 바로 갈 때는 상세를 닫는 움직임 없이
  while (H.stack.length) { const l = H.stack.pop(); l.close('pop'); H.pend++; history.back(); }   // 위에 뜬 화면은 닫고
  BASE.jump = false;
  if (SHEET) closeSheet('pop');
  if (t === 'list' && S.view === 'trip') L.tripHint = tripHintOf(); else if (t === 'list') L.tripHint = null;
  pageSlide(() => { show(t); refresh(); window.scrollTo(0, 0); });
}

/* ───── 데이터: 우리DB 먼저, 유튜브·기타는 뒤에서 조용히 ───── */
async function loadTab(tab, fresh) {
  const id = S.req, conn = S.conn, had = !!S.data[tab];
  const saved = PRE[tab] !== undefined ? PRE[tab] : had && !fresh ? null : await offGet(tab);   // 이 기기 저장본이 있으면 먼저 보여주고 뒤에서 확인
  delete PRE[tab];
  if (id !== S.req || conn !== S.conn) return;
  if (saved && !had) { S.data[tab] = parseRows(saved.raw); S.src[tab] = '저장본 ' + when(saved.at) + ' · 확인 중'; resetPool(); refresh(); }
  try {
    if (saved && saved.ver && !fresh) {   // 시트가 그대로면 안 받음
      const v = (await api(conn, { act: 'ver' })).ver;
      if (id !== S.req || conn !== S.conn) return;
      if (v && v === saved.ver) { S.src[tab] = ''; setPending(null); return refresh(); }
    }
    const got = await fetchRaw(conn, tab, fresh);
    if (id !== S.req || conn !== S.conn) return;
    S.data[tab] = parseRows(got.raw); S.src[tab] = ''; setPending(null); offPut(tab, got); resetPool(); S.err = '';
    refresh();
  } catch (e) {
    if (id !== S.req || conn !== S.conn) return;
    if (e.message === 'key') { offClear(); throw e; }   // 열쇠가 막히면 저장본도 지움
    if (S.data[tab]) { S.src[tab] = saved ? '오프라인 · 저장본 ' + when(saved.at) : ''; if (tab === 'db') { S.src.db = S.src.db || '새로 받기 실패 — 보던 목록 그대로'; } return refresh(); }
    if (tab === 'db') throw e;
  }
}
const PRE = {};   // 첫 화면용: 세 탭 저장본을 한꺼번에 꺼내 둠
async function loadAll(fresh) {
  if (!S.conn) return;
  S.err = '';
  if (!S.data.db && !fresh) {   // 저장본 세 개를 다 꺼낸 뒤 한 번에 보여줌 (db 578곳만 먼저 떴다가 바뀌지 않게)
    const id = S.req, conn = S.conn, tabs = ['db', 'yt', 'etc'];
    const sv = await Promise.all(tabs.map(t => offGet(t).catch(() => null)));
    if (id !== S.req || conn !== S.conn) return;
    tabs.forEach((t, i) => { PRE[t] = sv[i] || null; if (sv[i]) { S.data[t] = parseRows(sv[i].raw); S.src[t] = '저장본 ' + when(sv[i].at) + ' · 확인 중'; } });
    if (S.data.db) resetPool();
  }
  if (!S.data.db || S.src.db) refresh();
  try { await loadTab('db', fresh); }
  catch (e) { S.err = msgOf(e); if (e.message === 'key' || e.message === 'http') return openSetup(S.err); return refresh(); }
  loadMine();
  loadHoli();
  loadFx();   // 해외 가게 원화 환산 (하루 1번)
  for (const t of ['yt', 'etc']) { try { await loadTab(t, fresh); } catch (e) { } }
}
function resetData() { S.data = {}; S.src = {}; S.req++; resetPool(); V.role = null; }

/* ───── 연결 화면 (Stitch v2_3 E-4 · v2_8 표지) ───── */
function openSetup(msg) {
  if (S.view !== 'setup') { if (S.conn) show('setup'); else { S.view = 'setup'; paint(); } }
  drawSetup(msg);
}
function drawSetup(msg) {
  const p = getPending(), fam = !!(S.invite && !S.conn), own = S.conn && S.role === 'w';
  const inCls = 'w-full min-h-12 rounded-2xl bg-toss-fill border-0 px-4 text-[15px] text-toss-ink placeholder:text-toss-muted';
  const url = h('input', inCls, null, { type: 'url', autocomplete: 'off', spellcheck: 'false', placeholder: 'https://script.google.com/macros/s/…/exec', value: S.conn?.url || p?.url || S.inviteUrl || '', 'aria-label': '웹 앱 주소' });
  const key = h('input', inCls, null, { type: 'password', autocomplete: 'off', spellcheck: 'false', placeholder: S.conn ? '같은 주소면 비워도 돼요' : '열쇠 (새 기기면 아래 [열쇠 만들기])', value: p ? p.key : '', 'aria-label': '열쇠' });
  const keep = h('input', 'w-5 h-5 accent-[rgb(var(--blue))]', null, { type: 'checkbox', checked: S.invite || !!lsJ(SKEY, null) || true });
  const note = h('p', 'text-[13px] font-semibold text-toss-bluet break-keep', msg || '');
  const fp = h('code', 'block bg-toss-fill rounded-2xl p-3 text-[13px] text-toss-ink break-all select-all', p ? p.fp : '');
  const fpBox = h('div', 'flex flex-col gap-2', [
    h('p', 'text-[12px] text-toss-muted break-keep', fam ? '이 지문을 [지문 보내기]로 보내 주세요. 등록했다는 답장이 오면 [연결하기]' : '이 지문을 Apps Script → 프로젝트 설정 → 스크립트 속성에 KEY_기기이름 으로 추가 (지문은 열쇠가 아니라 남이 봐도 못 써요)'),
    fp,
    h('div', 'grid grid-cols-3 gap-2', [
      btn('min-h-10 rounded-2xl bg-toss-blue-soft text-toss-bluet text-[13px] font-bold', '지문 보내기', async () => {
        const t = `맛집 사이트 등록 부탁해\n지문: ${fp.textContent}`;
        try { if (navigator.share) return void await navigator.share({ text: t }); } catch (e) { if (e.name === 'AbortError') return; }
        copy(t, '지문 복사했어요 — 카톡에 붙여넣어 보내 줘');
      }),
      btn('min-h-10 rounded-2xl bg-toss-fill text-toss-ink text-[13px] font-bold', '지문 복사', () => copy(fp.textContent, '지문 복사했어요')),
      btn('min-h-10 rounded-2xl bg-toss-fill text-toss-ink text-[13px] font-bold', '열쇠 복사', () => copy(key.value || S.conn?.key || '', '열쇠 복사 — 남한테 안 보이는 곳에 보관'))])
  ]);
  fpBox.hidden = !p;
  let armed = 0;
  const mk = btn('min-h-11 px-4 rounded-2xl bg-toss-fill text-toss-ink text-[14px] font-bold inline-flex items-center justify-center gap-1.5', [ic('key', 'text-[18px]'), h('span', '', '열쇠 만들기')], async () => {
    if (getPending() && Date.now() - armed > 5000) { armed = Date.now(); note.textContent = '이미 만든 열쇠가 있어요. 새로 만들면 등록한 지문이 안 맞아요 — 정말이면 5초 안에 한 번 더'; return; }
    const k = newKey(); key.value = k;
    const f = await fingerprint(k);
    setPending({ key: k, fp: f, url: url.value.trim() });
    fp.textContent = f; fpBox.hidden = false;
    note.textContent = fam ? '[지문 보내기]로 보내고, 등록됐다는 답장이 오면 [연결하기]' : '지문을 스크립트 속성에 등록한 다음 [연결하기]';
  });
  const go = btn('w-full min-h-12 rounded-2xl bg-toss-blue text-white text-[15px] font-bold', '연결하기', () => {
    const u = url.value.trim(), k = key.value.trim() || (S.conn && S.conn.url === u ? S.conn.key : '');   // 열쇠 칸이 비면 '같은 주소일 때만' 이전 열쇠
    if (!URL_OK.test(u)) return shakeEl(url), void (note.textContent = '주소는 https://script.google.com/macros/s/…/exec 꼴이에요');
    if (!KEY_OK.test(k)) return shakeEl(key), void (note.textContent = !k ? '열쇠 칸이 비었어요 — 보관한 열쇠를 붙여넣거나 [열쇠 만들기]'
      : /=$|[+/]/.test(k) ? '그건 지문이에요. 열쇠(43글자, = 없음)를 넣어야 해요' : `열쇠 꼴이 아니에요 (지금 ${k.length}글자, 열쇠는 43글자)`);
    S.conn = { url: u, key: k }; resetData(); saveConn(S.conn, keep.checked);
    while (H.stack.length) { const l = H.stack.pop(); H.pend++; history.back(); }
    S.view = 'list'; BASE.tab = 'list'; paint(); loadAll();
  });
  const sec = (kids, cls) => h('section', 'bg-toss-card rounded-3xl p-5 flex flex-col ' + (cls || 'gap-3.5'), kids);
  const row = (icon, t, f, red) => btn('w-full min-h-11 px-3.5 rounded-2xl flex items-center gap-2.5 text-[15px] font-semibold ' + (red ? 'bg-toss-red-soft text-toss-red' : 'bg-toss-fill text-toss-ink'), [ic(icon, 'text-[20px] ' + (red ? '' : 'text-toss-body')), h('span', '', t)], f);
  const off = h('input', 'w-5 h-5', null, { type: 'checkbox', checked: (() => { try { return localStorage.getItem('matjip.offline') !== '0'; } catch (e) { return true; } })() });
  off.onchange = () => { try { localStorage.setItem('matjip.offline', off.checked ? '1' : '0'); } catch (e) { } if (!off.checked) offClear(); };
  const who = h('div', 'flex flex-col gap-1.5');
  const drawWho = async () => {
    who.replaceChildren(h('p', 'text-[13px] text-toss-muted', '불러오는 중…'));
    try {
      const list = (await api(S.conn, { act: 'who' })).who || [];
      who.replaceChildren(...list.map(w => { const m = w.at ? Math.round((Date.now() - w.at) / 60000) : null;
        return h('div', 'flex items-center justify-between gap-2 p-3 rounded-2xl bg-toss-fill', [h('b', 'text-[14px] text-toss-ink', w.name + (w.w ? ' · 쓰기' : '')),
          h('span', 'text-[12px] font-bold ' + (m != null && m < 6 ? 'text-toss-green' : 'text-toss-muted'), m == null ? '기록 없음' : m < 6 ? '지금 접속 중' : m < 60 ? m + '분 전' : m < 1440 ? Math.round(m / 60) + '시간 전' : Math.round(m / 1440) + '일 전')]); }));
    } catch (e) { who.replaceChildren(h('p', 'text-[13px] text-toss-muted', msgOf(e))); }
  };
  $('vSetup').replaceChildren(h('div', 'flex flex-col gap-3 p-4 pb-12', [
    S.conn ? h('div', 'flex items-center gap-2', [btn('min-h-11 min-w-11 rounded-2xl text-toss-ink inline-flex items-center justify-center -ml-2', ic('arrow_back', 'text-[22px]'), () => history.back(), { 'aria-label': '뒤로' }), h('h1', 'text-[20px] font-bold text-toss-ink', '연결 · 데이터')])
      : h('section', 'bg-toss-card rounded-3xl px-6 py-10 flex flex-col items-center text-center gap-5', [
        h('div', 'relative flex items-center justify-center', [h('div', 'w-24 h-24 rounded-3xl bg-toss-blue text-white flex items-center justify-center shadow-lg', ic('pets-f', 'text-[48px]')),
          h('span', 'absolute -bottom-2 -right-2 w-8 h-8 rounded-2xl bg-toss-card border border-toss-line text-toss-bluet inline-flex items-center justify-center shadow-sm', ic('restaurant', 'text-[18px]'))]),
        h('div', 'flex flex-col gap-1.5', [h('span', 'text-[12px] font-bold text-toss-bluet tracking-wide', 'MY FOOD & TRIP LOG'), h('h1', 'text-[24px] font-bold text-toss-ink leading-snug break-keep', '발자국 맛집 지도'),
          h('p', 'text-[14px] text-toss-muted leading-relaxed break-keep', ['다녀온 곳은 내 평점으로 남기고,', h('br'), '갈 곳은 여행 코스로 바로 담아요.'])])]),
    sec([
      h('div', 'flex items-center gap-2.5', [h('div', 'w-10 h-10 rounded-2xl bg-toss-blue-soft text-toss-bluet flex items-center justify-center shrink-0', ic('key', 'text-[22px]')),
        h('div', '', [h('h2', 'text-[17px] font-bold text-toss-ink', S.conn ? '연결됨' : fam ? '가족용 연결' : '맛집 처음 연결'), h('p', 'text-[12px] text-toss-muted break-keep', fam ? '[열쇠 만들기] → [지문 보내기] → 답장 오면 [연결하기]' : '웹 앱 주소와 열쇠를 넣으면 바로 받아와요.')])]),
      fam ? null : url, key, mk, fpBox,
      h('label', 'flex items-center gap-2.5 text-[14px] font-semibold text-toss-ink', [keep, h('span', '', '이 기기에 저장 (내 기기에서만)')]),
      go, note
    ]),
    S.conn ? sec([h('h2', 'text-[17px] font-bold text-toss-ink', '데이터'),
      row('refresh', '지금 새로 받기', () => { history.back(); setTimeout(() => loadAll(true), 50); toast('새로 받는 중…'); }),
      h('label', 'flex items-center gap-2.5 text-[14px] font-semibold text-toss-ink', [off, h('span', 'break-keep', '오프라인에서도 보기 (연결을 이 기기에 저장한 경우만)')]),
      row('delete', '오프라인 저장본 지우기', () => { offClear(); toast('오프라인 저장본 지웠어요'); }),
      row('delete', '이 기기에서 연결 지우기', () => { forgetConn(); setPending(null); offClear(); S.conn = null; resetData(); while (H.stack.length) { H.stack.pop(); H.pend++; history.back(); } S.view = 'setup'; paint(); drawSetup('이 기기에서 지웠어요 (오프라인 저장본도)'); }, true)]) : null,
    own ? sec([h('h2', 'text-[17px] font-bold text-toss-ink', '가족 초대'), h('p', 'text-[13px] text-toss-muted break-keep', '가족한테 보낼 링크 — 웹 앱 주소만 들어 있어요(열쇠 없음). 가족이 보낸 지문을 스크립트 속성에 KEY_이름(읽기)으로 등록'),
      row('link', '초대 링크 복사', () => copy(location.origin + location.pathname + '#app=' + encodeURIComponent(S.conn.url), '초대 링크 복사 — 가족한테만 보내 줘'))]) : null,
    own ? sec([h('div', 'flex items-center justify-between', [h('h2', 'text-[17px] font-bold text-toss-ink', '접속 기록'), btn('text-[13px] font-bold text-toss-bluet', '새로 보기', drawWho)]), who]) : null,
    h('p', 'text-[12px] text-toss-muted text-center', `사이트 v${VER} · 웹 앱 ${S.app ? 'v' + S.app : S.conn ? '확인 전' : '연결 전'}`)
  ]));
  if (own) drawWho();
}

/* ───── 시작 ───── */
$('nav').addEventListener('click', e => { const b = e.target.closest('button[data-tab]'); if (b) goTab(b.dataset.tab); });
setInterval(() => { if (S.conn && document.visibilityState === 'visible' && navigator.onLine !== false) api(S.conn, { act: 'ping' }).catch(() => { }); }, 300000);   // 접속 기록용 (데이터는 안 받음)
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => { });
addEventListener('DOMContentLoaded', () => {
  history.replaceState({ d: 0 }, '');
  $('nav').querySelector('[data-tab=list] .ico').innerHTML = ICONS['restaurant-f'];   // 고정 SVG
  $('nav').querySelector('[data-tab=trip] .ico').innerHTML = ICONS['luggage-f'];
  S.conn = loadConn();
  // 가족 초대 링크(#app=웹앱주소): 주소 칸을 미리 채우고, 주소창에서는 바로 지움
  const m = location.hash.match(/^#app=(.+)$/);
  if (m) { try { const u = decodeURIComponent(m[1]); if (URL_OK.test(u)) { S.inviteUrl = u; S.invite = true; } } catch (e) { } history.replaceState({ d: 0 }, '', location.pathname + location.search); }
  saveDraft();
  if (S.conn) { S.view = 'list'; paint(); drawList(); loadAll(); }
  else openSetup(S.invite ? '' : '');
});
