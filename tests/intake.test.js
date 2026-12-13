// 最初の質問（1問ずつ）→ 属性 → 候補（スイッチ On）の検算。分類・属性・候補の条件のデータの整合も見る
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { INTAKE_QUESTIONS, INTAKE_ATTRS } from '../app/data/intake.js';
import { TEMPLATES, CATEGORIES, ATTRS } from '../app/data/templates.js';
import { answerAttrs, matchesPick, candidates, dropped, answered, applyPicks } from '../app/js/intake.js';
import { normalize, defaultState } from '../app/js/state.js';
import { legacyItems } from '../app/js/schedule.js';

const NO = { car: false, spouse: false, child: false, insurance: false, furusato: false };
const ids = a => candidates({ work: 'other', housing: ['other'], ...NO, ...a }).map(t => t.id);

test('質問は7問で、この順。仕事は1つ、住まいは複数。ローンは最初には聞かない', () => {
  assert.deepEqual(INTAKE_QUESTIONS.map(q => q.key), ['work', 'housing', 'car', 'spouse', 'child', 'insurance', 'furusato']);
  assert.deepEqual(INTAKE_QUESTIONS[0].options.map(o => o.label), ['会社員', '副業している', '自営業', 'それ以外']);
  assert.deepEqual(INTAKE_QUESTIONS[1].options.map(o => o.label), ['持ち家', '賃貸', '実家', 'その他']);
  assert.equal(INTAKE_QUESTIONS[1].multi, true);
  assert.ok(INTAKE_QUESTIONS.filter(q => q.key !== 'housing').every(q => !q.multi));
  assert.ok(!INTAKE_QUESTIONS.some(q => /ローン/.test(q.label)));
  // 保険は人の保険だけを聞く
  assert.match(INTAKE_QUESTIONS.find(q => q.key === 'insurance').label, /生命保険・医療保険/);
  for (const q of INTAKE_QUESTIONS) assert.ok(q.short && q.short.length <= 8, q.key);
});

test('データの整合：どの項目もちょうど1つの分類と、1つ以上の属性を持つ。候補の条件は答えの属性だけで書く', () => {
  const cats = new Set(CATEGORIES.map(c => c.key));
  assert.deepEqual(CATEGORIES.map(c => c.label), ['保険', '車', '住まい', 'その他']);
  for (const c of CATEGORIES) assert.ok(c.emoji, c.key);
  const known = new Set(INTAKE_ATTRS);
  for (const t of TEMPLATES) {
    assert.ok(cats.has(t.category), `${t.id}: category`);
    assert.ok(Array.isArray(t.attrs) && t.attrs.length > 0, `${t.id}: attrs`);
    for (const a of t.attrs) assert.ok(ATTRS.includes(a), `${t.id}: 属性 ${a}`);
    assert.equal(new Set(t.attrs).size, t.attrs.length, `${t.id}: 属性の重複`);
    if (t.pick == null) continue;
    for (const term of t.pick) for (const a of [term].flat()) assert.ok(known.has(a.replace(/^!/, '')), `${t.id}: pick の ${a}`);
  }
  // 自動車税は複数の属性を持つ
  assert.deepEqual(TEMPLATES.find(t => t.id === 'car-tax').attrs, ['税金', '車両']);
  // 出来事から計算する項目（転職・引っ越し）は、最初の質問では候補に出さない
  for (const t of TEMPLATES.filter(x => x.schedule.type === 'event')) assert.equal(t.pick, undefined, t.id);
});

test('属性：仕事・住まいは選んだ値、はい／いいえは「はい」でキー名。「それ以外」「その他」は何も立てない', () => {
  assert.deepEqual([...answerAttrs({ work: 'side', housing: ['own', 'rent'], car: true, spouse: false, child: true, insurance: null })].sort(),
    ['car', 'child', 'own', 'rent', 'side']);
  assert.equal(answerAttrs({ work: 'other', housing: ['other'], ...NO }).size, 0);
  assert.equal(answerAttrs({}).size, 0);
});

test('条件：並べた条件は全部、中の配列はどれか1つ、! は否定。条件の無い項目は候補にしない', () => {
  const s = new Set(['employee', 'insurance']);
  assert.ok(matchesPick(['insurance', ['employee', 'self']], s));
  assert.ok(!matchesPick(['insurance', ['side', 'self']], s));
  assert.ok(matchesPick([['employee', 'side'], '!furusato'], s));
  assert.ok(!matchesPick([['employee', 'side'], '!furusato'], new Set(['employee', 'furusato'])));
  assert.ok(!matchesPick(undefined, s));
  assert.ok(!matchesPick([], s));
});

test('車あり → 車検・自動車税・自動車保険・買い替えが候補（運転免許は出さない）', () => {
  const got = ids({ car: true });
  assert.deepEqual(got.sort(), ['car-inspection', 'car-insurance', 'car-replacement', 'car-tax']);
  assert.ok(!ids({ car: false }).length);
});

test('仕事：会社員／副業／自営業／それ以外で出る候補', () => {
  assert.deepEqual(ids({ work: 'employee' }), ['tax-return-employee', 'year-end-adjustment', 'resident-tax-notice-employee']);
  // 副業：会社員の分のうち確定申告（該当者のみ）を、確定申告（所得税）に替え、住民税（普通徴収）を足す
  assert.deepEqual(ids({ work: 'side' }), ['year-end-adjustment', 'resident-tax-notice-employee', 'tax-return-self', 'resident-tax-self']);
  assert.deepEqual(ids({ work: 'self' }),
    ['tax-return-self', 'consumption-tax-self', 'prepaid-income-tax', 'business-tax', 'resident-tax-self', 'nhi-notice-self', 'pension-prepay-self']);
  assert.deepEqual(ids({ work: 'other' }), []);
});

