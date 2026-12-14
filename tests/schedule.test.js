import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  matches, occursInYear, firstYearOnOrAfter, occurrencesForYear, nextUp, upcoming, overdue, validNotify,
  monthSummary, noticeDates, noticeRule, pendingNotices, dueIso, startIso,
  holidayDataCovers, needsHolidayWarning,
} from '../app/js/schedule.js';
import { addDays, addMonths, clampDay, daysBetween, nextBusinessDay, weekday } from '../app/js/dates.js';
import { TEMPLATES, NOTIFY_PRESETS, TEMPLATE_GROUPS } from '../app/data/templates.js';
import { HOLIDAYS, HOLIDAY_YEARS } from '../app/data/holidays.js';
import { ALL_QUESTIONS as QUESTIONS } from '../app/data/diagnosis.js';
import { defaultProfile } from '../app/js/state.js';

const profile = over => ({ ...defaultProfile(), done: true, ...over });
const ctx = (p, extra = {}) => ({ profile: profile(p), settings: {}, customs: [], thisYear: 2026, ...extra });
const find = (occs, id) => occs.find(o => o.itemId === id);

test('日付：月末の丸め・年またぎ・1か月後', () => {
  assert.equal(clampDay(2026, 2, 31), 28);
  assert.equal(clampDay(2028, 2, 31), 29); // うるう年
  assert.equal(addDays('2026-12-25', 14), '2027-01-08');
  assert.equal(addDays('2026-03-01', -1), '2026-02-28');
  assert.equal(daysBetween('2026-12-31', '2027-01-01'), 1);
  assert.equal(addMonths('2027-01-31', 1), '2027-02-28');
  assert.equal(addMonths('2027-03-31', -2), '2027-01-31');
  assert.equal(weekday('2026-03-15'), 0); // 日曜
});

