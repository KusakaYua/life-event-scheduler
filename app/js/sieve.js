// 手残りの試算（篩のアニメーション）。ライフプランタブに置く。
// 年収（額面）を目盛りつきビーカーの砂に見立て、1段目の篩に全部注ぐ。各段は自分の分（引かれるお金）を砂山として残し、
// 残りを網の下から次の段へ落とす（ビーカーから落ちるのは1段目だけ）。
//   段1 社会保険料 → 段2 所得税・住民税 → 受け皿 手残り
// 消費税は篩にしない（使ったときにかかるお金で、天引きではないため）。手残りの砂山のてっぺんを点線で区切って斜線にし、
// 手残りの札の中に「うち消費税」として出す（手残りに含まれている分だと分かるように）。
// 給与所得控除・基礎控除などは「税を計算するときに差し引く分」で、お金そのものは減らない。砂山にはせず、前提のページに出す。
// 金額はどれも概算なので「約」を付ける。絵と表の段は約○万円、開いた内訳は小数1桁の万円（1万円未満は百円単位）。
// 表の「社会保険料」「住民税」は押すとその場で内訳が開く（絵の札を押しても開く）。料率は年版データから読むだけ。
// 砂は全部同じ金色。計算は js/deduction.js（天引き概算）に任せ、ここは数字の組み立てと絵だけ。
// 動きを減らす設定（prefers-reduced-motion）の人と、一度流した金額は、最後の状態をすぐ出す。

import { estimateDeductions, kenpoRate, inAgeRange } from './deduction.js';
import { paramsFor } from '../data/params/index.js';
import { parseYen } from './money.js';
import { h } from './dom.js';

export const CONSUMPTION_TAX_RATE = 0.10;

/**
 * 給与だけの1人・1年ぶんの手残り（独身・配偶者控除や扶養控除なしの前提）
 * @returns {{gross, social, incomeTax, residentTax, net, consumption, spendable, taxBase, detail}}
 */
export function takeHomeSteps({ gross, year, age = 35, prefecture = null }) {
  const g = Math.max(0, Math.round(gross || 0));
  const d = estimateDeductions({ year, age, incomes: { salaryMain: g }, prefecture });
  const social = g > 0 ? d.social.total : 0;
  const incomeTax = d.incomeTax.amount, residentTax = d.residentTax.amount;
  const net = g - social - incomeTax - residentTax;
  // 手残りを全部「税込み10%」の買い物に使った場合に含まれる消費税（税込み額 × 10/110）
  const consumption = Math.floor((net * CONSUMPTION_TAX_RATE) / (1 + CONSUMPTION_TAX_RATE));
  const itd = d.incomeTax.deductions;

  // 内訳（社会保険料の5つ・住民税の所得割と均等割）。金額は deduction.js の計算のまま、料率は年版データから
  const it = paramsFor(year).items, half = it.employeeShare?.rate === 0.5, care = it.ages?.careInsurance;
  const perCapita = residentTax > 0 ? (it.residentTax?.perCapita ?? 0) : 0;
  const detail = {
    social: [
      { name: '健康保険', amount: g > 0 ? d.social.health : 0, rate: kenpoRate(prefecture, year), half },
      // 対象外の年齢でも0円の行を残す（40歳から増えることが分かるように）
      { name: '介護保険', amount: g > 0 ? d.social.care : 0, rate: it.care?.rate ?? 0, half,
        note: care && !inAgeRange(age, care) ? `${care.from}〜${care.to}歳が対象` : null },
      { name: '子ども・子育て支援金', amount: g > 0 ? d.social.childSupport : 0, rate: it.childSupport?.rate ?? 0, half },
      { name: '厚生年金', amount: g > 0 ? d.social.pension : 0, rate: it.pension?.rate ?? 0, half,
        note: it.pension?.monthlyCap && g > (it.pension.annualCap ?? Infinity) ? `上限の月${it.pension.monthlyCap / 10000}万円までにかかる` : null },
      { name: '雇用保険', amount: g > 0 ? d.social.employment : 0, rate: it.employment?.rate ?? 0, half: false },
    ],
    resident: { rate: it.residentTax?.rate ?? 0, taxable: d.residentTax.taxable, levy: residentTax - perCapita, perCapita },
  };
  return {
    gross: g, social, incomeTax, residentTax, net, consumption, spendable: net - consumption, detail,
    taxBase: {
      salaryDeduction: g - d.income.salaryIncome,    // 給与所得控除
      socialDeduction: itd.social,                   // 社会保険料控除
      basicEtc: itd.basic + itd.spouse + itd.dependents, // 基礎控除など
      taxable: d.incomeTax.taxable,                  // 課税所得（所得税）
    },
  };
}

