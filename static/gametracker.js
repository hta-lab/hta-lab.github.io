// HTA LAB — Game tracker (Scouting). Games the staff follow in any league, who watched them, notes on the game
// and on the players. Saved in the staff store (scouting/plan.enc), encrypted with the team password.
// Games that are on the site are picked from tracker-games.json (every league) and keep their score and link up to date.
(() => {
  const app = document.getElementById('gt-app'); if (!app) return;
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const uid = () => 'G' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const nowIso = () => new Date().toISOString();
  const dstr = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
  const today = () => dstr(new Date()), plus = (n) => dstr(new Date(Date.now() + n * 864e5));
  const norm = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const BY = (() => { try { return localStorage.getItem('hta-scout-initials') || ''; } catch { return ''; } })();
  const HOW = ['Live in the arena', 'Video', 'TV / stream'];
  const MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const fmtD = (d) => { if (!d) return 'No date'; const x = new Date(d + 'T12:00:00'); return x.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }); };
  let S = null, ST = null, IDX = [], POOL = [], view = 'games', G = null, msg = '', F = { lg: '', who: '', st: '', q: '' };
  let PK = { lg: '', q: '', from: plus(-7), to: plus(14) };

  const set = () => ST?.sgset?.main || { id: 'main', who: ['Danny', 'George'], leagues: [] };
  const games = () => Object.values(ST?.sgames || {}).filter((g) => !g.deleted);
  const siteLeague = (k) => IDX.find((l) => l.k === k);
  const leagueNames = () => [...new Set([...IDX.map((l) => l.name), ...(set().leagues || []), ...games().map((g) => g.league)].filter(Boolean))];
  /** a game that is on the site: refresh its score and link from today's data */
  const live = (g) => { if (g.src !== 'site') return g; const r = siteLeague(g.lg)?.g.find((x) => x[0] === g.code); return r ? { ...g, hs: r[4] ?? g.hs, as: r[5] ?? g.as, href: r[6] || g.href, date: g.date || r[1] } : g; };
  const score = (g) => (g.hs != null && g.hs !== '' && g.as != null && g.as !== '' ? `${g.hs}–${g.as}` : '');

  async function persist(mut, m) {
    msg = 'Saving…'; paint();
    try { ST = await S.save(mut, m); msg = '✓ Saved for the whole staff'; } catch (e) { msg = 'Not saved: ' + e.message; }
    paint();
  }
  const saveSet = (fn) => { const x = structuredClone(set()); fn(x); x.updatedAt = nowIso(); return persist((pl) => { pl.sgset ||= {}; pl.sgset.main = x; }, 'Game tracker settings'); };

  // ---------- blank games ----------
  const blank = (o = {}) => ({ id: uid(), src: 'manual', lg: '', league: '', code: '', href: '', date: today(), time: '', home: '', away: '', hs: '', as: '', who: BY && set().who.includes(BY) ? [BY] : [], how: 'Video', status: 'watched', notes: '', players: [], ...o });
  const fromSite = (L, r) => blank({ src: 'site', lg: L.k, league: L.name, code: r[0], href: r[6] || '', date: r[1], home: r[2], away: r[3], hs: r[4] ?? '', as: r[5] ?? '', status: r[4] == null ? 'planned' : 'watched' });

  // ---------- views ----------
  function tabs() {
    const n = games().length, np = players().length;
    return `<div class="gt-bar"><div class="gt-tabs">${[['games', `Games <b>${n}</b>`], ['players', `Players <b>${np}</b>`]].map(([k, l]) => `<button type="button" class="${view === k || (k === 'games' && (view === 'edit' || view === 'pick')) ? 'on' : ''}" data-view="${k}">${l}</button>`).join('')}</div>
<div class="gt-actions"><button type="button" class="btn" data-view="pick">＋ Game from the website</button><button type="button" class="btn ghost" data-new="1">＋ Add a game by hand</button><button type="button" class="btn ghost" data-csv="1">Export CSV</button></div>
${msg ? `<span class="gt-msg ${/^Not/.test(msg) ? 'neg' : ''}">${esc(msg)}</span>` : ''}</div>`;
  }

  function summary(L) {
    const w = L.filter((g) => g.status === 'watched'), up = L.filter((g) => g.status === 'planned' && (g.date || '') >= today());
    const by = (f) => { const m = new Map(); for (const g of w) for (const k of f(g)) m.set(k, (m.get(k) || 0) + 1); return [...m].sort((a, b) => b[1] - a[1]); };
    return `<div class="gt-sum"><div class="gt-stat"><b>${w.length}</b><span>games watched</span></div><div class="gt-stat"><b>${up.length}</b><span>planned</span></div>
${by((g) => g.who || []).map(([k, n]) => `<div class="gt-stat who"><b>${n}</b><span>${esc(k)}</span></div>`).join('')}
<div class="gt-stat wide"><span>By league</span><p>${by((g) => [g.league || 'Other']).map(([k, n]) => `<em>${esc(k)} <b>${n}</b></em>`).join('') || '–'}</p></div></div>`;
  }

  function list() {
    const all = games().map(live);
    const q = norm(F.q);
    const L = all.filter((g) => (!F.lg || g.league === F.lg) && (!F.who || (g.who || []).includes(F.who)) && (!F.st || g.status === F.st)
      && (!q || norm([g.home, g.away, g.league, g.notes, ...(g.players || []).map((p) => p.n + ' ' + p.note)].join(' ')).includes(q)))
      .sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.updatedAt || '').localeCompare(a.updatedAt || ''));
    const months = new Map(); for (const g of L) { const k = (g.date || '').slice(0, 7) || 'none'; if (!months.has(k)) months.set(k, []); months.get(k).push(g); }
    const card = (g) => `<button type="button" class="gt-card ${g.status}" data-open="${esc(g.id)}">
<span class="gt-date">${esc(fmtD(g.date))}${g.time ? ' · ' + esc(g.time) : ''}</span><span class="gt-lg">${esc(g.league || 'Other')}</span>
<span class="gt-match"><span>${esc(g.home || '?')}</span><b>${esc(score(g) || 'vs')}</b><span>${esc(g.away || '?')}</span></span>
<span class="gt-foot">${(g.who || []).map((w) => `<i class="gt-who">${esc(w)}</i>`).join('')}<i class="gt-st">${g.status === 'planned' ? 'To watch' : '✓ Watched'}${g.how ? ' · ' + esc(g.how) : ''}</i>${(g.players || []).length ? `<i>👤 ${(g.players || []).length}</i>` : ''}${g.src === 'site' ? '<i title="On the website">🔗</i>' : ''}</span>
${g.notes ? `<span class="gt-snip">${esc(g.notes.slice(0, 140))}${g.notes.length > 140 ? '…' : ''}</span>` : ''}</button>`;
    return `${summary(all)}
<div class="gt-filters"><input type="search" placeholder="Search team, player, note…" value="${esc(F.q)}" data-f="q">
<select data-f="lg"><option value="">All leagues</option>${[...new Set(all.map((g) => g.league).filter(Boolean))].sort().map((l) => `<option${l === F.lg ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>
<select data-f="who"><option value="">Everyone</option>${set().who.map((w) => `<option${w === F.who ? ' selected' : ''}>${esc(w)}</option>`).join('')}</select>
<select data-f="st"><option value="">Watched & planned</option><option value="watched"${F.st === 'watched' ? ' selected' : ''}>Watched</option><option value="planned"${F.st === 'planned' ? ' selected' : ''}>To watch</option></select>
<span class="muted small">${L.length} of ${all.length}</span></div>
${L.length ? [...months].map(([k, gs]) => `<h3 class="gt-month">${k === 'none' ? 'No date' : MON[+k.slice(5, 7) - 1] + ' ' + k.slice(0, 4)} <small>${gs.length}</small></h3><div class="gt-grid">${gs.map(card).join('')}</div>`).join('')
  : `<div class="gt-empty"><p><strong>No games yet.</strong></p><p>Pick a game from the website (every league we have), or add any other game by hand.</p></div>`}`;
  }

  function players() {
    const m = new Map();
    for (const g0 of games()) { const g = live(g0); for (const p of g.players || []) { if (!p.n) continue; const k = norm(p.n).replace(/[^a-z]/g, ''); if (!m.has(k)) m.set(k, { n: p.n, t: p.t, seen: [] }); const e = m.get(k); if (p.t) e.t = p.t; e.seen.push({ g, p }); } }
    return [...m.values()].map((e) => { e.seen.sort((a, b) => (b.g.date || '').localeCompare(a.g.date || '')); const r = e.seen.map((x) => +x.p.r).filter(Boolean); e.avg = r.length ? r.reduce((a, b) => a + b, 0) / r.length : null; return e; });
  }
  function playersView() {
    const q = norm(F.q);
    const L = players().filter((e) => !q || norm(e.n + ' ' + e.t + ' ' + e.seen.map((x) => x.p.note).join(' ')).includes(q)).sort((a, b) => b.seen.length - a.seen.length || (b.avg || 0) - (a.avg || 0));
    return `<div class="gt-filters"><input type="search" placeholder="Search player, team, note…" value="${esc(F.q)}" data-f="q"><span class="muted small">${L.length} players followed</span></div>
${L.length ? `<div class="gt-pl">${L.map((e) => `<details class="gt-pcard"><summary><span class="gt-pn"><strong>${esc(e.n)}</strong> <span class="muted">${esc(e.t || '')}</span></span><span class="gt-pm">${e.seen.length} game${e.seen.length > 1 ? 's' : ''}</span><span class="gt-stars">${e.avg ? stars(Math.round(e.avg)) + ` <small>${e.avg.toFixed(1)}</small>` : ''}</span><span class="gt-pnote">${esc(e.seen.find((x) => x.p.note)?.p.note || '')}</span></summary>
<p class="gt-rep"><button type="button" class="btn ghost small" data-report="${esc(e.n)}">🖨 Report card</button></p><ul>${e.seen.map((x) => `<li><button type="button" class="linkish" data-open="${esc(x.g.id)}">${esc(fmtD(x.g.date))} · ${esc(x.g.home)} ${esc(score(x.g) || 'vs')} ${esc(x.g.away)} <span class="muted">(${esc(x.g.league || '')}${(x.g.who || []).length ? ' · ' + esc(x.g.who.join(', ')) : ''})</span></button>${x.p.r ? ' ' + stars(+x.p.r) : ''}${x.p.note ? `<p>${esc(x.p.note)}</p>` : ''}</li>`).join('')}</ul></details>`).join('')}</div>`
  : '<div class="gt-empty"><p>Players appear here once you add them to a game (“Players to follow”).</p></div>'}`;
  }
  const stars = (n) => `<span class="gt-st5">${'★'.repeat(n)}<span>${'★'.repeat(5 - n)}</span></span>`;

  function picker() {
    const tracked = new Set(games().filter((g) => g.src === 'site').map((g) => g.lg + ':' + g.code));
    const q = norm(PK.q), Ls = IDX.filter((l) => !PK.lg || l.k === PK.lg);
    const rows = []; for (const L of Ls) for (const r of L.g) { if ((PK.from && r[1] < PK.from) || (PK.to && r[1] > PK.to)) continue; if (q && !norm(r[2] + ' ' + r[3]).includes(q)) continue; rows.push([L, r]); }
    rows.sort((a, b) => a[1][1].localeCompare(b[1][1]) || a[0].name.localeCompare(b[0].name));
    const shown = rows.slice(0, 300);
    return `<div class="gt-panel"><div class="gt-ph"><h2>Pick a game from the website</h2><button type="button" class="btn ghost small" data-view="games">✕ Close</button></div>
<div class="gt-filters"><select data-pk="lg"><option value="">All leagues (${IDX.length})</option>${IDX.map((l) => `<option value="${esc(l.k)}"${l.k === PK.lg ? ' selected' : ''}>${esc(l.name)}</option>`).join('')}</select>
<input type="search" placeholder="Team…" value="${esc(PK.q)}" data-pk="q"><label>From <input type="date" value="${esc(PK.from)}" data-pk="from"></label><label>To <input type="date" value="${esc(PK.to)}" data-pk="to"></label>
<span class="muted small">${rows.length} games${rows.length > shown.length ? ' (first 300 — narrow the dates)' : ''}</span></div>
<div class="gt-picklist">${shown.map(([L, r]) => { const k = L.k + ':' + r[0], on = tracked.has(k); return `<div class="gt-prow${on ? ' on' : ''}"><span class="gt-date">${esc(fmtD(r[1]))}</span><span class="gt-lg">${esc(L.short || L.name)}</span><span class="gt-pmatch">${esc(r[2])} <b>${r[4] != null ? `${r[4]}–${r[5]}` : 'vs'}</b> ${esc(r[3])}</span>${r[6] ? `<a href="${esc(r[6])}" target="_blank" rel="noopener" class="muted small">game page ↗</a>` : '<span></span>'}<button type="button" class="btn small${on ? ' ghost' : ''}" data-take="${esc(k)}">${on ? 'Open' : 'Track'}</button></div>`; }).join('') || '<p class="muted">No games in these dates. Not on the website? <button type="button" class="linkish" data-new="1">Add it by hand</button>.</p>'}</div>
<p class="muted small">Leagues on the website: ${IDX.map((l) => esc(l.name)).join(', ') || '–'}. Any other league: “Add a game by hand”.</p></div>`;
  }

  function editor() {
    const g = G, site = g.src === 'site', LN = leagueNames(), W = [...new Set([...set().who, ...(g.who || [])])];
    const teamsOfGame = new Set([norm(g.home), norm(g.away)]);
    const pool = POOL.filter((p) => teamsOfGame.has(norm(p[4])));
    return `<div class="gt-panel gt-edit"><div class="gt-ph"><h2>${esc(g.home || 'New game')}${g.away ? ' vs ' + esc(g.away) : ''}</h2>
<div>${g.href ? `<a class="btn ghost small" href="${esc(g.href)}" target="_blank" rel="noopener">Game page on the website ↗</a> ` : ''}<button type="button" class="btn ghost small" data-view="games">✕ Close</button></div></div>
${site ? `<p class="muted small">From the website (${esc(g.league)}): the score updates by itself.</p>` : ''}
<div class="gt-form">
<label class="gt-lgf">League <input list="gt-leagues" data-g="league" value="${esc(g.league)}" placeholder="e.g. NCAA, G League, Adriatic…"${site ? ' readonly' : ''}></label>
<label>Date <input type="date" data-g="date" value="${esc(g.date)}"></label><label>Time <input type="time" data-g="time" value="${esc(g.time)}"></label>
<label class="gt-team">Home team <input data-g="home" value="${esc(g.home)}"${site ? ' readonly' : ''}></label><label class="gt-sc">Pts <input type="number" min="0" data-g="hs" value="${esc(g.hs)}"></label>
<label class="gt-sc">Pts <input type="number" min="0" data-g="as" value="${esc(g.as)}"></label><label class="gt-team">Away team <input data-g="away" value="${esc(g.away)}"${site ? ' readonly' : ''}></label>
</div>
<datalist id="gt-leagues">${LN.map((l) => `<option value="${esc(l)}">`).join('')}</datalist>
<div class="gt-row"><span class="gt-lab">Watched by</span>${W.map((w) => `<button type="button" class="gt-chip${(g.who || []).includes(w) ? ' on' : ''}" data-who="${esc(w)}">${esc(w)}</button>`).join('')}<input class="gt-add" placeholder="＋ another name" data-addwho="1"></div>
<div class="gt-row"><span class="gt-lab">Status</span>${[['watched', '✓ Watched'], ['planned', 'To watch']].map(([k, l]) => `<button type="button" class="gt-chip${g.status === k ? ' on' : ''}" data-st="${k}">${l}</button>`).join('')}<span class="gt-lab">How</span>${HOW.map((h) => `<button type="button" class="gt-chip${g.how === h ? ' on' : ''}" data-how="${esc(h)}">${esc(h)}</button>`).join('')}</div>
<label class="gt-notes">Notes on the game<textarea rows="6" data-g="notes" placeholder="What stood out: systems, coverages, coach, tempo, players…">${esc(g.notes)}</textarea></label>
<h3>Players to follow <small class="muted">${pool.length ? 'names from these two teams are suggested' : 'type any name'}</small></h3>
<datalist id="gt-pnames">${(pool.length ? pool : POOL).slice(0, 800).map((p) => `<option value="${esc(p[2])}">${esc(p[4])}</option>`).join('')}</datalist>
<div class="gt-players">${(g.players || []).map((p, i) => `<div class="gt-prow2"><input list="gt-pnames" data-p="${i}" data-pf="n" value="${esc(p.n)}" placeholder="Player"><input data-p="${i}" data-pf="t" value="${esc(p.t)}" placeholder="Team" class="gt-pt">
<span class="gt-rate">${[1, 2, 3, 4, 5].map((n) => `<button type="button" data-rate="${i}" data-v="${n}" class="${+p.r >= n ? 'on' : ''}" aria-label="${n} of 5">★</button>`).join('')}</span><button type="button" class="gt-x" data-prm="${i}" aria-label="Remove">×</button>
<textarea rows="2" data-p="${i}" data-pf="note" placeholder="What did you see? Strengths, weaknesses, fit for us…">${esc(p.note)}</textarea></div>`).join('')}</div>
<button type="button" class="btn ghost small" data-padd="1">＋ Player</button>
<div class="gt-save"><button type="button" class="btn" data-save="1">Save game</button>${ST.sgames?.[g.id] ? '<button type="button" class="btn ghost" data-del="1">Delete</button>' : ''}<span class="muted small">${g.by ? 'Last saved by ' + esc(g.by) : ''}</span></div></div>`;
  }

  function paint() {
    const keep = document.activeElement?.dataset; const kf = keep && (keep.f || keep.pk) ? (keep.f ? 'f:' + keep.f : 'pk:' + keep.pk) : null;
    app.innerHTML = tabs() + (view === 'edit' && G ? editor() : view === 'pick' ? picker() : view === 'players' ? playersView() : list());
    if (kf) { const [a, b] = kf.split(':'); const n = app.querySelector(`[data-${a}="${b}"]`); if (n) { n.focus(); if (n.setSelectionRange && n.type === 'search') n.setSelectionRange(n.value.length, n.value.length); } }
  }

  // ---------- events ----------
  const readForm = () => {
    if (!G) return;
    app.querySelectorAll('[data-g]').forEach((n) => { G[n.dataset.g] = n.value; });
    app.querySelectorAll('[data-p]').forEach((n) => { const p = G.players[+n.dataset.p]; if (p) p[n.dataset.pf] = n.value; });
  };
  app.addEventListener('input', (e) => {
    const d = e.target.dataset;
    if (d.f) { F[d.f] = e.target.value; paint(); }
    else if (d.pk) { PK[d.pk] = e.target.value; paint(); }
  });
  app.addEventListener('change', (e) => {
    const d = e.target.dataset;
    if (d.addwho && e.target.value.trim()) { readForm(); const w = e.target.value.trim(); G.who = [...new Set([...(G.who || []), w])]; if (!set().who.includes(w)) saveSet((x) => { x.who = [...new Set([...(x.who || []), w])]; }); paint(); }
    else if (d.pf === 'n' && G) { readForm(); const p = G.players[+d.p], hit = POOL.find((x) => x[2] === p.n); if (hit && !p.t) { p.t = hit[4]; paint(); } }
  });
  app.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.dataset.addwho) { e.preventDefault(); e.target.blur(); } });
  app.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
    if (d.view) { if (d.view !== 'edit') G = null; view = d.view; msg = ''; paint(); window.scrollTo({ top: app.offsetTop - 80, behavior: 'smooth' }); return; }
    if (d.new) { G = blank(); view = 'edit'; msg = ''; paint(); return; }
    if (d.open) { const g = ST.sgames?.[d.open]; if (g) { G = structuredClone(live(g)); G.players ||= []; view = 'edit'; msg = ''; paint(); window.scrollTo({ top: app.offsetTop - 80 }); } return; }
    if (d.take) { const [k, code] = [d.take.slice(0, d.take.indexOf(':')), d.take.slice(d.take.indexOf(':') + 1)]; const ex = games().find((g) => g.src === 'site' && g.lg === k && g.code === code);
      if (ex) G = structuredClone(live(ex)); else { const L = siteLeague(k), r = L.g.find((x) => x[0] === code); G = fromSite(L, r); }
      G.players ||= []; view = 'edit'; msg = ''; paint(); return; }
    if (d.report) return reportCard(d.report);
    if (d.csv) return csv();
    if (!G) return;
    readForm();
    if (d.who) { G.who = (G.who || []).includes(d.who) ? G.who.filter((x) => x !== d.who) : [...(G.who || []), d.who]; }
    else if (d.st) G.status = d.st;
    else if (d.how) G.how = G.how === d.how ? '' : d.how;
    else if (d.padd) G.players.push({ n: '', t: '', r: 0, note: '' });
    else if (d.prm) G.players.splice(+d.prm, 1);
    else if (d.rate) { const p = G.players[+d.rate]; p.r = +p.r === +d.v ? 0 : +d.v; }
    else if (d.save) {
      if (!G.home && !G.away) { msg = 'Write the two teams first.'; paint(); return; }
      const x = { ...G, players: G.players.filter((p) => p.n || p.note), by: BY || 'Staff', updatedAt: nowIso() };
      const newLg = x.league && !IDX.some((l) => l.name === x.league) && !(set().leagues || []).includes(x.league);
      persist((pl) => { pl.sgames ||= {}; pl.sgames[x.id] = x; if (newLg) { pl.sgset ||= {}; const s0 = pl.sgset.main || set(); pl.sgset.main = { ...s0, leagues: [...(s0.leagues || []), x.league], updatedAt: nowIso() }; } }, 'Game tracker: ' + (x.home || '') + ' vs ' + (x.away || '')).then(() => { if (!/^Not/.test(msg)) { G = null; view = 'games'; paint(); } });
      return;
    }
    else if (d.del) { if (!confirm('Delete this game and its notes?')) return; const id = G.id; persist((pl) => { pl.sgames[id] = { id, deleted: true, updatedAt: nowIso() }; }, 'Game tracker: delete').then(() => { G = null; view = 'games'; paint(); }); return; }
    paint();
  });


  function reportCard(name) {
    const e = players().find((x) => x.n === name); if (!e) return;
    const k = norm(name).replace(/[^a-z]/g, ''), st = POOL.find((p) => norm(p[2]).replace(/[^a-z]/g, '') === k);
    const w = window.open('', '_blank'); if (!w) return;
    w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(name)} — report</title><style>@page{size:A4;margin:14mm}body{font:12px/1.5 system-ui,Arial,sans-serif;color:#111}h1{margin:0;color:#c8102e}.k{display:flex;gap:14px;flex-wrap:wrap;background:#f5f5f7;border-radius:10px;padding:8px 12px;margin:8px 0}.k b{font-size:16px}.g{border-left:4px solid #c8102e;padding:4px 10px;margin:8px 0;break-inside:avoid}.s{color:#f0a500}.m{color:#777}.ft{color:#999;font-size:10px;margin-top:16px}</style></head><body>
<h1>${esc(name)}</h1><div class="m">${esc(e.t || (st ? st[4] : ''))}${st ? ' · ' + esc(st[5] || '') + (st[6] ? ' · ' + st[6] + ' cm' : '') + (st[7] ? ' · ' + st[7] + ' y' : '') : ''}</div>
<div class="k"><span>Seen <b>${e.seen.length}</b> game${e.seen.length > 1 ? 's' : ''}</span>${e.avg ? `<span>Staff rating <b>${e.avg.toFixed(1)}</b>/5</span>` : ''}${st && st[9] ? `<span>${esc(st[0])} this season: <b>${st[11]}</b> pts · ${st[12]} reb · ${st[13]} ast · ${st[10]} min · PIR ${st[25]} (${st[9]} games)</span>` : ''}</div>
${e.seen.map((x) => `<div class="g"><b>${esc(fmtD(x.g.date))}</b> · ${esc(x.g.home)} ${esc(score(x.g) || 'vs')} ${esc(x.g.away)} <span class="m">${esc(x.g.league || '')}${(x.g.who || []).length ? ' · seen by ' + esc(x.g.who.join(', ')) : ''}</span>${x.p.r ? ` <span class="s">${'★'.repeat(+x.p.r)}</span>` : ''}<div>${esc(x.p.note || '')}</div></div>`).join('')}
<div class="ft">HTA LAB · Game tracker · staff only · ${new Date().toLocaleDateString('en-GB')}</div></body></html>`);
    w.document.close(); setTimeout(() => { w.focus(); w.print(); }, 300);
  }
  function csv() {
    const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = [['Date', 'League', 'Home', 'Away', 'Score', 'Watched by', 'Status', 'How', 'Game notes', 'Player', 'Team', 'Rating', 'Player note']];
    for (const g of games().map(live).sort((a, b) => (a.date || '').localeCompare(b.date || ''))) {
      const base = [g.date, g.league, g.home, g.away, score(g), (g.who || []).join(' + '), g.status === 'planned' ? 'To watch' : 'Watched', g.how, g.notes];
      if (!(g.players || []).length) rows.push(base); else for (const p of g.players) rows.push([...base, p.n, p.t, p.r || '', p.note]);
    }
    const blob = new Blob(['﻿' + rows.map((r) => r.map(q).join(',')).join('\r\n')], { type: 'text/csv' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `game-tracker-${today()}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  window.addEventListener('beforeunload', (e) => { if (view === 'edit' && G) { e.preventDefault(); e.returnValue = ''; } });
  async function boot() {
    try { IDX = await (await fetch('tracker-games.json', { cache: 'no-store' })).json(); } catch { IDX = []; }
    try { POOL = (await (await fetch('scouting-pool.json', { cache: 'no-store' })).json()).players || []; } catch { POOL = []; }
    // local preview only (never on the real site): ?demo works without the password and saves nothing
    if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname) && new URLSearchParams(location.search).has('demo')) { const mem = {}; window.HTAStaff = { ready: async () => mem, save: async (fn) => { fn(mem); return mem; }, canSave: () => true }; }
    S = window.HTAStaff; if (!S) { app.textContent = 'The staff store could not load.'; return; }
    ST = await S.ready();
    if (!ST) { app.replaceChildren(S.unlockForm((pl) => { ST = pl; start(); }, 'The game tracker is for the staff only.')); return; }
    start();
  }
  function start() { if (!S.canSave()) msg = 'Viewing only — connect this device on the Scouting page to save.'; paint(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
