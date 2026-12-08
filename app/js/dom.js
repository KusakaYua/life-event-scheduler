// 画面部品の小さな道具。
// 利用者の入力を innerHTML に入れない（XSS を構造的に防ぐ）ため、要素はすべて h() で組み、文字は textNode で入れる。

export function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k === 'style') el.style.cssText = v; // CSSOM で入れる（CSP の style-src 'self' で止まらない）
    else if (k.startsWith('on')) el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (['checked', 'value', 'disabled', 'selected'].includes(k)) el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid == null || kid === false) continue;
    el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

let toastTimer;
export function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 2600);
}

// 削除などは「2回タップで実行」（Muse版の方式。確認ダイアログを出さずに誤操作を防ぐ）
export function armedButton(label, onConfirm, cls = 'btn-danger') {
  const b = h('button', { type: 'button', class: cls }, label);
  b.addEventListener('click', e => {
    e.stopPropagation();
    if (b.dataset.armed === '1') { onConfirm(); return; }
    b.dataset.armed = '1';
    b.textContent = 'もう一度押すと実行';
    setTimeout(() => { if (b.isConnected) { b.dataset.armed = ''; b.textContent = label; } }, 3000);
  });
  return b;
}

// 下から出るシート（<dialog> を使う。Esc・フォーカス管理をブラウザに任せられるため）
export function openSheet(title, body, { onClose } = {}) {
  const dlg = h('dialog', { class: 'sheet', 'aria-label': title },
    h('div', { class: 'sheet-head' },
      h('h2', null, title),
      h('button', { type: 'button', class: 'icon-btn', 'aria-label': '閉じる', onclick: () => dlg.close() }, '×')),
    h('div', { class: 'sheet-body' }, body));
  dlg.addEventListener('close', () => { dlg.remove(); onClose?.(); });
  dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });
  document.body.append(dlg);
  dlg.showModal();
  return dlg;
}

export function download(text, filename, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = h('a', { href: url, download: filename });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// 案内役「喋るタキシードベスト」。要所（空状態・吹き出し・通知）に小さく出す
const VEST_SVG = `<svg viewBox="0 0 40 40" aria-hidden="true" focusable="false">
<path d="M12 6 L20 13 L28 6 L33 10 L31 35 L9 35 L7 10 Z" fill="#3E4A3D"/>
<path d="M16 6 L20 13 L24 6 L22 22 L20 26 L18 22 Z" fill="#ffffff"/>
<path d="M17.5 8.5 L20 10.5 L22.5 8.5 L22.5 11.5 L20 10.5 L17.5 11.5 Z" fill="#333333"/>
<circle cx="20" cy="29" r="1.3" fill="#C8A24A"/><circle cx="20" cy="33" r="1.3" fill="#C8A24A"/>
<path d="M24 22 L29 21" stroke="#C8A24A" stroke-width="1.2" stroke-linecap="round"/>
</svg>`;
export function vest(cls = 'vest') {
  const span = h('span', { class: cls });
  span.innerHTML = VEST_SVG; // 固定の文字列だけを入れる（利用者入力は含まない）
  return span;
}

export function bubble(...text) {
  return h('div', { class: 'bubble-row' }, vest(), h('p', { class: 'bubble' }, ...text));
}

// 下タブのアイコン（線のアイコン。色は currentColor で文字色に合わせる）。固定の文字列だけを innerHTML に入れる
const TAB_ICONS = {
  home: '<path d="M4 11 L12 4 L20 11 V20 H14.5 V14.5 H9.5 V20 H4 Z"/>',
  items: '<path d="M10 6.5 H20 M10 12 H20 M10 17.5 H20"/><path d="M4 6.5 L5.5 8 L7.5 5 M4 12 L5.5 13.5 L7.5 10.5 M4 17.5 L5.5 19 L7.5 16"/>',
  list: '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 9.5 H20 M8 3 V7 M16 3 V7 M7.5 13 H10 M14 13 H16.5 M7.5 16.5 H10"/>',
  plan: '<path d="M4 20 H20"/><path d="M6.5 20 V13 M11 20 V9 M15.5 20 V11 M20 20 V6" />',
  read: '<path d="M12 6.5 C10 5 7 4.5 4 5 V19 C7 18.5 10 19 12 20.5 C14 19 17 18.5 20 19 V5 C17 4.5 14 5 12 6.5 Z M12 6.5 V20.5"/>',
};
export function tabIcon(name) {
  const span = h('span', { class: 'tab-ico', 'aria-hidden': 'true' });
  span.innerHTML = `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" focusable="false">${TAB_ICONS[name] || ''}</svg>`;
  return span;
}
