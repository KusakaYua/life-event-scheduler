// 天引き概算の処理（税金・社会保険料）。値（料率・控除額・閾値）は data/deduction-params.js、ここは「どう計算するか」だけ。
// DOM に触れない純関数だけにしている（Node のテストで検算できるように）。ライフプラン集計（js/lifeplan.js）から1人・1年ずつ呼ぶ。
//
// ■ 計算の決まり（概算ページの前提欄・詳細ページにも同じことを出す）
//   社会保険料 ：主業の給与だけにかける（協会けんぽ・厚生年金・雇用保険）。年収÷12 を月額とみなし、本人負担分だけ
//               健康保険＝都道府県の料率（選ばなければ標準前提）、介護＝40〜64歳、厚生年金＝月額の上限65万円まで
//   国保・国民年金：主業の給与がない人は、国保（標準前提）と国民年金（20〜59歳）を払う。支出側に入れる（天引きではない）
//               ただし、会社員の配偶者で収入が扶養の目安未満なら払わない（扶養・第3号）
//               年金だけで暮らす年は、国保を年金の「税・社会保険料（概算）」に含める（年金からの天引きのイメージ）
//   所得       ：給与（主業＋副業の合計）−給与所得控除、個人事業・副業は入力した利益のまま、年金−公的年金等控除
//   所得税     ：合計所得 −（社会保険料控除＋基礎控除＋配偶者控除＋扶養控除）を千円未満切り捨て → 速算表 → ×(1+復興特別所得税) 百円未満切り捨て
//   住民税     ：合計所得 −（社会保険料控除＋43万円＋配偶者控除＋扶養控除）を千円未満切り捨て ×10%（百円未満切り捨て）＋均等割
//               同じ年の天引きとして概算する（実際は前年の所得をもとに翌年課税）。所得割がかからない人は均等割も0とする
//   按分       ：所得税・住民税は収入源ごとの「所得」の割合で分けて表示する（合計は分ける前と一致させる）
//   金額は円の整数

import {
  SALARY_DEDUCTION, BASIC_DEDUCTION, INCOME_TAX_TABLE, RECONSTRUCTION_TAX, SPOUSE_DEDUCTION, DEPENDENT_DEDUCTION,
  PENSION_DEDUCTION, RESIDENT_TAX, KENPO_RATES, KENPO_STANDARD_RATE, SOCIAL_INSURANCE, NHI_STANDARD, NATIONAL_PENSION,
  DEPENDENT_INCOME_LIMIT,
} from '../data/deduction-params.js';

const floorTo = (n, unit) => Math.floor(n / unit) * unit;
const pos = n => Math.max(0, n);

// [上限, 率, 加算額] の表から控除額を引く。inclusive=true なら上限「以下」、false なら「未満」
function byRateTable(rows, amount, inclusive) {
  const r = rows.find(([lim]) => (inclusive ? amount <= lim : amount < lim));
  return Math.floor(amount * r[1] + r[2]);
}

// 給与所得控除（収入を超えない）
export function salaryDeduction(gross) {
  if (gross <= 0) return 0;
  return Math.min(gross, byRateTable(SALARY_DEDUCTION.rows, gross, true));
}

// 公的年金等控除（収入を超えない）。年齢は12月31日時点
export function pensionDeduction(gross, age) {
  if (gross <= 0) return 0;
  return Math.min(gross, byRateTable(age >= 65 ? PENSION_DEDUCTION.over65 : PENSION_DEDUCTION.under65, gross, false));
}

// 基礎控除（所得税）。年で表を選ぶ
export function basicDeduction(totalIncome, year) {
  const t = BASIC_DEDUCTION.byYear.find(b => year >= b.from && year <= b.to) || BASIC_DEDUCTION.byYear[0];
  return t.rows.find(([lim]) => totalIncome <= lim)[1];
}

// 所得税（復興特別所得税を含む）。taxable は千円未満切り捨て済みの課税所得
export function incomeTaxOn(taxable) {
  if (taxable <= 0) return 0;
  const [, rate, minus] = INCOME_TAX_TABLE.rows.find(([lim]) => taxable < lim);
  const base = Math.floor(taxable * rate - minus);
  return floorTo(Math.floor(base * (1 + RECONSTRUCTION_TAX.rate)), 100);
}

