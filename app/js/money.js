// 金額まわり。金額はすべて「円の整数」で持つ（小数・文字列を混ぜない。将来のStripe連携でも最小通貨単位＝円の整数で扱うため）。
// このアプリは税額の計算をしない。合計は入力された整数の単純な足し算だけで、端数処理は発生しない。

// 入力欄の文字列を円の整数にする。全角数字・カンマ・「円」「¥」を許す。
// 小数や負の数は「入力ミス」とみなして null を返す（勝手に丸めない）
export function parseYen(input) {
  if (input == null) return null;
  const s = String(input)
    .replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0))
    .replace(/[,，\s円¥￥]/g, '');
  if (s === '') return null;
  if (!/^\d+$/.test(s)) return null;
  const n = Number(s);
  return Number.isSafeInteger(n) ? n : null;
}

export const formatYen = n => (Number.isInteger(n) ? `¥${n.toLocaleString('ja-JP')}` : '');

// ふるさと納税：その年（申込日の年）の記録だけを集計する
export function furusatoForYear(records, year) {
  return records.filter(r => String(r.date || '').startsWith(`${year}-`));
}
export const ONESTOP_MAX_CITIES = 5;

// 自治体名の表記ゆれ（全角・半角、空白）を同じ自治体として数えるための正規化。
// 「栃木県宇都宮市」と「宇都宮市」のような書き方の違いまでは吸収しない（別の自治体と区別できなくなるため）
export const normalizeCity = s => String(s ?? '').normalize('NFKC').replace(/\s+/g, '');

/**
 * @param {Array} records ふるさと納税の記録
 * @param {number} year 集計する年（申込日の年）
 * @param {{work?: string}} profile 診断の答え。ワンストップ特例を使える立場かの判定に使う
 */
export function furusatoSummary(records, year, profile = {}) {
  const list = furusatoForYear(records, year);
  const cities = new Set(list.map(r => normalizeCity(r.city))).size;
  // ワンストップ特例は確定申告が不要な給与所得者等で5団体以内だけ。使えない人に「未申請」を数えて見せない
  const oneStopUsable = profile.work !== 'self' && cities <= ONESTOP_MAX_CITIES;
  return {
    count: list.length,
    total: list.reduce((sum, r) => sum + (Number.isInteger(r.amount) ? r.amount : 0), 0),
    cities,
    oneStopUsable,
    oneStopPending: oneStopUsable ? list.filter(r => !r.onestop).length : null,
  };
}
