// 概算ページの処理（ライフプランタブ）。入力はざっと（帯で選ぶ）、表は自動概算。「目安」である旨を出す。
// 前提と根拠（assumptionsCard）は、設定の「前提と出典」の先に置く（Issue #15：メタ情報はメイン画面に出さない）。
// 計算は js/lifeplan.js（ライフプラン集計の処理）と js/deduction.js（天引き概算の処理）に任せ、ここは表示と入力の受け渡しだけ。
// 内訳・出典・適用年の表示や、入力額への差し替えは詳細ページの処理（別PR・いまは「準備中」）。
// main.js から app（state・commit・ctx・today・render・openAbout）を受け取って使う。

import { buildPlan, planToCsv } from './lifeplan.js';
import {
  ASSUMPTIONS, INCOME_KINDS, SALARY_BANDS, SIDE_BANDS, LIVING_BANDS, SAVINGS_BANDS, DEFAULTS, LIFEPLAN_META,
  RETIRE_SOURCE, SCHOOL_SOURCE, DIAGNOSIS_INCOME_TO_BAND,
} from '../data/lifeplan.js';
import { paramsFor, LATEST_PARAM_YEAR } from '../data/params/index.js';
import { pensionAdjustRate, simulatePensionTiming } from './pension.js';
import { defaultLifeplan, newId } from './state.js';
import { parseYen } from './money.js';
import { h, toast, armedButton, openSheet, download, bubble } from './dom.js';

const RELATIONS = [['self', '本人'], ['spouse', '配偶者'], ['child', '子ども'], ['other', 'その他の家族']];
const relLabel = r => RELATIONS.find(([k]) => k === r)?.[1] || '';
const man = n => (n == null ? '' : Math.round(n / 10_000).toLocaleString('ja-JP')); // 表は万円
const pct = r => `${Math.round(r * 1000) / 10}%`;
const bandLabel = (bands, v) => bands.find(b => b.value === v)?.label;

let open = new Set();  // 開いている行（額面・天引き・手取り・カテゴリ）
let scrollLeft = null; // 再描画で横スクロール位置を保つ（null なら今年に合わせる）
let rerender = () => {};

function field(label, control, hint) {
  return h('label', { class: 'field' }, h('span', { class: 'field-label' }, label), control, hint ? h('span', { class: 'field-hint' }, hint) : null);
}
function bandSelect(bands, value, emptyLabel = '選ぶ') {
  return h('select', null, h('option', { value: '', selected: !value }, emptyLabel),
    bands.map(b => h('option', { value: b.value, selected: value === b.value }, b.label)));
}
function soon(label) {
  return h('button', { type: 'button', class: 'soon', onclick: () => toast(`「${label}」は準備中です`) },
    h('span', null, label), h('span', { class: 'soon-badge' }, '準備中'));
}

export function viewPlanSummary(app) {
  rerender = app.render;
  const lp = app.state.lifeplan;
  const self = lp.people.find(p => p.relation === 'self');
  const out = [];

  out.push(h('p', { class: 'plan-local' }, '入力はこの端末の中だけに保存され、外には送りません。'));

  if (!self || !self.birth) {
    out.push(bubble('生年月日と、ざっくりした金額（幅で選ぶだけ）から、先の見通しの表を作ります。税金・社会保険料は自動で概算します。'));
    out.push(setupCard(app, self));
  } else {
    const plan = buildPlan({ input: lp, ctx: app.ctx(), today: app.today, checks: app.state.checks, since: app.state.profile.startedAt || null });
    out.push(summary(plan, lp, app));
    out.push(table(plan));
    if (plan.warnings.length) out.push(h('ul', { class: 'plan-warn' }, plan.warnings.map(w => h('li', null, w))));
    out.push(inputsCard(app));
    out.push(eventsCard(app, plan));
    out.push(dataCard(app, plan));
  }
  return out;
}

