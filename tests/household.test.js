// 共通形式（spec/common-format.md）と、サンプル世帯の検算。
// 検算3件の期待値は js/lifeplan.js（buildPlan）を実行して出した値を固定したもの（手計算ではない）。
// 前提（data/lifeplan.js）・年版（data/params/）・計算（js/lifeplan.js・js/deduction.js）を変えて値が動いたら、
// 変わった理由を確かめてから期待値を直す（spec/common-format.md の表も同じ値に直す）。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildPlan } from '../app/js/lifeplan.js';
import { estimateDeductions } from '../app/js/deduction.js';
import {
  defaultHousehold, normalizeHousehold, householdToPlanInput, stampHousehold, STORE_NAME, HOUSEHOLD_KEY,
} from '../app/js/household.js';

const SAMPLE = JSON.parse(readFileSync(new URL('../spec/samples/household-sample.json', import.meta.url), 'utf8'));
const TODAY = '2027-01-01'; // 検算の基準日（今年を丸1年数える日に固定する）
const ctx = { profile: {}, items: [], thisYear: 2027 }; // 定期払い（スケジューラーの登録）なし
const run = (hh, today = TODAY) => {
  const { input, notes } = householdToPlanInput(hh);
  return { plan: buildPlan({ input, ctx: { ...ctx, thisYear: Number(today.slice(0, 4)) }, today }), notes };
};
const AGE65 = 1994 + 65; // 65歳になる年（その年の12月31日時点の残高を「65歳残高」とする）

const CASES = {
  'case-flat': SAMPLE,
  'case-business': { ...SAMPLE, income: { ...SAMPLE.income, businessMonthly: 50_000 } },
  'case-event': { ...SAMPLE, events: [{ id: 'car', year: 2030, label: '車の買い替え', amount: 2_000_000 }] },
};
// buildPlan の実行結果（基準日 2027-01-01）
const EXPECTED_BALANCE_AT_65 = {
  'case-flat': 41_266_854,
  'case-business': 62_096_773,
  'case-event': 39_144_438,
};

test('サンプル世帯：決めた内容のとおり', () => {
  const hh = normalizeHousehold(SAMPLE);
  assert.deepEqual(hh, { ...SAMPLE, schema: 1 });
  assert.deepEqual(hh.people.map(p => [p.relation, p.birthYear]), [['self', 1994]]); // 配偶者・子なし
  assert.deepEqual(hh.income, { salaryMonthly: 300_000, salaryMode: 'gross', bonusAnnual: 0, businessMonthly: 0 });
  assert.deepEqual(hh.expense, { livingMonthly: 150_000, housingMonthly: 0 });
  assert.equal(hh.assets.savings, 1_300_000);
  assert.deepEqual([hh.events, hh.recurring], [[], []]);
});

for (const [name, hh] of Object.entries(CASES)) {
  test(`検算 ${name}：65歳（${AGE65}年末）の残高`, () => {
    const { plan } = run(hh);
    assert.equal(plan.balance[AGE65], EXPECTED_BALANCE_AT_65[name]);
  });
}

test('検算の中身：同じ計算の流れになっている（額面 → 天引き概算 → 手取り − 支出 → 残高）', () => {
  const { plan } = run(SAMPLE);
  // 2027（t=0）：額面 30万×12。天引きは js/deduction.js の結果そのもの
  const e27 = estimateDeductions({ year: 2027, age: 33, incomes: { salaryMain: 3_600_000 } });
  assert.equal(plan.gross.total[2027], 3_600_000);
  assert.equal(plan.income.total[2027], e27.sources.salaryMain.net);
  assert.equal(plan.expense.total[2027], 1_800_000); // 生活費 15万×12（住居費0・国保なし）
  assert.equal(plan.balance[2027], 1_300_000 + plan.income.total[2027] - 1_800_000);
  // 65歳の年は退職で給与0。年金は未入力なので0円で計算した旨を出す
  assert.equal(plan.gross.total[AGE65], 0);
  assert.ok(plan.warnings.some(w => /年金の見込額が入っていない/.test(w)));
  // 事業収入は事業の行として足される。イベントは物価で伸ばして2030年の支出に入る（今の値段 200万 × 1.02^3）
  const biz = run(CASES['case-business']).plan;
  assert.equal(biz.gross.total[2027], 3_600_000 + 600_000);
  const ev = run(CASES['case-event']).plan;
  assert.equal(ev.expense.total[2030] - plan.expense.total[2030], Math.round(2_000_000 * 1.02 ** 3));
});

