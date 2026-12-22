/* ───── 검색: 한영 자판 실수·된소리/ㅐㅔ 헷갈림·같은 음식 다른 이름·오타 1개 ───── */
const CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ', JUNG = 'ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ', JONG = ' ㄱㄲㄳㄴㄵㄶㄷㄹㄺㄻㄼㄽㄾㄿㅀㅁㅂㅄㅅㅆㅇㅈㅊㅋㅌㅍㅎ';
const SPLIT = { ㅘ: 'ㅗㅏ', ㅙ: 'ㅗㅐ', ㅚ: 'ㅗㅣ', ㅝ: 'ㅜㅓ', ㅞ: 'ㅜㅔ', ㅟ: 'ㅜㅣ', ㅢ: 'ㅡㅣ', ㄳ: 'ㄱㅅ', ㄵ: 'ㄴㅈ', ㄶ: 'ㄴㅎ', ㄺ: 'ㄹㄱ', ㄻ: 'ㄹㅁ', ㄼ: 'ㄹㅂ', ㄽ: 'ㄹㅅ', ㄾ: 'ㄹㅌ', ㄿ: 'ㄹㅍ', ㅀ: 'ㄹㅎ', ㅄ: 'ㅂㅅ' };
const SOFT = { ㄲ: 'ㄱ', ㄸ: 'ㄷ', ㅃ: 'ㅂ', ㅆ: 'ㅅ', ㅉ: 'ㅈ', ㅐ: 'ㅔ', ㅒ: 'ㅖ' };   // 돈까스=돈가스, 넹면=냉면
const KEYS = { q: 'ㅂ', w: 'ㅈ', e: 'ㄷ', r: 'ㄱ', t: 'ㅅ', y: 'ㅛ', u: 'ㅕ', i: 'ㅑ', o: 'ㅐ', p: 'ㅔ', a: 'ㅁ', s: 'ㄴ', d: 'ㅇ', f: 'ㄹ', g: 'ㅎ',
  h: 'ㅗ', j: 'ㅓ', k: 'ㅏ', l: 'ㅣ', z: 'ㅋ', x: 'ㅌ', c: 'ㅊ', v: 'ㅍ', b: 'ㅠ', n: 'ㅜ', m: 'ㅡ' };
// 같은 음식 다른 이름 (한 줄 = 한 묶음). 앞으로 쓰면서 추가
const SAME = ['돈가스 돈까스 돈카츠 톤카츠 카츠', '짜장 자장', '주꾸미 쭈꾸미', '순대국 순댓국', '초밥 스시', '파스타 스파게티', '카레 커리',
  '햄버거 버거', '중식 중국집 중화요리', '떡볶이 떡볶기 떡뽁이', '육개장 육계장', '찌개 찌게', '설렁탕 설농탕', '모밀 메밀 소바', '쌀국수 퍼 포',
  '고기구이 고깃집 구이', '닭갈비 닭갈비', '오뎅 어묵', '곱창 막창 대창', '일식 일본식', '양식 레스토랑', '디저트 케이크 베이커리 빵',
  // 영어로 쳐도 (자판 실수가 아니라 진짜 영어 단어)
  '초밥 스시 sushi', '라멘 ramen', '피자 pizza', '파스타 pasta', '햄버거 burger', '카레 curry', '카페 커피 cafe coffee', '우동 udon', '소바 soba',
  '스테이크 steak', '타코 taco', '베이글 bagel', '빵 bakery bread', '오마카세 omakase', '돈가스 tonkatsu', '바베큐 바비큐 bbq', '쌀국수 pho'];