// ───── はじめの入力 ─────
function setupCard(app, self) {
  const profile = app.state.profile;
  const fromDiagnosis = DIAGNOSIS_INCOME_TO_BAND[profile.income] || null;
  const name = h('input', { type: 'text', value: self?.name || '', placeholder: '例：ゆあ', autocomplete: 'off' });
  const birth = h('input', { type: 'date', value: self?.birth || '', max: app.today });
  const salary = bandSelect(SALARY_BANDS, self?.incomes?.salaryMain ?? (profile.work === 'self' ? null : fromDiagnosis), 'なし');
  const business = bandSelect(SIDE_BANDS, self?.incomes?.business ?? null, 'なし');
  const living = bandSelect(LIVING_BANDS, app.state.lifeplan.livingBand);
  const savings = bandSelect(SAVINGS_BANDS, app.state.lifeplan.savingsBand);
  return h('section', { class: 'list-card form-card' },
    h('h2', { class: 'plan-h' }, 'はじめにざっと'),
    field('あなたの呼び名', name),
    field('生年月日', birth, '年齢の行と、退職・年金の年を出すのに使います'),
    field('会社からの給与（額面・税込みの年収）', salary, profile.income ? '診断で答えた年収帯から、近い帯を入れています' : '働いていなければ「なし」'),
    field('個人事業の利益（売上−経費・年額）', business, '個人事業・フリーランスの人だけ。副業は表を作ったあと「家族と収入」から足せます'),
    field('毎月の生活費', living, '家賃・ローン・月払いの保険料も含めて。年1回の支払いは、登録した項目の金額が別に入ります'),
    field('今の貯蓄（すぐ使える預貯金）', savings),
    h('button', { type: 'button', class: 'btn-primary btn-block', onclick: () => {
      if (!birth.value) { toast('生年月日を入れてください'); return; }
      const lp = app.state.lifeplan;
      const p = self || newPerson('self');
      Object.assign(p, { name: name.value.trim(), birth: birth.value });
      p.incomes = { ...p.incomes, salaryMain: salary.value || null, business: business.value || null };
      if (!self) lp.people.unshift(p);
      lp.livingBand = living.value || null;
      lp.savingsBand = savings.value || null;
      scrollLeft = null;
      app.commit();
    } }, '表を作る'));
}

function newPerson(relation) {
  return {
    id: newId('lp-'), name: '', birth: null, relation, retireAge: null,
    incomes: { salaryMain: null, salarySide: null, business: null, sideMisc: null },
    pension: { perYear: null, startAge: null }, prefecture: null, spouseDeduction: false, dependents: 0,
  };
}

// ───── 表の上の要約 ─────
function summary(plan, lp, app) {
  const last = plan.years.at(-1);
  const msg = plan.firstShort
    ? `この前提だと、${plan.firstShort}年に貯蓄がマイナスになる見込みです。`
    : `この前提だと、${last}年まで貯蓄はマイナスになりません。`;
  const noPref = lp.people.filter(p => p.incomes?.salaryMain && !p.prefecture);
  return h('section', { class: 'card plan-summary' },
    h('div', { class: 'plan-summary-head' }, h('span', { class: 'eyebrow' }, '見通し（概算）'), h('span', { class: 'plan-badge' }, '目安')),
    h('p', null, msg),
    noPref.length ? h('p', { class: 'muted' }, '「家族と収入」で会社の健康保険の都道府県を選ぶと、保険料が近くなります。') : null,
    h('button', { type: 'button', class: 'btn-text', onclick: () => app.openAbout('plan') }, '前提と根拠を見る ›'));
}

