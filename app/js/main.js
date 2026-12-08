// 画面（ホーム／年間リスト／ライフプラン／読み物＋設定・診断）。
// 計算は schedule.js / money.js / ics.js に任せ、ここは「表示と入力の受け渡し」だけにする。

import { TEMPLATES, NOTIFY_PRESETS, CUSTOM_PRESETS, TEMPLATE_META } from '../data/templates.js';
import { QUESTIONS, PAYMENT_CHECKS, ALL_QUESTIONS } from '../data/diagnosis.js';
import {
  occurrencesForYear, activeTemplates, needsHolidayWarning, holidayDataCovers, nextUp, overdue, isOverdue, monthSummary, noticeDates, noticeRule, dueIso, EVERY_OPTIONS,
} from './schedule.js';
import { buildIcs } from './ics.js';
import { parseYen, formatYen, furusatoSummary, furusatoForYear, ONESTOP_MAX_CITIES } from './money.js';
import { canAddCustom, customLimit } from './plan.js';
import { load, save, wipe, defaultState, defaultProfile, toBackup, fromBackup, newId } from './state.js';
import { daysBetween, todayIso } from './dates.js';
import { h, toast, armedButton, openSheet, download, vest, bubble, tabIcon } from './dom.js';
import { viewPlanSummary } from './plan-summary.js';
import { sieveCard } from './sieve.js';
import { ageAt } from './lifeplan.js';
import { SALARY_BANDS, DIAGNOSIS_INCOME_TO_BAND } from '../data/lifeplan.js';

let storage;
try { storage = window.localStorage; } catch { storage = null; }
const memoryStorage = { _d: {}, getItem(k) { return this._d[k] ?? null; }, setItem(k, v) { this._d[k] = v; }, removeItem(k) { delete this._d[k]; } };
storage = storage || memoryStorage;

let state = load(storage);
const TODAY = todayIso();
const THIS_YEAR = Number(TODAY.slice(0, 4));
const THIS_MONTH = Number(TODAY.slice(5, 7));

const ui = {
  tab: state.profile.done ? 'home' : 'diagnosis',
  year: THIS_YEAR, month: THIS_MONTH,
  listTab: 'year', furuYear: THIS_YEAR,
  justGenerated: null,
  skippedChecks: new Set(), // 定期払いの確認で「あとで」にした質問（この画面を開いている間だけ）
};

const ctx = () => ({ profile: state.profile, settings: state.settings, customs: state.customs, thisYear: THIS_YEAR });
const EVENT_LABEL = { jobchange: '退職日', move: '引っ越し日' };

function commit() {
  document.getElementById('warn').hidden = save(storage, state);
  render();
}

// ───────────────── 共通部品 ─────────────────

function dateText(o, showYear = false) {
  if (!o.m) return o.needsEventDate ? `${EVENT_LABEL[o.needsEventDate]}が未定` : '日付未設定';
  const y = showYear || o.y !== ui.year ? `${o.y}/` : '';
  return o.d ? `${y}${o.m}/${o.d}` : `${y}${o.m}月中`;
}

function row(o, { showYear = false } = {}) {
  const checked = !!state.checks[o.key];
  const late = isOverdue(o, state.checks, TODAY, state.profile.startedAt);
  const sub = [
    dateText(o, showYear), o.rolled ? '休日のため延長' : null, o.tag,
    o.applicableOnly ? '該当者のみ' : null, o.contractBased ? '契約による' : null, late ? '期限超過' : null,
  ].filter(Boolean).join(' ・ ');
  const box = o.m
    ? h('input', { type: 'checkbox', class: 'check', checked, 'aria-label': `${o.title}を済みにする`,
        onchange: e => { toggleCheck(o, e.target.checked); } })
    : h('span', { class: 'check-ph', 'aria-hidden': 'true' });
  return h('div', { class: `row${checked ? ' is-done' : ''}${late ? ' is-late' : ''}`, role: 'button', tabindex: '0',
      onclick: () => openDetail(o), onkeydown: e => { if (e.key === 'Enter') openDetail(o); } },
    h('label', { class: 'check-wrap', onclick: e => e.stopPropagation() }, box),
    h('div', { class: 'row-main' }, h('div', { class: 'row-title' }, o.title), h('div', { class: 'row-sub' }, sub)),
    h('div', { class: 'row-amt' }, formatYen(o.amount)));
}

function toggleCheck(o, on) {
  if (on) state.checks[o.key] = TODAY; else delete state.checks[o.key];
  commit();
}

function yearNav(year, onChange) {
  return h('div', { class: 'year-nav' },
    h('button', { type: 'button', class: 'icon-btn', 'aria-label': '前の年', onclick: () => onChange(year - 1) }, '‹'),
    h('span', { class: 'year-nav-label' }, `${year}年`),
    h('button', { type: 'button', class: 'icon-btn', 'aria-label': '次の年', onclick: () => onChange(year + 1) }, '›'));
}

function comingSoon(label) {
  return h('button', { type: 'button', class: 'soon', onclick: () => toast(`「${label}」は準備中です`) },
    h('span', null, label), h('span', { class: 'soon-badge' }, '準備中'));
}

function field(label, control, hint) {
  return h('label', { class: 'field' }, h('span', { class: 'field-label' }, label), control, hint ? h('span', { class: 'field-hint' }, hint) : null);
}

function monthSelect(value, { allowEmpty = false } = {}) {
  return h('select', null,
    allowEmpty ? h('option', { value: '', selected: value == null }, '未設定') : null,
    Array.from({ length: 12 }, (_, i) => h('option', { value: i + 1, selected: value === i + 1 }, `${i + 1}月`)));
}

