import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  matches, occursInYear, firstYearOnOrAfter, occurrencesForYear, nextUp, overdue,
  monthSummary, noticeDates, pendingNotices, dueIso, startIso,
} from '../app/js/schedule.js';
import { addDays, clampDay, daysBetween } from '../app/js/dates.js';
import { TEMPLATES, NOTIFY_PRESETS } from '../app/data/templates.js';
import { QUESTIONS } from '../app/data/diagnosis.js';
import { defaultProfile } from '../app/js/state.js';

const profile = over => ({ ...defaultProfile(), done: true, ...over });
const ctx = (p, extra = {}) => ({ profile: profile(p), settings: {}, customs: [], thisYear: 2026, ...extra });

test('日付：月末の丸めと年またぎ', () => {
  assert.equal(clampDay(2026, 2, 31), 28);
  assert.equal(clampDay(2028, 2, 31), 29); // うるう年
  assert.equal(addDays('2026-12-25', 14), '2027-01-08');
  assert.equal(addDays('2026-03-01', -1), '2026-02-28');
  assert.equal(daysBetween('2026-12-31', '2027-01-01'), 1);
});

test('n年ごとの判定：基準年より前の年でも正しい（負の剰余）', () => {
  assert.equal(occursInYear(2, 2026, 2026), true);
  assert.equal(occursInYear(2, 2026, 2027), false);
  assert.equal(occursInYear(2, 2026, 2024), true);
  assert.equal(occursInYear(2, 2026, 2025), false);
  assert.equal(occursInYear(3, 2025, 2028), true);
  assert.equal(occursInYear(1, 2020, 2031), true);
});

test('開始年：過去の基準年から今年以降で最初の該当年を出す', () => {
  assert.equal(firstYearOnOrAfter(2, 2023, 2026), 2027);
  assert.equal(firstYearOnOrAfter(2, 2024, 2026), 2026);
  assert.equal(firstYearOnOrAfter(5, 2030, 2026), 2030);
  assert.equal(firstYearOnOrAfter(1, 2020, 2026), 2026);
});

test('条件一致：AND・配列', () => {
  assert.equal(matches({ car: true, housing: 'rent' }, { car: true, housing: 'rent' }), true);
  assert.equal(matches({ car: true, housing: 'rent' }, { car: true, housing: 'own' }), false);
  assert.equal(matches({ housing: ['rent', 'own'] }, { housing: 'own' }), true);
  assert.equal(matches(undefined, {}), true);
});

test('診断→リスト：車なし・会社員だと自動車税は出ず、年末調整は出る', () => {
  const ids = occurrencesForYear(2026, ctx({ car: false, work: 'employee' })).map(o => o.itemId);
  assert.ok(!ids.includes('car-tax'));
  assert.ok(ids.includes('year-end-adjustment'));
  assert.ok(!ids.includes('tax-return-self'));
});

test('固定資産税は4期に分かれ、日付順に並ぶ', () => {
  const occ = occurrencesForYear(2026, ctx({ housing: 'own' })).filter(o => o.itemId === 'property-tax');
  assert.deepEqual(occ.map(o => o.m), [2, 4, 7, 12]);
  assert.equal(occ[0].title, '固定資産税・都市計画税（第4期）');
  assert.equal(new Set(occ.map(o => o.key)).size, 4);
});

test('利用者設定の周期：車検2年ごと、基準年と違う年には出ない', () => {
  const settings = { 'car-inspection': { month: 9, baseYear: 2027 } };
  const y26 = occurrencesForYear(2026, ctx({ car: true }, { settings })).filter(o => o.itemId === 'car-inspection');
  const y27 = occurrencesForYear(2027, ctx({ car: true }, { settings })).filter(o => o.itemId === 'car-inspection');
  assert.equal(y26.length, 0);
  assert.equal(y27.length, 1);
  assert.equal(y27[0].m, 9);
});

test('月が未設定の項目は今年だけ「日付未定」で出る', () => {
  const c = ctx({ car: true });
  const undated26 = occurrencesForYear(2026, c).filter(o => o.itemId === 'car-insurance');
  const undated27 = occurrencesForYear(2027, c).filter(o => o.itemId === 'car-insurance');
  assert.equal(undated26.length, 1);
  assert.equal(undated26[0].m, null);
  assert.equal(undated27.length, 0);
});

test('転職：退職日から14日後に健康保険の切り替え、年をまたいでも正しい年に出る', () => {
  const c = ctx({ jobchange: true, eventDates: { jobchange: '2026-12-25', move: null } });
  const y27 = occurrencesForYear(2027, c).filter(o => o.itemId === 'job-health-insurance');
  assert.equal(y27.length, 1);
  assert.equal(startIso(y27[0]), '2027-01-08');
  const y26 = occurrencesForYear(2026, c).filter(o => o.itemId === 'job-resident-tax');
  assert.equal(startIso(y26[0]), '2026-12-11'); // 14日前
});