// ───── 表 ─────
function table(plan) {
  const { years, thisYear } = plan;
  const evYears = new Set(plan.events.map(e => e.year));
  const colCls = y => [y === thisYear ? 'is-now' : '', y < thisYear ? 'is-past' : '', evYears.has(y) ? 'has-ev' : ''].filter(Boolean).join(' ');
  const money = (vals, { neg = false } = {}) => years.map(y => {
    if (y < thisYear) return h('td', { class: colCls(y) }, '');
    const v = vals[y] ?? 0;
    return h('td', { class: `${colCls(y)}${neg && v < 0 ? ' is-neg' : ''}` }, v ? man(v) : '');
  });
  const tr = (label, cells, cls = '') => h('tr', { class: cls }, h('th', { scope: 'row' }, label), cells);
  const toggle = (key, label) => h('button', { type: 'button', class: 'plan-toggle', 'aria-expanded': String(open.has(key)),
    onclick: e => { open.has(key) ? open.delete(key) : open.add(key); keepScroll(e.target); rerender(); } }, `${label} ${open.has(key) ? '▲' : '▼'}`);
  const group = (key, label, total, subRows, cls = '') => {
    const rows = [tr(subRows.length ? toggle(key, label) : label, money(total), cls)];
    if (open.has(key)) for (const r of subRows) rows.push(tr(r.label, money(r.values), 'plan-sub'));
    return rows;
  };

  const rows = [];
  rows.push(h('tr', { class: 'plan-yr' }, h('th', { scope: 'col', class: 'plan-corner' }, '年'),
    years.map(y => h('th', { scope: 'col', class: colCls(y), dataset: { year: y } }, y === thisYear ? `${y}（今年）` : String(y)))));
  for (const p of plan.people) {
    rows.push(tr(`${p.name || relLabel(p.relation)}`, years.map(y => h('td', { class: colCls(y) }, p.ages[y] != null ? `${p.ages[y]}歳` : '')), 'plan-age'));
  }
  rows.push(tr('出来事', years.map(y => h('td', { class: `${colCls(y)} plan-ev` },
    plan.events.filter(e => e.year === y).map(e => h('span', { class: 'plan-ev-chip' }, e.label)))), 'plan-evrow'));

  rows.push(...group('gross', '額面収入', plan.gross.total, plan.gross.rows));
  rows.push(...group('deduct', '天引き（概算）', plan.deduct.total, plan.deduct.rows));
  rows.push(...group('income', '手取り収入', plan.income.total, plan.income.rows, 'plan-sum'));

  rows.push(tr('生活費', money(plan.expense.living.values)));
  for (const c of plan.expense.categories) rows.push(...group(c.key, c.label, c.values, c.items));
  rows.push(tr('支出合計', money(plan.expense.total), 'plan-sum'));
  rows.push(tr('年間収支', money(plan.net, { neg: true })));
  rows.push(tr('貯蓄残高', money(plan.balance, { neg: true }), 'plan-sum plan-bal'));

  const scroller = h('div', { class: 'plan-scroll', tabindex: '0', 'aria-label': 'ライフプラン表（横にスクロールできます）',
    onscroll: e => { scrollLeft = e.target.scrollLeft; } },
    h('table', { class: 'plan-table' }, h('caption', { class: 'visually-hidden' }, 'ライフプラン表（単位：万円）'), h('tbody', null, rows)));
  // 描画のあと、今年の列が左端（見出し列のすぐ右）に来るように合わせる。開閉で描き直したときは位置を保つ
  requestAnimationFrame(() => {
    if (scrollLeft != null) { scroller.scrollLeft = scrollLeft; return; }
    const now = scroller.querySelector('th.is-now');
    const head = scroller.querySelector('th.plan-corner');
    if (now && head) scroller.scrollLeft = now.offsetLeft - head.offsetWidth;
  });
  return h('section', { class: 'list-card plan-card' },
    h('div', { class: 'list-head' }, h('h2', null, 'ライフプラン表（概算）'),
      h('span', { class: 'list-head-sub' }, `単位：万円 ・ 今年は残り${plan.remainMonths}か月分`)),
    scroller,
    h('p', { class: 'list-note' }, '横にスクロールすると先の年が見られます。▼で中身を開けます。色の付いた列は出来事のある年です。'));
}

function keepScroll(el) {
  const sc = el.closest('.plan-scroll');
  if (sc) scrollLeft = sc.scrollLeft;
}

// ───── 入力（家族と収入・生活費・貯蓄） ─────
function personSub(p) {
  if (p.relation === 'child') return p.birth?.replaceAll('-', '/') || '';
  const incomes = INCOME_KINDS.filter(k => p.incomes?.[k.key]).map(k => `${k.label} ${bandLabel(k.bands, p.incomes[k.key])}`);
  if (p.pension?.perYear) incomes.push(`年金 年${man(p.pension.perYear)}万円（65歳時点）・${p.pension.startAge ?? DEFAULTS.pensionStartAge}歳から`);
  return [p.birth?.replaceAll('-', '/'), incomes.length ? incomes.join('・') : '収入なし'].filter(Boolean).join(' ・ ');
}

