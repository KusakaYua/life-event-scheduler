// 前提の年版（data/params/）の検算。版の選び方・凍結・決まっている先の改正（scheduled）・無い項目を0として扱うこと。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { paramsFor, paramVersion, paramList, PARAM_YEARS, FIRST_PARAM_YEAR, LATEST_PARAM_YEAR } from '../app/data/params/index.js';
import {
  surtaxRate, incomeTaxOn, basicDeduction, employeeSocialInsurance, nationalPensionPremium, nhiPremium, estimateDeductions,
} from '../app/js/deduction.js';

const fingerprint = v => createHash('sha256').update(JSON.stringify(v, (k, x) => (x === Infinity ? 'Infinity' : x))).digest('hex');

// 凍結した版の指紋。値を直すときは、理由を Issue に書いて承認を得てから、ここもいっしょに更新する
const FROZEN = {
  2026: '48b900f101525fb336165cf266f48d09dc60f46927d2b82eb7f22de4147c9b80',
};

test('年版：どの版のどの項目にも適用年と確認の状態があり、出典は https、未照合には理由', () => {
  assert.deepEqual(PARAM_YEARS, [2026, 2027]);
  for (const y of PARAM_YEARS) {
    const v = paramVersion(y);
    assert.equal(v.year, y);
    assert.ok(v.label && v.asOf, `${y}年版`);
    assert.ok(['frozen', 'draft'].includes(v.status), `${y}年版の status`);
    for (const [key, it] of Object.entries(v.items)) {
      const name = `${y}年版 ${key}`;
      assert.ok(it.label && it.years, name);
      assert.ok(['ok', 'unverified'].includes(it.review), name);
      if (it.source) assert.match(it.source.url, /^https:\/\//, name);
      if (it.review === 'unverified') assert.ok(it.note, `${name} は未照合の理由を書く`);
      for (const s of it.scheduled || []) assert.ok(Number.isInteger(s.from) && s.from > y, `${name} の scheduled は版の年より後`);
    }
  }
});

test('凍結：凍結した版は中身が変わっていない（指紋）', () => {
  for (const y of PARAM_YEARS) {
    const v = paramVersion(y);
    if (v.status !== 'frozen') continue;
    assert.ok(FROZEN[y], `${y}年版は凍結済みなので、tests/params.test.js の FROZEN に指紋を足す`);
    assert.equal(fingerprint(v), FROZEN[y], `${y}年版は凍結済み。直すなら理由を Issue に書いて承認を得てから指紋を更新する`);
  }
  assert.equal(paramVersion(2026).status, 'frozen');
  assert.ok(Object.isFrozen(paramVersion(2026).items.salaryDeduction.rows[0]), '実行中にも書き換えられない');
});

test('下書き：2027年版は2026年版の項目を一式持ち、未確定の値に unverified が付いている', () => {
  const v26 = paramVersion(2026), v27 = paramVersion(2027);
  assert.equal(v27.status, 'draft');
  for (const key of Object.keys(v26.items)) assert.ok(key in v27.items, `2027年版に ${key} が無い（廃止なら理由をコメントに）`);
  assert.ok(!('defenseTax' in v26.items) && 'defenseTax' in v27.items, '防衛特別所得税は2027年版で新設');
  for (const key of ['health', 'care', 'childSupport', 'employment', 'reconstructionTax', 'defenseTax', 'pension', 'nationalPension']) {
    assert.equal(v27.items[key].review, 'unverified', `2027年版 ${key} は未確定`);
  }
});

test('版の選び方：版のある年はその版、前は最初の版、後は最新の版', () => {
  assert.equal(paramsFor(2020).versionYear, FIRST_PARAM_YEAR);
  assert.equal(paramsFor(2026).versionYear, 2026);
  assert.equal(paramsFor(2027).versionYear, 2027);
  assert.equal(paramsFor(2040).versionYear, LATEST_PARAM_YEAR);
  assert.equal(paramsFor(2040).year, 2040);
  assert.ok(paramList(2026).every(it => it.label));
  assert.equal(paramList(2026).length, Object.keys(paramVersion(2026).items).length);
});

test('scheduled：最新の版より後の年は、決まっている改正を from の年から当てる', () => {
  // 基礎控除：令和9年分までは104万円、令和10年分以後は132万円以下で99万円
  assert.equal(basicDeduction(1_000_000, 2027), 1_040_000);
  assert.equal(basicDeduction(1_000_000, 2028), 990_000);
  assert.equal(basicDeduction(1_320_001, 2040), 620_000);
  // 厚生年金の標準報酬の上限（年額）：2027年 65万×8＋68万×4、2028年 68万×8＋71万×4、2029年 71万×8＋75万×4、2030年〜 75万×12
  assert.equal(paramsFor(2027).items.pension.annualCap, 7_920_000);
  assert.equal(paramsFor(2028).items.pension.annualCap, 8_280_000);
  assert.equal(paramsFor(2029).items.pension.annualCap, 8_680_000);
  assert.equal(paramsFor(2035).items.pension.annualCap, 9_000_000);
  // 復興特別所得税は令和29年（2047年）分まで。2048年からは項目ごと無くなる
  assert.ok('reconstructionTax' in paramsFor(2047).items);
  assert.ok(!('reconstructionTax' in paramsFor(2048).items));
});

test('無い項目は0：付加税の率は年版にある項目だけ足す', () => {
  assert.equal(surtaxRate(2026), 0.021);  // 復興2.1%（防衛特別所得税はまだ無い）
  assert.equal(surtaxRate(2027), 0.021);  // 復興1.1%＋防衛1%
  assert.equal(surtaxRate(2048), 0.01);   // 復興が無くなり防衛1%だけ
  // 課税所得700万円：974,000 ×1.021 = 994,454 → 994,400／2048年 ×1.01 = 983,740 → 983,700
  assert.equal(incomeTaxOn(7_000_000, 2026), 994_400);
  assert.equal(incomeTaxOn(7_000_000, 2027), 994_400);
  assert.equal(incomeTaxOn(7_000_000, 2048), 983_700);
});

test('2027年版の値で計算する：国民年金・厚生年金の上限', () => {
  assert.equal(nationalPensionPremium(30, 2026), 215_040);  // 17,920×12
  assert.equal(nationalPensionPremium(30, 2027), 219_480);  // 18,290×12
  // 900万円・35歳：厚年 2026年は780万×18.3%÷2 = 713,700、2027年は792万×18.3%÷2 = 724,680
  assert.equal(employeeSocialInsurance({ gross: 9_000_000, age: 35, year: 2026 }).pension, 713_700);
  assert.equal(employeeSocialInsurance({ gross: 9_000_000, age: 35, year: 2027 }).pension, 724_680);
  // 450万円の会社員は2026年と2027年で同じ（料率は仮置き、上限にかからない、付加税の合計は同じ）
  const a = estimateDeductions({ year: 2026, age: 35, incomes: { salaryMain: 4_500_000 }, prefecture: '東京' });
  const b = estimateDeductions({ year: 2027, age: 35, incomes: { salaryMain: 4_500_000 }, prefecture: '東京' });
  assert.deepEqual(b.sources, a.sources);
});

test('年齢の区切りは年版の ages から読む', () => {
  const { ages } = paramsFor(2026).items;
  assert.deepEqual(ages.careInsurance, { from: 40, to: 64 });
  assert.deepEqual(ages.nationalPension, { from: 20, to: 59 });
  assert.equal(ages.pensionDeductionElderly, 65);
  // 区切りの境目：介護は39歳なし・40歳あり・64歳あり・65歳なし
  const care = age => employeeSocialInsurance({ gross: 4_500_000, age, prefecture: '東京', year: 2026 }).care;
  assert.deepEqual([39, 40, 64, 65].map(care), [0, 36_450, 36_450, 0]);
  const nhiCare = age => nhiPremium({ totalIncome: 4_000_000, age, year: 2026 }) - nhiPremium({ totalIncome: 4_000_000, age: 30, year: 2026 });
  assert.deepEqual([39, 40, 64, 65].map(nhiCare), [0, 87_400, 87_400, 0]);
});
