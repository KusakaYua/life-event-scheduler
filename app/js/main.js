// 画面（ホーム／登録／年間リスト／ライフプラン／読み物＋設定）。
// 計算は schedule.js / money.js / ics.js に任せ、ここは「表示と入力の受け渡し」だけにする。

import { TEMPLATES, NOTIFY_PRESETS, CUSTOM_PRESETS, TEMPLATE_META, TEMPLATE_GROUPS, CATEGORIES } from '../data/templates.js';
import { INTAKE_QUESTIONS } from '../data/intake.js';
import { candidates, dropped, applyPicks } from './intake.js';
import {
  occurrencesForYear, occurrencesForYears, pendingNotices, NOTIFY_OPTIONS, validNotify, needsHolidayWarning, holidayDataCovers, upcoming, overdue, isOverdue, monthSummary, noticeDates, noticeRule, dueIso, EVERY_OPTIONS,
} from './schedule.js';
import { buildIcs } from './ics.js';
import { parseYen, formatYen, furusatoSummary, furusatoForYear, ONESTOP_MAX_CITIES } from './money.js';
import { canAddCustom, customLimit } from './plan.js';
import { load, save, wipe, defaultState, toBackup, fromBackup, newId } from './state.js';
import { daysBetween, todayIso } from './dates.js';
import { h, toast, armedButton, openSheet, download, vest, bubble, tabIcon } from './dom.js';
import { viewPlanSummary, assumptionsCard } from './plan-summary.js';
import { sieveCard, sieveBasis } from './sieve.js';
import { PERSONAS, personaPicks, sampleState, TOUR, tourOverlay } from './onboarding.js';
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
  tab: 'home',               // 初回もまずホーム（空のホームを画面説明してから、状況に近いものを選ぶ）
  tour: state.profile.done ? null : -1, // 画面説明の何段目か（null＝出さない、-1＝ホームをそのまま見せて「説明を始める」）。TOUR の後に初回だけ「状況に近いもの」の案内が1段ある
  tourSample: false,         // 画面説明を見本入りのホームで出す（設定から見返すとき。見本は保存しない）
  intake: null,              // 最初の質問・パターンから候補を出す途中の状態 { step, answers, picks, redo, persona }（保存しない）
  itemsJump: null,           // 登録タブを開いたら、この分類（TEMPLATE_GROUPS の key）までスクロールする
  year: THIS_YEAR, month: THIS_MONTH,
  listTab: 'year', furuYear: THIS_YEAR,
  justGenerated: null,
  aboutFrom: 'settings',     // 前提と出典のページから戻る先
};

const ctx = () => ({ profile: state.profile, items: state.items, thisYear: THIS_YEAR });
const TEMPLATE_BY_ID = new Map(TEMPLATES.map(t => [t.id, t]));
const itemById = id => state.items.find(i => i.id === id);
const customItems = () => state.items.filter(i => !i.templateId);
const md = iso => `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}`;
// その項目の今年の回（Off の項目・まだ足していないテンプレートでも、詳細を開けるように On にして展開する）
const occOf = it => occurrencesForYear(THIS_YEAR, { ...ctx(), items: [{ ...it, hidden: false }] })[0]
  || occurrencesForYears(THIS_YEAR + 1, 10, { ...ctx(), items: [{ ...it, hidden: false }] })[0] || null;
const EVENT_LABEL = { jobchange: '退職日', move: '引っ越し日' };
// お仕事の答え（最初の質問の答え。無ければ v1 の診断の答え）
const workOf = () => state.profile.intake?.answers?.work ?? state.profile.work;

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

// お知らせのタイミング（期限の何日前。押して On／Off、何回でも）
function notifyPicker(initial, previewFor) {
  const sel = new Set(initial);
  let touched = false;
  const sorted = () => [...sel].sort((a, b) => b - a);
  const preview = h('p', { class: 'field-hint' });
  const sync = () => { preview.textContent = previewFor(sorted()); };
  const opts = [...new Set([...NOTIFY_OPTIONS, ...initial])].sort((a, b) => b - a);
  const chips = opts.map(n => {
    const b = h('button', { type: 'button', class: 'chip', 'aria-pressed': String(sel.has(n)), onclick: () => {
      touched = true;
      if (sel.has(n)) sel.delete(n); else sel.add(n);
      b.setAttribute('aria-pressed', String(sel.has(n)));
      sync();
    } }, n === 0 ? '当日' : `${n}日前`);
    return b;
  });
  sync();
  return {
    el: h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'お知らせ（期限の何日前か。押して選ぶ・何回でも）'), h('div', { class: 'chips' }, chips), preview),
    value: sorted, touched: () => touched,
  };
}

// 該当者だけの項目の「該当する人」（省略せず折り返す）
const whoLine = t => (t?.who ? h('div', { class: 'row-who' }, `該当：${t.who}`) : null);

// スイッチ（On／Off）
function switchBtn(on, label, onchange) {
  return h('button', { type: 'button', role: 'switch', class: 'switch', 'aria-checked': String(on), 'aria-label': label,
    onclick: e => { e.stopPropagation(); onchange(!on); } }, h('span', { class: 'switch-knob', 'aria-hidden': 'true' }));
}

// カレンダーに入れた内容と今の登録が同じか（登録を変えたら入れ直してもらうため）
const hashStr = str => { let x = 5381; for (let i = 0; i < str.length; i++) x = ((x << 5) + x + str.charCodeAt(i)) | 0; return (x >>> 0).toString(36); };
const icsSig = () => hashStr(JSON.stringify([state.items.filter(i => !i.hidden), state.profile.eventDates]));

// お知らせの案内（ホーム・登録・年間リストの上）。カレンダーに入れていなければ入れる案内、入れていれば次のお知らせ
function notifyBanner() {
  if (!state.items.some(i => !i.hidden)) return null;
  if (state.profile.icsSig !== icsSig()) {
    return h('button', { type: 'button', class: 'notice-link notice-cal', onclick: () => openCalendarSheet() },
      h('span', null, state.profile.icsSig ? '登録が変わりました（入れ直しが必要）' : 'お知らせはまだ届きません'),
      h('span', { class: 'notice-link-val' }, 'カレンダーに入れる ›'));
  }
  const n = pendingNotices(occurrencesForYears(THIS_YEAR, 2, ctx()), state.checks, TODAY)[0];
  if (!n) return null;
  const left = daysBetween(TODAY, n.date);
  return h('button', { type: 'button', class: 'notice-link notice-next', onclick: () => openCalendarSheet() },
    h('span', { class: 'notice-next-body' }, h('span', { class: 'notice-next-lbl' }, '次のお知らせ'), h('span', null, `${md(n.date)} ${n.title}`)),
    h('span', { class: 'notice-link-val' }, left === 0 ? '今日' : `あと${left}日`));
}