function inputsCard(app) {
  const lp = app.state.lifeplan;
  const living = bandSelect(LIVING_BANDS, lp.livingBand);
  const savings = bandSelect(SAVINGS_BANDS, lp.savingsBand);
  living.addEventListener('change', () => { lp.livingBand = living.value || null; app.commit(); });
  savings.addEventListener('change', () => { lp.savingsBand = savings.value || null; app.commit(); });
  const people = [...lp.people].sort((a, b) => RELATIONS.findIndex(([k]) => k === a.relation) - RELATIONS.findIndex(([k]) => k === b.relation));
  return h('section', { class: 'list-card' },
    h('div', { class: 'list-head' }, h('h2', null, '家族と収入')),
    people.map(p => h('button', { type: 'button', class: 'row row-btn', onclick: () => openPerson(app, p) },
      h('div', { class: 'row-main' },
        h('div', { class: 'row-title' }, `${p.name || '名前未入力'}（${relLabel(p.relation)}）`),
        h('div', { class: 'row-sub' }, personSub(p))),
      h('span', { class: 'row-chev', 'aria-hidden': 'true' }, '›'))),
    h('div', { class: 'form-card' },
      h('button', { type: 'button', class: 'btn-ghost btn-block', onclick: () => openPerson(app, null) }, '＋ 家族を足す'),
      field('毎月の生活費', living, '家賃・ローン・月払いの保険料も含めて'),
      field('今の貯蓄', savings)));
}

// 受給開始年齢の増減を1行で（例：70歳から → 42%増）
const rateText = rate => (rate === 0 ? '増減なし' : `${Math.round(Math.abs(rate) * 1000) / 10}%${rate < 0 ? '減' : '増'}`);

// 受給開始年齢ごとの比較表（65歳時点の見込額から）。額面・税や保険料を引く前
function pensionTimingTable({ base65, birth, year, current }) {
  const sim = simulatePensionTiming({ base65, birth, year });
  if (!sim.rows.length) return h('p', { class: 'muted' }, 'この年の前提には繰上げ・繰下げの率がないので、比べられません。');
  return h('div', { class: 'plan-scroll' }, h('table', { class: 'plan-timing' },
    h('thead', null, h('tr', null, ['開始年齢', '増減', '年額', `${sim.baseAge}歳開始と総額が並ぶ年齢`].map(t => h('th', { scope: 'col' }, t)))),
    h('tbody', null, sim.rows.map(r => h('tr', { class: r.startAge === current ? 'is-now' : '' },
      h('td', null, `${r.startAge}歳`), h('td', null, rateText(r.rate)), h('td', null, `${man(r.perYear)}万円`),
      h('td', null, r.startAge === sim.baseAge ? '―' : r.breakEvenAge == null ? '100歳までに並ばない'
        : `${r.breakEvenAge}歳${r.startAge > sim.baseAge ? 'から多くなる' : 'から少なくなる'}`))))));
}