// 金額の見せ方（試算なので「約」を付ける）
const yen = n => `¥${Math.round(n).toLocaleString('ja-JP')}`; // 前提のページ（計算の検算用）だけ円単位
export const yenRough = n => `約${Math.round(n / 10000).toLocaleString('ja-JP')}万円`;
export const yenDetail = n => n <= 0 ? '0円'
  : n >= 10000 ? `約${(Math.round(n / 1000) / 10).toLocaleString('ja-JP')}万円`
    : `約${(Math.round(n / 100) * 100).toLocaleString('ja-JP')}円`;
export const pct = r => `${(Math.round(r * 100000) / 1000).toLocaleString('ja-JP')}%`;

// ───────────────── 絵 ─────────────────

const NS = 'http://www.w3.org/2000/svg';
function s(tag, attrs = {}, ...kids) {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs || {})) if (v != null) el.setAttribute(k, v);
  for (const kid of kids.flat()) if (kid != null) el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  return el;
}

const SAND = '#E0B048';      // 砂の色（全部この色）
const SAND_LIGHT = '#F7EBC8'; // 消費税の分（斜線の地）
const DASH_COLOR = '#7A5A12'; // 消費税の分を区切る点線
const W = 380, H = 558;
const BEAKER_AT = { x: 82, y: 104 }; // ビーカーの回転の中心（画面上の位置）
const BEAKER_C = { x: 45, y: 60 };    // ビーカーの回転の中心（ビーカー自身の座標）
const TILT = 108;                     // 注ぐときの傾き（度）
const FULL = 0.83;                    // 最初の砂の量（一番上の目盛り＝内側の高さの83%）
const TOP_TICK_Y = 20;                // 一番上の目盛り（ビーカー自身の座標）
const TIERS_Y = [282, 378];           // 篩の段
const TRAY_Y = 522;                   // 受け皿（手残り）。段2との間は段の間隔（96）の1.5倍
const TRAY_LABEL_Y = 426;             // 手残りの札（2段・「うち消費税」入り）の上端
const LABEL_X = 266, LABEL_W = 110;
const G = 900;                        // 落ちる砂の重力（px/s²）
const GRAINS = 200;                   // 額面ぜんぶを何粒で流すか
const POUR_RATE = 130, DRAIN_RATE = 150; // 1秒に出す粒の数（ビーカーから／網の下から）
const CX = 134;                       // 砂山の中心（篩の真ん中）

// ビーカー自身の座標 → 画面上の座標
function toWorld(lx, ly, deg) {
  const r = (deg * Math.PI) / 180, dx = lx - BEAKER_C.x, dy = ly - BEAKER_C.y;
  return { x: BEAKER_AT.x + dx * Math.cos(r) - dy * Math.sin(r), y: BEAKER_AT.y + dx * Math.sin(r) + dy * Math.cos(r) };
}
const INNER = [[1, 0], [89, 0], [89, 119], [1, 119]];
const INNER_AREA = 88 * 119;

// 多角形のうち y >= level（水平な砂の面より下）の部分
function clipBelow(poly, level) {
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const ain = a.y >= level, bin = b.y >= level;
    if (ain) out.push(a);
    if (ain !== bin) { const t = (level - a.y) / (b.y - a.y); out.push({ x: a.x + (b.x - a.x) * t, y: level }); }
  }
  return out;
}
const areaOf = p => Math.abs(p.reduce((a, q, i) => { const r = p[(i + 1) % p.length]; return a + q.x * r.y - r.x * q.y; }, 0)) / 2;

