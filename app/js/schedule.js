// 支払いリストの生成と通知日の計算（数式側）。
// 年度で変わる値は data/ に置き、ここは「どう展開するか」だけを持つ。
// DOM に触れない純関数だけにしているのは、Node のテストで検算できるようにするため。

import { TEMPLATES, NOTIFY_PRESETS, CUSTOM_PRESETS, PROCEDURE_BEFORE_DUE } from '../data/templates.js';
import { HOLIDAYS, HOLIDAY_YEARS } from '../data/holidays.js';
import { addDays, addMonths, clampDay, daysBetween, daysInMonth, nextBusinessDay, parseIso, toIso } from './dates.js';

// 祝日データがその年を含むか。含まない年は土日・年末年始だけで延長を判定するので、祝日に当たる期限が延びない
export function holidayDataCovers(year, range = HOLIDAY_YEARS) {
  return year >= range.from && year <= range.to;
}

// その年の一覧に「祝日データ範囲外」の注意を出すべきか（休日延長のある項目があり、かつ祝日データが無い年）
export function needsHolidayWarning(occs, year, range = HOLIDAY_YEARS) {
  return !holidayDataCovers(year, range) && occs.some(o => o.rollable && o.y === year);
}

// お知らせのタイミングとして選べる日数（期限の何日前。0 = 当日）。項目ごとに何個でも選べる
export const NOTIFY_OPTIONS = [60, 30, 14, 7, 3, 1, 0];
// 利用者が選んだお知らせ（item.notify）。形が合わなければ null（＝テンプレート・種類の既定を使う）。空の配列は「お知らせなし」
export function validNotify(v) {
  if (!Array.isArray(v) || !v.every(n => Number.isInteger(n) && n >= 0 && n <= 365)) return null;
  return [...new Set(v)].sort((a, b) => b - a);
}

// 利用者が選べる周期（年）。免許の3年/5年、保険の長期契約、車の買い替え（7年前後）などに対応する
export const EVERY_OPTIONS = [1, 2, 3, 4, 5, 6, 7, 8, 10];

// 「つぎの支払い」を探す年数。10年ごとの項目しかない人でも見つかるように
const NEXT_UP_YEARS = 11;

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

// year 以降で最初に該当する年
export function firstYearOnOrAfter(every, base, year) {
  if (!every || every <= 1) return year;
  if (base >= year) return base;
  return base + Math.ceil((year - base) / every) * every;
}

function occurrence(fields) {
  return {
    amount: null, tip: null, tag: null, sources: [], applicableOnly: false, contractBased: false,
    label: null, every: null, rolled: false, nominal: null, rollable: false, eventDate: null, installments: 1,
    ...fields,
    dayKnown: fields.m != null && fields.d != null,
  };
}

// 法定の期限が土日祝日・年末年始なら翌開庁日へ。延びたら元の日付を nominal に残す（画面で「3/15→3/16」と見せるため）
function placeDate(y, m, d, roll, holidays) {
  const day = clampDay(y, m, d);
  if (!roll) return { y, m, d: day, rolled: false, nominal: null };
  const p = parseIso(nextBusinessDay(toIso(y, m, day), holidays));
  const rolled = p.y !== y || p.m !== m || p.d !== day;
  return { ...p, rolled, nominal: rolled ? { y, m, d: day } : null };
}

// 車の項目は、2台以上なら項目名に台数を付ける（「定期払いの確認」で答えた台数。3は「3台以上」）
function titleOf(t, profile) {
  const n = profile?.carCount;
  if (t.when?.car !== true || !(n > 1)) return t.title;
  return `${t.title}（${n >= 3 ? '3台以上' : `${n}台`}分）`;
}