// 祝日データが無い年を表示しているときの注意（データの更新漏れに気づけるように）
const HOLIDAY_WARNING = 'この年の祝日データがまだ入っていません。期限が祝日に当たる場合の延長は反映されていないので、公式の案内で日付を確認してください';
function holidayWarning(occs, year) {
  return needsHolidayWarning(occs, year) ? h('p', { class: 'notice-late notice-holiday' }, HOLIDAY_WARNING) : null;
}

// ───────────────── ホーム ─────────────────

function viewHome() {
  const occs = occurrencesForYear(ui.year, ctx());
  const out = [];

  if (ui.justGenerated != null) {
    out.push(bubble(`診断から${ui.justGenerated}件の項目を用意しました。月や金額は、項目を押すと直せます。車や保険などの支払いは、下の「定期払いの確認」で足せます。`));
    ui.justGenerated = null;
  }
  const check = paymentCheckCard();
  if (check) out.push(check);

  const next = nextUp(ctx(), state.checks, TODAY);
  if (next) {
    const left = daysBetween(TODAY, dueIso(next));
    out.push(h('section', { class: 'card card-next', 'aria-label': 'つぎの支払い' },
      h('div', { class: 'card-next-head' }, h('span', { class: 'eyebrow' }, 'つぎの支払い'),
        h('span', { class: 'days-left' }, left === 0 ? '今日まで' : `あと${left}日`)),
      row(next, { showYear: next.y !== THIS_YEAR })));
  }

  if (ui.year === THIS_YEAR) {
    const late = overdue(occs, state.checks, TODAY, state.profile.startedAt);
    if (late.length) out.push(h('p', { class: 'notice-late' }, `期限を過ぎて未チェックの項目が${late.length}件あります`));
  }
  const hw = holidayWarning(occs, ui.year);
  if (hw) out.push(hw);

  // 月別支払いの棒グラフ＋月選択（棒そのものが月の選択を兼ねる）
  const sum = monthSummary(occs, state.checks);
  const max = Math.max(...sum.map(s => s.amount), 1);
  const yearTotal = sum.reduce((a, s) => a + s.amount, 0);
  out.push(h('section', { class: 'chart-card', 'aria-label': '月別の支払い' },
    h('div', { class: 'chart-head' },
      yearNav(ui.year, y => { ui.year = y; render(); }),
      h('span', { class: 'chart-total' }, `年間 ${formatYen(yearTotal)}`)),
    h('div', { class: 'chart', role: 'tablist' }, sum.map(s => {
      const pct = s.amount ? Math.max(6, Math.round((s.amount / max) * 100)) : 0;
      return h('button', { type: 'button', role: 'tab', class: `chart-col${s.month === ui.month ? ' is-on' : ''}`,
          'aria-selected': String(s.month === ui.month), 'aria-label': `${s.month}月 ${s.count}件 ${formatYen(s.amount)}`,
          onclick: () => { ui.month = s.month; render(); } },
        h('span', { class: 'bar-area' },
          h('span', { class: `bar${s.amount ? '' : ' is-empty'}`, style: `height:${s.amount ? pct : (s.count ? 3 : 0)}%` })),
        h('span', { class: 'chart-label' }, String(s.month)));
    })),
    h('p', { class: 'chart-note' }, '金額は入力した項目だけの合計です')));

  const inMonth = occs.filter(o => o.m === ui.month);
  const monthTotal = inMonth.reduce((a, o) => a + (Number.isInteger(o.amount) ? o.amount : 0), 0);
  out.push(h('section', { class: 'list-card', 'aria-label': `${ui.month}月の項目` },
    h('div', { class: 'list-head' }, h('h2', null, `${ui.month}月`),
      h('span', { class: 'list-head-sub' }, `${inMonth.length}件${monthTotal ? ` ・ ${formatYen(monthTotal)}` : ''}`)),
    inMonth.length ? inMonth.map(o => row(o)) : h('div', { class: 'empty' }, vest('vest vest-lg'), h('p', null, 'この月の支払いはありません'))));

  const undated = occs.filter(o => !o.m);
  if (undated.length) {
    out.push(h('section', { class: 'list-card', 'aria-label': '日付が未設定の項目' },
      h('div', { class: 'list-head' }, h('h2', null, '日付を決めてください'), h('span', { class: 'list-head-sub' }, `${undated.length}件`)),
      h('p', { class: 'list-note' }, '月を決めると、一覧と通知に入ります'),
      undated.map(o => row(o))));
  }

  out.push(h('button', { type: 'button', class: 'btn-primary btn-block', onclick: () => openCustomForm(null) }, '＋ 自分の項目を追加'));
  return out;
}

// ───────────────── 定期払いの確認（診断で聞かなかったことを、1問ずつ「支払いの確認」として聞く） ─────────────────

const unansweredChecks = () => PAYMENT_CHECKS.filter(q => !state.profile.paymentChecks?.[q.key]);

