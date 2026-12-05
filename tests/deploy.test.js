// 公開（Cloudflare Pages）まわりの整合チェック。ファイルを足したのに SW の SHELL に入れ忘れる、
// CSP で止まる書き方（インラインの script/style）を入れてしまう、を防ぐ。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join } from 'node:path';

const APP = new URL('../app/', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const read = p => readFileSync(join(APP, p), 'utf8');
const walk = dir => readdirSync(join(APP, dir)).flatMap(f => {
  const p = dir ? `${dir}/${f}` : f;
  return statSync(join(APP, p)).isDirectory() ? walk(p) : [p];
});
const shell = () => [...read('sw.js').match(/const SHELL = \[([\s\S]*?)\];/)[1].matchAll(/'\.\/([^']*)'/g)].map(m => m[1]);

test('SW：SHELL のファイルはすべて実在する', () => {
  for (const f of shell().filter(Boolean)) assert.ok(existsSync(join(APP, f)), `sw.js の SHELL にある ${f} が無い`);
});

test('SW：画面に要る js・css・アイコンはすべて SHELL に入っている（オフラインで開ける）', () => {
  const need = walk('').filter(f => /\.(js|css|svg|png|webmanifest|html)$/.test(f) && f !== 'sw.js');
  const s = new Set(shell());
  for (const f of need) assert.ok(s.has(f), `${f} を sw.js の SHELL に足し、CACHE の版を上げる`);
});

test('manifest と index.html が参照するファイルは実在する', () => {
  const m = JSON.parse(read('manifest.webmanifest'));
  for (const i of m.icons) assert.ok(existsSync(join(APP, i.src)), i.src);
  assert.ok(m.icons.some(i => i.sizes === '192x192' && i.type === 'image/png'));
  assert.ok(m.icons.some(i => i.sizes === '512x512' && i.type === 'image/png'));
  for (const [, href] of read('index.html').matchAll(/(?:href|src)="([^"#:]+)"/g)) {
    assert.ok(existsSync(join(APP, href)), `index.html の ${href} が無い`);
  }
});

test('CSP：_headers があり、インラインの script・style・style属性の直書きを使っていない', () => {
  const h = read('_headers');
  assert.match(h, /Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self'/);
  const html = read('index.html');
  assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)[^>]*>/, 'インライン script は CSP で止まる');
  assert.doesNotMatch(html, /<style|\sstyle="/, 'インライン style は CSP で止まる');
  for (const f of walk('js')) {
    assert.doesNotMatch(read(f), /setAttribute\(\s*'style'/, `${f}：style は el.style で入れる`);
  }
});
