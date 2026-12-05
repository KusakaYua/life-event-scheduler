// 課金の権利判定（v1は判定だけ。購入の仕組みは共通基盤で後から差し込む）。
// プランごとの上限をここに集めておくのは、料金の線引きが未決で変わる前提だから（SPEC「未決」）。

export const PLAN_LIMITS = {
  free: { customItems: 5 },          // 「ワンストップ限度」：ワンストップ特例の5自治体になぞらえた5件
  light: { customItems: Infinity },  // 月100円（準備中）
};

export function customLimit(plan) {
  return (PLAN_LIMITS[plan] || PLAN_LIMITS.free).customItems;
}

export function canAddCustom(customs, plan = 'free') {
  return customs.length < customLimit(plan);
}
