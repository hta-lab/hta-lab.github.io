// HTA LAB — Roster planner (next season). Scenarios with a budget, salaries, a depth chart by position and the
// Israeli / foreign split. Saved in the staff store (scouting/plan.enc), encrypted with the team password.
// No salary or contract figure is in this file or on the site: the staff type them in, and they are stored encrypted.
(() => {
  const app = document.getElementById('rp-app'); if (!app) return;
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const uid = (p) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const nowIso = () => new Date().toISOString();
  const BY = (() => { try { return localStorage.getItem('hta-scout-initials') || ''; } catch { return ''; } })();
  const POS = [['PG', 'Point guard'], ['SG', 'Shooting guard'], ['SF', 'Small forward'], ['PF', 'Power forward'], ['C', 'Center']];
  const NAT = [['IL', 'Israeli', '🇮🇱'], ['F', 'Foreigner', '🌍']];
  const ST = [['contract', 'Under contract'], ['option', 'Option / decision'], ['target', 'Target'], ['offer', 'Offer made'], ['signed', 'Signed (new)'], ['youth', 'Youth / academy'], ['leaving', 'Leaving']];
  const ROLE = ['Starter', 'Rotation', 'Bench', 'Development'];
  const CUR = ['€', '$', '₪'];
  let S = null, PL = null, SEED = null, SEED2 = null, POOL = [], R = null, sel = null, msg = '', dirty = false;

  const nextSeason = () => { const d = new Date(), y = d.getFullYear() + (d.getMonth() >= 6 ? 1 : 0); return `${y}-${String(y + 1).slice(2)}`; };
  const blank = (name) => ({ id: uid('R'), name: name || 'Plan A', season: nextSeason(), budget: '', cur: '€', maxF: 6, minI: '', size: 14, countTargets: true, players: [], notes: '' });
  const plans = () => Object.values(PL?.rplan || {}).filter((x) => !x.deleted).sort((a, b) => (a.createdAt || a.updatedAt || '').localeCompare(b.createdAt || b.updatedAt || ''));
  const money = (v, cur = R?.cur || '€') => { const n = +v; if (!v && v !== 0) return '—'; if (!Number.isFinite(n)) return '—'; const a = Math.abs(n); return (n < 0 ? '−' : '') + cur + (a >= 1e6 ? (a / 1e6).toFixed(a >= 1e7 ? 1 : 2).replace(/\.?0+$/, '') + 'M' : a >= 1e3 ? Math.round(a / 1e3) + 'k' : a); };
  const norm = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

  // players that count: not leaving; targets only when the switch says so
  const counts = (p) => p.st !== 'leaving' && (R.countTargets || !['target', 'offer'].includes(p.st));
  function totals() {
    const L = R.players.filter(counts), sal = L.reduce((a, p) => a + (+p.sal || 0), 0), bud = +R.budget || 0;
    const fr = L.filter((p) => p.nat === 'F').length, isr = L.filter((p) => p.nat === 'IL').length;
    const ages = L.map((p) => +p.age).filter(Boolean);
    const byPos = Object.fromEntries(POS.map(([k]) => [k, L.filter((p) => p.pos === k)]));
    const warn = [];
    if (bud && sal > bud) warn.push(`Over the budget by ${money(sal - bud)}`);
    if (+R.maxF && fr > +R.maxF) warn.push(`${fr} foreigners — the limit you set is ${R.maxF}`);
    if (+R.minI && isr < +R.minI) warn.push(`${isr} Israelis — you want at least ${R.minI}`);
    if (+R.size && L.length > +R.size) warn.push(`${L.length} players — more than the roster size (${R.size})`);
    for (const [k, l] of POS) if (!byPos[k].length) warn.push(`No ${l.toLowerCase()} yet`);
    return { L, sal, bud, left: bud - sal, fr, isr, ages, byPos, warn };
  }

  async function persist(mut, m) { msg = 'Saving…'; paint(); try { PL = await S.save(mut, m); msg = '✓ Saved for the whole staff'; dirty = false; } catch (e) { msg = 'Not saved: ' + e.message; } paint(); }
  const save = () => { const x = { ...structuredClone(R), by: BY || 'Staff', updatedAt: nowIso() }; x.createdAt ||= x.updatedAt; R.createdAt = x.createdAt; return persist((pl) => { pl.rplan ||= {}; pl.rplan[x.id] = x; }, 'Roster planner: ' + x.name); };
  const touch = () => { dirty = true; msg = 'Unsaved changes — press Save'; };

  // ---------- pieces ----------
  function bar() {
    const P = plans(), ids = new Set(P.map((x) => x.id));
    return `<div class="rp-bar"><div class="rp-tabs">${[...P, ...(ids.has(R.id) ? [] : [R])].map((x) => `<button type="button" class="${x.id === R.id ? 'on' : ''}" data-plan="${esc(x.id)}">${esc(x.name || 'Plan')}</button>`).join('')}<button type="button" data-newplan="1" title="New empty scenario">＋</button></div>
<div class="rp-actions"><button type="button" class="btn" data-save="1">Save</button><button type="button" class="btn ghost" data-dup="1">Duplicate as new plan</button><button type="button" class="btn ghost" data-print="1">Print</button><button type="button" class="btn ghost" data-csv="1">CSV</button>${ids.has(R.id) ? '<button type="button" class="btn ghost" data-delplan="1">Delete plan</button>' : ''}</div>
${msg ? `<span class="rp-msg ${/^Not|Unsaved/.test(msg) ? 'neg' : ''}">${esc(msg)}</span>` : ''}</div>`;
  }
  function settings() {
    return `<div class="rp-set"><label>Plan name <input data-r="name" value="${esc(R.name)}"></label><label>Season <input data-r="season" value="${esc(R.season)}"></label>
<label>Budget for salaries <span class="rp-money"><select data-r="cur">${CUR.map((c) => `<option${c === R.cur ? ' selected' : ''}>${c}</option>`).join('')}</select><input type="number" min="0" step="10000" data-r="budget" value="${esc(R.budget)}" placeholder="e.g. 9000000"></span></label>
<label>Max foreigners <input type="number" min="0" max="15" data-r="maxF" value="${esc(R.maxF)}"></label><label>Min Israelis <input type="number" min="0" max="15" data-r="minI" value="${esc(R.minI)}" placeholder="—"></label><label>Roster size <input type="number" min="5" max="20" data-r="size" value="${esc(R.size)}"></label>
<label class="rp-chk"><input type="checkbox" data-r="countTargets"${R.countTargets ? ' checked' : ''}> Count targets & offers in the budget</label></div>`;
  }
  function dash(T) {
    const pct = T.bud ? Math.min(100, (100 * T.sal) / T.bud) : 0;
    const posSal = POS.map(([k]) => [k, T.byPos[k].reduce((a, p) => a + (+p.sal || 0), 0)]), mx = Math.max(1, ...posSal.map((x) => x[1]));
    return `<div class="rp-dash">
<div class="rp-kpi big"><span>Salaries</span><b>${money(T.sal)}</b><small>${T.bud ? `of ${money(T.bud)} · ${T.left >= 0 ? money(T.left) + ' left' : money(-T.left) + ' over'}` : 'set the budget above'}</small>${T.bud ? `<i class="rp-meter${T.left < 0 ? ' over' : pct > 90 ? ' tight' : ''}"><em style="width:${pct.toFixed(1)}%"></em></i>` : ''}</div>
<div class="rp-kpi"><span>Players</span><b>${T.L.length}<small>/${R.size || '–'}</small></b></div>
<div class="rp-kpi${+R.maxF && T.fr > +R.maxF ? ' bad' : ''}"><span>🌍 Foreigners</span><b>${T.fr}<small>/${R.maxF || '–'}</small></b></div>
<div class="rp-kpi${+R.minI && T.isr < +R.minI ? ' bad' : ''}"><span>🇮🇱 Israelis</span><b>${T.isr}</b></div>
<div class="rp-kpi"><span>Average age</span><b>${T.ages.length ? (T.ages.reduce((a, b) => a + b, 0) / T.ages.length).toFixed(1) : '–'}</b></div>
<div class="rp-kpi wide"><span>Salaries by position</span>${posSal.map(([k, v]) => `<p class="rp-ps"><b>${k}</b><i><em style="width:${(100 * v) / mx}%"></em></i><small>${v ? money(v) : '–'}</small></p>`).join('')}</div>
${T.warn.length ? `<div class="rp-warn">${T.warn.map((w) => `<span>⚠ ${esc(w)}</span>`).join('')}</div>` : '<div class="rp-ok">✓ Within the budget and the rules you set</div>'}</div>`;
  }
  function card(p) {
    const st = ST.find((x) => x[0] === p.st), nat = NAT.find((x) => x[0] === p.nat);
    return `<button type="button" class="rp-card st-${esc(p.st || 'contract')}${sel === p.id ? ' on' : ''}${counts(p) ? '' : ' off'}" data-pick="${esc(p.id)}" data-photo-name="${esc(p.n)}">
<span class="rp-cn"><strong>${esc(p.n || 'New player')}</strong>${nat ? `<i title="${nat[1]}">${nat[2]}</i>` : ''}</span>
<span class="rp-cm">${p.role ? esc(p.role) + ' · ' : ''}${p.age ? esc(p.age) + ' y' : ''}${p.team ? ' · ' + esc(p.team) : ''}</span>
<span class="rp-cf"><b>${p.sal ? money(p.sal) : '—'}</b>${p.yrs ? `<small>${esc(p.yrs)} yr${+p.yrs > 1 ? 's' : ''}</small>` : ''}<em>${esc(st ? st[1] : '')}</em></span></button>`;
  }
  function board(T) {
    return `<div class="rp-board">${POS.map(([k, l]) => { const L = R.players.filter((p) => p.pos === k).sort((a, b) => ROLE.indexOf(a.role) - ROLE.indexOf(b.role) || (+b.sal || 0) - (+a.sal || 0));
      return `<section class="rp-col"><h3><b>${k}</b> ${l}<small>${T.byPos[k].length}</small></h3>${L.map(card).join('')}<button type="button" class="rp-add" data-add="${k}">＋ Add ${k}</button></section>`; }).join('')}</div>
${R.players.some((p) => !p.pos) ? `<section class="rp-col rp-nopos"><h3>No position yet</h3>${R.players.filter((p) => !p.pos).map(card).join('')}</section>` : ''}`;
  }
  function editor() {
    const p = R.players.find((x) => x.id === sel); if (!p) return '';
    return `<div class="rp-edit" id="rp-edit"><div class="rp-eh"><h3>${esc(p.n || 'New player')}</h3><button type="button" class="btn ghost small" data-close="1">Done</button></div>
<div class="rp-ef"><label class="w2">Name <input list="rp-names" data-p="n" value="${esc(p.n)}" placeholder="Type a name — players of the site are suggested"></label>
<label>Position <select data-p="pos">${POS.map(([k, l]) => `<option value="${k}"${p.pos === k ? ' selected' : ''}>${k} · ${l}</option>`).join('')}</select></label>
<label>Also plays <select data-p="pos2"><option value="">—</option>${POS.map(([k]) => `<option${p.pos2 === k ? ' selected' : ''}>${k}</option>`).join('')}</select></label>
<label>Israeli / foreigner <span class="rp-seg">${NAT.map(([k, l, f]) => `<button type="button" class="${p.nat === k ? 'on' : ''}" data-nat="${k}">${f} ${l}</button>`).join('')}</span></label>
<label>Status <select data-p="st">${ST.map(([k, l]) => `<option value="${k}"${p.st === k ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
<label>Role <select data-p="role"><option value="">—</option>${ROLE.map((r) => `<option${p.role === r ? ' selected' : ''}>${r}</option>`).join('')}</select></label>
<label>Salary (${esc(R.cur)}, per season) <input type="number" min="0" step="10000" data-p="sal" value="${esc(p.sal)}"></label>
<label>Years <input type="number" min="0" max="10" step="1" data-p="yrs" value="${esc(p.yrs)}"></label>
<label>Age <input type="number" min="14" max="45" data-p="age" value="${esc(p.age)}"></label>
<label>Current team <input data-p="team" value="${esc(p.team)}"></label>
<label>Agent <input data-p="agent" value="${esc(p.agent)}"></label>
<label class="w3">Notes <textarea rows="2" data-p="note" placeholder="Buy-out, options, interest, medical, fit…">${esc(p.note)}</textarea></label></div>
<div class="rp-eb"><button type="button" class="btn ghost small" data-delp="1">Remove from the plan</button></div></div>`;
  }
  function paint() {
    const T = totals(), f = document.activeElement, fk = f && (f.dataset.r || f.dataset.p) ? (f.dataset.r ? 'r:' + f.dataset.r : 'p:' + f.dataset.p) : null, pos = f?.selectionStart;
    app.innerHTML = bar() + settings() + (R.players.length ? '' : '<div class="rp-start"><p><strong>Start the plan.</strong> Set the budget and the rules above, then fill each position with ＋ Add — or begin with this season’s roster and decide who stays.</p><button type="button" class="btn" data-roster="1">Start from the current roster</button></div>') + dash(T) + editor() + board(T)
      + `<datalist id="rp-names">${POOL.slice(0, 1500).map((x) => `<option value="${esc(x[2])}">${esc(x[4])} · ${esc(x[0])}</option>`).join('')}</datalist>`
      + `<label class="rp-notes">Notes for this plan <textarea rows="3" data-r="notes" placeholder="Priorities, timeline, who to call first…">${esc(R.notes)}</textarea></label>`;
    if (fk) { const [a, b] = fk.split(':'); const n = app.querySelector(`[data-${a}="${b}"]`); if (n) { n.focus(); try { if (pos != null && n.setSelectionRange && n.type !== 'number') n.setSelectionRange(pos, pos); } catch { /* */ } } }
  }

  // ---------- from the site ----------
  const posOf = (s, h) => (/center/i.test(s) ? 'C' : /forward/i.test(s) ? (+h >= 204 ? 'PF' : 'SF') : /guard/i.test(s) ? (+h && +h <= 191 ? 'PG' : 'SG') : '');
  const fromPool = (name) => POOL.find((x) => x[2] === name) || POOL.find((x) => norm(x[2]) === norm(name));
  function fillFromPool(p) { const x = fromPool(p.n); if (!x) return; p.pos ||= posOf(x[5], x[6]); if (!p.age && x[7]) p.age = x[7] + 1; p.team ||= x[4]; if (!p.nat) p.nat = /israel/i.test(x[8] || '') ? 'IL' : 'F'; }
  function startFromRoster() {
    const names = [...(SEED?.roster || []), ...(SEED2?.roster || [])].map((r) => r[0]);
    for (const n of names) { if (R.players.some((p) => norm(p.n) === norm(n))) continue; const p = { id: uid('p'), n, st: 'contract' }; fillFromPool(p); p.team = ''; R.players.push(p); }
    touch(); paint();
  }

  // ---------- events ----------
  app.addEventListener('input', (e) => {
    const d = e.target.dataset;
    if (d.r) { R[d.r] = e.target.type === 'checkbox' ? e.target.checked : e.target.value; touch(); paint(); }
    else if (d.p) { const p = R.players.find((x) => x.id === sel); if (p) { p[d.p] = e.target.value; touch(); if (e.target.tagName === 'SELECT' || ['sal', 'age'].includes(d.p)) paint(); else { const h = app.querySelector('.rp-eh h3'); if (h && d.p === 'n') h.textContent = p.n || 'New player'; const c = app.querySelector(`[data-pick="${CSS.escape(p.id)}"] strong`); if (c && d.p === 'n') c.textContent = p.n || 'New player'; } } }
  });
  app.addEventListener('change', (e) => { const d = e.target.dataset; if (d.p === 'n') { const p = R.players.find((x) => x.id === sel); if (p) { fillFromPool(p); paint(); } } else if (d.p) paint(); });
  app.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
    if (d.plan) { if (dirty && !confirm('You have unsaved changes on this plan. Switch anyway?')) return; const x = PL.rplan?.[d.plan]; R = x ? structuredClone(x) : R; sel = null; dirty = false; msg = ''; paint(); }
    else if (d.newplan) { if (dirty && !confirm('You have unsaved changes on this plan. Start a new one anyway?')) return; R = blank('Plan ' + String.fromCharCode(65 + plans().length)); sel = null; touch(); paint(); }
    else if (d.dup) { const c = structuredClone(R); c.id = uid('R'); c.name = (R.name || 'Plan') + ' (copy)'; delete c.createdAt; c.players.forEach((p) => { p.id = uid('p'); }); R = c; sel = null; touch(); paint(); }
    else if (d.save) save();
    else if (d.delplan) { if (!confirm(`Delete “${R.name}”?`)) return; const id = R.id; persist((pl) => { pl.rplan[id] = { id, deleted: true, updatedAt: nowIso() }; }, 'Roster planner: delete').then(() => { R = plans()[0] ? structuredClone(plans()[0]) : blank(); paint(); }); }
    else if (d.add) { const p = { id: uid('p'), n: '', pos: d.add, nat: '', st: 'target', role: '', sal: '' }; R.players.push(p); sel = p.id; touch(); paint(); app.querySelector('[data-p="n"]')?.focus(); }
    else if (d.pick) { sel = sel === d.pick ? null : d.pick; paint(); if (sel) app.querySelector('#rp-edit')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }
    else if (d.close) { sel = null; paint(); }
    else if (d.nat) { const p = R.players.find((x) => x.id === sel); if (p) { p.nat = p.nat === d.nat ? '' : d.nat; touch(); paint(); } }
    else if (d.delp) { R.players = R.players.filter((x) => x.id !== sel); sel = null; touch(); paint(); }
    else if (d.roster) startFromRoster();
    else if (d.print) printPlan();
    else if (d.csv) csv();
  });

  function csv() {
    const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = [['Plan', 'Season', 'Position', 'Also plays', 'Player', 'Israeli/Foreigner', 'Status', 'Role', `Salary (${R.cur})`, 'Years', 'Age', 'Current team', 'Agent', 'Notes']];
    for (const [k] of POS) for (const p of R.players.filter((x) => x.pos === k)) rows.push([R.name, R.season, k, p.pos2, p.n, (NAT.find((x) => x[0] === p.nat) || [])[1], (ST.find((x) => x[0] === p.st) || [])[1], p.role, p.sal, p.yrs, p.age, p.team, p.agent, p.note]);
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + rows.map((r) => r.map(q).join(',')).join('\r\n')], { type: 'text/csv' })); a.download = `roster-plan-${(R.name || 'plan').replace(/\W+/g, '-')}.csv`; a.click();
  }
  function printPlan() {
    const T = totals(), w = window.open('', '_blank'); if (!w) return;
    w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(R.name)} · ${esc(R.season)}</title><style>body{font:12px system-ui,sans-serif;margin:24px;color:#111}h1{margin:0;color:#c8102e}table{width:100%;border-collapse:collapse;margin-top:12px}th,td{border-bottom:1px solid #ddd;padding:5px 6px;text-align:left}th{background:#f3f3f5}.k{display:flex;gap:18px;margin:10px 0;font-size:13px}.w{color:#c8102e}.ft{margin-top:20px;color:#999;font-size:10px}</style></head><body>
<h1>Hapoel Tel Aviv · ${esc(R.name)}</h1><p>Season ${esc(R.season)}</p>
<div class="k"><span><b>Salaries</b> ${money(T.sal)}${T.bud ? ' of ' + money(T.bud) + ' (' + (T.left >= 0 ? money(T.left) + ' left' : money(-T.left) + ' over') + ')' : ''}</span><span><b>Players</b> ${T.L.length}</span><span><b>Foreigners</b> ${T.fr}/${esc(R.maxF)}</span><span><b>Israelis</b> ${T.isr}</span></div>
${T.warn.length ? `<p class="w">${T.warn.map(esc).join(' · ')}</p>` : ''}
<table><thead><tr><th>Pos</th><th>Player</th><th></th><th>Status</th><th>Role</th><th>Salary</th><th>Yrs</th><th>Age</th><th>Notes</th></tr></thead><tbody>
${POS.map(([k]) => R.players.filter((p) => p.pos === k).map((p) => `<tr><td>${k}${p.pos2 ? '/' + p.pos2 : ''}</td><td><b>${esc(p.n)}</b>${p.team ? '<br><small>' + esc(p.team) + '</small>' : ''}</td><td>${p.nat === 'IL' ? 'ISR' : p.nat === 'F' ? 'FOR' : ''}</td><td>${esc((ST.find((x) => x[0] === p.st) || [])[1] || '')}</td><td>${esc(p.role || '')}</td><td>${p.sal ? money(p.sal) : ''}</td><td>${esc(p.yrs || '')}</td><td>${esc(p.age || '')}</td><td>${esc(p.note || '')}</td></tr>`).join('')).join('')}
</tbody></table>${R.notes ? `<p><b>Notes:</b> ${esc(R.notes)}</p>` : ''}<div class="ft">HTA LAB · confidential</div></body></html>`);
    w.document.close(); setTimeout(() => { w.focus(); w.print(); }, 300);
  }

  window.addEventListener('beforeunload', (e) => { if (dirty) { e.preventDefault(); e.returnValue = ''; } });
  async function boot() {
    try { SEED = await (await fetch('plan-seed.json', { cache: 'no-store' })).json(); } catch { SEED = null; }
    try { SEED2 = await (await fetch('il/plan-seed.json', { cache: 'no-store' })).json(); } catch { SEED2 = null; }
    try { POOL = (await (await fetch('scouting-pool.json', { cache: 'no-store' })).json()).players || []; } catch { POOL = []; }
    if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname) && new URLSearchParams(location.search).has('demo')) { const mem = {}; window.HTAStaff = { ready: async () => mem, save: async (fn) => { fn(mem); return mem; }, canSave: () => true }; }
    S = window.HTAStaff; if (!S) { app.textContent = 'The staff store could not load.'; return; }
    PL = await S.ready();
    if (!PL) { app.replaceChildren(S.unlockForm((pl) => { PL = pl; start(); }, 'The roster planner is for the staff only.')); return; }
    start();
  }
  function start() {
    const P = plans(); R = P.length ? structuredClone(P[P.length - 1]) : blank();
    if (!S.canSave()) msg = 'Viewing only — connect this device on the Scouting page to save.';
    paint();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