function openPerson(app, existing) {
  const lp = app.state.lifeplan;
  const thisYear = Number(app.today.slice(0, 4));
  const P = paramsFor(thisYear);
  const p = existing || newPerson('child');
  const name = h('input', { type: 'text', value: p.name || '', autocomplete: 'off' });
  const birth = h('input', { type: 'date', value: p.birth || '' });
  const rel = h('select', { disabled: p.relation === 'self' },
    RELATIONS.filter(([k]) => k !== 'self' || p.relation === 'self').map(([k, l]) => h('option', { value: k, selected: p.relation === k }, l)));
  const incomeSel = Object.fromEntries(INCOME_KINDS.map(k => [k.key, bandSelect(k.bands, p.incomes?.[k.key], 'なし')]));
  const retire = h('input', { type: 'number', inputmode: 'numeric', min: 40, max: 90, value: p.retireAge ?? DEFAULTS.retireAge });
  const pension = h('input', { type: 'text', inputmode: 'numeric', placeholder: '例：180', value: p.pension?.perYear ? String(Math.round(p.pension.perYear / 10_000)) : '' });
  const timing = P.items.pensionTiming;
  const pStart = h('input', { type: 'number', inputmode: 'numeric', min: timing?.earliestAge ?? 60, max: timing?.latestAge ?? 75, value: p.pension?.startAge ?? DEFAULTS.pensionStartAge });
  const pref = h('select', null, h('option', { value: '', selected: !p.prefecture }, `選ばない（標準前提 ${P.kenpoStandardRate}%）`),
    P.prefectures.map(x => h('option', { value: x, selected: p.prefecture === x }, x)));
  // 受給開始年齢の増減率と比較表（入力に合わせて書き換える）
  const pRate = h('span', { class: 'field-hint' });
  const pTable = h('div');
  const syncPension = () => {
    const base65 = parseYen(pension.value);
    const start = Number(pStart.value);
    const by = birth.value ? Number(birth.value.slice(0, 4)) : null;
    const yr = by != null ? by + start : thisYear;
    const adj = Number.isInteger(start) ? pensionAdjustRate({ startAge: start, birth: birth.value || null, year: yr }) : null;
    pRate.textContent = !adj ? '' : `${adj.startAge}歳から受け取ると${rateText(adj.rate)}`
      + (base65 ? `（年${man(Math.round(base65 * 10_000 * (1 + adj.rate)))}万円）` : '')
      + (adj.startAge !== start ? `。選べるのは${timing.earliestAge}〜${timing.latestAge}歳です` : '');
    pTable.replaceChildren(base65
      ? h('details', { class: 'plan-bands' }, h('summary', null, '受け取り始める年齢ごとに比べる'),
        h('p', { class: 'muted' }, '65歳時点の見込額から計算した額面です（税・社会保険料、物価、加給年金・在職老齢年金は入れていません）。受け取った総額を1年ごとに足して、65歳開始と並ぶ年齢を出しています。'),
        pensionTimingTable({ base65: base65 * 10_000, birth: birth.value || null, year: thisYear, current: adj?.startAge }))
      : h('span'));
  };
  for (const el of [pension, pStart, birth]) el.addEventListener('input', syncPension);
  syncPension();
  const spouse = h('input', { type: 'checkbox', checked: !!p.spouseDeduction });
  const deps = h('input', { type: 'number', inputmode: 'numeric', min: 0, max: 9, value: p.dependents || 0 });

  const adult = h('div', { class: 'form-card plan-adult' },
    h('h3', { class: 'plan-sub-h' }, '収入（ざっと）'),
    INCOME_KINDS.map(k => field(`${k.label}：${k.amountLabel}`, incomeSel[k.key],
      k.key === 'sideMisc' ? '区分は仮です。個人事業と分けて入れてください' : k.key === 'salarySide' ? '副業の給与の社会保険は概算に入れません（詳細ツールで準備中）' : null)),
    field('退職する年齢', retire, `働く収入は、この年齢になる年から0にします。既定は${DEFAULTS.retireAge}歳（会社の65歳までの雇用確保措置にあわせた目安）`),
    field('年金の見込額（65歳時点・年額・額面・万円）', pension, 'ねんきん定期便・ねんきんネットの65歳から受け取る場合の見込額。すでに受け取っている人は、開始年齢を65歳にして今の受取額を入れてください。わからなければ空欄（0円で計算します）'),
    field('年金を受け取り始める年齢', pStart, timing
      ? `既定は${timing.baseAge}歳。${timing.earliestAge}〜${timing.latestAge}歳で選べ、早めると1か月${pct(timing.earlyRatePerMonth)}減、遅らせると1か月${pct(timing.lateRatePerMonth)}増を自動でかけます`
      : `既定は${DEFAULTS.pensionStartAge}歳`),
    pRate, pTable,
    h('h3', { class: 'plan-sub-h' }, '天引きの計算に使うもの（任意）'),
    field('会社の健康保険の都道府県（協会けんぽ）', pref, '会社の給与がある人だけ使います'),
    h('label', { class: 'field field-check' }, spouse, h('span', null, '配偶者控除を受ける（配偶者の収入が少ない）')),
    field('扶養している人数（16歳以上）', deps, '年齢などの細かい区分は詳細ツール側で扱います'));
  const syncAdult = () => { adult.hidden = rel.value === 'child'; };
  rel.addEventListener('change', syncAdult);
  syncAdult();
  const dlg = openSheet(existing ? `${relLabel(p.relation)}を直す` : '家族を足す', [
    field('呼び名', name), field('続柄', rel), field('生年月日', birth, '子どもは入学の年を自動で表に置きます'), adult,
    h('div', { class: 'sheet-actions' },
      h('button', { type: 'button', class: 'btn-primary btn-block', onclick: () => {
        if (!birth.value) { toast('生年月日を入れてください'); return; }
        const num = (el, lo, hi) => { const n = Number(el.value); return Number.isInteger(n) && n >= lo && n <= hi ? n : null; };
        const penMan = pension.value.trim() === '' ? null : parseYen(pension.value);
        if (pension.value.trim() !== '' && penMan == null) { toast('年金の見込額は万円の整数で入れてください'); return; }
        const isChild = rel.value === 'child';
        const next = {
          ...newPerson(p.relation === 'self' ? 'self' : rel.value),
          id: p.id, name: name.value.trim(), birth: birth.value,
        };
        if (!isChild) Object.assign(next, {
          retireAge: num(retire, 40, 90),
          incomes: Object.fromEntries(INCOME_KINDS.map(k => [k.key, incomeSel[k.key].value || null])),
          pension: { perYear: penMan == null ? null : penMan * 10_000, startAge: num(pStart, timing?.earliestAge ?? 60, timing?.latestAge ?? 75) },
          prefecture: pref.value || null, spouseDeduction: spouse.checked, dependents: num(deps, 0, 9) ?? 0,
        });
        lp.people = existing ? lp.people.map(x => (x.id === p.id ? next : x)) : [...lp.people, next];
        dlg.close(); app.commit();
      } }, '保存'),
      existing && p.relation !== 'self' ? armedButton('この人を消す', () => {
        lp.people = lp.people.filter(x => x.id !== p.id);
        lp.events = lp.events.map(e => (e.personId === p.id ? { ...e, personId: null } : e));
        dlg.close(); app.commit();
      }) : null),
  ]);
}

