// 最初の質問の答え → 属性 → 候補の項目（純関数。画面は main.js）。
// 質問は data/intake.js、候補の条件はテンプレートの pick（data/templates.js）。

import { INTAKE_QUESTIONS } from '../data/intake.js';
import { TEMPLATES, CATEGORIES } from '../data/templates.js';

// 答え（{ work:'employee', housing:['rent'], car:true, … }）から立つ属性
export function answerAttrs(answers = {}) {
  const out = new Set();
  for (const q of INTAKE_QUESTIONS) {
    const v = answers[q.key];
    if (q.options[0].value === true) { if (v === true) out.add(q.key); continue; }
    for (const x of Array.isArray(v) ? v : [v]) if (typeof x === 'string' && x !== 'other') out.add(x);
  }
  return out;
}

// pick の条件を満たすか。並べた条件は全部（AND）、中の配列はどれか1つ（OR）、'!x' は「x が立っていない」
export function matchesPick(pick, attrs) {
  if (!Array.isArray(pick) || !pick.length) return false;
  const has = a => (a.startsWith('!') ? !attrs.has(a.slice(1)) : attrs.has(a));
  return pick.every(term => (Array.isArray(term) ? term.some(has) : has(term)));
}

// 候補のテンプレート（分類の順 → テンプレートの順）
export function candidates(answers, templates = TEMPLATES) {
  const attrs = answerAttrs(answers);
  const order = new Map(CATEGORIES.map((c, i) => [c.key, i]));
  return templates.filter(t => matchesPick(t.pick, attrs))
    .map((t, i) => ({ t, i })).sort((a, b) => order.get(a.t.category) - order.get(b.t.category) || a.i - b.i).map(x => x.t);
}

// 答え直しで外れる項目：前の答えでは候補で、今回の答えでは候補でないもの
export function dropped(prevAnswers, answers, templates = TEMPLATES) {
  const now = new Set(candidates(answers, templates).map(t => t.id));
  return candidates(prevAnswers, templates).filter(t => !now.has(t.id));
}

// 質問に答え終わったか（その問いに答えがあるか）。住まいは1つ以上選んでいれば答え済み
export function answered(q, answers = {}) {
  const v = answers[q.key];
  return q.multi ? Array.isArray(v) && v.length > 0 : v !== undefined && v !== null;
}

// 候補の On／Off を項目の一覧に反映する（新しい配列を返す）。
//   On ：無ければ足す。あれば On に戻す（入れた値は残す）
//   Off：あれば Off にする（入れた値は残す）。無ければ足さない
//   候補に出なかった項目には触らない
export function applyPicks(items, picks) {
  const out = items.map(it => ({ ...it }));
  for (const [id, on] of Object.entries(picks)) {
    const it = out.find(x => x.templateId === id);
    if (it) { if (on) delete it.hidden; else it.hidden = true; } else if (on) out.push({ id, templateId: id });
  }
  return out;
}