function paymentCheckCard() {
  const rest = unansweredChecks();
  const q = rest.find(x => !ui.skippedChecks.has(x.key));
  if (!q) return null;
  const p = state.profile;
  const hasFollow = !!(q.count || q.amount || q.eventKey);

  // 「ある」のときに続けて聞くこと（台数・金額・日付。どれも任意）
  let count = q.count ? (p[q.count.key] ?? q.count.options[0].value) : null;
  const countBtns = q.count ? q.count.options.map(o => h('button', { type: 'button', class: 'choice', 'aria-pressed': String(o.value === count),
    onclick: e => { count = o.value; countBtns.forEach(b => b.setAttribute('aria-pressed', String(b === e.currentTarget))); } }, o.label)) : [];
  const band = q.amount ? h('select', null, h('option', { value: '' }, 'わからない・あとで'),
    q.amount.bands.map(b => h('option', { value: b.value }, b.label))) : null;
  const yen = q.amount ? h('input', { type: 'text', inputmode: 'numeric', placeholder: '例：36000' }) : null;
  const date = q.eventKey ? h('input', { type: 'date', value: p.eventDates?.[q.eventKey] || '' }) : null;
  const follow = hasFollow ? h('div', { class: 'check-follow', hidden: true },
    q.count ? h('div', { class: 'field' }, h('span', { class: 'field-label' }, q.count.label), h('div', { class: 'choices' }, countBtns)) : null,
    q.amount ? field(q.amount.label, band, q.amount.note || '幅で選ぶと、その真ん中くらいの額を入れます。あとから項目を押して直せます') : null,
    q.amount ? field('円で入れる（任意・入れると幅より優先）', yen) : null,
    date ? field(q.eventLabel, date) : null,
    h('button', { type: 'button', class: 'btn-primary btn-block', onclick: () => {
      let amount = null;
      if (yen && yen.value.trim() !== '') {
        amount = parseYen(yen.value);
        if (amount == null) { toast('金額は円の整数で入れてください'); return; }
      } else if (band?.value) {
        const b = q.amount.bands.find(x => x.value === band.value);
        amount = b.rep * (q.amount.perUnit ? (count || 1) : 1);
      }
      answerCheck(q, true, { count, amount, date: date?.value || null });
    } }, 'これで決定')) : null;

  const options = q.optional ? [...q.options, { value: null, label: '答えない' }] : q.options;
  const buttons = options.map(opt => h('button', { type: 'button', class: 'choice', 'aria-pressed': 'false',
    onclick: e => {
      if (opt.value === true && hasFollow) {
        buttons.forEach(b => b.setAttribute('aria-pressed', String(b === e.currentTarget)));
        follow.hidden = false;
        return;
      }
      answerCheck(q, opt.value, {});
    } }, opt.label));

  return h('section', { class: 'card card-check', 'aria-label': '定期払いの確認' },
    h('div', { class: 'card-next-head' }, h('span', { class: 'eyebrow' }, '定期払いの確認'),
      h('span', { class: 'list-head-sub' }, `あと${rest.length}問`)),
    h('fieldset', { class: 'q' }, h('legend', null, q.label),
      q.note ? h('p', { class: 'muted' }, q.note) : null,
      h('div', { class: 'choices' }, buttons), follow),
    h('button', { type: 'button', class: 'btn-text', onclick: () => { ui.skippedChecks.add(q.key); render(); } }, 'あとで答える'));
}

function answerCheck(q, value, { count = null, amount = null, date = null }) {
  const p = state.profile;
  const before = new Set(activeTemplates(p).map(t => t.id));
  p[q.key] = value;
  if (q.count) p[q.count.key] = value === true ? count : null;
  if (q.eventKey) p.eventDates[q.eventKey] = value === true ? date : null;
  if (value === true && amount != null) state.settings[q.amount.templateId] = { ...state.settings[q.amount.templateId], amount };
  p.paymentChecks = { ...p.paymentChecks, [q.key]: TODAY };
  const added = activeTemplates(p).filter(t => !before.has(t.id)).length;
  commit();
  if (added) toast(`${added}件の項目を足しました`);
}

// ───────────────── 項目の詳細 ─────────────────