// ───── 出来事（利用者が足す） ─────
function eventsCard(app, plan) {
  const lp = app.state.lifeplan;
  const autoCount = plan.events.filter(e => e.auto).length;
  return h('section', { class: 'list-card' },
    h('div', { class: 'list-head' }, h('h2', null, '出来事と費用'), h('span', { class: 'list-head-sub' }, `自動で置いたもの${autoCount}件`)),
    h('p', { class: 'list-note' }, '入学・退職・年金開始は生年月日から自動で表に置きます。車の買い替え・旅行・リフォームなどは、ここに足すと費用が支出に入ります（今の値段で入れると、物価上昇率で増やして計算します）。'),
    [...lp.events].sort((a, b) => a.year - b.year).map(e => h('button', { type: 'button', class: 'row row-btn', onclick: () => openEvent(app, e) },
      h('div', { class: 'row-main' }, h('div', { class: 'row-title' }, `${e.year}年 ${e.label}`),
        h('div', { class: 'row-sub' }, e.amount ? `${man(e.amount)}万円（今の値段）` : '費用なし')),
      h('span', { class: 'row-chev', 'aria-hidden': 'true' }, '›'))),
    h('div', { class: 'form-card' }, h('button', { type: 'button', class: 'btn-ghost btn-block', onclick: () => openEvent(app, null) }, '＋ 出来事を足す')));
}