function openCalendarSheet({ first = false } = {}) {
  const dlg = openSheet('お知らせを受け取る', [
    first ? bubble('最後に、お知らせを受け取る準備です。') : null,
    h('p', null, 'いまは、スマホのカレンダーに入れて受け取ります。登録した項目が予定として入り、選んだタイミング（期限の〇日前）にお知らせが付きます。'),
    h('button', { type: 'button', class: 'btn-primary btn-block', onclick: () => {
      download(buildIcs(ctx(), THIS_YEAR), 'okane-no-shitsuji.ics', 'text/calendar');
      state.profile.icsSig = icsSig();
      commit();
      toast('カレンダー用のファイルを保存しました');
    } }, 'カレンダー用のファイルを保存'),
    h('ul', { class: 'cal-steps' },
      h('li', null, h('b', null, 'iPhone：'), '保存したファイルを開き、「すべてを追加」'),
      h('li', null, h('b', null, 'Google カレンダー：'), 'パソコンで「設定 → インポート」からファイルを選ぶ（スマホのアプリからは取り込めません。取り込み時にお知らせが付かないことがあります）'),
      h('li', null, h('b', null, 'TimeTree：'), 'Google か iPhone のカレンダーに入れてから連携する')),
    h('p', { class: 'muted' }, '登録を変えたら、もう一度保存して入れ直してください。カレンダーによっては同じ予定が二つになることがあるので、そのときは古い方を消してください。アプリから直接のお知らせは準備中です。'),
    first ? h('button', { type: 'button', class: 'btn-ghost btn-block', onclick: () => dlg.close() }, 'あとで') : null,
  ]);
}

// ───────────────── ホーム ─────────────────
// 試作（docs/ui-prototype.html）の形：〇月の支払い・手続き（大）→ 年間の棒グラフ（月を押すと上が連動）→ タイムライン。
// 月の項目一覧（チェック）は、上の大きな枠を押した先の「内訳」に置く。

const monthOf = (occs, m) => occs.filter(o => o.m === m);
function monthTotals(items) {
  const priced = items.filter(o => Number.isInteger(o.amount));
  return { total: priced.reduce((a, o) => a + o.amount, 0), unpriced: items.length - priced.length };
}
const ymLabel = (y, m) => `${y !== THIS_YEAR ? `${y}年` : ''}${m}月`;
// タイムラインの日付（今年以外は年も出す。日が未定なら「〇月中」）
const tlDate = o => `${o.y !== THIS_YEAR ? `${o.y}/` : ''}${o.d ? `${o.m}/${o.d}` : `${o.m}月中`}`;

function viewHome() {
  const occs = occurrencesForYear(ui.year, ctx());
  const out = [];

  if (ui.justGenerated != null) {
    out.push(bubble(`${ui.justGenerated}件の項目を用意しました。月や金額は、項目を押すと直せます。`));
    ui.justGenerated = null;
  } else if (state.profile.done && !state.items.some(i => !i.hidden)) { // 初回（画面説明の途中）は出さない
    out.push(bubble('まだ項目がありません。下の「＋ 支払い・手続きを足す」から選んでください。'));
  }
  const nb = notifyBanner();
  if (nb) out.push(nb);

  if (ui.year === THIS_YEAR) {
    const late = overdue(occs, state.checks, TODAY, state.profile.startedAt);
    if (late.length) out.push(h('p', { class: 'notice-warn' }, h('b', null, '未チェック'), `：期限を過ぎた項目が${late.length}件あります`));
  }
  const hw = holidayWarning(occs, ui.year);
  if (hw) out.push(hw);

  // 〇月の支払い・手続き（押すと内訳へ）。金額は入力した項目だけの合計（未入力を0円と推測しない）。
  // その月の「次の支払い」を1段小さく添える（#16 の「つぎの支払い」の枠をここにまとめた）
  const inMonth = monthOf(occs, ui.month);
  const { total, unpriced } = monthTotals(inMonth);
  const open = inMonth.filter(o => !state.checks[o.key]);
  const mNext = open.find(o => dueIso(o) >= TODAY) || open[0] || null;
  const left = mNext && dueIso(mNext) >= TODAY ? daysBetween(TODAY, dueIso(mNext)) : null;
  out.push(h('button', { type: 'button', class: 'hero', onclick: () => { ui.tab = 'month'; render(); } },
    h('span', { class: 'hero-lbl' }, `${ymLabel(ui.year, ui.month)}の支払い・手続き`),
    // 項目はあるのに金額が1つも入っていない月は ¥0 と出さない（払うものが無いと読めてしまうため）
    h('span', { class: 'hero-num' }, inMonth.length && !(inMonth.length - unpriced) ? '—' : formatYen(total)),
    // 「次の支払い」の段はいつも出す（支払いの無い月・すべて済みの月も、箱の高さを変えない）
    mNext ? h('span', { class: 'hero-next' },
      h('span', { class: 'hero-next-lbl' }, '次の支払い'),
      h('span', { class: 'hero-next-title', title: mNext.title }, mNext.title),
      h('span', { class: 'hero-next-sub' }, [dateText(mNext, true).replace(`${THIS_YEAR}/`, ''),
        left == null ? null : left === 0 ? '今日まで' : `あと${left}日`, formatYen(mNext.amount) || null].filter(Boolean).join(' ・ ')))
      : h('span', { class: 'hero-next is-none' },
        h('span', { class: 'hero-next-lbl' }, '次の支払い'),
        h('span', { class: 'hero-next-title' }, inMonth.length ? 'すべて済み' : 'この月はありません'),
        h('span', { class: 'hero-next-sub', 'aria-hidden': 'true' }, '\u00a0')),
    h('span', { class: 'hero-sub' }, [inMonth.length > 1 ? `他${inMonth.length - 1}件` : null,
      unpriced ? `金額未入力${unpriced}件` : null, 'タップで内訳 ›'].filter(Boolean).join(' ・ '))));

  // 年間の棒グラフ＋月選択（棒そのものが月の選択を兼ねる）
  const sum = monthSummary(occs, state.checks);
  const max = Math.max(...sum.map(s => s.amount), 1);
  const yearTotal = sum.reduce((a, s) => a + s.amount, 0);
  out.push(h('section', { class: 'chart-card', 'aria-label': '年間の支払い' },
    h('h2', { class: 'sec-h' }, '年間の支払い（月を選ぶ）'),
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
    }))));

  // タイムライン：今日から先の未チェックの項目（期限の早い順）。先頭には残り日数
  const next = upcoming(ctx(), state.checks, TODAY, 5);
  out.push(h('section', { class: 'tl-card', 'aria-label': 'これからの支払い・手続き' },
    h('h2', { class: 'sec-h' }, 'タイムライン'),
    next.length
      ? h('ol', { class: 'tl' }, next.map((o, i) => {
        const left = i === 0 ? daysBetween(TODAY, dueIso(o)) : null;
        const sub = [left == null ? null : left === 0 ? '今日まで' : `あと${left}日`, formatYen(o.amount) || null].filter(Boolean).join(' ・ ');
        return h('li', null, h('button', { type: 'button', class: 'tl-item', onclick: () => openDetail(o) },
          h('span', { class: 'tl-date' }, tlDate(o)),
          h('span', { class: 'tl-title' }, o.title),
          sub ? h('span', { class: 'tl-sub' }, sub) : null));
      }))
      : h('div', { class: 'empty' }, vest('vest vest-lg'), h('p', null, 'これからの支払いはありません')),
    h('button', { type: 'button', class: 'more', onclick: () => { ui.tab = 'list'; ui.listTab = 'year'; render(); } }, 'すべて見る（年間リストへ）›')));

  // 日付が未設定の項目は、年間リスト（末尾の「日付未設定」）で決める
  const undated = occs.filter(o => !o.m).length;
  if (undated) out.push(noticeLink('日付が未設定の項目', `${undated}件`, () => { ui.tab = 'list'; ui.listTab = 'year'; render(); }));

  out.push(h('button', { type: 'button', class: 'btn-primary btn-block', onclick: openAddSheet }, '＋ 支払い・手続きを足す'));
  return out;
}