function openDetail(o) {
  if (o.origin === 'custom') { openCustomForm(state.customs.find(c => c.id === o.itemId)); return; }
  const t = TEMPLATES.find(x => x.id === o.itemId);
  const s = state.settings[t.id] || {};
  const sch = t.schedule;

  const todo = h('textarea', { rows: 3 }, s.todo ?? t.todo);
  const amount = h('input', { type: 'text', inputmode: 'numeric', placeholder: '例：34500', value: s.amount != null ? String(s.amount) : '' });
  const parts = [h('p', { class: 'detail-meta' },
    [o.tag, o.applicableOnly ? '該当者のみ' : null, o.contractBased ? '周期・時期は契約による' : null, dateText(o, true)].filter(Boolean).join(' ・ '))];
  if (o.rollable && !holidayDataCovers(o.y)) parts.push(h('p', { class: 'notice-late' }, HOLIDAY_WARNING));
  if (o.rolled) parts.push(h('p', { class: 'detail-meta' }, `本来の期限 ${o.nominal.m}/${o.nominal.d} が土日祝日・年末年始のため、翌開庁日に延びています`));

  if (t.tip) parts.push(bubble('お得メモ：', t.tip));
  parts.push(field('やること', todo));

  let month, day, every, base, evDate;
  // 自治体・勤務先で違う日付（固定資産税の納期など）は、通知書を見て利用者が直せる
  const fixedInputs = [];
  if (sch.type === 'fixed' && t.editable) {
    sch.dates.forEach((dt, idx) => {
      const cur = { ...dt, ...(s.dates?.[idx] || {}) };
      const m = monthSelect(cur.m);
      const d = h('input', { type: 'number', min: 1, max: 31, inputmode: 'numeric', placeholder: '未定', value: cur.d ?? '' });
      fixedInputs.push({ m, d });
      parts.push(h('div', { class: 'field-row' }, field(dt.label ? `${dt.label}の月` : '月', m), field('日', d)));
    });
    parts.push(h('p', { class: 'muted' }, '通知書や勤務先の案内で日付がわかったら直してください。'));
  }
  if (sch.type === 'user') {
    month = monthSelect(s.month ?? null, { allowEmpty: true });
    day = h('input', { type: 'number', min: 1, max: 31, inputmode: 'numeric', placeholder: '未定', value: s.day ?? '' });
    every = h('select', null, EVERY_OPTIONS.map(n => h('option', { value: n, selected: (s.every ?? sch.every) === n }, n === 1 ? '毎年' : `${n}年ごと`)));
    base = h('select', null, Array.from({ length: 10 }, (_, i) => THIS_YEAR + i).map(y => h('option', { value: y, selected: (s.baseYear ?? THIS_YEAR) === y }, `${y}年`)));
    const baseField = field('次に該当する年', base);
    const syncBase = () => { baseField.hidden = Number(every.value) === 1; };
    every.addEventListener('change', syncBase);
    syncBase();
    parts.push(h('div', { class: 'field-row' }, field('月', month), field('日', day)), field('周期', every), baseField);
  }
  if (sch.type === 'event') {
    evDate = h('input', { type: 'date', value: state.profile.eventDates?.[sch.event] || '' });
    parts.push(field(EVENT_LABEL[sch.event], evDate, '同じ予定の項目すべてに反映されます'));
  }
  // 分割で払うもの（固定資産税4期など）に年額を入れると、グラフと年間合計が回数倍になるため「1回分」と明示する
  const perInstallment = sch.type === 'fixed' && sch.dates.length > 1;
  parts.push(field(perInstallment ? '金額（1回分・円）' : '金額（円）', amount,
    perInstallment ? `年額ではなく、この回（${o.label}）の金額を入れてください。各期に同じ額が入ります` : '入れると月別のグラフに入ります'));

  const notices = o.m ? noticeDates(o).map(n => n.date.replaceAll('-', '/')).join('、') : '日付が決まると計算します';
  parts.push(h('div', { class: 'detail-box' },
    h('p', null, `通知：${noticeRule(o)}（${NOTIFY_PRESETS[t.kind].label}型）`),
    h('p', { class: 'muted' }, `この回の通知日：${notices}`),
    h('p', { class: 'muted' }, '済みにすると通知は止まります。アプリからのプッシュ通知は準備中のため、いまは「カレンダーに書き出す」で受け取れます。')));

  if (t.sources?.length) {
    parts.push(h('div', { class: 'source' },
      h('p', null, '出典'),
      h('ul', null, t.sources.map(x => h('li', null, x.url ? h('a', { href: x.url, target: '_blank', rel: 'noopener' }, x.label) : x.label))),
      h('p', null, t.review === 'unverified'
        ? `${TEMPLATE_META.asOf}時点。一部の内容が一次情報で未確認です。`
        : `${TEMPLATE_META.asOf}時点で一次情報と照合済み。制度は変わることがあります。`)));
  } else if (t.review === 'unverified') {
    parts.push(h('p', { class: 'source' }, '契約によって違うため、手元の契約書・保険証券で確認してください。'));
  }

  const dlg = openSheet(o.title, [
    ...parts,
    h('div', { class: 'sheet-actions' },
      h('button', { type: 'button', class: 'btn-primary', onclick: () => {
        const yen = amount.value.trim() === '' ? null : parseYen(amount.value);
        if (amount.value.trim() !== '' && yen == null) { toast('金額は円の整数で入れてください'); return; }
        const next = { ...s, amount: yen };
        next.todo = todo.value.trim() && todo.value.trim() !== t.todo ? todo.value.trim() : undefined;
        if (fixedInputs.length) {
          next.dates = fixedInputs.map(({ m, d }) => {
            const dd = Number(d.value);
            return { m: Number(m.value), d: dd >= 1 && dd <= 31 ? dd : null };
          });
        }
        if (sch.type === 'user') {
          next.month = month.value ? Number(month.value) : undefined;
          const d = Number(day.value);
          next.day = d >= 1 && d <= 31 ? d : undefined;
          next.every = Number(every.value);
          next.baseYear = Number(base.value);
        }
        if (sch.type === 'event') state.profile.eventDates[sch.event] = evDate.value || null;
        state.settings[t.id] = JSON.parse(JSON.stringify(next)); // undefined のキーを落とす
        dlg.close();
        commit();
      } }, '保存'),
      armedButton('この項目を使わない', () => {
        state.settings[t.id] = { ...s, hidden: true };
        dlg.close();
        commit();
        toast('一覧から外しました（設定から戻せます）');
      }, 'btn-ghost')),
  ]);
}

// ───────────────── カスタム項目 ─────────────────

function openCustomForm(existing) {
  if (!existing && !canAddCustom(state.customs, state.plan)) {
    openSheet('自分の項目は5件まで', [
      bubble(`無料版で作れる自分の項目は${customLimit(state.plan)}件までです（ワンストップ限度）。`),
      comingSoon('有料版（ライト・月100円）で無制限にする'),
    ]);
    return;
  }
  const c = existing || { freq: 'yearly', month: ui.month, day: null, year: THIS_YEAR, preset: 'standard' };
  const title = h('input', { type: 'text', maxlength: 40, placeholder: '例：クレジットカード年会費、サブスクの解約期限', value: c.title || '' });
  const todo = h('input', { type: 'text', maxlength: 80, placeholder: '例：使っていなければ解約', value: c.todo || '' });
  const freq = h('select', null, [['once', '1回だけ'], ['yearly', '毎年'], ['biennial', '2年ごと']].map(([v, l]) => h('option', { value: v, selected: c.freq === v }, l)));
  const month = monthSelect(c.month);
  const day = h('input', { type: 'number', min: 1, max: 31, inputmode: 'numeric', placeholder: '未定', value: c.day ?? '' });
  const year = h('select', null, Array.from({ length: 10 }, (_, i) => THIS_YEAR + i).map(y => h('option', { value: y, selected: c.year === y }, `${y}年`)));
  const yearField = field('年', year);
  const preset = h('select', null, Object.entries(CUSTOM_PRESETS).map(([k, p]) =>
    h('option', { value: k, selected: c.preset === k }, `${p.label}（${p.daysBefore.map(n => (n ? `${n}日前` : '当日')).join('＋')}）`)));
  const amount = h('input', { type: 'text', inputmode: 'numeric', placeholder: '例：11000', value: c.amount != null ? String(c.amount) : '' });
  const syncYear = () => {
    yearField.hidden = freq.value === 'yearly';
    yearField.querySelector('.field-label').textContent = freq.value === 'once' ? '年' : '次に該当する年';
  };
  freq.addEventListener('change', syncYear);
  syncYear();

  const dlg = openSheet(existing ? '自分の項目を編集' : '自分の項目を追加', [
    field('タイトル', title),
    field('やること', todo),
    field('頻度', freq),
    h('div', { class: 'field-row' }, field('月', month), field('日', day)),
    yearField,
    field('通知タイプ', preset),
    field('金額（円・任意）', amount),
    existing ? null : h('p', { class: 'muted' }, `無料版では${customLimit(state.plan)}件まで（いま${state.customs.length}件）`),
    h('div', { class: 'sheet-actions' },
      h('button', { type: 'button', class: 'btn-primary', onclick: () => {
        if (!title.value.trim()) { title.focus(); toast('タイトルを入れてください'); return; }
        const yen = amount.value.trim() === '' ? null : parseYen(amount.value);
        if (amount.value.trim() !== '' && yen == null) { toast('金額は円の整数で入れてください'); return; }
        const d = Number(day.value);
        const item = {
          id: c.id || newId('cu-'), title: title.value.trim(), todo: todo.value.trim(), freq: freq.value,
          month: Number(month.value), day: d >= 1 && d <= 31 ? d : null,
          year: freq.value === 'yearly' ? (c.year ?? THIS_YEAR) : Number(year.value),
          preset: preset.value, amount: yen,
        };
        if (existing) Object.assign(existing, item); else state.customs.push(item);
        dlg.close();
        commit();
      } }, '保存'),
      existing ? armedButton('削除', () => {
        state.customs = state.customs.filter(x => x.id !== existing.id);
        for (const k of Object.keys(state.checks)) if (k.startsWith(`${existing.id}@`)) delete state.checks[k];
        dlg.close();
        commit();
      }) : null),
  ]);
}

