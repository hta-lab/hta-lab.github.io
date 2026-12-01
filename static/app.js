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
