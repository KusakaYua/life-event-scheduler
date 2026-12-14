// 入口：ホームの画面説明（スポットライト）と「あなたの状況に近いもの」のパターン。
// 初回は空のホームで説明し、設定の「画面の説明を見る」からは見本入りのホームで説明する（見本は保存しない）。
import { h } from './dom.js';
import { defaultState } from './state.js';
import { candidates, applyPicks } from './intake.js';
import { CATEGORIES } from '../data/templates.js';

// 状況に近いもの。answers は「最初の質問」の答えの形（候補の出し方は intake.js をそのまま使う）。
// 生命保険・医療保険は入っている人が多いので On、ふるさと納税は Off で並べる（extra）
const COMMON = { spouse: null, child: null, insurance: true, furusato: false };
export const PERSONAS = [
  { key: 'employee-rent', emoji: '🏢', label: '会社員（賃貸）', sub: '年末調整・住民税の通知・賃貸の更新・火災保険など',
    answers: { ...COMMON, work: 'employee', housing: 'rent', car: false } },
  { key: 'employee-own-car', emoji: '🏠', label: '会社員（持ち家・車あり）', sub: '固定資産税・自動車税・車検・自動車保険など',
    answers: { ...COMMON, work: 'employee', housing: 'own', car: true } },
  { key: 'side', emoji: '💼', label: '会社員＋副業', sub: '確定申告・住民税（自分で納める分）など',
    answers: { ...COMMON, work: 'side', housing: 'rent', car: false } },
  { key: 'self', emoji: '🧾', label: '自営業', sub: '確定申告・予定納税・個人事業税・国民年金など',
    answers: { ...COMMON, work: 'self', housing: 'rent', car: false } },
];

// パターンを選んだときの並び：パターンの候補は On、よくあるほかの項目（車・ふるさと納税）は Off で足して並べる。
// ふるさと納税ありで入れ替わる項目（住民税の決定通知 → 控除を確認）があるので、両方の候補を合わせる（どちらからも落とさない）
export function personaPicks(p) {
  const base = candidates(p.answers);
  const on = new Set(base.map(t => t.id));
  const extra = candidates({ ...p.answers, car: true, furusato: true }).filter(t => !on.has(t.id));
  const order = new Map(CATEGORIES.map((c, i) => [c.key, i]));
  const list = [...base, ...extra].map((t, i) => ({ t, i })).sort((a, b) => order.get(a.t.category) - order.get(b.t.category) || a.i - b.i).map(x => x.t);
  return { list, picks: Object.fromEntries(list.map(t => [t.id, on.has(t.id)])) };
}

// 説明の見本（会社員・持ち家・車あり・ふるさと納税あり）。画面に出すだけで保存しない
export function sampleState(today) {
  const s = defaultState();
  const p = PERSONAS.find(x => x.key === 'employee-own-car');
  const ids = candidates({ ...p.answers, furusato: true }).map(t => t.id);
  s.items = applyPicks([], Object.fromEntries(ids.map(id => [id, true])));
  const amounts = { 'car-tax': 30500, 'car-inspection': 80000, 'car-insurance': 52000, 'insurance-annual': 38000, 'property-tax': 24000 };
  s.items = s.items.map(it => amounts[it.templateId] ? { ...it, amount: amounts[it.templateId] } : it);
  s.profile = { ...s.profile, done: true, startedAt: today };
  return s;
}

// 画面説明の順番。sel が無い段は画面の真ん中に出す（最後のまとめ）
export const TOUR = [
  { sel: '.hero', below: true, title: 'その月の支払い・手続き', text: 'その月に払うお金の合計と、次の支払いです。押すと、その月の内訳が開きます。' },
  { sel: '.chart-card', below: true, title: '年間の支払い', text: '1年分の支払いを棒で見られます。棒を押すと、上の箱がその月に切り替わります。' },
  { sel: '.tl-card', title: 'タイムライン', text: 'これからの支払い・手続きを、期限の近い順に並べます。' },
  { sel: '.tabbar', title: '下のタブ', text: '「登録」で項目の On／Off、「年間リスト」で1年の一覧、「ライフプラン」で将来の見通しを見られます。' },
];