function expandTemplate(t, s, year, ctx) {
  const sch = t.schedule;
  const holidays = ctx.holidays || HOLIDAYS;
  const tTitle = titleOf(t, ctx.profile);
  const base = {
    itemId: t.id, origin: 'template',
    title: tTitle, todo: s.todo ?? t.todo, tip: t.tip, kind: t.kind,
    tag: t.tag || NOTIFY_PRESETS[t.kind].label,
    notifyDaysBefore: validNotify(s.notify) ?? t.notifyDaysBefore ?? NOTIFY_PRESETS[t.kind].daysBefore,
    notifyCustom: validNotify(s.notify) != null,
    amount: s.amount ?? null, sources: t.sources || [], applicableOnly: !!t.applicableOnly,
    contractBased: !!t.contractBased, rollable: !!t.roll, scheduleType: sch.type, review: t.review,
  };

  if (sch.type === 'fixed') {
    return sch.dates.map((dt0, idx) => {
      const dt = { ...dt0, ...(t.editable ? s.dates?.[idx] : null) }; // 自治体・勤務先で違う日付は利用者の値を優先
      const title = dt0.label ? `${tTitle}（${dt0.label}）` : tTitle;
      const seriesId = `${t.id}#${idx}`;
      const placed = dt.d == null ? { y: year, m: dt.m, d: null } : placeDate(year, dt.m, dt.d, t.roll, holidays);
      return occurrence({
        ...base, ...placed, key: `${t.id}@${year}#${idx}`, seriesId, label: dt0.label || null, title, every: 1,
        installments: sch.dates.length,
      });
    });
  }

  if (sch.type === 'user') {
    const every = s.every ?? sch.every ?? 1;
    const baseYear = s.baseYear ?? ctx.thisYear;
    if (!occursInYear(every, baseYear, year)) return [];
    const m = s.month ?? null;
    // 月が未設定の項目は「日付を決めてください」枠に出す。毎年の画面に重複させないため今年だけ
    if (m == null && year !== ctx.thisYear) return [];
    const d = m == null || s.day == null ? null : clampDay(year, m, s.day);
    return [occurrence({ ...base, key: `${t.id}@${year}#0`, seriesId: `${t.id}#0`, y: year, m, d, every, baseYear })];
  }

  if (sch.type === 'event') {
    const ev = ctx.profile.eventDates?.[sch.event];
    // キーに日付を含めない：予定日を直してもチェックが外れて再通知されないようにする
    const key = `${t.id}@${sch.event}`;
    if (!ev || !parseIso(ev)) {
      if (year !== ctx.thisYear) return [];
      return [occurrence({ ...base, key, seriesId: key, y: year, m: null, d: null, needsEventDate: sch.event })];
    }
    const dueIso = sch.offsetMonths != null ? addMonths(ev, sch.offsetMonths) : addDays(ev, sch.offsetDays);
    const p = parseIso(dueIso);
    if (p.y !== year) return [];
    // 出来事の後に期限が来る手続きは「出来事の日（発生直後）＋期限の3日前」に知らせる（SPEC 手続型）
    const gap = daysBetween(ev, dueIso);
    const notify = gap > 0 && !t.notifyDaysBefore && !base.notifyCustom
      ? [...new Set([gap, PROCEDURE_BEFORE_DUE])].filter(n => n <= gap).sort((a, b) => b - a)
      : base.notifyDaysBefore;
    return [occurrence({ ...base, key, seriesId: key, y: p.y, m: p.m, d: p.d, eventDate: ev, notifyDaysBefore: notify })];
  }
  return [];
}

function expandCustom(c, year) {
  const freq = c.freq || 'yearly';
  if (freq === 'once' && c.year !== year) return [];
  if (freq === 'biennial' && !occursInYear(2, c.year, year)) return [];
  const preset = CUSTOM_PRESETS[c.preset] || CUSTOM_PRESETS.standard;
  return [occurrence({
    itemId: c.id, origin: 'custom', key: `${c.id}@${year}#0`, seriesId: `${c.id}#0`,
    title: c.title, todo: c.todo || '', kind: 'custom', tag: '自分',
    notifyDaysBefore: validNotify(c.notify) ?? preset.daysBefore, notifyCustom: validNotify(c.notify) != null, amount: c.amount ?? null,
    y: year, m: c.month, d: c.day == null ? null : clampDay(year, c.month, c.day),
    every: freq === 'once' ? null : freq === 'biennial' ? 2 : 1, scheduleType: 'custom',
  })];
}

// 日が未定（「11月中」）の項目は、通知と並び順は月初、期限切れ判定は月末として扱う。
// 通知は早めに倒し、期限切れ判定は遅めに倒す＝どちらも利用者に不利にならない側に丸める
export function startIso(o) {
  return o.m ? toIso(o.y, o.m, o.d ?? 1) : null;
}
export function dueIso(o) {
  return o.m ? toIso(o.y, o.m, o.d ?? daysInMonth(o.y, o.m)) : null;
}

const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

// ───── 項目（state.items）─────
// 一覧に出るのは、利用者が足した項目だけ（Issue #21）。形は1つ：
//   テンプレートから選んだ項目 { id: テンプレートのID, templateId, …利用者が変えた値（amount, todo, dates, month, day, every, baseYear, notify）}
//     名前・種類・日付の決まり・出典は templateId からテンプレートをたどる（制度の更新がそのまま届くように、写さない）
//   自分で書いた項目       { id, templateId: null, title, todo, freq, month, day, year, preset, amount, notify }
//   どちらも hidden: true でスイッチ Off（一覧・お知らせから外すが、入れた値は残す）。notify はお知らせの日数（期限の何日前）
// テンプレートの項目の id をテンプレートのIDと同じにしているのは、チェック（checks）のキーを v1 から変えないため

