// 日付ユーティリティ。
// すべて「YYYY-MM-DD 文字列」＋UTC計算で扱う。端末のタイムゾーンや夏時間で
// 日付が1日ずれる事故を避けるため（Date のローカル計算は使わない）。

export const pad2 = n => String(n).padStart(2, '0');

export const daysInMonth = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();

// 31日指定を2月に当てはめる等の溢れを、その月の末日に丸める（翌月に繰り越さない）
export const clampDay = (y, m, d) => Math.min(Math.max(1, d), daysInMonth(y, m));

export const toIso = (y, m, d) => `${y}-${pad2(m)}-${pad2(d)}`;

export function parseIso(s) {
  const r = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || '');
  if (!r) return null;
  const y = +r[1], m = +r[2], d = +r[3];
  if (m < 1 || m > 12 || d < 1 || d > daysInMonth(y, m)) return null;
  return { y, m, d };
}

export function addDays(iso, n) {
  const p = parseIso(iso);
  const t = new Date(Date.UTC(p.y, p.m - 1, p.d + n));
  return toIso(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
}

// n か月後（前）の同じ日。移った先の月に同じ日がなければ月末にする（1/31 の1か月後 → 2/28）
export function addMonths(iso, n) {
  const p = parseIso(iso);
  const t = new Date(Date.UTC(p.y, p.m - 1 + n, 1));
  const y = t.getUTCFullYear(), m = t.getUTCMonth() + 1;
  return toIso(y, m, clampDay(y, m, p.d));
}

export const weekday = iso => {
  const p = parseIso(iso);
  return new Date(Date.UTC(p.y, p.m - 1, p.d)).getUTCDay();
};

// 土日・祝日・年末年始（12/29〜1/3）に当たる期限を、次の開庁日まで繰り延べる。
// 国税（国税通則法10条2項）・地方税（地方税法20条の5第2項）とも、期限がこれらの日に当たれば翌日に延びるため。
// 祝日データの範囲外の年は、土日と年末年始だけで判定する（祝日分は延びない＝早い側に倒れる）
export function nextBusinessDay(iso, holidays = new Set()) {
  let d = iso;
  for (let i = 0; i < 20; i++) {
    const md = d.slice(5);
    const closed = weekday(d) === 0 || weekday(d) === 6 || holidays.has(d) || md >= '12-29' || md <= '01-03';
    if (!closed) return d;
    d = addDays(d, 1);
  }
  return d;
}

// b - a の日数（b が後なら正）
export function daysBetween(a, b) {
  const pa = parseIso(a), pb = parseIso(b);
  return Math.round((Date.UTC(pb.y, pb.m - 1, pb.d) - Date.UTC(pa.y, pa.m - 1, pa.d)) / 86400000);
}

export const todayIso = (now = new Date()) => toIso(now.getFullYear(), now.getMonth() + 1, now.getDate());
