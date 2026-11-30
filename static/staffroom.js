// HTA LAB — Staff room: game plans, scouting assignments, practice shooting, staff calendar.
// Records live in the staff store (scouting/plan.enc), encrypted with the team password.
(() => {
  const app = document.getElementById('sr-app'); if (!app) return;
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const uid = (p) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const nowIso = () => new Date().toISOString();
  const WHO = (() => { try { return localStorage.getItem('hta-scout-initials') || ''; } catch { return ''; } })();
  let SEED = { el: null, il: null }, TAB = (() => { try { return localStorage.getItem('hta-sr-tab') || 'plans'; } catch { return 'plans'; } })(), S = null, PLAN = null, sel = null, msg = '';
  const live = (o) => Object.values(o || {}).filter((x) => !x.deleted);
  async function save(mut, m) { msg = 'Saving…'; paint(); try { PLAN = await S.save(mut, m); msg = '✓ Saved for the whole staff'; } catch (e) { msg = 'Not saved: ' + e.message; } paint(); }
  const games = () => [...(SEED.el?.games || []).map((g) => ({ ...g, comp: 'EuroLeague', k: 'el:' + g.c })), ...(SEED.il?.games || []).map((g) => ({ ...g, comp: 'Winner League', k: 'il:' + g.c }))].sort((a, b) => a.date.localeCompare(b.date));
  const roster = () => [...new Map([...(SEED.el?.roster || []), ...(SEED.il?.roster || [])].map((r) => [r[0], r])).values()];

  function plansTab() {
    const G = games(); if (!sel && G.length) sel = G[0].k; const g = G.find((x) => x.k === sel), P = PLAN.plans?.[sel] || null;
    const val = (k, d) => esc(P?.[k] ?? d ?? '');
    const box = (k, l, d, rows = 4) => `<label class="sr-f"><span>${l}</span><textarea rows="${rows}" data-k="${k}">${val(k, d)}</textarea></label>`;
    return `<div class="sr-games">${G.map((x) => `<button type="button" class="sr-g${x.k === sel ? ' on' : ''}" data-sel="${esc(x.k)}"><b>${esc(x.date.slice(5).split('-').reverse().join('/'))}</b> ${x.home ? 'vs' : '@'} ${esc(x.opp)}<small>${esc(x.comp)}${PLAN.plans?.[x.k] ? ' · ✓ plan' : ''}</small></button>`).join('')}</div>
${g ? `<div class="sr-plan" id="sr-print"><h2>Game plan: Hapoel ${g.home ? 'vs' : '@'} ${esc(g.opp)} <small class="muted">${esc(g.comp)} · ${esc(g.date)}</small></h2>
<div class="sr-seed"><div><h4>Their top scorers</h4><p>${esc(g.top.join(' · ') || '–')}</p></div><div><h4>Their closing five</h4><p>${esc(g.close.join(', ') || '–')}</p></div></div>
<div class="sr-grid">${box('keys', 'Keys to the game', g.keys.map((k) => '• ' + k).join('\n'), 5)}${box('matchups', 'Matchups (who guards whom)', '', 5)}${box('offense', 'Offense: sets and actions', '', 5)}${box('defense', 'Defense: coverages (pick-and-roll, post, switches)', '', 5)}${box('late', 'Late game / ATO / foul strategy', '', 4)}${box('notes', 'Other notes', '', 4)}</div>
<p class="no-print"><button type="button" class="btn" id="sr-save-plan">Save plan</button> <button type="button" class="btn ghost" onclick="window.print()">Print / PDF</button> <span class="muted small">${P ? `Last saved by ${esc(P.by || 'staff')}, ${new Date(P.updatedAt).toLocaleString('en-GB')}` : 'Pre-filled from HTA LAB data — edit and save.'}</span></p></div>` : '<p class="muted">No upcoming games.</p>'}`;
  }
  function assignTab() {
    const A = live(PLAN.assign).sort((a, b) => (a.due || '').localeCompare(b.due || '')), ST = ['Not started', 'Video done', 'Report ready'];
    return `<table class="rtab sr-t"><thead><tr><th>Opponent / game</th><th>Assistant</th><th>Due</th><th>Status</th><th></th></tr></thead><tbody>${A.map((a) => `<tr><td>${esc(a.opp)}</td><td>${esc(a.who)}</td><td>${esc(a.due || '')}</td><td><select data-as="${a.id}">${ST.map((s) => `<option${s === a.status ? ' selected' : ''}>${s}</option>`).join('')}</select></td><td><button type="button" class="link small" data-del-as="${a.id}">delete</button></td></tr>`).join('') || '<tr><td colspan="5" class="muted">No assignments yet.</td></tr>'}</tbody></table>
<h3>New assignment</h3><div class="sr-row"><select id="as-opp">${games().map((g) => `<option value="${esc(`${g.date} ${g.home ? 'vs' : '@'} ${g.opp} (${g.comp})`)}">${esc(`${g.date} ${g.home ? 'vs' : '@'} ${g.opp}`)}</option>`).join('')}<option value="">Other…</option></select><input id="as-who" placeholder="Assistant" value=""><input id="as-due" type="date"><button type="button" class="btn" id="as-add">Add</button></div>`;
  }
  function shootTab() {
    const L = live(PLAN.shoot), R = roster(), drills = ['Free throws', 'Corner 3', 'Above-the-break 3', 'Mid-range'];
    const by = new Map(); for (const s of L) { const k = s.player + '|' + s.drill; const o = by.get(k) || { m: 0, a: 0, list: [] }; o.m += s.m; o.a += s.a; o.list.push(s); by.set(k, o); }
    const rows = R.map(([n, ft, p3]) => { const cells = drills.map((d) => { const o = by.get(n + '|' + d); return `<td class="num">${o ? `<strong>${(100 * o.m / o.a).toFixed(0)}%</strong> <span class="muted small">${o.m}/${o.a}</span>` : '–'}</td>`; }).join(''); return `<tr><td>${esc(n)}</td>${cells}<td class="num muted">${ft == null ? '–' : ft + '%'}</td><td class="num muted">${p3 == null ? '–' : p3 + '%'}</td></tr>`; }).join('');
    const recent = L.sort((a, b) => (b.date || '').localeCompare(a.date || '')).slice(0, 15);
    return `<div class="sr-row"><input id="sh-date" type="date" value="${new Date().toISOString().slice(0, 10)}"><select id="sh-player">${R.map(([n]) => `<option>${esc(n)}</option>`).join('')}</select><select id="sh-drill">${drills.map((d) => `<option>${d}</option>`).join('')}</select><input id="sh-m" type="number" min="0" placeholder="Made"><input id="sh-a" type="number" min="1" placeholder="Attempts"><button type="button" class="btn" id="sh-add">Add session</button></div>
<div class="scroll"><table class="rtab"><thead><tr><th>Player</th>${drills.map((d) => `<th class="num">${d}</th>`).join('')}<th class="num">Games: FT%</th><th class="num">Games: 3P%</th></tr></thead><tbody>${rows}</tbody></table></div>
<h3>Latest sessions</h3><ul class="ud">${recent.map((s) => `<li>${esc(s.date)} — ${esc(s.player)}, ${esc(s.drill)}: <strong>${s.m}/${s.a}</strong> (${(100 * s.m / s.a).toFixed(0)}%) <button type="button" class="link small" data-del-sh="${s.id}">delete</button></li>`).join('') || '<li class="muted">No sessions yet.</li>'}</ul>`;
  }
  function eventsTab() {
    const E = live(PLAN.events).sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || ''))), today = new Date().toISOString().slice(0, 10), TY = ['Practice', 'Video session', 'Travel', 'Day off', 'Medical', 'Meeting', 'Other'];
    return `<div class="sr-row"><input id="ev-date" type="date" value="${today}"><input id="ev-time" type="time"><select id="ev-type">${TY.map((t) => `<option>${t}</option>`).join('')}</select><input id="ev-title" placeholder="Title (e.g. Shooting practice)"><button type="button" class="btn" id="ev-add">Add event</button></div>
<table class="rtab"><thead><tr><th>Date</th><th>Time</th><th>Type</th><th>Event</th><th></th></tr></thead><tbody>${E.filter((e) => e.date >= today).map((e) => `<tr><td>${esc(e.date)}</td><td>${esc(e.time || '')}</td><td><span class="ev-t ev-${esc(e.type.split(' ')[0].toLowerCase())}">${esc(e.type)}</span></td><td>${esc(e.title)}</td><td><button type="button" class="link small" data-del-ev="${e.id}">delete</button></td></tr>`).join('') || '<tr><td colspan="5" class="muted">No upcoming staff events.</td></tr>'}</tbody></table>
<p class="muted small">Staff events also appear on the <a href="calendar.html">calendar</a> (after unlocking) next to games and birthdays.</p>`;
  }
  function paint() {
    if (!PLAN) return;
    const t = (k, l) => `<button type="button" role="tab" aria-selected="${TAB === k}" data-tab="${k}">${l}</button>`;
    app.innerHTML = `<div class="sr-top"><nav class="sc-tabs sr-tabs" role="tablist">${t('plans', 'Game plans')}${t('assign', 'Scouting assignments')}${t('shoot', 'Practice shooting')}${t('events', 'Staff calendar')}</nav><span class="sr-msg">${esc(msg)}</span></div>
<section class="card">${TAB === 'plans' ? plansTab() : TAB === 'assign' ? assignTab() : TAB === 'shoot' ? shootTab() : eventsTab()}</section>`;
  }
  app.addEventListener('click', async (e) => {
    const d = e.target.dataset || {}, id = e.target.id;
    if (d.tab) { TAB = d.tab; try { localStorage.setItem('hta-sr-tab', TAB); } catch { /* */ } msg = ''; paint(); return; }
    if (d.sel) { sel = d.sel; paint(); return; }
    if (id === 'sr-save-plan') { const vals = Object.fromEntries([...app.querySelectorAll('textarea[data-k]')].map((x) => [x.dataset.k, x.value])); const k = sel, t = nowIso(); await save((pl) => { pl.plans ||= {}; pl.plans[k] = { id: k, ...vals, by: WHO || 'Staff', updatedAt: t }; }, 'Game plan'); return; }
    if (id === 'as-add') { const opp = app.querySelector('#as-opp').value || prompt('Opponent / game'), who = app.querySelector('#as-who').value.trim(), due = app.querySelector('#as-due').value; if (!opp || !who) return; const i = uid('A'), t = nowIso(); await save((pl) => { pl.assign ||= {}; pl.assign[i] = { id: i, opp, who, due, status: 'Not started', updatedAt: t }; }, 'Scouting assignment'); return; }
    if (d.delAs) { if (!confirm('Delete this assignment?')) return; const t = nowIso(); await save((pl) => { const x = pl.assign?.[d.delAs]; if (x) { x.deleted = true; x.updatedAt = t; } }); return; }
    if (id === 'sh-add') { const m = +app.querySelector('#sh-m').value, a = +app.querySelector('#sh-a').value; if (!(a > 0) || m < 0 || m > a) { alert('Write made and attempts (made ≤ attempts).'); return; } const i = uid('S'), t = nowIso(), rec = { id: i, date: app.querySelector('#sh-date').value, player: app.querySelector('#sh-player').value, drill: app.querySelector('#sh-drill').value, m, a, by: WHO || 'Staff', updatedAt: t }; await save((pl) => { pl.shoot ||= {}; pl.shoot[i] = rec; }, 'Practice shooting'); return; }
    if (d.delSh) { if (!confirm('Delete this session?')) return; const t = nowIso(); await save((pl) => { const x = pl.shoot?.[d.delSh]; if (x) { x.deleted = true; x.updatedAt = t; } }); return; }
    if (id === 'ev-add') { const title = app.querySelector('#ev-title').value.trim(), type = app.querySelector('#ev-type').value; const i = uid('E'), t = nowIso(), rec = { id: i, date: app.querySelector('#ev-date').value, time: app.querySelector('#ev-time').value, type, title: title || type, by: WHO || 'Staff', updatedAt: t }; if (!rec.date) return; await save((pl) => { pl.events ||= {}; pl.events[i] = rec; }, 'Staff calendar'); return; }
    if (d.delEv) { if (!confirm('Delete this event?')) return; const t = nowIso(); await save((pl) => { const x = pl.events?.[d.delEv]; if (x) { x.deleted = true; x.updatedAt = t; } }); }
  });
  app.addEventListener('change', async (e) => { const a = e.target.dataset?.as; if (!a) return; const v = e.target.value, t = nowIso(); await save((pl) => { const x = pl.assign?.[a]; if (x) { x.status = v; x.updatedAt = t; } }, 'Assignment status'); });
  async function boot() {
    for (const [k, u] of [['el', 'plan-seed.json'], ['il', 'il/plan-seed.json']]) { try { SEED[k] = await (await fetch(u, { cache: 'no-store' })).json(); } catch { /* none */ } }
    S = window.HTAStaff; if (!S) { app.textContent = 'The staff store could not load.'; return; }
    PLAN = await S.ready();
    if (!PLAN) { app.replaceChildren(S.unlockForm((pl) => { PLAN = pl; paint(); }, 'The staff room is locked.')); return; }
    if (!S.canSave()) msg = 'Viewing only — connect this device on the Scouting page to save.';
    paint();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
