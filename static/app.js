// Small extras on top of the static pages: hover details, chart switching,
// team filter and sortable tables. Every page still works without this file.
(function () {
  // Home page: show the hovered team under the chart.
  const info = document.querySelector('.hover-info');
  if (info) {
    const show = (e) => { const g = e.target.closest('.dot'); if (g) info.textContent = g.getAttribute('aria-label'); };
    document.querySelectorAll('.dot').forEach((g) => { g.addEventListener('mouseenter', show); g.addEventListener('focus', show); });
  }

  // Players page: detail card, chart tabs, team filter.
  const detail = document.querySelector('.detail');
  if (detail) {
    let byId = {};
    fetch('players.json').then((r) => r.json()).then((list) => { list.forEach((p) => { byId[p.id] = p; }); }).catch(() => {});
    const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const pick = (g) => {
      document.querySelectorAll('.dot.on').forEach((d) => d.classList.remove('on'));
      g.classList.add('on');
      const p = byId[g.dataset.id];
      if (!p) { detail.textContent = g.getAttribute('aria-label'); return; }
      detail.innerHTML = `<h3>${esc(p.name)}</h3><p class="muted">${esc(p.team)} · ${p.gp} games</p><dl>${p.stats.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl><p><a href="player-${String(p.id).replace(/[^A-Za-z0-9]/g, '')}.html"><strong>Full player page →</strong></a></p>`;
    };
    document.querySelectorAll('.charts .dot').forEach((g) => {
      g.addEventListener('mouseenter', () => pick(g));
      g.addEventListener('focus', () => pick(g));
      g.addEventListener('click', () => pick(g));
    });
    document.querySelectorAll('[data-show]').forEach((b) => b.addEventListener('click', () => {
      document.querySelectorAll('[data-show]').forEach((x) => x.setAttribute('aria-pressed', x === b));
      document.querySelectorAll('.charts .chart').forEach((c) => { c.hidden = c.dataset.view !== b.dataset.show; });
    }));
    const sel = document.getElementById('team-filter');
    sel.addEventListener('change', () => {
      const t = sel.value;
      document.querySelectorAll('.charts .dot').forEach((g) => g.classList.toggle('dim', !!t && g.dataset.team !== t));
      document.querySelectorAll('#players tbody tr').forEach((tr) => { tr.hidden = !!t && tr.dataset.team !== t; });
    });
  }

  // Shot chart: offense / defense switch.
  document.querySelectorAll('[data-shots]').forEach((b) => b.addEventListener('click', () => {
    const sec = b.closest('section');
    sec.querySelectorAll('[data-shots]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    sec.querySelectorAll('[data-shots-pane]').forEach((p) => { p.hidden = p.dataset.shotsPane !== b.dataset.shots; });
  }));

  // Sortable tables.
  document.querySelectorAll('table.sortable').forEach((table) => {
    const heads = [...table.querySelectorAll('thead th')];
    heads.forEach((th, i) => th.querySelector('button').addEventListener('click', () => {
      const desc = th.getAttribute('aria-sort') !== 'descending';
      heads.forEach((h) => h.removeAttribute('aria-sort'));
      th.setAttribute('aria-sort', desc ? 'descending' : 'ascending');
      const body = table.tBodies[0];
      const rows = [...body.rows];
      const num = th.classList.contains('num');
      rows.sort((a, b) => {
        const x = a.cells[i].dataset.v, y = b.cells[i].dataset.v;
        const c = num ? Number(x) - Number(y) : x.localeCompare(y);
        return desc ? -c : c;
      });
      rows.forEach((r) => body.appendChild(r));
    }));
  });
})();

// Home page: games browser (team and round filters).
(() => {
  const box = document.getElementById('games-filter');
  if (!box) return;
  const team = box.querySelector('[data-g="team"]'), round = box.querySelector('[data-g="round"]'), count = box.querySelector('[data-g="count"]');
  const cards = [...document.querySelectorAll('.gcards .gcard')];
  const apply = () => {
    let n = 0;
    for (const c of cards) { const ok = (!team.value || c.dataset.t.split(' ').includes(team.value)) && (!round.value || c.dataset.r === round.value); c.hidden = !ok; if (ok) n++; }
    count.textContent = `${n} game${n === 1 ? '' : 's'}`;
  };
  team.addEventListener('change', () => { if (team.value) round.value = ''; apply(); });
  round.addEventListener('change', apply);
  apply();
})();

// Show game times in the visitor's own time zone.
(() => {
  const day = (d) => { const a = new Date(); a.setHours(0, 0, 0, 0); const b = new Date(d); b.setHours(0, 0, 0, 0); return Math.round((b - a) / 86400000); };
  document.querySelectorAll('time[data-utc]').forEach((el) => {
    const v = el.dataset.utc; if (!v) return;
    const d = new Date(v); if (isNaN(d)) return;
    const n = day(d);
    const date = n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
    el.textContent = `${date} · ${d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`;
  });
})();

// Home boards: show the full list on demand.
document.querySelectorAll('.board-more').forEach((b) => b.addEventListener('click', () => {
  const card = b.closest('.board'), open = card.classList.toggle('open');
  b.setAttribute('aria-expanded', String(open));
  b.textContent = open ? 'Show top 10' : `Show all ${b.dataset.n} players`;
  if (!open) card.scrollIntoView({ block: 'nearest' });
}));

// ---- Share: turn the page's key numbers into a short text for WhatsApp / e-mail ----
(function () {
  'use strict';
  const go = () => {
    const h1 = document.querySelector('.cover h1, main h1, h1'); if (!h1 || document.getElementById('share-btn')) return;
    const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();
    const lines = () => {
      const out = [];
      document.querySelectorAll('.sr-direct, .tiles .tile, .r-grid .rs').forEach((n) => {
        if (out.length >= 8 || n.closest('[hidden]')) return;
        if (n.classList.contains('tile')) { const l = clean(n.querySelector('.label')?.textContent), b = clean(n.querySelector('.big')?.textContent), s = clean(n.querySelector('.sub')?.textContent); if (l && b) out.push(`• ${l}: ${b}${s ? ' (' + s + ')' : ''}`); }
        else if (n.classList.contains('rs')) { const l = clean(n.querySelector('span')?.textContent), b = clean(n.querySelector('b')?.textContent); if (l && b) out.push(`• ${l}: ${b}`); }
        else out.push('• ' + clean(n.textContent));
      });
      return out;
    };
    const btn = document.createElement('button');
    btn.type = 'button'; btn.id = 'share-btn'; btn.className = 'btn ghost small share-btn no-print'; btn.textContent = 'Share';
    btn.title = 'Share the key numbers of this page (WhatsApp, e-mail, copy)';
    btn.addEventListener('click', async () => {
      const text = `HTA LAB — ${clean(h1.textContent)}\n${lines().join('\n')}\n${location.href}`;
      if (navigator.share) { try { await navigator.share({ title: 'HTA LAB — ' + clean(h1.textContent), text }); return; } catch (e) { if (e && e.name === 'AbortError') return; } }
      let box = document.getElementById('share-box');
      if (!box) { box = document.createElement('div'); box.id = 'share-box'; box.className = 'share-box'; document.body.append(box); }
      box.innerHTML = '';
      const ta = document.createElement('textarea'); ta.value = text; ta.rows = Math.min(12, text.split('\n').length + 1);
      const copy = document.createElement('button'); copy.type = 'button'; copy.className = 'btn small'; copy.textContent = 'Copy';
      copy.onclick = async () => { try { await navigator.clipboard.writeText(text); copy.textContent = 'Copied'; } catch { ta.select(); document.execCommand('copy'); copy.textContent = 'Copied'; } };
      const wa = document.createElement('a'); wa.className = 'btn small'; wa.href = 'https://wa.me/?text=' + encodeURIComponent(text); wa.target = '_blank'; wa.rel = 'noopener'; wa.textContent = 'WhatsApp';
      const close = document.createElement('button'); close.type = 'button'; close.className = 'btn ghost small'; close.textContent = 'Close'; close.onclick = () => box.remove();
      const row = document.createElement('div'); row.className = 'share-row'; row.append(copy, wa, close);
      box.append(ta, row);
    });
    const host = document.querySelector('.cover .wrap > div') || h1.parentElement;
    host.append(btn);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', go); else go();
})();

// "Save for offline" (game-day pack): a small service worker keeps copies of this pack and the pages it links to.
(() => {
  const btn = document.getElementById('offline-btn'), msg = document.getElementById('offline-msg');
  if (!btn || !('serviceWorker' in navigator)) { if (btn) btn.hidden = true; return; }
  const root = new URL(/\/il\//.test(location.pathname) ? '../' : './', location.href).href;
  btn.addEventListener('click', async () => {
    msg.textContent = 'Saving…';
    try {
      const reg = await navigator.serviceWorker.register(root + 'sw.js', { scope: root });
      const sw = reg.active || reg.waiting || reg.installing || (await navigator.serviceWorker.ready).active;
      const urls = new Set([location.href.split('#')[0], root + 'access.json', root + 'lock.js']);
      document.querySelectorAll('link[rel=stylesheet][href], script[src]').forEach((n) => { const u = new URL(n.getAttribute('href') || n.getAttribute('src'), location.href); if (u.origin === location.origin) urls.add(u.href); });
      document.querySelectorAll('a[href]').forEach((a) => { const u = new URL(a.getAttribute('href'), location.href); if (u.origin === location.origin && /(scouting-report-|characteristics|matchup-planner|team-HTA-|game-\d+)/.test(u.pathname) && urls.size < 40) urls.add(u.href.split('#')[0]); });
      navigator.serviceWorker.addEventListener('message', (e) => { if (e.data?.saved != null) msg.textContent = `✓ Saved ${e.data.saved} pages and files on this device. They open without internet (unlock once while online).`; }, { once: true });
      (sw || navigator.serviceWorker.controller)?.postMessage({ cache: [...urls] });
      setTimeout(() => { if (msg.textContent === 'Saving…') navigator.serviceWorker.ready.then((r) => r.active.postMessage({ cache: [...urls] })); }, 1500);
    } catch (err) { msg.textContent = 'Could not save for offline: ' + err.message; }
  });
})();

// "More" menu: type to find a page.
document.querySelectorAll('.nav-more').forEach((d) => {
  const q = d.querySelector('.nav-more-q'); if (!q) return;
  d.addEventListener('toggle', () => { if (d.open) setTimeout(() => q.focus(), 30); });
  q.addEventListener('input', () => { const v = q.value.trim().toLowerCase(); d.querySelectorAll('.nav-more-list a:not(.nav-more-all)').forEach((a) => { a.hidden = !!v && !a.textContent.toLowerCase().includes(v); }); });
});

// ---------- Frame: phone menu drawer, dark mode, ⌘K quick search ----------
(() => {
  const html = document.documentElement;
  const logo = document.querySelector('.top .logo'); const ROOT = logo ? logo.getAttribute('href').replace(/index\.html$/, '') : '';
  // menu drawer (phones)
  document.querySelectorAll('.nav-toggle').forEach((b) => b.addEventListener('click', () => { const on = html.classList.toggle('nav-open'); document.querySelectorAll('.nav-toggle').forEach((x) => x.setAttribute('aria-expanded', String(on))); }));
  document.addEventListener('click', (e) => { if (html.classList.contains('nav-open') && !e.target.closest('.top, .nav-toggle')) html.classList.remove('nav-open'); });
  // dark mode
  const paintTheme = () => document.querySelectorAll('.theme-l').forEach((x) => { x.textContent = html.classList.contains('dark') ? 'Light mode' : 'Dark mode'; });
  paintTheme();
  document.querySelectorAll('.theme-btn').forEach((b) => b.addEventListener('click', () => { const on = html.classList.toggle('dark'); try { localStorage.setItem('hta-theme', on ? 'dark' : 'light'); } catch { /* */ } paintTheme(); }));
  // quick search
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const STAFF = [['Today — staff home', 'staff-home.html'], ['Strategy', 'strategy.html'], ['Free agency', 'free-agency.html'], ['Pre-game scouting report', 'pregame-report.html'], ['Practice plan', 'practice-plan.html'], ['Game tracker', 'game-tracker.html'], ['Staff tools', 'staff-tools.html'], ['Roster planner', 'roster-planner.html'], ['Israeli market', 'israeli-market.html'], ['Scouting', 'scouting.html'], ['Bench mode', 'bench.html'], ['Calendar & birthdays', 'calendar.html'], ['Hapoel', 'index.html'], ['All pages', 'tools.html']];
  let IDX = null, box = null, sel = 0, items = [];
  async function load() { if (IDX) return IDX; try { IDX = await (await fetch(ROOT + 'search-index.json')).json(); } catch { IDX = { leagues: [], teams: [], players: [], pages: [] }; } return IDX; }
  function results(q) {
    const k = norm(q.trim()), pfx = Object.fromEntries((IDX?.leagues || []).map((l) => [l[0], l[2]])), lgName = Object.fromEntries((IDX?.leagues || []).map((l) => [l[0], l[1]]));
    const out = [];
    for (const [t, h] of STAFF) if (!k || norm(t).includes(k)) out.push({ t, s: 'Staff', h: ROOT + h });
    if (k) {
      for (const p of IDX?.players || []) if (norm(p[0]).includes(k)) out.push({ t: p[0], lg: lgName[p[4]] || '', s: `Player · ${p[1]}`, h: ROOT + (pfx[p[4]] || '') + p[3] });
      for (const t of IDX?.teams || []) if (norm(t[1]).includes(k)) out.push({ t: t[1], lg: lgName[t[4]] || '', s: 'Team', h: ROOT + (pfx[t[4]] || '') + t[3] });
      for (const p of IDX?.pages || []) { const lgN = p[3] === 'hub' ? 'both leagues hapoel staff' : (lgName[p[3]] || ''); const full = norm(p[0] + ' ' + lgN); const ks = k.split(/\s+/).filter(Boolean); const all = ks.every((w) => full.includes(w)); const hit = all ? null : (p[2] || []).find((x) => norm(x).includes(k)); if (all || hit) out.push({ t: p[0], lg: p[3] === 'hub' ? 'Both leagues' : lgName[p[3]] || '', s: hit ? 'Section: ' + hit : 'Page', h: ROOT + p[1] }); }
    }
    return out.slice(0, 40);
  }
  function paint(q) {
    items = results(q); sel = Math.min(sel, Math.max(0, items.length - 1));
    box.querySelector('.cmdk-list').innerHTML = items.map((r, i) => `<a href="${esc(r.h)}" class="${i === sel ? 'on' : ''}"><b>${esc(r.t)}${r.lg ? ` <em class="cmdk-lg">${esc(r.lg)}</em>` : ''}</b><span>${esc(r.s)}</span></a>`).join('') || '<p class="cmdk-none">Nothing found.</p>';
  }
  async function open() {
    if (!box) { box = document.createElement('div'); box.className = 'cmdk'; box.innerHTML = '<div class="cmdk-dlg" role="dialog" aria-label="Search everything"><input type="search" placeholder="Search players, teams, pages, staff tools…" aria-label="Search"><div class="cmdk-list"></div><p class="cmdk-help">↑ ↓ to move · Enter to open · Esc to close</p></div>'; document.body.append(box);
      const inp = box.querySelector('input');
      inp.addEventListener('input', () => { sel = 0; paint(inp.value); });
      inp.addEventListener('keydown', (e) => { if (e.key === 'ArrowDown') { sel = Math.min(items.length - 1, sel + 1); paint(inp.value); e.preventDefault(); } else if (e.key === 'ArrowUp') { sel = Math.max(0, sel - 1); paint(inp.value); e.preventDefault(); } else if (e.key === 'Enter' && items[sel]) location.href = items[sel].h; });
      box.addEventListener('click', (e) => { if (e.target === box) close(); }); }
    box.hidden = false; html.classList.add('cmdk-open'); const inp = box.querySelector('input'); inp.value = ''; sel = 0; await load(); paint(''); inp.focus();
  }
  const close = () => { if (box) box.hidden = true; html.classList.remove('cmdk-open'); };
  document.querySelectorAll('.cmdk-btn').forEach((b) => b.addEventListener('click', open));
  document.addEventListener('keydown', (e) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); box && !box.hidden ? close() : open(); } else if (e.key === 'Escape' && box && !box.hidden) close(); else if (e.key === '/' && !e.target.closest('input, textarea, select, [contenteditable]')) { e.preventDefault(); open(); } });
})();

