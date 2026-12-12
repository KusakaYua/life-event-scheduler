// 全画面のスクショを撮って gallery.html にまとめる。usage: node gallery.mjs <outdir>
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync, rmSync } from 'node:fs';
const out = process.argv[2];
const URL0 = process.argv[3] || 'http://localhost:8080/';
const port = Number(process.argv[4] || 9334);
rmSync(out, { recursive: true, force: true });
mkdirSync(`${out}/img`, { recursive: true });
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const proc = spawn(EDGE, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${out}/profile`, '--no-first-run', 'about:blank'], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let tgt;
for (let i = 0; i < 40; i++) { try { const l = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); tgt = l.find(t => t.type === 'page'); if (tgt) break; } catch {} await sleep(250); }
const ws = new WebSocket(tgt.webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r, { once: true }));
let id = 0; const pend = new Map(); const errs = [];
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); });
const cmd = (method, params = {}) => new Promise(r => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async expr => { const r = await cmd('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) errs.push(JSON.stringify(r.result.exceptionDetails).slice(0, 300)); return r.result?.result?.value; };
await cmd('Page.enable'); await cmd('Runtime.enable');
// 篩のアニメーションは止めて最後の状態で撮る
await cmd('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
const W = 390, VH = 844;
const metrics = h => cmd('Emulation.setDeviceMetricsOverride', { width: W, height: h, deviceScaleFactor: 2, mobile: true });
await metrics(VH);
const go = async () => { await cmd('Page.navigate', { url: URL0 }); await sleep(1200); };

const shots = [];
const shot = async (file, title, note = '', { full = true } = {}) => {
  await sleep(500);
  if (full) {
    const h = await ev('Math.max(document.documentElement.scrollHeight, document.querySelector("dialog[open] .sheet-body")?.scrollHeight || 0)');
    await metrics(Math.min(Math.max(h, VH), 6000));
    await sleep(300);
  }
  const r = await cmd('Page.captureScreenshot', { format: 'png' });
  writeFileSync(`${out}/img/${file}.png`, Buffer.from(r.result.data, 'base64'));
  shots.push({ file, title, note });
  await metrics(VH);
};
const click = async sel => { await ev(`(()=>{const el=[...document.querySelectorAll('button,a,[role=button],summary')].find(e=>{try{if(e.matches(${JSON.stringify(sel)}))return true}catch{} return e.textContent.trim().startsWith(${JSON.stringify(sel)})});if(!el)throw new Error('no '+${JSON.stringify(sel)});el.click();return true})()`).then(v => { if (v !== true) throw new Error('no ' + sel); }); await sleep(500); };
const closeSheet = async () => { await ev(`document.querySelectorAll('dialog[open]').forEach(d=>d.close()); true`); await sleep(300); };
// 下タブは名前で押す（版によってタブの数と並びが違うため。#23 で「登録」が2番目に入った）
const tab = async label => { await ev(`(()=>{const b=[...document.querySelectorAll('.tabbar button')].find(e=>e.textContent.includes(${JSON.stringify(label)}));if(!b)throw new Error('no tab');b.click();return true})()`).then(v => { if (v !== true) throw new Error('no tab ' + label); }); await sleep(800); };
const tryShot = async (fn) => { try { await fn(); } catch (e) { errs.push(String(e.message||e).slice(0,120)); await closeSheet(); } };

// 1. 最初の画面（データなし）。#22 より前は初回の診断、#22 からは登録（テンプレートを On にして始める）
await go();
await ev('localStorage.clear(); true'); await go();
const firstIsItems = await ev(`!!document.querySelector('.pick-card')`);
try {
  if (firstIsItems) await shot('01-first', '最初の画面（項目を選ぶ）', 'データが無いとき。関係のあるテンプレートを On にして始める');
  else await shot('01-diagnosis', '初回の診断', 'データが無いときの最初の画面');
} catch (e) { errs.push(String(e.message||e).slice(0,120)); await closeSheet(); }

// 見本データを入れる
const seed = {
  v: 1,
  profile: { done: true, startedAt: '2026-11-01', housing: 'own', work: 'employee', car: true, carCount: 1, license: true, furusato: true, insurance: true, income: 'b400', jobchange: false, move: false,
    paymentChecks: { car: '2026-11-01', license: '2026-11-01', furusato: '2026-11-01', insurance: '2026-11-01', jobchange: '2026-11-01', move: '2026-11-01' }, eventDates: { jobchange: null, move: null } },
  settings: { 'car-tax': { amount: 30500 }, 'car-inspection': { month: 11, amount: 80000, baseYear: 2027, every: 2 }, 'insurance-annual': { month: 1, amount: 38000 }, 'license-renewal': { month: 3, day: 10, every: 5, baseYear: 2028 } },
  customs: [], checks: {},
  furusato: [{ id: 'fu-1', city: '北海道○○町', amount: 20000, item: 'いくら 500g', date: '2026-10-12', onestop: true }, { id: 'fu-2', city: '山形県○○市', amount: 15000, item: 'さくらんぼ', date: '2026-11-20', onestop: false }],
  payments: [{ id: 'pm-1', date: '2026-11-28', amount: 24000, note: '固定資産税 第3期' }],
  lifeplan: { people: [{ id: 'lp-1', name: 'ゆあ', birth: '1992-04-01', relation: 'self', retireAge: null, incomes: { salaryMain: 's450', salarySide: null, business: null, sideMisc: null }, pension: { perYear: null, startAge: null }, prefecture: null, spouseDeduction: false, dependents: 0 }],
    livingBand: 'l20', savingsBand: 'v300', events: [{ id: 'ev-1', year: 2029, label: '車の買い替え', amount: 2500000, personId: null }] },
  plan: 'free',
};
await ev(`localStorage.setItem('okane-no-shitsuji:v1', ${JSON.stringify(JSON.stringify(seed))}); true`);
await go();
// 定期払いの確認を出すため、年収帯だけ未回答にしてある
try { await shot('02-home', 'ホーム', firstIsItems ? '上にお知らせの案内 → 〇月の支払い・手続き（次の支払いつき）→ 年間の棒グラフ → タイムライン' : '〇月の支払い・手続き → 年間の棒グラフ → タイムライン。上に「定期払いの確認」（未回答の質問があるとき）'); } catch (e) { errs.push(String(e.message||e).slice(0,120)); await closeSheet(); }
if (firstIsItems) {
  await tryShot(async () => { await click('.notice-cal'); await shot('02b-calendar', 'お知らせを受け取る（シート）', 'ホームの案内を押すと開く。いまはカレンダー（ICS）に入れて受け取る'); });
  await closeSheet();
  await tryShot(async () => { await click('＋ 支払い・手続きを足す'); await shot('02c-add', '支払い・手続きを足す（シート）', 'ホームでは登録しない。テンプレートから選ぶか自分で書くかを選んで先へ', { full: false }); });
} else {
  try { await click('.notice-link'); await shot('02b-check', '定期払いの確認（シート）', 'ホームの案内を押すと開く。答えると次の質問へ'); } catch (e) { errs.push(String(e.message||e).slice(0,120)); }
}
await closeSheet();
try { await click('.chart-col:nth-child(5)'); await shot('03-home-month', 'ホーム（5月を選んだとき）', '棒を押すと上の大きな枠が切り替わる', { full: false }); } catch (e) { errs.push(String(e.message||e).slice(0,120)); await closeSheet(); }
try { await click('.hero'); await shot('04-month', '〇月の内訳', '大きな枠を押した先。チェック・合計・前後の月'); } catch (e) { errs.push(String(e.message||e).slice(0,120)); await closeSheet(); }
try { await click('‹ ホームに戻る'); } catch (e) { errs.push(String(e.message||e).slice(0,120)); await closeSheet(); }
try { await click('.chart-col:nth-child(12)'); } catch (e) { errs.push(String(e.message||e).slice(0,120)); await closeSheet(); }
try { await click('.tl-item'); await shot('05-detail', '項目の詳細（シート）', 'タイムラインや一覧の項目を押した先。やること・日付・金額・通知・出典'); } catch (e) { errs.push(String(e.message||e).slice(0,120)); await closeSheet(); }
try { await closeSheet(); } catch (e) { errs.push(String(e.message||e).slice(0,120)); await closeSheet(); }
if (!shots.find(x => x.file === '05-detail')) { try { await click('.row[role=button]'); await shot('05-detail', '項目の詳細（シート）'); } catch (e) { errs.push('fallback detail'); } await closeSheet(); }
try { if (firstIsItems) { await click('＋ 支払い・手続きを足す'); await click('自分で書く'); } else await click('＋ 自分の項目を追加'); await shot('06-custom', '自分の項目を追加（シート）'); } catch (e) { errs.push(String(e.message||e).slice(0,120)); await closeSheet(); }
try { await closeSheet(); } catch (e) { errs.push(String(e.message||e).slice(0,120)); await closeSheet(); }
if (firstIsItems) await tryShot(async () => { await tab('登録'); await shot('06b-items', '登録', 'テンプレートと自分の項目をスイッチで On／Off。項目を押すと、いつ・いくら・お知らせのタイミング'); });

try { await tab('年間リスト'); await shot('07-list-year', '年間リスト：年間表'); } catch (e) { errs.push(String(e.message||e).slice(0,120)); await closeSheet(); }
try { await click('ふるさと納税'); await shot('08-list-furusato', '年間リスト：ふるさと納税'); } catch (e) { errs.push(String(e.message||e).slice(0,120)); await closeSheet(); }
try { await click('＋ 寄附を記録'); await shot('09-furusato-form', '寄附を記録（シート）'); await closeSheet(); } catch (e) { errs.push(String(e.message||e).slice(0,120)); await closeSheet(); }
try { await click('支払いメモ'); await shot('10-list-payments', '年間リスト：支払いメモ'); } catch (e) { errs.push(String(e.message||e).slice(0,120)); await closeSheet(); }

try { await tab('ライフプラン'); await shot('11-plan', 'ライフプラン', '見通し・ライフプラン表・家族と収入・出来事・手残りの試算（篩）・これから'); } catch (e) { errs.push(String(e.message||e).slice(0,120)); await closeSheet(); }
try { await click('.row-btn'); await shot('12-plan-person', '家族と収入を直す（シート）'); await closeSheet(); } catch (e) { errs.push(String(e.message||e).slice(0,120)); await closeSheet(); }

try { await tab('読み物'); await shot('13-read', '読み物', '入口だけ（中身は準備中）'); } catch (e) { errs.push(String(e.message||e).slice(0,120)); await closeSheet(); }

try { await click('[aria-label="設定"]'); await shot('14-settings', '設定（歯車）'); } catch (e) { errs.push(String(e.message||e).slice(0,120)); await closeSheet(); }
try { await click('支払い・手続きの項目について'); await shot('15-about-items', '前提と出典：項目について'); await click('‹ 設定に戻る'); } catch (e) { errs.push(String(e.message||e).slice(0,120)); await closeSheet(); }
try { await click('ライフプラン表の前提と根拠'); await shot('16-about-plan', '前提と出典：ライフプラン表の前提と根拠'); await click('‹ 設定に戻る'); } catch (e) { errs.push(String(e.message||e).slice(0,120)); await closeSheet(); }
try { await click('手残りの試算の前提'); await shot('17-about-sieve', '前提と出典：手残りの試算'); await click('‹ 設定に戻る'); } catch (e) { errs.push(String(e.message||e).slice(0,120)); await closeSheet(); }
try { await click('.btn-danger.btn-block'); await shot('18-wipe', 'データを全て削除（シート）', '押す前の確認'); await closeSheet(); } catch (e) { errs.push(String(e.message||e).slice(0,120)); await closeSheet(); }

// ライフプラン未入力のときのはじめの入力
await ev(`(()=>{const s=JSON.parse(localStorage.getItem('okane-no-shitsuji:v1'));s.lifeplan={people:[],livingBand:null,savingsBand:null,events:[]};localStorage.setItem('okane-no-shitsuji:v1',JSON.stringify(s));return true})()`);
try { await go(); await tab('ライフプラン'); await shot('19-plan-setup', 'ライフプラン（まだ入力していないとき）', 'はじめにざっと'); } catch (e) { errs.push(String(e.message||e).slice(0,120)); await closeSheet(); }

writeFileSync(`${out}/shots.json`, JSON.stringify(shots));
console.log('shots:', shots.length, 'errors:', JSON.stringify(errs));
ws.close(); proc.kill();
process.exit(0);
