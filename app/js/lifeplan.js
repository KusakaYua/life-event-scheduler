// ライフプラン集計の処理（年ごとの収入・天引き・支出・残高を表の形にまとめる）。
// 見通しの前提は data/lifeplan.js、税・社会保険料の計算は js/deduction.js（天引き概算の処理）に任せる。
// DOM に触れない純関数だけにしている（Node のテストで検算できるように）。
//
// ■ 集計の決まり（概算ページの前提欄にも同じことを出す）
//   年齢       ：その年の12月31日時点の満年齢（＝年 − 生まれ年）
//   経過年数 t ：今年を0とした年数。今の値段・今の額で入れた額は ×(1+率)^t で増やす
//   働く収入   ：給与の額面・個人事業と副業の利益 × (1+賃金上昇率)^t。退職年齢になる年からは0
//               額は帯の代表値か、円の実額（incomesYen。共通形式 spec/common-format.md から js/household.js が渡す）
//   給与の手取りモード：salaryNet の人は、主業給与を手取りとしてそのまま使う（天引きを通さない。会社員として国保・国民年金はかけない）。
//               副業・個人事業の税は、主業給与を除いた所得で概算する（手取りから額面は一意に戻せないため）
//   年金       ：受給開始年齢になる年から、65歳時点の見込額（額面）×(1+繰上げ・繰下げの増減率)×(1+年金額の伸び)^t
//               増減率は js/pension.js（受給開始年齢から自動計算。範囲の外の年齢は端の年齢にそろえる）
//   天引き     ：人・年ごとに js/deduction.js で計算（税・社会保険料の制度は今のまま。物価で控除額は増やさない）
//   手取り     ：額面 − 天引き
//   支出       ：生活費（月額の代表値か実額×12）×(1+物価上昇率)^t ＋ 国保・国民年金（概算）＋ 年1回の支払い・イベント費用 ×(1+物価上昇率)^t
//               共通形式から来たときは、住居費（月額×12）と定期払い（年額）も ×(1+物価上昇率)^t で足す
//               住民税・予定納税・国保・国民年金前納の登録金額は概算と重なるので使わない（data/lifeplan.js の REPLACED_BY_ESTIMATE）
//   教育費     ：入学の出来事は自動で置くが費用は0円。費用は利用者が出来事に足す（足していない子には注意を出す）
//   今年       ：残りの月数ぶんだけ数える（今月を含む）。今年の支払いはチェックしていないものだけ数える。
//               ただし使い始める前に期限が過ぎたものは払い済み（今の貯蓄に入っている）とみなす
//   月が未定の繰り返し支払い：スケジューラーと同じく今年分だけ（来年以降は月を決めると入る。注意を出す）
//   貯蓄残高   ：前年末の残高 ×(1+運用利回り) ＋ 手取り − 支出。今年の始まりの残高＝今の貯蓄
//   金額は円の整数。年ごとに四捨五入してから足す（表の数字と合計が合うように）

import {
  ASSUMPTION, INCOME_KINDS, PENSION_KIND, LIVING_BANDS, SAVINGS_BANDS, DEFAULTS, LIFEPLAN_META, SCHOOL_EVENTS, CATEGORIES,
  REPLACED_BY_ESTIMATE,
} from '../data/lifeplan.js';
import { estimateDeductions, WORK_KINDS } from './deduction.js';
import { pensionAdjustRate } from './pension.js';
import { occurrencesForYear, dueIso } from './schedule.js';
import { parseIso } from './dates.js';

// お金が出ていく型（金額未入力を知らせる対象）。手続き・締切は金額が無くてもよい
const PAYING_KINDS = new Set(['payment', 'renewal']);
const REPLACED = new Set(REPLACED_BY_ESTIMATE.map(r => r.id));
const KIND_LABEL = Object.fromEntries([...INCOME_KINDS, PENSION_KIND].map(k => [k.key, k.label]));

const rep = (bands, value) => bands.find(b => b.value === value)?.rep ?? null;
const grow = (amount, rate, t) => Math.round(amount * (1 + rate) ** t);
const nameOf = p => p.name || '名前未入力';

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

// 円の実額（0以上の整数）。それ以外（null・未入力）は null
const yenOrNull = v => (Number.isInteger(v) && v >= 0 ? v : null);
// 実額が渡されていればそれを、なければ帯の代表値を使う（undefined＝実額の欄が無い＝帯の入力）
const exactOr = (exact, fallback) => (exact !== undefined ? yenOrNull(exact) : fallback);

