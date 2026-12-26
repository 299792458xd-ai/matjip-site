'use strict';
/* 해외 가게 (Stitch 현지_통합): 나라별 언어·화폐·주문 문장, 환율(하루 1번), 음성 */

/* 문장: items = 메뉴 묶음, name = 가게, ko = 한국어 뜻
   req = [덜 맵게, 고수 빼주세요, 물 주세요, 계산서 주세요] */
const LANG = {
  ja: { name: '일본어', sep: '、', order: s => `${s} お願いします。`, taxi: n => `${n}までお願いします。`, req: ['辛さ控えめでお願いします', 'パクチー抜きでお願いします', 'お水をください', 'お会計お願いします'] },
  zh: { name: '중국어', sep: '、', order: s => `请给我${s}。`, taxi: n => `请带我去${n}。`, req: ['少辣一点', '不要香菜', '请给我一杯水', '买单'] },
  tw: { name: '중국어', sep: '、', order: s => `我要${s}，謝謝。`, taxi: n => `請載我到${n}，謝謝。`, req: ['少辣一點', '不要香菜', '請給我一杯水', '買單'] },
  hk: { name: '광둥어', sep: '、', order: s => `唔該，我要${s}。`, taxi: n => `唔該去${n}。`, req: ['少辣啲', '唔要芫荽', '唔該畀杯水我', '唔該埋單'] },
  th: { name: '태국어', sep: ' ', order: s => `ขอ ${s} ครับ`, taxi: n => `ไป ${n} ครับ`, req: ['เผ็ดน้อยครับ', 'ไม่ใส่ผักชีครับ', 'ขอน้ำเปล่าครับ', 'เช็คบิลครับ'] },
  vi: { name: '베트남어', sep: ', ', order: s => `Cho tôi ${s}.`, taxi: n => `Cho tôi đến ${n}.`, req: ['Ít cay thôi', 'Không cho rau mùi', 'Cho tôi nước lọc', 'Tính tiền'] },
  en: { name: '영어', sep: ', ', order: s => `Could I get ${s}, please?`, taxi: n => `Please take me to ${n}.`, req: ['Less spicy, please', 'No cilantro, please', 'Some water, please', 'Check, please'] },
  fr: { name: '프랑스어', sep: ', ', order: s => `Je voudrais ${s}, s'il vous plaît.`, taxi: n => `${n}, s'il vous plaît.`, req: ['Pas trop épicé, s\'il vous plaît', 'Sans coriandre, s\'il vous plaît', 'Une carafe d\'eau, s\'il vous plaît', 'L\'addition, s\'il vous plaît'] },
  de: { name: '독일어', sep: ', ', order: s => `Ich hätte gern ${s}, bitte.`, taxi: n => `Bitte zu ${n}.`, req: ['Bitte nicht so scharf', 'Bitte ohne Koriander', 'Ein Glas Wasser, bitte', 'Die Rechnung, bitte'] },
  it: { name: '이탈리아어', sep: ', ', order: s => `Vorrei ${s}, per favore.`, taxi: n => `Mi porti a ${n}, per favore.`, req: ['Poco piccante, per favore', 'Senza coriandolo, per favore', 'Dell\'acqua, per favore', 'Il conto, per favore'] },
  es: { name: '스페인어', sep: ', ', order: s => `Quisiera ${s}, por favor.`, taxi: n => `Lléveme a ${n}, por favor.`, req: ['Poco picante, por favor', 'Sin cilantro, por favor', 'Agua, por favor', 'La cuenta, por favor'] },
  pt: { name: '포르투갈어', sep: ', ', order: s => `Queria ${s}, por favor.`, taxi: n => `Leve-me a ${n}, por favor.`, req: ['Pouco picante, por favor', 'Sem coentro, por favor', 'Água, por favor', 'A conta, por favor'] }
};
const REQ_KO = ['덜 맵게', '고수 빼주세요', '물 주세요', '계산서 주세요'];
/* 국내 가게도 해외 주문서와 같은 구조 (Stitch 12): 한국어를 '현지어'로 취급 */
LANG.ko = { name: '한국어', sep: ', ', order: s => `${s} 주세요.`, taxi: n => `${n}까지 가 주세요.`, req: REQ_KO };
const KR = { voice: 'ko-KR', lang: LANG.ko, cur: 'KRW', tip: '' };
/* 주문 화면 더하기 (아이디어 4): 인원 · 알레르기 · 결제 문장. 순서: 땅콩, 갑각류, 우유, 밀, 달걀 / 카드, 현금, 따로 */
const ALG_KO = ['땅콩', '갑각류(새우·게)', '우유', '밀', '달걀'], PAY_KO = ['카드 되나요?', '현금으로 낼게요.', '따로 계산할 수 있나요?'];
const EXTRA = {
  ja: { ppl: n => `${n}名です。`, alg: x => `${x}アレルギーがあります。`, algs: ['ピーナッツ', '甲殻類（エビ・カニ）', '乳製品', '小麦', '卵'], pay: ['カードは使えますか？', '現金で払います。', '別々に会計できますか？'], qty: (s, n) => `${s}を${n}つ` },
  zh: { ppl: n => `我们${n}个人。`, alg: x => `我对${x}过敏。`, algs: ['花生', '虾蟹类', '牛奶', '小麦', '鸡蛋'], pay: ['可以刷卡吗？', '我付现金。', '可以分开结账吗？'], qty: (s, n) => `${s}${n}份` },
  tw: { ppl: n => `我們${n}個人。`, alg: x => `我對${x}過敏。`, algs: ['花生', '蝦蟹類', '牛奶', '小麥', '雞蛋'], pay: ['可以刷卡嗎？', '我付現金。', '可以分開結帳嗎？'], qty: (s, n) => `${s}${n}份` },
  hk: { ppl: n => `我哋${n}位。`, alg: x => `我對${x}敏感。`, algs: ['花生', '蝦蟹', '牛奶', '小麥', '雞蛋'], pay: ['可唔可以碌卡？', '我畀現金。', '可唔可以分開俾？'], qty: (s, n) => `${s}${n}份` },
  th: { ppl: n => `${n} คนครับ`, alg: x => `ผมแพ้${x}ครับ`, algs: ['ถั่วลิสง', 'กุ้งและปู', 'นม', 'แป้งสาลี', 'ไข่'], pay: ['จ่ายบัตรได้ไหมครับ', 'จ่ายเงินสดครับ', 'แยกจ่ายได้ไหมครับ'], qty: (s, n) => `${s} ${n} ที่` },
  vi: { ppl: n => `Cho ${n} người.`, alg: x => `Tôi bị dị ứng ${x}.`, algs: ['đậu phộng', 'tôm cua', 'sữa', 'lúa mì', 'trứng'], pay: ['Có thanh toán bằng thẻ được không?', 'Tôi trả tiền mặt.', 'Tính tiền riêng được không?'], qty: (s, n) => `${n} ${s}` },
  en: { ppl: n => `Table for ${n}, please.`, alg: x => `I'm allergic to ${x}.`, algs: ['peanuts', 'shellfish', 'milk', 'wheat', 'eggs'], pay: ['Can I pay by card?', 'I\'ll pay in cash.', 'Can we pay separately?'], qty: (s, n) => `${n} ${s}` },
  fr: { ppl: n => `Une table pour ${n}, s'il vous plaît.`, alg: x => `Je suis allergique ${x}.`, algs: ['aux arachides', 'aux crustacés', 'au lait', 'au blé', 'aux œufs'], pay: ['Je peux payer par carte ?', 'Je vais payer en espèces.', 'On peut payer séparément ?'], qty: (s, n) => `${n} ${s}` },
  de: { ppl: n => `Einen Tisch für ${n}, bitte.`, alg: x => `Ich bin allergisch gegen ${x}.`, algs: ['Erdnüsse', 'Schalentiere', 'Milch', 'Weizen', 'Eier'], pay: ['Kann ich mit Karte zahlen?', 'Ich zahle bar.', 'Können wir getrennt zahlen?'], qty: (s, n) => `${n}× ${s}` },
  it: { ppl: n => `Un tavolo per ${n}, per favore.`, alg: x => `Sono allergico ${x}.`, algs: ['alle arachidi', 'ai crostacei', 'al latte', 'al grano', 'alle uova'], pay: ['Posso pagare con la carta?', 'Pago in contanti.', 'Possiamo pagare separatamente?'], qty: (s, n) => `${n} ${s}` },
  es: { ppl: n => `Una mesa para ${n}, por favor.`, alg: x => `Soy alérgico ${x}.`, algs: ['al cacahuete', 'al marisco', 'a la leche', 'al trigo', 'al huevo'], pay: ['¿Puedo pagar con tarjeta?', 'Pago en efectivo.', '¿Podemos pagar por separado?'], qty: (s, n) => `${n} ${s}` },
  pt: { ppl: n => `Uma mesa para ${n}, por favor.`, alg: x => `Sou alérgico ${x}.`, algs: ['a amendoim', 'a frutos do mar', 'a leite', 'a trigo', 'a ovo'], pay: ['Posso pagar com cartão?', 'Vou pagar em dinheiro.', 'Podemos pagar separado?'], qty: (s, n) => `${n} ${s}` }
};
EXTRA.ko = { ppl: n => `${n}명이에요.`, alg: x => `${x} 알레르기가 있어요.`, algs: ALG_KO, pay: ['카드 되나요?', '현금으로 낼게요.', '따로 계산할 수 있나요?'], qty: (s, n) => `${s} ${n}개` };
const extraOf = L_ => EXTRA[Object.keys(LANG).find(k => LANG[k] === L_.lang)] || EXTRA.en;
/* 나라 → [음성 언어, 문장 언어, 화폐, 기본 팁 안내]. 목록에 없는 나라는 영어·달러 없이 */
const LOC = {
  일본: ['ja-JP', 'ja', 'JPY', '팁 없음'], 중국: ['zh-CN', 'zh', 'CNY', '팁 없음'], 대만: ['zh-TW', 'tw', 'TWD', '팁 없음'], 홍콩: ['zh-HK', 'hk', 'HKD', '서비스료 10% 포함 많음'], 마카오: ['zh-HK', 'hk', 'MOP', '서비스료 10% 포함 많음'],
  태국: ['th-TH', 'th', 'THB', '팁 자유 (잔돈 정도)'], 베트남: ['vi-VN', 'vi', 'VND', '팁 자유'], 싱가포르: ['en-SG', 'en', 'SGD', '서비스료 10% 포함 많음'], 인도네시아: ['id-ID', 'en', 'IDR', '서비스료 포함 많음'],
  미국: ['en-US', 'en', 'USD', '팁 18~20%'], 캐나다: ['en-CA', 'en', 'CAD', '팁 15~20%'], 영국: ['en-GB', 'en', 'GBP', '서비스료 12.5% 확인'], 호주: ['en-AU', 'en', 'AUD', '팁 없음'], 인도: ['en-IN', 'en', 'INR', '팁 5~10%'], 아랍에미리트: ['en-US', 'en', 'AED', '팁 10% 정도'],
  프랑스: ['fr-FR', 'fr', 'EUR', '서비스료 포함'], 독일: ['de-DE', 'de', 'EUR', '팁 5~10%'], 오스트리아: ['de-AT', 'de', 'EUR', '팁 5~10%'], 스위스: ['de-CH', 'de', 'CHF', '서비스료 포함'],
  이탈리아: ['it-IT', 'it', 'EUR', '자리값(coperto) 확인'], 스페인: ['es-ES', 'es', 'EUR', '팁 거의 없음'], 포르투갈: ['pt-PT', 'pt', 'EUR', '팁 5~10%'], 그리스: ['el-GR', 'en', 'EUR', '팁 5~10%'],
  체코: ['cs-CZ', 'en', 'CZK', '팁 10% 정도'], 헝가리: ['hu-HU', 'en', 'HUF', '서비스료 확인 (보통 12~15%)'], 튀르키예: ['tr-TR', 'en', 'TRY', '팁 5~10%'], 몽골: ['en-US', 'en', 'MNT', '팁 자유'],
  브라질: ['pt-BR', 'pt', 'BRL', '서비스료 10% 포함 많음'], 아르헨티나: ['es-AR', 'es', 'ARS', '팁 10%'], 칠레: ['es-CL', 'es', 'CLP', '팁 10%'], 페루: ['es-PE', 'es', 'PEN', '팁 10%'], 볼리비아: ['es-BO', 'es', 'BOB', '팁 자유'], 에콰도르: ['es-EC', 'es', 'USD', '팁 10%']
};
const CUR = {   // [한국어 단위, 환율 보여줄 단위 수, 아이콘]
  JPY: ['엔', 100, 'currency_yen'], CNY: ['위안', 1, 'currency_yuan'], TWD: ['대만달러', 1, 'attach_money'], HKD: ['홍콩달러', 1, 'attach_money'], MOP: ['파타카', 1, 'currency_exchange'],
  THB: ['바트', 1, 'currency_exchange'], VND: ['동', 1000, 'currency_exchange'], SGD: ['싱가포르달러', 1, 'attach_money'], IDR: ['루피아', 1000, 'currency_exchange'],
  USD: ['달러', 1, 'attach_money'], CAD: ['캐나다달러', 1, 'attach_money'], GBP: ['파운드', 1, 'currency_pound'], AUD: ['호주달러', 1, 'attach_money'], INR: ['루피', 1, 'currency_exchange'], AED: ['디르함', 1, 'currency_exchange'],
  EUR: ['유로', 1, 'euro'], CHF: ['프랑', 1, 'currency_franc'], CZK: ['코루나', 1, 'currency_exchange'], HUF: ['포린트', 100, 'currency_exchange'], TRY: ['리라', 1, 'currency_lira'], MNT: ['투그릭', 1000, 'currency_exchange'],
  BRL: ['헤알', 1, 'currency_exchange'], ARS: ['페소', 100, 'currency_exchange'], CLP: ['페소', 100, 'currency_exchange'], PEN: ['솔', 1, 'currency_exchange'], BOB: ['볼리비아노', 1, 'currency_exchange'], KRW: ['원', 1, 'currency_exchange']
};
/** 해외 가게면 { voice, lang(LANG 항목), cur, tip }, 국내면 null */
function locOf(r) {
  const n = r && r.나라;
  if (!n || n === '한국') return null;
  const x = LOC[n] || ['en-US', 'en', '', '팁 정보 없음'];
  return { voice: x[0], lang: LANG[x[1]] || LANG.en, cur: x[2], tip: x[3] };
}
const abroad = r => !!locOf(r);
const hasKo = s => /[가-힣]/.test(s || '');
const googleKo = r => { const m = String(r.메모 || '').match(/구글 상호:\s*([^|]+)/); const t = m ? m[1].split('/').map(x => x.trim()).find(hasKo) : ''; return t || ''; };   // '스시 미야카와 / すし宮川' → 한글 쪽
/** 한국어 이름: [한국어이름] → 이름이 한글이면 그대로 → 메모의 '구글 상호' → 현지 이름 */
function nameKo(r) {
  if (r.한국어이름) return r.한국어이름;
  const n = r.이름 || r.식당 || '';
  return !abroad(r) || hasKo(n) ? n : googleKo(r) || n;
}
/** 현지어 이름 (한국어 이름과 같으면 빈칸) */
function nameNative(r) {
  if (!abroad(r)) return '';
  const n = r.현지이름 || (!hasKo(r.이름 || r.식당) ? r.이름 || r.식당 || '' : '');
  return n && n !== nameKo(r) ? n : '';
}
const addrKo = r => r.한국어주소 || (hasKo(r.주소) ? r.주소 : '');
const addrNative = r => abroad(r) ? r.현지주소 || (r.주소 && !hasKo(r.주소) ? r.주소 : '') : '';
/** 해외 동네 표기: '후쿠오카 하카타구' (현지어 동네는 빼고) */
function areaAbroad(r) {
  const city = r.시군 || (r.권역 !== r.나라 ? r.권역 : '') || '';   // Stitch 13: '일본 도쿄' — 나라 + 도시, 구·동네는 안 붙임
  return [r.나라, city].filter(Boolean).join(' ');
}

