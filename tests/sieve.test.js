// 手残りの試算（篩）の数字の組み立て。絵（DOM）は試さない。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { takeHomeSteps } from '../app/js/sieve.js';
import { estimateDeductions } from '../app/js/deduction.js';

test('篩：段ごとの額を足すと額面に戻る（社会保険料＋所得税＋住民税＋消費税＋使える額＝額面）', () => {
  for (const gross of [1_000_000, 3_000_000, 4_500_000, 8_000_000, 20_000_000]) {
    const r = takeHomeSteps({ gross, year: 2026, age: 35 });
    assert.equal(r.social + r.incomeTax + r.residentTax + r.consumption + r.spendable, gross, String(gross));
    assert.equal(r.net, gross - r.social - r.incomeTax - r.residentTax);
    assert.ok(r.spendable > 0 && r.consumption >= 0);
  }
});

test('篩：天引きの額は deduction.js の概算と同じ（主業の給与だけの1人）', () => {
  const d = estimateDeductions({ year: 2026, age: 45, incomes: { salaryMain: 4_500_000 }, prefecture: null });
  const r = takeHomeSteps({ gross: 4_500_000, year: 2026, age: 45 });
  assert.equal(r.social, d.social.total);
  assert.equal(r.incomeTax, d.incomeTax.amount);
  assert.equal(r.residentTax, d.residentTax.amount);
  assert.equal(r.net, d.sources.salaryMain.net);
  assert.equal(r.taxBase.taxable, d.incomeTax.taxable);
});

test('篩：消費税は手残りを全部税込み10%で使った場合の 10/110（円未満切り捨て）', () => {
  const r = takeHomeSteps({ gross: 4_500_000, year: 2026 });
  assert.equal(r.consumption, Math.floor(r.net * 10 / 110));
});

test('篩：額面0円は全部0', () => {
  const r = takeHomeSteps({ gross: 0, year: 2026 });
  assert.deepEqual([r.social, r.incomeTax, r.residentTax, r.net, r.consumption, r.spendable], [0, 0, 0, 0, 0, 0]);
});
