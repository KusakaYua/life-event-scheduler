// 天引き概算の前提（年版）の入口。年を渡すと、その年に使う版（項目の一式）を返す。
// 式は js/deduction.js（税金・社会保険料）と js/pension.js（年金の受給開始時期）。ここは版の選び方だけ。
//
// ■ 年版の決まり（Issue #4 の方針）
//   - 前提は年版で持つ（params/2026.js、2027.js…）。年ごとに一式をコピーして、その年版の中だけで値を変える
//   - 項目の新設・廃止も年版の中で行う。計算側は、その年版に無い項目を0として扱う（例：防衛特別所得税は2027年版から）
//   - 過去の年版は凍結する（status: 'frozen'。tests/params.test.js が指紋で見張る）
//   - 年次更新は、AIが次の年版の下書き（status: 'draft'、未確定の値は review: 'unverified'）を作り、承認後に反映する
//
// ■ どの版を使うか
//   - 版のある年 → その年の版
//   - 最初の版より前の年 → 最初の版（過去の年はお金を計算しないので、念のための扱い）
//   - 最新の版より後の年 → 最新の版（制度は今のまま続くとする）。ただし決まっている先の改正は、
//     各項目の scheduled（[{ from, ...差し替える値 }] / { from, removed: true } で廃止）を from の年から当てる

import v2026 from './2026.js';
import v2027 from './2027.js';

const deepFreeze = o => {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) { Object.freeze(o); Object.values(o).forEach(deepFreeze); }
  return o;
};

// 古い順。版を足したらここに並べる
const VERSIONS = [v2026, v2027].map(deepFreeze);

export const PARAM_YEARS = VERSIONS.map(v => v.year);
export const FIRST_PARAM_YEAR = PARAM_YEARS[0];
export const LATEST_PARAM_YEAR = PARAM_YEARS[PARAM_YEARS.length - 1];

// 版の生の中身（テスト・詳細ページで版ごとに見るとき用）
export function paramVersion(year) {
  return VERSIONS.find(v => v.year === year) || null;
}

// scheduled を当てた項目を返す（year が版の年より後のときだけ）。廃止なら null
function applySchedule(item, year, versionYear) {
  if (!item.scheduled || year <= versionYear) return item;
  let out = item;
  for (const s of [...item.scheduled].sort((a, b) => a.from - b.from)) {
    if (s.from > year) break;
    if (s.removed) return null;
    const { from, ...rest } = s;
    out = { ...out, ...rest };
  }
  return out;
}

const cache = new Map();

/**
 * その年に使う前提の一式
 * @param {number} year
 * @returns {{ year:number, versionYear:number, label:string, asOf:string, status:string, items:object, kenpoStandardRate:number, prefectures:string[] }}
 */
export function paramsFor(year) {
  if (cache.has(year)) return cache.get(year);
  const v = year <= FIRST_PARAM_YEAR ? VERSIONS[0]
    : VERSIONS.find(x => x.year === year) || [...VERSIONS].reverse().find(x => x.year < year);
  const items = {};
  for (const [key, item] of Object.entries(v.items)) {
    const it = applySchedule(item, year, v.year);
    if (it) items[key] = it;
  }
  const rates = items.health?.rates || {};
  const prefectures = Object.keys(rates);
  // 都道府県を選ばないときの標準前提：47都道府県の料率の単純平均（小数第2位で四捨五入）
  const kenpoStandardRate = prefectures.length
    ? Math.round(prefectures.reduce((a, k) => a + rates[k], 0) / prefectures.length * 100) / 100 : 0;
  const out = deepFreeze({ year, versionYear: v.year, label: v.label, asOf: v.asOf, status: v.status, items, kenpoStandardRate, prefectures });
  cache.set(year, out);
  return out;
}

// 画面（詳細ページ・前提欄）で一覧にするための並び（年版の項目の順）
export function paramList(year) {
  return Object.values(paramsFor(year).items);
}
