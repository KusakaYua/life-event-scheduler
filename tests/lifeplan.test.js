// ライフプラン集計の処理（js/lifeplan.js）の検算。期待値は手計算（式をコメントに書く）。前提を変えたら期待値も直す。
// 税・社会保険料そのものの検算は tests/deduction.test.js。ここでは「額面 − 天引き ＝ 手取り」の流れと年ごとの集計を確かめる。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildPlan, elementaryEntryYear, ageAt, categoryOf, lifeEvents, planToCsv } from '../app/js/lifeplan.js';
import { estimateDeductions } from '../app/js/deduction.js';
import {
  ASSUMPTION, ASSUMPTIONS, SALARY_BANDS, SIDE_BANDS, LIVING_BANDS, SAVINGS_BANDS, CATEGORIES, INCOME_KINDS,
  DIAGNOSIS_INCOME_TO_BAND, REPLACED_BY_ESTIMATE,
} from '../app/data/lifeplan.js';
import { TEMPLATES } from '../app/data/templates.js';
import { ALL_QUESTIONS as QUESTIONS } from '../app/data/diagnosis.js';
import { defaultProfile } from '../app/js/state.js';

const profile = over => ({ ...defaultProfile(), done: true, ...over });
const ctx = (p, settings = {}, customs = []) => ({ profile: profile(p), settings, customs, thisYear: 2026 });
const ZERO = { inflation: 0, wageGrowth: 0, savingsReturn: 0, pensionGrowth: 0 };
const person = (relation, over = {}) => ({
  id: relation, name: relation === 'self' ? '本人' : relation, birth: '1990-06-10', relation, retireAge: null,
  incomes: { salaryMain: null, salarySide: null, business: null, sideMisc: null, ...over.incomes },
  pension: { perYear: null, startAge: null, ...over.pension }, prefecture: null, spouseDeduction: false, dependents: 0,
  ...Object.fromEntries(Object.entries(over).filter(([k]) => !['incomes', 'pension'].includes(k))),
});
const me = over => person('self', over);