// 配偶者控除 [所得税, 住民税]
function spouseDeduction(totalIncome) {
  const r = SPOUSE_DEDUCTION.rows.find(([lim]) => totalIncome <= lim);
  return { incomeTax: r[1], residentTax: r[2] };
}

// 協会けんぽの健康保険料率（小数）。都道府県が選ばれていなければ標準前提
export function kenpoRate(prefecture) {
  const pct = KENPO_RATES[prefecture] ?? KENPO_STANDARD_RATE;
  return Math.round(pct * 100) / 10_000; // 9.85 → 0.0985（÷100 の小数誤差を避ける）
}

// 主業の給与にかかる社会保険料（本人負担・年額）
export function employeeSocialInsurance({ gross, age, prefecture }) {
  const si = SOCIAL_INSURANCE, share = si.employeeShare.rate;
  if (gross <= 0) return { health: 0, care: 0, childSupport: 0, pension: 0, employment: 0, total: 0 };
  const health = Math.round(gross * kenpoRate(prefecture) * share);
  const care = age >= 40 && age <= 64 ? Math.round(gross * si.care.rate * share) : 0;
  const childSupport = Math.round(gross * si.childSupport.rate * share);
  const pensionBase = Math.min(gross, si.pension.monthlyCap * 12);
  const pension = Math.round(pensionBase * si.pension.rate * share);
  const employment = Math.round(gross * si.employment.rate);
  return { health, care, childSupport, pension, employment, total: health + care + childSupport + pension + employment };
}

// 国民健康保険料（標準前提・1人分・年額）
export function nhiPremium({ totalIncome, age }) {
  const n = NHI_STANDARD;
  const base = pos(totalIncome - n.basic);
  const medical = Math.min(n.cap, Math.round(base * n.incomeRate) + n.perCapita);
  const care = age >= 40 && age <= 64 ? Math.min(n.careCap, Math.round(base * n.careIncomeRate) + n.carePerCapita) : 0;
  return medical + care;
}

// 国民年金保険料（年額）。20〜59歳だけ
export function nationalPensionPremium(age) {
  return age >= 20 && age <= 59 ? NATIONAL_PENSION.monthly * 12 : 0;
}

// 合計を重みの割合で分ける（端数は大きい順に1円ずつ配って、合計を一致させる）
export function allocate(total, weights) {
  const keys = Object.keys(weights).filter(k => weights[k] > 0);
  const sum = keys.reduce((a, k) => a + weights[k], 0);
  const out = Object.fromEntries(Object.keys(weights).map(k => [k, 0]));
  if (!sum || !total) return out;
  const raw = keys.map(k => ({ k, v: (total * weights[k]) / sum }));
  for (const r of raw) out[r.k] = Math.floor(r.v);
  let rest = total - raw.reduce((a, r) => a + Math.floor(r.v), 0);
  for (const r of [...raw].sort((a, b) => (b.v % 1) - (a.v % 1))) { if (rest <= 0) break; out[r.k] += 1; rest -= 1; }
  return out;
}

export const WORK_KINDS = ['salaryMain', 'salarySide', 'business', 'sideMisc'];

/**
 * 1人・1年ぶんの天引き概算（年額。今年の月割りは呼び出し側）
 * @param {object} a
 * @param {number} a.year
 * @param {number} a.age                 12月31日時点の年齢
 * @param {object} a.incomes             { salaryMain, salarySide, business, sideMisc, pension }（円。無ければ0）
 * @param {boolean} [a.spouse]           配偶者控除を受ける
 * @param {number} [a.dependents]        扶養控除の対象人数（16歳以上）
 * @param {string|null} [a.prefecture]   協会けんぽの都道府県（主業給与の健康保険料率）
 * @param {boolean} [a.spouseIsEmployee] 配偶者が会社の社会保険に入っている（扶養に入れるかの判定）
 */
