// HTA LAB — "How they scored on us" tagging for Bench mode (same categories as the live page; kept on this device).
(() => {
  const box = document.getElementById('pts-tags'); if (!box) return;
  const BASE = ['AVOID', '1 DEFENSE', '1 ON 1', 'OVERHELP', 'CLOSE OUT', 'OREB', 'TRANSITION'];
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const day = new Date().toISOString().slice(0, 10), KEY = 'hta-pts-tags:bench:' + day;
  const get = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k) || 'null'); return v ?? d; } catch { return d; } };
  const set = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* full */ } };
  const cats = () => { const c = get('hta-pts-cats', null); return Array.isArray(c) && c.length ? c : BASE.slice(); };
  let edit = false, open = false, q = 1, msg = '';
  function paint() {
    const L = get(KEY, []), C = cats(), total = L.reduce((a, x) => a + x.p, 0);
    box.innerHTML = `<div class="hl-card hl-tags"><div class="hl-tgh"><h3>How they scored on us (${total} pts)</h3><span class="hl-btns"><label class="small">Quarter <select data-q="1">${[1, 2, 3, 4, 5].map((n) => `<option value="${n}"${n === q ? ' selected' : ''}>${n <= 4 ? 'Q' + n : 'OT'}</option>`).join('')}</select></label><button type="button" class="btn ghost small" data-undo="1">↶ Undo</button><button type="button" class="btn ghost small" data-edit="1">${edit ? '✓ Done' : '✎ Categories'}</button><button type="button" class="btn ghost small" data-copy="1">Copy summary</button><button type="button" class="btn small" data-save="1">💾 Save for the staff</button><button type="button" class="btn ghost small" data-backup="1">⬇ Backup file</button></span></div>${msg ? `<p class="im-msg">${esc(msg)}</p>` : ''}
<p class="muted small">Tap +2, +3 or +1 on the reason for each basket they score, − to take the last one back. Saved on this phone (today's game).</p>
<div class="hl-tgl">${C.map((c) => { const m = L.filter((x) => x.c === c), pts = m.reduce((a, x) => a + x.p, 0); return `<div class="hl-tg"><b>${esc(c)}</b><span class="hl-tgbar"><i style="width:${total ? Math.round(100 * pts / total) : 0}%"></i></span><span class="hl-tgn">${pts} pts · ${m.length}×</span><span class="hl-tgb">${[2, 3, 1].map((p) => `<button type="button" class="btn small" data-add="${esc(c)}|${p}">+${p}</button>`).join('')}<button type="button" class="btn ghost small hl-minus" data-minus="${esc(c)}"${m.length ? '' : ' disabled'}>−</button></span>${edit ? `<button type="button" class="linkish" data-rmcat="${esc(c)}">remove</button>` : ''}</div>`; }).join('')}</div>
${edit ? `<form class="hl-tgadd" data-addcat="1"><input type="text" maxlength="30" placeholder="New category, e.g. POST UP"><button type="submit" class="btn small">＋ Add category</button><button type="button" class="linkish" data-reset="1">reset to the 7 defaults</button></form>` : ''}
${L.length ? `<details class="hl-tgall"${open ? ' open' : ''}><summary>Every tag (${L.length}) — tap ✕ to delete one</summary><ol>${L.map((x, i) => ({ x, i })).reverse().map(({ x, i }) => `<li><span>${esc(x.c)} +${x.p} · Q${x.q}</span><button type="button" class="linkish" data-del="${i}">✕</button></li>`).join('')}</ol><button type="button" class="linkish" data-clear="1">Delete all tags of today</button></details>` : ''}</div>`;
  }
  box.addEventListener('toggle', (e) => { if (e.target.matches('details')) open = e.target.open; }, true);
  box.addEventListener('change', (e) => { if (e.target.dataset.q) { q = +e.target.value; } });
  box.addEventListener('submit', (e) => { e.preventDefault(); const v = e.target.querySelector('input').value.trim().toUpperCase(); if (v && !cats().includes(v)) set('hta-pts-cats', [...cats(), v]); paint(); });
  box.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return; const d = b.dataset, L = get(KEY, []);
    if (d.add) { const [c, p] = d.add.split('|'); L.push({ c, p: +p, q, at: Date.now() }); set(KEY, L); }
    else if (d.minus) { for (let i = L.length - 1; i >= 0; i--) if (L[i].c === d.minus) { L.splice(i, 1); break; } set(KEY, L); }
    else if (d.undo) { L.pop(); set(KEY, L); }
    else if (d.del) { L.splice(+d.del, 1); set(KEY, L); }
    else if (d.clear) { if (!window.confirm('Delete all tags of today?')) return; set(KEY, []); }
    else if (d.save) { (async () => { const S = window.HTAStaff; try { const ST = S ? await S.ready() : null; if (!ST) { msg = 'Unlock first (Scouting page) to save for the staff — the tags are kept on this phone.'; paint(); return; } msg = 'Saving…'; paint(); await S.save((pl) => { pl.ptags ||= {}; pl.ptags['bench:' + day] = { day, tags: get(KEY, []), cats: cats(), updatedAt: new Date().toISOString() }; }, 'Points-against tags (bench ' + day + ')'); msg = '✓ Saved for the staff at ' + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); } catch (er) { msg = 'Not saved: ' + er.message; } paint(); })(); return; }
    else if (d.backup) { const blob = new Blob([JSON.stringify({ day, tags: L, cats: cats() }, null, 1)], { type: 'application/json' }); const a2 = document.createElement('a'); a2.href = URL.createObjectURL(blob); a2.download = `tags-bench-${day}.json`; a2.click(); return; }
    else if (d.edit) edit = !edit;
    else if (d.rmcat) set('hta-pts-cats', cats().filter((x) => x !== d.rmcat));
    else if (d.reset) set('hta-pts-cats', BASE.slice());
    else if (d.copy) { const t = `How they scored on us (${L.reduce((a, x) => a + x.p, 0)} pts)\n` + cats().map((c) => { const m = L.filter((x) => x.c === c); return m.length ? `${c}: ${m.reduce((a, x) => a + x.p, 0)} pts (${m.length})` : null; }).filter(Boolean).join('\n'); try { navigator.clipboard.writeText(t); b.textContent = '✓ Copied'; setTimeout(paint, 1500); return; } catch { window.prompt('Copy:', t); } }
    else return;
    paint();
  });
  paint();
})();
