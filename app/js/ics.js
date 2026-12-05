// ICS（iCalendar）書き出し。Claude版の検証済みロジック（毎年／2年ごとの RRULE、終日予定、DTSTAMP）を土台に、
// ・通知（VALARM）を通知の型どおりに付ける
// ・75オクテットでの行折り返し（RFC 5545 3.1。日本語の長い説明で取り込み失敗するのを防ぐ）
// ・n年ごとの開始年を「今年以降で最初に該当する年」にする（過去の予定を作らない）
// を足している。

import { TEMPLATES, NOTIFY_PRESETS, CUSTOM_PRESETS } from '../data/templates.js';
import { addDays, clampDay, pad2, parseIso, toIso } from './dates.js';
import { firstYearOnOrAfter, matches } from './schedule.js';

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

const ymd = (y, m, d) => `${y}${pad2(m)}${pad2(d)}`;

// 書き出す予定の一覧（繰り返しは RRULE で1件にまとめる）
export function icsSeries(ctx, year) {
  const series = [];
  const push = (uid, title, desc, y, m, d, every, daysBefore) => {
    const day = clampDay(y, m, d ?? 1);
    series.push({ uid, title, desc, y, m, d: day, every, daysBefore });
  };
  for (const t of ctx.templates || TEMPLATES) {
    if (!matches(t.when, ctx.profile)) continue;
    const s = ctx.settings[t.id] || {};
    if (s.hidden) continue;
    const sch = t.schedule;
    const daysBefore = t.notifyDaysBefore || NOTIFY_PRESETS[t.kind].daysBefore;
    const desc = [s.todo ?? t.todo, Number.isInteger(s.amount) ? `金額の目安 ${s.amount.toLocaleString('ja-JP')}円` : null].filter(Boolean).join(' / ');
    if (sch.type === 'fixed') {
      sch.dates.forEach((dt, idx) =>
        push(`${t.id}-${idx}`, dt.label ? `${t.title}（${dt.label}）` : t.title, desc, year, dt.m, dt.d, 1, daysBefore));
    } else if (sch.type === 'user') {
      if (s.month == null) continue; // 月が決まっていない項目は書き出さない
      const every = s.every ?? sch.every ?? 1;
      const y0 = firstYearOnOrAfter(every, s.baseYear ?? ctx.thisYear, year);
      push(t.id, t.title, desc, y0, s.month, s.day ?? null, every, daysBefore);
    } else if (sch.type === 'event') {
      const ev = ctx.profile.eventDates?.[sch.event];
      if (!ev || !parseIso(ev)) continue;
      const p = parseIso(addDays(ev, sch.offsetDays));
      push(`${t.id}-${ev}`, t.title, desc, p.y, p.m, p.d, null, daysBefore);
    }
  }
  for (const c of ctx.customs || []) {
    const daysBefore = (CUSTOM_PRESETS[c.preset] || CUSTOM_PRESETS.standard).daysBefore;
    const freq = c.freq || 'yearly';
    const every = freq === 'once' ? null : freq === 'biennial' ? 2 : 1;
    const y0 = freq === 'once' ? c.year : firstYearOnOrAfter(every, c.year ?? year, year);
    push(c.id, c.title, c.todo || '', y0, c.month, c.day ?? null, every, daysBefore);
  }
  return series;
}

export function buildIcs(ctx, year, now = new Date()) {
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//okane-no-shitsuji//JA', 'CALSCALE:GREGORIAN', 'X-WR-CALNAME:お金の執事'];
  for (const s of icsSeries(ctx, year)) {
    const next = parseIso(addDays(toIso(s.y, s.m, s.d), 1));
    L.push('BEGIN:VEVENT',
      `UID:${s.uid}@okane-no-shitsuji`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${ymd(s.y, s.m, s.d)}`,
      `DTEND;VALUE=DATE:${ymd(next.y, next.m, next.d)}`);
    if (s.every) L.push(`RRULE:FREQ=YEARLY${s.every > 1 ? `;INTERVAL=${s.every}` : ''}`);
    L.push(`SUMMARY:${icsEscape(s.title)}`);
    if (s.desc) L.push(`DESCRIPTION:${icsEscape(s.desc)}`);
    for (const n of s.daysBefore) {
      L.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsEscape(s.title)}`, `TRIGGER:${alarmTrigger(n)}`, 'END:VALARM');
    }
    L.push('END:VEVENT');
  }
  L.push('END:VCALENDAR');
  return L.map(foldLine).join('\r\n') + '\r\n';
}