// 傾けたビーカーの中の砂（量 frac のとき、面は水平）
function sandPolygon(deg, frac) {
  if (frac <= 0.001) return [];
  const poly = INNER.map(([x, y]) => toWorld(x, y, deg));
  const target = INNER_AREA * frac;
  let lo = Math.min(...poly.map(p => p.y)), hi = Math.max(...poly.map(p => p.y));
  for (let i = 0; i < 30; i++) { const mid = (lo + hi) / 2; if (areaOf(clipBelow(poly, mid)) > target) lo = mid; else hi = mid; }
  return clipBelow(poly, (lo + hi) / 2);
}

function moundPath(cx, baseY, w, hgt) {
  if (w < 1) return '';
  const l = cx - w / 2, r = cx + w / 2, top = baseY - hgt;
  return `M${l},${baseY} C${cx - w / 4},${baseY} ${cx - w / 7},${top} ${cx},${top} C${cx + w / 7},${top} ${cx + w / 4},${baseY} ${r},${baseY} Z`;
}

// 砂山（moundPath と同じ形）を水平に切る高さ：線より上の面積が全体の frac になる y
function capLevel(cx, base, w, hgt, frac) {
  const top = base - hgt;
  if (w < 1 || frac <= 0) return top;
  const l = cx - w / 2, pts = [];
  for (let i = 0; i <= 200; i++) { // 左半分の曲線（3次ベジェ）を細かく取る。右半分は左右対称
    const t = i / 200, u = 1 - t;
    pts.push([u * u * u * l + 3 * u * u * t * (cx - w / 4) + 3 * u * t * t * (cx - w / 7) + t * t * t * cx,
      u * u * u * base + 3 * u * u * t * base + 3 * u * t * t * top + t * t * t * top]);
  }
  const above = L => { let a = 0; for (let i = 1; i < pts.length; i++) a += Math.max(0, L - (pts[i][1] + pts[i - 1][1]) / 2) * (pts[i][0] - pts[i - 1][0]); return a; };
  const total = above(base);
  let lo = top, hi = base;
  for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (above(m) / total < frac) lo = m; else hi = m; }
  return (lo + hi) / 2;
}

function sieveShape(y, x0, x1, solid) {
  return s('g', null,
    solid
      ? s('path', { d: `M${x0 + 10},${y + 2} L${x1 - 10},${y + 2} L${x1 - 22},${y + 14} L${x0 + 22},${y + 14} Z`, fill: '#ECE9E1', stroke: '#9C998F', 'stroke-width': 1.2 })
      : s('path', { d: `M${x0 + 14},${y + 2} L${x1 - 14},${y + 2} L${x1 - 22},${y + 13} L${x0 + 22},${y + 13} Z`, fill: 'url(#sieve-mesh)', stroke: '#9C998F', 'stroke-width': 1.2 }),
    s('line', { x1: x0, y1: y, x2: x1, y2: y, stroke: '#8F8C82', 'stroke-width': 5, 'stroke-linecap': 'round' }));
}