test('住まい：持ち家と賃貸は両方選べば両方。実家・その他は候補なし', () => {
  assert.deepEqual(ids({ housing: ['own'] }), ['property-tax', 'home-fire-insurance']);
  assert.deepEqual(ids({ housing: ['rent'] }), ['rent-renewal', 'rent-fire-insurance']);
  assert.deepEqual(ids({ housing: ['own', 'rent'] }).sort(), ['home-fire-insurance', 'property-tax', 'rent-fire-insurance', 'rent-renewal']);
  assert.deepEqual(ids({ housing: ['family'] }), []);
});

test('保険（人）：保険料の年払い。仕事があれば控除証明書も。車・家の保険はこの答えでは出ない', () => {
  assert.deepEqual(ids({ insurance: true }), ['insurance-annual']);
  assert.deepEqual(ids({ insurance: true, work: 'employee' }).filter(id => id.startsWith('insurance')), ['insurance-annual', 'insurance-certificate']);
  assert.ok(!ids({ insurance: true }).some(id => /car|fire/.test(id)));
});

test('ふるさと納税：会社員ならワンストップも。住民税の決定通知は「控除を確認」と重ならないよう替える', () => {
  assert.deepEqual(ids({ furusato: true }), ['furusato-review', 'furusato-deadline', 'furusato-check-resident-tax']);
  const emp = ids({ furusato: true, work: 'employee' });
  assert.ok(emp.includes('furusato-onestop'));
  assert.ok(!emp.includes('resident-tax-notice-employee'));
  assert.ok(!ids({ furusato: true, work: 'side' }).includes('furusato-onestop'));
});

test('配偶者・子どもは答えを残すだけ（候補は出さない）', () => {
  assert.deepEqual(ids({ spouse: true, child: true }), []);
});

test('候補は分類の順（保険 → 車 → 住まい → その他）に並ぶ', () => {
  const order = CATEGORIES.map(c => c.key);
  const cats = candidates({ work: 'employee', housing: ['own'], car: true, spouse: true, child: true, insurance: true, furusato: true })
    .map(t => order.indexOf(TEMPLATES.find(x => x.id === t.id).category));
  assert.deepEqual(cats, [...cats].sort((a, b) => a - b));
});

test('答え済みかどうか：住まいは1つ以上選んでいれば答え済み。いいえ（false）も答え', () => {
  const [work, housing, car] = INTAKE_QUESTIONS;
  assert.ok(!answered(work, {}));
  assert.ok(answered(work, { work: 'other' }));
  assert.ok(!answered(housing, { housing: [] }));
  assert.ok(answered(housing, { housing: ['family'] }));
  assert.ok(answered(car, { car: false }));
});

test('候補の反映：On は足す（Off の項目は On に戻し、入れた値は残す）、Off は Off にするだけ、候補外は触らない', () => {
  const items = [
    { id: 'car-tax', templateId: 'car-tax', amount: 30500, hidden: true },
    { id: 'car-insurance', templateId: 'car-insurance', month: 4 },
    { id: 'license-renewal', templateId: 'license-renewal' },
    { id: 'cu-1', templateId: null, title: '年会費' },
  ];
  const out = applyPicks(items, { 'car-tax': true, 'car-insurance': false, 'car-inspection': true, 'car-replacement': false });
  assert.deepEqual(out.find(i => i.id === 'car-tax'), { id: 'car-tax', templateId: 'car-tax', amount: 30500 });
  assert.deepEqual(out.find(i => i.id === 'car-insurance'), { id: 'car-insurance', templateId: 'car-insurance', month: 4, hidden: true });
  assert.ok(out.some(i => i.id === 'car-inspection' && !i.hidden));
  assert.ok(!out.some(i => i.id === 'car-replacement'), 'Off の候補は足さない');
  assert.deepEqual(out.find(i => i.id === 'license-renewal'), items[2]);
  assert.equal(items[0].hidden, true, '元の配列は変えない');
});

test('保存：最初の質問の答えは profile.intake に残る。壊れた形は null に戻す', () => {
  assert.equal(defaultState().profile.intake, null);
  const a = { work: 'employee', housing: ['rent'], car: true, spouse: false, child: false, insurance: true, furusato: false };
  assert.deepEqual(normalize({ profile: { done: true, intake: { answers: a, at: '2026-12-13' } } }).profile.intake.answers, a);
  assert.equal(normalize({ profile: { intake: 'x' } }).profile.intake, null);
  assert.equal(normalize({ profile: { intake: { at: '2026-12-13' } } }).profile.intake, null);
});

test('v1 からの移行では、v1 に無かった項目（車の買い替え）を足さない', () => {
  const got = legacyItems({ profile: { work: 'employee', housing: 'rent', car: true } }).map(i => i.id);
  assert.ok(got.includes('car-tax'));
  assert.ok(!got.includes('car-replacement'));
});

test('答え直しで外れる項目：前は候補で、今回は候補でないもの（会社員 → 自営業、車あり → なし）', () => {
  const prev = { work: 'employee', housing: ['rent'], ...NO, car: true };
  const next = { work: 'self', housing: ['rent'], ...NO };
  const got = dropped(prev, next).map(t => t.id);
  assert.ok(got.includes('year-end-adjustment') && got.includes('car-tax') && got.includes('car-replacement'));
  assert.ok(!got.includes('rent-renewal'), '両方で候補のものは外れない');
  assert.deepEqual(dropped(next, next), []);
});