test('転職：日付が未定なら「日付未定」として今年だけ出る', () => {
  const occ = occurrencesForYear(2026, ctx({ jobchange: true })).filter(o => o.itemId === 'job-pension');
  assert.equal(occ.length, 1);
  assert.equal(occ[0].needsEventDate, 'jobchange');
});

test('非表示にした項目は出ない', () => {
  const occ = occurrencesForYear(2026, ctx({ car: true }, { settings: { 'car-tax': { hidden: true } } }));
  assert.ok(!occ.some(o => o.itemId === 'car-tax'));
});

test('カスタム項目：1回切り・毎年・2年ごと', () => {
  const customs = [
    { id: 'cu-a', title: '一回', freq: 'once', month: 4, day: 10, year: 2027, preset: 'standard' },
    { id: 'cu-b', title: '毎年', freq: 'yearly', month: 6, year: 2026, preset: 'early' },
    { id: 'cu-c', title: '隔年', freq: 'biennial', month: 8, year: 2025, preset: 'strict' },
  ];
  const ids = y => occurrencesForYear(y, ctx({}, { customs })).map(o => o.itemId);
  assert.deepEqual(ids(2026).filter(i => i.startsWith('cu-')), ['cu-b']);
  assert.deepEqual(ids(2027).filter(i => i.startsWith('cu-')), ['cu-a', 'cu-b', 'cu-c']);
});

test('日が未定の項目：並びは月初、期限判定は月末', () => {
  const o = { y: 2026, m: 11, d: null };
  assert.equal(startIso(o), '2026-11-01');
  assert.equal(dueIso(o), '2026-11-30');
});

test('次の支払い：チェック済みは飛ばし、年をまたいで探す', () => {
  const c = ctx({ furusato: true, work: 'employee' });
  const first = nextUp(c, {}, '2026-12-20');
  assert.equal(first.itemId, 'furusato-deadline');
  const second = nextUp(c, { [first.key]: '2026-12-20' }, '2026-12-20');
  assert.equal(second.itemId, 'furusato-onestop');
  assert.equal(second.y, 2027);
});

test('期限切れ：未チェックで期限を過ぎたものだけ', () => {
  const c = ctx({ car: true });
  const occ = occurrencesForYear(2026, c);
  const carTax = occ.find(o => o.itemId === 'car-tax');
  assert.ok(overdue(occ, {}, '2026-06-01').some(o => o.itemId === 'car-tax'));
  assert.ok(!overdue(occ, { [carTax.key]: '2026-05-20' }, '2026-06-01').some(o => o.itemId === 'car-tax'));
  // 使い始める前に期限が来たものは数えない
  assert.ok(!overdue(occ, {}, '2026-06-01', '2026-06-01').some(o => o.itemId === 'car-tax'));
  assert.ok(overdue(occ, {}, '2026-06-01', '2026-05-01').some(o => o.itemId === 'car-tax'));
});

test('月別集計：入力済みの金額だけ合計（未入力を0円と推測しない）', () => {
  const settings = { 'car-tax': { amount: 34500 } };
  const occ = occurrencesForYear(2026, ctx({ car: true }, { settings }));
  const may = monthSummary(occ, {})[4];
  assert.equal(may.amount, 34500);
  assert.equal(may.amountCount, 1);
  assert.equal(may.count, 1);
});

test('通知日：型どおりの日数前。チェックで止まる', () => {
  const occ = occurrencesForYear(2026, ctx({ car: true }));
  const carTax = occ.find(o => o.itemId === 'car-tax');
  assert.deepEqual(noticeDates(carTax).map(n => n.date), ['2026-05-06', '2026-05-24']);
  const p = pendingNotices([carTax], {}, '2026-05-10');
  assert.deepEqual(p.map(n => n.date), ['2026-05-24']);
  assert.equal(pendingNotices([carTax], { [carTax.key]: '2026-05-08' }, '2026-05-10').length, 0);
});

test('テンプレートの整合性：ID重複なし・型と条件キーが正しい・月日が実在', () => {
  const ids = TEMPLATES.map(t => t.id);
  assert.equal(new Set(ids).size, ids.length);
  const keys = new Set([...QUESTIONS.map(q => q.key)]);
  for (const t of TEMPLATES) {
    assert.ok(NOTIFY_PRESETS[t.kind], `${t.id}: kind`);
    for (const k of Object.keys(t.when || {})) assert.ok(keys.has(k), `${t.id}: when.${k}`);
    if (t.schedule.type === 'fixed') {
      for (const dt of t.schedule.dates) {
        assert.ok(dt.m >= 1 && dt.m <= 12, `${t.id}: m`);
        if (dt.d != null) assert.ok(dt.d >= 1 && dt.d <= clampDay(2026, dt.m, 31), `${t.id}: d`);
      }
    }
    if (t.schedule.type === 'event') assert.ok(['jobchange', 'move'].includes(t.schedule.event), `${t.id}: event`);
  }
});