/* ───── 메뉴 · 가격 ───── */
/** '★천연 돈코츠 라멘 | 天然とんこつラーメン | 980엔; …' → [{ ko, nat, price, rec }] */
function menuItems(r) {
  const src = String(r.메뉴목록 || '').trim(), out = [];
  if (src) src.split(/\s*;\s*/).forEach(s => {
    const rec = /^\s*★/.test(s), p = s.replace(/^\s*★\s*/, '').split('|').map(x => x.trim());
    let ko = p[0] || '', nat = '', price = '';
    if (p.length >= 3) { nat = p[1]; price = p[2]; } else if (p.length === 2) { if (priceNum(p[1]) != null) price = p[1]; else nat = p[1]; }
    if (!hasKo(ko) && !nat && abroad(r)) { nat = ko; ko = ''; }
    if (ko || nat) out.push({ ko, nat, price, rec });
  });
  if (out.length) return out;
  // 메뉴목록이 아직 없으면: 대표메뉴(한국어) → 메뉴 칸 (일본 가게는 일본어 이름)
  const list = splitMenu(r.대표메뉴 || r.메뉴).map(x => x.replace(/\s*\/\s*[\d,.]+\s*(원|엔|円)?\s*$/, '').trim()).filter(Boolean).slice(0, 8);   // 끝의 '/ 12,000원' 같은 가격만 뗌
  return list.map((x, i) => hasKo(x) || !abroad(r) ? { ko: x, nat: '', price: '', rec: i === 0 && !!r.대표메뉴 } : { ko: '', nat: x, price: '', rec: false });
}
/** 가격 글자 → 숫자 (없으면 null) */
function priceNum(s) { const m = String(s || '').replace(/,/g, '').match(/(\d+(?:\.\d+)?)/); return m ? +m[1] : null; }
/** 가격 글자의 화폐 (모르면 그 나라 화폐) */
function curOf(s, r) {
  const t = String(s || ''), L = locOf(r), def = L && L.cur || 'KRW';
  if (/원|₩/.test(t)) return 'KRW';
  if (/엔|円/.test(t)) return 'JPY';
  if (/€|유로/.test(t)) return 'EUR';
  if (/£|파운드/.test(t)) return 'GBP';
  if (/฿|바트/.test(t)) return 'THB';
  if (/\$|달러/.test(t)) return /D$/.test(def) ? def : 'USD';
  if (/¥|元|위안/.test(t)) return def === 'TWD' || def === 'JPY' ? def : 'CNY';
  return def;
}
const fmtNum = n => (Math.round(n * 100) / 100).toLocaleString('ko-KR');
/** 원화로 (환율 없으면 null) */
function toKrw(n, cur) {
  if (n == null) return null;
  if (cur === 'KRW') return n;
  const k = FX.krw && FX.krw[cur]; return k ? n * k : null;
}
const krwText = n => n == null ? '' : `약 ${(Math.round(n / 100) * 100).toLocaleString('ko-KR')}원`;
/** 현지 화폐로 적기: 980엔, 12.5달러 */
const curText = (n, cur) => `${fmtNum(n)}${(CUR[cur] || [cur])[0]}`;
/** 1인 가격: 해외는 현지 화폐 ('1인 약 1,200엔'), 국내는 원 */
function priceLine(r) {
  const L = locOf(r);
  if (!L) return priceOf(r);
  if (r.현지가격1인) { const n = priceNum(r.현지가격1인), c = curOf(r.현지가격1인, r), k = toKrw(n, c); return n == null ? '1인 ' + r.현지가격1인 : `1인 약 ${curText(n, c)}` + (k && c !== 'KRW' ? ` (${krwText(k)})` : ''); }   // 엔화 옆에 원화 (아이디어 3)
  return priceOf(r);   // 1.2.6: 현지 원가가 없으면 원화만 (원화를 환율로 거꾸로 나눈 엔화는 틀린 값이라 안 보임)
}
/** 상세의 해외 가격 두 줄 (Stitch v3): 위 = 현지 원가 · 포함 항목·확인일, 아래 = 원화 환산 · 환율 기준일. 원가 모르면 원화만 */
function priceBox(r) {
  const L = locOf(r);
  if (!L) return null;
  const row = (a, b) => h('div', 'flex items-center justify-between gap-2', [a, b]);
  if (r.현지가격1인) {
    const n = priceNum(r.현지가격1인), c = curOf(r.현지가격1인, r), k = toKrw(n, c);
    const note = join(...(String(r.현지가격1인).match(/\(([^)]+)\)/) || ['', ''])[1].split(/\s*[,·]\s*/), r.현지가격_확인일 ? String(r.현지가격_확인일).slice(2).replace(/-/g, '.') + ' 확인' : '');
    return h('div', 'bg-toss-fill rounded-2xl p-3.5 flex flex-col gap-1 tabular-nums', [
      row(h('span', 'text-[15px] font-bold text-toss-ink', n == null ? r.현지가격1인 : '1인 ' + curText(n, c)), note ? h('span', 'text-[12px] font-semibold text-toss-body text-right break-keep', note) : null),
      k && c !== 'KRW' ? h('p', 'text-[13px] font-medium text-toss-muted', join(krwText(k), fxLine(c))) : null]);
  }
  const won = priceOf(r);
  if (!won) return null;
  return h('div', 'bg-toss-fill rounded-2xl p-3.5 flex flex-col gap-1 tabular-nums', [
    row(h('span', 'text-[15px] font-bold text-toss-ink', won.replace(/^1인 /, '1인 약 ')), h('span', 'text-[12px] font-semibold text-toss-muted', '현지 원가 확인 전')),
    fxLine(L.cur) ? h('p', 'text-[13px] font-medium text-toss-muted', fxLine(L.cur)) : null]);
}

