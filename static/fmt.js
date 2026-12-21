// Text formatting for everything the staff write: select words, then Bold or a colour.
// Saved as plain text with small marks — **bold** and [red]…[/red] — so every page, save and PDF keeps working;
// HTAfmt.html(text) turns the marks into bold and colours wherever the text is shown.
(() => {
  if (window.HTAfmt) return;
  const COL = { red: '#D7102A', blue: '#1F4FD1', green: '#1F8A4C', orange: '#E67E00', purple: '#7B2CBF' };
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const marks = (h) => h
    .replace(/\*\*([\s\S]+?)\*\*/g, '<b>$1</b>')
    .replace(/\[(red|blue|green|orange|purple)\]([\s\S]*?)\[\/\1\]/g, (_, c, x) => `<span style="color:${COL[c]}">${x}</span>`);
  const html = (t) => marks(marks(esc(t))); // twice: a colour inside bold and bold inside a colour
  const plain = (t) => String(t ?? '').replace(/\*\*([\s\S]+?)\*\*/g, '$1').replace(/\[(red|blue|green|orange|purple)\]([\s\S]*?)\[\/\1\]/g, '$2');
  const nameOf = (rgb) => { const m = /(\d+)\D+(\d+)\D+(\d+)/.exec(rgb || ''); if (!m) return null; const [r, g, b] = m.slice(1).map(Number); let best = null, d = 1e9; for (const [k, hex] of Object.entries(COL)) { const x = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)); const e = (x[0] - r) ** 2 + (x[1] - g) ** 2 + (x[2] - b) ** 2; if (e < d) { d = e; best = k; } } return d < 6000 ? best : null; };
  // contenteditable -> text with marks
  function toText(root) {
    let out = '';
    const walk = (n, bold, col) => {
      if (n.nodeType === 3) { let t = n.nodeValue; if (!t) return; if (col) t = `[${col}]${t}[/${col}]`; if (bold && t.trim()) t = `**${t}**`; out += t; return; }
      if (n.nodeType !== 1) return;
      const tag = n.tagName;
      if (tag === 'BR') { out += '\n'; return; }
      const st = n.style || {}; let b = bold || tag === 'B' || tag === 'STRONG' || +st.fontWeight >= 600 || st.fontWeight === 'bold';
      let c = col; const cc = n.getAttribute('color') || st.color; if (cc) c = nameOf(cc.startsWith('#') ? `${parseInt(cc.slice(1, 3), 16)},${parseInt(cc.slice(3, 5), 16)},${parseInt(cc.slice(5, 7), 16)}` : cc) || c;
      const block = /^(DIV|P|LI)$/.test(tag) && n !== root;
      if (block && out && !out.endsWith('\n')) out += '\n';
      for (const k of n.childNodes) walk(k, b, c);
    };
    walk(root, false, null);
    return out.replace(/\*\*\*\*/g, '').replace(/\[\/(\w+)\]\[\1\]/g, '');
  }
  window.HTAfmt = { html, plain, toText, has: (t) => /\*\*[\s\S]+?\*\*|\[(red|blue|green|orange|purple)\]/.test(String(t || '')) };

  // ---------- the toolbar ----------
  const bar = document.createElement('div'); bar.className = 'hta-fmt'; bar.setAttribute('role', 'toolbar'); bar.setAttribute('aria-label', 'Format the selected words');
  bar.innerHTML = `<button type="button" data-fx="b" title="Bold"><b>B</b></button>${Object.entries(COL).map(([k, v]) => `<button type="button" data-fx="${k}" title="${k[0].toUpperCase() + k.slice(1)}"><i style="background:${v}"></i></button>`).join('')}<button type="button" data-fx="x" title="Remove bold and colour">✕</button>`;
  const css = document.createElement('style');
  css.textContent = `.hta-fmt{position:absolute;z-index:99999;display:none;gap:2px;padding:4px;background:#1C1D24;border-radius:8px;box-shadow:0 6px 18px rgba(0,0,0,.25)}.hta-fmt.on{display:flex}.hta-fmt button{all:unset;cursor:pointer;width:28px;height:28px;display:grid;place-items:center;border-radius:5px;color:#fff;font:700 15px/1 system-ui,sans-serif}.hta-fmt button:hover{background:#3A3C45}.hta-fmt i{display:block;width:16px;height:16px;border-radius:50%;border:2px solid #fff}@media print{.hta-fmt{display:none!important}}`;
  let target = null, range = null;
  const editable = (el) => el && (el.closest?.('[contenteditable="true"],[contenteditable=""]'));
  const field = (el) => el && (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && /^(text|search|)$/i.test(el.type || 'text'))) ? el : null;
  function place(rect) { bar.classList.add('on'); const w = bar.offsetWidth || 230; bar.style.left = Math.max(6, Math.min(scrollX + rect.left + rect.width / 2 - w / 2, scrollX + innerWidth - w - 6)) + 'px'; bar.style.top = Math.max(6, scrollY + rect.top - 42) + 'px'; }
  function check() {
    const a = document.activeElement;
    const f = field(a);
    if (f && f.selectionStart != null && f.selectionEnd > f.selectionStart && !f.readOnly && !f.disabled) { target = f; range = null; place(f.getBoundingClientRect()); return; }
    const sel = getSelection(); if (!sel || sel.isCollapsed || !sel.rangeCount) { hide(); return; }
    const ed = editable(sel.anchorNode?.nodeType === 1 ? sel.anchorNode : sel.anchorNode?.parentElement);
    if (!ed || !ed.contains(sel.focusNode)) { hide(); return; }
    target = ed; range = sel.getRangeAt(0).cloneRange(); const r = range.getBoundingClientRect(); place(r.width || r.height ? r : ed.getBoundingClientRect());
  }
  const hide = () => { bar.classList.remove('on'); };
  function wrapField(f, k) {
    const s = f.selectionStart, e = f.selectionEnd, v = f.value; let mid = v.slice(s, e);
    if (k === 'x') mid = plain(mid);
    else if (k === 'b') mid = /^\*\*[\s\S]*\*\*$/.test(mid) ? mid.slice(2, -2) : `**${mid}**`;
    else { mid = plain(mid).replace(/^/, ''); mid = `[${k}]${mid}[/${k}]`; }
    f.value = v.slice(0, s) + mid + v.slice(e); f.focus(); f.setSelectionRange(s, s + mid.length);
    f.dispatchEvent(new Event('input', { bubbles: true })); f.dispatchEvent(new Event('change', { bubbles: true }));
  }
  function fxEditable(ed, k) {
    const sel = getSelection(); if (range) { sel.removeAllRanges(); sel.addRange(range); }
    try { document.execCommand('styleWithCSS', false, false); } catch { /* old browsers */ }
    if (k === 'b') document.execCommand('bold');
    else if (k === 'x') { document.execCommand('removeFormat'); if (document.queryCommandState('bold')) document.execCommand('bold'); }
    else document.execCommand('foreColor', false, COL[k]);
    ed.dispatchEvent(new Event('input', { bubbles: true }));
  }
  bar.addEventListener('mousedown', (e) => e.preventDefault());
  bar.addEventListener('pointerdown', (e) => e.preventDefault());
  bar.addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b || !target) return; const k = b.dataset.fx; if (field(target)) wrapField(target, k); else fxEditable(target, k); setTimeout(check, 0); });
  const soon = () => setTimeout(check, 0);
  const init = () => { document.body.appendChild(bar); document.head.appendChild(css); document.addEventListener('selectionchange', soon); document.addEventListener('mouseup', soon); document.addEventListener('keyup', (e) => { if (e.shiftKey || e.key === 'Shift') soon(); }); document.addEventListener('scroll', hide, true); };
  if (document.body) init(); else document.addEventListener('DOMContentLoaded', init);
})();