// 札（引き出し線つき）。sub を渡すと、箱の下半分に2段目（手残りの「うち消費税」）を入れる
function label(name, amount, sub = null) {
  const g = s('g', { opacity: 0 });
  const line = s('polyline', { fill: 'none', stroke: '#9A9A9A', 'stroke-width': 1.2 });
  const box = s('g', null,
    s('rect', { x: LABEL_X, y: 0, width: LABEL_W, height: sub ? 76 : 38, fill: '#FFFFFF', stroke: '#767676' }),
    s('text', { x: LABEL_X + 8, y: 14, 'font-size': 11, fill: '#595959' }, name),
    s('text', { x: LABEL_X + 8, y: 31, 'font-size': 14, 'font-weight': 700, fill: '#1A1A1C' }, amount),
    sub);
  const dot = s('circle', { r: 2.2, fill: '#9A9A9A' });
  g.append(line, dot, box);
  return {
    el: g,
    // (fx,fy) から箱の左の中央へ引き出し線を引く。箱の縦位置は boxY
    place(fx, fy, boxY) {
      box.setAttribute('transform', `translate(0 ${boxY})`);
      const ty = boxY + 19, bend = Math.min(LABEL_X - 10, Math.max(fx + 10, LABEL_X - 34));
      line.setAttribute('points', `${fx},${fy} ${bend},${ty} ${LABEL_X},${ty}`);
      dot.setAttribute('cx', fx); dot.setAttribute('cy', fy);
    },
    show(on = true) { g.setAttribute('opacity', on ? 1 : 0); },
  };
}

const played = new Set(); // 流し終えた金額（再描画のたびに流し直さない）
let uid = 0;              // 斜線・切り抜きの id をカードごとに分ける