// ───────────────── 年間リスト ─────────────────

function viewList() {
  const tabs = [['year', '年間表'], ['furusato', 'ふるさと納税'], ['payments', '支払いメモ']];
  const seg = h('div', { class: 'seg', role: 'tablist' }, tabs.map(([k, l]) =>
    h('button', { type: 'button', role: 'tab', 'aria-selected': String(ui.listTab === k), class: ui.listTab === k ? 'is-on' : '',
      onclick: () => { ui.listTab = k; render(); } }, l)));
  const body = ui.listTab === 'furusato' ? viewFurusato() : ui.listTab === 'payments' ? viewPayments() : viewYearTable();
  return [seg, ...body];
}

function viewYearTable() {
  const occs = occurrencesForYear(ui.year, ctx());
  const out = [h('div', { class: 'list-toolbar' }, yearNav(ui.year, y => { ui.year = y; render(); }))];
  const hw = holidayWarning(occs, ui.year);
  if (hw) out.push(hw);
  for (let m = 1; m <= 12; m++) {
    const items = occs.filter(o => o.m === m);
    if (!items.length) continue;
    const total = items.reduce((a, o) => a + (Number.isInteger(o.amount) ? o.amount : 0), 0);
    out.push(h('section', { class: `list-card${ui.year === THIS_YEAR && m === THIS_MONTH ? ' is-current' : ''}` },
      h('div', { class: 'list-head' }, h('h2', null, `${m}月`), h('span', { class: 'list-head-sub' }, total ? formatYen(total) : '')),
      items.map(o => row(o))));
  }
  const undated = occs.filter(o => !o.m);
  if (undated.length) out.push(h('section', { class: 'list-card' }, h('div', { class: 'list-head' }, h('h2', null, '日付未設定')), undated.map(o => row(o))));
  return out;
}

function viewFurusato() {
  const y = ui.furuYear;
  const sum = furusatoSummary(state.furusato, y, state.profile);
  const list = furusatoForYear(state.furusato, y).sort((a, b) => (a.date < b.date ? 1 : -1));
  const out = [h('div', { class: 'list-toolbar' }, yearNav(y, v => { ui.furuYear = v; render(); }))];
  out.push(h('section', { class: 'card card-next' },
    h('span', { class: 'eyebrow' }, `${y}年の寄附合計`),
    h('p', { class: 'big-num' }, formatYen(sum.total)),
    h('p', { class: 'muted' }, `${sum.count}件 ・ ${sum.cities}自治体${sum.oneStopPending ? ` ・ ワンストップ未申請 ${sum.oneStopPending}件` : ''}`),
    sum.cities > ONESTOP_MAX_CITIES ? h('p', { class: 'notice-late' }, '寄附先が6自治体以上の年はワンストップ特例が使えません（確定申告で寄附金控除を受ける）') : null,
    state.profile.work === 'self' ? h('p', { class: 'muted' }, '個人事業の人は確定申告をするため、ワンストップ特例は使えません。確定申告で寄附金控除を受けます。') : null));
  out.push(h('section', { class: 'list-card' },
    list.length ? list.map(r => h('div', { class: 'row row-static' },
      h('label', { class: 'check-wrap', title: 'ワンストップ特例 申請済み' },
        h('input', { type: 'checkbox', class: 'check', checked: !!r.onestop, 'aria-label': `${r.city}のワンストップ特例を申請済みにする`,
          onchange: e => { r.onestop = e.target.checked; commit(); } })),
      h('div', { class: 'row-main' },
        h('div', { class: 'row-title' }, r.city),
        h('div', { class: 'row-sub' }, [r.date.replaceAll('-', '/'), r.item, r.onestop ? '申請済み' : '未申請'].filter(Boolean).join(' ・ '))),
      h('div', { class: 'row-amt' }, formatYen(r.amount)),
      armedButton('削除', () => { state.furusato = state.furusato.filter(x => x.id !== r.id); commit(); }, 'btn-mini')))
      : h('div', { class: 'empty' }, vest('vest vest-lg'), h('p', null, 'この年の記録はまだありません'))));
  out.push(h('button', { type: 'button', class: 'btn-primary btn-block', onclick: openFurusatoForm }, '＋ 寄附を記録'));
  out.push(h('p', { class: 'muted' }, 'チェック＝ワンストップ特例の申請済み。合計は申込日の年で集計します。'));
  return out;
}