// 働く収入（今の額・年額）。帯の代表値か、incomesYen の実額。入っていない収入源と0円の収入源は入れない
export function workIncomes(person) {
  const out = {};
  for (const k of INCOME_KINDS) {
    const v = exactOr(person.incomesYen?.[k.key], rep(k.bands, person.incomes?.[k.key]));
    if (v) out[k.key] = v;
  }
  return out;
}
// 収入源が1つでも入力されているか（0円も「入力済み」。未入力を0円と推測した注意を出すかどうかに使う）
const incomeEntered = p => INCOME_KINDS.some(k => exactOr(p.incomesYen?.[k.key], rep(k.bands, p.incomes?.[k.key])) != null)
  || pensionOf(p) != null;

const pensionOf = p => (Number.isInteger(p.pension?.perYear) && p.pension.perYear > 0 ? p.pension.perYear : null);
const hasWork = p => Object.keys(workIncomes(p)).length > 0;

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
      const pension = p.pension?.startAge ?? DEFAULTS.pensionStartAge;
      if (hasWork(p) && inRange(by + retire)) out.push({ year: by + retire, personId: p.id, label: `退職（${retire}歳）`, auto: true });
      if (pensionOf(p) && inRange(by + pension)) out.push({ year: by + pension, personId: p.id, label: `年金受給開始（${pension}歳）`, auto: true });
    }
  }
  for (const e of input.events || []) {
    if (inRange(e.year)) out.push({ year: e.year, personId: e.personId || null, label: e.label, auto: false, id: e.id });
  }
  return out.sort((a, b) => a.year - b.year);
}

/**
 * 簡易ライフプラン表（概算）
 * @param {object} args
 * @param {object} args.input    利用者の入力（js/state.js の defaultLifeplan の形）
 *   people: [{ id, name, birth, relation:'self'|'spouse'|'child'|'other', retireAge,
 *              incomes:{ salaryMain, salarySide, business, sideMisc }（帯の値）, pension:{ perYear, startAge },
 *              prefecture, spouseDeduction, dependents }]
 *   livingBand, savingsBand, events:[{ id, year, label, amount, personId }]
 * @param {object} args.ctx      スケジューラーの ctx（profile, settings, customs, thisYear）。年1回の支払いの金額をここから流す
 * @param {string} args.today    'YYYY-MM-DD'
 * @param {object} [args.checks] スケジューラーのチェック { [occurrenceKey]: 'YYYY-MM-DD' }。今年の払い済みを外すのに使う
 * @param {string} [args.since]  使い始めた日（profile.startedAt）。これより前に期限が過ぎた今年の支払いは払い済みとみなす
 * @param {object} [args.rates]  見通しの前提（既定は data/lifeplan.js の ASSUMPTION）
 */
