// 天引き概算の処理（js/deduction.js）の検算。期待値は手計算（式をコメントに書く）。前提（data/deduction-params.js）を変えたら期待値も直す。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  salaryDeduction, pensionDeduction, basicDeduction, incomeTaxOn, employeeSocialInsurance, nhiPremium,
  nationalPensionPremium, allocate, estimateDeductions, kenpoRate,
} from '../app/js/deduction.js';
import { DEDUCTION_PARAMS, KENPO_RATES, KENPO_STANDARD_RATE, PREFECTURES } from '../app/data/deduction-params.js';

test('前提：どの値にも適用年と確認の状態があり、出典は https', () => {
  for (const p of DEDUCTION_PARAMS) {
    assert.ok(p.label && p.years, p.label);
    assert.ok(['ok', 'unverified'].includes(p.review), p.label);
    if (p.source) assert.match(p.source.url, /^https:\/\//, p.label);
    if (p.review === 'unverified') assert.ok(p.note, `${p.label} は未照合の理由を書く`);
  }
  assert.equal(PREFECTURES.length, 47);
  assert.equal(KENPO_STANDARD_RATE, 9.87); // 47都道府県の単純平均 9.8717… → 9.87
  assert.equal(kenpoRate('東京'), 0.0985);
  assert.equal(kenpoRate(null), 0.0987);
  assert.equal(kenpoRate('どこか'), 0.0987);
  assert.equal(KENPO_RATES['佐賀'], 10.55);
});

test('給与所得控除（令和8年分）：表の境目と、収入を超えないこと', () => {
  assert.equal(salaryDeduction(0), 0);
  assert.equal(salaryDeduction(500_000), 500_000);       // 最低保障74万円より少ない収入は、収入まで
  assert.equal(salaryDeduction(2_200_000), 740_000);
  assert.equal(salaryDeduction(2_200_001), 740_000);     // 2,200,001×30%＋8万 = 740,000.3 → 740,000
  assert.equal(salaryDeduction(3_600_000), 1_160_000);   // 30%＋8万
  assert.equal(salaryDeduction(4_500_000), 1_340_000);   // 20%＋44万
  assert.equal(salaryDeduction(8_500_000), 1_950_000);   // 10%＋110万
  assert.equal(salaryDeduction(10_000_000), 1_950_000);  // 上限
});

test('基礎控除：令和8・9年分と令和10年分以後で表が変わる', () => {
  assert.equal(basicDeduction(1_000_000, 2026), 1_040_000);
  assert.equal(basicDeduction(4_890_000, 2026), 1_040_000);
  assert.equal(basicDeduction(4_890_001, 2027), 670_000);
  assert.equal(basicDeduction(6_550_001, 2026), 620_000);
  assert.equal(basicDeduction(23_500_001, 2026), 480_000);
  assert.equal(basicDeduction(30_000_000, 2026), 0);
  assert.equal(basicDeduction(1_320_000, 2028), 990_000);
  assert.equal(basicDeduction(1_320_001, 2040), 620_000);
});

test('所得税：国税庁の計算例（課税所得700万円 → 974,000円＋復興特別所得税20,454円）', () => {
  assert.equal(incomeTaxOn(7_000_000), 994_400); // 994,454 の百円未満切り捨て
  assert.equal(incomeTaxOn(0), 0);
  assert.equal(incomeTaxOn(1_000_000), 51_000);  // 50,000×1.021 = 51,050 → 51,000
});

test('公的年金等控除：国税庁の計算例（65歳以上・収入350万円 → 所得235万円）', () => {
  assert.equal(3_500_000 - pensionDeduction(3_500_000, 70), 2_350_000);
  assert.equal(pensionDeduction(2_000_000, 70), 1_100_000);
  assert.equal(pensionDeduction(1_000_000, 70), 1_000_000); // 収入を超えない
  assert.equal(pensionDeduction(1_000_000, 62), 600_000);   // 65歳未満の最低額
});

test('社会保険料（主業の給与・本人負担）：都道府県・介護・厚生年金の上限', () => {
  // 東京・35歳・450万円：健保 450万×9.85%÷2 = 221,625 / 支援金 450万×0.23%÷2 = 5,175 / 厚年 450万×18.3%÷2 = 411,750 / 雇用 450万×0.5% = 22,500
  assert.deepEqual(employeeSocialInsurance({ gross: 4_500_000, age: 35, prefecture: '東京' }),
    { health: 221_625, care: 0, childSupport: 5_175, pension: 411_750, employment: 22_500, total: 661_050 });
  // 45歳は介護 450万×1.62%÷2 = 36,450
  assert.equal(employeeSocialInsurance({ gross: 4_500_000, age: 45, prefecture: '東京' }).care, 36_450);
  // 900万円：厚年は月65万円×12 = 780万円まで → 780万×18.3%÷2 = 713,700
  assert.equal(employeeSocialInsurance({ gross: 9_000_000, age: 35 }).pension, 713_700);
  assert.equal(employeeSocialInsurance({ gross: 0, age: 35 }).total, 0);
});

test('国保（標準前提）・国民年金', () => {
  // 所得400万・45歳：医療等 (400万−43万)×10%＋5万 = 407,000 / 介護 357万×2%＋16,000 = 87,400
  assert.equal(nhiPremium({ totalIncome: 4_000_000, age: 45 }), 494_400);
  assert.equal(nhiPremium({ totalIncome: 0, age: 30 }), 50_000);              // 均等割だけ
  assert.equal(nhiPremium({ totalIncome: 30_000_000, age: 45 }), 920_000 + 170_000); // 上限
  assert.equal(nationalPensionPremium(20), 215_040);  // 17,920×12
  assert.equal(nationalPensionPremium(59), 215_040);
  assert.equal(nationalPensionPremium(60), 0);
  assert.equal(nationalPensionPremium(19), 0);
});

test('按分：合計は分ける前と一致し、端数は小数部の大きい順', () => {
  assert.deepEqual(allocate(100, { a: 1, b: 1, c: 1 }), { a: 34, b: 33, c: 33 });
  assert.deepEqual(allocate(0, { a: 1 }), { a: 0 });
  assert.deepEqual(allocate(10, { a: 0, b: 0 }), { a: 0, b: 0 });
});

test('計算例1：会社員（東京・35歳・主業給与450万円・2026年）', () => {
  const r = estimateDeductions({ year: 2026, age: 35, incomes: { salaryMain: 4_500_000 }, prefecture: '東京' });
  // 給与所得 450万 − 134万 = 316万
  assert.equal(r.income.total, 3_160_000);
  assert.equal(r.coverage, 'employee');
  // 所得税：316万 −（社保 661,050 ＋ 基礎 104万）= 1,458,950 → 1,458,000 ×5% = 72,900 ×1.021 = 74,430.9 → 74,400
  assert.equal(r.incomeTax.taxable, 1_458_000);
  assert.equal(r.incomeTax.amount, 74_400);
  // 住民税：316万 −（661,050 ＋ 43万）= 2,068,950 → 2,068,000 ×10% = 206,800 ＋ 均等割 5,000
  assert.equal(r.residentTax.amount, 211_800);
  assert.deepEqual(r.sources.salaryMain, { gross: 4_500_000, social: 661_050, incomeTax: 74_400, residentTax: 211_800, tax: 286_200, net: 3_552_750 });
  assert.deepEqual(r.publicInsurance, { nhi: 0, nationalPension: 0 });
});

test('計算例1に配偶者控除と扶養1人を足す', () => {
  const r = estimateDeductions({ year: 2026, age: 35, incomes: { salaryMain: 4_500_000 }, prefecture: '東京', spouse: true, dependents: 1 });
  // 所得税：1,458,950 − 38万 − 38万 = 698,950 → 698,000 ×5% = 34,900 ×1.021 = 35,632.9 → 35,600
  assert.equal(r.incomeTax.amount, 35_600);
  // 住民税：2,068,950 − 33万 − 33万 = 1,408,950 → 1,408,000 ×10% = 140,800 ＋ 5,000
  assert.equal(r.residentTax.amount, 145_800);
});

test('計算例2：個人事業（利益400万円・45歳）は国保・国民年金を払い、社会保険料控除に入る', () => {
  const r = estimateDeductions({ year: 2026, age: 45, incomes: { business: 4_000_000 } });
  assert.equal(r.coverage, 'nhi');
  assert.deepEqual(r.publicInsurance, { nhi: 494_400, nationalPension: 215_040 });
  // 所得税：400万 −（709,440 ＋ 104万）= 2,250,560 → 2,250,000 ×10% − 97,500 = 127,500 ×1.021 = 130,177.5 → 130,100
  assert.equal(r.incomeTax.amount, 130_100);
  // 住民税：400万 −（709,440 ＋ 43万）= 2,860,560 → 2,860,000 ×10% ＋ 5,000
  assert.equal(r.residentTax.amount, 291_000);
  assert.deepEqual(r.sources.business, { gross: 4_000_000, social: 0, incomeTax: 130_100, residentTax: 291_000, tax: 421_100, net: 3_578_900 });
});

test('計算例3：主業給与600万円＋副業（雑所得）100万円は合算して計算し、所得の割合で分ける', () => {
  const r = estimateDeductions({ year: 2026, age: 30, incomes: { salaryMain: 6_000_000, sideMisc: 1_000_000 } });
  // 給与所得 600万 − 164万 = 436万、合計所得 536万。社保（標準 9.87%）296,100＋6,900＋549,000＋30,000 = 882,000
  assert.equal(r.social.total, 882_000);
  // 所得税：536万 −（882,000＋67万）= 3,808,000 ×20% − 427,500 = 334,100 ×1.021 = 341,116.1 → 341,100
  assert.equal(r.incomeTax.amount, 341_100);
  // 住民税：536万 −（882,000＋43万）= 4,048,000 ×10% ＋ 5,000 = 409,800
  assert.equal(r.residentTax.amount, 409_800);
  // 按分（436万：100万）：所得税 341,100×436/536 = 277,461.94／63,638.06 → 277,462／63,638
  //                       住民税 409,800×436/536 = 333,344.78／76,455.22 → 333,345／76,455
  assert.equal(r.sources.salaryMain.incomeTax, 277_462);
  assert.equal(r.sources.sideMisc.incomeTax, 63_638);
  assert.equal(r.sources.salaryMain.residentTax, 333_345);
  assert.equal(r.sources.sideMisc.residentTax, 76_455);
  assert.equal(r.sources.salaryMain.tax + r.sources.sideMisc.tax, 341_100 + 409_800);
  assert.equal(r.sources.sideMisc.social, 0); // 副業には社会保険料をかけない（概算ページの範囲）
});

test('計算例4：年金だけ（70歳・年200万円・2030年）は国保も年金の「税・社会保険料（概算）」に含める', () => {
  const r = estimateDeductions({ year: 2030, age: 70, incomes: { pension: 2_000_000 } });
  // 所得 200万 − 110万 = 90万。国保 (90万−43万)×10%＋5万 = 97,000。所得税：90万 − 97,000 − 99万 < 0 → 0
  assert.equal(r.income.pensionIncome, 900_000);
  assert.equal(r.incomeTax.amount, 0);
  // 住民税：90万 − 97,000 − 43万 = 373,000 ×10% ＋ 5,000 = 42,300
  assert.equal(r.residentTax.amount, 42_300);
  assert.equal(r.sources.pension.lump, 42_300 + 97_000);
  assert.equal(r.sources.pension.net, 2_000_000 - 139_300);
  assert.deepEqual(r.publicInsurance, { nhi: 0, nationalPension: 0 }); // 支出側には出さない（二重にしない）
});

test('扶養：会社員の配偶者で収入が少なければ国保・国民年金を払わない', () => {
  const dep = estimateDeductions({ year: 2026, age: 30, incomes: { salarySide: 1_000_000 }, spouseIsEmployee: true });
  assert.equal(dep.coverage, 'dependent');
  assert.deepEqual(dep.publicInsurance, { nhi: 0, nationalPension: 0 });
  const over = estimateDeductions({ year: 2026, age: 30, incomes: { salarySide: 1_300_000 }, spouseIsEmployee: true });
  assert.equal(over.coverage, 'nhi'); // 130万円以上は自分で国保・国民年金
  const none = estimateDeductions({ year: 2026, age: 30, incomes: {} });
  assert.deepEqual(none.publicInsurance, { nhi: 50_000, nationalPension: 215_040 });
  assert.equal(none.residentTax.amount, 0); // 所得割がかからない人は均等割も0
});