function buildScene(r) {
  const id = ++uid;
  const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, class: 'sieve-svg', role: 'img',
    'aria-label': `年収（額面）${yenRough(r.gross)} から、社会保険料 ${yenRough(r.social)}、所得税・住民税 ${yenRough(r.incomeTax + r.residentTax)} を引いた手残りは ${yenRough(r.net)}。手残りを全部使うと、そのうち ${yenRough(r.consumption)} が消費税（目安）。` });

  // 段の配置：砂山はどの段も同じ中心（CX）。ビーカーの注ぎ口から落ちる砂は1段目の砂山の上に落ちる
  const spout = toWorld(97, -5, TILT);
  const tiers = [
    { name: '社会保険料', amount: r.social, y: TIERS_Y[0] },
    { name: '所得税・住民税', amount: r.incomeTax + r.residentTax, y: TIERS_Y[1] },
    { name: '手残り', amount: r.net, y: TRAY_Y, tray: true },
  ].map(t => ({ ...t, content: 0 }));
  const plateL = 18, plateR = 250;
  // 砂山の大きさ：面積が量に比例（額面ぜんぶで幅いっぱい）
  const widthOf = c => Math.min(plateR - plateL - 16, 216 * Math.sqrt(r.gross ? Math.max(0, c) / r.gross : 0));
  const heightOf = c => Math.min(58, widthOf(c) * 0.3);

  // 消費税の分：手残りの砂山を水平に切り、線より上の面積が「消費税 ÷ 手残り」になる高さ
  const tb = TRAY_Y - 2, tw = widthOf(r.net), th = heightOf(r.net);
  const capY = capLevel(CX, tb, tw, th, r.net ? r.consumption / r.net : 0);
  const moundD = moundPath(CX, tb, tw, th);

  svg.append(s('defs', null,
    s('pattern', { id: 'sieve-mesh', width: 4, height: 4, patternUnits: 'userSpaceOnUse' },
      s('rect', { width: 4, height: 4, fill: '#F7F7F5' }),
      s('path', { d: 'M0,0 L4,0 M0,0 L0,4', stroke: '#B9B7AF', 'stroke-width': 0.8 })),
    s('pattern', { id: `sieve-hatch-${id}`, width: 5, height: 5, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' },
      s('rect', { width: 5, height: 5, fill: SAND_LIGHT }),
      s('line', { x1: 0, y1: 0, x2: 0, y2: 5, stroke: SAND, 'stroke-width': 2.4 })),
    s('clipPath', { id: `sieve-above-${id}` }, s('rect', { x: 0, y: 0, width: W, height: capY })),
    s('clipPath', { id: `sieve-mound-${id}` }, s('path', { d: moundD }))));

  // 篩・受け皿
  for (const t of tiers) svg.append(sieveShape(t.y, plateL, plateR, t.tray));

  // ビーカー（ガラス）
  // ガラスの地は砂の後ろ、縁・目盛り・光は砂の手前（砂の色を薄めない）
  const BODY = 'M-5,-4 L0,0 L0,112 Q0,120 8,120 L82,120 Q90,120 90,112 L90,2 L98,-6';
  const glass = s('path', { d: BODY, fill: '#EEF1F1' });
  const beaker = s('g', null,
    s('path', { d: BODY, fill: 'none', stroke: '#A9AEAE', 'stroke-width': 3, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }),
    [20, 40, 60, 80, 100].map(y => s('line', { x1: 2, y1: y, x2: y === TOP_TICK_Y ? 18 : 12, y2: y, stroke: '#7D8383', 'stroke-width': 1.6 })),
    s('path', { d: 'M8,8 L8,104', stroke: '#FFFFFF', 'stroke-width': 3, 'stroke-opacity': 0.6, 'stroke-linecap': 'round' }));
  const sand = s('polygon', { fill: SAND });
  const grains = s('g', { fill: SAND });
  const piles = tiers.map(() => s('path', { fill: SAND }));
  // 手残りの砂山のてっぺん（消費税の分）：斜線と点線
  const capFill = s('path', { d: moundD, fill: `url(#sieve-hatch-${id})`, 'clip-path': `url(#sieve-above-${id})` });
  const capLine = s('line', { x1: 0, y1: capY, x2: W, y2: capY, stroke: DASH_COLOR, 'stroke-width': 1.4, 'stroke-dasharray': '4 3', 'clip-path': `url(#sieve-mound-${id})` });
  svg.append(glass, sand, beaker, grains, ...piles, capFill, capLine);

  // 引き出し線とラベル。手残りの札は2段で、下に「うち消費税」（頭の小さな四角は砂山の斜線と同じ模様）
  const grossLabel = label('額面（年収）', yenRough(r.gross));
  const consPart = s('g', null,
    s('line', { x1: LABEL_X + 6, y1: 39, x2: LABEL_X + LABEL_W - 6, y2: 39, stroke: '#BDBDBD', 'stroke-dasharray': '3 2' }),
    s('rect', { x: LABEL_X + 8, y: 46, width: 10, height: 10, fill: `url(#sieve-hatch-${id})`, stroke: DASH_COLOR, 'stroke-width': 0.8, 'stroke-dasharray': '2 1.5' }),
    s('text', { x: LABEL_X + 23, y: 55, 'font-size': 11, fill: '#595959' }, 'うち消費税'),
    s('text', { x: LABEL_X + 8, y: 70, 'font-size': 13, 'font-weight': 700, fill: '#5A4A1E' }, yenRough(r.consumption)));
  const tierLabels = tiers.map(t => label(t.name, yenRough(t.amount), t.tray ? consPart : null));
  svg.append(grossLabel.el, ...tierLabels.map(l => l.el));
  grossLabel.show();

  function setBeaker(deg, frac) {
    const tf = `translate(${BEAKER_AT.x} ${BEAKER_AT.y}) rotate(${deg}) translate(${-BEAKER_C.x} ${-BEAKER_C.y})`;
    glass.setAttribute('transform', tf);
    beaker.setAttribute('transform', tf);
    sand.setAttribute('points', sandPolygon(deg, frac).map(p => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' '));
    const tick = toWorld(18, TOP_TICK_Y, deg);
    grossLabel.place(tick.x, tick.y, 22);
  }
  function drawPile(i) {
    const t = tiers[i];
    piles[i].setAttribute('d', moundPath(CX, t.y - 2, widthOf(t.content), heightOf(t.content)));
  }
  function showLabel(i) {
    const t = tiers[i], w = widthOf(t.amount), hgt = heightOf(t.amount);
    tierLabels[i].place(CX + w * 0.12, t.y - 2 - hgt * 0.65, t.tray ? TRAY_LABEL_Y : t.y - 48);
    tierLabels[i].show();
  }

  // 消費税の分（斜線・点線・札の2段目）は、砂が受け皿に落ち切ってからふわっと出す
  let run = 0;
  const setCons = k => { for (const el of [capFill, capLine, consPart]) el.setAttribute('opacity', k); };
  function fadeInCons() {
    const my = ++run, t0 = performance.now(), DELAY = 500, MS = 900;
    const f = now => {
      if (my !== run || !svg.isConnected) return;
      const k = Math.max(0, Math.min(1, (now - t0 - DELAY) / MS));
      setCons(1 - Math.pow(1 - k, 3));
      if (k < 1) requestAnimationFrame(f);
    };
    requestAnimationFrame(f);
  }

  function finishFlows() {
    setBeaker(TILT, 0);
    tiers.forEach((t, i) => { t.content = t.amount; drawPile(i); showLabel(i); });
    grains.replaceChildren();
  }
  function finish() { run++; finishFlows(); setCons(1); }

  // アニメーション本体。ビーカー → 段1 → 段2 → 受け皿 の順に、1か所ずつ流す。
  // 各段は、自分の分（その段の金額）だけ残して、残りを網の下から次の段へ落とす
  function play() {
    run++; setCons(0);
    tiers.forEach((t, i) => { t.content = 0; drawPile(i); tierLabels[i].show(false); });
    grains.replaceChildren();
    const flows = [
      { from: -1, to: 0, amount: r.gross },                    // ビーカー → 段1（全部）
      { from: 0, to: 1, amount: r.gross - r.social },          // 段1 → 段2
      { from: 1, to: 2, amount: r.net },                       // 段2 → 受け皿（手残り）
    ].map(f => { const n = f.amount > 0 ? Math.max(6, Math.round(GRAINS * f.amount / r.gross)) : 0; return { ...f, n, unit: n ? f.amount / n : 0 }; });
    const TILT_MS = 900, GAP_MS = 280;
    const parts = [];
    let fi = 0, emitted = 0, start = null, last = null, carry = 0, waitUntil = TILT_MS;

    function endFlow(f) { // 流し終えた：送り元は自分の分だけ残り、ラベルを出す
      if (f.from >= 0) { tiers[f.from].content = tiers[f.from].amount; drawPile(f.from); showLabel(f.from); }
      tiers[f.to].content = f.amount; drawPile(f.to);
      if (f.to === 2) showLabel(2);
    }
    function emit(f) {
      const c = s('circle', { r: (1.1 + Math.random() * 1.1).toFixed(2) });
      grains.append(c);
      if (f.from < 0) {
        parts.push({ el: c, to: f.to, unit: f.unit, x: spout.x + (Math.random() - 0.5) * 4, y: spout.y + 2, vx: 14 + Math.random() * 22, vy: 10 + Math.random() * 30 });
      } else {
        const src = tiers[f.from];
        const spread = Math.max(6, widthOf(src.content) * 0.6);
        parts.push({ el: c, to: f.to, unit: f.unit, x: CX + (Math.random() - 0.5) * spread, y: src.y + 13, vx: (Math.random() - 0.5) * 10, vy: 15 + Math.random() * 25 });
        src.content -= f.unit; drawPile(f.from);
      }
    }
    function frame(now) {
      if (!svg.isConnected) return;
      if (start == null) { start = now; last = now; }
      const t = now - start, dt = Math.min(0.05, (now - last) / 1000); last = now;
      if (t < TILT_MS) setBeaker(TILT * (1 - Math.pow(1 - t / TILT_MS, 3)), FULL);
      const f = flows[fi];
      if (f && t >= waitUntil) {
        carry += (f.from < 0 ? POUR_RATE : DRAIN_RATE) * dt;
        while (carry >= 1 && emitted < f.n) { carry -= 1; emitted++; emit(f); }
        if (f.from < 0) setBeaker(TILT, FULL * (1 - emitted / Math.max(1, f.n)));
        if (emitted >= f.n && !parts.length) { // この流れの砂が全部落ち切ったら次へ
          endFlow(f); fi++; emitted = 0; carry = 0; waitUntil = t + GAP_MS;
        }
      }
      for (let i = parts.length - 1; i >= 0; i--) {
        const p = parts[i], dest = tiers[p.to];
        p.vy += G * dt; p.x += p.vx * dt; p.y += p.vy * dt;
        if (p.y >= dest.y - 2 - heightOf(dest.content) * 0.55) {
          p.el.remove(); parts.splice(i, 1);
          dest.content += p.unit; drawPile(p.to);
          continue;
        }
        p.el.setAttribute('cx', p.x.toFixed(1)); p.el.setAttribute('cy', p.y.toFixed(1));
      }
      if (fi < flows.length || parts.length) requestAnimationFrame(frame);
      else { finishFlows(); fadeInCons(); }
    }
    requestAnimationFrame(frame);
  }

  return { svg, play, finish, labelEl: i => tierLabels[i].el };
}