// 足す入口（ホームでは登録しない：選び方だけ聞いて、別の画面・シートへ）
// 分類の入口：分類（CATEGORIES）と、出来事（転職・引っ越し）。押すと登録タブのその並び（TEMPLATE_GROUPS の key）へ
const ADD_ENTRIES = [
  { cat: 'insurance', group: 'insurance', sub: '保険料の年払い・控除証明書' },
  { cat: 'car', group: 'car', sub: '自動車税・車検・自動車保険・運転免許' },
  { cat: 'home', group: 'own', sub: '固定資産税・賃貸の更新・火災保険' },
  { cat: 'other', group: 'employee', sub: '確定申告・年末調整・住民税・ふるさと納税など' },
];
const ADD_EVENTS = [
  { group: 'jobchange', label: '転職・退職するとき', sub: '健康保険・年金・住民税の切り替え' },
  { group: 'move', label: '引っ越すとき', sub: '転出届・転入届・郵便の転送など' },
];

function openAddSheet() {
  const goGroup = key => { dlg.close(); ui.tab = 'items'; ui.itemsJump = key; render(); };
  const entry = (label, sub, key, emoji) => h('button', { type: 'button', class: 'add-entry', onclick: () => goGroup(key) },
    h('span', { class: 'add-entry-title' }, emoji ? h('span', { class: 'cat-emoji', 'aria-hidden': 'true' }, emoji) : null, label),
    h('span', { class: 'add-entry-sub' }, sub));
  const catOf = k => CATEGORIES.find(c => c.key === k);
  const dlg = openSheet('支払い・手続きを足す', [
    h('button', { type: 'button', class: 'btn-primary btn-block', onclick: () => goGroup(null) }, 'よくある支払い・手続きから選ぶ'),
    h('section', { class: 'add-sec', 'aria-label': '分類から選ぶ' },
      h('h3', { class: 'add-sec-h' }, '分類から選ぶ'),
      h('div', { class: 'add-grid' }, ADD_ENTRIES.map(e => entry(catOf(e.cat).label, e.sub, e.group, catOf(e.cat).emoji)))),
    h('section', { class: 'add-sec', 'aria-label': '出来事から選ぶ' },
      h('h3', { class: 'add-sec-h' }, '出来事から選ぶ'),
      h('p', { class: 'muted' }, '日付を入れると、期限を計算します'),
      h('div', { class: 'add-grid' }, ADD_EVENTS.map(e => entry(e.label, e.sub, e.group)))),
    h('section', { class: 'add-sec', 'aria-label': '一覧に無いもの' },
      h('h3', { class: 'add-sec-h' }, '一覧に無いもの'),
      h('button', { type: 'button', class: 'btn-ghost btn-block', onclick: () => { dlg.close(); openCustomForm(null); } }, '自分で書く'),
      h('p', { class: 'muted' }, 'クレジットカードの年会費、サブスクの解約期限など')),
  ]);
}

// 〇月の内訳（ホームの大きな枠の先）。チェック・詳細はここから
function viewMonth() {
  const items = monthOf(occurrencesForYear(ui.year, ctx()), ui.month);
  const { total, unpriced } = monthTotals(items);
  const step = d => {
    const i = ui.year * 12 + (ui.month - 1) + d;
    ui.year = Math.floor(i / 12); ui.month = (i % 12) + 1;
    render();
  };
  return [
    h('div', { class: 'list-toolbar' }, h('button', { type: 'button', class: 'btn-ghost', onclick: () => { ui.tab = 'home'; render(); } }, '‹ ホームに戻る')),
    h('section', { class: 'list-card', 'aria-label': `${ui.month}月の内訳` },
      h('div', { class: 'list-head' }, h('h2', null, `${ymLabel(ui.year, ui.month)}の内訳`), h('span', { class: 'list-head-sub' }, `${items.length}件`)),
      items.length ? items.map(o => row(o)) : h('div', { class: 'empty' }, vest('vest vest-lg'), h('p', null, 'この月の支払いはありません')),
      items.length ? h('div', { class: 'total-row' }, h('span', null, '支払い合計'), h('b', null, formatYen(total))) : null,
      unpriced ? h('p', { class: 'list-note' }, `金額未入力の${unpriced}件は合計に入っていません。項目を押すと入れられます`) : null),
    h('div', { class: 'btn-pair' },
      h('button', { type: 'button', class: 'btn-ghost', onclick: () => step(-1) }, '‹ 前の月'),
      h('button', { type: 'button', class: 'btn-ghost', onclick: () => step(1) }, '次の月 ›')),
  ];
}

// ホームの案内（押すと別の画面・シートへ）
function noticeLink(label, value, onclick) {
  return h('button', { type: 'button', class: 'notice-link', onclick },
    h('span', null, label), h('span', { class: 'notice-link-val' }, `${value} ›`));
}

// ───────────────── 項目の詳細 ─────────────────

function openDetail(o) {
  if (o.origin === 'custom') { openCustomForm(itemById(o.itemId)); return; }
  const t = TEMPLATE_BY_ID.get(o.itemId);
  const existing = itemById(o.itemId);
  const { id: _id, templateId: _tid, hidden: _hid, ...s } = existing || {};
  const sch = t.schedule;
  let on = !!existing && !existing.hidden;
  const sw = h('div', { class: 'switch-row' }, h('span', null, 'この項目を使う（一覧とお知らせに入れる）'));
  const drawSw = () => sw.replaceChildren(sw.firstChild, switchBtn(on, 'この項目を使う', v => { on = v; drawSw(); }));
  drawSw();

  const todo = h('textarea', { rows: 3 }, s.todo ?? t.todo);
  const amount = h('input', { type: 'text', inputmode: 'numeric', placeholder: '例：34500', value: s.amount != null ? String(s.amount) : '' });
  const parts = [sw, h('p', { class: 'detail-meta' },
    [o.tag, o.applicableOnly ? '該当者のみ' : null, o.contractBased ? '周期・時期は契約による' : null, dateText(o, true)].filter(Boolean).join(' ・ '))];
  if (t.who) parts.push(h('p', { class: 'row-who' }, `該当する人：${t.who}`));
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

  const notify = notifyPicker(o.notifyDaysBefore, sel => (!sel.length ? 'お知らせしません'
    : !o.m ? `${sel.length}回お知らせ（日付が決まると、お知らせの日を計算します）`
      : `この回は ${noticeDates({ ...o, notifyDaysBefore: sel }).map(n => md(n.date)).join('・')} にお知らせ（${sel.length}回）`));
  parts.push(notify.el);
  parts.push(h('div', { class: 'detail-box' },
    h('p', { class: 'muted' }, '済みにすると、アプリの中のお知らせは止まります。いまはスマホのカレンダーに入れて受け取ります。'),
    h('button', { type: 'button', class: 'btn-text', onclick: () => openCalendarSheet() }, 'カレンダーに入れる ›')));

  if (t.sources?.length) {
    parts.push(h('div', { class: 'source' },
      h('p', null, '出典'),
      h('ul', null, t.sources.map(x => h('li', null, x.url ? h('a', { href: x.url, target: '_blank', rel: 'noopener' }, x.label) : x.label))),
      h('p', null, t.review === 'unverified'
        ? `${TEMPLATE_META.asOf}時点。一部の内容が一次情報で未確認です。`
        : `${TEMPLATE_META.asOf}時点で一次情報と照合済み。制度は変わることがあります。`)));
  } else if (t.selfPlanned) {
    parts.push(h('p', { class: 'source' }, '制度の期限ではなく、自分で決める目安です。'));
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
        if (notify.touched()) next.notify = notify.value();
        next.hidden = on ? undefined : true;
        const it = { ...JSON.parse(JSON.stringify(next)), id: t.id, templateId: t.id }; // undefined のキーを落とす
        state.items = existing ? state.items.map(x => (x.id === t.id ? it : x)) : [...state.items, it];
        dlg.close();
        commit();
      } }, '保存')),
  ]);
}