// スポットライト：説明する場所以外を暗くして、吹き出しで説明する。
//   吹き出しは深緑の地に白い文字（説明される枠は白地に金の線なので、見た目で分ける）。しっぽで説明している場所を指す
//   below の段は、説明する場所のすぐ下に吹き出しを出す。それ以外は画面の下（下のタブのすぐ上）に出す。
//   段が進むと「次へ」が上から下へ移り、下で止まる（指を上へ戻さない）。説明する場所は画面の上の方へスクロールして見せる
//   intro: 暗くせずに画面をそのまま見せ、下に「説明を始める」の吹き出しだけ出す
// 戻り値の remove() で消す。画面の大きさが変わったら置き直す
export function tourOverlay({ step, total, title, text, target, below = false, intro = false, primary, onPrimary, secondary, onSecondary }) {
  const PAD = 6, GAP = 18;
  const hole = h('div', { class: 'tour-hole' });
  const tail = h('span', { class: 'tour-tail', 'aria-hidden': 'true' });
  const card = h('div', { class: 'tour-card', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'tour-title' }, tail,
    total ? h('p', { class: 'tour-step' }, `${step + 1} / ${total}`) : null,
    h('h2', { id: 'tour-title', class: 'tour-title' }, title),
    h('p', { class: 'tour-text' }, text),
    h('div', { class: 'tour-nav' },
      secondary ? h('button', { type: 'button', class: 'btn-text', onclick: onSecondary }, secondary) : h('span'),
      h('button', { type: 'button', class: 'btn-primary', onclick: onPrimary }, primary)));
  const root = h('div', { class: `tour${intro ? ' is-intro' : ''}` }, hole, card);

  const place = () => {
    const vh = window.innerHeight;
    const bar = document.querySelector('.tabbar')?.getBoundingClientRect();
    const cardTop = (bar ? bar.top : vh) - card.offsetHeight - 12; // 下に出すときの位置（これより下には出さない）
    card.style.top = `${cardTop}px`;
    tail.hidden = !target;
    hole.hidden = !target;
    root.classList.toggle('is-center', !target && !intro); // 場所の無い段（最後のまとめ）は全体を暗く
    if (!target) return;
    const inBar = target.closest('.tabbar') || target.classList.contains('tabbar');
    if (!inBar) { // 説明する場所を、ヘッダーの下〜吹き出しの上の間に入れる
      const head = document.querySelector('.app-head')?.getBoundingClientRect().bottom ?? 0;
      const r0 = target.getBoundingClientRect();
      const room = cardTop - GAP - PAD - (head + PAD + 8);
      const y = below || r0.height > room ? r0.top - (head + PAD + 8) : r0.top - (head + PAD + 8) - (room - r0.height) / 2;
      window.scrollTo(0, window.scrollY + y);
    }
    const r = target.getBoundingClientRect();
    Object.assign(hole.style, { top: `${r.top - PAD}px`, left: `${r.left - PAD}px`, width: `${r.width + PAD * 2}px`, height: `${r.height + PAD * 2}px` });
    if (below) card.style.top = `${Math.min(r.bottom + PAD + GAP, cardTop)}px`;
    card.classList.toggle('is-above', !!inBar); // 下のタブを指すときは、しっぽを下に
    // しっぽは説明している場所の左寄り（3割の所）を指す。吹き出しの角にかからないように寄せる
    const c = card.getBoundingClientRect();
    tail.style.left = `${Math.min(Math.max(r.left + r.width * 0.3 - c.left, 20), c.width - 36)}px`;
  };
  document.body.append(root);
  document.documentElement.classList.add('is-touring');
  place();
  window.addEventListener('resize', place);
  card.querySelector('.btn-primary').focus({ preventScroll: true });
  return { remove() { window.removeEventListener('resize', place); root.remove(); document.documentElement.classList.remove('is-touring'); } };
}
