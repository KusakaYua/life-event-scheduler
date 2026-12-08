// 診断の最小化と「定期払いの確認」の検算（データの形・古いデータの引き継ぎ・台数の表示・未回答の扱い）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { QUESTIONS, PAYMENT_CHECKS, ALL_QUESTIONS } from '../app/data/diagnosis.js';
import { TEMPLATES } from '../app/data/templates.js';
import { defaultProfile, normalize } from '../app/js/state.js';
import { occurrencesForYear } from '../app/js/schedule.js';

const ctx = p => ({ profile: { ...defaultProfile(), done: true, work: 'employee', housing: 'rent', ...p }, settings: {}, customs: [], thisYear: 2026 });
const ids = p => new Set(occurrencesForYear(2026, ctx(p)).map(o => o.itemId));

test('診断は最小限（お仕事・住まい）。車・収入・転職・引っ越しは定期払いの確認で聞く', () => {
  assert.deepEqual(QUESTIONS.map(q => q.key), ['work', 'housing']);
  for (const k of ['car', 'license', 'furusato', 'insurance', 'jobchange', 'move', 'income']) {
    assert.ok(PAYMENT_CHECKS.some(q => q.key === k), k);
  }
  assert.equal(new Set(ALL_QUESTIONS.map(q => q.key)).size, ALL_QUESTIONS.length);
  // 金額を入れる先の項目は実在し、帯の代表値は正の整数
  for (const q of PAYMENT_CHECKS.filter(x => x.amount)) {
    assert.ok(TEMPLATES.some(t => t.id === q.amount.templateId), q.amount.templateId);
    for (const b of q.amount.bands) assert.ok(Number.isInteger(b.rep) && b.rep > 0, b.label);
  }
});

test('診断だけ終えた直後：定期払いの確認は全部「まだ」で、車などの項目はまだ出ない', () => {
  const p = defaultProfile();
  assert.deepEqual(p.paymentChecks, {});
  for (const q of PAYMENT_CHECKS) assert.equal(p[q.key], null, q.key);
  const got = ids({});
  assert.ok(!got.has('car-tax') && !got.has('license-renewal') && !got.has('insurance-annual'));
  // ふるさと納税をまだ答えていない会社員にも、住民税の決定通知は出す
  assert.ok(got.has('resident-tax-notice-employee'));
  assert.ok(!ids({ furusato: true }).has('resident-tax-notice-employee'));
});

test('古いデータ（診断で全部答えていた人）は、定期払いの確認を答え済みとして引き継ぐ', () => {
  const old = normalize({ profile: { done: true, startedAt: '2026-11-01', car: true, license: true, work: 'employee', housing: 'rent', furusato: false, insurance: false, jobchange: false, move: false } });
  for (const q of PAYMENT_CHECKS) assert.ok(old.profile.paymentChecks[q.key], q.key);
  assert.equal(old.profile.car, true);
  // まだ診断していない人・新しい形のデータはそのまま
  assert.deepEqual(normalize({ profile: { done: false } }).profile.paymentChecks, {});
  assert.deepEqual(normalize({ profile: { done: true, paymentChecks: { car: '2026-12-07' } } }).profile.paymentChecks, { car: '2026-12-07' });
});

test('車の台数：2台以上なら車の項目名に台数を付ける', () => {
  const titles = p => occurrencesForYear(2026, ctx({ car: true, ...p })).filter(o => o.itemId.startsWith('car-')).map(o => o.title);
  assert.ok(titles({ carCount: 1 }).includes('自動車税の納付'));
  assert.ok(titles({ carCount: 2 }).includes('自動車税の納付（2台分）'));
  assert.ok(titles({ carCount: 3 }).every(t => t.endsWith('（3台以上分）')));
  // 免許は車の台数と関係ない
  const lic = occurrencesForYear(2026, ctx({ car: true, carCount: 2, license: true })).find(o => o.itemId === 'license-renewal');
  assert.equal(lic.title, '運転免許の更新');
});

test('設定の答えの一覧で使う短い見出しが、どの質問にもある', () => {
  for (const q of ALL_QUESTIONS) assert.ok(q.short && q.short.length <= 8, q.key);
});