function openEvent(app, existing) {
  const lp = app.state.lifeplan;
  const thisYear = Number(app.today.slice(0, 4));
  const year = h('input', { type: 'number', inputmode: 'numeric', min: thisYear, max: thisYear + 80, value: existing?.year ?? thisYear + 1 });
  const label = h('input', { type: 'text', value: existing?.label || '', placeholder: '例：車の買い替え', autocomplete: 'off' });
  const amount = h('input', { type: 'text', inputmode: 'numeric', placeholder: '例：250', value: existing?.amount ? String(Math.round(existing.amount / 10_000)) : '' });
  const dlg = openSheet(existing ? '出来事を直す' : '出来事を足す', [
    field('年', year), field('出来事', label), field('費用（万円・今の値段）', amount, '費用がなければ空欄'),
    h('div', { class: 'sheet-actions' },
      h('button', { type: 'button', class: 'btn-primary btn-block', onclick: () => {
        const y = Number(year.value);
        if (!Number.isInteger(y) || y < thisYear || y > thisYear + 80) { toast(`年は${thisYear}〜${thisYear + 80}で入れてください`); return; }
        if (!label.value.trim()) { toast('出来事の名前を入れてください'); return; }
        const m = amount.value.trim() === '' ? null : parseYen(amount.value);
        if (amount.value.trim() !== '' && m == null) { toast('費用は万円の整数で入れてください'); return; }
        const next = { id: existing?.id || newId('ev-'), year: y, label: label.value.trim(), amount: m == null ? null : m * 10_000, personId: existing?.personId ?? null };
        lp.events = existing ? lp.events.map(e => (e.id === existing.id ? next : e)) : [...lp.events, next];
        dlg.close(); app.commit();
      } }, '保存'),
      existing ? armedButton('この出来事を消す', () => { lp.events = lp.events.filter(e => e.id !== existing.id); dlg.close(); app.commit(); }) : null),
  ]);
}

// ───── 書き出し・全削除 ─────
function dataCard(app, plan) {
  return h('section', { class: 'list-card' },
    h('div', { class: 'list-head' }, h('h2', null, 'この表のデータ')),
    h('p', { class: 'list-note' }, '入力はこの端末のブラウザの中だけにあります。表は CSV（Excel・Googleスプレッドシートで開ける形）で書き出せます。アプリ全体のバックアップは設定から。'),
    h('div', { class: 'btn-pair' },
      h('button', { type: 'button', class: 'btn-ghost', onclick: () => {
        download('﻿' + planToCsv(plan), `lifeplan-${app.today}.csv`, 'text/csv');
      } }, 'CSVで書き出す'),
      armedButton('入力を全部消す', () => {
        app.state.lifeplan = defaultLifeplan();
        open = new Set(); scrollLeft = null;
        app.commit(); toast('ライフプランの入力を消しました');
      }, 'btn-ghost btn-danger-text')));
}

// ───── 前提と根拠（設定の「前提と出典」から開く。出典・適用年の一覧は詳細ページ） ─────
const estimateRules = P => {
  const { ages, nationalPension, pensionTiming: tm } = P.items;
  const latest = paramsFor(LATEST_PARAM_YEAR);
  return [
  `税金・社会保険料は、年ごとの前提（年版）で計算しています。${LATEST_PARAM_YEAR}年より先の年は、${latest.label}${latest.status === 'draft' ? '（下書き・未確定の値を含む）' : ''}の制度のまま続くとし、決まっている改正（基礎控除の令和10年分以後・厚生年金の標準報酬の上限・復興特別所得税の期間など）だけ反映しています。`,
  `社会保険料は主業の給与だけにかけます（協会けんぽ・厚生年金・雇用保険の本人負担）。都道府県を選ばないときは、協会けんぽの47都道府県の料率の単純平均（${P.kenpoStandardRate}%）で計算します。`,
  '所得税・住民税は、給与・個人事業・副業を合算して計算し、収入源ごとの所得の割合で分けて表示しています。',
  '住民税は同じ年の天引きとして概算しています。実際は前年の所得をもとに翌年に課税されます。',
  `主業の給与がない人は、国民健康保険（標準前提）と国民年金（${P.year}年は月${(nationalPension?.monthly ?? 0).toLocaleString('ja-JP')}円・${ages?.nationalPension?.from}〜${ages?.nationalPension?.to}歳）を自動で概算し、支出に入れています。国保は自治体で違うため、控えめ（高め）に置いた値です。`,
  tm ? `年金は65歳時点の見込額（額面）で入れ、受け取り始める年齢から増減率を自動でかけます（早めると1か月${pct(tm.earlyRatePerMonth)}減、遅らせると1か月${pct(tm.lateRatePerMonth)}増。${tm.earliestAge}〜${tm.latestAge}歳）。税・社会保険料はまとめて「税・社会保険料（概算）」として引いています。将来想定の概算です。`
    : '年金は額面で入れ、税・社会保険料はまとめて「税・社会保険料（概算）」として引いています。将来想定の概算です。',
  '65歳以上の介護保険料（年金から天引きされる第1号保険料）は、市区町村と所得で大きく違うため、この概算には入れていません。65歳以上の年の天引きは実際より小さめに出ます。',
  '教育費は入っていません。子どもの入学の年は自動で表に出しますが、費用は出来事として足してください。',
  '個人事業・副業は利益（売上−経費）で入れます。個人事業と「副業（雑所得・仮）」の区分は仮です。',
  ];
};