function openFurusatoForm() {
  const city = h('input', { type: 'text', maxlength: 40, placeholder: '例：栃木県○○市' });
  const amount = h('input', { type: 'text', inputmode: 'numeric', placeholder: '例：10000' });
  const date = h('input', { type: 'date', value: ui.furuYear === THIS_YEAR ? TODAY : `${ui.furuYear}-01-01` });
  const item = h('input', { type: 'text', maxlength: 40, placeholder: '例：お米 10kg' });
  const onestop = h('input', { type: 'checkbox', class: 'check' });
  const dlg = openSheet('寄附を記録', [
    field('自治体', city),
    h('div', { class: 'field-row' }, field('金額（円）', amount), field('申込日', date)),
    field('返礼品', item),
    h('label', { class: 'check-line' }, onestop, 'ワンストップ特例の申請済み'),
    h('div', { class: 'sheet-actions' }, h('button', { type: 'button', class: 'btn-primary', onclick: () => {
      const yen = parseYen(amount.value);
      if (!city.value.trim() || yen == null) { toast('自治体と金額（円の整数）を入れてください'); return; }
      if (!date.value) { toast('申込日を入れてください'); return; }
      state.furusato.push({ id: newId('fu-'), city: city.value.trim(), amount: yen, item: item.value.trim(), date: date.value, onestop: onestop.checked });
      ui.furuYear = Number(date.value.slice(0, 4));
      dlg.close();
      commit();
    } }, '記録する')),
  ]);
}

function viewPayments() {
  const date = h('input', { type: 'date', value: TODAY });
  const amount = h('input', { type: 'text', inputmode: 'numeric', placeholder: '金額' });
  const note = h('input', { type: 'text', maxlength: 80, placeholder: '一言（例：自動車税）' });
  const list = state.payments.slice().sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  return [
    h('section', { class: 'list-card form-card' },
      h('div', { class: 'field-row' }, field('日付', date), field('金額（円）', amount)),
      field('一言メモ', note),
      h('button', { type: 'button', class: 'btn-primary btn-block', onclick: () => {
        const yen = amount.value.trim() === '' ? null : parseYen(amount.value);
        if (amount.value.trim() !== '' && yen == null) { toast('金額は円の整数で入れてください'); return; }
        if (yen == null && !note.value.trim()) { toast('金額か一言を入れてください'); return; }
        state.payments.push({ id: newId('pm-'), date: date.value || TODAY, amount: yen, note: note.value.trim() });
        commit();
        toast('メモしました');
      } }, 'メモする')),
    h('section', { class: 'list-card' },
      list.length ? list.map(p => h('div', { class: 'row row-static' },
        h('div', { class: 'row-main' }, h('div', { class: 'row-title' }, p.note || '（メモなし）'), h('div', { class: 'row-sub' }, p.date.replaceAll('-', '/'))),
        h('div', { class: 'row-amt' }, formatYen(p.amount)),
        armedButton('削除', () => { state.payments = state.payments.filter(x => x.id !== p.id); commit(); }, 'btn-mini')))
        : h('div', { class: 'empty' }, vest('vest vest-lg'), h('p', null, 'まだメモがありません'))),
  ];
}

// ───────────────── ライフプラン（概算ページは plan-summary.js）・読み物（入口だけ）─────────────────

// 手残りの試算（篩）。年収の初期値は、ライフプランの主業給与 → 診断の年収帯 → 450万円 の順に使う
function takeHomeCard() {
  const self = state.lifeplan.people.find(p => p.relation === 'self');
  const repOf = v => SALARY_BANDS.find(b => b.value === v)?.rep ?? null;
  const defaultGross = repOf(self?.incomes?.salaryMain) ?? repOf(DIAGNOSIS_INCOME_TO_BAND[state.profile.income]) ?? 4_500_000;
  return sieveCard({
    defaultGross, year: THIS_YEAR, age: self?.birth ? ageAt(self.birth, THIS_YEAR) : null,
    prefecture: self?.prefecture || null, prefectureLabel: self?.prefecture ? `${self.prefecture}の料率` : null,
  });
}

function viewPlan() {
  return [
    ...viewPlanSummary({ state, commit, ctx, today: TODAY, render }),
    takeHomeCard(),
    h('section', { class: 'list-card soon-list' },
      h('div', { class: 'list-head' }, h('h2', null, 'これから')),
      comingSoon('貯蓄モード（目標と年払いの月割り）'),
      comingSoon('詳細シナリオ（結婚・住宅・転職）'),
      comingSoon('収入と所得の見える化'),
      comingSoon('AIに相談'),
      comingSoon('プロ（提携FP）に相談する'),
      comingSoon('家族と共有'),
      comingSoon('上位プラン')),
  ];
}

function viewRead() {
  return [
    h('section', { class: 'list-card' },
      h('div', { class: 'list-head' }, h('h2', null, '辞書・コラム')),
      h('p', { class: 'list-note' }, '制度の解説や書き方の手順を、あとから見返せる形でまとめます。支払いの項目からもここへつながります。'),
      comingSoon('辞書・コラムを読む')),
    h('section', { class: 'list-card' },
      h('div', { class: 'list-head' }, h('h2', null, 'ニュース・話題')),
      h('p', { class: 'list-note' }, '季節の話題やお得情報を流す場所です。'),
      comingSoon('ニュース・話題を読む')),
    h('p', { class: 'muted' }, '掲載する内容は一般的な情報提供です。投資助言・保険の募集は行いません。'),
  ];
}

