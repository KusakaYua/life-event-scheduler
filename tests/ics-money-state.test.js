import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildIcs, foldLine, alarmTrigger, icsEscape, icsEvents } from '../app/js/ics.js';
import { occurrencesForYear, startIso } from '../app/js/schedule.js';
import { parseYen, formatYen, furusatoSummary, normalizeCity } from '../app/js/money.js';
import { canAddCustom, customLimit } from '../app/js/plan.js';
import { defaultProfile, defaultState, fromBackup, toBackup, normalize, wipe, save, load, STORAGE_KEY } from '../app/js/state.js';

const ctx = (p, extra = {}) => ({ profile: { ...defaultProfile(), done: true, ...p }, settings: {}, customs: [], thisYear: 2026, ...extra });
const NOW = new Date('2026-12-05T00:00:00Z');
const TODAY = '2026-12-05';
const block = (ics, uid) => ics.split('BEGIN:VEVENT').find(b => b.includes(`UID:${uid}@`));

test('ICS：エスケープ', () => {
  assert.equal(icsEscape('a,b;c\\d\ne'), 'a\\,b\\;c\\\\d\\ne');
});

test('ICS：75オクテットで折り返し、日本語を途中で切らない', () => {
  const line = 'SUMMARY:' + 'あ'.repeat(40); // 8 + 120 バイト
  const folded = foldLine(line);
  const enc = new TextEncoder();
  for (const part of folded.split('\r\n')) assert.ok(enc.encode(part).length <= 75);
  assert.equal(folded.split('\r\n').map((p, i) => (i ? p.slice(1) : p)).join(''), line);
});

test('ICS：通知は「n日前の朝9時」', () => {
  assert.equal(alarmTrigger(0), 'PT9H');
  assert.equal(alarmTrigger(1), '-P0DT15H');
  assert.equal(alarmTrigger(7), '-P6DT15H');
});

test('ICS：毎年同じ月日になる予定は RRULE。2年ごとは INTERVAL=2、開始は今年以降の該当年', () => {
  const settings = { 'car-inspection': { month: 9, day: 20, baseYear: 2023 } };
  const ics = buildIcs(ctx({ car: true }, { settings }), 2026, NOW, TODAY);
  const ev = block(ics, 'car-inspection-0');
  assert.match(ev, /DTSTART;VALUE=DATE:20270920/);
  assert.match(ev, /DTEND;VALUE=DATE:20270921/);
  assert.match(ev, /RRULE:FREQ=YEARLY;INTERVAL=2/);
  assert.match(ev, /TRIGGER:-P59DT15H/); // 更新・予約型＝60日前
  assert.equal((ics.match(/UID:car-inspection/g) || []).length, 1); // まとめて1件
});

test('ICS：休日で延びる期限は年ごとに書き出し、本体と同じ日付になる', () => {
  const c = ctx({ work: 'self' });
  const ics = buildIcs(c, 2026, new Date('2026-01-05T00:00:00Z'), '2026-01-05');
  const y26 = block(ics, 'tax-return-self-0-2026');
  assert.match(y26, /DTSTART;VALUE=DATE:20260316/);
  assert.doesNotMatch(y26, /RRULE/);
  assert.match(y26, /本来の期限 3\/15 が休日のため延長/);
  const app = occurrencesForYear(2026, c).find(o => o.itemId === 'tax-return-self');
  assert.equal(startIso(app), '2026-03-16');
  assert.match(block(ics, 'tax-return-self-0-2027'), /DTSTART;VALUE=DATE:20270315/);
});

test('ICS：過去の予定は入れない／月未設定は入れない／日未定は月初で「○月中」', () => {
  const events = icsEvents(ctx({ car: true, work: 'employee' }), 2026, TODAY);
  assert.ok(!events.some(e => e.o.itemId === 'car-insurance'));
  assert.ok(!events.some(e => e.o.y === 2026 && e.o.m < 12));
  const yea = events.find(e => e.o.itemId === 'year-end-adjustment');
  assert.equal(yea.uid, 'year-end-adjustment-0-2027');
  const ics = buildIcs(ctx({ work: 'employee' }), 2026, NOW, TODAY);
  assert.match(block(ics, 'year-end-adjustment-0-2027'), /SUMMARY:年末調整の書類提出（11月中）/);
});

test('ICS：1回切りのカスタムは RRULE なし、2/31は2/28、全体の形が正しい', () => {
  const customs = [{ id: 'cu-x', title: '解約期限', freq: 'once', month: 2, day: 31, year: 2027, preset: 'strict' }];
  const ics = buildIcs(ctx({}, { customs }), 2026, NOW, TODAY);
  assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\n'));
  assert.ok(ics.endsWith('END:VCALENDAR\r\n'));
  const ev = block(ics, 'cu-x-0-2027');
  assert.match(ev, /DTSTART;VALUE=DATE:20270228/);
  assert.doesNotMatch(ev, /RRULE/);
  assert.equal((ev.match(/BEGIN:VALARM/g) || []).length, 3);
  assert.match(ics, /DTSTAMP:20261205T000000Z/);
});

