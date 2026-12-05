// 簡易ライフプラン表の計算（数式側）。前提の値は data/lifeplan.js、ここは「どう計算するか」だけ。
// DOM に触れない純関数だけにしている（Node のテストで検算できるように）。
//
// ■ 計算の決まり（画面の「計算のしかた」にも同じことを出す）
//   年齢       ：その年の12月31日時点の満年齢（＝年 − 生まれ年）
//   経過年数 t ：今年を0とした年数。今の値段で入れた額は ×(1+率)^t で増やす
//   手取り収入 ：年収帯の代表値 × 手取り率 × (1+賃金上昇率)^t。退職年齢になる年からは0（その年は収入なしで控えめに）
//   年金       ：受給開始年齢になる年から、入力した年額 × (1+年金額の伸び)^(t)
//   支出       ：生活費（月額の代表値×12）×(1+物価上昇率)^t ＋ 年1回の支払い・イベント費用 ×(1+物価上昇率)^t
//   今年       ：残りの月数ぶんだけ数える（今月を含む）。今年の支払いは今日以降に期限が来るものだけ
//   貯蓄残高   ：前年末の残高 ×(1+運用利回り) ＋ 収入 − 支出。今年の始まりの残高＝今の貯蓄
//   金額は円の整数。年ごとに四捨五入してから足す（表の数字と合計が合うように）

import { ASSUMPTION, INCOME_BANDS, LIVING_BANDS, SAVINGS_BANDS, DEFAULTS, LIFEPLAN_META, SCHOOL_EVENTS, CATEGORIES } from '../data/lifeplan.js';
import { occurrencesForYear, dueIso } from './schedule.js';
import { parseIso } from './dates.js';

// お金が出ていく型（金額未入力を知らせる対象）。手続き・締切は金額が無くてもよい
const PAYING_KINDS = new Set(['payment', 'renewal']);

const rep = (bands, value) => bands.find(b => b.value === value)?.rep ?? null;
const grow = (amount, rate, t) => Math.round(amount * (1 + rate) ** t);

// 満年齢（12月31日時点）
export function ageAt(birth, year) {
  const b = parseIso(birth);
  return b ? year - b.y : null;
}

// 小学校の入学年。1/1〜4/1生まれは6歳になる年、4/2以降生まれはその翌年（学校教育法17条＋年齢は誕生日の前日に満了）
export function elementaryEntryYear(birth) {
  const b = parseIso(birth);
  if (!b) return null;
  const early = b.m < 4 || (b.m === 4 && b.d === 1);
  return b.y + (early ? 6 : 7);
}

// テンプレート ID → カテゴリ
export function categoryOf(itemId, origin = 'template') {
  if (origin === 'custom') return 'other';
  const c = CATEGORIES.find(c => c.prefixes.some(p => itemId.startsWith(p)));
  return c ? c.key : 'other';
}

// 自動で置く出来事（年齢ごとの入学・退職・年金開始）と、利用者が足した出来事
export function lifeEvents(input, years) {
  const out = [];
  const inRange = y => y >= years[0] && y <= years[years.length - 1];
  for (const p of input.people || []) {
    if (p.relation === 'child') {
      const e = elementaryEntryYear(p.birth);
      if (e != null) for (const s of SCHOOL_EVENTS) {
        const y = e + s.afterElementary;
        if (inRange(y)) out.push({ year: y, personId: p.id, label: s.label, auto: true });
      }
    }
    if (p.relation !== 'child' && p.birth) {
      const by = parseIso(p.birth)?.y;
      const retire = p.retireAge ?? DEFAULTS.retireAge;
      const pension = p.pensionStartAge ?? DEFAULTS.pensionStartAge;
      if (p.incomeBand && inRange(by + retire)) out.push({ year: by + retire, personId: p.id, label: `退職（${retire}歳）`, auto: true });
      if (p.pensionPerYear && inRange(by + pension)) out.push({ year: by + pension, personId: p.id, label: `年金受給開始（${pension}歳）`, auto: true });
    }
  }
  for (const e of input.events || []) {
    if (inRange(e.year)) out.push({ year: e.year, personId: e.personId || null, label: e.label, auto: false, id: e.id });
  }
  return out.sort((a, b) => a.year - b.year);
}