/* ───── 환율: 웹 앱에서 하루 1번 받아 기기에 저장 (오프라인에서도 씀) ───── */
const FXKEY = 'matjip.fx';
let FX = (() => { try { return JSON.parse(localStorage.getItem(FXKEY)) || {}; } catch (e) { return {}; } })();
async function loadFx(force) {
  if (!S.conn || (!force && FX.got && Date.now() - FX.got < 864e5)) return;
  try { const j = await api(S.conn, { act: 'fx' }); if (j.fx && j.fx.krw) { FX = Object.assign({ got: Date.now() }, j.fx); lsW(FXKEY, FX); if (S.view === 'detail' && DETAIL && abroad(DETAIL)) drawDetail(); else if (S.view === 'list') drawList(); } }
  catch (e) { /* 예전 환율 그대로 씀 */ }
}
/* 공휴일 (천문연, 하루 한 번). 한국 가게에만 씀 */
const HOKEY = 'matjip.holi';
let HOLI = lsJ(HOKEY, {});
const holiOf = date => (HOLI.days && HOLI.days[date]) || '';
async function loadHoli() {
  if (!S.conn || (HOLI.got && Date.now() - HOLI.got < 864e5)) return;
  try { const j = await api(S.conn, { act: 'holi' }); if (j.days) { HOLI = { got: Date.now(), days: j.days }; lsW(HOKEY, HOLI); if (S.view === 'trip') flipRows(drawTrip); } }
  catch (e) { /* 못 받으면 표시 안 함 (웹 앱 1.2.8부터) */ }
}
/** '100엔 ≈ 910원 · 12.12 환율' */
function fxLine(cur) {
  const c = CUR[cur], k = FX.krw && FX.krw[cur];
  if (!c || !k) return '';
  const d = FX.date ? String(FX.date).slice(5).replace('-', '.') : '';
  return `${c[1].toLocaleString('ko-KR')}${c[0]} ≈ ${Math.round(c[1] * k).toLocaleString('ko-KR')}원` + (d ? ` · ${d === today().slice(5).replace('-', '.') ? '오늘' : d} 환율` : '');
}

