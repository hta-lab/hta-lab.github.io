// HTA LAB — Staff tools: target board, contract calendar, agent book, scouting assignments, staff tasks,
// travel sheets, return to play, minutes plan, development cards, video requests, staff vote, draft & NCAA watch,
// alumni and sponsor report. One engine, one record type ('tools') in the staff store, encrypted with the team password.
(() => {
  const app = document.getElementById('st-app'); if (!app) return;
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const uid = () => 'T' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const nowIso = () => new Date().toISOString();
  const dstr = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
  const today = () => dstr(new Date());
  const days = (d) => (d ? Math.round((new Date(d + 'T12:00:00') - new Date(today() + 'T12:00:00')) / 864e5) : null);
  const fmtD = (d) => (d ? new Date(d + 'T12:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
  const BY = (() => { try { return localStorage.getItem('hta-scout-initials') || ''; } catch { return ''; } })();
  const WHO = ['Danny', 'George'];

  // ---------- the modules ----------
  const M = [
    { id: 'targets', t: 'Target board', i: '🎯', d: 'Recruiting targets from watching to signed.', view: 'board', stage: 'stage', stages: ['Watching', 'Contacted', 'Offer made', 'Signed', 'Lost'], due: 'deadline',
      f: [['player', 'Player', 'player'], ['pos', 'Position', 'sel', ['PG', 'SG', 'SF', 'PF', 'C']], ['team', 'Current team'], ['league', 'League'], ['nat', 'Israeli / foreigner', 'sel', ['Israeli', 'Foreigner', 'Naturalised']], ['agent', 'Agent'], ['prio', 'Priority', 'sel', ['A', 'B', 'C']], ['next', 'Next step'], ['deadline', 'Deadline', 'date'], ['note', 'Notes', 'long']], title: (r) => r.player, sub: (r) => [r.pos, r.team, r.prio && 'Priority ' + r.prio].filter(Boolean).join(' · ') },
    { id: 'contracts', t: 'Contract calendar', i: '📅', d: 'Options, buy-outs and contract ends — with a warning 30 days before.', view: 'table', due: 'date', sort: 'date',
      f: [['player', 'Player', 'player'], ['kind', 'What', 'sel', ['Contract ends', 'Team option', 'Player option', 'Buy-out window', 'Extension talks', 'Bonus / clause']], ['date', 'Date', 'date'], ['amount', 'Amount'], ['note', 'Notes', 'long']], title: (r) => r.player, sub: (r) => r.kind },
    { id: 'agents', t: 'Agent book', i: '📇', d: 'Agents, their players and your contacts.', view: 'table', sort: 'name',
      f: [['name', 'Agent'], ['agency', 'Agency'], ['phone', 'Phone'], ['email', 'Email'], ['players', 'Players', 'long'], ['last', 'Last contact', 'date'], ['note', 'Notes', 'long']], title: (r) => r.name, sub: (r) => r.agency },
    { id: 'assign', t: 'Scouting assignments', i: '🔭', d: 'Who watches what, and by when.', view: 'board', stage: 'status', stages: ['To do', 'In progress', 'Done'], due: 'date',
      f: [['what', 'Game / team / player'], ['who', 'Who', 'who'], ['date', 'By', 'date'], ['how', 'How', 'sel', ['Video', 'Live', 'TV / stream']], ['note', 'Notes', 'long']], title: (r) => r.what, sub: (r) => (r.who || []).join(', ') },
    { id: 'tasks', t: 'Staff tasks', i: '✅', d: 'Who does what this week.', view: 'board', stage: 'status', stages: ['To do', 'Doing', 'Done'], due: 'due',
      f: [['task', 'Task'], ['who', 'Owner', 'who'], ['due', 'Due', 'date'], ['kind', 'Type', 'sel', ['Video cut', 'Scouting report', 'Travel', 'Practice', 'Admin', 'Other']], ['note', 'Notes', 'long']], title: (r) => r.task, sub: (r) => (r.who || []).join(', ') },
    { id: 'travel', t: 'Travel sheets', i: '✈️', d: 'Away trips: flights, hotel, court and times — printable for the players.', view: 'cards', sort: 'date', print: true,
      f: [['game', 'Game'], ['date', 'Game date', 'date'], ['out', 'Flight out', 'long'], ['back', 'Flight back', 'long'], ['hotel', 'Hotel'], ['court', 'Practice court / shootaround'], ['times', 'Schedule (bus, meals, meetings)', 'long'], ['note', 'Notes', 'long']], title: (r) => r.game, sub: (r) => fmtD(r.date) },
    { id: 'rtp', t: 'Return to play', i: '🩺', d: 'Injured players stage by stage, with the medical notes.', view: 'board', stage: 'stage', stages: ['Rehab', 'Individual practice', 'Team practice', 'Minutes limit', 'Full'], due: 'expected',
      f: [['player', 'Player', 'player'], ['injury', 'Injury'], ['since', 'Since', 'date'], ['expected', 'Expected back', 'date'], ['limit', 'Minutes limit'], ['note', 'Medical notes', 'long']], title: (r) => r.player, sub: (r) => r.injury },
    { id: 'minutes', t: 'Minutes plan', i: '⏱️', d: 'Planned minutes for the week against what he played.', view: 'table', sort: 'week',
      f: [['player', 'Player', 'player'], ['week', 'Week of', 'date'], ['plan', 'Planned minutes', 'num'], ['actual', 'Played', 'num'], ['note', 'Notes', 'long']], title: (r) => r.player, sub: (r) => r.week && 'Week of ' + fmtD(r.week) },
    { id: 'dev', t: 'Development cards', i: '📈', d: 'Goals for each player with check-ins.', view: 'cards', sort: 'player', due: 'check',
      f: [['player', 'Player', 'player'], ['goal', 'Goal'], ['metric', 'How we measure it'], ['now', 'Now'], ['target', 'Target'], ['check', 'Next check-in', 'date'], ['status', 'Status', 'sel', ['On track', 'Behind', 'Reached']], ['note', 'Notes', 'long']], title: (r) => r.player, sub: (r) => r.goal },
    { id: 'video', t: 'Video requests', i: '🎬', d: 'Moments for the video coordinator to cut.', view: 'board', stage: 'status', stages: ['Requested', 'Cut', 'Shown'], due: 'due',
      f: [['game', 'Game'], ['clock', 'Quarter / clock'], ['players', 'Players'], ['request', 'What to cut', 'long'], ['who', 'Requested by', 'who'], ['due', 'Needed by', 'date']], title: (r) => r.game, sub: (r) => r.clock },
    { id: 'draft', t: 'Draft & NCAA watch', i: '🎓', d: 'Prospects you follow — Israeli and international.', view: 'table', sort: 'player',
      f: [['player', 'Player', 'player'], ['school', 'School / club'], ['cls', 'Class / age'], ['pos', 'Position'], ['ht', 'Height'], ['stats', 'Stats'], ['prio', 'Priority', 'sel', ['A', 'B', 'C']], ['note', 'Notes', 'long']], title: (r) => r.player, sub: (r) => r.school },
    { id: 'alumni', t: 'Alumni', i: '🧳', d: 'Former Hapoel players: where they are now.', view: 'table', sort: 'player',
      f: [['player', 'Player', 'player'], ['club', 'Club now'], ['league', 'League'], ['stats', 'This season'], ['interest', 'Bring back?', 'sel', ['Yes', 'Maybe', 'No']], ['note', 'Notes', 'long']], title: (r) => r.player, sub: (r) => r.club },
    { id: 'sponsor', t: 'Sponsor report', i: '🤝', d: 'Deliverables for sponsors, per player and date.', view: 'table', sort: 'date', due: 'date',
      f: [['sponsor', 'Sponsor'], ['players', 'Players'], ['what', 'Deliverable'], ['date', 'Date', 'date'], ['status', 'Status', 'sel', ['Planned', 'Done']], ['note', 'Notes', 'long']], title: (r) => r.sponsor, sub: (r) => r.what },
    { id: 'vote', t: 'Staff vote', i: '🗳️', d: 'Quick polls: player of the game, practice focus… Votes are counted, not shown by name.', view: 'vote',
      f: [['q', 'Question'], ['opts', 'Options (one per line)', 'long'], ['close', 'Closes', 'date']], title: (r) => r.q, sub: (r) => r.close && 'Closes ' + fmtD(r.close) }
  ];
  const MOD = Object.fromEntries(M.map((m) => [m.id, m]));
  let S = null, ST = null, cur = new URLSearchParams(location.search).get('tool') || 'home', E = null, msg = '', q = '', ROSTER = [];

  const recs = (m) => Object.values(ST?.tools || {}).filter((r) => !r.deleted && r.m === m);
  async function persist(mut, label) { msg = 'Saving…'; paint(); try { ST = await S.save(mut, label); msg = '✓ Saved for the whole staff'; } catch (e) { msg = 'Not saved: ' + e.message; } paint(); }
  const saveRec = (r) => persist((pl) => { pl.tools ||= {}; pl.tools[r.id] = { ...r, by: BY || 'Staff', updatedAt: nowIso() }; }, 'Staff tools: ' + MOD[r.m].t);

  // ---------- due soon (every module) ----------
  function dueList() {
    const out = [];
    for (const m of M) if (m.due) for (const r of recs(m.id)) { const n = days(r[m.due]); const done = m.stage && /done|signed|lost|full|shown/i.test(r[m.stage] || ''); if (n != null && n <= 30 && !done) out.push({ m, r, n }); }
    return out.sort((a, b) => a.n - b.n);
  }
  function home() {
    const D = dueList();
    return `<div class="st-home">${M.map((m) => `<button type="button" class="st-tile" data-go="${m.id}"><span class="st-ic">${m.i}</span><b>${esc(m.t)}</b><small>${esc(m.d)}</small><em>${recs(m.id).length}</em></button>`).join('')}</div>
<h2 class="st-h">Due in the next 30 days <small>${D.length}</small></h2>${D.length ? `<div class="st-due">${D.map(({ m, r, n }) => `<button type="button" class="st-drow${n < 0 ? ' late' : n <= 7 ? ' soon' : ''}" data-open="${esc(r.id)}"><span>${m.i} ${esc(m.t)}</span><b>${esc(m.title(r) || '—')}</b><span>${esc(fmtD(r[m.due]))}</span><em>${n < 0 ? -n + ' days late' : n === 0 ? 'today' : 'in ' + n + ' days'}</em></button>`).join('')}</div>` : '<p class="muted">Nothing due.</p>'}`;
  }

  // ---------- one module ----------
  const val = (f, r) => { const v = r[f[0]]; if (f[2] === 'date') return fmtD(v); if (f[2] === 'who') return (v || []).join(', '); return v ?? ''; };
  function filtered(m) { const k = q.toLowerCase(); return recs(m.id).filter((r) => !k || JSON.stringify(r).toLowerCase().includes(k)); }
  function dueBadge(m, r) { if (!m.due || !r[m.due]) return ''; const n = days(r[m.due]); return `<i class="st-dd${n < 0 ? ' late' : n <= 7 ? ' soon' : ''}">${esc(fmtD(r[m.due]))}</i>`; }
  function board(m) {
    const L = filtered(m);
    return `<div class="st-board" style="--n:${m.stages.length}">${m.stages.map((s) => { const x = L.filter((r) => (r[m.stage] || m.stages[0]) === s);
      return `<section class="st-col" data-stage="${esc(s)}"><h3>${esc(s)} <small>${x.length}</small></h3>${x.map((r) => `<button type="button" draggable="true" class="st-card" data-open="${esc(r.id)}" ${m.f.some((f) => f[2] === 'player') ? `data-photo-name="${esc(m.title(r))}"` : ''}><b>${esc(m.title(r) || '—')}</b><small>${esc(m.sub(r) || '')}</small>${dueBadge(m, r)}</button>`).join('')}<button type="button" class="st-add" data-new="${esc(s)}">＋ Add</button></section>`; }).join('')}</div>`;
  }
  function table(m) {
    const cols = m.f.filter((f) => f[2] !== 'long').slice(0, 7), L = filtered(m).sort((a, b) => String(a[m.sort] || '').localeCompare(String(b[m.sort] || '')));
    return `<div class="scroll"><table class="st-table"><thead><tr>${cols.map((f) => `<th>${esc(f[1])}</th>`).join('')}<th>Notes</th></tr></thead><tbody>${L.map((r) => `<tr data-open="${esc(r.id)}" class="${m.due && days(r[m.due]) != null && days(r[m.due]) < 0 ? 'late' : m.due && days(r[m.due]) != null && days(r[m.due]) <= 30 ? 'soon' : ''}">${cols.map((f) => `<td>${esc(val(f, r))}</td>`).join('')}<td class="st-n">${esc(r.note || '')}</td></tr>`).join('') || `<tr><td colspan="${cols.length + 1}" class="muted">Nothing yet — press ＋ Add.</td></tr>`}</tbody></table></div>`;
  }
  function cards(m) {
    const L = filtered(m).sort((a, b) => String(a[m.sort] || '').localeCompare(String(b[m.sort] || '')));
    return `<div class="st-cards">${L.map((r) => `<article class="st-c"><header><b>${esc(m.title(r) || '—')}</b>${dueBadge(m, r)}</header><small>${esc(m.sub(r) || '')}</small><dl>${m.f.slice(1).filter((f) => r[f[0]] && f[2] !== 'date').map((f) => `<dt>${esc(f[1])}</dt><dd>${esc(val(f, r))}</dd>`).join('')}</dl><footer><button type="button" class="linkish" data-open="${esc(r.id)}">Edit</button>${m.print ? `<button type="button" class="linkish" data-print="${esc(r.id)}">Print</button>` : ''}</footer></article>`).join('') || '<p class="muted">Nothing yet — press ＋ Add.</p>'}</div>`;
  }
  function vote(m) {
    const me = BY || 'me', L = filtered(m).sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
    return `<div class="st-cards">${L.map((r) => { const opts = String(r.opts || '').split('\n').map((x) => x.trim()).filter(Boolean), v = r.votes || {}, tot = Object.keys(v).length, open = !r.close || days(r.close) >= 0;
      return `<article class="st-c st-vote"><header><b>${esc(r.q)}</b><i class="st-dd">${tot} vote${tot === 1 ? '' : 's'}${open ? '' : ' · closed'}</i></header>${opts.map((o, i) => { const n = Object.values(v).filter((x) => x === i).length; return `<button type="button" class="st-opt${v[me] === i ? ' on' : ''}" data-vote="${esc(r.id)}" data-i="${i}"${open ? '' : ' disabled'}><span>${esc(o)}</span><i style="width:${tot ? (100 * n) / tot : 0}%"></i><b>${n}</b></button>`; }).join('')}<footer><button type="button" class="linkish" data-open="${esc(r.id)}">Edit</button></footer></article>`; }).join('') || '<p class="muted">No polls yet — press ＋ Add.</p>'}</div>`;
  }
  function editor() {
    const m = MOD[E.m];
    const input = (f) => { const [k, l, ty, opts] = f, v = E[k] ?? '';
      if (ty === 'long') return `<label class="w">${esc(l)}<textarea rows="3" data-k="${k}">${esc(v)}</textarea></label>`;
      if (ty === 'sel') return `<label>${esc(l)}<select data-k="${k}"><option value="">—</option>${opts.map((o) => `<option${o === v ? ' selected' : ''}>${esc(o)}</option>`).join('')}</select></label>`;
      if (ty === 'who') { const W = [...new Set([...WHO, ...(v || [])])]; return `<label>${esc(l)}<span class="st-who">${W.map((w) => `<button type="button" class="${(v || []).includes(w) ? 'on' : ''}" data-who="${k}" data-v="${esc(w)}">${esc(w)}</button>`).join('')}<input placeholder="＋ name" data-addwho="${k}"></span></label>`; }
      if (ty === 'player') return `<label>${esc(l)}<input list="st-players" data-k="${k}" value="${esc(v)}"></label>`;
      return `<label>${esc(l)}<input type="${ty === 'date' ? 'date' : ty === 'num' ? 'number' : 'text'}" data-k="${k}" value="${esc(v)}"></label>`; };
    return `<div class="st-edit"><div class="st-eh"><h3>${m.i} ${esc(m.title(E) || 'New')}</h3><button type="button" class="btn ghost small" data-close="1">✕</button></div>
${m.stages ? `<div class="st-stages">${m.stages.map((s) => `<button type="button" class="${(E[m.stage] || m.stages[0]) === s ? 'on' : ''}" data-stg="${esc(s)}">${esc(s)}</button>`).join('')}</div>` : ''}
<div class="st-ef">${m.f.map(input).join('')}</div><datalist id="st-players">${ROSTER.map((n) => `<option value="${esc(n)}">`).join('')}</datalist>
<div class="st-eb"><button type="button" class="btn" data-save="1">Save</button>${ST.tools?.[E.id] ? '<button type="button" class="btn ghost" data-del="1">Delete</button>' : ''}${E.by ? `<span class="muted small">Last saved by ${esc(E.by)}</span>` : ''}</div></div>`;
  }
  function paint() {
    const m = MOD[cur];
    const nav = `<nav class="st-nav"><button type="button" class="${cur === 'home' ? 'on' : ''}" data-go="home">🏠 All tools</button>${M.map((x) => `<button type="button" class="${cur === x.id ? 'on' : ''}" data-go="${x.id}">${x.i} ${esc(x.t)}</button>`).join('')}</nav>`;
    const head = m ? `<div class="st-mh"><div><h2>${m.i} ${esc(m.t)}</h2><p class="muted">${esc(m.d)}</p></div><div class="st-ma"><input type="search" placeholder="Search…" value="${esc(q)}" data-q="1"><button type="button" class="btn" data-new="">＋ Add</button><button type="button" class="btn ghost" data-csv="1">CSV</button><button type="button" class="btn ghost" data-printall="1">Print</button></div></div>` : '';
    app.innerHTML = nav + (msg ? `<p class="st-msg${/^Not/.test(msg) ? ' neg' : ''}">${esc(msg)}</p>` : '') + (E ? editor() : '') + (m ? head + (m.view === 'board' ? board(m) : m.view === 'cards' ? cards(m) : m.view === 'vote' ? vote(m) : table(m)) : home());
  }

  // ---------- events ----------
  app.addEventListener('input', (e) => { const d = e.target.dataset; if (d.q) { q = e.target.value; paint(); const n = app.querySelector('[data-q]'); n.focus(); n.setSelectionRange(q.length, q.length); } else if (d.k && E) E[d.k] = e.target.value; });
  app.addEventListener('change', (e) => { const d = e.target.dataset; if (d.k && E) E[d.k] = e.target.value; else if (d.addwho && E && e.target.value.trim()) { E[d.addwho] = [...new Set([...(E[d.addwho] || []), e.target.value.trim()])]; paint(); } });
  app.addEventListener('click', (e) => {
    const b = e.target.closest('button, tr[data-open]'); if (!b) return; const d = b.dataset;
    if (d.go) { cur = d.go; E = null; q = ''; msg = ''; history.replaceState(null, '', cur === 'home' ? location.pathname : '?tool=' + cur); paint(); return; }
    if (d.open) { const r = ST.tools?.[d.open]; if (r) { E = structuredClone(r); cur = r.m; paint(); window.scrollTo({ top: app.offsetTop - 70, behavior: 'smooth' }); } return; }
    if (d.new != null && MOD[cur]) { const m = MOD[cur]; E = { id: uid(), m: cur }; if (m.stage) E[m.stage] = d.new || m.stages[0]; paint(); return; }
    if (d.close) { E = null; paint(); return; }
    if (d.csv) return csv(MOD[cur]);
    if (d.printall) return printOut(MOD[cur], filtered(MOD[cur]));
    if (d.print) return printOut(MOD[cur], [ST.tools[d.print]]);
    if (d.vote) { const r = structuredClone(ST.tools[d.vote]); r.votes ||= {}; const me = BY || 'me', i = +d.i; if (r.votes[me] === i) delete r.votes[me]; else r.votes[me] = i; saveRec(r); return; }
    if (!E) return;
    const m = MOD[E.m];
    if (d.stg) { E[m.stage] = d.stg; paint(); }
    else if (d.who) { const k = d.who, v = E[k] || []; E[k] = v.includes(d.v) ? v.filter((x) => x !== d.v) : [...v, d.v]; paint(); }
    else if (d.save) { const r = E; E = null; saveRec(r); }
    else if (d.del) { if (!confirm('Delete this?')) return; const id = E.id; E = null; persist((pl) => { pl.tools[id] = { id, m: cur, deleted: true, updatedAt: nowIso() }; }, 'Staff tools: delete'); }
  });
  let dragId = null;
  app.addEventListener('dragstart', (e) => { const c = e.target.closest?.('.st-card'); if (c) { dragId = c.dataset.open; try { e.dataTransfer.setData('text/plain', dragId); } catch { /* */ } } });
  app.addEventListener('dragover', (e) => { if (dragId && e.target.closest?.('[data-stage]')) e.preventDefault(); });
  app.addEventListener('drop', (e) => { const col = e.target.closest?.('[data-stage]'); if (!col || !dragId) return; e.preventDefault(); const r = structuredClone(ST.tools[dragId]), m = MOD[r.m]; dragId = null; if (r[m.stage] !== col.dataset.stage) { r[m.stage] = col.dataset.stage; saveRec(r); } });

  function csv(m) {
    const qq = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = [[...(m.stages ? ['Stage'] : []), ...m.f.map((f) => f[1])], ...filtered(m).map((r) => [...(m.stages ? [r[m.stage] || m.stages[0]] : []), ...m.f.map((f) => val(f, r))])];
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + rows.map((r) => r.map(qq).join(',')).join('\r\n')], { type: 'text/csv' })); a.download = m.id + '-' + today() + '.csv'; a.click();
  }
  function printOut(m, L) {
    const w = window.open('', '_blank'); if (!w) return;
    w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(m.t)}</title><style>@page{size:A4;margin:14mm}body{font:12px/1.45 system-ui,sans-serif;color:#111}h1{color:#c8102e;margin:0 0 4px}.r{border:1px solid #ddd;border-radius:10px;padding:10px 12px;margin:10px 0;page-break-inside:avoid}.r h2{margin:0 0 6px;font-size:15px}dl{display:grid;grid-template-columns:170px 1fr;gap:3px 10px;margin:0}dt{color:#666;font-weight:600}dd{margin:0;white-space:pre-wrap}.ft{color:#999;font-size:10px;margin-top:16px}</style></head><body>
<h1>Hapoel Tel Aviv · ${esc(m.t)}</h1><p>${esc(fmtD(today()))}</p>${L.map((r) => `<div class="r"><h2>${esc(m.title(r) || '')}</h2><dl>${m.stages ? `<dt>Stage</dt><dd>${esc(r[m.stage] || m.stages[0])}</dd>` : ''}${m.f.filter((f) => r[f[0]] && (f[2] !== 'who' || r[f[0]].length)).map((f) => `<dt>${esc(f[1])}</dt><dd>${esc(val(f, r))}</dd>`).join('')}</dl></div>`).join('')}<div class="ft">HTA LAB · staff only</div></body></html>`);
    w.document.close(); setTimeout(() => { w.focus(); w.print(); }, 300);
  }

  async function boot() {
    for (const u of ['plan-seed.json', 'il/plan-seed.json']) { try { for (const r of (await (await fetch(u, { cache: 'no-store' })).json()).roster || []) ROSTER.push(r[0]); } catch { /* */ } }
    ROSTER = [...new Set(ROSTER)];
    if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname) && new URLSearchParams(location.search).has('demo')) { const mem = {}; window.HTAStaff = { ready: async () => mem, save: async (fn) => { fn(mem); return mem; }, canSave: () => true }; }
    S = window.HTAStaff; if (!S) { app.textContent = 'The staff store could not load.'; return; }
    ST = await S.ready();
    if (!ST) { app.replaceChildren(S.unlockForm((pl) => { ST = pl; paint(); }, 'Staff tools are for the staff only.')); return; }
    if (!S.canSave()) msg = 'Viewing only — connect this device on the Scouting page to save.';
    paint();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
