// HTA LAB — Staff home: one page for the morning. Public data (games, trap-game warnings, birthdays) from
// staff-home.json; the staff's own things (practice, tasks, games to watch, roster plans…) from the encrypted store.
(() => {
  const app = document.getElementById('sh-app'); if (!app) return;
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const dstr = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
  const today = dstr(new Date()), plus = (n) => dstr(new Date(Date.now() + n * 864e5));
  const days = (d) => Math.round((new Date(d + 'T12:00:00') - new Date(today + 'T12:00:00')) / 864e5);
  const fmtD = (d) => new Date(d + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
  const badge = (c) => `<span class="comp-tag comp-${c}">${c === 'el' ? 'EL' : 'IL'}</span>`;
  let D = null, ST = null, q = '', TG = [];

  function games() {
    const up = D.games.filter((g) => !g[5] && g[0] >= today).slice(0, 4), last = D.games.filter((g) => g[5]).slice(-2).reverse();
    const T = new Map(D.trap.map((t) => [t.d + t.opp, t]));
    return `<section class="sh-card sh-games"><h2>Next games</h2>${up.map((g) => { const t = T.get(g[0] + g[4]), n = days(g[0]);
      return `<div class="sh-g${t?.trap ? ' trap' : ''}"><div><b>${n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : fmtD(g[0])}</b> ${g[1] ? '· ' + esc(g[1]) : ''}</div><div>${badge(g[2])} <strong>${g[3] ? 'vs' : '@'} ${esc(g[4])}</strong></div>
${t ? `<div class="sh-rest">Rest: us ${t.ourRest ?? '–'} d · them ${t.theirRest ?? '–'} d${t.form ? ` · their form ${esc(t.form)}` : ''}</div>${t.trap ? `<div class="sh-trap">⚠ Trap game: ${esc(t.why.join('; '))}</div>` : t.why.length ? `<div class="sh-why">${esc(t.why.join('; '))}</div>` : ''}` : ''}</div>`; }).join('') || '<p class="muted">No games scheduled.</p>'}
${last.length ? `<p class="sh-last">Last: ${last.map((g) => `<a href="${esc(g[6] || '#')}" class="${g[5][0] > g[5][1] ? 'pos' : 'neg'}">${g[5][0] > g[5][1] ? 'W' : 'L'} ${g[5][0]}–${g[5][1]} ${g[3] ? 'vs' : '@'} ${esc(g[4])}</a>`).join(' · ')}</p>` : ''}</section>`;
  }
  function birthdays() {
    const L = D.bd.map(([b, n]) => { const y = +today.slice(0, 4); let d = `${y}-${b.slice(5, 10)}`; if (d < today) d = `${y + 1}-${b.slice(5, 10)}`; return { d, n, age: +d.slice(0, 4) - +b.slice(0, 4) }; }).filter((x) => days(x.d) <= 14).sort((a, b) => a.d.localeCompare(b.d));
    return `<section class="sh-card"><h2>🎂 Birthdays — next 2 weeks</h2>${L.map((x) => `<p><b>${days(x.d) === 0 ? 'Today' : fmtD(x.d)}</b> ${esc(x.n)} <span class="muted">turns ${x.age}</span></p>`).join('') || '<p class="muted">None.</p>'}</section>`;
  }
  function staff() {
    if (!ST) return `<section class="sh-card sh-wide"><h2>Staff</h2><div id="sh-unlock"></div></section>`;
    const pr = Object.values(ST.practice || {}).filter((p) => !p.deleted && p.date >= today && p.date <= plus(2)).sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));
    const tools = Object.values(ST.tools || {}).filter((r) => !r.deleted), due = [];
    const DUE = { targets: 'deadline', contracts: 'date', assign: 'date', tasks: 'due', rtp: 'expected', dev: 'check', video: 'due', sponsor: 'date' };
    const NAME = { targets: '🎯 Target', contracts: '📅 Contract', assign: '🔭 Assignment', tasks: '✅ Task', rtp: '🩺 Return to play', dev: '📈 Development', video: '🎬 Video', sponsor: '🤝 Sponsor' };
    for (const r of tools) { const k = DUE[r.m]; if (!k || !r[k]) continue; if (/done|signed|lost|full|shown/i.test(r.stage || r.status || '')) continue; const n = days(r[k]); if (n <= 7) due.push({ r, n, k }); }
    due.sort((a, b) => a.n - b.n);
    const watch = Object.values(ST.sgames || {}).filter((g) => !g.deleted && g.status === 'planned' && g.date >= today && g.date <= plus(7)).sort((a, b) => a.date.localeCompare(b.date));
    const inj = Object.values(ST.avail || {}).filter((a) => a.status === 'out' || a.status === 'doubt');
    const title = (r) => r.player || r.task || r.what || r.game || r.sponsor || r.q || '—';
    return `<section class="sh-card"><h2>📋 Practice</h2>${pr.map((p) => `<p><a href="practice-plan.html?open=${esc(p.id)}"><b>${days(p.date) === 0 ? 'Today' : fmtD(p.date)} ${esc(p.start || '')}</b> ${esc(p.subject || 'Practice')}</a></p>`).join('') || '<p class="muted">No practice saved for the next days. <a href="practice-plan.html">Plan one →</a></p>'}</section>
<section class="sh-card"><h2>⏰ Due this week</h2>${due.map(({ r, n, k }) => `<p class="${n < 0 ? 'neg' : ''}"><a href="staff-tools.html?tool=${esc(r.m)}">${NAME[r.m]}: <b>${esc(title(r))}</b></a> — ${n < 0 ? -n + ' days late' : n === 0 ? 'today' : fmtD(r[k])}</p>`).join('') || '<p class="muted">Nothing due.</p>'}</section>
<section class="sh-card"><h2>🎥 Games to watch</h2>${watch.map((g) => `<p><b>${fmtD(g.date)}</b> ${esc(g.home)} vs ${esc(g.away)} <span class="muted">${esc(g.league || '')}${(g.who || []).length ? ' · ' + esc(g.who.join(', ')) : ''}</span></p>`).join('') || '<p class="muted">None planned. <a href="game-tracker.html">Game tracker →</a></p>'}</section>
<section class="sh-card"><h2>🩹 Not fully available</h2>${inj.map((a) => `<p><b>${esc(a.name)}</b> — ${a.status === 'out' ? 'Out' : 'Doubtful'}${a.note ? ' · ' + esc(a.note) : ''}</p>`).join('') || '<p class="muted">Everyone available (staff marks).</p>'}</section>`;
  }

  // the next opponent's recent games: which ones the staff already watched (game tracker)
  function oppVideo() {
    const nx = D.games.find((g) => !g[5] && g[0] >= today); if (!nx || !TG.length) return '';
    const L = TG.find((l) => l.k === nx[2]); if (!L) return '';
    const nm = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z ]/g, ' ').split(/\s+/).filter((w) => w.length > 3);
    const key = nm(nx[4]), isOpp = (t) => { const w = nm(t); return key.filter((k) => w.includes(k)).length >= Math.min(2, key.length); };
    const G = L.g.filter((r) => r[4] != null && (isOpp(r[2]) || isOpp(r[3]))).sort((a, b) => b[1].localeCompare(a[1])).slice(0, 6);
    if (!G.length) return '';
    const seen = new Set(Object.values(ST?.sgames || {}).filter((g) => !g.deleted && g.src === 'site' && g.status === 'watched').map((g) => g.lg + ':' + g.code));
    const n = G.filter((r) => seen.has(L.k + ':' + r[0])).length;
    return `<section class="sh-card"><h2>🎬 ${esc(nx[4])} on video <small>${n}/${G.length}</small></h2>${G.map((r) => { const ok = seen.has(L.k + ':' + r[0]); return `<p>${ok ? '✅' : '⬜'} <a href="${esc(r[6] || '#')}">${fmtD(r[1])} ${esc(r[2])} ${r[4]}–${r[5]} ${esc(r[3])}</a></p>`; }).join('')}<p class="muted small">Ticked = marked “Watched” in the <a href="game-tracker.html">game tracker</a>.</p></section>`;
  }
  // search everything the staff wrote
  function search() {
    if (!ST || q.trim().length < 2) return '';
    const k = q.toLowerCase(), hits = [];
    const add = (where, href, title, obj) => { const t = JSON.stringify(obj).toLowerCase(); if (t.includes(k)) { const raw = JSON.stringify(obj), i = raw.toLowerCase().indexOf(k); hits.push({ where, href, title, snip: raw.slice(Math.max(0, i - 50), i + 70).replace(/["{}\[\]]/g, ' ') }); } };
    for (const p of Object.values(ST.practice || {})) if (!p.deleted) add('Practice plan', `practice-plan.html?open=${p.id}`, `${p.date} ${p.subject || ''}`, p);
    for (const r of Object.values(ST.tools || {})) if (!r.deleted) add('Staff tools', `staff-tools.html?tool=${r.m}`, r.player || r.task || r.what || r.game || r.name || r.sponsor || r.q || r.m, r);
    for (const g of Object.values(ST.sgames || {})) if (!g.deleted) add('Game tracker', 'game-tracker.html', `${g.date} ${g.home} vs ${g.away}`, g);
    for (const r of Object.values(ST.rplan || {})) if (!r.deleted) add('Roster planner', 'roster-planner.html', r.name, r);
    for (const r of Object.values(ST.imkt || {})) if (!r.deleted) add('Israeli market', 'israeli-market.html', r.n, r);
    for (const r of Object.values(ST.fa || {})) if (!r.deleted) add('Free agency', 'free-agency.html#board', r.n, r);
    for (const r of Object.values(ST.plans || {})) add('Game plans', 'staff-room.html', r.opp || r.id, r);
    for (const r of Object.values(ST.events || {})) add('Staff calendar', 'staff-room.html', r.title || r.id, r);
    for (const r of Object.values(ST.pnotes || {})) add('Page notes', r.page || '#', r.page || 'Note', r);
    return `<section class="sh-card sh-wide"><h2>Search results <small>${hits.length}</small></h2>${hits.slice(0, 60).map((h) => `<p><a href="${esc(h.href)}"><b>${esc(h.where)}</b> · ${esc(h.title)}</a><br><span class="muted small">…${esc(h.snip)}…</span></p>`).join('') || '<p class="muted">Nothing found.</p>'}</section>`;
  }
  function paint() {
    app.innerHTML = `<div class="sh-search"><input type="search" placeholder="🔎 Search everything the staff wrote — practices, targets, notes, games watched…" value="${esc(q)}" id="sh-q"${ST ? '' : ' disabled'}></div>
<div class="sh-grid">${search()}${games()}${staff()}${oppVideo()}${birthdays()}</div>`;
    if (!ST && window.HTAStaff) app.querySelector('#sh-unlock')?.append(window.HTAStaff.unlockForm((pl) => { ST = pl; paint(); }, 'Unlock to see practice, tasks, games to watch and injuries.'));
  }
  app.addEventListener('input', (e) => { if (e.target.id === 'sh-q') { q = e.target.value; paint(); const n = app.querySelector('#sh-q'); n.focus(); n.setSelectionRange(q.length, q.length); } });
  async function boot() {
    try { D = await (await fetch('staff-home.json', { cache: 'no-store' })).json(); } catch { app.textContent = 'Could not load.'; return; }
    try { TG = await (await fetch('tracker-games.json', { cache: 'no-store' })).json(); } catch { TG = []; }
    if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname) && new URLSearchParams(location.search).has('demo')) { const mem = {}; window.HTAStaff = { ready: async () => mem, save: async (fn) => { fn(mem); return mem; }, canSave: () => true, unlockForm: () => document.createTextNode('') }; }
    ST = window.HTAStaff ? await window.HTAStaff.ready() : null;
    paint();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
