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

// b - a の日数（b が後なら正）
export function daysBetween(a, b) {
  const pa = parseIso(a), pb = parseIso(b);
  return Math.round((Date.UTC(pb.y, pb.m - 1, pb.d) - Date.UTC(pa.y, pa.m - 1, pa.d)) / 86400000);
}

export const todayIso = (now = new Date()) => toIso(now.getFullYear(), now.getMonth() + 1, now.getDate());
