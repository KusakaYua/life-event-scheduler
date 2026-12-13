// 手残りの試算（篩）の数字の組み立て。絵（DOM）は試さない。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { takeHomeSteps, yenRough, yenDetail, pct } from '../app/js/sieve.js';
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

test('篩の内訳：社会保険料の5つを足すと社会保険料、住民税の所得割＋均等割で住民税', () => {
  for (const [gross, age] of [[1_000_000, 30], [4_500_000, 35], [4_500_000, 45], [12_000_000, 50]]) {
    const r = takeHomeSteps({ gross, year: 2026, age });
    assert.deepEqual(r.detail.social.map(x => x.name), ['健康保険', '介護保険', '子ども・子育て支援金', '厚生年金', '雇用保険']);
    assert.equal(r.detail.social.reduce((a, x) => a + x.amount, 0), r.social, String(gross));
    assert.equal(r.detail.resident.levy + r.detail.resident.perCapita, r.residentTax, String(gross));
  }
});

test('篩の内訳：介護保険は40歳未満でも0円の行を残し、対象の年齢を添える', () => {
  const young = takeHomeSteps({ gross: 4_500_000, year: 2026, age: 35 }).detail.social.find(x => x.name === '介護保険');
  assert.equal(young.amount, 0);
  assert.equal(young.note, '40〜64歳の人だけ');
  const mid = takeHomeSteps({ gross: 4_500_000, year: 2026, age: 45 }).detail.social.find(x => x.name === '介護保険');
  assert.ok(mid.amount > 0);
  assert.equal(mid.note, null);
});

test('篩の内訳：料率は年版データのまま（雇用保険のほかは会社と半分ずつ、雇用保険は本人の率）', () => {
  const D = takeHomeSteps({ gross: 4_500_000, year: 2026, age: 35 }).detail;
  const by = n => D.social.find(x => x.name === n);
  assert.equal(by('厚生年金').rate, 0.183);
  assert.equal(by('厚生年金').half, true);
  assert.equal(by('雇用保険').rate, 0.005);
  assert.equal(by('雇用保険').half, false);
  assert.equal(D.resident.rate, 0.10);
  assert.equal(D.resident.perCapita, 5_000);
});

test('篩の内訳：厚生年金の上限を超える年収だけ、上限の注記が付く', () => {
  const note = g => takeHomeSteps({ gross: g, year: 2026, age: 35 }).detail.social.find(x => x.name === '厚生年金').note;
  assert.equal(note(4_500_000), null);
  assert.equal(note(12_000_000), '上限の月65万円までにかかる');
});

test('篩の内訳：住民税がかからない年収なら、均等割も0', () => {
  const r = takeHomeSteps({ gross: 1_000_000, year: 2026, age: 35 });
  assert.equal(r.residentTax, 0);
  assert.equal(r.detail.resident.perCapita, 0);
  assert.equal(r.detail.resident.levy, 0);
});

test('篩の金額の見せ方：段は約○万円、内訳は小数1桁の万円・1万円未満は百円単位', () => {
  assert.equal(yenRough(3_552_300), '約355万円');
  assert.equal(yenRough(4_500_000), '約450万円');
  assert.equal(yenDetail(222_076), '約22.2万円');
  assert.equal(yenDetail(5_175), '約5,200円');
  assert.equal(yenDetail(0), '0円');
  assert.equal(pct(0.183), '18.3%');
  assert.equal(pct(0.0023), '0.23%');
});