// ───────────────── 設定 ─────────────────

function viewSettings() {
  const p = state.profile;
  const answer = q => {
    if (PAYMENT_CHECKS.includes(q) && !p.paymentChecks?.[q.key]) return '未確認';
    const opt = q.options.find(o => o.value === p[q.key]);
    if (!opt) return '答えない';
    const n = q.count && p[q.key] === true ? q.count.options.find(o => o.value === p[q.count.key])?.label : null;
    return n ? `${opt.label}（${n}）` : opt.label;
  };
  const hidden = TEMPLATES.filter(t => state.settings[t.id]?.hidden);
  const fileInput = h('input', { type: 'file', accept: '.json,application/json', class: 'visually-hidden', onchange: e => importBackup(e.target) });

  return [
    h('div', { class: 'list-toolbar' }, h('button', { type: 'button', class: 'btn-ghost', onclick: () => { ui.tab = 'home'; render(); } }, '‹ ホームへ')),
    h('section', { class: 'list-card' },
      h('div', { class: 'list-head' }, h('h2', null, '診断と定期払いの答え')),
      h('dl', { class: 'answers' }, ALL_QUESTIONS.map(q => [h('dt', null, q.short || q.label), h('dd', null, answer(q))])),
      h('div', { class: 'btn-pair' },
        h('button', { type: 'button', class: 'btn-ghost', onclick: () => { ui.tab = 'diagnosis'; render(); } }, '診断をやり直す'),
        h('button', { type: 'button', class: 'btn-ghost', onclick: () => {
          p.paymentChecks = {}; ui.skippedChecks = new Set(); ui.tab = 'home'; commit();
        } }, '支払いを確認し直す'))),
    (p.jobchange || p.move) ? h('section', { class: 'list-card' },
      h('div', { class: 'list-head' }, h('h2', null, '予定日')),
      ['jobchange', 'move'].filter(k => p[k]).map(k =>
        field(EVENT_LABEL[k], h('input', { type: 'date', value: p.eventDates[k] || '',
          onchange: e => { p.eventDates[k] = e.target.value || null; commit(); } })))) : null,
    h('section', { class: 'list-card' },
      h('div', { class: 'list-head' }, h('h2', null, 'カレンダーに書き出す')),
      h('p', { class: 'list-note' }, '.ics ファイルを保存して、Googleカレンダー（取り込み）・iPhoneのカレンダー・TimeTree（Google／Apple連携経由）に入れられます。毎年・n年ごとの予定として入り、通知も付きます（Googleカレンダーは取り込み時に通知が付かないことがあります）。'),
      h('button', { type: 'button', class: 'btn-primary btn-block', onclick: () => {
        download(buildIcs(ctx(), THIS_YEAR), 'okane-no-shitsuji.ics', 'text/calendar');
      } }, '.ics を保存')),
    h('section', { class: 'list-card' },
      h('div', { class: 'list-head' }, h('h2', null, 'バックアップ')),
      h('p', { class: 'list-note' }, 'データはこの端末のブラウザの中だけにあります。機種変更やブラウザのデータ消去に備えて、ときどき書き出してください。'),
      h('div', { class: 'btn-pair' },
        h('button', { type: 'button', class: 'btn-ghost', onclick: () => {
          download(JSON.stringify(toBackup(state), null, 2), `okane-no-shitsuji-${TODAY}.json`, 'application/json');
        } }, '書き出す'),
        h('button', { type: 'button', class: 'btn-ghost', onclick: () => fileInput.click() }, '読み込む')),
      fileInput),
    hidden.length ? h('section', { class: 'list-card' },
      h('div', { class: 'list-head' }, h('h2', null, '使わないことにした項目')),
      hidden.map(t => h('div', { class: 'row row-static' },
        h('div', { class: 'row-main' }, h('div', { class: 'row-title' }, t.title)),
        h('button', { type: 'button', class: 'btn-mini', onclick: () => { delete state.settings[t.id].hidden; commit(); } }, '戻す')))) : null,
    h('section', { class: 'list-card' },
      h('div', { class: 'list-head' }, h('h2', null, 'プラン')),
      h('p', { class: 'list-note' }, `無料版 ・ 自分の項目 ${state.customs.length}／${customLimit(state.plan)}件`),
      comingSoon('有料版（ライト・月100円）')),
    h('section', { class: 'list-card' },
      h('div', { class: 'list-head' }, h('h2', null, 'データを全て削除')),
      h('p', { class: 'list-note' }, 'この端末に保存した、このアプリのデータを全部消して、最初の診断に戻ります。'),
      h('button', { type: 'button', class: 'btn-danger btn-block', onclick: openWipeSheet }, 'データを全て削除')),
    h('p', { class: 'muted' }, `掲載内容は一般的な情報提供です。投資助言・保険の募集は行いません。項目の内容は${TEMPLATE_META.asOf}時点のもので、実際の期限は通知書・勤務先・自治体で確認してください。`),
  ];
}

