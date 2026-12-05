// 簡易ライフプラン表の検算。期待値は手計算（式をコメントに書く）。前提を変えたら期待値も直す。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildPlan, elementaryEntryYear, ageAt, categoryOf, lifeEvents } from '../app/js/lifeplan.js';
import { ASSUMPTION, ASSUMPTIONS, INCOME_BANDS, LIVING_BANDS, SAVINGS_BANDS, CATEGORIES } from '../app/data/lifeplan.js';
import { TEMPLATES } from '../app/data/templates.js';
import { QUESTIONS } from '../app/data/diagnosis.js';
import { defaultProfile } from '../app/js/state.js';

const profile = over => ({ ...defaultProfile(), done: true, ...over });
const ctx = (p, settings = {}, customs = []) => ({ profile: profile(p), settings, customs, thisYear: 2026 });
const ZERO = { inflation: 0, wageGrowth: 0, takeHome: 1, savingsReturn: 0, pensionGrowth: 0 };
const me = over => ({ id: 'me', name: '本人', birth: '1990-06-10', relation: 'self', ...over });

test('前提：値と根拠がそろっている（画面にそのまま出すため）', () => {
  assert.deepEqual(ASSUMPTION, { inflation: 0.02, wageGrowth: 0.02, takeHome: 0.82, savingsReturn: 0, pensionGrowth: 0 });
  for (const a of ASSUMPTIONS) {
    assert.ok(a.label && a.basis && a.appliesTo, a.key);
    assert.ok(['ok', 'unverified'].includes(a.review), a.key);
    for (const s of a.sources) assert.match(s.url, /^https:\/\//);
  }
  // 手取り率の根拠：家計調査2024 可処分所得 522,569 ÷ 実収入 636,155
  assert.equal(Math.round(522569 / 636155 * 100) / 100, ASSUMPTION.takeHome);
});

test('帯：代表値は帯の中にある。年収帯は診断と同じ選択肢', () => {
  const inBand = b => {
    const m = b.label.match(/(\d+)〜(\d+)万円/);
    if (m) assert.ok(b.rep >= m[1] * 1e4 && b.rep <= m[2] * 1e4, b.label);
    else if (/未満/.test(b.label)) assert.ok(b.rep < Number(b.label.match(/\d+/)[0]) * 1e4, b.label);
    else assert.ok(b.rep >= Number(b.label.match(/\d+/)[0]) * 1e4, b.label);
  };
  [...INCOME_BANDS, ...LIVING_BANDS, ...SAVINGS_BANDS].forEach(inBand);
  const diag = QUESTIONS.find(q => q.key === 'income').options.map(o => o.value);
  assert.deepEqual(INCOME_BANDS.map(b => b.value), diag);
});

test('年齢：12月31日時点の満年齢', () => {
  assert.equal(ageAt('1990-06-10', 2026), 36);
  assert.equal(ageAt('1990-12-31', 2026), 36);
  assert.equal(ageAt(null, 2026), null);
});

test('小学校入学：1/1〜4/1生まれは6歳になる年、4/2以降はその翌年（学校教育法17条）', () => {
  assert.equal(elementaryEntryYear('2020-01-01'), 2026);
  assert.equal(elementaryEntryYear('2020-04-01'), 2026); // 早生まれの最後
  assert.equal(elementaryEntryYear('2020-04-02'), 2027);
  assert.equal(elementaryEntryYear('2019-12-31'), 2026);
});

test('出来事：子の入学は小学校の6・9・12年後、本人の退職・年金開始。範囲外は出さない', () => {
  const years = Array.from({ length: 30 }, (_, i) => 2024 + i);
  const ev = lifeEvents({ people: [
    { id: 'k', relation: 'child', birth: '2022-04-02' },
    me({ incomeBand: '300-500', pensionPerYear: 1_500_000, retireAge: 60 }),
  ], events: [{ id: 'e1', year: 2030, label: '車の買い替え' }] }, years);
  assert.deepEqual(ev.map(e => `${e.year} ${e.label}`), [
    '2029 小学校入学', '2030 車の買い替え', '2035 中学校入学', '2038 高校入学', '2041 大学等入学', '2050 退職（60歳）',
  ]); // 年金開始 1990+65=2055 は表の範囲（〜2053）の外
});

test('カテゴリ：テンプレート項目はすべて「その他」以外のどれかに入る', () => {
  for (const t of TEMPLATES) assert.notEqual(categoryOf(t.id), 'other', t.id);
  assert.equal(categoryOf('c1', 'custom'), 'other');
  assert.ok(CATEGORIES.some(c => c.key === 'car' && c.label === '車両'));
});

test('計算例：会社員・車あり（前提は既定値）。手計算と一致する', () => {
  const settings = { 'car-tax': { amount: 34500 }, 'car-inspection': { month: 6, every: 2, baseYear: 2027, amount: 100000 } };
  const r = buildPlan({
    input: { people: [me({ incomeBand: '500-800' })], livingBand: '25-30', savingsBand: '300-500', events: [] },
    ctx: ctx({ car: true, work: 'employee', income: '500-800' }, settings), today: '2026-12-05',
  });
  assert.equal(r.years[0], 2024);            // 過去2年から
  assert.equal(r.years.at(-1), 2080);        // 本人90歳の年まで
  assert.equal(r.remainMonths, 1);           // 12月だけ
  // 2026（残り1か月）：収入 6,500,000×0.82÷12 = 444,167 / 生活費 275,000 / 自動車税（5月）は済んだので入れない
  assert.equal(r.income.total[2026], 444167);
  assert.equal(r.expense.total[2026], 275000);
  assert.equal(r.balance[2026], 4_000_000 + 444167 - 275000);
  // 2027：収入 6,500,000×0.82×1.02 = 5,436,600 / 支出 275,000×12×1.02 + 34,500×1.02 + 100,000×1.02 = 3,366,000+35,190+102,000
  assert.equal(r.income.total[2027], 5436600);
  assert.equal(r.expense.total[2027], 3503190);
  assert.equal(r.balance[2027], 4169167 + 5436600 - 3503190);
  // 2028：車検は2年ごとなので無い。自動車税 34,500×1.02² = 35,893.8 → 35,894
  assert.equal(r.expense.total[2028], Math.round(3_300_000 * 1.0404) + 35894);
  // 退職（2055＝65歳）から収入0。年金未入力の注意が出る
  assert.equal(r.income.total[2054] > 0, true);
  assert.equal(r.income.total[2055], 0);
  assert.ok(r.warnings.some(w => /年金の見込額が入っていない/.test(w)));
  // 車両カテゴリに2項目（自動車税・車検）が流れている
  const car = r.expense.categories.find(c => c.key === 'car');
  assert.deepEqual(car.items.map(i => i.label), ['自動車税の納付', '車検']);
  assert.equal(car.values[2027], 35190 + 102000);
});

test('前提0%で数式だけを確かめる：残高＝前年末＋収入−支出、年金は開始年齢から', () => {
  const r = buildPlan({
    input: { people: [me({ incomeBand: 'u300', retireAge: 60, pensionPerYear: 1_200_000, pensionStartAge: 65 })],
      livingBand: 'u15', savingsBand: 'u100', events: [{ id: 'e', year: 2030, label: '車の買い替え', amount: 2_000_000 }] },
    ctx: ctx({}), today: '2026-01-15', rates: ZERO,
  });
  assert.equal(r.remainMonths, 12);
  assert.equal(r.income.total[2026], 2_500_000);
  assert.equal(r.expense.total[2026], 1_500_000);
  assert.equal(r.balance[2026], 500_000 + 1_000_000);
  assert.equal(r.expense.total[2030], 1_500_000 + 2_000_000);            // イベント費用
  assert.equal(r.income.total[2049], 2_500_000);                           // 59歳
  assert.equal(r.income.total[2050], 0);                                   // 60歳で退職
  assert.equal(r.income.total[2055], 1_200_000);                           // 65歳から年金
  for (let y = 2027; y <= 2080; y++) assert.equal(r.balance[y], r.balance[y - 1] + r.net[y], String(y));
  assert.ok(!r.warnings.some(w => /年金/.test(w)));
});

test('貯蓄が尽きる最初の年を出す', () => {
  const r = buildPlan({
    input: { people: [me({ incomeBand: 'u300' })], livingBand: 'o40', savingsBand: 'u100', events: [] },
    ctx: ctx({}), today: '2026-01-15', rates: ZERO,
  });
  // 収入 2,500,000 − 支出 5,400,000 = −2,900,000/年。50万から始めて2026年末で −2,400,000
  assert.equal(r.firstShort, 2026);
});

test('入力が無いときは0円で計算し、何が足りないかを知らせる', () => {
  const r = buildPlan({ input: { people: [], events: [] }, ctx: ctx({}), today: '2026-12-05' });
  assert.equal(r.balance[2026], 0);
  assert.equal(r.years.at(-1), 2026 + 40); // 生年月日が無ければ40年先まで
  assert.equal(r.warnings.length, 3);      // 収入・生活費・貯蓄
});

test('運用利回りは前年末の残高にかかる', () => {
  const r = buildPlan({
    input: { people: [], livingBand: null, savingsBand: '1000-2000', events: [] },
    ctx: ctx({}), today: '2026-01-15', rates: { ...ZERO, savingsReturn: 0.01 },
  });
  assert.equal(r.balance[2026], 15_150_000);
  assert.equal(r.balance[2027], Math.round(15_150_000 * 1.01));
});

test('金額が入っていない支払い（納付・更新型）だけを数えて知らせる', () => {
  const r = buildPlan({
    input: { people: [], events: [] }, ctx: ctx({ car: true, work: 'employee' }, { 'car-tax': { amount: 34500 } }), today: '2026-12-05',
  });
  // 車あり：自動車税（入力済み）・車検・任意保険（未入力）。年末調整などの手続きは数えない
  assert.ok(r.warnings.some(w => w === '金額が入っていない支払いが2件あります（表には入っていません。項目を押して金額を入れると流れます）'));
});

test('保存データ：ライフプランの入力は壊れた形でも既定の形に直る', async () => {
  const { normalize, defaultState } = await import('../app/js/state.js');
  assert.deepEqual(defaultState().lifeplan, { people: [], livingBand: null, savingsBand: null, events: [] });
  const n = normalize({ lifeplan: { people: [{ name: 'a', birth: '1990-01-01', relation: 'boss', pensionPerYear: 1.5 }, 3], events: [{ year: '2030' }, { year: 2030, label: 'x', amount: 100 }] } });
  assert.equal(n.lifeplan.people.length, 1);
  assert.equal(n.lifeplan.people[0].relation, 'other');
  assert.equal(n.lifeplan.people[0].pensionPerYear, null); // 円の整数以外は捨てる
  assert.ok(n.lifeplan.people[0].id);
  assert.deepEqual(n.lifeplan.events.map(e => e.year), [2030]);
  assert.equal(normalize({}).lifeplan.livingBand, null);
});

test('CSV：見出しに年、過去の年のお金は空欄、カンマを含む名前はくくる', async () => {
  const { planToCsv } = await import('../app/js/lifeplan.js');
  const r = buildPlan({
    input: { people: [me({ name: 'a,b', incomeBand: 'u300' })], livingBand: 'u15', savingsBand: 'u100', events: [] },
    ctx: ctx({}), today: '2026-01-15', rates: ZERO,
  });
  const lines = planToCsv(r).trim().split('\r\n');
  assert.equal(lines[0].split(',').slice(0, 4).join(','), '項目,2024,2025,2026');
  assert.match(lines[1], /^"a,b（年齢）",34,35,36,/);
  const bal = lines.find(l => l.startsWith('貯蓄残高')).split(',');
  assert.deepEqual(bal.slice(1, 4), ['', '', '1500000']);
});