test('ICS：毎年29〜31日の予定は年ごとに書き出す（うるう年で日付が変わるため）', () => {
  const customs = [{ id: 'cu-y', title: '月末', freq: 'yearly', month: 2, day: 29, year: 2026, preset: 'standard' }];
  const events = icsEvents(ctx({}, { customs }), 2026, TODAY);
  assert.deepEqual(events.filter(e => e.o.itemId === 'cu-y').map(e => startIso(e.o)), ['2027-02-28', '2028-02-29']);
});

test('金額：円の整数だけを受け付ける', () => {
  assert.equal(parseYen('34,500'), 34500);
  assert.equal(parseYen('３４５００円'), 34500);
  assert.equal(parseYen('¥1,000'), 1000);
  assert.equal(parseYen(''), null);
  assert.equal(parseYen('12.5'), null);
  assert.equal(parseYen('-100'), null);
  assert.equal(formatYen(1234567), '¥1,234,567');
  assert.equal(formatYen(null), '');
});

test('ふるさと納税：申込日の年で集計、表記ゆれは同じ自治体、ワンストップは使える人だけ数える', () => {
  const recs = [
    { city: '宇都宮市', amount: 10000, date: '2026-03-01', onestop: true },
    { city: 'B町', amount: 25000, date: '2026-11-20', onestop: false },
    { city: '宇都宮市 ', amount: 5000, date: '2026-12-31', onestop: false },
    { city: 'Ｃ村', amount: 1000, date: '2026-12-01', onestop: false },
    { city: 'C村', amount: 30000, date: '2025-12-31', onestop: true },
  ];
  assert.equal(normalizeCity('Ｃ村 '), 'C村');
  const s = furusatoSummary(recs, 2026, { work: 'employee' });
  assert.deepEqual(s, { count: 4, total: 41000, cities: 3, oneStopUsable: true, oneStopPending: 3 });
  assert.equal(furusatoSummary(recs, 2026, { work: 'self' }).oneStopPending, null);
  assert.equal(furusatoSummary(recs, 2025).total, 30000);
  const six = ['A', 'B', 'C', 'D', 'E', 'F'].map(c => ({ city: c, amount: 1, date: '2026-01-01', onestop: false }));
  assert.equal(furusatoSummary(six, 2026, { work: 'employee' }).oneStopPending, null);
});

test('無料枠：カスタム項目は5件まで', () => {
  assert.equal(customLimit('free'), 5);
  assert.equal(canAddCustom(new Array(4).fill({}), 'free'), true);
  assert.equal(canAddCustom(new Array(5).fill({}), 'free'), false);
  assert.equal(canAddCustom(new Array(50).fill({}), 'light'), true);
});

test('バックアップ：往復できる／別形式は拒否', () => {
  const s = defaultState();
  s.customs.push({ id: 'cu-1', title: 'x' });
  assert.deepEqual(fromBackup(JSON.parse(JSON.stringify(toBackup(s, NOW)))), s);
  assert.throws(() => fromBackup({ custom: [], furusato: [] })); // 試作版の形式
  assert.throws(() => fromBackup({ app: 'okane-no-shitsuji', v: 99, state: {} }));
});

test('保存データの正規化：壊れた値でも既定の形に戻す', () => {
  const n = normalize({ customs: 'x', profile: { car: true, eventDates: null } });
  assert.deepEqual(n.customs, []);
  assert.equal(n.profile.car, true);
  assert.equal(n.profile.license, null); // まだ答えていない（定期払いの確認で聞く）
  assert.deepEqual(n.profile.eventDates, { jobchange: null, move: null });
});

// localStorage と同じ形の入れ物（key/length/getItem/setItem/removeItem）
function fakeStorage(init = {}) {
  const d = new Map(Object.entries(init));
  return {
    get length() { return d.size; },
    key: i => [...d.keys()][i] ?? null,
    getItem: k => (d.has(k) ? d.get(k) : null),
    setItem: (k, v) => { d.set(k, String(v)); },
    removeItem: k => { d.delete(k); },
    keys: () => [...d.keys()],
  };
}

test('全削除：このアプリのデータだけを全部消し、読み直すと最初の状態（診断前）になる', () => {
  const s = fakeStorage({ 'okane-no-shitsuji:future-key': 'x', 'other-site:data': 'keep' });
  const st = defaultState();
  st.profile.done = true;
  st.payments.push({ id: 'p1', date: '2026-12-01', amount: 1000, note: 'メモ' });
  assert.equal(save(s, st), true);
  assert.equal(load(s).profile.done, true);

  assert.equal(wipe(s), true);
  assert.equal(s.getItem(STORAGE_KEY), null);
  assert.deepEqual(s.keys(), ['other-site:data']);
  assert.deepEqual(load(s), defaultState());
});

test('全削除：消せない保存先なら false（画面側で失敗を知らせる）', () => {
  const broken = { getItem: () => '{}', removeItem: () => { throw new Error('denied'); } };
  assert.equal(wipe(broken), false);
});