// countdown to the next game ("in 1 d 20 h")
(() => {
  const tick = () => document.querySelectorAll('[data-countdown]').forEach((el) => { const t = Date.parse(el.dataset.countdown); if (!t) return; const d = t - Date.now(); if (d < 0) { el.textContent = d > -3 * 36e5 ? 'Live now' : ''; return; } const dd = Math.floor(d / 864e5), hh = Math.floor((d % 864e5) / 36e5), mm = Math.floor((d % 36e5) / 6e4); el.textContent = new Date(t).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' }) + ' · in ' + (dd ? dd + ' d ' + hh + ' h' : hh ? hh + ' h ' + mm + ' min' : mm + ' min'); });
  document.querySelectorAll('[data-hhmm]').forEach((el) => { const t = Date.parse(el.dataset.hhmm); if (t) el.textContent = new Date(t).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', hour12: false }); });
  tick(); setInterval(tick, 30000);
})();

// section bar: on long pages, a sticky row of the page's sections (jump + "you are here")
(() => {
  const main = document.querySelector('main.wrap'); if (!main || main.querySelector('.hap-toc, .st-nav, .sg-wrap, #pp-app, #gt-app, #rp-app')) return;
  const secs = [...main.querySelectorAll(':scope > section.card > h2, :scope > .grid2 > section.card > h2, :scope > div > section.card > h2')].filter((h) => h.textContent.trim().length > 1 && h.offsetParent !== null);
  if (secs.length < 5) return;
  const bar = document.createElement('nav'); bar.className = 'secbar'; bar.setAttribute('aria-label', 'Sections on this page');
  secs.forEach((h, i) => { const s = h.closest('section'); if (!s.id) s.id = 'sec-' + (i + 1); const a = document.createElement('a'); a.href = '#' + s.id; a.textContent = h.textContent.trim().replace(/\s+/g, ' ').slice(0, 42); bar.append(a); });
  const first = main.firstElementChild; main.insertBefore(bar, first && first.classList.contains('tiles') ? first.nextSibling : first);
  const links = [...bar.querySelectorAll('a')];
  const io = new IntersectionObserver((es) => { for (const e of es) if (e.isIntersecting) { links.forEach((a) => a.classList.toggle('on', a.getAttribute('href') === '#' + e.target.id)); const on = bar.querySelector('a.on'); if (on) bar.scrollTo({ left: on.offsetLeft - 40, behavior: 'smooth' }); } }, { rootMargin: '-30% 0px -60% 0px' });
  secs.forEach((h) => io.observe(h.closest('section')));
})();

// hide / show the sidebar on desktop (remembered on this device); shortcut: backslash
(() => {
  const html = document.documentElement;
  const set = (off) => { html.classList.toggle('side-off', off); try { localStorage.setItem('hta-side', off ? 'off' : 'on'); } catch { /* */ } window.dispatchEvent(new Event('resize')); };
  document.querySelectorAll('.side-toggle').forEach((b) => b.addEventListener('click', () => set(!html.classList.contains('side-off'))));
  document.addEventListener('keydown', (e) => { if (e.key === '\\' && !e.metaKey && !e.ctrlKey && !e.target.closest('input, textarea, select, [contenteditable]')) { e.preventDefault(); set(!html.classList.contains('side-off')); } });
})();

// loading placeholder: only while the box still says "Loading…" (a page that writes its messages there shows them)
(() => {
  for (const p of document.querySelectorAll('[id$="-app"] > p.muted:only-child')) {
    if (!/^\s*Loading/i.test(p.textContent)) continue;
    p.classList.add('skel');
    new MutationObserver((m, o) => { if (!/^\s*Loading/i.test(p.textContent) || !p.isConnected) { p.classList.remove('skel'); o.disconnect(); } }).observe(p, { childList: true, characterData: true, subtree: true });
  }
})();

// Printing / Save as PDF: no browser date or web address on the pages. The page margins are set to zero (so the
// browser has nowhere to print them) and the content is framed by a table whose empty header and footer rows repeat
// on every printed page, giving each page its own top and bottom margin.
(() => {
  let fr = null, T0 = null;
  const wrap = () => {
    if (fr) return;
    fr = document.createElement('table'); fr.className = 'print-frame';
    fr.innerHTML = '<thead><tr><td><div class="pf-sp"></div></td></tr></thead><tfoot><tr><td><div class="pf-sp"></div></td></tr></tfoot><tbody><tr><td class="pf-c"></td></tr></tbody>';
    const c = fr.querySelector('.pf-c');
    [...document.body.childNodes].forEach((n) => { if (n.nodeName !== 'SCRIPT') c.appendChild(n); });
    document.body.prepend(fr);
    // a shared PDF must not lead back to the site: no clickable links, no site name in the document title
    document.querySelectorAll('a[href]').forEach((x) => { x.dataset.pfHref = x.getAttribute('href'); x.removeAttribute('href'); });
    T0 = document.title; document.title = T0.replace(/\s*[·|—-]\s*HTA LAB\s*$/i, '').replace(/HTA LAB/gi, 'Hapoel Tel Aviv');
  };
  const unwrap = () => {
    if (!fr) return;
    [...fr.querySelector('.pf-c').childNodes].forEach((n) => document.body.insertBefore(n, fr));
    fr.remove(); fr = null;
    document.querySelectorAll('a[data-pf-href]').forEach((x) => { x.setAttribute('href', x.dataset.pfHref); delete x.dataset.pfHref; });
    if (T0 != null) { document.title = T0; T0 = null; }
  };
  addEventListener('beforeprint', wrap); addEventListener('afterprint', unwrap);
  try { matchMedia('print').addEventListener('change', (e) => (e.matches ? wrap() : unwrap())); } catch { /* old browsers */ }
})();
