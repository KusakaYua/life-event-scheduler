// ICS（iCalendar）書き出し。
// アプリ本体と日付がずれないように、本体と同じ occurrencesForYears() の結果から作る。
// そのうえで、日付が毎年変わらない予定だけは Claude版の検証済みロジックどおり RRULE（毎年／n年ごと）で1件にまとめる。
// 毎年変わり得るもの（土日祝日で延びる期限・29〜31日の丸め・1回だけの予定・出来事からの日付）は、
// 年ごとに1件ずつ書き出す（RRULE にすると、延長やうるう年がカレンダー側で再現されないため）。

import { addDays, todayIso } from './dates.js';
import { dueIso, occurrencesForYears, startIso } from './schedule.js';

export const ICS_YEARS = 3; // 年ごとに書き出す予定の範囲（今年から3年分）。過ぎたら書き出し直す

export function icsEscape(s) {
  return String(s ?? '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
}

// UTF-8 で75オクテットを超える行を、文字の途中で切らずに折り返す（続きの行は半角スペースで始める）
export function foldLine(line) {
  const enc = new TextEncoder();
  if (enc.encode(line).length <= 75) return line;
  const parts = [];
  let cur = '', curBytes = 0;
  for (const ch of line) {
    const b = enc.encode(ch).length;
    const limit = parts.length === 0 ? 75 : 74; // 続きの行は先頭のスペース1バイト分を引く
    if (curBytes + b > limit) { parts.push(cur); cur = ''; curBytes = 0; }
    cur += ch; curBytes += b;
  }
  parts.push(cur);
  return parts.join('\r\n ');
}

// 終日予定の通知を「n日前の朝9時」に鳴らすためのトリガー。
// 終日予定の基準は当日0時なので、-P{n}D だと前日深夜0時に鳴ってしまう
export function alarmTrigger(daysBefore) {
  if (daysBefore <= 0) return 'PT9H';
  return `-P${daysBefore - 1}DT15H`;
}

// RRULE にまとめてよいか：毎年同じ月日になることが保証できるものだけ
export function isStableSeries(o) {
  return o.every != null && o.dayKnown && !o.rollable && o.d <= 28;
}

const ymd = iso => iso.replaceAll('-', '');

function summaryOf(o) {
  return o.dayKnown ? o.title : `${o.title}（${o.m}月中）`;
}
function descOf(o) {
  return [
    o.todo,
    o.rolled ? `本来の期限 ${o.nominal.m}/${o.nominal.d} が休日のため延長` : null,
    Number.isInteger(o.amount) ? `金額の目安 ${o.amount.toLocaleString('ja-JP')}円` : null,
  ].filter(Boolean).join(' / ');
}

// 書き出す予定の一覧。過去の予定（期限が今日より前）は入れない
export function icsEvents(ctx, year, today) {
  const occs = occurrencesForYears(year, ICS_YEARS, ctx).filter(o => o.m && dueIso(o) >= today);
  const events = [];
  const doneSeries = new Set();
  for (const o of occs.sort((a, b) => (startIso(a) < startIso(b) ? -1 : 1))) {
    if (isStableSeries(o)) {
      if (doneSeries.has(o.seriesId)) continue; // 最初の1件に RRULE を付けて、残りは書かない
      doneSeries.add(o.seriesId);
      events.push({ uid: o.seriesId.replace('#', '-'), o, rrule: `FREQ=YEARLY${o.every > 1 ? `;INTERVAL=${o.every}` : ''}` });
    } else {
      events.push({ uid: `${o.seriesId.replace('#', '-')}-${o.y}`, o, rrule: null });
    }
  }
  return events;
}

export function buildIcs(ctx, year, now = new Date(), today = todayIso(now)) {
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//okane-no-shitsuji//JA', 'CALSCALE:GREGORIAN', 'X-WR-CALNAME:お金の執事'];
  for (const { uid, o, rrule } of icsEvents(ctx, year, today)) {
    // 日が未定の項目は、アプリの通知と同じ基準（月初）の終日予定にする
    const start = startIso(o);
    L.push('BEGIN:VEVENT',
      `UID:${uid}@okane-no-shitsuji`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${ymd(start)}`,
      `DTEND;VALUE=DATE:${ymd(addDays(start, 1))}`);
    if (rrule) L.push(`RRULE:${rrule}`);
    L.push(`SUMMARY:${icsEscape(summaryOf(o))}`);
    const desc = descOf(o);
    if (desc) L.push(`DESCRIPTION:${icsEscape(desc)}`);
    for (const n of o.notifyDaysBefore) {
      L.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsEscape(o.title)}`, `TRIGGER:${alarmTrigger(n)}`, 'END:VALARM');
    }
    L.push('END:VEVENT');
  }
  L.push('END:VCALENDAR');
  return L.map(foldLine).join('\r\n') + '\r\n';
}