// ───────────────── カスタム項目 ─────────────────

function openCustomForm(existing) {
  if (!existing && !canAddCustom(customItems(), state.plan)) {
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
  const notify = notifyPicker(validNotify(c.notify) ?? (CUSTOM_PRESETS[c.preset] || CUSTOM_PRESETS.standard).daysBefore,
    sel => (sel.length ? `${sel.length}回お知らせ` : 'お知らせしません'));
  let on = !c.hidden;
  const sw = h('div', { class: 'switch-row' }, h('span', null, 'この項目を使う（一覧とお知らせに入れる）'));
  const drawSw = () => sw.replaceChildren(sw.firstChild, switchBtn(on, 'この項目を使う', v => { on = v; drawSw(); }));
  drawSw();
  const amount = h('input', { type: 'text', inputmode: 'numeric', placeholder: '例：11000', value: c.amount != null ? String(c.amount) : '' });
  const syncYear = () => {
    yearField.hidden = freq.value === 'yearly';
    yearField.querySelector('.field-label').textContent = freq.value === 'once' ? '年' : '次に該当する年';
  };
  freq.addEventListener('change', syncYear);
  syncYear();

  const dlg = openSheet(existing ? '自分の項目を編集' : '自分の項目を追加', [
    existing ? sw : null,
    field('タイトル', title),
    field('やること', todo),
    field('頻度', freq),
    h('div', { class: 'field-row' }, field('月', month), field('日', day)),
    yearField,
    notify.el,
    field('金額（円・任意）', amount),
    existing ? null : h('p', { class: 'muted' }, `無料版では${customLimit(state.plan)}件まで（いま${customItems().length}件）`),
    h('div', { class: 'sheet-actions' },
      h('button', { type: 'button', class: 'btn-primary', onclick: () => {
        if (!title.value.trim()) { title.focus(); toast('タイトルを入れてください'); return; }
        const yen = amount.value.trim() === '' ? null : parseYen(amount.value);
        if (amount.value.trim() !== '' && yen == null) { toast('金額は円の整数で入れてください'); return; }
        const d = Number(day.value);
        const item = {
          id: c.id || newId('cu-'), templateId: null, title: title.value.trim(), todo: todo.value.trim(), freq: freq.value,
          month: Number(month.value), day: d >= 1 && d <= 31 ? d : null,
          year: freq.value === 'yearly' ? (c.year ?? THIS_YEAR) : Number(year.value),
          preset: c.preset || 'standard', amount: yen, notify: notify.value(),
        };
        if (existing && !on) item.hidden = true; else delete existing?.hidden;
        if (existing) Object.assign(existing, item); else state.items.push(item);
        dlg.close();
        commit();
      } }, '保存'),
      existing ? armedButton('削除', () => {
        state.items = state.items.filter(x => x.id !== existing.id);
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
  const nb = notifyBanner();
  if (nb) out.push(nb);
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
  out.push(h('button', { type: 'button', class: 'btn-primary btn-block', onclick: openAddSheet }, '＋ 支払い・手続きを足す'));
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
    workOf() === 'self' ? h('p', { class: 'muted' }, '個人事業の人は確定申告をするため、ワンストップ特例は使えません。確定申告で寄附金控除を受けます。') : null));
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
function takeHomeArgs() {
  const self = state.lifeplan.people.find(p => p.relation === 'self');
  const repOf = v => SALARY_BANDS.find(b => b.value === v)?.rep ?? null;
  const defaultGross = repOf(self?.incomes?.salaryMain) ?? repOf(DIAGNOSIS_INCOME_TO_BAND[state.profile.income]) ?? 4_500_000;
  return {
    defaultGross, year: THIS_YEAR, age: self?.birth ? ageAt(self.birth, THIS_YEAR) : null,
    prefecture: self?.prefecture || null, prefectureLabel: self?.prefecture ? `${self.prefecture}の料率` : null,
  };
}
const takeHomeCard = () => sieveCard({ ...takeHomeArgs(), onAbout: () => openAbout('sieve') });

function viewPlan() {
  return [
    ...viewPlanSummary({ state, commit, ctx, today: TODAY, render, openAbout }),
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
  ];
}

// ───────────────── 設定 ─────────────────

function viewSettings() {
  const p = state.profile;
  // 出来事（退職・引っ越し）から逆算する項目を足していれば、その予定日をここでも直せる
  const events = [...new Set(state.items.filter(i => !i.hidden).map(i => TEMPLATE_BY_ID.get(i.templateId)?.schedule).filter(sch => sch?.type === 'event').map(sch => sch.event))];
  const fileInput = h('input', { type: 'file', accept: '.json,application/json', class: 'visually-hidden', onchange: e => importBackup(e.target) });

  return [
    h('div', { class: 'list-toolbar' }, h('button', { type: 'button', class: 'btn-ghost', onclick: () => { ui.tab = 'home'; render(); } }, '‹ ホームへ')),
    events.length ? h('section', { class: 'list-card' },
      h('div', { class: 'list-head' }, h('h2', null, '予定日')),
      events.map(k =>
        field(EVENT_LABEL[k], h('input', { type: 'date', value: p.eventDates[k] || '',
          onchange: e => { p.eventDates[k] = e.target.value || null; commit(); } })))) : null,
    h('section', { class: 'list-card' },
      h('div', { class: 'list-head' }, h('h2', null, '最初の質問')),
      p.intake ? h('dl', { class: 'answers' }, INTAKE_QUESTIONS.flatMap(q => [h('dt', null, q.short), h('dd', null, answerText(q, p.intake.answers))]))
        : h('p', { class: 'list-note' }, 'まだ答えていません。答えると、関係のありそうな支払い・手続きを候補に出します。'),
      h('button', { type: 'button', class: 'btn-ghost btn-block', onclick: () => startIntake() }, p.intake ? '質問に答え直す' : '質問に答える')),
    h('section', { class: 'list-card' },
      h('div', { class: 'list-head' }, h('h2', null, '画面の説明')),
      h('p', { class: 'list-note' }, 'ホームの見方を、見本の項目が入った画面でもう一度説明します。見本は保存しません。'),
      h('button', { type: 'button', class: 'btn-ghost btn-block', onclick: () => { Object.assign(ui, { tab: 'home', tour: -1, tourSample: true }); window.scrollTo(0, 0); render(); } }, '画面の説明を見る')),
    h('section', { class: 'list-card' },
      h('div', { class: 'list-head' }, h('h2', null, 'お知らせ（カレンダーに入れる）')),
      h('p', { class: 'list-note' }, '登録した項目を、お知らせ付きの予定としてスマホのカレンダーに入れます。'),
      h('button', { type: 'button', class: 'btn-primary btn-block', onclick: () => openCalendarSheet() }, 'カレンダーに入れる')),
    h('section', { class: 'list-card' },
      h('div', { class: 'list-head' }, h('h2', null, 'バックアップ')),
      h('p', { class: 'list-note' }, 'データはこの端末のブラウザの中だけにあります。機種変更やブラウザのデータ消去に備えて、ときどき書き出してください。'),
      h('div', { class: 'btn-pair' },
        h('button', { type: 'button', class: 'btn-ghost', onclick: () => {
          download(JSON.stringify(toBackup(state), null, 2), `okane-no-shitsuji-${TODAY}.json`, 'application/json');
        } }, '書き出す'),
        h('button', { type: 'button', class: 'btn-ghost', onclick: () => fileInput.click() }, '読み込む')),
      fileInput),
    h('section', { class: 'list-card' },
      h('div', { class: 'list-head' }, h('h2', null, '前提と出典')),
      Object.entries(ABOUT).map(([k, a]) => h('button', { type: 'button', class: 'row row-btn', onclick: () => openAbout(k) },
        h('div', { class: 'row-main' }, h('div', { class: 'row-title' }, a.title)),
        h('span', { class: 'row-chev', 'aria-hidden': 'true' }, '›')))),
    h('section', { class: 'list-card' },
      h('div', { class: 'list-head' }, h('h2', null, 'プラン')),
      h('p', { class: 'list-note' }, `無料版 ・ 自分で書いた項目 ${customItems().length}／${customLimit(state.plan)}件`),
      comingSoon('有料版（ライト・月100円）')),
    h('section', { class: 'list-card' },
      h('div', { class: 'list-head' }, h('h2', null, 'データを全て削除')),
      h('p', { class: 'list-note' }, 'この端末に保存した、このアプリのデータを全部消して、最初の画面に戻ります。'),
      h('button', { type: 'button', class: 'btn-danger btn-block', onclick: openWipeSheet }, 'データを全て削除')),
  ];
}

// ───────────────── 前提と出典（設定の先。メイン画面には出さない：Issue #15） ─────────────────

const ABOUT = {
  items: { title: '支払い・手続きの項目について', view: () => [h('section', { class: 'list-card about-card' },
    h('p', null, `項目の内容は${TEMPLATE_META.asOf}時点で、政府・自治体の一次情報と照合したものです。制度は変わることがあります。実際の期限は、通知書・勤務先・自治体の案内で確認してください。`),
    h('p', null, '項目ごとの出典は、各項目を押した先の詳細にあります。'),
    h('p', null, '掲載内容は一般的な情報提供です。投資助言・保険の募集は行いません。'))] },
  plan: { title: 'ライフプラン表の前提と根拠', view: () => [assumptionsCard({ today: TODAY })] },
  sieve: { title: '手残りの試算の前提と計算のしかた', view: () => [h('section', { class: 'list-card about-card' }, sieveBasis(takeHomeArgs()))] },
};

function openAbout(key) {
  ui.aboutFrom = ui.tab.startsWith('about-') ? ui.aboutFrom : ui.tab;
  ui.tab = `about-${key}`;
  render();
}

function viewAbout() {
  const a = ABOUT[ui.tab.slice('about-'.length)];
  const back = ui.aboutFrom === 'plan' ? ['plan', '‹ ライフプランに戻る'] : ['settings', '‹ 設定に戻る'];
  return [
    h('div', { class: 'list-toolbar' }, h('button', { type: 'button', class: 'btn-ghost', onclick: () => { ui.tab = back[0]; render(); } }, back[1])),
    h('h1', { class: 'page-h' }, a.title),
    ...a.view(),
  ];
}

// 全削除は元に戻せないので、何が消えるかとバックアップの案内を見せてから実行する
function openWipeSheet() {
  const dlg = openSheet('データを全て削除', [
    h('p', null, 'この端末に保存した次のデータを、全部消します。消したデータは元に戻せません。'),
    h('ul', { class: 'wipe-list' },
      ['選んだ項目と、項目ごとの設定（日付・金額・やること）・自分で書いた項目', '払った（済んだ）チェック',
        'ふるさと納税の記録・支払いメモ', 'ライフプラン表の入力'].map(t => h('li', null, t))),
    h('p', { class: 'muted' }, '残しておきたいときは、先にバックアップを書き出してください。書き出したファイルは「読み込む」で戻せます。'),
    h('div', { class: 'sheet-actions' },
      h('button', { type: 'button', class: 'btn-ghost', onclick: () => {
        download(JSON.stringify(toBackup(state), null, 2), `okane-no-shitsuji-${TODAY}.json`, 'application/json');
      } }, '先にバックアップを書き出す'),
      h('button', { type: 'button', class: 'btn-danger-fill', onclick: () => {
        if (!wipe(storage)) { toast('削除できませんでした。ブラウザの設定を確認してください'); return; }
        state = defaultState();
        Object.assign(ui, { tab: 'home', tour: -1, tourSample: false, intake: null, year: THIS_YEAR, month: THIS_MONTH, listTab: 'year', furuYear: THIS_YEAR, justGenerated: null });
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

// ───────────────── 登録（テンプレートと自分の項目を On／Off。初回もここ：Issue #21） ─────────────────

// 一覧の補足：いつ（利用者の値が入っていればそれ）・いくら・お知らせの回数
function itemSub(t, it) {
  const o = it ? occOf(it) : null;
  // 今年の回の日付（分割払いは全部）。日が未定なら「〇月」
  const dates = it ? occurrencesForYear(o?.y ?? THIS_YEAR, { ...ctx(), items: [{ ...it, hidden: false }] }).filter(x => x.m)
    .map(x => (x.d ? `${x.m}/${x.d}` : `${x.m}月`)) : [];
  const when = dates.length ? dates.join('・') : t ? (t.schedule.type === 'fixed'
    ? t.schedule.dates.map(d => (d.d ? `${d.m}/${d.d}` : `${d.m}月`)).join('・')
    : t.schedule.type === 'user' ? '時期は自分で決める' : `${EVENT_LABEL[t.schedule.event]}から計算`) : '日付未設定';
  const every = o?.every > 1 ? `${o.every}年ごと` : null;
  const yen = it && Number.isInteger(it.amount) ? formatYen(it.amount) : '金額未入力';
  const n = (o?.notifyDaysBefore ?? (t ? t.notifyDaysBefore ?? NOTIFY_PRESETS[t.kind].daysBefore : [])).length;
  return [when, every, yen, n ? `お知らせ${n}回` : 'お知らせなし'].filter(Boolean).join(' ・ ');
}

function viewItems() {
  const first = !state.profile.done;
  const byT = new Map(state.items.filter(i => i.templateId).map(i => [i.templateId, i]));
  const isOn = it => !!it && !it.hidden;
  // テンプレートの On／Off。Off にしても入れた値は残す（hidden）。まだ無ければ作る
  const setT = (id, v) => {
    const it = byT.get(id);
    if (it) { if (v) delete it.hidden; else it.hidden = true; } else if (v) state.items.push({ id, templateId: id });
    commit();
  };
  const openT = id => { const it = byT.get(id) || { id, templateId: id, hidden: true }; const o = occOf(it); if (o) openDetail(o); };

  const groups = TEMPLATE_GROUPS.map(g => {
    const ts = g.ids.map(id => TEMPLATE_BY_ID.get(id)).filter(Boolean);
    const off = ts.filter(t => !isOn(byT.get(t.id)));
    return h('section', { class: 'list-card pick-card', 'aria-label': g.label, id: `group-${g.key}` },
      h('div', { class: 'list-head' }, h('h2', null, g.label),
        off.length ? h('button', { type: 'button', class: 'btn-mini', onclick: () => { for (const t of off) { const it = byT.get(t.id); if (it) delete it.hidden; else state.items.push({ id: t.id, templateId: t.id }); } commit(); } }, 'すべて On')
          : h('span', { class: 'list-head-sub' }, 'すべて On')),
      g.note ? h('p', { class: 'list-note' }, g.note) : null,
      ts.map(t => {
        const it = byT.get(t.id);
        return h('div', { class: `row pick-row${isOn(it) ? '' : ' is-off'}`, role: 'button', tabindex: '0',
            onclick: () => openT(t.id), onkeydown: e => { if (e.key === 'Enter') openT(t.id); } },
          h('div', { class: 'row-main' }, h('div', { class: 'row-title' }, t.title), h('div', { class: 'row-sub' }, itemSub(t, it)), whoLine(t)),
          switchBtn(isOn(it), `${t.title}を使う`, v => setT(t.id, v)));
      }));
  });

  const mine = customItems();
  const customCard = h('section', { class: 'list-card pick-card', 'aria-label': '自分で書いた項目' },
    h('div', { class: 'list-head' }, h('h2', null, '自分で書いた項目'), h('span', { class: 'list-head-sub' }, `${mine.length}／${customLimit(state.plan)}件`)),
    mine.map(c => h('div', { class: `row pick-row${c.hidden ? ' is-off' : ''}`, role: 'button', tabindex: '0',
        onclick: () => openCustomForm(c), onkeydown: e => { if (e.key === 'Enter') openCustomForm(c); } },
      h('div', { class: 'row-main' }, h('div', { class: 'row-title' }, c.title), h('div', { class: 'row-sub' }, itemSub(null, c))),
      switchBtn(!c.hidden, `${c.title}を使う`, v => { if (v) delete c.hidden; else c.hidden = true; commit(); }))),
    h('div', { class: 'form-card' }, h('button', { type: 'button', class: 'btn-ghost btn-block', onclick: () => openCustomForm(null) }, '＋ 自分で書く（一覧に無いもの）')));

  const count = state.items.filter(isOn).length;
  const start = () => {
    state.profile.done = true;
    state.profile.startedAt = state.profile.startedAt || TODAY;
    ui.justGenerated = count;
    Object.assign(ui, { tab: 'home', year: THIS_YEAR, month: THIS_MONTH });
    commit();
    if (count) openCalendarSheet({ first: true });
  };

  return [
    first
      ? h('div', { class: 'diag-head' }, vest('vest vest-xl'), h('div', null, h('h1', null, 'お金の執事'), h('p', { class: 'muted' }, '支払い・手続きのお知らせ')))
      : h('div', { class: 'items-head' }, h('h1', { class: 'page-h' }, '登録'), h('span', { class: 'list-head-sub' }, `使っている項目 ${count}件`)),
    first
      ? bubble('登録した支払い・手続きを、期限の前にお知らせします。いつ・いくら・何日前に知らせるかは、項目ごとに決められます。まずは関係のあるものを On にしてください。あとからいつでも変えられます。')
      : notifyBanner(),
    first ? h('button', { type: 'button', class: 'btn-ghost btn-block', onclick: () => { ui.tab = 'persona'; render(); } }, '‹ 状況に近いものから選ぶ')
      : h('p', { class: 'muted' }, 'スイッチで On／Off。項目を押すと、いつ払う・いくら・お知らせのタイミングを決められます。Off にしても入れた値は残ります。'),
    first ? null : h('button', { type: 'button', class: 'btn-text', onclick: () => startIntake() }, '質問に答えて候補を出す ›'),
    ...groups,
    customCard,
    first ? h('div', { class: 'pick-bar' }, h('button', { type: 'button', class: 'btn-primary btn-block', onclick: start },
      count ? `これで始める（${count}件）` : 'あとで選ぶ（空のまま始める）')) : null,
    first ? h('p', { class: 'muted' }, 'データはこの端末の中だけに保存されます。') : null,
  ];
}

// ───────────────── 最初の質問（1画面に1問ずつ → 候補をスイッチで確認） ─────────────────

// 答えの表示（設定の答えの一覧）
function answerText(q, answers) {
  const v = answers?.[q.key];
  const labels = (Array.isArray(v) ? v : [v]).map(x => q.options.find(o => o.value === x)?.label).filter(Boolean);
  return labels.length ? labels.join('・') : '—';
}

// 答え直し（設定・登録から）。前の答えを入れた状態で1問目から
function startIntake() {
  const prev = state.profile.intake?.answers || {};
  // 複数選べた頃の答え（配列）は、先頭の1つにする（どの質問も1つだけ選ぶ形にしたため）
  const answers = Object.fromEntries(Object.entries(prev).map(([k, v]) => [k, Array.isArray(v) ? v[0] ?? null : v]));
  ui.intake = { step: 0, answers, picks: null, redo: state.profile.done };
  ui.tab = 'intake';
  render();
}

function viewIntake() {
  if (!ui.intake) ui.intake = { step: 0, answers: {}, picks: null, redo: state.profile.done };
  const st = ui.intake;
  return st.step < INTAKE_QUESTIONS.length ? viewQuestion(st) : viewCandidates(st);
}

function intakeLeave() {
  ui.intake = null;
  ui.tab = state.profile.done ? 'settings' : 'items';
  render();
}

function viewQuestion(st) {
  const total = INTAKE_QUESTIONS.length;
  const q = INTAKE_QUESTIONS[st.step];
  const go = d => {
    st.step += d;
    if (st.step === total) {
      // 候補は On。答え直しで前の答えから外れた項目（いま On のもの）は Off で見せて、確かめてもらう
      st.picks = Object.fromEntries([...candidates(st.answers).map(t => [t.id, true]), ...dropOf(st).map(t => [t.id, false])]);
    }
    render();
  };
  const cur = st.answers[q.key];
  // どの質問も、選んだらすぐ次へ（「次へ」ボタンは置かない）
  const options = q.options.map(o => h('button', { type: 'button', class: 'choice q-choice', 'aria-pressed': String(cur === o.value),
    onclick: () => { st.answers[q.key] = o.value; go(1); } }, o.label));

  return [
    st.step === 0 && !st.redo
      ? h('div', { class: 'diag-head' }, vest('vest vest-xl'), h('div', null, h('h1', null, 'お金の執事'), h('p', { class: 'muted' }, '支払い・手続きのお知らせ')))
      : null,
    st.step === 0 ? bubble(st.redo
      ? '答えを直すと、候補を出し直します。いま使っている項目は、候補の画面で On／Off を確かめてから変わります。'
      : `${total}つの質問に答えると、関係のありそうな支払い・手続きを候補に出します。要らないものは、あとで Off にできます。`) : null,
    h('div', { class: 'q-progress', role: 'progressbar', 'aria-valuemin': '1', 'aria-valuemax': String(total), 'aria-valuenow': String(st.step + 1),
      'aria-label': `質問 ${st.step + 1}／${total}` },
      h('span', { class: 'q-progress-num' }, `${st.step + 1} / ${total}`),
      h('span', { class: 'q-progress-bar' }, Array.from({ length: total }, (_, i) => h('span', { class: i <= st.step ? 'is-on' : '' })))),
    h('section', { class: 'q-card', 'aria-live': 'polite' },
      h('h2', { class: 'q-label' }, q.label),
      q.note ? h('p', { class: 'muted' }, q.note) : null,
      h('div', { class: 'q-choices' }, options)),
    h('div', { class: 'q-nav' },
      st.step > 0 ? h('button', { type: 'button', class: 'btn-ghost', onclick: () => go(-1) }, '‹ 戻る') : h('span'),
      h('button', { type: 'button', class: 'btn-text', onclick: intakeLeave }, st.redo ? 'やめる' : '質問に答えずに一覧から選ぶ')),
  ];
}

// 答え直しで、前の答えでは候補だったが今回は外れる項目のうち、いま On のもの
const dropOf = st => (st.redo && state.profile.intake
  ? dropped(state.profile.intake.answers, st.answers).filter(t => state.items.some(i => i.templateId === t.id && !i.hidden)) : []);

function viewCandidates(st) {
  const list = st.list || candidates(st.answers);
  const persona = st.persona ? PERSONAS.find(x => x.key === st.persona) : null;
  const gone = dropOf(st);
  const onCount = list.filter(t => st.picks[t.id]).length;
  const byCat = CATEGORIES.map(c => ({ c, ts: list.filter(t => t.category === c.key) })).filter(g => g.ts.length);
  const finish = () => {
    state.items = applyPicks(state.items, st.picks);
    if (persona) { // パターンは答えではないので「最初の質問」の答えには入れない。お仕事だけ使う（ふるさと納税の案内など）
      state.profile.persona = persona.key;
      state.profile.work = persona.answers.work;
    } else state.profile.intake = { answers: st.answers, at: TODAY };
    const first = !state.profile.done;
    const count = state.items.filter(i => !i.hidden).length; // 画面を描き直すと ui.justGenerated は消えるので先に数える
    ui.intake = null;
    if (first) {
      state.profile.done = true;
      state.profile.startedAt = state.profile.startedAt || TODAY;
      ui.justGenerated = count;
      Object.assign(ui, { tab: 'home', year: THIS_YEAR, month: THIS_MONTH });
    } else {
      ui.tab = 'items';
    }
    commit();
    if (first && count) openCalendarSheet({ first: true });
    else if (!first) toast('候補の On／Off を反映しました');
  };

  return [
    persona ? bubble(`「${persona.label}」によくある支払い・手続きを On にしました。要らないものは Off に、Off で並べた項目（車・ふるさと納税など）で当てはまるものは On にしてください。いつ・いくら・何日前に知らせるかは、あとから項目ごとに決められます。`)
    : bubble(list.length
      ? `答えから、${list.length}件の候補を出しました。全部 On のまま始めて大丈夫です。要らないものがあれば、それだけ Off にしてください。いつ・いくら・何日前に知らせるかは、あとから項目ごとに決められます。`
      : '答えから出せる候補はありませんでした。下の「これで始める」のあと、「登録」タブで一覧から選べます。'),
    ...byCat.map(({ c, ts }) => h('section', { class: 'list-card pick-card', 'aria-label': c.label },
      h('div', { class: 'list-head' }, h('h2', null, h('span', { class: 'cat-emoji', 'aria-hidden': 'true' }, c.emoji), c.label),
        h('span', { class: 'list-head-sub' }, `${ts.filter(t => st.picks[t.id]).length}／${ts.length}件 On`)),
      ts.map(t => h('div', { class: `row pick-row${st.picks[t.id] ? '' : ' is-off'}` },
        h('div', { class: 'row-main' }, h('div', { class: 'row-title' }, t.title),
          h('div', { class: 'row-sub' }, [t.attrs.join('・'), t.applicableOnly ? '該当者のみ' : null].filter(Boolean).join(' ・ ')), whoLine(t)),
        switchBtn(!!st.picks[t.id], `${t.title}を使う`, v => { st.picks[t.id] = v; render(); }))))),
    gone.length ? h('section', { class: 'list-card pick-card', 'aria-label': '答えが変わって外れる項目' },
      h('div', { class: 'list-head' }, h('h2', null, '答えが変わって外れる項目')),
      h('p', { class: 'list-note' }, '前の答えで出していた項目です。Off にしておきました。続けて使うものは On にしてください（入れた値は残ります）。'),
      gone.map(t => h('div', { class: `row pick-row${st.picks[t.id] ? '' : ' is-off'}` },
        h('div', { class: 'row-main' }, h('div', { class: 'row-title' }, t.title), h('div', { class: 'row-sub' }, t.attrs.join('・'))),
        switchBtn(!!st.picks[t.id], `${t.title}を使う`, v => { st.picks[t.id] = v; render(); })))) : null,
    h('p', { class: 'muted' }, st.redo
      ? 'ここに出ていない項目は変わりません。転職・引っ越し・運転免許などは「登録」タブから足せます。'
      : '転職・引っ越し・運転免許などは、あとから「登録」タブで足せます。データはこの端末の中だけに保存されます。'),
    h('div', { class: 'pick-bar' }, h('button', { type: 'button', class: 'btn-primary btn-block', onclick: finish },
      st.redo ? `反映する（${onCount}件 On）` : onCount ? `これで始める（${onCount}件）` : 'これで始める')),
    persona
      ? h('button', { type: 'button', class: 'btn-ghost btn-block', onclick: () => { ui.intake = null; ui.tab = 'persona'; render(); } }, '‹ 選び直す')
      : h('button', { type: 'button', class: 'btn-ghost btn-block', onclick: () => { st.step = INTAKE_QUESTIONS.length - 1; render(); } }, '‹ 答えを直す'),
  ];
}

// ───────────────── 入口：状況に近いもの（パターン）・画面説明 ─────────────────

function viewPersona() {
  const pick = p => {
    const { list, picks } = personaPicks(p);
    ui.intake = { step: INTAKE_QUESTIONS.length, answers: p.answers, list, picks, redo: false, persona: p.key };
    ui.tab = 'intake';
    window.scrollTo(0, 0);
    render();
  };
  return [
    h('div', { class: 'diag-head' }, vest('vest vest-xl'), h('div', null, h('h1', null, 'お金の執事'), h('p', { class: 'muted' }, '支払い・手続きのお知らせ'))),
    bubble('あなたの状況に近いものを1つ選んでください。よくある支払い・手続きを、最初から On にして並べます。あとからいつでも足したり外したりできます。'),
    h('div', { class: 'persona-list' }, PERSONAS.map(p =>
      h('button', { type: 'button', class: 'choice persona-choice', onclick: () => pick(p) },
        h('span', { class: 'persona-emoji', 'aria-hidden': 'true' }, p.emoji),
        h('span', { class: 'persona-main' }, h('span', { class: 'persona-label' }, p.label), h('span', { class: 'persona-sub' }, p.sub))))),
    h('button', { type: 'button', class: 'btn-ghost btn-block', onclick: () => { ui.tab = 'items'; window.scrollTo(0, 0); render(); } }, 'どれでもない・一覧から自分で選ぶ'),
    h('button', { type: 'button', class: 'btn-text', onclick: () => { Object.assign(ui, { tab: 'home', tour: -1 }); render(); } }, '‹ 画面の説明をもう一度見る'),
  ];
}

// 画面説明（スポットライト）。TOUR の各段のあと、初回は「状況に近いものを選ぶ」の案内で終わる
let tourEl = null;
function showTour() {
  tourEl?.remove(); tourEl = null;
  if (ui.tour == null || ui.tab !== 'home') return;
  const first = !state.profile.done;
  const last = TOUR.length; // 初回だけ、最後に案内の段がある
  const end = () => {
    tourEl?.remove(); tourEl = null;
    if (first) Object.assign(ui, { tour: null, tab: 'persona' });
    else Object.assign(ui, { tour: null, tourSample: false });
    window.scrollTo(0, 0);
    render();
  };
  const go = i => { ui.tour = i; showTour(); };
  if (ui.tour < 0) { // まずホームをそのまま見せる
    tourEl = tourOverlay({ intro: true, title: first ? 'これがホームです' : 'これは見本のホームです',
      text: first ? '支払い・手続きを入れると、ここに並びます。まず、画面の見方を順番に説明します。' : '見本の項目を入れたホームで、画面の見方を順番に説明します。見本は保存しません。',
      primary: '説明を始める', onPrimary: () => go(0), secondary: '説明を飛ばす', onSecondary: () => (first ? go(last) : end()) });
    return;
  }
  if (ui.tour >= last) {
    tourEl = tourOverlay({ title: 'まずは項目を入れましょう', text: 'あなたの状況に近いもの（会社員・自営業など）を選ぶと、よくある支払い・手続きを最初から On にして並べます。',
      primary: '状況に近いものを選ぶ', onPrimary: end, secondary: '‹ 戻る', onSecondary: () => go(last - 1) });
    return;
  }
  const t = TOUR[ui.tour];
  const lastStep = ui.tour === last - 1;
  tourEl = tourOverlay({ step: ui.tour, total: last, title: t.title, text: t.text, target: document.querySelector(t.sel), below: !!t.below,
    primary: lastStep && !first ? '説明を終える' : '次へ', onPrimary: () => (lastStep && !first ? end() : go(ui.tour + 1)),
    secondary: '‹ 戻る', onSecondary: () => go(ui.tour - 1) });
}

// ───────────────── 骨組み ─────────────────

const TABS = [['home', 'ホーム'], ['items', '登録'], ['list', '年間リスト'], ['plan', 'ライフプラン'], ['read', '読み物']];

function render() {
  const app = document.getElementById('app');
  const scrollKeep = ui.tab === app.dataset.tab ? window.scrollY : 0;
  app.dataset.tab = ui.tab;
  // 初回は、画面説明（ホーム）→ 状況に近いもの → 候補 →（または一覧から自分で選ぶ）の順。ホーム以外へは行かせない
  if (!state.profile.done && !['home', 'persona', 'intake', 'items'].includes(ui.tab)) { ui.tab = 'home'; ui.tour ??= -1; }
  if (!state.profile.done && ui.tab === 'home') ui.tour ??= -1;
  if (ui.tab !== 'home') { tourEl?.remove(); tourEl = null; }
  if ((!state.profile.done && ui.tab !== 'home') || ui.tab === 'intake') { // 初回の選ぶ画面と質問の答え直し：下タブ・ヘッダーなしで1画面だけ
    const view = ui.tab === 'persona' ? viewPersona : !state.profile.done && ui.tab === 'items' ? viewItems : viewIntake;
    app.replaceChildren(h('main', { class: 'main main-diag' }, view()));
    window.scrollTo(0, scrollKeep);
    return;
  }
  // 画面説明を見本で見せるあいだは、見本の状態で描く（押せないので保存されない。描いたら元に戻す）
  const real = state;
  if (ui.tour != null && ui.tourSample) state = sampleState(TODAY);
  try { renderShell(app); } finally { state = real; }
  window.scrollTo(0, scrollKeep);
  if (ui.tab === 'items' && ui.itemsJump) { // 足すシートの分類から来たとき
    document.getElementById(`group-${ui.itemsJump}`)?.scrollIntoView({ block: 'start' });
    ui.itemsJump = null;
  }
  showTour();
}

function renderShell(app) {
  const views = { home: viewHome, month: viewMonth, items: viewItems, list: viewList, plan: viewPlan, read: viewRead, settings: viewSettings };
  const view = ui.tab.startsWith('about-') ? viewAbout : views[ui.tab];
  const tabOn = ui.tab === 'month' ? 'home' : ui.tab; // 内訳はホームの続き
  app.replaceChildren(
    h('header', { class: 'app-head' },
      h('div', { class: 'brand' }, vest(), h('span', null, 'お金の執事'), h('span', { class: 'brand-sub' }, '支払い・手続きのお知らせ')),
      h('button', { type: 'button', class: 'icon-btn', 'aria-label': '設定', onclick: () => { ui.tab = 'settings'; render(); } }, '⚙')),
    h('main', { class: 'main' }, view()),
    h('nav', { class: 'tabbar', 'aria-label': 'メイン' }, TABS.map(([k, l]) =>
      h('button', { type: 'button', class: tabOn === k ? 'is-on' : '', 'aria-current': tabOn === k ? 'page' : null,
        onclick: () => { ui.tab = k; render(); } }, tabIcon(k), h('span', { class: 'tab-label' }, l)))));
}

render();

if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}
