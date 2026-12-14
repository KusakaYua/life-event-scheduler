// gallery/<版>/shots.json を集めて gallery/index.html を作る
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
const G = process.argv[2];
const VERSIONS = [
  ['current', '今（#30 マージ後）入口：ホームの画面説明→状況に近いもの・篩2段・ホームの箱の高さ', true],
  ['e8488a0', '#23 テンプレートから選ぶ・「登録」タブ・お知らせを前に', true],
  ['be934e5', '#19 ホームを試作の形に・前提を設定の先へ', true],
  ['0dca349', '#16 色・文字・線を DADS と試作に寄せる'],
  ['8b6978b', '#13 データ全削除・ファビコン・篩のアニメーション'],
  ['73c2682', '#12 診断を最小化・定期払いの確認'],
  ['1066def', '#11 コントラスト・表示の修正'],
  ['8fe1f44', '#9 ライフプラン表（概算）'],
  ['c98f3d6', '#8 下タブの見やすさ'],
  ['c55edd6', 'v1 骨格（試作の統合版）'],
  ['p-ui', '試作：UI試作（docs/ui-prototype.html・Muse側）'],
  ['p-muse', '試作：Muse版（muse/index.html）'],
  ['p-claude', '試作：Claude版（claude/index.html）'],
];
const data = VERSIONS.filter(([k]) => existsSync(`${G}/${k}/shots.json`)).map(([k, label, withNotes]) => ({
  key: k, label,
  shots: JSON.parse(readFileSync(`${G}/${k}/shots.json`, 'utf8')).map(s => ({ ...s, note: withNotes ? s.note : '' })),
}));
const html = `<!DOCTYPE html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>お金の執事 画面一覧（今と過去の版）</title>
<style>
body{margin:0;font-family:"Noto Sans JP","Yu Gothic UI",sans-serif;background:#f2f2f2;color:#1a1a1c}
header{position:sticky;top:0;background:#fff;border-bottom:1px solid #c6c6c6;padding:12px 24px;z-index:2;display:grid;gap:8px}
h1{font-size:18px;margin:0} .sub{font-size:13px;color:#595959;margin:0}
.bar{display:flex;flex-wrap:wrap;gap:6px;align-items:center}
.bar button{font:inherit;font-size:13px;min-height:36px;padding:0 10px;border:1px solid #767676;background:#fff;color:#1a1a1c;cursor:pointer}
.bar button.on{background:#3e4a3d;border-color:#3e4a3d;color:#fff;font-weight:700}
.bar .lbl{font-size:12px;color:#595959;margin-right:4px}
main{padding:24px}
.grid{display:flex;flex-wrap:wrap;gap:24px;align-items:flex-start}
.cmp{display:grid;gap:32px}
.cmp section{display:grid;gap:8px} .cmp h2{font-size:16px;margin:0;padding-left:8px;border-left:4px solid #3e4a3d}
.cmp .row{display:flex;gap:16px;overflow-x:auto;align-items:flex-start;padding-bottom:8px}
figure{margin:0;background:#fff;border:1px solid #c6c6c6;width:392px;flex:none}
figcaption{padding:8px 12px;border-bottom:1px solid #c6c6c6} figcaption b{display:block;font-size:14px} figcaption span{font-size:12px;color:#595959;display:block}
img{display:block;width:390px;height:auto}
.none{width:392px;flex:none;border:1px dashed #c6c6c6;padding:16px;font-size:13px;color:#595959;background:#fafafa}
</style></head><body>
<header><h1>お金の執事 画面一覧（今と過去の版）</h1>
<p class="sub">開発環境で撮影（幅390px・見本データ）。過去の版は main にマージした時点のもの。その版に無い画面は出ていません。</p>
<div class="bar"><span class="lbl">見方</span><button data-mode="ver" class="on">版ごとに見る</button><button data-mode="cmp">同じ画面を版で並べる</button></div>
<div class="bar" id="vers"></div></header>
<main id="main"></main>
<script>
const DATA = ${JSON.stringify(data)};
let mode = 'ver', ver = DATA[0].key;
const el = (t, a = {}, ...k) => { const e = document.createElement(t); Object.assign(e, a); e.append(...k); return e; };
const fig = (v, s, sub) => el('figure', {}, el('figcaption', {}, el('b', { textContent: sub || s.title }), s.note ? el('span', { textContent: s.note }) : ''),
  el('img', { src: v.key + '/img/' + s.file + '.webp', alt: s.title, loading: 'lazy' }));
function draw() {
  document.querySelectorAll('[data-mode]').forEach(b => b.classList.toggle('on', b.dataset.mode === mode));
  const vers = document.getElementById('vers'); vers.replaceChildren();
  if (mode === 'ver') {
    vers.append(el('span', { className: 'lbl', textContent: '版' }), ...DATA.map(v => { const b = el('button', { textContent: v.label, className: v.key === ver ? 'on' : '' }); b.onclick = () => { ver = v.key; draw(); scrollTo(0, 0); }; return b; }));
    const v = DATA.find(x => x.key === ver);
    document.getElementById('main').replaceChildren(el('div', { className: 'grid' }, ...v.shots.map(s => fig(v, s))));
  } else {
    const apps = DATA.filter(v => !v.key.startsWith('p-'));
    const ids = [...new Map(apps.flatMap(v => v.shots.map(s => [s.file, s.title]))).entries()];
    document.getElementById('main').replaceChildren(el('div', { className: 'cmp' }, ...ids.map(([id, title]) =>
      el('section', {}, el('h2', { textContent: title }), el('div', { className: 'row' }, ...apps.map(v => {
        const s = v.shots.find(x => x.file === id);
        return s ? fig(v, s, v.label) : el('div', { className: 'none', textContent: v.label + '：この画面はまだ無い' });
      }))))));
  }
}
document.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => { mode = b.dataset.mode; draw(); });
draw();
</script></body></html>`;
writeFileSync(`${G}/index.html`, html);
console.log(data.map(d => `${d.key}:${d.shots.length}`).join(' '));
