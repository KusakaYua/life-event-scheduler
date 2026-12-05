import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildIcs, foldLine, alarmTrigger, icsEscape, icsSeries } from '../app/js/ics.js';
import { parseYen, formatYen, furusatoSummary } from '../app/js/money.js';
import { canAddCustom, customLimit } from '../app/js/plan.js';
import { defaultProfile, defaultState, fromBackup, toBackup, normalize } from '../app/js/state.js';

const ctx = (p, extra = {}) => ({ profile: { ...defaultProfile(), done: true, ...p }, settings: {}, customs: [], thisYear: 2026, ...extra });
const NOW = new Date('2026-12-05T00:00:00Z');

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

test('ICS：2年ごとは INTERVAL=2、開始年は今年以降の該当年', () => {
  const settings = { 'car-inspection': { month: 9, day: 20, baseYear: 2023 } };
  const ics = buildIcs(ctx({ car: true }, { settings }), 2026, NOW);
  const ev = ics.split('BEGIN:VEVENT').find(b => b.includes('UID:car-inspection@'));
  assert.match(ev, /DTSTART;VALUE=DATE:20270920/);
  assert.match(ev, /DTEND;VALUE=DATE:20270921/);
  assert.match(ev, /RRULE:FREQ=YEARLY;INTERVAL=2/);
  assert.match(ev, /TRIGGER:-P59DT15H/); // 更新・予約型＝60日前
});

test('ICS：月が未設定の項目は書き出さない／日未定は1日', () => {
  const series = icsSeries(ctx({ car: true, work: 'employee' }), 2026);
  assert.ok(!series.some(s => s.uid === 'car-insurance'));
  const yea = series.find(s => s.uid === 'year-end-adjustment-0');
  assert.equal(yea.d, 1);
});

test('ICS：1回切りのカスタムは RRULE なし、全体の形が正しい', () => {
  const customs = [{ id: 'cu-x', title: '解約期限', freq: 'once', month: 2, day: 31, year: 2027, preset: 'strict' }];
  const ics = buildIcs(ctx({}, { customs }), 2026, NOW);
  assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\n'));
  assert.ok(ics.endsWith('END:VCALENDAR\r\n'));
  const ev = ics.split('BEGIN:VEVENT').find(b => b.includes('UID:cu-x@'));
  assert.match(ev, /DTSTART;VALUE=DATE:20270228/); // 2/31 → 2/28
  assert.doesNotMatch(ev, /RRULE/);
  assert.equal((ev.match(/BEGIN:VALARM/g) || []).length, 3);
  assert.match(ics, /DTSTAMP:20261205T000000Z/);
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

test('ふるさと納税：申込日の年で集計、自治体数とワンストップ未申請', () => {
  const recs = [
    { city: 'A市', amount: 10000, date: '2026-03-01', onestop: true },
    { city: 'B町', amount: 25000, date: '2026-11-20', onestop: false },
    { city: 'A市', amount: 5000, date: '2026-12-31', onestop: false },
    { city: 'C村', amount: 30000, date: '2025-12-31', onestop: true },
  ];
  assert.deepEqual(furusatoSummary(recs, 2026), { count: 3, total: 40000, oneStopPending: 2, cities: 2 });
  assert.equal(furusatoSummary(recs, 2025).total, 30000);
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
  assert.deepEqual(n.profile.eventDates, { jobchange: null, move: null });
});
