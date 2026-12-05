// 支払いリストの生成と通知日の計算（数式側）。
// 年度で変わる値は data/templates.js に置き、ここは「どう展開するか」だけを持つ。
// DOM に触れない純関数だけにしているのは、Node のテストで検算できるようにするため。

import { TEMPLATES, NOTIFY_PRESETS, CUSTOM_PRESETS } from '../data/templates.js';
import { addDays, clampDay, daysInMonth, parseIso, toIso } from './dates.js';

// 利用者が選べる周期（年）。免許の3年/5年、保険の長期契約などに対応する
export const EVERY_OPTIONS = [1, 2, 3, 5, 10];

// 診断の答え（profile）がテンプレートの条件にすべて一致するか
export function matches(when, profile) {
  return Object.entries(when || {}).every(([k, v]) =>
    Array.isArray(v) ? v.includes(profile[k]) : profile[k] === v);
}

// every 年ごとの項目が、その年に該当するか。base は「該当する年」のどれか1つ。
// 負の剰余（base より前の年）でも正しく判定するため ((x % n) + n) % n にしている
export function occursInYear(every, base, year) {
  if (!every || every <= 1) return true;
  return (((year - base) % every) + every) % every === 0;
}

// year 以降で最初に該当する年（ICS の開始年に使う。過去の予定を作らないため）
export function firstYearOnOrAfter(every, base, year) {
  if (!every || every <= 1) return year;
  if (base >= year) return base;
  return base + Math.ceil((year - base) / every) * every;
}

function occurrence(fields) {
  return {
    amount: null, tip: null, tag: null, source: null, applicableOnly: false, label: null,
    ...fields,
  };
}

function expandTemplate(t, s, year, thisYear, profile) {
  const sch = t.schedule;
  const base = {
    itemId: t.id, origin: 'template',
    title: t.title, todo: s.todo ?? t.todo, tip: t.tip, kind: t.kind,
    tag: t.tag || NOTIFY_PRESETS[t.kind].label,
    notifyDaysBefore: t.notifyDaysBefore || NOTIFY_PRESETS[t.kind].daysBefore,
    amount: s.amount ?? null, source: t.source, applicableOnly: !!t.applicableOnly,
    scheduleType: sch.type,
  };

  if (sch.type === 'fixed') {
    return sch.dates.map((dt, idx) => occurrence({
      ...base, key: `${t.id}@${year}#${idx}`, label: dt.label || null,
      title: dt.label ? `${t.title}（${dt.label}）` : t.title,
      y: year, m: dt.m, d: dt.d,
    }));
  }

  if (sch.type === 'user') {
    const every = s.every ?? sch.every ?? 1;
    const baseYear = s.baseYear ?? thisYear;
    if (!occursInYear(every, baseYear, year)) return [];
    const m = s.month ?? null;
    // 月が未設定の項目は「日付を決めてください」枠に出す。毎年の画面に重複させないため今年だけ
    if (m == null && year !== thisYear) return [];
    return [occurrence({ ...base, key: `${t.id}@${year}#0`, y: year, m, d: m == null ? null : (s.day ?? null), every, baseYear })];
  }

  if (sch.type === 'event') {
    const evDate = profile.eventDates?.[sch.event];
    if (!evDate || !parseIso(evDate)) {
      if (year !== thisYear) return [];
      return [occurrence({ ...base, key: `${t.id}@undated`, y: year, m: null, d: null, needsEventDate: sch.event })];
    }
    const p = parseIso(addDays(evDate, sch.offsetDays));
    if (p.y !== year) return [];
    return [occurrence({ ...base, key: `${t.id}@${evDate}`, y: p.y, m: p.m, d: p.d })];
  }
  return [];
}

function expandCustom(c, year) {
  const freq = c.freq || 'yearly';
  if (freq === 'once' && c.year !== year) return [];
  if (freq === 'biennial' && !occursInYear(2, c.year, year)) return [];
  const preset = CUSTOM_PRESETS[c.preset] || CUSTOM_PRESETS.standard;
  return [occurrence({
    itemId: c.id, origin: 'custom', key: `${c.id}@${year}#0`,
    title: c.title, todo: c.todo || '', kind: 'custom', tag: '自分',
    notifyDaysBefore: preset.daysBefore, amount: c.amount ?? null,
    y: year, m: c.month, d: c.day ?? null, scheduleType: 'custom',
  })];
}

