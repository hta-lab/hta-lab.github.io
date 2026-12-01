// HTA LAB — Israeli market: Israelis, naturalised players and Jewish players eligible for Israel, in every league.
// Built from israeli-market.json (media research + official league data). The staff can add players and mark
// Winner League players (that league's data has no nationality); those marks are saved encrypted in the staff store.
(() => {
  const app = document.getElementById('im-app'); if (!app) return;
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const norm = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z\s'-]/g, ' ').replace(/['-]/g, '').split(/\s+/).filter(Boolean).sort().join(' ');
  const nowIso = () => new Date().toISOString();
  const G = [['nba', 'NBA & G League'], ['abroad', 'Pro abroad'], ['il', 'Israeli League'], ['natl', 'Naturalised / Law of Return'], ['ncaa', 'NCAA'], ['jewish', 'Jewish — may be eligible']];
  const STS = { IL: ['Israeli', 'il'], NAT: ['Naturalised', 'nat'], DUAL: ['Dual citizen', 'dual'], JEW: ['Jewish · eligible?', 'jew'], CHK: ['To check', 'chk'] };
  let D = null, S = null, ST = null, F = { g: '', st: '', q: '', sort: 'group', age: '' }, msg = '', showMark = false, mq = '';

  const own = () => Object.values(ST?.imkt || {}).filter((x) => !x.deleted);
  function all() {
    const m = new Map(); for (const p of D.players) m.set(norm(p.n), { ...p });
    for (const o of own()) { const k = norm(o.n), b = m.get(k) || { n: o.n, src: [], site: siteOf(o.n) }; m.set(k, { ...b, ...Object.fromEntries(Object.entries(o).filter(([, v]) => v !== '' && v != null)), staff: 1 }); }
    return [...m.values()];
  }
  const siteOf = (n) => { const k = norm(n); const r = (D.il || []).find((x) => norm(x[0]) === k); return r ? [{ lg: 'il', lgName: 'Winner League', team: r[1], pos: r[2], href: r[3], gp: r[4], pts: r[5] }] : []; };
  const line = (s) => `${s.gp} gp · ${s.pts ?? '–'} pts${s.reb != null ? ' · ' + s.reb + ' reb' : ''}${s.ast != null ? ' · ' + s.ast + ' ast' : ''}${s.min ? ' · ' + s.min + ' min' : ''}`;

  function card(p) {
    const st = STS[p.st] || STS.CHK, s = (p.site || [])[0];
    const nn = (p.notes || []).length;
    return `<article class="im-card st-${st[1]}" data-detail="${esc(p.n)}" tabindex="0"><header><strong>${esc(p.n)}${nn ? ` <span class="im-nn" title="Staff notes">📝${nn}</span>` : ''}</strong><span class="im-st ${st[1]}">${st[0]}</span></header>
<p class="im-team">${esc(p.team || '—')}<span>${esc(p.lg || '')}</span></p>
<p class="im-meta">${[p.pos, p.ht ? p.ht + ' cm' : '', p.born ? 'b. ' + p.born : s?.age ? s.age + ' y' : ''].filter(Boolean).map(esc).join(' · ')}</p>
${(p.site || []).map((x) => `<p class="im-stats"><b>${esc(x.lgName)}</b> ${line(x)}</p>`).join('')}
${p.note ? `<p class="im-note">${esc(p.note)}</p>` : ''}
<footer>${(p.src || []).slice(0, 3).map((u, i) => { let h = ''; try { h = new URL(u).hostname.replace(/^www\./, ''); } catch { /* */ } return `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(h || 'source ' + (i + 1))}</a>`; }).join('')}${p.auto ? '<i>league data</i>' : ''}${p.staff ? '<i>staff</i>' : ''}${ST ? `<button type="button" class="linkish" data-edit="${esc(p.n)}">Edit</button>` : ''}</footer></article>`;
  }
  function paint() {
    const L0 = all(), q = norm(F.q);
    const ageOf = (p) => (p.born ? new Date().getFullYear() - p.born : (p.site || []).find((x) => x.age)?.age ?? null);
    const L = L0.filter((p) => (!F.age || ((a) => a != null && a <= +F.age)(ageOf(p))) && (!F.g || p.g === F.g) && (!F.st || p.st === F.st) && (!q || norm([p.n, p.team, p.lg, p.note, p.pos].join(' ')).includes(q)));
    const cnt = (g) => L0.filter((p) => p.g === g).length;
    const sorters = { group: null, name: (a, b) => a.n.localeCompare(b.n), pts: (a, b) => ((b.site || [])[0]?.pts ?? -1) - ((a.site || [])[0]?.pts ?? -1), young: (a, b) => (b.born || 0) - (a.born || 0) };
    const body = F.sort === 'group' ? G.map(([g, l]) => { const x = L.filter((p) => p.g === g).sort((a, b) => a.n.localeCompare(b.n)); return x.length ? `<h2 class="im-h">${esc(l)} <small>${x.length}</small></h2><div class="im-grid">${x.map(card).join('')}</div>` : ''; }).join('')
      : `<div class="im-grid">${L.slice().sort(sorters[F.sort]).map(card).join('')}</div>`;
    app.innerHTML = `<div class="im-kpis">${G.map(([g, l]) => `<button type="button" class="im-kpi${F.g === g ? ' on' : ''}" data-g="${g}"><b>${cnt(g)}</b><span>${esc(l)}</span></button>`).join('')}</div>
<div class="im-bar"><input type="search" data-f="q" placeholder="Search name, team, league…" value="${esc(F.q)}">
<select data-f="st"><option value="">Every status</option>${Object.entries(STS).map(([k, [l]]) => `<option value="${k}"${F.st === k ? ' selected' : ''}>${l}</option>`).join('')}</select>
<select data-f="age"><option value="">Any age</option><option value="21"${F.age === '21' ? ' selected' : ''}>Under 21 (youth watch)</option><option value="23"${F.age === '23' ? ' selected' : ''}>23 and under</option><option value="26"${F.age === '26' ? ' selected' : ''}>26 and under</option></select><select data-f="sort">${[['group', 'Group by market'], ['pts', 'Most points'], ['young', 'Youngest first'], ['name', 'A–Z']].map(([k, l]) => `<option value="${k}"${F.sort === k ? ' selected' : ''}>${l}</option>`).join('')}</select>
<span class="muted small">${L.length} of ${L0.length}</span>
${ST ? '<button type="button" class="btn small" data-add="1">＋ Add a player</button><button type="button" class="btn ghost small" data-mark="1">Mark Winner League players</button>' : '<span class="muted small">Unlock (Scouting) to add players and notes.</span>'}
${msg ? `<span class="im-msg">${esc(msg)}</span>` : ''}</div>
${showMark ? markPanel() : ''}${edit ? editor() : ''}${detail ? detailHtml() : ''}
${body || '<p class="muted">No players match.</p>'}
<p class="muted small im-foot">${esc(D.note || '')} Research updated ${esc(D.updated || '')}. Check a player’s status before acting on it.</p>`;
    const a = document.activeElement; void a;
  }
  // ---- staff: add / edit / mark ----
  let edit = null;
  function editor() {
    const p = edit;
    return `<div class="im-edit"><h3>${p._new ? 'Add a player' : esc(p.n)}</h3><div class="im-ef">
<label>Name <input data-e="n" value="${esc(p.n)}"${p._new ? '' : ' readonly'}></label><label>Market <select data-e="g">${G.map(([g, l]) => `<option value="${g}"${p.g === g ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
<label>Status <select data-e="st">${Object.entries(STS).map(([k, [l]]) => `<option value="${k}"${p.st === k ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
<label>Team <input data-e="team" value="${esc(p.team)}"></label><label>League <input data-e="lg" value="${esc(p.lg)}"></label><label>Position <input data-e="pos" value="${esc(p.pos)}"></label>
<label>Height (cm) <input type="number" data-e="ht" value="${esc(p.ht)}"></label><label>Born (year) <input type="number" data-e="born" value="${esc(p.born)}"></label>
<label class="w">Notes <textarea rows="2" data-e="note">${esc(p.note)}</textarea></label></div>
<div class="im-eb"><button type="button" class="btn" data-esave="1">Save</button><button type="button" class="btn ghost" data-ecancel="1">Cancel</button>${p.staff && !p._new ? '<button type="button" class="btn ghost" data-edel="1">Remove my changes</button>' : ''}</div></div>`;
  }
  function markPanel() {
    const have = new Set(all().map((p) => norm(p.n))), q = norm(mq);
    const L = (D.il || []).filter((r) => !q || norm(r[0] + ' ' + r[1]).includes(q)).slice(0, 120);
    return `<div class="im-mark"><div class="im-mh"><h3>Mark Winner League players</h3><input type="search" data-mq="1" placeholder="Name or team…" value="${esc(mq)}"><button type="button" class="btn ghost small" data-mark="1">Close</button></div>
<p class="muted small">The Winner League’s data has no nationality. Mark the Israelis and naturalised players once — they then appear on this page for the whole staff.</p>
<div class="im-mlist">${L.map((r) => { const on = have.has(norm(r[0])); return `<div class="im-mrow${on ? ' on' : ''}"><span><b>${esc(r[0])}</b> <span class="muted">${esc(r[1])} · ${esc(r[2] || '')}</span></span>${on ? '<span class="muted small">on the list</span>' : `<span><button type="button" class="pp-mini" data-quick="${esc(r[0])}" data-st="IL">🇮🇱 Israeli</button><button type="button" class="pp-mini" data-quick="${esc(r[0])}" data-st="NAT">Naturalised</button></span>`}</div>`; }).join('')}</div></div>`;
  }

  // ---------- one player: all his numbers, the research, and the staff's notes ----------
  let detail = null, noteDraft = '';
  function detailHtml() {
    const p = all().find((x) => x.n === detail); if (!p) return '';
    const st = STS[p.st] || STS.CHK, S0 = p.site || [];
    return `<div class="im-modal" data-close="1"><div class="im-dlg" role="dialog" aria-label="${esc(p.n)}">
<header class="im-dh st-${st[1]}"><div><h2>${esc(p.n)}</h2><p>${esc(p.team || '—')} · ${esc(p.lg || '')}</p><p class="im-meta">${[p.pos, p.ht ? p.ht + ' cm' : '', p.born ? 'born ' + p.born : S0.find((x) => x.age) ? S0.find((x) => x.age).age + ' years' : ''].filter(Boolean).map(esc).join(' · ')}</p></div><span class="im-st ${st[1]}">${st[0]}</span><button type="button" class="im-x" data-close="1" aria-label="Close">×</button></header>
<h3>This season</h3>${S0.length ? `<div class="scroll"><table class="rtab"><thead><tr><th>Competition</th><th>Team</th><th class="num">G</th><th class="num">Min</th><th class="num">Pts</th><th class="num">Reb</th><th class="num">Ast</th><th class="num">PIR</th><th></th></tr></thead><tbody>${S0.map((x) => `<tr><td>${esc(x.lgName)}</td><td>${esc(x.team || '')}</td><td class="num">${x.gp}</td><td class="num">${x.min ?? '–'}</td><td class="num"><strong>${x.pts ?? '–'}</strong></td><td class="num">${x.reb ?? '–'}</td><td class="num">${x.ast ?? '–'}</td><td class="num">${x.pir ?? '–'}</td><td>${x.href ? `<a href="${esc(x.href)}">Full page →</a>` : ''}</td></tr>`).join('')}</tbody></table></div>`
  : `<p class="muted">${p.g === 'ncaa' ? 'College stats are not in our data.' : p.g === 'nba' ? 'NBA / G League stats are not in our data.' : 'No numbers for him in the leagues we follow this season.'}${(p.src || []).length ? ' See the sources below.' : ''}</p>`}
${p.note ? `<h3>Research</h3><p>${esc(p.note)}</p>` : ''}${(p.src || []).length ? `<p class="im-src">${p.src.map((u) => { let h = u; try { h = new URL(u).hostname.replace(/^www\./, ''); } catch { /* */ } return `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(h)} ↗</a>`; }).join(' ')}</p>` : ''}
<h3>Staff notes</h3>${ST ? `<div class="im-notes">${(p.notes || []).slice().reverse().map((n, i) => `<div class="im-note1"><span>${esc(n.at ? new Date(n.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '')}${n.by ? ' · ' + esc(n.by) : ''}</span><p>${esc(n.t)}</p><button type="button" class="linkish" data-rmnote="${(p.notes.length - 1 - i)}">delete</button></div>`).join('') || '<p class="muted">No notes yet.</p>'}</div>
<textarea id="im-nt" rows="3" placeholder="What did you see? Fit for us, contract, agent, Israeli status…">${esc(noteDraft)}</textarea><div class="im-eb"><button type="button" class="btn" data-addnote="1">Add note</button><button type="button" class="btn ghost" data-edit="${esc(p.n)}">Edit status / team</button></div>` : '<p class="muted">Unlock (Scouting page) to add notes.</p>'}
</div></div>`;
  }
  function addNote(text) {
    const p = all().find((x) => x.n === detail); if (!p || !text.trim()) return;
    const BY = (() => { try { return localStorage.getItem('hta-scout-initials') || ''; } catch { return ''; } })();
    const base = ST.imkt?.[norm(p.n)] || { n: p.n }; const rec = { ...base, n: base.n || p.n, notes: [...(base.notes || []), { t: text.trim(), by: BY, at: nowIso() }] };
    noteDraft = ''; saveOwn(rec, 'Israeli market note: ' + p.n);
  }
  async function saveOwn(rec, m) {
    msg = 'Saving…'; paint();
    try { ST = await S.save((pl) => { pl.imkt ||= {}; pl.imkt[norm(rec.n)] = { ...rec, updatedAt: nowIso() }; }, m); msg = '✓ Saved for the whole staff'; } catch (e) { msg = 'Not saved: ' + e.message; }
    paint();
  }
  app.addEventListener('input', (e) => { if (e.target.id === 'im-nt') { noteDraft = e.target.value; return; } const d = e.target.dataset; if (d.f === 'q') { F.q = e.target.value; paint(); const n = app.querySelector('[data-f="q"]'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); } else if (d.mq) { mq = e.target.value; paint(); const n = app.querySelector('[data-mq]'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); } else if (d.e && edit) edit[d.e] = e.target.value; });
  app.addEventListener('change', (e) => { const d = e.target.dataset; if (d.f && d.f !== 'q') { F[d.f] = e.target.value; paint(); } else if (d.e && edit) edit[d.e] = e.target.value; });
  app.addEventListener('click', (e) => {
    if (e.target.dataset?.close && e.target.closest('.im-dlg') === null || e.target.closest('.im-x')) { detail = null; paint(); return; }
    const card = e.target.closest('[data-detail]'); if (card && !e.target.closest('a, button')) { detail = card.dataset.detail; noteDraft = ''; paint(); return; }
    const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
    if (d.addnote) { addNote(app.querySelector('#im-nt')?.value || ''); return; }
    if (d.rmnote) { const p = all().find((x) => x.n === detail), base = ST.imkt?.[norm(p.n)]; if (!base) return; const rec = { ...base, notes: base.notes.filter((_, i) => i !== +d.rmnote) }; saveOwn(rec, 'Israeli market note'); return; }
    if (d.edit) detail = null;
    if (d.g) { F.g = F.g === d.g ? '' : d.g; paint(); }
    else if (d.add) { edit = { _new: 1, n: '', g: 'il', st: 'IL', team: '', lg: '', pos: '', note: '' }; paint(); }
    else if (d.edit) { const p = all().find((x) => x.n === d.edit); edit = { n: p.n, g: p.g, st: p.st, team: p.team, lg: p.lg, pos: p.pos, ht: p.ht, born: p.born, note: p.note, staff: p.staff }; paint(); }
    else if (d.ecancel) { edit = null; paint(); }
    else if (d.esave) { if (!edit.n.trim()) return; const r = { ...edit }; delete r._new; delete r.staff; r.n = r.n.trim(); edit = null; saveOwn(r, 'Israeli market: ' + r.n); }
    else if (d.edel) { const n = edit.n; edit = null; msg = 'Saving…'; S.save((pl) => { pl.imkt ||= {}; pl.imkt[norm(n)] = { n, deleted: true, updatedAt: nowIso() }; }, 'Israeli market').then((x) => { ST = x; msg = '✓ Saved'; paint(); }, (er) => { msg = 'Not saved: ' + er.message; paint(); }); }
    else if (d.mark) { showMark = !showMark; paint(); }
    else if (d.quick) { const r = (D.il || []).find((x) => x[0] === d.quick); saveOwn({ n: d.quick, g: d.st === 'NAT' ? 'natl' : 'il', st: d.st, team: r?.[1] || '', lg: 'Winner League', pos: r?.[2] || '' }, 'Israeli market: ' + d.quick); }
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && detail) { detail = null; paint(); } });
  async function boot() {
    try { D = await (await fetch('israeli-market.json', { cache: 'no-store' })).json(); } catch { app.textContent = 'Could not load the list.'; return; }
    if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname) && new URLSearchParams(location.search).has('demo')) { const mem = {}; window.HTAStaff = { ready: async () => mem, save: async (fn) => { fn(mem); return mem; }, canSave: () => true }; }
    S = window.HTAStaff; ST = S ? await S.ready() : null;
    paint();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