/**
 * 簡易ライフプラン表
 * @param {object} args
 * @param {object} args.input    利用者の入力 { people:[{id,name,birth,relation:'self'|'spouse'|'child'|'other',incomeBand,retireAge,pensionPerYear,pensionStartAge}],
 *                               livingBand, savingsBand, events:[{id,year,label,amount,personId}] }
 * @param {object} args.ctx      スケジューラーの ctx（profile, settings, customs, thisYear）。年1回の支払いの金額をここから流す
 * @param {string} args.today    'YYYY-MM-DD'
 * @param {object} [args.rates]  前提（既定は data/lifeplan.js の ASSUMPTION）
 */
export function buildPlan({ input, ctx, today, rates = ASSUMPTION }) {
  const now = parseIso(today);
  const thisYear = now.y;
  const self = (input.people || []).find(p => p.relation === 'self');
  const selfBirthYear = parseIso(self?.birth)?.y;
  const lastYear = selfBirthYear ? selfBirthYear + LIFEPLAN_META.horizonAge : thisYear + 40;
  const firstYear = thisYear - LIFEPLAN_META.pastYears;
  const years = [];
  for (let y = firstYear; y <= Math.max(lastYear, thisYear); y++) years.push(y);
  const future = years.filter(y => y >= thisYear);

  const warnings = [];
  const remainMonths = 12 - now.m + 1;
  const share = y => (y === thisYear ? remainMonths / 12 : 1);

  // ── 収入（人ごと）
  const incomeRows = [];
  for (const p of input.people || []) {
    if (p.relation === 'child') continue;
    const by = parseIso(p.birth)?.y;
    const gross = rep(INCOME_BANDS, p.incomeBand);
    const retire = p.retireAge ?? DEFAULTS.retireAge;
    const pStart = p.pensionStartAge ?? DEFAULTS.pensionStartAge;
    const pension = Number.isInteger(p.pensionPerYear) && p.pensionPerYear > 0 ? p.pensionPerYear : null;
    if (gross == null && pension == null) continue;
    if (by == null) { warnings.push(`${p.name || '名前未入力の人'}の生年月日がないので、収入を計算していません`); continue; }
    const work = {}, pen = {};
    for (const y of future) {
      const t = y - thisYear, age = y - by;
      work[y] = gross != null && age < retire ? Math.round(grow(gross * rates.takeHome, rates.wageGrowth, t) * share(y)) : 0;
      pen[y] = pension != null && age >= pStart ? Math.round(grow(pension, rates.pensionGrowth, t) * share(y)) : 0;
    }
    if (gross != null) incomeRows.push({ key: `work:${p.id}`, personId: p.id, label: `${p.name || '名前未入力'}の手取り`, values: work });
    if (pension != null) incomeRows.push({ key: `pension:${p.id}`, personId: p.id, label: `${p.name || '名前未入力'}の年金`, values: pen });
    if (gross != null && pension == null && by + retire <= lastYear) {
      warnings.push(`${p.name || '名前未入力の人'}の年金の見込額が入っていないので、退職後の収入を0円で計算しています`);
    }
  }
  if (!incomeRows.length) warnings.push('収入が入っていないので、収入を0円で計算しています');

  // ── 支出：生活費
  const living = rep(LIVING_BANDS, input.livingBand);
  if (living == null) warnings.push('毎月の生活費が入っていないので、生活費を0円で計算しています');
  const livingRow = { key: 'living', label: '生活費', values: {} };
  for (const y of future) livingRow.values[y] = living == null ? 0 : Math.round(grow(living * 12, rates.inflation, y - thisYear) * share(y));

  // ── 支出：年1回の支払い（スケジューラーの登録済み項目の金額）とイベント費用。カテゴリごとに開閉する
  const cats = new Map(CATEGORIES.map(c => [c.key, { key: c.key, label: c.label, values: {}, items: new Map() }]));
  const add = (catKey, itemKey, title, y, amount) => {
    const cat = cats.get(catKey);
    if (!cat.items.has(itemKey)) cat.items.set(itemKey, { key: itemKey, label: title, values: {} });
    const it = cat.items.get(itemKey);
    it.values[y] = (it.values[y] || 0) + amount;
    cat.values[y] = (cat.values[y] || 0) + amount;
  };
  const withoutAmount = new Set(); // 金額が入っていない項目（未入力を0円と推測しない＝表には入れず、件数で知らせる）
  for (const y of future) {
    for (const o of occurrencesForYear(y, { ...ctx, thisYear })) {
      if (!Number.isInteger(o.amount)) {
        if (PAYING_KINDS.has(o.kind)) withoutAmount.add(o.itemId); // 手続き・締切は金額が無いのがふつうなので数えない
        continue;
      }
      if (y === thisYear && o.m && dueIso(o) < today) continue; // 今年の済んだ分は今の貯蓄に入っている
      if (o.m == null && o.scheduleType === 'event') continue;   // 日付未定の手続きは年が決まらない
      add(categoryOf(o.itemId, o.origin), o.seriesId || o.itemId, o.title, y, grow(o.amount, rates.inflation, y - thisYear));
    }
    for (const e of input.events || []) {
      if (e.year === y && Number.isInteger(e.amount) && e.amount > 0) {
        add('event', `event:${e.id}`, e.label, y, grow(e.amount, rates.inflation, y - thisYear));
      }
    }
  }
  if (withoutAmount.size) warnings.push(`金額が入っていない支払いが${withoutAmount.size}件あります（表には入っていません。項目を押して金額を入れると流れます）`);
  const categories = [...cats.values()].filter(c => c.items.size)
    .map(c => ({ ...c, items: [...c.items.values()] }));

  // ── 合計と残高
  const sumAt = (rows, y) => rows.reduce((a, r) => a + (r.values[y] || 0), 0);
  const income = {}, expense = {}, net = {}, balance = {};
  const savings = rep(SAVINGS_BANDS, input.savingsBand);
  if (savings == null) warnings.push('今の貯蓄が入っていないので、0円から計算しています');
  let bal = savings ?? 0;
  for (const y of future) {
    income[y] = sumAt(incomeRows, y);
    expense[y] = living == null ? 0 : livingRow.values[y];
    expense[y] += sumAt(categories, y);
    net[y] = income[y] - expense[y];
    bal = Math.round(bal * (1 + rates.savingsReturn)) + net[y];
    balance[y] = bal;
  }
  const firstShort = future.find(y => balance[y] < 0) ?? null;

  // ── 年齢
  const people = (input.people || []).map(p => ({
    id: p.id, name: p.name, relation: p.relation,
    ages: Object.fromEntries(years.map(y => [y, ageAt(p.birth, y)]).filter(([, a]) => a != null && a >= 0)),
  }));

  return {
    years, thisYear, remainMonths, people,
    events: lifeEvents(input, years),
    income: { rows: incomeRows, total: income },
    expense: { living: livingRow, categories, total: expense },
    net, balance, firstShort, warnings,
    rates: { ...rates },
  };
}