// 日付の比較用キー。日が未定（その月のどこか）は、並べるときは月初、期限判定は月末として扱う。
// 通知は早めに倒し、期限切れ判定は遅めに倒す＝どちらも利用者に不利にならない側に丸める
export function startIso(o) {
  return o.m ? toIso(o.y, o.m, clampDay(o.y, o.m, o.d ?? 1)) : null;
}
export function dueIso(o) {
  return o.m ? toIso(o.y, o.m, clampDay(o.y, o.m, o.d ?? daysInMonth(o.y, o.m))) : null;
}

/**
 * その年の支払いリスト（日付順。日付未定は末尾）
 * @param {number} year 表示する年
 * @param {{profile, settings, customs, thisYear, templates?}} ctx
 */
export function occurrencesForYear(year, ctx) {
  const out = [];
  for (const t of ctx.templates || TEMPLATES) {
    if (!matches(t.when, ctx.profile)) continue;
    const s = ctx.settings[t.id] || {};
    if (s.hidden) continue;
    out.push(...expandTemplate(t, s, year, ctx.thisYear, ctx.profile));
  }
  for (const c of ctx.customs || []) out.push(...expandCustom(c, year));
  return out.sort((a, b) => {
    const sa = startIso(a), sb = startIso(b);
    if (sa && sb) return sa < sb ? -1 : sa > sb ? 1 : 0;
    return sa ? -1 : sb ? 1 : 0;
  });
}

// 診断の答えで有効になるテンプレート（診断直後の「○件作りました」に使う）
export function activeTemplates(profile, templates = TEMPLATES) {
  return templates.filter(t => matches(t.when, profile));
}

// 次に払う（やる）もの：未チェックで、期限が今日以降のうち最も早いもの
export function nextUp(ctx, checks, today) {
  const y = Number(today.slice(0, 4));
  const list = [...occurrencesForYear(y, ctx), ...occurrencesForYear(y + 1, ctx)];
  return list.find(o => o.m && !checks[o.key] && dueIso(o) >= today) || null;
}

// 期限を過ぎてもチェックされていないもの。
// since（使い始めた日）より前に期限が来たものは数えない：初回の診断直後に「今年すでに過ぎた支払い」が
// 全部「期限超過」と出て、払い済みのものまで責められる形になるのを防ぐため
export function isOverdue(o, checks, today, since = null) {
  if (!o.m || checks[o.key]) return false;
  const due = dueIso(o);
  return due < today && (!since || due >= since);
}
export function overdue(occs, checks, today, since = null) {
  return occs.filter(o => isOverdue(o, checks, today, since));
}

// 月ごとの集計（棒グラフ用）。金額は入力済みのものだけ合計する（未入力を0円と推測しない）
export function monthSummary(occs, checks) {
  const months = Array.from({ length: 12 }, (_, i) => ({ month: i + 1, count: 0, unchecked: 0, amount: 0, amountCount: 0 }));
  for (const o of occs) {
    if (!o.m) continue;
    const row = months[o.m - 1];
    row.count++;
    if (!checks[o.key]) row.unchecked++;
    if (Number.isInteger(o.amount)) { row.amount += o.amount; row.amountCount++; }
  }
  return months;
}

// 通知予定日。チェック済みは止める。今日より前の通知日は出さない
export function noticeDates(o) {
  const start = startIso(o);
  if (!start) return [];
  return [...o.notifyDaysBefore].sort((a, b) => b - a).map(n => ({ date: addDays(start, -n), daysBefore: n }));
}
export function pendingNotices(occs, checks, today) {
  const out = [];
  for (const o of occs) {
    if (!o.m || checks[o.key]) continue;
    for (const n of noticeDates(o)) if (n.date >= today) out.push({ ...n, key: o.key, title: o.title });
  }
  return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}