/**
 * 手残りの試算のカード
 * @param {object} o
 * @param {number} o.defaultGross  年収の初期値（ライフプランの主業給与・診断の年収帯から）
 * @param {number} o.year
 * @param {number|null} o.age      年齢（わからなければ null。40歳未満として計算）
 * @param {string|null} o.prefecture
 * @param {string|null} o.prefectureLabel
 * @param {Function|null} o.onAbout   「前提と計算のしかた」を開く（設定の先のページ）
 */
let grossInput = null; // 入力し直した額（再描画しても保つ）
export function sieveCard({ defaultGross, year, age, prefecture, prefectureLabel, onAbout = null }) {
  const gross = grossInput ?? defaultGross;
  const r = takeHomeSteps({ gross, year, age: age ?? 35, prefecture });
  const scene = buildScene(r);
  const wrap = h('div', { class: 'sieve-wrap' }, scene.svg);
  const key = `${r.gross}:${year}:${age}:${prefecture}`;
  const reduce = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

  if (reduce || played.has(key) || r.gross <= 0) scene.finish();
  else {
    scene.finish(); // 見える前は最後の状態にしておき、画面に入ったら流す
    const start = () => { played.add(key); scene.play(); };
    if (typeof IntersectionObserver === 'function') {
      const io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) { io.disconnect(); start(); } }, { threshold: 0.35 });
      queueMicrotask(() => io.observe(wrap));
    } else queueMicrotask(start);
  }

  const input = h('input', { type: 'text', inputmode: 'numeric', value: r.gross.toLocaleString('ja-JP'), autocomplete: 'off', 'aria-label': '年収（額面・税込み）' });
  const err = h('span', { class: 'field-hint' });
  const apply = () => {
    const v = parseYen(input.value);
    if (v == null || v <= 0 || v > 1_000_000_000) { err.textContent = '1円以上の金額を半角か全角の数字で入れてください'; return; }
    grossInput = v;
    const next = sieveCard({ defaultGross, year, age, prefecture, prefectureLabel, onAbout });
    card.replaceWith(next);
  };
  input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); apply(); } });

  const row = (name, amount, cls) => h('div', { class: `sieve-row ${cls || ''}` }, h('span', null, name), h('span', { class: 'sieve-amt' }, amount));
  const sub = (name, amount, note) => h('div', { class: 'sieve-sub-row' },
    h('span', null, name, note ? h('span', { class: 'sieve-sub-note' }, note) : null), h('span', { class: 'sieve-amt' }, amount));
  // 押すとその場で内訳が開く行
  const more = (name, amount, body) => h('details', { class: 'sieve-more' },
    h('summary', { class: 'sieve-row' }, h('span', null, name), h('span', { class: 'sieve-amt' }, amount)),
    h('div', { class: 'sieve-sub' }, body));
  const D = r.detail;
  const socialMore = more('社会保険料', `−${yenRough(r.social)}`, [
    ...D.social.map(x => sub(x.name, yenDetail(x.amount),
      x.note || (x.half ? `料率 ${pct(x.rate)}を会社と折半` : `本人の料率 ${pct(x.rate)}`))),
    h('p', { class: 'sieve-sub-foot' }, '会社員の給与から天引きされる分（本人負担）'),
  ]);
  const residentMore = more('住民税', `−${yenRough(r.residentTax)}`, [
    sub('所得割', yenDetail(D.resident.levy), `課税される所得 ${yenDetail(D.resident.taxable)} × ${pct(D.resident.rate)}`),
    sub('均等割', yenDetail(D.resident.perCapita), '森林環境税を含む・所得に関係なく同じ額'),
    h('p', { class: 'sieve-sub-foot' }, `住んでいる県と市に、合わせて払う税金です（所得割は合わせて${pct(D.resident.rate)}）`),
  ]);
  // 絵の札を押すと、表の同じ行を開いてそこへ（押せる場所の本体は表の行。札は近道）
  const jump = d => () => { d.open = true; d.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' }); };
  for (const [i, d] of [[0, socialMore], [1, residentMore]]) {
    const el = scene.labelEl(i);
    el.classList.add('sieve-label-link');
    el.addEventListener('click', jump(d));
  }

  const card = h('section', { class: 'list-card sieve-card' },
    h('div', { class: 'list-head' }, h('h2', null, '手残りの試算')),
    h('p', { class: 'list-note' }, '年収（額面）を砂に見立てて、社会保険料と税金の篩に順に通します。各段に溜まった砂が、引かれるお金です。'),
    h('label', { class: 'field' }, h('span', { class: 'field-label' }, '年収（額面・税込み・賞与込み）'),
      h('div', { class: 'sieve-input' }, input, h('button', { type: 'button', class: 'btn-ghost', onclick: apply }, '試算する')), err),
    wrap,
    h('button', { type: 'button', class: 'btn-mini sieve-replay', onclick: () => scene.play() }, 'もう一度流す'),
    h('div', { class: 'sieve-list' },
      row('額面（年収）', yenRough(r.gross), 'is-total'),
      socialMore,
      row('所得税', `−${yenRough(r.incomeTax)}`),
      residentMore,
      row('手残り', yenRough(r.net), 'is-total'),
      row('└ うち、使ったら消費税（目安）', yenRough(r.consumption), 'is-sub')),
    h('p', { class: 'list-note' }, '消費税は、手残りを全部税込み10%の買い物に使った場合の目安です。食品（8%）・家賃（非課税）・貯蓄に回す分があれば、実際はもっと少なくなります。'),
    onAbout ? h('button', { type: 'button', class: 'btn-text sieve-about', onclick: onAbout }, '前提と計算のしかたを見る ›') : null);
  return card;
}

