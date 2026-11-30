// HTA LAB — staff notes on any page. A small button at the bottom of every page opens the notes the staff left on it.
// The notes live in the staff store (scouting/plan.enc), encrypted with the team password like everything else.
(function () {
  'use strict';
  const me = document.currentScript; if (!me) return;
  const base = new URL('.', me.src).href;
  const page = location.pathname.replace(/^.*?\/(il\/|ec\/|lba\/|acb\/|bbl\/|gr\/|nbl\/|aba\/|vtb\/)?([^/]*)$/, (m, d, f) => (d || '') + (f || 'index.html'));
  const el = (tag, attrs = {}, ...kids) => { const n = document.createElement(tag); for (const [k, v] of Object.entries(attrs)) { if (v == null) continue; if (k === 'class') n.className = v; else if (k.startsWith('on')) n.addEventListener(k.slice(2), v); else n.setAttribute(k, v); } for (const c of kids.flat()) if (c != null) n.append(c.nodeType ? c : document.createTextNode(String(c))); return n; };
  const WHO = 'hta-scout-initials', who = () => { try { return localStorage.getItem(WHO) || ''; } catch { return ''; } };
  let staffP = null;
  function staff() {
    if (window.HTAStaff) return Promise.resolve(window.HTAStaff);
    if (!staffP) staffP = (async () => {
      if (!window.HTA_STAFF_CFG) { const c = await (await fetch(base + 'staff-cfg.json', { cache: 'no-store' })).json(); window.HTA_STAFF_CFG = { ...c, root: base }; }
      await new Promise((res, rej) => { const s = document.createElement('script'); s.src = base + 'staff.js'; s.onload = res; s.onerror = () => rej(new Error('could not load')); document.head.append(s); });
      return window.HTAStaff;
    })();
    return staffP;
  }
  const notesOf = (plan) => Object.values(plan?.pnotes || {}).filter((n) => n.page === page && !n.deleted).sort((a, b) => (a.t < b.t ? 1 : -1));
  const btn = el('button', { type: 'button', class: 'pn-btn no-print', 'aria-expanded': 'false', title: 'Staff notes on this page' }, '✎ Staff notes');
  const panel = el('div', { class: 'pn-panel no-print', hidden: '' });
  const count = (n) => { btn.textContent = n ? `✎ Staff notes (${n})` : '✎ Staff notes'; btn.classList.toggle('has', !!n); };
  async function paint() {
    const S = await staff().catch(() => null);
    if (!S) { panel.replaceChildren(el('p', { class: 'muted small' }, 'Staff notes are not available on this page.')); return; }
    const plan = await S.ready();
    if (!plan) { panel.replaceChildren(el('h3', {}, 'Staff notes'), S.unlockForm(() => paint(), 'Notes on this page are locked.')); return; }
    const list = notesOf(plan); count(list.length);
    const ta = el('textarea', { rows: '3', placeholder: 'Leave a note for the staff on this page…' }), msg = el('p', { class: 'muted small' });
    panel.replaceChildren(el('div', { class: 'pn-h' }, el('h3', {}, 'Staff notes on this page'), el('button', { type: 'button', class: 'pn-x', 'aria-label': 'Close', onclick: toggle }, '×')), ta,
      el('button', { type: 'button', class: 'btn small', onclick: async () => {
        const text = ta.value.trim(); if (!text) return; msg.textContent = 'Saving…';
        const id = 'n' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), t = new Date().toISOString();
        try { await S.save((pl) => { pl.pnotes ||= {}; pl.pnotes[id] = { id, page, title: document.title.replace(/ — HTA LAB.*$/, ''), text, by: who() || 'Staff', t, updatedAt: t }; }, 'Staff note'); paint(); }
        catch (err) { msg.textContent = 'Not saved: ' + err.message + '.'; }
      } }, 'Add note'), msg,
      el('ol', { class: 'pn-list' }, list.map((n) => el('li', {}, el('div', { class: 'pn-m' }, el('strong', {}, n.by), ' · ', new Date(n.t).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }),
        el('button', { type: 'button', class: 'pn-del', onclick: async () => { if (!confirm('Delete this note?')) return; try { await S.save((pl) => { const x = pl.pnotes?.[n.id]; if (x) { x.deleted = true; x.updatedAt = new Date().toISOString(); } }, 'Staff note deleted'); paint(); } catch (err) { msg.textContent = err.message; } } }, 'delete')), el('p', {}, n.text)))),
      !list.length ? el('p', { class: 'muted small' }, 'No notes yet. Notes are shared with the whole staff and encrypted.') : null);
  }
  function toggle() { const open = panel.hidden; panel.hidden = !open; btn.setAttribute('aria-expanded', String(open)); if (open) paint(); }
  btn.addEventListener('click', toggle);
  function boot() { document.body.append(btn, panel); staff().then((S) => S.ready()).then((plan) => { if (plan) count(notesOf(plan).length); }).catch(() => {}); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
