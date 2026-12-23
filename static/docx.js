// HTAdocx: turns a page of the site into an editable Word (.docx) file, in the browser.
// Text, bold, colours, headings and tables are kept; buttons, menus' arrows and hints are left out.
(function () {
  'use strict';
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc32 = (b) => { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
  function zip(files) { // stored (no compression) zip: enough for Word
    const enc = new TextEncoder(), parts = [], cen = []; let off = 0;
    const u16 = (v) => [v & 255, (v >>> 8) & 255], u32 = (v) => [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255];
    for (const [name, text] of files) {
      const nb = enc.encode(name), data = enc.encode(text), c = crc32(data);
      const head = [...u32(0x04034b50), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21), ...u32(c), ...u32(data.length), ...u32(data.length), ...u16(nb.length), ...u16(0)];
      parts.push(new Uint8Array(head), nb, data);
      cen.push(new Uint8Array([...u32(0x02014b50), ...u16(20), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21), ...u32(c), ...u32(data.length), ...u32(data.length), ...u16(nb.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(off)]), nb);
      off += head.length + nb.length + data.length;
    }
    const csize = cen.reduce((s, x) => s + x.length, 0);
    const end = new Uint8Array([...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(files.length), ...u16(files.length), ...u32(csize), ...u32(off), ...u16(0)]);
    return new Blob([...parts, ...cen, end], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
  }
  const x = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
  const hex = (css) => { const m = String(css || '').match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?/); if (!m) return null; if (m[4] !== undefined && Number(m[4]) < 0.35) return null; return [m[1], m[2], m[3]].map((v) => Number(v).toString(16).padStart(2, '0')).join('').toUpperCase(); };
  const gradHex = (bg) => { const m = String(bg || '').match(/rgba?\([^)]*\)/); return m ? hex(m[0]) : null; };
  const SKIP = (el) => { if (!(el instanceof Element)) return false; if (el.matches('.no-print,button,script,style,svg,img,.rt-x,[hidden],[aria-hidden="true"]')) return true; const cs = getComputedStyle(el); return cs.display === 'none' || cs.visibility === 'hidden'; };
  const BLOCKY = new Set(['block', 'flex', 'grid', 'table', 'list-item', 'flow-root', 'inline-block', 'inline-flex', 'inline-grid']);
  // text runs of an element, keeping bold / colour / line breaks
  function runs(el, out = []) {
    for (const n of el.childNodes) {
      if (n.nodeType === 3) { const t = n.nodeValue.replace(/\s+/g, ' '); if (!t.trim() && !out.length) continue; const p = n.parentElement, cs = getComputedStyle(p); out.push({ t, b: Number(cs.fontWeight) >= 600, c: hex(cs.color), up: cs.textTransform === 'uppercase' }); continue; }
      if (!(n instanceof Element) || SKIP(n)) continue;
      if (n.tagName === 'BR') { out.push({ br: 1 }); continue; }
      if (n.matches('input,textarea')) { const v = n.type === 'checkbox' ? (n.checked ? '☑' : '☐') : n.value; if (v) { const cs = getComputedStyle(n); String(v).split('\n').forEach((l, i) => { if (i) out.push({ br: 1 }); out.push({ t: l, b: Number(cs.fontWeight) >= 600, c: hex(cs.color), up: cs.textTransform === 'uppercase' }); }); } continue; }
      if (n.tagName === 'SELECT') { const o = n.selectedOptions?.[0]; if (o && o.value !== '') out.push({ t: o.textContent, b: true }); continue; }
      const blk = BLOCKY.has(getComputedStyle(n).display) && !getComputedStyle(n).display.startsWith('inline');
      if (blk && out.length && !out[out.length - 1].br) out.push({ br: 1 });
      runs(n, out);
      if (blk && out.length && !out[out.length - 1].br) out.push({ br: 1 });
    }
    return out;
  }
  const textOf = (el) => runs(el).map((r) => (r.br ? '\n' : r.t)).join('').trim();
  function rXml(R, base = {}) {
    while (R.length && (R[R.length - 1].br || !R[R.length - 1].t?.trim())) R.pop();
    while (R.length && R[0].br) R.shift();
    return R.map((r) => {
      if (r.br) return '<w:r><w:br/></w:r>';
      const b = base.b || r.b, light = r.c && !isDark(r.c) && !/^(D|C|E|B)[0-9A-F]0[0-9A-F]{3}$/.test(r.c), c = base.white ? (r.c && isDark(r.c) ? 'FFFFFF' : (r.c || 'FFFFFF')) : light ? '1C1D24' : r.c;
      return `<w:r><w:rPr>${b ? '<w:b/>' : ''}${c ? `<w:color w:val="${c}"/>` : ''}${base.sz ? `<w:sz w:val="${base.sz}"/>` : ''}${r.up || base.up ? '<w:caps/>' : ''}</w:rPr><w:t xml:space="preserve">${x(r.t)}</w:t></w:r>`;
    }).join('');
  }
  const para = (inner, { shade, align, keep } = {}) => `<w:p><w:pPr>${keep ? '<w:keepNext/>' : ''}<w:spacing w:before="40" w:after="40"/>${shade ? `<w:shd w:val="clear" w:color="auto" w:fill="${shade}"/>` : ''}${align ? `<w:jc w:val="${align}"/>` : ''}</w:pPr>${inner}</w:p>`;
  const isDark = (h) => h && (parseInt(h.slice(0, 2), 16) * 299 + parseInt(h.slice(2, 4), 16) * 587 + parseInt(h.slice(4, 6), 16) * 114) / 1000 < 140;
  function cellXml(el, w) {
    const cs = getComputedStyle(el), bg = hex(cs.backgroundColor) || gradHex(cs.backgroundImage), R = runs(el);
    const inner = rXml(R, { white: isDark(bg) });
    return `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/>${bg && bg !== 'FFFFFF' ? `<w:shd w:val="clear" w:color="auto" w:fill="${bg}"/>` : ''}</w:tcPr>${para(inner || '', {})}</w:tc>`;
  }
  function tableXml(rows, total) { // rows: arrays of cell elements (with optional span)
    const n = Math.max(...rows.map((r) => r.reduce((s, c) => s + (c.span || 1), 0)));
    const cw = Math.floor(total / n);
    const grid = `<w:tblGrid>${Array.from({ length: n }, () => `<w:gridCol w:w="${cw}"/>`).join('')}</w:tblGrid>`;
    const body = rows.map((r) => { let used = 0; const cells = r.map((c, i) => { let span = c.span || 1; if (i === r.length - 1) span = n - used; used += span; return cellXml(c.el, cw * span).replace('<w:tcPr>', `<w:tcPr>${span > 1 ? `<w:gridSpan w:val="${span}"/>` : ''}`); }); return `<w:tr><w:trPr><w:cantSplit/></w:trPr>${cells.join('')}</w:tr>`; }).join('');
    const bd = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((s) => `<w:${s} w:val="single" w:sz="4" w:color="D0D3DA"/>`).join('');
    return `<w:tbl><w:tblPr><w:tblW w:w="${cw * n}" w:type="dxa"/><w:tblBorders>${bd}</w:tblBorders><w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="70" w:type="dxa"/><w:right w:w="70" w:type="dxa"/></w:tblCellMar></w:tblPr>${grid}${body}</w:tbl>${para('')}`;
  }
  const kids = (el) => [...el.children].filter((c) => !SKIP(c) && (textOf(c) !== '' || c.matches('[contenteditable],input,textarea,select') || !!c.querySelector('[contenteditable],input,textarea')));
  const isRow = (el) => { const d = getComputedStyle(el).display; if (!/^(flex|grid|inline-flex|inline-grid)$/.test(d)) return false; if (d.includes('flex') && getComputedStyle(el).flexDirection.startsWith('column')) return false; const K = kids(el); if (K.length < 2 || K.length > 14) return false; const top = K.map((k) => Math.round(k.getBoundingClientRect().top)); return Math.max(...top) - Math.min(...top) < 30; };
  const isHead = (el) => { const cs = getComputedStyle(el), bg = hex(cs.backgroundColor) || gradHex(cs.backgroundImage); return /^H[1-4]$/.test(el.tagName) || (isDark(bg) && kids(el).length <= 2 && el.getBoundingClientRect().width > 250 && textOf(el).length < 80 && !el.querySelector('table,textarea')); };
  const bigText = (el) => { let m = 0; const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) if (n.nodeValue.trim()) m = Math.max(m, parseFloat(getComputedStyle(n.parentElement).fontSize)); return m; };
  const isHeadB = (el) => { const cs = getComputedStyle(el), bg = hex(cs.backgroundColor) || gradHex(cs.backgroundImage); return /^H[1-4]$/.test(el.tagName) || (isDark(bg) && bigText(el) >= 15 && textOf(el).length < 80 && !el.querySelector('table,textarea') && kids(el).length <= 3); };
  // an element that holds a heading, a table or a row somewhere inside: walk into it instead of flattening it
  const hasStruct = (el) => !!el.querySelector('table') || [...el.querySelectorAll('div,section,header,article,ul')].some((d) => !SKIP(d) && d.offsetParent !== null && (isHeadB(d) || isRow(d)));
  function one(c, W, out, pend) {
    const flush = () => { if (pend.rows.length) { out.push(tableXml(pend.rows, W)); pend.rows = []; } };
    if (SKIP(c)) return;
    const t = textOf(c); if (!t && !c.querySelector('table')) return;
    if (c.tagName === 'TABLE') { flush(); const rows = [...c.rows].filter((r) => !SKIP(r)).map((r) => [...r.cells].filter((x2) => !SKIP(x2)).map((cell) => ({ el: cell, span: cell.colSpan || 1 }))).filter((r) => r.length); if (rows.length) out.push(tableXml(rows, W)); return; }
    if (isHeadB(c)) { flush(); const cs = getComputedStyle(c), bg = hex(cs.backgroundColor) || gradHex(cs.backgroundImage) || '1C1D24'; out.push(para(rXml(runs(c), { b: true, white: true, sz: 24, up: true }), { shade: bg, keep: true })); return; }
    if (isRow(c)) {
      const K = kids(c);
      if (K.some(hasStruct)) { flush(); for (const k of K) { if (hasStruct(k)) walk(k, W, out, pend); else one(k, W, out, pend); flush(); } return; }
      if (pend.rows.length && pend.rows[0].length !== K.length) flush();
      pend.rows.push(K.map((k) => ({ el: k }))); return;
    }
    if ([...c.children].some((k) => !SKIP(k) && textOf(k) && BLOCKY.has(getComputedStyle(k).display) && !getComputedStyle(k).display.startsWith('inline'))) { flush(); walk(c, W, out, pend); return; }
    flush(); out.push(para(rXml(runs(c))));
  }
  function walk(el, W, out, pend) { for (const c of el.children) one(c, W, out, pend); if (pend.rows.length) { out.push(tableXml(pend.rows, W)); pend.rows = []; } }
  function build(pages, title) {
    const body = []; pages.forEach((pg, i) => {
      const land = pg.landscape; const W = land ? 15400 : 10400;
      const out = []; walk(pg.el, W, out, { rows: [] });
      body.push(...out);
      const sect = `<w:sectPr><w:pgSz w:w="${land ? 16838 : 11906}" w:h="${land ? 11906 : 16838}"${land ? ' w:orient="landscape"' : ''}/><w:pgMar w:top="567" w:right="680" w:bottom="567" w:left="680" w:header="300" w:footer="300" w:gutter="0"/></w:sectPr>`;
      if (i < pages.length - 1) body.push(`<w:p><w:pPr>${sect}</w:pPr></w:p>`); else body.push(sect);
    });
    const doc = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body.join('')}</w:body></w:document>`;
    const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/><w:sz w:val="18"/><w:szCs w:val="18"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style></w:styles>`;
    return zip([
      ['[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>'],
      ['_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'],
      ['word/_rels/document.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>'],
      ['word/document.xml', doc], ['word/styles.xml', styles]]);
  }
  window.HTAdocx = {
    // pages: [{ el, landscape }]; saves name.docx
    download(pages, name) { const b = build(pages, name); const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = String(name || 'document').replace(/[\\/:*?"<>|]/g, '') + '.docx'; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000); },
    build,
  };
})();