test('簡易結果は同じ計算結果の要約：基準日が違えば値も同じ計算で動く（簡易側の近似は無い）', () => {
  const a = run(SAMPLE, '2026-12-12').plan;
  assert.equal(a.remainMonths, 1);
  assert.notEqual(a.balance[AGE65], EXPECTED_BALANCE_AT_65['case-flat']); // 今年の残り月数で変わる＝固定値ではない
});

test('未入力は null：0 と区別する。null のまま計算するときは仮置きの注意を出す', () => {
  const empty = defaultHousehold();
  assert.equal(empty.income.salaryMonthly, null);
  assert.equal(empty.income.salaryMode, 'gross');
  // 負数・小数・文字は null（未入力）に戻す。推測で直さない
  const n = normalizeHousehold({ income: { salaryMonthly: -1, bonusAnnual: 1.5, businessMonthly: '5' }, assets: { savings: 0 } });
  assert.deepEqual([n.income.salaryMonthly, n.income.bonusAnnual, n.income.businessMonthly], [null, null, null]);
  assert.equal(n.assets.savings, 0); // 0 は入力済み

  const hh = { ...SAMPLE, income: { ...SAMPLE.income, salaryMonthly: null, bonusAnnual: null, businessMonthly: null },
    expense: { livingMonthly: null, housingMonthly: null }, assets: { savings: null } };
  const { plan } = run(hh);
  for (const re of [/収入が入っていない/, /生活費が入っていない/, /住居費が入っていない/, /今の貯蓄が入っていない/]) {
    assert.ok(plan.warnings.some(w => re.test(w)), String(re));
  }
  // 入力済みの0円には注意を出さない（サンプル世帯は住居費0・賞与0・事業0）
  const flat = run(SAMPLE).plan;
  assert.ok(!flat.warnings.some(w => /住居費が入っていない|生活費が入っていない|今の貯蓄|収入が入っていない/.test(w)));
});

test('給与のモード：gross は天引き概算を通し、net はそのまま使う。保存値は変換しない', () => {
  const net = { ...SAMPLE, income: { ...SAMPLE.income, salaryMode: 'net', salaryMonthly: 240_000 } };
  assert.equal(normalizeHousehold(net).income.salaryMonthly, 240_000); // 額面に戻して保存しない
  const { plan } = run(net);
  assert.equal(plan.gross.total[2027], 2_880_000);
  assert.equal(plan.deduct.total[2027], 0);
  assert.equal(plan.income.total[2027], 2_880_000);
  assert.equal(plan.expense.total[2027], 1_800_000); // 会社員として扱う（国保・国民年金を足さない）
  assert.match(plan.income.rows[0].label, /手取りで入力/);
  // 手取り＋事業収入：事業の税は主業給与を除いた所得で概算する
  const mix = run({ ...net, income: { ...net.income, businessMonthly: 50_000 } }).plan;
  const e = estimateDeductions({ year: 2027, age: 33, incomes: { business: 600_000 }, employee: true });
  assert.equal(mix.income.total[2027], 2_880_000 + e.sources.business.net);
  assert.equal(e.coverage, 'employee');
});

test('住居費・定期払いは物価で伸ばして支出に足す', () => {
  const hh = { ...SAMPLE, expense: { livingMonthly: 150_000, housingMonthly: 80_000 },
    recurring: [{ id: 'ins', label: '自動車保険', amountAnnual: 60_000 }, { id: 'x', label: '未定', amountAnnual: null }] };
  const { plan } = run(hh);
  assert.equal(plan.expense.total[2027], 1_800_000 + 960_000 + 60_000);
  assert.equal(plan.expense.total[2028], Math.round(1_800_000 * 1.02) + Math.round(960_000 * 1.02) + Math.round(60_000 * 1.02));
  assert.ok(plan.warnings.some(w => /定期払い「未定」の金額が入っていない/.test(w)));
});

test('置き場所と meta：okane-store / household。書いた側と時刻を付ける', () => {
  assert.equal(STORE_NAME, 'okane-store');
  assert.equal(HOUSEHOLD_KEY, 'household');
  const s = stampHousehold(normalizeHousehold(SAMPLE), 'aifp', new Date('2027-01-01T00:00:00Z'));
  assert.deepEqual(s.meta, { updatedAt: '2027-01-01T00:00:00.000Z', updatedBy: 'aifp' });
  assert.throws(() => stampHousehold(SAMPLE, 'someone'));
  assert.equal(normalizeHousehold({ meta: { updatedBy: 'someone' } }).meta.updatedBy, null);
});