function bandList(title, bands) {
  return h('div', null, h('p', { class: 'plan-band-h' }, title),
    h('ul', { class: 'plan-band-list' }, bands.map(b => h('li', null, `${b.label} → ${man(b.rep)}万円`))));
}

export function assumptionsCard(app) {
  const P = paramsFor(Number(app.today.slice(0, 4)));
  return h('section', { class: 'list-card plan-assume' },
    h('div', { class: 'list-head' }, h('h2', null, '前提と根拠'), h('span', { class: 'list-head-sub' }, `${LIFEPLAN_META.asOf}時点`)),
    h('dl', { class: 'assume-list' }, ASSUMPTIONS.map(a => [
      h('dt', null, `${a.label} ${pct(a.rate)}`),
      h('dd', null,
        h('p', null, a.basis),
        h('p', { class: 'muted' }, `使うところ：${a.appliesTo}`),
        a.sources.map(s => h('a', { href: s.url, target: '_blank', rel: 'noopener noreferrer', class: 'muted' }, s.label))),
    ])),
    h('div', { class: 'form-card' },
      h('h3', { class: 'plan-sub-h' }, `税金・社会保険料の概算（今年は${P.label}・${P.asOf}時点）`),
      h('ul', { class: 'plan-rules' }, estimateRules(P).map(r => h('li', null, r))),
      h('details', { class: 'plan-bands' }, h('summary', null, '帯（幅）の代表値'),
        h('p', { class: 'muted' }, '幅で選んだ金額は、次の代表値で計算しています。'),
        bandList('主業の給与（額面）', SALARY_BANDS),
        bandList('副業の給与・個人事業と副業の利益', SIDE_BANDS),
        bandList('毎月の生活費', LIVING_BANDS),
        bandList('今の貯蓄', SAVINGS_BANDS)),
      h('p', { class: 'muted' }, '計算のしかた：年齢は12月31日時点。今年を0年目として、今の値段・今の額を毎年の率で増やします。退職する年からは働く収入0円、年金は受け取り始める年から。今年は残りの月数ぶんだけ数え、今年の支払いはチェックしていないものだけ入れます（使い始める前に期限が過ぎたものは、払い済みで今の貯蓄に入っているものとします）。月が決まっていない毎年の支払いは、今年分だけ入ります。金額の入っていない支払いは0円とみなさず、表に入れません。住民税・予定納税・国保・国民年金前納として登録した金額は、概算と二重にならないよう表では使いません。'),
      h('p', { class: 'muted' }, '入学の年：', h('a', { href: SCHOOL_SOURCE.url, target: '_blank', rel: 'noopener noreferrer' }, SCHOOL_SOURCE.label), '。退職年齢の目安：', h('a', { href: RETIRE_SOURCE.url, target: '_blank', rel: 'noopener noreferrer' }, RETIRE_SOURCE.label), '。'),
      h('p', { class: 'muted' }, '目安であり、将来の金額を約束するものではありません。投資助言・保険の募集は行いません。'),
      soon('詳細ページ：天引きの内訳・出典・適用年を見る、実際の額に差し替える'),
      soon('副業給与の社会保険・住民税の納め方・複数の勤め先（詳細ツール）'),
      soon('前提を変える・複数パターン（詳細シナリオ）')));
}
