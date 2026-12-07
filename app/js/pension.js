// 年金の受給開始時期の処理（繰上げ・繰下げの増減率と、受給開始年齢ごとの比べ方）。
// 値（増減率・年齢の範囲・経過措置）は data/params/ の年版の pensionTiming、ここは「どう計算するか」だけ。
// DOM に触れない純関数だけにしている（Node のテストで検算できるように）。
//
// ■ 計算の決まり
//   入力       ：65歳時点の見込額（年額・額面。ねんきん定期便の65歳の額）＋ 受給開始年齢（年単位）
//   増減率     ：(受給開始年齢 − 65) × 12か月 × 月あたりの率。早めれば繰上げの率で減り、遅らせれば繰下げの率で増える
//               生まれた日で率・上限が変わる（経過措置）。生年月日がなければ今の制度の率で計算する
//   範囲       ：受給開始年齢は 60〜75歳（経過措置の人は上限70歳）に収める。範囲の外は端の年齢として計算する
//   比べ方     ：受け取った総額（額面・税や保険料を引く前）を年齢ごとに足し、65歳開始と並ぶ年齢を出す
//               その年齢の年に受け取る分まで含めて比べる（1年単位）
//   年版       ：受け取り始める年の版の pensionTiming を使う。項目が無い年版なら増減なし（率0）とする
//   金額は円の整数

import { paramsFor } from '../data/params/index.js';

const timingOf = year => paramsFor(year).items.pensionTiming || null;
const round4 = n => Math.round(n * 10_000) / 10_000;

// 受け取り始められる年齢の範囲 { baseAge, earliestAge, latestAge }。項目が無ければ null
export function pensionTimingRange({ birth = null, year }) {
  const t = timingOf(year);
  if (!t) return null;
  const old = birth && t.latestOld && birth < t.latestOld.bornBefore;
  return { baseAge: t.baseAge, earliestAge: t.earliestAge, latestAge: old ? t.latestOld.age : t.latestAge };
}

/**
 * 受給開始年齢の増減率
 * @returns {{ startAge:number, months:number, rate:number }} startAge は範囲に収めた年齢、rate は小数（-0.24 = 24%減）
 */
export function pensionAdjustRate({ startAge, birth = null, year }) {
  const t = timingOf(year);
  if (!t) return { startAge, months: 0, rate: 0 };
  const r = pensionTimingRange({ birth, year });
  const age = Math.min(r.latestAge, Math.max(r.earliestAge, startAge));
  const months = (age - t.baseAge) * 12;
  const earlyRate = birth && t.earlyOld && birth < t.earlyOld.bornBefore ? t.earlyOld.ratePerMonth : t.earlyRatePerMonth;
  const rate = months < 0 ? round4(months * earlyRate) : round4(months * t.lateRatePerMonth);
  return { startAge: age, months, rate };
}

// 受給開始年齢で受け取る年額（65歳時点の見込額 × (1 + 増減率)）
export function pensionAtStart({ base65, startAge, birth = null, year }) {
  if (!base65) return 0;
  return Math.round(base65 * (1 + pensionAdjustRate({ startAge, birth, year }).rate));
}

/**
 * 受給開始年齢ごとのシミュレーション（受給開始時期を比べる表のもと）
 * @param {object} a
 * @param {number} a.base65        65歳時点の見込額（年額・額面）
 * @param {string|null} [a.birth]  生年月日 'YYYY-MM-DD'（経過措置の判定と、受け取り始める年の版を選ぶのに使う）
 * @param {number} a.year          生年月日がないときに使う版の年（今年）
 * @param {number} [a.untilAge]    何歳まで総額を足すか
 * @param {number[]} [a.startAges] 比べる受給開始年齢（既定は範囲の全部）
 * @returns {{ baseAge:number, rows: { startAge, months, rate, perYear, totals:{[age]:number}, breakEvenAge:number|null }[] }}
 *   breakEvenAge：65歳開始と総額が並ぶ（入れ替わる）年齢。繰下げならこの年齢から多くなり、繰上げならこの年齢から少なくなる
 */
export function simulatePensionTiming({ base65, birth = null, year, untilAge = 100, startAges = null }) {
  const by = birth ? Number(birth.slice(0, 4)) : null;
  const yearAt = age => (by != null ? by + age : year); // 受け取り始める年の版を使う
  const range = pensionTimingRange({ birth, year: yearAt(65) });
  if (!range) return { baseAge: null, rows: [] };
  const ages = startAges || Array.from({ length: range.latestAge - range.earliestAge + 1 }, (_, i) => range.earliestAge + i);
  const build = s => {
    const { startAge, months, rate } = pensionAdjustRate({ startAge: s, birth, year: yearAt(s) });
    const perYear = Math.round(base65 * (1 + rate));
    const totals = {};
    for (let a = range.earliestAge; a <= untilAge; a++) totals[a] = a >= startAge ? (a - startAge + 1) * perYear : 0;
    return { startAge, months, rate, perYear, totals };
  };
  const base = build(range.baseAge);
  const rows = ages.map(s => {
    const r = build(s);
    let breakEvenAge = null;
    if (r.startAge !== range.baseAge) {
      const later = r.startAge > range.baseAge;
      for (let a = Math.max(r.startAge, range.baseAge); a <= untilAge; a++) {
        if (later ? r.totals[a] >= base.totals[a] : base.totals[a] >= r.totals[a]) { breakEvenAge = a; break; }
      }
    }
    return { ...r, breakEvenAge };
  });
  return { baseAge: range.baseAge, rows };
}