/* ───── 음성 · 복사 ───── */
function speak(text, voice, el) {
  if (!text) return;
  if (!('speechSynthesis' in window)) return toast('이 기기는 소리 듣기를 못 해요');
  const ss = speechSynthesis, vs = ss.getVoices(), pre = voice.split('-')[0];
  if (vs.length && !vs.some(v => v.lang.replace('_', '-').toLowerCase().startsWith(pre))) toast('이 폰에 ' + voice + ' 음성이 없어요 · 설정에서 음성을 추가하면 들려요');
  ss.cancel();
  const u = new SpeechSynthesisUtterance(text); u.lang = voice; u.rate = 0.92;
  const good = x => /enhanced|premium|natural|neural|google|siri|향상|고품질/i.test(x.name) ? 2 : x.localService ? 1 : 0;   // 내장 음성 중 더 자연스러운 것 먼저 (고급 음성 서비스는 안 씀)
  const v = vs.filter(x => x.lang.replace('_', '-') === voice).sort((a, b) => good(b) - good(a))[0] || vs.filter(x => x.lang.toLowerCase().startsWith(pre)).sort((a, b) => good(b) - good(a))[0]; if (v) u.voice = v;
  ss.speak(u);
  if (el) { el.classList.add('bg-toss-blue-soft', 'text-toss-bluet'); setTimeout(() => el.classList.remove('bg-toss-blue-soft', 'text-toss-bluet'), 1200); }
}
if ('speechSynthesis' in window) speechSynthesis.getVoices();   // 목록을 미리 불러 둠 (첫 호출은 빈 목록일 때가 있음)
