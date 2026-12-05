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
export function furusatoSummary(records, year) {
  const list = furusatoForYear(records, year);
  return {
    count: list.length,
    total: list.reduce((sum, r) => sum + (Number.isInteger(r.amount) ? r.amount : 0), 0),
    oneStopPending: list.filter(r => !r.onestop).length,
    cities: new Set(list.map(r => r.city)).size, // ワンストップ特例は5自治体まで。6以上で使えなくなる
  };
}
export const ONESTOP_MAX_CITIES = 5;