// v1 の形（診断の答え × テンプレートの when ＋ settings ＋ customs）から項目の一覧を作る。
// 保存データの移行（state.js）と、ctx.items を渡さないテストで使う
export function legacyItems({ profile, settings = {}, customs = [], templates = TEMPLATES }) {
  return [
    // when の無い項目（v1 の後に足したもの：車の買い替えなど）は v1 の一覧に無かったので移さない
    ...templates.filter(t => t.when && matches(t.when, profile) && !settings[t.id]?.hidden).map(t => {
      const { hidden, ...s } = settings[t.id] || {};
      return { ...s, id: t.id, templateId: t.id };
    }),
    ...customs.map(c => ({ ...c, templateId: null })),
  ];
}
export const itemsOf = ctx => ctx.items ?? legacyItems(ctx);

/**
 * その年の支払いリスト（日付順。日付未定は末尾）
 * @param {number} year 表示する年
 * @param {{profile, items, thisYear, templates?, holidays?}} ctx  items が無ければ v1 の形（settings・customs）から作る
 */
export function occurrencesForYear(year, ctx) {
  const out = [];
  const byId = new Map((ctx.templates || TEMPLATES).map(t => [t.id, t]));
  for (const it of itemsOf(ctx)) {
    if (it.hidden) continue; // スイッチを Off にした項目（入れた値は残してある）
    if (!it.templateId) { out.push(...expandCustom(it, year)); continue; }
    const t = byId.get(it.templateId);
    if (t) out.push(...expandTemplate(t, it, year, ctx)); // テンプレートが廃止されていたら出さない
  }
  return out.sort((a, b) => {
    const sa = startIso(a), sb = startIso(b);
    if (sa && sb) return cmp(sa, sb) || cmp(dueIso(a), dueIso(b));
    return sa ? -1 : sb ? 1 : 0;
  });
}

// 複数年ぶん（年またぎで延びた期限が重複しないよう key で一意にする）
export function occurrencesForYears(from, count, ctx) {
  const seen = new Set();
  const out = [];
  for (let y = from; y < from + count; y++) {
    for (const o of occurrencesForYear(y, ctx)) {
      if (seen.has(o.key)) continue;
      seen.add(o.key);
      out.push(o);
    }
  }
  return out;
}

// 診断の答えで有効になるテンプレート（v1 のデータの移行に使う）
export function activeTemplates(profile, templates = TEMPLATES) {
  return templates.filter(t => t.when && matches(t.when, profile));
}

// 次に払う（やる）もの：未チェックで期限が今日以降のうち、期限が最も早いもの。
// 開始日（月初）順ではなく期限順にするのは、「12月中」の項目が12/14期限の項目より先に出ないようにするため
// 今日以降に期限が来る未チェックの項目を、期限の早い順に limit 件（ホームのタイムライン）
export function upcoming(ctx, checks, today, limit = 5) {
  const y = Number(today.slice(0, 4));
  return occurrencesForYears(y, NEXT_UP_YEARS, ctx)
    .filter(o => o.m && !checks[o.key] && dueIso(o) >= today)
    .sort((a, b) => cmp(dueIso(a), dueIso(b)) || cmp(startIso(a), startIso(b)))
    .slice(0, limit);
}

export function nextUp(ctx, checks, today) {
  return upcoming(ctx, checks, today, 1)[0] || null;
}

// 期限を過ぎてもチェックされていないもの。
// since（使い始めた日）より前に期限が来たものは数えない：初回の診断直後に「今年すでに過ぎた支払い」が
// 全部「期限超過」と出て、払い済みのものまで責められる形になるのを防ぐため。
// 該当者のみの項目も数えない（自分が対象外のものまで「超過」と出さない）
export function isOverdue(o, checks, today, since = null) {
  if (!o.m || checks[o.key] || o.applicableOnly) return false;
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

// 通知予定日。基準日は、日が決まっていれば期限日、日が未定なら月初（startIso）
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
  return out.sort((a, b) => cmp(a.date, b.date));
}

// 通知のきまりを文章にする（画面の表示と計算の基準をそろえるため、ここで一緒に作る）
export function noticeRule(o) {
  const parts = o.notifyDaysBefore.map(n => (n === 0 ? '当日' : `${n}日前`));
  if (!o.notifyDaysBefore.length) return 'お知らせしない';
  if (o.eventDate && o.kind === 'procedure' && !o.notifyCustom && daysBetween(o.eventDate, dueIso(o)) > 0 && o.notifyDaysBefore.length > 1) {
    return `出来事の日と、期限の${PROCEDURE_BEFORE_DUE}日前`;
  }
  if (!o.m) return '日付が決まると計算します';
  if (!o.dayKnown) return `${o.m}月1日の${parts.join('・')}（日が決まっていないため、月初を基準にしています）`;
  return `期限の${parts.join('・')}`;
}