function jamo(s) {
  let o = '';
  for (const ch of String(s).toLowerCase()) {
    const c = ch.charCodeAt(0) - 0xAC00;
    let parts = ch;
    if (c >= 0 && c < 11172) parts = CHO[(c / 588) | 0] + JUNG[((c % 588) / 28) | 0] + JONG[c % 28].trim();
    for (const p of parts) { const q = SPLIT[p] || p; for (const x of q) if (!/[\s·,()\/\-.]/.test(x)) o += SOFT[x] || x; }
  }
  return o;
}
const SAME_J = SAME.map(l => l.split(' ').map(jamo));
/** 검색어 한 단어 → 찾을 꼴 목록 (자판 실수·같은 말 포함) */
function forms(w) {
  const out = new Set([jamo(w)]);
  if (/^[a-z]+$/.test(w)) out.add(jamo([...w].map(c => KEYS[c] || c).join('')));
  for (const f of [...out]) for (const g of SAME_J) if (g.some(x => x && f.includes(x) && x.length >= 2 && f === x)) g.forEach(x => out.add(x));
  return [...out].filter(Boolean);
}
/** 오타 1개 허용 부분 일치 (q 길이 4 이상일 때만) */
function near(q, h) {
  if (q.length < 4) return false;
  const k = q.length >= 9 ? 2 : 1;
  let prev = new Array(q.length + 1).fill(0).map((_, i) => i);
  for (let j = 1; j <= h.length; j++) {
    const cur = [0];
    for (let i = 1; i <= q.length; i++) cur[i] = Math.min(prev[i] + 1, cur[i - 1] + 1, prev[i - 1] + (q[i - 1] === h[j - 1] ? 0 : 1));
    if (cur[q.length] <= k) return true;
    prev = cur;
  }
  return false;
}
/** 가게 하나의 검색용 글자 (한 번만 만들어 둠) */
function idxRow(r, cols) {
  if (r._h !== undefined) return;
  if (typeof nameKo === 'function') r._ko = nameKo(r);   // 해외 가게 한국어 이름(메모의 구글 상호 등)도 찾게
  r._h = jamo(cols.map(k => r[k] || '').join(' ') + ' ' + (r._ko || ''));
  r._n = jamo(cols.slice(0, 5).map(k => r[k] || '').join(' ') + ' ' + (r._ko || ''));   // _n: 이름·한국어이름·현지이름·지점·식당
  r._m = jamo(MENU_COLS.map(k => r[k] || '').join(' '));   // 메뉴 글자 (분류 태그 말고 실제 메뉴)
}
/** 첫 검색이 멈칫하지 않게 검색용 글자를 미리 조금씩 (한 번에 6ms) */
let WARM = 0;
function warmIndex(rows, cols) {
  clearTimeout(WARM); let i = 0;
  const step = () => { const t = performance.now(); while (i < rows.length && performance.now() - t < 6) idxRow(rows[i++], cols); if (i < rows.length) WARM = setTimeout(step, 30); };
  WARM = setTimeout(step, 700);
}
/** rows에서 검색어(띄어쓰기=그리고)에 맞는 줄. 정확히 맞는 게 없는 단어만 오타 허용으로 다시 찾음 */
function search(rows, text, cols) {
  const words = text.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return { rows, fuzzy: [] };
  rows.forEach(r => idxRow(r, cols));
  const fuzzy = [], nameTests = [], menuTests = [];
  const tests = words.map(w => {
    const fs = forms(w);
    nameTests.push(r => fs.some(f => r._n.includes(f)));
    menuTests.push(r => fs.some(f => r._n.includes(f) || r._m.includes(f)));
    const exact = r => fs.some(f => r._h.includes(f));
    if (rows.some(exact)) return exact;
    if (!/^[\p{L}\p{N}]{1,12}$/u.test(w.replace(/[·,()\/\-.]/g, ''))) return exact;   // 아주 긴 말·이모지는 오타로 안 봄 (모든 가게와 견주느라 1초쯤 멈췄음)
    fuzzy.push(w);
    return r => fs.some(f => near(f, r._h));
  });
  const out = rows.filter(r => tests.every(t => t(r)));
  return { rows: out, fuzzy: out.length ? fuzzy : [],   // 0건이면 '비슷한 말로 찾음'을 안 띄움
    nameHit: new Set(out.filter(r => nameTests.every(t => t(r)))),   // 이름(·지점)에 다 들어간 줄 → 맨 위
    menuHit: new Set(out.filter(r => menuTests.every(t => t(r)))) };   // 이름이나 실제 메뉴에 있는 줄 → 그다음, 분류 태그로만 맞은 줄은 아래
}
const MENU_COLS = ['메뉴', '메뉴목록', '대표메뉴', '업종'];