export function buildPlan({ input, ctx, today, checks = {}, since = null, rates = ASSUMPTION }) {
  const now = parseIso(today);
  const thisYear = now.y;
  const people = input.people || [];
  const self = people.find(p => p.relation === 'self');
  const selfBirthYear = parseIso(self?.birth)?.y;
  const lastYear = selfBirthYear ? selfBirthYear + LIFEPLAN_META.horizonAge : thisYear + 40;
  const firstYear = thisYear - LIFEPLAN_META.pastYears;
  const years = [];
  for (let y = firstYear; y <= Math.max(lastYear, thisYear); y++) years.push(y);
  const future = years.filter(y => y >= thisYear);

  const warnings = [];
  const remainMonths = 12 - now.m + 1;
  const share = y => (y === thisYear ? remainMonths / 12 : 1);
  const part = (v, y) => Math.round(v * share(y));

  // ── 人・年ごとの額面（今の額を伸ばしたもの）
  const adults = people.filter(p => p.relation !== 'child');
  const grossOf = new Map(); // personId → { [year]: { salaryMain, ..., pension } }
  for (const p of adults) {
    const by = parseIso(p.birth)?.y;
    const work = workIncomes(p);
    const pension = pensionOf(p);
    const earns = Object.keys(work).length > 0 || pension != null;
    if (by == null) { if (earns) warnings.push(`${nameOf(p)}の生年月日がないので、収入を計算していません`); continue; }
    // 収入のない大人も入れる（国保・国民年金を払うかどうかを年ごとに判定するため）
    const retire = p.retireAge ?? DEFAULTS.retireAge;
    const pStart = p.pension?.startAge ?? DEFAULTS.pensionStartAge;
    // 65歳時点の見込額に、受給開始年齢の増減率をかける（受け取り始める年の版の率）
    const adj = pensionAdjustRate({ startAge: pStart, birth: p.birth, year: by + pStart });
    const pensionAmount = pension == null ? null : Math.round(pension * (1 + adj.rate));
    if (pension != null && adj.startAge !== pStart) {
      warnings.push(`${nameOf(p)}の年金を受け取り始める年齢（${pStart}歳）は選べる範囲の外なので、増減率は${adj.startAge}歳として計算しています`);
    }
    const perYear = {};
    for (const y of future) {
      const t = y - thisYear, age = y - by, g = {};
      if (age < retire) for (const [k, v] of Object.entries(work)) g[k] = grow(v, rates.wageGrowth, t);
      if (pension != null && age >= pStart) g.pension = grow(pensionAmount, rates.pensionGrowth, t);
      perYear[y] = g;
    }
    grossOf.set(p.id, perYear);
    if (Object.keys(work).length && pension == null && by + retire <= lastYear) {
      warnings.push(`${nameOf(p)}の年金の見込額が入っていないので、退職後の収入を0円で計算しています`);
    }
  }
  if (![...grossOf.values()].some(py => Object.values(py).some(g => Object.keys(g).length)) && !adults.some(incomeEntered)) warnings.push('収入が入っていないので、収入を0円で計算しています');

  // ── 天引き概算（人・年ごと）。配偶者が主業の給与を受けている年は「会社員の配偶者」として扶養を判定する
  const partnerOf = p => (p.relation === 'self' ? adults.find(x => x.relation === 'spouse')
    : p.relation === 'spouse' ? self : null);
  const detail = {}; // personId → { [year]: estimateDeductions の結果（年額・月割り前） }
  const grossRows = [], deductRows = [], netRows = [], publicItems = [];
  for (const p of adults) {
    const perYear = grossOf.get(p.id);
    if (!perYear) continue;
    const by = parseIso(p.birth).y;
    const partner = partnerOf(p);
    detail[p.id] = {};
    const kinds = new Set();
    for (const y of future) for (const k of Object.keys(perYear[y])) kinds.add(k);
    const rows = Object.fromEntries([...kinds].map(k => [k, { gross: {}, social: {}, tax: {}, lump: {}, net: {} }]));
    const nhi = {}, np = {};
    const netSalary = p.salaryNet === true; // 主業給与は手取りで入っている（天引きを通さない）
    for (const y of future) {
      const partnerGross = partner && grossOf.get(partner.id)?.[y];
      const { salaryMain: netMain = 0, ...others } = netSalary ? perYear[y] : {};
      const est = estimateDeductions({
        year: y, age: y - by, incomes: netSalary ? others : perYear[y],
        spouse: !!p.spouseDeduction, dependents: p.dependents || 0, prefecture: p.prefecture || null,
        spouseIsEmployee: !!partnerGross?.salaryMain, employee: netSalary && netMain > 0,
      });
      detail[p.id][y] = est;
      for (const k of kinds) {
        const s = netSalary && k === 'salaryMain' ? { gross: netMain } : est.sources[k];
        const r = rows[k];
        r.gross[y] = part(s?.gross || 0, y);
        r.social[y] = part(s?.social || 0, y);
        r.tax[y] = part(s?.tax || 0, y);
        r.lump[y] = part(s?.lump || 0, y);
        r.net[y] = r.gross[y] - (k === 'pension' ? r.lump[y] : r.social[y] + r.tax[y]);
      }
      nhi[y] = part(est.publicInsurance.nhi, y);
      np[y] = part(est.publicInsurance.nationalPension, y);
    }
    const order = [...WORK_KINDS, 'pension'].filter(k => kinds.has(k));
    for (const k of order) {
      const label = `${nameOf(p)}・${KIND_LABEL[k]}${netSalary && k === 'salaryMain' ? '（手取りで入力）' : ''}`;
      const r = rows[k];
      grossRows.push({ key: `gross:${p.id}:${k}`, personId: p.id, kind: k, label, values: r.gross });
      if (k === 'pension') {
        deductRows.push({ key: `lump:${p.id}`, personId: p.id, kind: k, label: `${label}：税・社会保険料（概算）`, values: r.lump });
      } else {
        if (k === 'salaryMain' && netSalary) { netRows.push({ key: `net:${p.id}:${k}`, personId: p.id, kind: k, label, values: r.net }); continue; }
        if (k === 'salaryMain') deductRows.push({ key: `social:${p.id}`, personId: p.id, kind: k, label: `${label}：社会保険料`, values: r.social });
        deductRows.push({ key: `tax:${p.id}:${k}`, personId: p.id, kind: k, label: `${label}：所得税・住民税`, values: r.tax });
      }
      netRows.push({ key: `net:${p.id}:${k}`, personId: p.id, kind: k, label, values: r.net });
    }
    if (Object.values(nhi).some(Boolean)) publicItems.push({ key: `nhi:${p.id}`, label: `${nameOf(p)}・国民健康保険料（概算）`, values: nhi });
    if (Object.values(np).some(Boolean)) publicItems.push({ key: `np:${p.id}`, label: `${nameOf(p)}・国民年金保険料`, values: np });
  }

  // ── 支出：生活費（月額。帯の代表値か livingMonthly の実額）
  const living = exactOr(input.livingMonthly, rep(LIVING_BANDS, input.livingBand));
  if (living == null) warnings.push('毎月の生活費が入っていないので、生活費を0円で計算しています');
  const livingRow = { key: 'living', label: '生活費', values: {} };
  for (const y of future) livingRow.values[y] = living == null ? 0 : part(grow(living * 12, rates.inflation, y - thisYear), y);

  // ── 支出：国保・国民年金（概算）＋年1回の支払い（スケジューラーの登録済み項目）＋イベント費用。カテゴリごとに開閉する
  const cats = new Map([['public', { key: 'public', label: '国保・国民年金（概算）', values: {}, items: new Map() }],
    ...CATEGORIES.map(c => [c.key, { key: c.key, label: c.label, values: {}, items: new Map() }])]);
  const add = (catKey, itemKey, title, y, amount) => {
    const cat = cats.get(catKey);
    if (!cat.items.has(itemKey)) cat.items.set(itemKey, { key: itemKey, label: title, values: {} });
    const it = cat.items.get(itemKey);
    it.values[y] = (it.values[y] || 0) + amount;
    cat.values[y] = (cat.values[y] || 0) + amount;
  };
  for (const it of publicItems) for (const y of future) if (it.values[y]) add('public', it.key, it.label, y, it.values[y]);

  // 住居費（月額）・定期払い（年額）：共通形式から来たときだけ（帯の入力では生活費に含めて聞いている）
  if (input.housingMonthly !== undefined) {
    const housing = yenOrNull(input.housingMonthly);
    if (housing == null) warnings.push('住居費が入っていないので、住居費を0円で計算しています');
    else if (housing > 0) for (const y of future) add('home', 'housing', '住居費（毎月）', y, part(grow(housing * 12, rates.inflation, y - thisYear), y));
  }
  for (const r of input.recurring || []) {
    const amount = yenOrNull(r.amountAnnual);
    if (amount == null) { warnings.push(`定期払い「${r.label || '名前未入力'}」の金額が入っていないので、表に入れていません`); continue; }
    if (amount > 0) for (const y of future) add('other', `recurring:${r.id}`, r.label || '定期払い', y, part(grow(amount, rates.inflation, y - thisYear), y));
  }

  const withoutAmount = new Set(); // 金額が入っていない項目（未入力を0円と推測しない＝表には入れず、件数で知らせる）
  const replacedUsed = new Set();  // 概算に置き換えた登録項目（金額が入っていたもの）
  const undatedRepeat = new Set(); // 月が未定の繰り返し支払い（今年分だけ入る）
  // 今年の支払いを数えるか：チェック済みは払い済み。期限切れで未チェックは未払いとして数えるが、
  // 使い始める前（since より前）に期限が来たもの・使い始めた日が分からないときの期限切れは今の貯蓄に入っているとみなす
  const countThisYear = o => {
    if (checks[o.key]) return false;
    if (!o.m) return true;
    const due = dueIso(o);
    return due >= today || (!!since && due >= since);
  };
  for (const y of future) {
    for (const o of occurrencesForYear(y, { ...ctx, thisYear })) {
      if (REPLACED.has(o.itemId)) { if (Number.isInteger(o.amount)) replacedUsed.add(o.itemId); continue; }
      if (!Number.isInteger(o.amount)) {
        if (PAYING_KINDS.has(o.kind)) withoutAmount.add(o.itemId); // 手続き・締切は金額が無いのがふつうなので数えない
        continue;
      }
      if (y === thisYear && !countThisYear(o)) continue;
      if (o.m == null && o.scheduleType === 'event') continue;   // 日付未定の手続きは年が決まらない
      if (o.m == null && o.scheduleType === 'user') undatedRepeat.add(o.itemId); // 今年分しか出てこない（schedule.js が来年以降を出さない）
      add(categoryOf(o.itemId, o.origin), o.seriesId || o.itemId, o.title, y, grow(o.amount, rates.inflation, y - thisYear));
    }
    for (const e of input.events || []) {
      if (e.year === y && Number.isInteger(e.amount) && e.amount > 0) {
        add('event', `event:${e.id}`, e.label, y, grow(e.amount, rates.inflation, y - thisYear));
      }
    }
  }
  if (withoutAmount.size) warnings.push(`金額が入っていない支払いが${withoutAmount.size}件あります（表には入っていません。項目を押して金額を入れると流れます）`);
  if (replacedUsed.size) warnings.push(`住民税・予定納税・国保・国民年金前納として登録した金額（${replacedUsed.size}件）は、二重に数えないよう表では使わず、概算に置き換えています`);
  if (undatedRepeat.size) warnings.push(`月が決まっていない毎年（隔年）の支払いが${undatedRepeat.size}件あり、今年分だけ表に入っています（月を決めると来年以降も入ります）`);

  // ── 教育費の注意：入学の出来事は自動で置くが、費用は入っていない。費用を入れた出来事が1つもない子を挙げる
  const childIds = new Set(people.filter(p => p.relation === 'child').map(p => p.id));
  const entered = new Set(lifeEvents(input, future).filter(e => e.auto && childIds.has(e.personId)).map(e => e.personId));
  const noCost = [...entered].filter(id => !(input.events || []).some(e => e.personId === id && Number.isInteger(e.amount) && e.amount > 0));
  if (noCost.length) {
    const names = noCost.map(id => nameOf(people.find(p => p.id === id))).join('・');
    warnings.push(`教育費は含まれていません（${names}）。入学の年などに出来事を足して費用を入れてください`);
  }
  const categories = [...cats.values()].filter(c => c.items.size)
    .map(c => ({ ...c, items: [...c.items.values()] }));

  // ── 合計と残高
  const sumAt = (rows, y) => rows.reduce((a, r) => a + (r.values[y] || 0), 0);
  const gross = {}, deduct = {}, income = {}, expense = {}, net = {}, balance = {};
  const savings = exactOr(input.savings, rep(SAVINGS_BANDS, input.savingsBand));
  if (savings == null) warnings.push('今の貯蓄が入っていないので、0円から計算しています');
  let bal = savings ?? 0;
  for (const y of future) {
    gross[y] = sumAt(grossRows, y);
    deduct[y] = sumAt(deductRows, y);
    income[y] = sumAt(netRows, y);
    expense[y] = livingRow.values[y] + sumAt(categories, y);
    net[y] = income[y] - expense[y];
    bal = Math.round(bal * (1 + rates.savingsReturn)) + net[y];
    balance[y] = bal;
  }
  const firstShort = future.find(y => balance[y] < 0) ?? null;

  // ── 年齢
  const ages = people.map(p => ({
    id: p.id, name: p.name, relation: p.relation,
    ages: Object.fromEntries(years.map(y => [y, ageAt(p.birth, y)]).filter(([, a]) => a != null && a >= 0)),
  }));

  return {
    years, thisYear, remainMonths, people: ages,
    events: lifeEvents(input, years),
    gross: { rows: grossRows, total: gross },
    deduct: { rows: deductRows, total: deduct },
    income: { rows: netRows, total: income },   // 手取り
    expense: { living: livingRow, categories, total: expense },
    net, balance, firstShort, warnings, detail,
    rates: { ...rates },
  };
}