test('翌開庁日：土日・祝日・連休・年末年始', () => {
  assert.equal(nextBusinessDay('2026-03-15', HOLIDAYS), '2026-03-16'); // 日曜 → 月曜
  assert.equal(nextBusinessDay('2027-03-15', HOLIDAYS), '2027-03-15'); // 平日はそのまま
  assert.equal(nextBusinessDay('2027-05-01', HOLIDAYS), '2027-05-06'); // 土日＋GW
  assert.equal(nextBusinessDay('2026-12-29', HOLIDAYS), '2027-01-04'); // 年末年始
  assert.equal(nextBusinessDay('2026-09-19', HOLIDAYS), '2026-09-24'); // 土日＋敬老の日＋国民の休日＋秋分の日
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

test('免許：車がなくても免許があれば更新が出る（既定5年）', () => {
  const occ = occurrencesForYear(2026, ctx({ car: false, license: true }));
  const lic = find(occ, 'license-renewal');
  assert.ok(lic);
  assert.equal(lic.every, 5);
  assert.ok(!occurrencesForYear(2026, ctx({ car: true, license: false })).some(o => o.itemId === 'license-renewal'));
});

test('法定の期限は休日なら翌開庁日へ延び、元の日付を残す', () => {
  const y26 = find(occurrencesForYear(2026, ctx({ work: 'self' })), 'tax-return-self');
  assert.equal(startIso(y26), '2026-03-16');
  assert.equal(y26.rolled, true);
  assert.deepEqual(y26.nominal, { y: 2026, m: 3, d: 15 });
  const y27 = find(occurrencesForYear(2027, ctx({ work: 'self' })), 'tax-return-self');
  assert.equal(startIso(y27), '2027-03-15');
  assert.equal(y27.rolled, false);
  // ふるさと納税の年内締切は延ばさない（寄附の年が変わるため）
  const furu = find(occurrencesForYear(2027, ctx({ furusato: true })), 'furusato-deadline');
  assert.equal(startIso(furu), '2027-12-31');
});

test('固定資産税は4期に分かれ、日付順に並ぶ。通知書の日付で直せる', () => {
  const occ = occurrencesForYear(2026, ctx({ housing: 'own' })).filter(o => o.itemId === 'property-tax');
  assert.deepEqual(occ.map(o => o.m), [2, 4, 7, 12]);
  assert.equal(occ[0].title, '固定資産税・都市計画税（第4期）');
  assert.equal(occ[0].installments, 4);
  const settings = { 'property-tax': { dates: [{ m: 5, d: 31 }, { m: 7, d: 31 }, { m: 12, d: 25 }, { m: 2, d: 31 }] } };
  const fixed = occurrencesForYear(2026, ctx({ housing: 'own' }, { settings })).filter(o => o.itemId === 'property-tax');
  assert.deepEqual(fixed.map(o => startIso(o)), ['2026-02-28', '2026-05-31', '2026-07-31', '2026-12-25']);
});

test('利用者設定の周期：車検2年ごと、基準年と違う年には出ない。2/31は月末に丸めて表示', () => {
  const settings = { 'car-inspection': { month: 2, day: 31, baseYear: 2027 } };
  const y26 = occurrencesForYear(2026, ctx({ car: true }, { settings })).filter(o => o.itemId === 'car-inspection');
  const y27 = occurrencesForYear(2027, ctx({ car: true }, { settings })).filter(o => o.itemId === 'car-inspection');
  const y29 = occurrencesForYear(2029, ctx({ car: true }, { settings })).filter(o => o.itemId === 'car-inspection');
  assert.equal(y26.length, 0);
  assert.equal(y27[0].d, 28);
  assert.equal(y29[0].d, 28);
  const y31 = occurrencesForYear(2028, ctx({ car: true }, { settings: { 'car-inspection': { month: 2, day: 31, baseYear: 2028 } } }));
  assert.equal(find(y31, 'car-inspection').d, 29); // うるう年
});

test('月が未設定の項目は今年だけ「日付未定」で出る', () => {
  const c = ctx({ car: true });
  assert.equal(find(occurrencesForYear(2026, c), 'car-insurance').m, null);
  assert.equal(find(occurrencesForYear(2027, c), 'car-insurance'), undefined);
});

test('転職：健康保険は切り替え先ごとに期限が違う（扶養+6日・国保+15日・任意継続+21日）', () => {
  const c = ctx({ jobchange: true, eventDates: { jobchange: '2026-12-25', move: null } });
  const all = [...occurrencesForYear(2026, c), ...occurrencesForYear(2027, c)];
  assert.equal(startIso(find(all, 'job-health-dependent')), '2026-12-31');
  assert.equal(startIso(find(all, 'job-health-nhi')), '2027-01-09');
  assert.equal(startIso(find(all, 'job-health-voluntary')), '2027-01-15');
  assert.equal(startIso(find(all, 'job-pension')), '2027-01-09');
  assert.equal(startIso(find(all, 'job-resident-tax')), '2026-12-11'); // 14日前
  assert.equal(startIso(find(all, 'job-withholding-slip')), '2027-01-25'); // 1か月後
});

test('手続型：出来事の後に期限が来るものは「出来事の日＋期限3日前」に通知', () => {
  const c = ctx({ jobchange: true, eventDates: { jobchange: '2027-03-31', move: null } });
  const nhi = find(occurrencesForYear(2027, c), 'job-health-nhi');
  assert.deepEqual(noticeDates(nhi).map(n => n.date), ['2027-03-31', '2027-04-12']);
  assert.match(noticeRule(nhi), /出来事の日/);
  const slip = find(occurrencesForYear(2027, c), 'job-withholding-slip');
  assert.equal(startIso(slip), '2027-04-30');
  assert.equal(noticeDates(slip)[0].date, '2027-03-31');
  // 出来事の前に期限が来るもの（住民税の確認）は手続型の既定（14日前・3日前）
  const rt = find(occurrencesForYear(2027, c), 'job-resident-tax');
  assert.deepEqual(rt.notifyDaysBefore, NOTIFY_PRESETS.procedure.daysBefore);
});

test('転職：予定日を変えてもチェックのキーは変わらない', () => {
  const a = find(occurrencesForYear(2027, ctx({ jobchange: true, eventDates: { jobchange: '2027-03-31' } })), 'job-pension');
  const b = find(occurrencesForYear(2027, ctx({ jobchange: true, eventDates: { jobchange: '2027-04-30' } })), 'job-pension');
  assert.equal(a.key, b.key);
});

test('転職：日付が未定なら「日付未定」として今年だけ出る', () => {
  const o = find(occurrencesForYear(2026, ctx({ jobchange: true })), 'job-pension');
  assert.equal(o.needsEventDate, 'jobchange');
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

test('日が未定の項目：並びと通知は月初、期限判定は月末。通知の説明もそれに合わせる', () => {
  const o = find(occurrencesForYear(2026, ctx({ work: 'employee' })), 'year-end-adjustment');
  assert.equal(startIso(o), '2026-11-01');
  assert.equal(dueIso(o), '2026-11-30');
  assert.equal(noticeDates(o)[0].date, '2026-10-02');
  assert.match(noticeRule(o), /11月1日の30日前・7日前/);
});

test('次の支払い：期限の早い順。「12月中」より12/14期限が先', () => {
  const settings = { 'car-inspection': { month: 12, day: 14, baseYear: 2026 }, 'insurance-annual': { month: 12 } };
  const n = nextUp(ctx({ car: true, insurance: true }, { settings }), {}, '2026-12-05');
  assert.equal(n.itemId, 'car-inspection');
});

test('次の支払い：チェック済みは飛ばし、年をまたいで探す', () => {
  const c = ctx({ furusato: true, work: 'employee' });
  const first = nextUp(c, {}, '2026-12-20');
  assert.equal(first.itemId, 'furusato-deadline');
  const second = nextUp(c, { [first.key]: '2026-12-20' }, '2026-12-20');
  assert.equal(second.itemId, 'furusato-onestop');
  assert.equal(second.y, 2027);
});

test('次の支払い：5年ごとの項目だけでも見つかる', () => {
  const c = ctx({ license: true }, { settings: { 'license-renewal': { month: 3, day: 1, every: 5, baseYear: 2031 } } });
  const n = nextUp(c, {}, '2026-12-05');
  assert.equal(n.itemId, 'license-renewal');
  assert.equal(n.y, 2031);
});

test('タイムライン：期限の早い順に件数ぶん。チェック済みは飛ばし、年をまたぐ。先頭は nextUp と同じ', () => {
  const c = ctx({ furusato: true, work: 'employee' });
  const list = upcoming(c, {}, '2026-12-20', 3);
  assert.equal(list.length, 3);
  assert.deepEqual(list.map(o => o.itemId).slice(0, 2), ['furusato-deadline', 'furusato-onestop']);
  assert.equal(list[0].key, nextUp(c, {}, '2026-12-20').key);
  for (let i = 1; i < list.length; i++) assert.ok(dueIso(list[i - 1]) <= dueIso(list[i]));
  const skipped = upcoming(c, { [list[0].key]: '2026-12-20' }, '2026-12-20', 3);
  assert.equal(skipped[0].key, list[1].key);
});

test('期限切れ：未チェックで期限を過ぎたものだけ。使い始める前と該当者のみは数えない', () => {
  const occ = occurrencesForYear(2026, ctx({ car: true }));
  const carTax = find(occ, 'car-tax');
  assert.equal(startIso(carTax), '2026-06-01'); // 5/31 が日曜のため延長
  assert.ok(overdue(occ, {}, '2026-06-10').some(o => o.itemId === 'car-tax'));
  assert.ok(!overdue(occ, { [carTax.key]: '2026-05-20' }, '2026-06-10').some(o => o.itemId === 'car-tax'));
  assert.ok(!overdue(occ, {}, '2026-06-10', '2026-06-05').some(o => o.itemId === 'car-tax'));
  const self = occurrencesForYear(2026, ctx({ work: 'self' }));
  assert.ok(!overdue(self, {}, '2026-12-05').some(o => o.itemId === 'prepaid-income-tax'));
});

test('月別集計：入力済みの金額だけ合計（未入力を0円と推測しない）', () => {
  const settings = { 'car-tax': { amount: 34500 } };
  const occ = occurrencesForYear(2027, ctx({ car: true }, { settings }));
  const may = monthSummary(occ, {})[4];
  assert.equal(may.amount, 34500);
  assert.equal(may.amountCount, 1);
});

test('通知日：型どおりの日数前。チェックで止まる', () => {
  const carTax = find(occurrencesForYear(2027, ctx({ car: true })), 'car-tax');
  assert.deepEqual(noticeDates(carTax).map(n => n.date), ['2027-05-06', '2027-05-24']);
  assert.deepEqual(pendingNotices([carTax], {}, '2027-05-10').map(n => n.date), ['2027-05-24']);
  assert.equal(pendingNotices([carTax], { [carTax.key]: '2027-05-08' }, '2027-05-10').length, 0);
});

test('テンプレートの整合性：ID重複なし・型と条件キーが正しい・月日が実在・出典と照合状態', () => {
  const ids = TEMPLATES.map(t => t.id);
  assert.equal(new Set(ids).size, ids.length);
  const keys = new Set(QUESTIONS.map(q => q.key));
  for (const t of TEMPLATES) {
    assert.ok(NOTIFY_PRESETS[t.kind], `${t.id}: kind`);
    for (const k of Object.keys(t.when || {})) assert.ok(keys.has(k), `${t.id}: when.${k}`);
    assert.ok(['ok', 'fixed', 'unverified'].includes(t.review), `${t.id}: review`);
    assert.ok(Array.isArray(t.sources), `${t.id}: sources`);
    if (t.sources.length === 0) assert.ok(t.contractBased || t.selfPlanned, `${t.id}: 出典なしは契約依存か、自分で決める目安の項目だけ`);
    if (t.schedule.type === 'fixed') {
      for (const dt of t.schedule.dates) {
        assert.ok(dt.m >= 1 && dt.m <= 12, `${t.id}: m`);
        if (dt.d != null) assert.ok(dt.d >= 1 && dt.d <= clampDay(2026, dt.m, 31), `${t.id}: d`);
      }
    }
    if (t.schedule.type === 'event') {
      assert.ok(['jobchange', 'move'].includes(t.schedule.event), `${t.id}: event`);
      assert.ok((t.schedule.offsetDays != null) !== (t.schedule.offsetMonths != null), `${t.id}: offset`);
    }
  }
});

test('祝日データ：一覧の日付は HOLIDAY_YEARS の範囲内で、範囲の各年に入っている', () => {
  const years = [...HOLIDAYS].map(d => Number(d.slice(0, 4)));
  assert.ok(years.every(y => holidayDataCovers(y)), '範囲外の年の祝日が入っている');
  for (let y = HOLIDAY_YEARS.from; y <= HOLIDAY_YEARS.to; y++) {
    assert.ok(years.filter(x => x === y).length >= 16, `${y}年の祝日が足りない`);
  }
});

// 更新漏れの検知：毎年2月に翌年分を足す運用（docs/DEV.md）。3月以降に翌年分が無ければ落ちる
test('祝日データ：今年分があり、3月以降は翌年分も入っている', () => {
  const now = new Date();
  const need = now.getFullYear() + (now.getMonth() >= 2 ? 1 : 0);
  assert.ok(HOLIDAY_YEARS.to >= need, `holidays.js に ${need}年分の祝日を足してください`);
});

test('祝日データ範囲外：休日延長のある項目がある年だけ注意を出す', () => {
  const range = { from: 2026, to: 2027 };
  assert.equal(holidayDataCovers(2027, range), true);
  assert.equal(holidayDataCovers(2028, range), false);
  const self = y => occurrencesForYear(y, ctx({ work: 'self' }));
  assert.equal(needsHolidayWarning(self(2027), 2027, range), false);
  assert.equal(needsHolidayWarning(self(2028), 2028, range), true);
  assert.equal(needsHolidayWarning([], 2028, range), false); // 延長対象の項目が無ければ出さない
  // 範囲外の年は祝日に当たっても延びない（土日・年末年始だけ）：それが注意を出す理由
  assert.equal(nextBusinessDay('2028-03-20', new Set()), '2028-03-20');
});

test('国民年金の前納：申込期限は2月末（4月分から）と8月末（10月分からの6か月）', () => {
  const occ = occurrencesForYear(2027, ctx({ work: 'self' })).filter(o => o.itemId === 'pension-prepay-self');
  assert.deepEqual(occ.map(o => o.m), [2, 8]);
  assert.deepEqual(occ.map(o => dueIso(o)), ['2027-02-28', '2027-08-31']);
  assert.ok(occ.every(o => o.applicableOnly));
  assert.ok(!occurrencesForYear(2027, ctx({ work: 'employee' })).some(o => o.itemId === 'pension-prepay-self'));
});

test('ワンストップ特例：1/10が日曜でも延ばさず、土日の郵送到着に注意を書く', () => {
  const o = find(occurrencesForYear(2027, ctx({ furusato: true, work: 'employee' })), 'furusato-onestop');
  assert.equal(weekday('2027-01-10'), 0);
  assert.equal(dueIso(o), '2027-01-10');
  assert.equal(o.rolled, false);
  assert.match(o.todo, /土日祝日の年は郵便が前の平日までに届く/);
});

test('テンプレートの分類：どの項目もちょうど1つの分類に入る', () => {
  const all = TEMPLATE_GROUPS.flatMap(g => g.ids);
  assert.equal(new Set(all).size, all.length, '2つの分類に入っている項目がある');
  assert.deepEqual([...all].sort(), TEMPLATES.map(t => t.id).sort());
});

test('項目（items）：選んだテンプレートと自分の項目だけが出る。廃止されたテンプレートは出さない', () => {
  const items = [
    { id: 'car-tax', templateId: 'car-tax', amount: 30500 },
    { id: 'gone', templateId: 'no-such-template' },
    { id: 'cu-1', templateId: null, title: '年会費', freq: 'yearly', month: 3, day: 1, preset: 'standard' },
  ];
  const occ = occurrencesForYear(2027, { profile: profile({}), items, thisYear: 2026 });
  assert.deepEqual(occ.map(o => o.key), ['cu-1@2027#0', 'car-tax@2027#0']);
  assert.equal(find(occ, 'car-tax').amount, 30500);
});

test('スイッチ Off（hidden）の項目は出ない。入れた値は残る', () => {
  const items = [{ id: 'car-tax', templateId: 'car-tax', amount: 30500, hidden: true }, { id: 'cu-1', templateId: null, title: 'x', freq: 'yearly', month: 3, hidden: true }];
  assert.deepEqual(occurrencesForYear(2026, { profile: profile({}), items, thisYear: 2026 }), []);
  const on = occurrencesForYear(2026, { profile: profile({}), items: [{ ...items[0], hidden: false }], thisYear: 2026 });
  assert.equal(on[0].amount, 30500);
});

test('お知らせのタイミング：項目ごとに選べる（テンプレート・自分の項目・出来事型）。空なら「お知らせしない」', () => {
  const c = { profile: profile({ eventDates: { move: '2027-03-20', jobchange: null } }), thisYear: 2026 };
  const car = occurrencesForYear(2026, { ...c, items: [{ id: 'car-tax', templateId: 'car-tax', notify: [3, 30, 3] }] })[0];
  assert.deepEqual(car.notifyDaysBefore, [30, 3]);
  assert.deepEqual(noticeDates(car).map(n => n.date), ['2026-05-02', '2026-05-29']); // 5/31 が日曜のため期限は 6/1
  const def = occurrencesForYear(2026, { ...c, items: [{ id: 'car-tax', templateId: 'car-tax' }] })[0];
  assert.deepEqual(def.notifyDaysBefore, TEMPLATES.find(t => t.id === 'car-tax').notifyDaysBefore ?? NOTIFY_PRESETS.payment.daysBefore); // 何も選んでいなければテンプレートの既定
  const cu = occurrencesForYear(2026, { ...c, items: [{ id: 'cu-1', templateId: null, title: 'x', freq: 'yearly', month: 3, day: 10, preset: 'standard', notify: [14] }] })[0];
  assert.deepEqual(cu.notifyDaysBefore, [14]);
  const mv = occurrencesForYear(2027, { ...c, items: [{ id: 'move-in-notice', templateId: 'move-in-notice', notify: [1] }] })[0];
  assert.deepEqual(mv.notifyDaysBefore, [1]);
  assert.match(noticeRule(mv), /期限の1日前/);
  const none = occurrencesForYear(2026, { ...c, items: [{ id: 'car-tax', templateId: 'car-tax', notify: [] }] })[0];
  assert.equal(noticeRule(none), 'お知らせしない');
  assert.equal(validNotify('x'), null);
  assert.equal(validNotify([1.5]), null);
});