// 前提と計算のしかた（設定の「前提と出典」から開く）。いま篩に入っている年収で書く
export function sieveBasis({ defaultGross, year, age, prefecture, prefectureLabel }) {
  const r = takeHomeSteps({ gross: grossInput ?? defaultGross, year, age: age ?? 35, prefecture });
  return [
    h('p', null, `年収 ${yen(r.gross)} の場合、税は、額面から「給与所得控除 ${yen(r.taxBase.salaryDeduction)}・社会保険料控除 ${yen(r.taxBase.socialDeduction)}・基礎控除など ${yen(r.taxBase.basicEtc)}」を差し引いた課税所得 ${yen(r.taxBase.taxable)}（所得税）にかかります。控除は税を計算するときに引く分で、お金そのものは減らないため、砂山にはしていません。`),
    h('p', null, `前提：会社員の給与だけ・独身（配偶者控除・扶養控除なし）・${age != null ? `${age}歳` : '40歳未満'}・${year}年の料率・健康保険は${prefectureLabel || '標準の料率'}。住民税は同じ年の所得で概算。`),
    h('p', null, '消費税は、手残りを全部税込み10%の買い物に使った場合の目安です。食品（8%）・家賃（非課税）・貯蓄に回す分があれば、実際はもっと少なくなります。'),
    h('p', null, '画面の金額は概算なので「約」を付けて丸めています（段は万円単位、内訳は小数1桁の万円・1万円未満は百円単位）。丸めのため、内訳を足した額と段の額が少しずれることがあります。'),
  ];
}