test('前提：値と根拠がそろっている（一律の手取り率は使わない）', () => {
  assert.deepEqual(ASSUMPTION, { inflation: 0.02, wageGrowth: 0.02, savingsReturn: 0, pensionGrowth: 0 });
  for (const a of ASSUMPTIONS) {
    assert.ok(a.label && a.basis && a.appliesTo, a.key);
    assert.ok(['ok', 'unverified'].includes(a.review), a.key);
    for (const s of a.sources) assert.match(s.url, /^https:\/\//);
  }
});

test('帯：代表値は帯の中にある。診断の年収帯はどれも給与の帯に対応する', () => {
  const inBand = b => {
    const m = b.label.match(/(\d+)〜(\d+)万円/);
    if (m) assert.ok(b.rep >= m[1] * 1e4 && b.rep <= m[2] * 1e4, b.label);
    else if (/未満/.test(b.label)) assert.ok(b.rep < Number(b.label.match(/\d+/)[0]) * 1e4, b.label);
    else assert.ok(b.rep >= Number(b.label.match(/\d+/)[0]) * 1e4, b.label);
  };
  [...SALARY_BANDS, ...SIDE_BANDS, ...LIVING_BANDS, ...SAVINGS_BANDS].forEach(inBand);
  const diag = QUESTIONS.find(q => q.key === 'income').options.map(o => o.value);
  for (const v of diag) assert.ok(SALARY_BANDS.some(b => b.value === DIAGNOSIS_INCOME_TO_BAND[v]), v);
  assert.deepEqual(INCOME_KINDS.map(k => k.label), ['主業給与', '副業給与', '個人事業', '副業（雑所得・仮）']);
});

test('年齢：12月31日時点の満年齢', () => {
  assert.equal(ageAt('1990-06-10', 2026), 36);
  assert.equal(ageAt('1990-12-31', 2026), 36);
  assert.equal(ageAt(null, 2026), null);
});

test('小学校入学：1/1〜4/1生まれは6歳になる年、4/2以降はその翌年（学校教育法17条）', () => {
  assert.equal(elementaryEntryYear('2020-01-01'), 2026);
  assert.equal(elementaryEntryYear('2020-04-01'), 2026); // 早生まれの最後
  assert.equal(elementaryEntryYear('2020-04-02'), 2027);
  assert.equal(elementaryEntryYear('2019-12-31'), 2026);
});

test('出来事：子の入学は小学校の6・9・12年後、本人の退職・年金開始。範囲外は出さない', () => {
  const years = Array.from({ length: 30 }, (_, i) => 2024 + i);
  const ev = lifeEvents({ people: [
    { id: 'k', relation: 'child', birth: '2022-04-02' },
    me({ incomes: { salaryMain: '300-400' }, pension: { perYear: 1_500_000 }, retireAge: 60 }),
  ], events: [{ id: 'e1', year: 2030, label: '車の買い替え' }] }, years);
  assert.deepEqual(ev.map(e => `${e.year} ${e.label}`), [
    '2029 小学校入学', '2030 車の買い替え', '2035 中学校入学', '2038 高校入学', '2041 大学等入学', '2050 退職（60歳）',
  ]); // 年金開始 1990+65=2055 は表の範囲（〜2053）の外
});

test('カテゴリ：テンプレート項目はすべて「その他」以外のどれかに入る', () => {
  for (const t of TEMPLATES) assert.notEqual(categoryOf(t.id), 'other', t.id);
  assert.equal(categoryOf('c1', 'custom'), 'other');
  assert.ok(CATEGORIES.some(c => c.key === 'car' && c.label === '車両'));
  for (const r of REPLACED_BY_ESTIMATE) assert.ok(TEMPLATES.some(t => t.id === r.id), r.id); // 置き換え対象は実在する項目
});

test('計算例：会社員（東京・主業給与400〜500万円）・車あり。額面−天引き＝手取り', () => {
  const settings = { 'car-tax': { amount: 34500 } };
  const r = buildPlan({
    input: { people: [me({ incomes: { salaryMain: '400-500' }, prefecture: '東京' })], livingBand: '25-30', savingsBand: '300-500', events: [] },
    ctx: ctx({ car: true, work: 'employee' }, settings), today: '2026-12-05',
  });
  assert.equal(r.years[0], 2024);
  assert.equal(r.years.at(-1), 2080);
  assert.equal(r.remainMonths, 1);
  // 2026（残り1か月）：額面 450万÷12 = 375,000 / 社保 661,050÷12 = 55,087.5 → 55,088 / 税 286,200÷12 = 23,850
  assert.equal(r.gross.total[2026], 375_000);
  assert.equal(r.deduct.total[2026], 55_088 + 23_850);
  assert.equal(r.income.total[2026], 296_062);
  assert.equal(r.expense.total[2026], 275_000); // 生活費1か月。自動車税（5月）は済んだので入れない
  assert.equal(r.balance[2026], 4_000_000 + 296_062 - 275_000);
  // 2027：額面 450万×1.02 = 4,590,000。天引きは js/deduction.js の結果そのもの
  const e27 = estimateDeductions({ year: 2027, age: 37, incomes: { salaryMain: 4_590_000 }, prefecture: '東京' });
  assert.equal(r.gross.total[2027], 4_590_000);
  assert.equal(r.income.total[2027], e27.sources.salaryMain.net);
  assert.deepEqual(r.detail.self[2027], e27);
  // 支出 275,000×12×1.02 + 34,500×1.02 = 3,366,000 + 35,190（会社員なので国保・国民年金は無い）
  assert.equal(r.expense.total[2027], 3_401_190);
  assert.equal(r.expense.categories.find(c => c.key === 'public').values[2054], undefined); // 在職中は国保なし
  for (const y of [2026, 2027, 2040]) assert.equal(r.income.total[y], r.gross.total[y] - r.deduct.total[y], String(y));
  // 65歳（2055）で退職：給与0。年金未入力の注意。主業の給与が無くなるので国保（均等割5万円）が支出に入る
  assert.ok(r.income.total[2054] > 0);
  assert.equal(r.income.total[2055], 0);
  assert.ok(r.warnings.some(w => /年金の見込額が入っていない/.test(w)));
  assert.equal(r.expense.categories.find(c => c.key === 'public').values[2055], 50_000);
  // 行の並び：額面・社会保険料・所得税住民税
  assert.deepEqual(r.deduct.rows.map(x => x.label), ['本人・主業給与：社会保険料', '本人・主業給与：所得税・住民税']);
});

test('夫婦：会社員の配偶者（収入なし）は扶養、個人事業の配偶者（収入なし）は国保・国民年金', () => {
  const run = selfIncomes => buildPlan({
    input: { people: [me({ incomes: selfIncomes }), person('spouse', { birth: '1992-01-01' })], livingBand: 'u15', savingsBand: 'u100', events: [] },
    ctx: ctx({}), today: '2026-01-15', rates: ZERO,
  });
  const emp = run({ salaryMain: '400-500' });
  assert.equal(emp.expense.categories.find(c => c.key === 'public').values[2040], undefined); // 本人の在職中は2人とも国保なし
  const biz = run({ business: '300-500' });
  const pub = biz.expense.categories.find(c => c.key === 'public');
  const spouseItems = pub.items.filter(i => i.key.endsWith(':spouse')).map(i => [i.label, i.values[2026]]);
  // 配偶者 34歳：国保は均等割5万円だけ、国民年金 17,920×12
  assert.deepEqual(spouseItems, [['spouse・国民健康保険料（概算）', 50_000], ['spouse・国民年金保険料', 215_040]]);
  // 本人の国保（36歳・介護なし）：(所得400万−43万)×10%＋5万 = 407,000
  assert.equal(pub.items.find(i => i.key === 'nhi:self').values[2026], 407_000);
});

test('年金だけで暮らす人：国保は年金の「税・社会保険料（概算）」に入り、支出には出さない', () => {
  const r = buildPlan({
    input: { people: [me({ birth: '1956-01-01', pension: { perYear: 2_000_000, startAge: 65 } })], livingBand: 'u15', savingsBand: 'u100', events: [] },
    ctx: ctx({}), today: '2026-01-15', rates: ZERO,
  });
  // 70歳・2026年：所得90万。国保97,000＋住民税42,300（所得税0）
  assert.equal(r.income.total[2026], 2_000_000 - 139_300);
  assert.deepEqual(r.deduct.rows.map(x => x.label), ['本人・年金：税・社会保険料（概算）']);
  assert.ok(!r.expense.categories.some(c => c.key === 'public'));
});

test('年金は受給開始年齢の年から、65歳時点の見込額に繰上げ・繰下げの増減率をかける', () => {
  const run = (startAge, birth = '1960-06-01') => buildPlan({
    input: { people: [me({ birth, pension: { perYear: 1_200_000, startAge } })], events: [] },
    ctx: ctx({}), today: '2026-01-15', rates: ZERO,
  });
  assert.equal(run(70).gross.total[2029], 0);           // 69歳
  assert.equal(run(70).gross.total[2030], 1_704_000);   // 70歳：60か月×0.7% = 42%増
  assert.equal(run(65).gross.total[2026], 1_200_000);   // 66歳・65歳から受け取っている（増減なし）
  // 昭和37年4月1日以前生まれの繰上げは1か月0.5%：60歳 → 30%減
  assert.equal(run(60).gross.total[2026], 840_000);
  // 昭和37年4月2日以後生まれは1か月0.4%：60歳 → 24%減（1970年生まれは2030年に60歳）
  assert.equal(run(60, '1970-06-01').gross.total[2030], 912_000);
  // 範囲の外（58歳）は60歳として増減率を計算し、注意を出す
  const out = run(58, '1970-06-01');
  assert.equal(out.gross.total[2028], 912_000);
  assert.ok(out.warnings.some(w => w.includes('選べる範囲の外')));
});

test('前提0%で数式だけを確かめる：残高＝前年末＋手取り−支出、イベント費用', () => {
  const r = buildPlan({
    input: { people: [me({ incomes: { salaryMain: '200-300' }, retireAge: 60 })],
      livingBand: 'u15', savingsBand: 'u100', events: [{ id: 'e', year: 2030, label: '車の買い替え', amount: 2_000_000 }] },
    ctx: ctx({}), today: '2026-01-15', rates: ZERO,
  });
  assert.equal(r.remainMonths, 12);
  assert.equal(r.gross.total[2026], 2_500_000);
  assert.equal(r.expense.total[2030] - r.expense.total[2029], 2_000_000);
  for (let y = 2027; y <= 2080; y++) assert.equal(r.balance[y], r.balance[y - 1] + r.net[y], String(y));
});

test('住民税・予定納税・国保として登録した金額は、二重に数えないよう表では使わない', () => {
  const r = buildPlan({
    input: { people: [me({ incomes: { business: '300-500' } })], events: [] },
    ctx: ctx({ work: 'self' }, { 'resident-tax-self': { amount: 300_000 }, 'business-tax': { amount: 50_000 } }),
    today: '2026-01-15', rates: ZERO,
  });
  const all = r.expense.categories.flatMap(c => c.items.map(i => i.key));
  assert.ok(!all.some(k => k.startsWith('resident-tax-self')));
  assert.ok(all.some(k => k.startsWith('business-tax'))); // 個人事業税は概算に入っていないので流す
  assert.ok(r.warnings.some(w => /二重に数えないよう/.test(w)));
});

test('貯蓄が尽きる最初の年を出す', () => {
  const r = buildPlan({
    input: { people: [me({ incomes: { salaryMain: '200-300' } })], livingBand: 'o40', savingsBand: 'u100', events: [] },
    ctx: ctx({}), today: '2026-01-15', rates: ZERO,
  });
  assert.equal(r.firstShort, 2026); // 手取り約200万 − 支出540万
});

test('入力が無いときは0円で計算し、何が足りないかを知らせる', () => {
  const r = buildPlan({ input: { people: [], events: [] }, ctx: ctx({}), today: '2026-12-05' });
  assert.equal(r.balance[2026], 0);
  assert.equal(r.years.at(-1), 2026 + 40);
  assert.equal(r.warnings.length, 3); // 収入・生活費・貯蓄
});

test('運用利回りは前年末の残高にかかる', () => {
  const r = buildPlan({
    input: { people: [], livingBand: null, savingsBand: '1000-2000', events: [] },
    ctx: ctx({}), today: '2026-01-15', rates: { ...ZERO, savingsReturn: 0.01 },
  });
  assert.equal(r.balance[2026], 15_150_000);
  assert.equal(r.balance[2027], Math.round(15_150_000 * 1.01));
});

test('金額が入っていない支払い（納付・更新型）だけを数えて知らせる', () => {
  const r = buildPlan({
    input: { people: [], events: [] }, ctx: ctx({ car: true, work: 'employee' }, { 'car-tax': { amount: 34500 } }), today: '2026-12-05',
  });
  assert.ok(r.warnings.some(w => w === '金額が入っていない支払いが2件あります（表には入っていません。項目を押して金額を入れると流れます）'));
});

test('保存データ：ライフプランの入力は壊れた形でも既定の形に直る', async () => {
  const { normalize, defaultState } = await import('../app/js/state.js');
  assert.deepEqual(defaultState().lifeplan, { people: [], livingBand: null, savingsBand: null, events: [] });
  const n = normalize({ lifeplan: { people: [{ name: 'a', birth: '1990-01-01', relation: 'boss', pension: { perYear: 1.5 }, incomes: { salaryMain: '400-500', x: 'y' }, dependents: -1 }, 3],
    events: [{ year: '2030' }, { year: 2030, label: 'x', amount: 100 }] } });
  const p = n.lifeplan.people[0];
  assert.equal(n.lifeplan.people.length, 1);
  assert.equal(p.relation, 'other');
  assert.equal(p.pension.perYear, null); // 円の整数以外は捨てる
  assert.deepEqual(p.incomes, { salaryMain: '400-500', salarySide: null, business: null, sideMisc: null });
  assert.equal(p.dependents, 0);
  assert.equal(p.spouseDeduction, false);
  assert.ok(p.id);
  assert.deepEqual(n.lifeplan.events.map(e => e.year), [2030]);
  assert.equal(normalize({}).lifeplan.livingBand, null);
});

test('CSV：見出しに年、過去の年のお金は空欄、カンマを含む名前はくくる、額面・天引き・手取りの行がある', () => {
  const r = buildPlan({
    input: { people: [me({ name: 'a,b', incomes: { salaryMain: '200-300' } })], livingBand: 'u15', savingsBand: 'u100', events: [] },
    ctx: ctx({}), today: '2026-01-15', rates: ZERO,
  });
  const lines = planToCsv(r).trim().split('\r\n');
  assert.equal(lines[0].split(',').slice(0, 4).join(','), '項目,2024,2025,2026');
  assert.match(lines[1], /^"a,b（年齢）",34,35,36,/);
  for (const head of ['額面合計', '天引き合計（概算）', '手取り合計', '貯蓄残高']) assert.ok(lines.some(l => l.startsWith(head)), head);
  const bal = lines.find(l => l.startsWith('貯蓄残高')).split(',');
  assert.deepEqual(bal.slice(1, 3), ['', '']);
  assert.equal(Number(bal[3]), 500_000 + r.income.total[2026] - 1_500_000);
});

// ───── PR #9 レビューの残件 ─────
const carTaxIn2026 = r => r.expense.categories.flatMap(c => c.items).find(i => i.key === 'car-tax#0')?.values[2026] ?? 0;

test('今年の支払い：チェック済みは数えない。期限前でも払い済みなら外す', () => {
  const run = checks => buildPlan({
    input: { people: [], events: [] }, ctx: ctx({ car: true }, { 'car-tax': { amount: 34500 } }),
    today: '2026-04-01', checks, rates: ZERO,
  });
  assert.equal(carTaxIn2026(run({})), 34500);                                 // 期限（6/1）前・未チェック
  assert.equal(carTaxIn2026(run({ 'car-tax@2026#0': '2026-03-30' })), 0);     // 期限前に払ってチェック済み
  assert.equal(run({ 'car-tax@2026#0': '2026-03-30' }).expense.categories.find(c => c.key === 'car').values[2027], 34500); // 来年は数える
});

test('今年の支払い：期限切れで未チェックは未払いとして数える。使い始める前の期限切れは払い済みとみなす', () => {
  const run = (since, checks = {}) => buildPlan({
    input: { people: [], events: [] }, ctx: ctx({ car: true }, { 'car-tax': { amount: 34500 } }),
    today: '2026-07-15', checks, since, rates: ZERO,
  });
  assert.equal(carTaxIn2026(run('2026-01-10')), 34500);                         // 使い始めた後に期限（6/1）→未払い
  assert.equal(carTaxIn2026(run('2026-01-10', { 'car-tax@2026#0': '2026-05-30' })), 0);
  assert.equal(carTaxIn2026(run('2026-06-20')), 0);                             // 使い始める前に期限
  assert.equal(carTaxIn2026(run(null)), 0);                                     // 使い始めた日が不明→従来どおり
});

test('月が未定の繰り返し支払い（テンプレート）は今年分だけ入り、注意を出す。自分の項目は毎年入るので注意しない', () => {
  const r = buildPlan({
    input: { people: [], events: [] },
    ctx: ctx({ insurance: true }, { 'insurance-annual': { amount: 60000 } }, [{ id: 'c1', title: '会費', freq: 'yearly', month: null, amount: 12000 }]),
    today: '2026-01-15', rates: ZERO,
  });
  const items = r.expense.categories.flatMap(c => c.items);
  const ins = items.find(i => i.key === 'insurance-annual#0');
  assert.equal(ins.values[2026], 60000);
  assert.equal(ins.values[2027], undefined);
  assert.equal(items.find(i => i.key === 'c1#0').values[2027], 12000);
  assert.ok(r.warnings.includes('月が決まっていない毎年（隔年）の支払いが1件あり、今年分だけ表に入っています（月を決めると来年以降も入ります）'));
});

test('教育費：入学の出来事がある子に費用の出来事が無ければ注意を出す。費用を足せば消える', () => {
  const kid = { ...person('child'), id: 'k1', name: 'はな', birth: '2022-05-01' };
  const run = events => buildPlan({ input: { people: [me(), kid], events }, ctx: ctx({}), today: '2026-01-15', rates: ZERO });
  const msg = '教育費は含まれていません（はな）。入学の年などに出来事を足して費用を入れてください';
  assert.ok(run([]).warnings.includes(msg));
  assert.ok(run([{ id: 'e1', year: 2029, label: 'ランドセル', amount: 0, personId: 'k1' }]).warnings.includes(msg)); // 0円は費用なし
  assert.ok(!run([{ id: 'e1', year: 2029, label: '入学準備', amount: 100_000, personId: 'k1' }]).warnings.some(w => /教育費/.test(w)));
  const grown = { ...kid, birth: '1990-01-01' }; // 入学がすべて過去
  assert.ok(!buildPlan({ input: { people: [me(), grown], events: [] }, ctx: ctx({}), today: '2026-01-15' }).warnings.some(w => /教育費/.test(w)));
});

test('国民年金前納として登録した金額も、国民年金の概算と二重に数えない', () => {
  assert.ok(REPLACED_BY_ESTIMATE.some(r => r.id === 'pension-prepay-self'));
  const r = buildPlan({
    input: { people: [me({ incomes: { business: '300-500' } })], events: [] },
    ctx: ctx({ work: 'self' }, { 'pension-prepay-self': { amount: 200_000 } }),
    today: '2026-01-15', rates: ZERO,
  });
  assert.ok(!r.expense.categories.flatMap(c => c.items).some(i => i.key.startsWith('pension-prepay-self')));
});

test('CSV：= + - @ で始まる文字の欄は先頭に \' を付ける。マイナスの金額はそのまま', () => {
  const r = buildPlan({
    input: { people: [me({ name: '=1+1' })], livingBand: 'o40', savingsBand: 'u100',
      events: [{ id: 'e1', year: 2027, label: '@SUM(A1)', amount: 1, personId: null }, { id: 'e2', year: 2028, label: '-x,y', amount: 1, personId: null }] },
    ctx: ctx({}), today: '2026-01-15', rates: ZERO,
  });
  const lines = planToCsv(r).trim().split('\r\n');
  assert.match(lines[1], /^'=1\+1（年齢）,/);
  const ev = lines.find(l => l.startsWith('出来事,'));
  assert.ok(ev.includes(",'@SUM(A1),"), '出来事の欄（2027年）');
  assert.ok(ev.includes(`,"'-x,y",`), '出来事の欄（2028年）：カンマを含むのでくくる');
  assert.ok(lines.some(l => l.startsWith('　@SUM(A1),')), '内訳の行は全角の字下げで始まるので数式にならない');
  assert.match(lines.find(l => l.startsWith('年間収支')), /,-\d+/); // 赤字はマイナスの数値のまま
});