export function estimateDeductions({ year, age, incomes, spouse = false, dependents = 0, prefecture = null, spouseIsEmployee = false }) {
  const inc = Object.fromEntries([...WORK_KINDS, 'pension'].map(k => [k, pos(Math.round(incomes[k] || 0))]));
  const salaryGross = inc.salaryMain + inc.salarySide;
  const salaryIncome = salaryGross - salaryDeduction(salaryGross);
  const pensionIncome = inc.pension - pensionDeduction(inc.pension, age);
  const totalIncome = salaryIncome + inc.business + inc.sideMisc + pensionIncome;

  // 社会保険の入り方
  const otherGross = inc.salarySide + inc.business + inc.sideMisc + inc.pension;
  const coverage = inc.salaryMain > 0 ? 'employee'
    : spouseIsEmployee && otherGross < DEPENDENT_INCOME_LIMIT.amount ? 'dependent'
    : 'nhi';
  const social = employeeSocialInsurance({ gross: inc.salaryMain, age, prefecture });
  const nhi = coverage === 'nhi' ? nhiPremium({ totalIncome, age }) : 0;
  const nationalPension = coverage === 'nhi' ? nationalPensionPremium(age) : 0;
  const socialPaid = social.total + nhi + nationalPension; // 社会保険料控除

  // 所得税
  const sp = spouse ? spouseDeduction(totalIncome) : { incomeTax: 0, residentTax: 0 };
  const dep = Math.max(0, Math.floor(dependents || 0));
  const itDeductions = { social: socialPaid, basic: basicDeduction(totalIncome, year), spouse: sp.incomeTax, dependents: dep * DEPENDENT_DEDUCTION.incomeTax };
  const itTaxable = floorTo(pos(totalIncome - Object.values(itDeductions).reduce((a, b) => a + b, 0)), 1000);
  const incomeTax = incomeTaxOn(itTaxable);

  // 住民税
  const rtDeductions = { social: socialPaid, basic: RESIDENT_TAX.basic, spouse: sp.residentTax, dependents: dep * DEPENDENT_DEDUCTION.residentTax };
  const rtTaxable = floorTo(pos(totalIncome - Object.values(rtDeductions).reduce((a, b) => a + b, 0)), 1000);
  const incomeLevy = floorTo(rtTaxable * RESIDENT_TAX.rate, 100);
  const residentTax = incomeLevy > 0 ? incomeLevy + RESIDENT_TAX.perCapita : 0;

  // 収入源ごとの所得（按分の重み）。給与所得は主業・副業の額面の割合で分ける
  const salaryShare = allocate(salaryIncome, { salaryMain: inc.salaryMain, salarySide: inc.salarySide });
  const weights = { ...salaryShare, business: inc.business, sideMisc: inc.sideMisc, pension: pensionIncome };
  const itBy = allocate(incomeTax, weights);
  const rtBy = allocate(residentTax, weights);

  // 年金だけの年は国保を年金から引く（それ以外の年は支出側）
  const pensionOnly = inc.pension > 0 && WORK_KINDS.every(k => inc[k] === 0);
  const nhiInPension = pensionOnly ? nhi : 0;

  const sources = {};
  for (const k of WORK_KINDS) {
    if (!inc[k]) continue;
    const s = k === 'salaryMain' ? social.total : 0;
    const tax = itBy[k] + rtBy[k];
    sources[k] = { gross: inc[k], social: s, incomeTax: itBy[k], residentTax: rtBy[k], tax, net: inc[k] - s - tax };
  }
  if (inc.pension) {
    const lump = itBy.pension + rtBy.pension + nhiInPension; // 税・社会保険料（概算）をまとめて
    sources.pension = { gross: inc.pension, social: nhiInPension, incomeTax: itBy.pension, residentTax: rtBy.pension, tax: itBy.pension + rtBy.pension, lump, net: inc.pension - lump };
  }

  return {
    year, age, coverage, sources,
    income: { salaryGross, salaryIncome, business: inc.business, sideMisc: inc.sideMisc, pensionIncome, total: totalIncome },
    social,
    // 支出側に入れる国保・国民年金（年金から引いた国保は含めない）
    publicInsurance: { nhi: nhi - nhiInPension, nationalPension },
    incomeTax: { deductions: itDeductions, taxable: itTaxable, amount: incomeTax },
    residentTax: { deductions: rtDeductions, taxable: rtTaxable, amount: residentTax },
  };
}
