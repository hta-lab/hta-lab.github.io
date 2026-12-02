// HTA LAB — Free agency (summer 2027): EuroLeague players on expiring deals and NBA players with an average salary of
// $12M or less. Built from free-agents.json. The staff can track players, set a status and priority, write dated notes
// and add players from any league; all of that is saved encrypted in the staff store (record type "fa").
(() => {
  const app = document.getElementById('fa-app'); if (!app) return;
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const norm = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z\s]/g, ' ').split(/\s+/).filter(Boolean).sort().join(' ');
  const nowIso = () => new Date().toISOString();
  const money = (v) => (v ? '$' + (v >= 1e6 ? (v / 1e6).toFixed(v % 1e6 ? 1 : 0) + 'M' : Math.round(v / 1e3) + 'K') : '—');
  const STATUS = [['watch', 'Watching'], ['interest', 'Interested'], ['contact', 'Contacted agent'], ['nego', 'Negotiating'], ['no', 'Not for us']];
  const PRI = [['', '—'], ['A', 'A · top'], ['B', 'B'], ['C', 'C']];
  const posGroup = (p) => { const s = String(p || '').toUpperCase(); return /^C|CENTER|\/C/.test(s) ? 'C' : /F/.test(s) ? 'F' : 'G'; };
  let D = null, S = null, ST = null, msg = '', detail = null, noteDraft = '', adding = null, undo = null, showHidden = false, picker = false, pq = '';
  let F = { tab: 'el', q: '', pos: '', grp: '', type: '', sort: 'default', max: '12' };

  const key = (lg, n) => lg + ':' + norm(n);
  const rec = (lg, n) => ST?.fa?.[key(lg, n)] || null;
  const manual = () => Object.values(ST?.fa || {}).filter((x) => x && !x.deleted && x.manual);
  const hid = (x) => !!rec(x.lg, x.n)?.hidden;
  const vis = (x) => showHidden || !hid(x);
  const poolRow = (n) => (D.pool || []).find((r) => norm(r[0]) === norm(n));
  const enrich = (x) => { const r = x.site ? (D.pool || []).find((p) => p[0] === x.n && p[1] === x.site) || poolRow(x.n) : poolRow(x.n); if (!r) return x; return { ...x, cur: r[2] + (r[1] === 'Winner League' ? ' (Winner League)' : ''), pos: x.pos || r[3], age: r[4], href: r[5], s: r[6] ? [r[6], r[7], r[8], r[9], r[10], r[11]] : null }; };
  function elList() { return [...D.el.map((x) => ({ ...x, lg: 'el' })), ...manual().filter((x) => x.lg !== 'nba').map((x) => enrich({ ...x, lg: x.lg || 'other' }))]; }
  function pickerHtml() {
    const on = new Set(elList().map((x) => norm(x.n))), q = norm(pq);
    const L = q.length < 2 ? [] : (D.pool || []).filter((r) => norm([r[0], r[2]].join(' ')).includes(q) || norm(r[0]).split(' ').some((w) => w.startsWith(q))).slice(0, 40);
    return `<div class="im-mark fa-pick"><div class="im-mh"><h3>Add a player from the site</h3><input type="search" data-pq="1" placeholder="Type a name or a team — EuroLeague and Winner League…" value="${esc(pq)}"><button type="button" class="btn ghost small" data-picker="1">Close</button></div>
<p class="muted small">Every player we have numbers for. He joins the EuroLeague list with his stats, saved for the whole staff — then track him, set a status and write notes like the others.</p>
<div class="im-mlist">${q.length < 2 ? '<p class="muted small">Start typing…</p>' : L.map((r) => { const has = on.has(norm(r[0])); return `<div class="im-mrow${has ? ' on' : ''}"><span><b>${esc(r[0])}</b> <span class="muted">${esc(r[2])} · ${esc(r[1])}${r[3] ? ' · ' + esc(r[3]) : ''}${r[6] ? ` · ${r[8] ?? '–'} pts · ${r[11] ?? '–'} PIR` : ''}</span></span>${has ? '<span class="muted small">on the list</span>' : `<span><button type="button" class="pp-mini" data-pick="${esc(r[0])}|${esc(r[1])}" data-until="2027">＋ Add</button></span>`}</div>`; }).join('') || '<p class="muted small">No player found.</p>'}</div></div>`;
  }
  function nbaList() { return [...D.nba.map((x) => ({ ...x, lg: 'nba' })), ...manual().filter((x) => x.lg === 'nba')]; }
  const grpOf = (x) => (x.lg !== 'el' ? 'manual' : x.chk || x.moved ? 'moved' : x.gone ? 'gone' : /hapoel tel aviv|hapoel ibi/i.test(x.cur || x.team) ? 'ours' : 'exp');
  const GRP = { exp: 'Expiring 2027', ours: 'Our own — expiring', moved: 'Moved this summer — check', gone: 'Not in this season’s data', manual: 'Added by the staff' };
  const typeOf = (t) => (/two-way/i.test(t) ? 'TW' : /^club/i.test(t) ? 'CLUB' : /^player/i.test(t) ? 'PLAYER' : /^rfa/i.test(t) ? 'RFA' : 'UFA');
  const TYPES = { UFA: 'Unrestricted', RFA: 'Restricted', PLAYER: 'Player option', CLUB: 'Club option', TW: 'Two-way' };

  function star(x) {
    const r = rec(x.lg, x.n), on = r?.track;
    return ST ? `<button type="button" class="fa-star${on ? ' on' : ''}" data-track="${esc(x.lg)}|${esc(x.n)}" title="${on ? 'Stop tracking' : 'Track'}" aria-pressed="${on ? 'true' : 'false'}">${on ? '★' : '☆'}</button>` : '';
  }
  function del(x) { return ST ? (hid(x) ? `<button type="button" class="fa-del fa-res" data-unhide="${esc(x.lg)}|${esc(x.n)}" title="Put him back on the list">↩</button>` : `<button type="button" class="fa-del" data-hide="${esc(x.lg)}|${esc(x.n)}" title="Remove from the list" aria-label="Remove ${esc(x.n)}">✕</button>`) : ''; }
  function badge(x) { const r = rec(x.lg, x.n); if (!r) return ''; const st = STATUS.find((s) => s[0] === r.status); return `${r.pri ? `<span class="fa-pri p${esc(r.pri)}">${esc(r.pri)}</span>` : ''}${st && r.track ? `<span class="fa-sts s-${st[0]}">${st[1]}</span>` : ''}${(r.notes || []).length ? `<span class="fa-nn">📝${r.notes.length}</span>` : ''}`; }

  function elRows(L) {
    return `<div class="scroll"><table class="rtab fa-tab"><thead><tr><th></th><th>Player</th><th>Pos</th><th class="num">Age</th><th>Team now</th><th class="num">G</th><th class="num">Min</th><th class="num">Pts</th><th class="num">Reb</th><th class="num">Ast</th><th class="num">PIR</th><th>Contract</th><th></th></tr></thead><tbody>
${L.map((x) => { const s = x.s || []; const g = grpOf(x); return `<tr data-detail="${esc(x.lg)}|${esc(x.n)}" class="g-${g}${hid(x) ? ' fa-hid' : ''}"><td>${star(x)}</td><td><strong>${esc(x.n)}</strong> ${badge(x)}</td><td>${esc(x.pos || '')}</td><td class="num">${x.age ?? (x.born ? new Date().getFullYear() - x.born : '')}</td><td>${esc(x.cur || x.team || '')}${x.cur && x.team && g === 'moved' ? `<br><span class="muted small">was ${esc(x.team)}</span>` : ''}</td><td class="num">${s[0] ?? ''}</td><td class="num">${s[1] ?? ''}</td><td class="num"><strong>${s[2] ?? ''}</strong></td><td class="num">${s[3] ?? ''}</td><td class="num">${s[4] ?? ''}</td><td class="num">${s[5] ?? ''}</td><td><span class="fa-g fa-${g}">${x.lg === 'el' ? (x.how === '1yr' ? 'One-year 2026-27' : g === 'moved' ? 'Check' : g === 'gone' ? 'Check' : 'Until 2027') : esc(rec(x.lg, x.n)?.until || x.until || 'Contract: ?')}</span></td><td>${del(x)}</td></tr>`; }).join('')}
</tbody></table></div>`;
  }
  function nbaRows(L) {
    return `<div class="fa-names">${L.map((x) => { const t = typeOf(x.type || ''); return `<div class="fa-name${hid(x) ? ' fa-hid' : ''}" data-detail="nba|${esc(x.n)}">${star(x)}<span class="fa-nm"><strong>${esc(x.n)}</strong> ${badge(x)}</span><span class="fa-pos">${esc(x.pos || '')}</span><span class="fa-t t-${t}" title="${esc(x.type || '')}">${TYPES[t]}</span><span class="fa-aav" title="Average salary per year (Spotrac)">${x.manual && !x.aav ? '' : money(x.aav)}</span>${del(x)}</div>`; }).join('')}</div>`;
  }

  function filtered() {
    const q = norm(F.q);
    const match = (x) => (!q || norm([x.n, x.team, x.cur, x.pos].join(' ')).includes(q)) && (!F.pos || posGroup(x.pos) === F.pos);
    if (F.tab === 'el') {
      let L = elList().filter((x) => vis(x) && match(x) && (!F.grp || grpOf(x) === F.grp));
      const so = { default: null, pts: (a, b) => ((b.s || [])[2] ?? -1) - ((a.s || [])[2] ?? -1), pir: (a, b) => ((b.s || [])[5] ?? -99) - ((a.s || [])[5] ?? -99), young: (a, b) => (a.age ?? 99) - (b.age ?? 99), name: (a, b) => a.n.localeCompare(b.n) }[F.sort];
      if (so) L = L.slice().sort(so);
      return L;
    }
    if (F.tab === 'nba') {
      let L = nbaList().filter((x) => vis(x) && match(x) && (!F.type || typeOf(x.type || '') === F.type) && (!F.max || !x.aav || x.aav <= +F.max * 1e6));
      const so = { default: null, young: (a, b) => (a.age ?? 99) - (b.age ?? 99), name: (a, b) => a.n.localeCompare(b.n), aav: (a, b) => (b.aav || 0) - (a.aav || 0) }[F.sort];
      if (so) L = L.slice().sort(so);
      return L;
    }
    // board: everything tracked, both markets
    const all = [...elList(), ...nbaList()].filter((x) => rec(x.lg, x.n)?.track && !hid(x) && match(x));
    const pr = { A: 0, B: 1, C: 2, '': 3 };
    return all.sort((a, b) => (pr[rec(a.lg, a.n)?.pri || ''] - pr[rec(b.lg, b.n)?.pri || '']) || a.n.localeCompare(b.n));
  }

  function board(L) {
    if (!ST) return '<p class="muted">Unlock (Scouting page) to track players.</p>';
    if (!L.length) return '<div class="fa-empty"><p><strong>No one tracked yet.</strong></p><p class="muted">Press ☆ next to any player in the EuroLeague or NBA list — he lands here with his status, priority and notes, shared with the whole staff.</p></div>';
    return `<div class="fa-board">${STATUS.map(([k, l]) => { const c = L.filter((x) => (rec(x.lg, x.n)?.status || 'watch') === k); return `<section class="fa-col s-${k}"><h3>${l} <small>${c.length}</small></h3>${c.map((x) => { const r = rec(x.lg, x.n), s = x.s || []; return `<article class="fa-card" data-detail="${esc(x.lg)}|${esc(x.n)}" tabindex="0"><header><strong>${esc(x.n)}</strong>${r.pri ? `<span class="fa-pri p${esc(r.pri)}">${esc(r.pri)}</span>` : ''}</header><p>${x.lg === 'nba' ? 'NBA' : esc(x.cur || x.team || '')} · ${esc(x.pos || '')}${x.lg === 'nba' ? ' · ' + money(x.aav) : s[2] != null ? ` · ${s[2]} pts · ${s[5]} PIR` : ''}</p>${(r.notes || []).length ? `<p class="fa-last">“${esc(r.notes[r.notes.length - 1].t.slice(0, 90))}${r.notes[r.notes.length - 1].t.length > 90 ? '…' : ''}”</p>` : ''}</article>`; }).join('') || '<p class="muted small">—</p>'}</section>`; }).join('')}</div>`;
  }

  function paint() {
    const L = filtered(), tracked = Object.values(ST?.fa || {}).filter((x) => x && !x.deleted && x.track && !x.hidden).length;
    const elAll = elList();
    const tabs = [['el', 'EuroLeague', elAll.filter((x) => !hid(x) && ['exp', 'ours'].includes(grpOf(x))).length], ['nba', 'NBA · ≤ $12M', nbaList().filter((x) => !hid(x)).length], ['board', '★ Our board', tracked]];
    const nHid = Object.values(ST?.fa || {}).filter((x) => x && !x.deleted && x.hidden && (F.tab === 'board' || (F.tab === 'nba') === (x.lg === 'nba'))).length;
    app.innerHTML = `<div class="fa-top"><div class="fa-tabs" role="tablist">${tabs.map(([k, l, n]) => `<button type="button" role="tab" aria-selected="${F.tab === k}" class="${F.tab === k ? 'on' : ''}" data-tab="${k}">${l}<b>${n}</b></button>`).join('')}</div>
${ST && F.tab !== 'nba' ? '<button type="button" class="btn small" data-picker="1">＋ Add from the site</button>' : ''}${ST ? '<button type="button" class="btn ghost small" data-addp="1">＋ Add manually</button>' : ''}<button type="button" class="btn ghost small" data-csv="1">CSV</button><button type="button" class="btn ghost small" data-print="1">Print</button></div>
<div class="im-bar fa-bar"><input type="search" data-f="q" placeholder="Search name, team…" value="${esc(F.q)}">
<select data-f="pos"><option value="">Every position</option>${[['G', 'Guards'], ['F', 'Forwards'], ['C', 'Centers']].map(([k, l]) => `<option value="${k}"${F.pos === k ? ' selected' : ''}>${l}</option>`).join('')}</select>
${F.tab === 'el' ? `<select data-f="grp"><option value="">Every group</option>${Object.entries(GRP).map(([k, l]) => `<option value="${k}"${F.grp === k ? ' selected' : ''}>${l}</option>`).join('')}</select><select data-f="sort">${[['default', 'Group order'], ['pts', 'Most points'], ['pir', 'Best PIR'], ['young', 'Youngest'], ['name', 'A–Z']].map(([k, l]) => `<option value="${k}"${F.sort === k ? ' selected' : ''}>${l}</option>`).join('')}</select>` : ''}
${F.tab === 'nba' ? `<select data-f="type"><option value="">Every contract type</option>${Object.entries(TYPES).map(([k, l]) => `<option value="${k}"${F.type === k ? ' selected' : ''}>${l}</option>`).join('')}</select><select data-f="max">${[['12', 'Up to $12M'], ['8', 'Up to $8M'], ['5', 'Up to $5M'], ['3', 'Up to $3M']].map(([k, l]) => `<option value="${k}"${F.max === k ? ' selected' : ''}>${l}</option>`).join('')}</select><select data-f="sort">${[['default', 'Highest salary first'], ['young', 'Youngest'], ['name', 'A–Z']].map(([k, l]) => `<option value="${k}"${F.sort === k ? ' selected' : ''}>${l}</option>`).join('')}</select>` : ''}
<span class="muted small">${L.length} players</span>${!ST ? '<span class="muted small">Unlock (Scouting) to track players and write notes.</span>' : ''}${ST && nHid && F.tab !== 'board' ? `<button type="button" class="btn ghost small" data-showhid="1">${showHidden ? 'Hide removed' : `Show removed (${nHid})`}</button>` : ''}${msg ? `<span class="im-msg">${esc(msg)}</span>` : ''}${undo ? `<button type="button" class="linkish" data-undo="1">Undo</button>` : ''}</div>
${picker && F.tab !== 'nba' ? pickerHtml() : ''}${adding ? addForm() : ''}
${F.tab === 'el' ? (F.sort === 'default' && !F.grp ? Object.entries(GRP).map(([g, l]) => { const x = L.filter((p) => grpOf(p) === g); return x.length ? `<h2 class="im-h">${esc(l)} <small>${x.length}</small></h2>${g === 'moved' ? '<p class="muted small">They were listed until 2027 but changed club this summer — the new deal may run longer. Check before tracking.</p>' : g === 'gone' ? '<p class="muted small">Listed until 2027 in May, but not in this season’s EuroLeague or Winner League numbers: injured, left the league or released. Check.</p>' : ''}${elRows(x)}` : ''; }).join('') : elRows(L)) : F.tab === 'nba' ? nbaRows(L) : board(L)}
<p class="muted small fa-foot">${esc(F.tab === 'nba' ? D.nba_note : F.tab === 'el' ? D.el_note : 'Tracked players, status, priority and notes are encrypted with the team password and shared with the staff.')} Updated ${esc(D.updated)}.<br>Sources: ${D.sources.map(([l, u]) => `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(l)}</a>`).join(' · ')}</p>
${detail ? detailHtml() : ''}`;
  }

  function addForm() {
    const a = adding;
    return `<div class="im-edit"><h3>Add a player</h3><p class="muted small">Any league — EuroCup, ACB, NBA, G League… He is saved for the whole staff and you can track him like the others.</p><div class="im-ef">
<label>Name <input data-a="n" value="${esc(a.n)}"></label><label>Market <select data-a="lg"><option value="other"${a.lg !== 'nba' ? ' selected' : ''}>Europe / other</option><option value="nba"${a.lg === 'nba' ? ' selected' : ''}>NBA</option></select></label>
<label>Team <input data-a="team" value="${esc(a.team)}"></label><label>Position <input data-a="pos" value="${esc(a.pos)}" placeholder="PG, SF, C…"></label>
<label>Born (year) <input type="number" data-a="born" value="${esc(a.born)}"></label><label>Contract ends <input data-a="until" value="${esc(a.until)}" placeholder="June 2027, 2027 +1…"></label>
<label>Salary / year ($) <input type="number" data-a="aav" value="${esc(a.aav)}"></label></div>
<div class="im-eb"><button type="button" class="btn" data-asave="1">Save</button><button type="button" class="btn ghost" data-acancel="1">Cancel</button></div></div>`;
  }

  function find(lg, n) { return (lg === 'nba' ? nbaList() : elList()).find((x) => x.n === n && (x.lg === lg)); }
  function detailHtml() {
    const [lg, n] = detail, x = find(lg, n); if (!x) return '';
    const r = rec(lg, n) || {}, s = x.s;
    return `<div class="im-modal" data-close="1"><div class="im-dlg" role="dialog" aria-label="${esc(x.n)}">
<header class="im-dh fa-dh"><div><h2>${esc(x.n)}</h2><p>${lg === 'nba' ? 'NBA' : esc(x.cur || x.team || '')} · ${esc(x.pos || '')}${x.age ? ' · ' + x.age + ' years' : x.born ? ' · born ' + x.born : ''}${x.ht ? ' · ' + x.ht + ' cm' : ''}${x.country ? ' · ' + esc(x.country) : ''}</p></div><button type="button" class="im-x" data-close="1" aria-label="Close">×</button></header>
${lg === 'nba' ? `<p><strong>${esc(x.type || '')}</strong> · average salary ${money(x.aav)} a year (Spotrac).</p>` : `<p>${esc(x.note || '')}${x.until ? ' Contract ends: ' + esc(x.until) + '.' : ''}</p>${s ? `<div class="scroll"><table class="rtab"><thead><tr><th>This season</th><th class="num">G</th><th class="num">Min</th><th class="num">Pts</th><th class="num">Reb</th><th class="num">Ast</th><th class="num">PIR</th><th></th></tr></thead><tbody><tr><td>EuroLeague</td><td class="num">${s[0]}</td><td class="num">${s[1] ?? '–'}</td><td class="num"><strong>${s[2] ?? '–'}</strong></td><td class="num">${s[3] ?? '–'}</td><td class="num">${s[4] ?? '–'}</td><td class="num">${s[5] ?? '–'}</td><td>${x.href ? `<a href="${esc(x.href)}">Full page →</a>` : ''}</td></tr></tbody></table></div>` : x.href ? `<p><a href="${esc(x.href)}">His page on the site →</a></p>` : ''}`}
${(x.src || []).length ? `<p class="im-src">${x.src.map((u) => { let h = u; try { h = new URL(u).hostname.replace(/^www\./, ''); } catch { /* */ } return `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(h)} ↗</a>`; }).join(' ')}</p>` : ''}
${ST ? `<h3>Our board</h3><div class="fa-ctl"><label class="fa-tk"><input type="checkbox" data-dtrack="1"${r.track ? ' checked' : ''}> Track him</label>
<label>Status <select data-dset="status">${STATUS.map(([k, l]) => `<option value="${k}"${(r.status || 'watch') === k ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
<label>Priority <select data-dset="pri">${PRI.map(([k, l]) => `<option value="${k}"${(r.pri || '') === k ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
<label>Agent <input data-dset="agent" value="${esc(r.agent || '')}" placeholder="Name / agency"></label>
<label>Contract ends <input data-dset="until" value="${esc(r.until || '')}" placeholder="June 2027, 2027 +1…"></label>
<label>Asking price <input data-dset="ask" value="${esc(r.ask || '')}" placeholder="e.g. €600K net"></label></div>
<h3>Staff notes</h3><div class="im-notes">${(r.notes || []).slice().reverse().map((nt, i) => `<div class="im-note1"><span>${esc(nt.at ? new Date(nt.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '')}${nt.by ? ' · ' + esc(nt.by) : ''}</span><p>${esc(nt.t)}</p><button type="button" class="linkish" data-rmnote="${(r.notes.length - 1 - i)}">delete</button></div>`).join('') || '<p class="muted">No notes yet.</p>'}</div>
<textarea id="fa-nt" rows="3" placeholder="Fit for us, role, agent talk, medical, price…">${esc(noteDraft)}</textarea><div class="im-eb"><button type="button" class="btn" data-addnote="1">Add note</button>${x.manual ? '<button type="button" class="btn ghost" data-delman="1">Delete this player</button>' : hid(x) ? `<button type="button" class="btn ghost" data-unhide="${esc(lg)}|${esc(n)}">Put him back on the list</button>` : `<button type="button" class="btn ghost" data-hide="${esc(lg)}|${esc(n)}">Remove from the list</button>`}</div>` : '<p class="muted">Unlock (Scouting page) to track him and add notes.</p>'}
</div></div>`;
  }

  async function put(lg, n, fn, label) {
    msg = 'Saving…'; paint();
    try {
      ST = await S.save((pl) => { pl.fa ||= {}; const k = key(lg, n), b = pl.fa[k] && !pl.fa[k].deleted ? pl.fa[k] : { n, lg }; const o = fn({ ...b }); pl.fa[k] = { ...o, updatedAt: nowIso() }; }, label || 'Free agency: ' + n);
      msg = '✓ Saved for the whole staff'; paint(); return true;
    } catch (e) { msg = 'Not saved: ' + e.message; paint(); return false; }
  }

  function csv() {
    const L = filtered(), rows = [['Player', 'Market', 'Team', 'Pos', 'Age', 'Contract', 'AAV', 'Pts', 'PIR', 'Tracked', 'Status', 'Priority', 'Agent', 'Asking', 'Last note']];
    for (const x of L) { const r = rec(x.lg, x.n) || {}; rows.push([x.n, x.lg === 'nba' ? 'NBA' : 'Europe', x.cur || x.team || '', x.pos || '', x.age ?? '', x.type || (x.how === '1yr' ? 'One-year 2026-27' : x.until || 'Until 2027'), x.aav || '', (x.s || [])[2] ?? '', (x.s || [])[5] ?? '', r.track ? 'yes' : '', (STATUS.find((s) => s[0] === r.status) || ['', r.track ? 'Watching' : ''])[1], r.pri || '', r.agent || '', r.ask || '', (r.notes || []).slice(-1)[0]?.t || '']); }
    const b = new Blob(['﻿' + rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n')], { type: 'text/csv' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = `free-agency-${F.tab}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  const keepFocus = (sel) => { const n = app.querySelector(sel); if (n) { n.focus(); n.setSelectionRange?.(n.value.length, n.value.length); } };
  app.addEventListener('input', (e) => {
    const d = e.target.dataset;
    if (e.target.id === 'fa-nt') { noteDraft = e.target.value; return; }
    if (d.pq) { pq = e.target.value; paint(); keepFocus('[data-pq]'); return; }
    if (d.f === 'q') { F.q = e.target.value; paint(); keepFocus('[data-f="q"]'); }
    else if (d.a && adding) adding[d.a] = e.target.value;
  });
  app.addEventListener('change', (e) => {
    const d = e.target.dataset;
    if (d.f && d.f !== 'q') { F[d.f] = e.target.value; paint(); return; }
    if (d.a && adding) { adding[d.a] = e.target.value; return; }
    if (detail && d.dtrack) { const [lg, n] = detail; put(lg, n, (o) => ({ ...o, track: e.target.checked, status: o.status || 'watch' })); return; }
    if (detail && d.dset) { const [lg, n] = detail, v = e.target.value; put(lg, n, (o) => ({ ...o, [d.dset]: v, track: d.dset === 'status' || d.dset === 'pri' ? true : o.track })); }
  });
  app.addEventListener('click', (e) => {
    if ((e.target.dataset?.close && !e.target.closest('.im-dlg')) || e.target.closest('.im-x')) { detail = null; paint(); return; }
    const b = e.target.closest('button');
    if (!b) { const r = e.target.closest('[data-detail]'); if (r && !e.target.closest('a, input, select, textarea, .im-dlg')) { const v = r.dataset.detail, i = v.indexOf('|'); detail = [v.slice(0, i), v.slice(i + 1)]; noteDraft = ''; paint(); } return; }
    const d = b.dataset;
    const ln = (v) => { const i = v.indexOf('|'); return [v.slice(0, i), v.slice(i + 1)]; };
    if (d.hide) { const [lg, n] = ln(d.hide); detail = null; undo = [lg, n]; put(lg, n, (o) => ({ ...o, hidden: true }), 'Free agency: remove ' + n).then((ok) => { if (ok) { msg = `Removed ${n}.`; paint(); } else undo = null; }); return; }
    if (d.unhide || d.undo) { const [lg, n] = d.undo ? undo : ln(d.unhide); undo = null; put(lg, n, (o) => ({ ...o, hidden: false }), 'Free agency: restore ' + n).then((ok) => { if (ok) { msg = `${n} is back on the list.`; paint(); } }); return; }
    if (d.picker) { picker = !picker; adding = null; if (picker && F.tab === 'board') F.tab = 'el'; paint(); if (picker) keepFocus('[data-pq]'); return; }
    if (d.pick) { const [n, lgName] = ln(d.pick), r = (D.pool || []).find((x) => x[0] === n && x[1] === lgName); put('other', n, (o) => ({ ...o, n, lg: 'other', manual: 1, site: lgName, hidden: false, team: r?.[2] || '', pos: r?.[3] || '', until: o.until || '', track: o.track || false }), 'Free agency: add ' + n).then((ok) => { if (ok) { msg = `${n} added to the list.`; paint(); keepFocus('[data-pq]'); } }); return; }
    if (d.showhid) { showHidden = !showHidden; paint(); return; }
    if (d.tab) { F = { ...F, tab: d.tab, grp: '', type: '', sort: 'default' }; paint(); }
    else if (d.track) { const i = d.track.indexOf('|'), lg = d.track.slice(0, i), n = d.track.slice(i + 1); put(lg, n, (o) => ({ ...o, track: !o.track, status: o.status || 'watch' }), (rec(lg, n)?.track ? 'Untrack: ' : 'Track: ') + n); }
    else if (d.addnote) { const [lg, n] = detail, t = (app.querySelector('#fa-nt')?.value || '').trim(); if (!t) return; const BY = (() => { try { return localStorage.getItem('hta-scout-initials') || ''; } catch { return ''; } })(); noteDraft = ''; put(lg, n, (o) => ({ ...o, notes: [...(o.notes || []), { t, by: BY, at: nowIso() }] }), 'Free agency note: ' + n); }
    else if (d.rmnote) { const [lg, n] = detail; put(lg, n, (o) => ({ ...o, notes: (o.notes || []).filter((_, i) => i !== +d.rmnote) })); }
    else if (d.delman) { const [lg, n] = detail; detail = null; msg = 'Saving…'; S.save((pl) => { pl.fa ||= {}; pl.fa[key(lg, n)] = { n, lg, deleted: true, updatedAt: nowIso() }; }, 'Free agency').then((x) => { ST = x; msg = '✓ Removed'; paint(); }, (er) => { msg = 'Not saved: ' + er.message; paint(); }); }
    else if (d.addp) { adding = { n: '', lg: F.tab === 'nba' ? 'nba' : 'other', team: '', pos: '', born: '', until: '', aav: '' }; paint(); keepFocus('[data-a="n"]'); }
    else if (d.acancel) { adding = null; paint(); }
    else if (d.asave) { const a = adding; if (!a.n.trim()) return; adding = null; const n = a.n.trim(); put(a.lg, n, (o) => ({ ...o, n, lg: a.lg, manual: 1, track: true, status: o.status || 'watch', team: a.team, pos: a.pos, born: a.born ? +a.born : '', until: a.until, aav: a.aav ? +a.aav : '' }), 'Free agency: add ' + n); }
    else if (d.csv) csv();
    else if (d.print) window.print();
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && detail) { detail = null; paint(); } });

  async function boot() {
    try { D = await (await fetch('free-agents.json', { cache: 'no-store' })).json(); } catch { app.textContent = 'Could not load the list.'; return; }
    if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname) && new URLSearchParams(location.search).has('demo')) { const mem = {}; window.HTAStaff = { ready: async () => mem, save: async (fn) => { fn(mem); return mem; }, canSave: () => true }; }
    S = window.HTAStaff; ST = S ? await S.ready() : null;
    const h = location.hash.slice(1); if (['el', 'nba', 'board'].includes(h)) F.tab = h;
    paint();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
