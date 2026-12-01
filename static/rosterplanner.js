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
  let CMP = '', S = null, PL = null, SEED = null, SEED2 = null, POOL = [], R = null, sel = null, msg = '', dirty = false;

  const nextSeason = () => { const d = new Date(), y = d.getFullYear() + (d.getMonth() >= 6 ? 1 : 0); return `${y}-${String(y + 1).slice(2)}`; };
  const blank = (name) => ({ id: uid('R'), name: name || 'Plan A', season: nextSeason(), budget: '', cur: '€', maxF: 6, minI: '', size: 14, countTargets: true, players: [], notes: '' });
  const plans = () => Object.values(PL?.rplan || {}).filter((x) => !x.deleted).sort((a, b) => (a.createdAt || a.updatedAt || '').localeCompare(b.createdAt || b.updatedAt || ''));
  const money = (v, cur = R?.cur || '€') => { const n = +v; if (!v && v !== 0) return '—'; if (!Number.isFinite(n)) return '—'; const a = Math.abs(n); return (n < 0 ? '−' : '') + cur + (a >= 1e6 ? (a / 1e6).toFixed(a >= 1e7 ? 1 : 2).replace(/\.?0+$/, '') + 'M' : a >= 1e3 ? Math.round(a / 1e3) + 'k' : a); };
  const norm = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const pkey = (n) => norm(n).replace(/[^a-z]/g, '');
  /** the plan's own photo, or the Hapoel photo the site already decrypted in this browser */
  const photoOf = (p) => { if (p.img) return p.img; try { const c = sessionStorage.getItem('hta-ph:' + pkey(p.n)); if (c) return JSON.parse(c)[1] || ''; } catch { /* */ } return ''; };
  const initials = (n) => String(n || '?').split(/\s+/).filter(Boolean).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
  function resize(file, max = 360) {
    return new Promise((res, rej) => { const img = new Image(), url = URL.createObjectURL(file);
      img.onload = () => { const k = Math.min(1, max / Math.max(img.width, img.height)), c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
        let out = c.toDataURL('image/webp', 0.85); if (!out.startsWith('data:image/webp')) out = /png|gif/.test(file.type) ? c.toDataURL('image/png') : c.toDataURL('image/jpeg', 0.85); res(out); };
      img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('not an image')); }; img.src = url; });
  }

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
<div class="rp-actions"><button type="button" class="btn" data-save="1">Save</button><button type="button" class="btn ghost" data-dup="1">Duplicate as new plan</button><button type="button" class="btn" data-print="1">⬇ PDF</button><button type="button" class="btn ghost" data-csv="1">CSV</button>${ids.has(R.id) ? '<button type="button" class="btn ghost" data-delplan="1">Delete plan</button>' : ''}</div>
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
    const ph = photoOf(p);
    return `<button type="button" draggable="true" class="rp-card st-${esc(p.st || 'contract')}${sel === p.id ? ' on' : ''}${counts(p) ? '' : ' off'}" data-pick="${esc(p.id)}"${ph ? '' : ` data-photo-name="${esc(p.n)}"`}>
<span class="rp-cn">${ph ? `<img class="rp-ph" src="${ph}" alt="">` : ''}<strong>${esc(p.n || 'New player')}</strong>${nat ? `<i title="${nat[1]}">${nat[2]}</i>` : ''}</span>
<span class="rp-cm">${p.role ? esc(p.role) + ' · ' : ''}${p.age ? esc(p.age) + ' y' : ''}${p.team ? ' · ' + esc(p.team) : ''}</span>
<span class="rp-cf"><b>${p.sal ? money(p.sal) : '—'}</b>${p.yrs ? `<small>${esc(p.yrs)} yr${+p.yrs > 1 ? 's' : ''}</small>` : ''}<em>${esc(st ? st[1] : '')}</em></span></button>`;
  }
  function board(T) {
    return `<p class="muted small rp-tip">Tip: drag a card to another column to change his position, or open it and press the position.</p><div class="rp-board">${POS.map(([k, l]) => { const L = R.players.filter((p) => p.pos === k).sort((a, b) => ROLE.indexOf(a.role) - ROLE.indexOf(b.role) || (+b.sal || 0) - (+a.sal || 0));
      return `<section class="rp-col" data-col="${k}"><h3><b>${k}</b> ${l}<small>${T.byPos[k].length}</small></h3>${L.map(card).join('')}<button type="button" class="rp-add" data-add="${k}">＋ Add ${k}</button></section>`; }).join('')}</div>
${R.players.some((p) => !p.pos) ? `<section class="rp-col rp-nopos"><h3>No position yet</h3>${R.players.filter((p) => !p.pos).map(card).join('')}</section>` : ''}`;
  }
  function editor() {
    const p = R.players.find((x) => x.id === sel); if (!p) return '';
    const ph = photoOf(p);
    return `<div class="rp-edit" id="rp-edit"><div class="rp-eh"><div class="rp-eph">${ph ? `<img src="${ph}" alt="">` : `<span>${esc(initials(p.n))}</span>`}</div><h3>${esc(p.n || 'New player')}</h3><label class="btn ghost small">${ph ? 'Change photo' : '＋ Photo'}<input type="file" accept="image/*" hidden data-photo="1"></label>${p.img ? '<button type="button" class="btn ghost small" data-rmphoto="1">Remove photo</button>' : ''}<button type="button" class="btn small" data-close="1">Done</button></div>
<div class="rp-posbtns"><span>Position</span>${POS.map(([k, l]) => `<button type="button" class="${p.pos === k ? 'on' : ''}" data-setpos="${k}" title="${l}"><b>${k}</b><small>${l}</small></button>`).join('')}</div>
<div class="rp-ef"><label class="w2">Name <input list="rp-names" data-p="n" value="${esc(p.n)}" placeholder="Type a name — players of the site are suggested"></label>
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

  // ---------- salary against production (players we have numbers for) ----------
  function value(T) {
    const L = R.players.filter((p) => +p.sal && p.st !== 'leaving').map((p) => { const x = fromPool(p.n); return x && x[9] ? { p, gp: x[9], min: x[10], pts: x[11], reb: x[12], ast: x[13], pir: x[25], lg: x[0] } : null; }).filter(Boolean);
    if (!L.length) return '';
    L.sort((a, b) => (+a.p.sal / Math.max(0.5, a.pir)) - (+b.p.sal / Math.max(0.5, b.pir)));
    return `<details class="rp-val" open><summary>Salary against production <span class="muted small">— this season’s numbers, best value first</span></summary><div class="scroll"><table class="rtab"><thead><tr><th>Player</th><th class="num">Salary</th><th class="num">Min</th><th class="num">Pts</th><th class="num">PIR</th><th class="num">per point / game</th><th class="num">per PIR / game</th></tr></thead><tbody>
${L.map((v) => `<tr><td>${esc(v.p.n)} <span class="muted small">${esc(v.lg)}</span></td><td class="num">${money(v.p.sal)}</td><td class="num">${v.min ?? '–'}</td><td class="num">${v.pts ?? '–'}</td><td class="num">${v.pir ?? '–'}</td><td class="num">${v.pts > 0 ? money(+v.p.sal / v.pts) : '–'}</td><td class="num"><strong>${v.pir > 0 ? money(+v.p.sal / v.pir) : '–'}</strong></td></tr>`).join('')}</tbody></table></div></details>`;
  }
  // ---------- two plans side by side ----------
  function compare() {
    const others = plans().filter((x) => x.id !== R.id);
    if (!others.length) return '';
    const B = CMP ? PL.rplan?.[CMP] : null;
    const tot = (X) => { const keep = R; R = X; const t = totals(); R = keep; return t; };
    let body = '';
    if (B) { const a = totals(), b = tot(B), cur = R.cur;
      const row = (l, x, y, f = (v) => v) => `<tr><td>${l}</td><td class="num"><strong>${f(x)}</strong></td><td class="num"><strong>${f(y)}</strong></td></tr>`;
      const na = new Set(R.players.map((p) => norm(p.n))), nb = new Set(B.players.map((p) => norm(p.n)));
      body = `<div class="scroll"><table class="rtab"><thead><tr><th></th><th class="num">${esc(R.name)}</th><th class="num">${esc(B.name)}</th></tr></thead><tbody>
${row('Salaries', a.sal, b.sal, (v) => money(v, cur))}${row('Left in the budget', a.left, b.left, (v) => money(v, cur))}${row('Players', a.L.length, b.L.length)}${row('Foreigners', a.fr, b.fr)}${row('Israelis', a.isr, b.isr)}
${row('Average age', a.ages.length ? (a.ages.reduce((x, y) => x + y, 0) / a.ages.length).toFixed(1) : '–', b.ages.length ? (b.ages.reduce((x, y) => x + y, 0) / b.ages.length).toFixed(1) : '–')}
${POS.map(([k]) => row(k + ' (players · salary)', a.byPos[k], b.byPos[k], (L) => `${L.length} · ${money(L.reduce((x, p) => x + (+p.sal || 0), 0), cur)}`)).join('')}</tbody></table></div>
<p><b>Only in ${esc(R.name)}:</b> ${R.players.filter((p) => !nb.has(norm(p.n))).map((p) => esc(p.n)).join(', ') || '—'}<br><b>Only in ${esc(B.name)}:</b> ${B.players.filter((p) => !na.has(norm(p.n))).map((p) => esc(p.n)).join(', ') || '—'}</p>`; }
    return `<details class="rp-val"${CMP ? ' open' : ''}><summary>Compare with another plan</summary><p><select id="rp-cmp"><option value="">Choose a plan…</option>${others.map((x) => `<option value="${esc(x.id)}"${x.id === CMP ? ' selected' : ''}>${esc(x.name)} (${esc(x.season || '')})</option>`).join('')}</select></p>${body}</details>`;
  }
  function paint() {
    const T = totals(), f = document.activeElement, fk = f && (f.dataset.r || f.dataset.p) ? (f.dataset.r ? 'r:' + f.dataset.r : 'p:' + f.dataset.p) : null, pos = f?.selectionStart;
    app.innerHTML = bar() + settings() + (R.players.length ? '' : '<div class="rp-start"><p><strong>Start the plan.</strong> Set the budget and the rules above, then fill each position with ＋ Add — or begin with this season’s roster and decide who stays.</p><button type="button" class="btn" data-roster="1">Start from the current roster</button></div>') + dash(T) + editor() + board(T) + value(T) + compare()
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
  app.addEventListener('change', async (e) => { const d = e.target.dataset;
    if (e.target.id === 'rp-cmp') { CMP = e.target.value; paint(); return; }
    if (d.photo) { const p = R.players.find((x) => x.id === sel), f = e.target.files?.[0]; if (p && f) { try { p.img = await resize(f); touch(); } catch { alert('Please choose an image file.'); } paint(); } return; } if (d.p === 'n') { const p = R.players.find((x) => x.id === sel); if (p) { fillFromPool(p); paint(); } } else if (d.p) paint(); });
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
    else if (d.setpos) { const p = R.players.find((x) => x.id === sel); if (p) { p.pos = d.setpos; if (p.pos2 === d.setpos) p.pos2 = ''; touch(); paint(); } }
    else if (d.rmphoto) { const p = R.players.find((x) => x.id === sel); if (p) { delete p.img; touch(); paint(); } }
    else if (d.nat) { const p = R.players.find((x) => x.id === sel); if (p) { p.nat = p.nat === d.nat ? '' : d.nat; touch(); paint(); } }
    else if (d.delp) { R.players = R.players.filter((x) => x.id !== sel); sel = null; touch(); paint(); }
    else if (d.roster) startFromRoster();
    else if (d.print) printPlan();
    else if (d.csv) csv();
  });

  let dragId = null;
  app.addEventListener('dragstart', (e) => { const c = e.target.closest?.('[data-pick]'); if (!c) return; dragId = c.dataset.pick; e.dataTransfer.effectAllowed = 'move'; try { e.dataTransfer.setData('text/plain', dragId); } catch { /* */ } c.classList.add('drag'); });
  app.addEventListener('dragend', () => { dragId = null; app.querySelectorAll('.rp-col.over,.rp-card.drag').forEach((n) => n.classList.remove('over', 'drag')); });
  app.addEventListener('dragover', (e) => { const col = e.target.closest?.('[data-col]'); if (!col || !dragId) return; e.preventDefault(); app.querySelectorAll('.rp-col.over').forEach((n) => n !== col && n.classList.remove('over')); col.classList.add('over'); });
  app.addEventListener('drop', (e) => { const col = e.target.closest?.('[data-col]'); if (!col || !dragId) return; e.preventDefault(); const p = R.players.find((x) => x.id === dragId); if (p && p.pos !== col.dataset.col) { p.pos = col.dataset.col; if (p.pos2 === p.pos) p.pos2 = ''; touch(); } dragId = null; paint(); });

  function csv() {
    const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = [['Plan', 'Season', 'Position', 'Also plays', 'Player', 'Israeli/Foreigner', 'Status', 'Role', `Salary (${R.cur})`, 'Years', 'Age', 'Current team', 'Agent', 'Notes']];
    for (const [k] of POS) for (const p of R.players.filter((x) => x.pos === k)) rows.push([R.name, R.season, k, p.pos2, p.n, (NAT.find((x) => x[0] === p.nat) || [])[1], (ST.find((x) => x[0] === p.st) || [])[1], p.role, p.sal, p.yrs, p.age, p.team, p.agent, p.note]);
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + rows.map((r) => r.map(q).join(',')).join('\r\n')], { type: 'text/csv' })); a.download = `roster-plan-${(R.name || 'plan').replace(/\W+/g, '-')}.csv`; a.click();
  }
  function printPlan() {
    const T = totals(), w = window.open('', '_blank'); if (!w) { alert('Allow pop-ups for this site to download the PDF.'); return; }
    const crest = new URL('hapoel-crest.png', location.href).href, cur = R.cur || '€';
    const stName = (k) => (ST.find((x) => x[0] === k) || [])[1] || '';
    const STC = { contract: '#1a7f37', option: '#3b6fd8', target: '#f0a500', offer: '#e07b00', signed: '#0a8f6a', youth: '#8a5cd6', leaving: '#9a9a9a' };
    const face = (p, size) => { const ph = photoOf(p); return ph ? `<img class="face" style="width:${size}px;height:${size}px" src="${ph}" alt="">` : `<span class="face ini" style="width:${size}px;height:${size}px;font-size:${Math.round(size / 2.6)}px">${esc(initials(p.n))}</span>`; };
    const pct = T.bud ? Math.min(1, T.sal / T.bud) : 0, over = T.bud && T.sal > T.bud;
    // donut gauge
    const R0 = 52, C = 2 * Math.PI * R0, gauge = `<svg viewBox="0 0 130 130" width="130" height="130"><circle cx="65" cy="65" r="${R0}" fill="none" stroke="#f0e3e5" stroke-width="14"/><circle cx="65" cy="65" r="${R0}" fill="none" stroke="${over ? '#c8102e' : pct > .9 ? '#f0a500' : '#1a7f37'}" stroke-width="14" stroke-linecap="round" stroke-dasharray="${(C * pct).toFixed(1)} ${C.toFixed(1)}" transform="rotate(-90 65 65)"/><text x="65" y="62" text-anchor="middle" font-size="22" font-weight="800" fill="#111">${T.bud ? Math.round(100 * T.sal / T.bud) + '%' : '–'}</text><text x="65" y="82" text-anchor="middle" font-size="10" fill="#777">of budget</text></svg>`;
    // salary by position
    const posSal = POS.map(([k]) => [k, T.byPos[k].reduce((a, p) => a + (+p.sal || 0), 0), T.byPos[k].length]), mx = Math.max(1, ...posSal.map((x) => x[1]));
    const bars = `<svg viewBox="0 0 300 150" width="100%" height="150">${posSal.map(([k, v, n], i) => { const y = 8 + i * 28, wd = Math.max(2, (190 * v) / mx); return `<text x="0" y="${y + 13}" font-size="12" font-weight="800" fill="#c8102e">${k}</text><rect x="30" y="${y}" width="190" height="18" rx="9" fill="#f3f3f5"/><rect x="30" y="${y}" width="${wd.toFixed(1)}" height="18" rx="9" fill="#c8102e"/><text x="228" y="${y + 13}" font-size="11" fill="#333">${v ? money(v, cur) : '–'} · ${n}</text>`; }).join('')}</svg>`;
    // foreigners dots against the limit
    const maxF = +R.maxF || 0, dots = Array.from({ length: Math.max(maxF, T.fr) }, (_, i) => `<i class="dot ${i < T.fr ? (i >= maxF ? 'bad' : 'on') : ''}"></i>`).join('');
    const stCount = ST.map(([k, l]) => [k, l, R.players.filter((p) => p.st === k).length]).filter((x) => x[2]);
    const col = (k, l) => { const L = R.players.filter((p) => p.pos === k).sort((a, b) => (ROLE.indexOf(a.role) + 9) % 9 - (ROLE.indexOf(b.role) + 9) % 9 || (+b.sal || 0) - (+a.sal || 0));
      return `<div class="col"><div class="ch"><b>${k}</b><span>${l}</span><em>${T.byPos[k].length}</em></div>${L.map((p) => `<div class="pc${counts(p) ? '' : ' off'}" style="--c:${STC[p.st] || '#1a7f37'}">${face(p, 40)}<div class="pt"><strong>${esc(p.n || '—')}</strong><span>${p.nat === 'IL' ? '<i class="isr">ISR</i>' : p.nat === 'F' ? '<i class="for">FOR</i>' : ''}${p.role ? esc(p.role) : ''}${p.age ? ' · ' + esc(p.age) : ''}</span><span class="sal">${p.sal ? money(p.sal, cur) : '—'}${p.yrs ? ` <small>× ${esc(p.yrs)}</small>` : ''}</span></div></div>`).join('') || '<div class="empty">Open spot</div>'}</div>`; };
    const rows = POS.flatMap(([k]) => R.players.filter((p) => p.pos === k));
    w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Hapoel Tel Aviv · ${esc(R.name)} · ${esc(R.season)}</title><style>
@page{size:A4 landscape;margin:0}*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{margin:0;font:11px/1.35 Inter,'Helvetica Neue',Arial,sans-serif;color:#111;background:#fff}
.page{width:297mm;height:210mm;padding:11mm 12mm;position:relative;overflow:hidden;page-break-after:always}.page:last-child{page-break-after:auto}
.hd{display:flex;align-items:center;gap:14px;background:linear-gradient(120deg,#d4142f,#9e0b22);color:#fff;border-radius:16px;padding:12px 18px;position:relative;overflow:hidden}
.hd:after{content:'';position:absolute;right:-60px;top:-80px;width:260px;height:260px;border:28px solid rgba(255,255,255,.09);border-radius:50%}
.hd img{width:54px;height:54px;background:#fff;border-radius:50%;padding:4px}.hd h1{margin:0;font-size:28px;letter-spacing:.02em;font-weight:900;line-height:1}.hd p{margin:3px 0 0;opacity:.9;font-size:12px;font-weight:600}
.hd .meta{margin-left:auto;text-align:right;font-size:10px;opacity:.85;z-index:1}
.kp{display:grid;grid-template-columns:1.55fr 1fr 1.25fr 1fr 1.7fr;gap:9px;margin:9px 0}
.k{background:#f6f6f8;border-radius:14px;padding:9px 12px}.k h4{margin:0 0 3px;font-size:8.5px;letter-spacing:.08em;text-transform:uppercase;color:#777}.k b{font-size:24px;font-weight:900;line-height:1}.k b small{font-size:12px;color:#999}
.k.money{display:flex;align-items:center;gap:8px}.k.money svg{width:96px;height:96px;flex:none}.k.money b{color:#c8102e}.k.money p{margin:3px 0 0;color:#555;font-weight:600}
.dots{display:flex;flex-wrap:wrap;gap:4px;margin-top:6px}.dot{width:12px;height:12px;border-radius:50%;background:#e2e2e6}.dot.on{background:#111}.dot.bad{background:#c8102e}
.legend{display:flex;flex-wrap:wrap;gap:4px 10px;margin-top:4px}.legend span{display:flex;align-items:center;gap:4px;font-size:9.5px}.legend i{width:9px;height:9px;border-radius:3px}
.grid{display:grid;grid-template-columns:repeat(5,1fr);gap:8px}
.col{background:#f6f6f8;border-radius:14px;padding:7px;min-height:60px}.ch{display:flex;align-items:center;gap:6px;margin:0 2px 6px}.ch b{background:#c8102e;color:#fff;border-radius:7px;padding:2px 7px;font-size:12px}.ch span{font-size:8.5px;text-transform:uppercase;letter-spacing:.06em;color:#666;font-weight:700}.ch em{margin-left:auto;font-style:normal;background:#fff;border-radius:99px;padding:0 7px;font-weight:700}
.pc{display:flex;gap:7px;align-items:center;background:#fff;border-radius:10px;padding:5px 6px;margin-bottom:5px;border-left:4px solid var(--c);box-shadow:0 1px 2px rgba(0,0,0,.06)}.pc.off{opacity:.5}
.face{border-radius:50%;object-fit:cover;object-position:top;background:#f1e5e7;flex:none;display:inline-flex;align-items:center;justify-content:center;font-weight:800;color:#c8102e}
.pt{display:grid;min-width:0}.pt strong{font-size:10.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.pt span{font-size:8.5px;color:#666}.pt .sal{color:#111;font-weight:800;font-size:10px}.pt small{color:#888;font-weight:600}
.isr,.for{font-style:normal;font-weight:800;border-radius:4px;padding:0 4px;margin-right:4px;font-size:7.5px}.isr{background:#e6efff;color:#1747a6}.for{background:#eee;color:#444}
.empty{border:1.5px dashed #ccc;border-radius:10px;padding:10px;text-align:center;color:#999;font-size:9.5px}
.warn{display:flex;flex-wrap:wrap;gap:5px;margin-top:7px}.warn span{background:#fff0f0;color:#a00d25;border-radius:99px;padding:2px 9px;font-weight:700;font-size:9px}.ok{color:#1a7f37;font-weight:800;margin-top:6px}
.ft{position:absolute;left:12mm;right:12mm;bottom:6mm;display:flex;justify-content:space-between;color:#aaa;font-size:8.5px}
h2{font-size:15px;margin:12px 0 6px;text-transform:uppercase;letter-spacing:.04em}
table{width:100%;border-collapse:collapse}th{background:#111;color:#fff;font-size:8.5px;text-transform:uppercase;letter-spacing:.05em;padding:5px 6px;text-align:left}th:first-child{border-radius:8px 0 0 8px}th:last-child{border-radius:0 8px 8px 0}
td{padding:4px 6px;border-bottom:1px solid #eee;vertical-align:middle;font-size:9.5px}td.n{white-space:nowrap}td .who{display:flex;gap:6px;align-items:center}.stp{border-radius:99px;padding:1px 7px;color:#fff;font-weight:700;font-size:8px;white-space:nowrap}
.page.flow{height:auto;min-height:210mm;overflow:visible}.page.flow .ft{position:static;margin-top:10px}tr{page-break-inside:avoid}thead{display:table-header-group}
.notes{background:#f6f6f8;border-radius:12px;padding:8px 12px;margin-top:8px;white-space:pre-wrap}
</style></head><body>
<section class="page"><div class="hd"><img src="${crest}" alt=""><div><h1>ROSTER PLAN ${esc(R.season || '')}</h1><p>Hapoel Tel Aviv · ${esc(R.name || '')}</p></div><div class="meta">Confidential · staff only<br>${new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}</div></div>
<div class="kp"><div class="k money">${gauge}<div><h4>Salaries</h4><b>${money(T.sal, cur)}</b><p>${T.bud ? `Budget ${money(T.bud, cur)}<br>${T.left >= 0 ? money(T.left, cur) + ' left' : '<span style="color:#c8102e">' + money(-T.left, cur) + ' over</span>'}` : 'No budget set'}</p></div></div>
<div class="k"><h4>Players</h4><b>${T.L.length}<small> / ${esc(R.size || '–')}</small></b><h4 style="margin-top:8px">Average age</h4><b style="font-size:18px">${T.ages.length ? (T.ages.reduce((a, b) => a + b, 0) / T.ages.length).toFixed(1) : '–'}</b></div>
<div class="k"><h4>Foreigners · limit ${maxF || '–'}</h4><b style="${maxF && T.fr > maxF ? 'color:#c8102e' : ''}">${T.fr}</b><div class="dots">${dots}</div><h4 style="margin-top:7px">Israelis${+R.minI ? ' · min ' + esc(R.minI) : ''}</h4><b style="font-size:18px">${T.isr}</b></div>
<div class="k"><h4>Status</h4><div class="legend" style="display:grid">${stCount.map(([k, l, n]) => `<span><i style="background:${STC[k]}"></i>${esc(l)} <b>${n}</b></span>`).join('') || '–'}</div></div>
<div class="k"><h4>Salaries by position</h4>${bars}</div></div>
<div class="grid">${POS.map(([k, l]) => col(k, l)).join('')}</div>
${T.warn.length ? `<div class="warn">${T.warn.map((x) => `<span>⚠ ${esc(x)}</span>`).join('')}</div>` : '<div class="ok">✓ Within the budget and the rules of this plan</div>'}
<div class="ft"><span>HTA LAB · Roster planner</span><span>${R.countTargets ? 'Targets and offers are counted in the budget' : 'Targets and offers are not counted in the budget'} · faded = not counted</span></div></section>
<section class="page flow"><div class="hd"><img src="${crest}" alt=""><div><h1>PLAYERS & CONTRACTS</h1><p>${esc(R.name || '')} · ${esc(R.season || '')}</p></div><div class="meta">Confidential · staff only</div></div>
<table style="margin-top:10px"><thead><tr><th>Pos</th><th>Player</th><th></th><th>Status</th><th>Role</th><th>Salary</th><th>Years</th><th>Age</th><th>Current team</th><th>Agent</th><th>Notes</th></tr></thead><tbody>
${rows.map((p) => `<tr${counts(p) ? '' : ' style="opacity:.55"'}><td class="n"><b>${esc(p.pos)}</b>${p.pos2 ? '/' + esc(p.pos2) : ''}</td><td><div class="who">${face(p, 26)}<b>${esc(p.n)}</b></div></td><td>${p.nat === 'IL' ? '<i class="isr">ISR</i>' : p.nat === 'F' ? '<i class="for">FOR</i>' : ''}</td><td><span class="stp" style="background:${STC[p.st] || '#1a7f37'}">${esc(stName(p.st))}</span></td><td>${esc(p.role || '')}</td><td class="n"><b>${p.sal ? money(p.sal, cur) : ''}</b></td><td>${esc(p.yrs || '')}</td><td>${esc(p.age || '')}</td><td>${esc(p.team || '')}</td><td>${esc(p.agent || '')}</td><td>${esc(p.note || '')}</td></tr>`).join('')}
</tbody></table>${R.notes ? `<h2>Notes</h2><div class="notes">${esc(R.notes)}</div>` : ''}
<div class="ft"><span>HTA LAB · Roster planner</span><span>To save as a file: choose “Save as PDF” in the print window</span></div></section>
</body></html>`);
    w.document.close();
    let done = false; const go = () => { if (done) return; done = true; w.focus(); w.print(); }; const imgs = [...w.document.images].filter((i) => !i.complete);
    if (imgs.length) { let n = imgs.length; const one = () => { if (--n <= 0) go(); }; imgs.forEach((i) => { i.onload = i.onerror = one; }); setTimeout(go, 2500); } else setTimeout(go, 300);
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