// 全削除は元に戻せないので、何が消えるかとバックアップの案内を見せてから実行する
function openWipeSheet() {
  const dlg = openSheet('データを全て削除', [
    h('p', null, 'この端末に保存した次のデータを、全部消します。消したデータは元に戻せません。'),
    h('ul', { class: 'wipe-list' },
      ['診断の答え', '項目ごとの設定（日付・金額・通知・使わない項目）と自分の項目', '払った（済んだ）チェック',
        'ふるさと納税の記録・支払いメモ', 'ライフプラン表の入力'].map(t => h('li', null, t))),
    h('p', { class: 'muted' }, '残しておきたいときは、先にバックアップを書き出してください。書き出したファイルは「読み込む」で戻せます。'),
    h('div', { class: 'sheet-actions' },
      h('button', { type: 'button', class: 'btn-ghost', onclick: () => {
        download(JSON.stringify(toBackup(state), null, 2), `okane-no-shitsuji-${TODAY}.json`, 'application/json');
      } }, '先にバックアップを書き出す'),
      h('button', { type: 'button', class: 'btn-danger-fill', onclick: () => {
        if (!wipe(storage)) { toast('削除できませんでした。ブラウザの設定を確認してください'); return; }
        state = defaultState();
        Object.assign(ui, { tab: 'diagnosis', year: THIS_YEAR, month: THIS_MONTH, listTab: 'year', furuYear: THIS_YEAR, justGenerated: null });
        dlg.close();
        render();
        toast('データを全て削除しました');
      } }, '全て削除する'),
      h('button', { type: 'button', class: 'btn-ghost', onclick: () => dlg.close() }, 'やめる')),
  ]);
}

function importBackup(input) {
  const file = input.files[0];
  input.value = '';
  if (!file) return;
  file.text().then(txt => {
    let next;
    try { next = fromBackup(JSON.parse(txt)); } catch (e) { toast(`読み込めませんでした（${e.message || 'ファイルを確認してください'}）`); return; }
    if (!confirm('いまのデータを、読み込んだ内容で上書きします。よろしいですか？')) return;
    state = next;
    commit();
    toast('読み込みました');
  });
}

// ───────────────── 診断 ─────────────────

function viewDiagnosis() {
  const first = !state.profile.done;
  const ans = first ? { eventDates: { jobchange: null, move: null } } : JSON.parse(JSON.stringify(state.profile));
  const submit = h('button', { type: 'button', class: 'btn-primary btn-block' }, first ? 'リストを作る' : 'この答えで作り直す');
  const ready = () => QUESTIONS.every(q => q.optional || ans[q.key] !== undefined);
  const sync = () => { submit.disabled = !ready(); };

  const blocks = QUESTIONS.map(q => {
    const buttons = [];
    const evWrap = q.eventKey ? field(q.eventLabel, h('input', { type: 'date', value: ans.eventDates[q.eventKey] || '',
      onchange: e => { ans.eventDates[q.eventKey] = e.target.value || null; } })) : null;
    const options = q.optional ? [...q.options, { value: null, label: '答えない' }] : q.options;
    for (const opt of options) {
      const b = h('button', { type: 'button', class: 'choice', 'aria-pressed': String(ans[q.key] === opt.value && (ans[q.key] !== undefined)),
        onclick: () => {
          ans[q.key] = opt.value;
          buttons.forEach(x => x.setAttribute('aria-pressed', String(x === b)));
          if (evWrap) evWrap.hidden = ans[q.key] !== true;
          sync();
        } }, opt.label);
      buttons.push(b);
    }
    if (evWrap) evWrap.hidden = ans[q.key] !== true;
    return h('fieldset', { class: 'q' }, h('legend', null, q.label, q.optional ? h('span', { class: 'muted' }, '（スキップ可）') : null),
      q.note ? h('p', { class: 'muted' }, q.note) : null,
      h('div', { class: 'choices' }, buttons), evWrap);
  });

  submit.addEventListener('click', () => {
    if (!ready()) return;
    const profile = { ...defaultProfile(), ...ans, done: true, startedAt: ans.startedAt || TODAY };
    if (!profile.jobchange) profile.eventDates.jobchange = null;
    if (!profile.move) profile.eventDates.move = null;
    state.profile = profile;
    ui.justGenerated = activeTemplates(profile).length;
    ui.tab = 'home';
    ui.month = THIS_MONTH;
    ui.year = THIS_YEAR;
    commit();
  });
  sync();

  return [
    h('div', { class: 'diag-head' }, vest('vest vest-xl'),
      h('div', null, h('h1', null, 'お金の執事'), h('p', { class: 'muted' }, 'Money with Life'))),
    bubble('はじめに2つだけ伺います。答えをもとに、1年の支払いと手続きのリストをご用意します。車や保険などの支払いは、ホームで1つずつ確認します。'),
    ...blocks,
    submit,
    first ? null : h('button', { type: 'button', class: 'btn-ghost btn-block', onclick: () => { ui.tab = 'settings'; render(); } }, 'やめる'),
    h('p', { class: 'muted' }, 'データはこの端末の中だけに保存されます。'),
  ];
}

// ───────────────── 骨組み ─────────────────

const TABS = [['home', 'ホーム'], ['list', '年間リスト'], ['plan', 'ライフプラン'], ['read', '読み物']];

function render() {
  const app = document.getElementById('app');
  const scrollKeep = ui.tab === app.dataset.tab ? window.scrollY : 0;
  app.dataset.tab = ui.tab;
  if (ui.tab === 'diagnosis') {
    app.replaceChildren(h('main', { class: 'main main-diag' }, viewDiagnosis()));
    window.scrollTo(0, 0);
    return;
  }
  const views = { home: viewHome, list: viewList, plan: viewPlan, read: viewRead, settings: viewSettings };
  app.replaceChildren(
    h('header', { class: 'app-head' },
      h('div', { class: 'brand' }, vest(), h('span', null, 'お金の執事')),
      h('button', { type: 'button', class: 'icon-btn', 'aria-label': '設定', onclick: () => { ui.tab = 'settings'; render(); } }, '⚙')),
    h('main', { class: 'main' }, views[ui.tab]()),
    h('nav', { class: 'tabbar', 'aria-label': 'メイン' }, TABS.map(([k, l]) =>
      h('button', { type: 'button', class: ui.tab === k ? 'is-on' : '', 'aria-current': ui.tab === k ? 'page' : null,
        onclick: () => { ui.tab = k; render(); } }, tabIcon(k), h('span', { class: 'tab-label' }, l)))));
  window.scrollTo(0, scrollKeep);
}

render();

if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}
