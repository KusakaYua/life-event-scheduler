// 年金の受給開始時期の処理（js/pension.js）の検算。期待値は手計算（式をコメントに書く）。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pensionAdjustRate, pensionAtStart, pensionTimingRange, simulatePensionTiming } from '../app/js/pension.js';

const NEW = '1970-06-01';  // 昭和37年4月2日以後生まれ（今の制度）
const MID = '1960-06-01';  // 繰上げの経過措置（0.5%）の対象・繰下げは75歳まで
const OLD = '1950-01-01';  // 繰下げの上限が70歳

test('増減率：繰上げ1か月0.4%減・繰下げ1か月0.7%増（65歳が基準）', () => {
  assert.deepEqual(pensionAdjustRate({ startAge: 65, birth: NEW, year: 2035 }), { startAge: 65, months: 0, rate: 0 });
  assert.equal(pensionAdjustRate({ startAge: 60, birth: NEW, year: 2030 }).rate, -0.24); // 60か月×0.4%
  assert.equal(pensionAdjustRate({ startAge: 64, birth: NEW, year: 2034 }).rate, -0.048); // 12か月×0.4%
  assert.equal(pensionAdjustRate({ startAge: 70, birth: NEW, year: 2040 }).rate, 0.42);  // 60か月×0.7%
  assert.equal(pensionAdjustRate({ startAge: 75, birth: NEW, year: 2045 }).rate, 0.84);  // 120か月×0.7%
  assert.equal(pensionAdjustRate({ startAge: 66, year: 2040 }).rate, 0.084);             // 生年月日なしは今の制度
});

test('範囲：60〜75歳に収め、経過措置（繰上げ0.5%・繰下げ上限70歳）は生年月日で切り替える', () => {
  assert.deepEqual(pensionTimingRange({ birth: NEW, year: 2035 }), { baseAge: 65, earliestAge: 60, latestAge: 75 });
  assert.deepEqual(pensionTimingRange({ birth: OLD, year: 2026 }), { baseAge: 65, earliestAge: 60, latestAge: 70 });
  assert.deepEqual(pensionAdjustRate({ startAge: 58, birth: NEW, year: 2028 }), { startAge: 60, months: -60, rate: -0.24 });
  assert.deepEqual(pensionAdjustRate({ startAge: 80, birth: NEW, year: 2050 }), { startAge: 75, months: 120, rate: 0.84 });
  assert.equal(pensionAdjustRate({ startAge: 60, birth: MID, year: 2026 }).rate, -0.3);  // 60か月×0.5%
  assert.equal(pensionAdjustRate({ startAge: 60, birth: '1962-04-01', year: 2026 }).rate, -0.3);
  assert.equal(pensionAdjustRate({ startAge: 60, birth: '1962-04-02', year: 2026 }).rate, -0.24);
  assert.equal(pensionAdjustRate({ startAge: 75, birth: OLD, year: 2026 }).startAge, 70);
});

test('受給開始の年額：65歳時点の見込額 × (1 + 増減率)', () => {
  assert.equal(pensionAtStart({ base65: 1_800_000, startAge: 60, birth: NEW, year: 2030 }), 1_368_000);
  assert.equal(pensionAtStart({ base65: 1_800_000, startAge: 70, birth: NEW, year: 2040 }), 2_556_000);
  assert.equal(pensionAtStart({ base65: 1_800_000, startAge: 75, birth: NEW, year: 2045 }), 3_312_000);
  assert.equal(pensionAtStart({ base65: 0, startAge: 70, birth: NEW, year: 2040 }), 0);
});

test('シミュレーション：受給開始年齢ごとの年額と、65歳開始と総額が並ぶ年齢', () => {
  const sim = simulatePensionTiming({ base65: 1_800_000, birth: NEW, year: 2026 });
  assert.equal(sim.baseAge, 65);
  assert.deepEqual(sim.rows.map(r => r.startAge), Array.from({ length: 16 }, (_, i) => 60 + i));
  const at = s => sim.rows.find(r => r.startAge === s);
  assert.equal(at(65).breakEvenAge, null);
  // 70歳開始：(a−69)×2,556,000 ≥ (a−64)×1,800,000 → a ≥ 80.9… → 81歳から多くなる
  assert.equal(at(70).perYear, 2_556_000);
  assert.equal(at(70).breakEvenAge, 81);
  assert.equal(at(70).totals[80], 11 * 2_556_000);
  assert.equal(at(70).totals[69], 0);
  // 75歳開始：(a−74)×3,312,000 ≥ (a−64)×1,800,000 → a ≥ 85.9… → 86歳
  assert.equal(at(75).breakEvenAge, 86);
  // 60歳開始：(a−64)×1,800,000 ≥ (a−59)×1,368,000 → a ≥ 79.8… → 80歳から65歳開始より少なくなる
  assert.equal(at(60).perYear, 1_368_000);
  assert.equal(at(60).breakEvenAge, 80);
  // 経過措置の人は70歳まで
  const old = simulatePensionTiming({ base65: 1_800_000, birth: OLD, year: 2026, startAges: [60, 65, 70] });
  assert.deepEqual(old.rows.map(r => [r.startAge, r.rate]), [[60, -0.3], [65, 0], [70, 0.42]]);
  // 総額を足す年齢を短くすると並ばない
  assert.equal(simulatePensionTiming({ base65: 1_800_000, birth: NEW, year: 2026, untilAge: 80, startAges: [75] }).rows[0].breakEvenAge, null);
});
