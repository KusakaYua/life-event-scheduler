// 試作ページのスクショ。usage: node proto.mjs <outdir> <url> <port>
// 最初の画面を撮り、nav のボタン（タブ）があれば1つずつ押して撮る
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync, rmSync } from 'node:fs';
const [out, URL0, portArg] = process.argv.slice(2);
const port = Number(portArg);
rmSync(out, { recursive: true, force: true });
mkdirSync(`${out}/img`, { recursive: true });
const proc = spawn('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${out}/profile`, '--no-first-run', 'about:blank'], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let tgt;
for (let i = 0; i < 40; i++) { try { const l = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); tgt = l.find(t => t.type === 'page'); if (tgt) break; } catch {} await sleep(250); }
const ws = new WebSocket(tgt.webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r, { once: true }));
let id = 0; const pend = new Map();
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } });
const cmd = (method, params = {}) => new Promise(r => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async expr => (await cmd('Runtime.evaluate', { expression: expr, returnByValue: true })).result?.result?.value;
await cmd('Page.enable');
const metrics = h => cmd('Emulation.setDeviceMetricsOverride', { width: 390, height: h, deviceScaleFactor: 2, mobile: true });
await metrics(844);
await cmd('Page.navigate', { url: URL0 }); await sleep(1500);
const shots = [];
const shot = async (file, title) => {
  window: { const h = await ev('document.documentElement.scrollHeight'); await metrics(Math.min(Math.max(h, 844), 6000)); }
  await sleep(300);
  const r = await cmd('Page.captureScreenshot', { format: 'png' });
  writeFileSync(`${out}/img/${file}.png`, Buffer.from(r.result.data, 'base64'));
  shots.push({ file, title, note: '' });
  await metrics(844);
};
await shot('00', '最初の画面');
const tabs = await ev(`[...document.querySelectorAll('nav button')].map(b=>b.textContent.trim())`) || [];
for (let i = 0; i < tabs.length; i++) {
  await ev(`document.querySelectorAll('nav button')[${i}].click()`); await sleep(500);
  await shot(`t${i}`, `タブ：${tabs[i]}`);
}
writeFileSync(`${out}/shots.json`, JSON.stringify(shots));
console.log(URL0, shots.length);
ws.close(); proc.kill(); process.exit(0);