// 表を CSV にする（表計算ソフトで開ける形。金額は円。Excel が UTF-8 と分かるよう先頭に BOM を付けるのは呼び出し側）
export function planToCsv(plan) {
  // 文字の欄が = + - @（とタブ・改行）で始まると表計算ソフトが数式として開くので、先頭に ' を付けて文字のままにする。
  // 金額（数値）はマイナスでもそのまま
  const text = v => (typeof v === 'string' && /^[=+\-@\t\r]/.test(v) ? `'${v}` : String(v));
  const cell = v => {
    if (v == null) return '';
    const s = text(v);
    return /[",\n\r]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
  };
  const money = vals => plan.years.map(y => (y < plan.thisYear ? '' : vals[y] ?? 0));
  const rows = [['項目', ...plan.years]];
  for (const p of plan.people) rows.push([`${p.name || '名前未入力'}（年齢）`, ...plan.years.map(y => p.ages[y] ?? '')]);
  rows.push(['出来事', ...plan.years.map(y => plan.events.filter(e => e.year === y).map(e => e.label).join(' / '))]);
  for (const r of plan.gross.rows) rows.push([`額面：${r.label}`, ...money(r.values)]);
  rows.push(['額面合計', ...money(plan.gross.total)]);
  for (const r of plan.deduct.rows) rows.push([`天引き：${r.label}`, ...money(r.values)]);
  rows.push(['天引き合計（概算）', ...money(plan.deduct.total)]);
  rows.push(['手取り合計', ...money(plan.income.total)]);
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