// 表を CSV にする（表計算ソフトで開ける形。金額は円。Excel が UTF-8 と分かるよう先頭に BOM を付けるのは呼び出し側）
export function planToCsv(plan) {
  const cell = v => (v == null ? '' : /[",\n]/.test(String(v)) ? `"${String(v).replaceAll('"', '""')}"` : String(v));
  const money = vals => plan.years.map(y => (y < plan.thisYear ? '' : vals[y] ?? 0));
  const rows = [['項目', ...plan.years]];
  for (const p of plan.people) rows.push([`${p.name || '名前未入力'}（年齢）`, ...plan.years.map(y => p.ages[y] ?? '')]);
  rows.push(['出来事', ...plan.years.map(y => plan.events.filter(e => e.year === y).map(e => e.label).join(' / '))]);
  for (const r of plan.income.rows) rows.push([`収入：${r.label}`, ...money(r.values)]);
  rows.push(['収入合計', ...money(plan.income.total)]);
  rows.push([`支出：${plan.expense.living.label}`, ...money(plan.expense.living.values)]);
  for (const c of plan.expense.categories) {
    rows.push([`支出：${c.label}`, ...money(c.values)]);
    for (const it of c.items) rows.push([`　${it.label}`, ...money(it.values)]);
  }
  rows.push(['支出合計', ...money(plan.expense.total)]);
  rows.push(['年間収支', ...money(plan.net)]);
  rows.push(['貯蓄残高', ...money(plan.balance)]);
  return rows.map(r => r.map(cell).join(',')).join('\r\n') + '\r\n';
}
