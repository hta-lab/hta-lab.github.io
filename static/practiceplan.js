// HTA LAB — Practice plan. Plans and the calls library are saved in the staff store (scouting/plan.enc),
// encrypted with the team password. Nothing of the playbook is written in this file: the staff add their own calls.
(() => {
  const app = document.getElementById('pp-app'); if (!app) return;
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const uid = (p) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const nowIso = () => new Date().toISOString(), today = () => new Date().toISOString().slice(0, 10);
  const WHO = (() => { try { return localStorage.getItem('hta-scout-initials') || ''; } catch { return ''; } })();
  const STATUS = [['A', 'Active'], ['NT', 'National team'], ['ISR', 'With Israel / other duty'], ['R', 'Rehab'], ['O', 'Out']];
  const CATS = ['Set plays', 'Vs X / zone', 'Attack the 4 man', 'Vs switches', 'Spanish', 'Transition', 'BOB (baseline out)', 'SOB (sideline out)', 'Defense rules', 'Other'];
  const TEMPL = [['Warm-up', 10], ['Transition', 15], ['Defense: rules', 15], ['Offense vs coverages', 15], ['5 on 5', 20], ['Their systems', 15], ['BOB / SOB', 10], ['Shooting', 10], ['Free throws', 5], ['Video', 15]];
  let S = null, ST = null, SEED = { el: null, il: null }, P = null, msg = '', dirty = false, view = 'edit', rEdit = false;
  const nk = (n) => String(n || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z ]/g, ' ').split(/\s+/).filter(Boolean).sort().join(' '); // word order free: "German, Eugene" = "Eugene German"
  const GONE = () => new Set([...(SEED.el?.gone || []), ...(SEED.il?.gone || [])].map(nk));
  const allNames = () => { const m = new Map(), G = GONE(); for (const r of [...(SEED.el?.roster || []), ...(SEED.il?.roster || [])]) if (!G.has(nk(r[0]))) m.set(r[0], r); for (const x of set().extra || []) if (!G.has(nk(x))) m.set(x, [x]); return [...m.keys()]; };
  // players the staff removed from the list (left the club, not with the team) stay hidden for every plan until brought back
  const removed = () => allNames().filter((n) => (set().hide || []).includes(n));
  const roster = () => allNames().filter((n) => !(set().hide || []).includes(n));
  const set = () => ST?.ppset?.main || { id: 'main', nick: {}, extra: [], hide: [], calls: {} };
  const nick = (n) => set().nick?.[n] || n.split(' ').slice(-1)[0];
  // positions: the staff's own (PG, SG, SF, PF, C) or, until set, the league's (Guard / Forward / Center)
  const POS = ['PG', 'SG', 'SF', 'PF', 'C'];
  const BUCKETS = [['PG', 'Point guards'], ['SG', 'Shooting guards'], ['G', 'Guards'], ['SF', 'Small forwards'], ['PF', 'Power forwards'], ['F', 'Forwards'], ['C', 'Centers'], ['?', 'No position yet']];
  const seedPos = (n) => { for (const r of [...(SEED.el?.roster || []), ...(SEED.il?.roster || [])]) if (r[0] === n && r[3]) { const v = String(r[3]).toLowerCase(); return v.startsWith('g') ? 'G' : v.startsWith('f') ? 'F' : v.startsWith('c') ? 'C' : '?'; } return '?'; };
  const posOf = (n) => set().pos?.[n] || seedPos(n);
  const bOrder = (n) => BUCKETS.findIndex((b) => b[0] === posOf(n));
  // the Players section: three groups (guards, forwards, centers), in the order the staff set by dragging or ↑ ↓
  const GROUPS = [['G', 'Guards', ['PG', 'SG', 'G']], ['F', 'Forwards', ['SF', 'PF', 'F']], ['C', 'Centers', ['C']], ['?', 'No position yet', ['?']]];
  const grpOf = (n) => (GROUPS.find((g) => g[2].includes(posOf(n))) || GROUPS[3])[0];
  const ordIx = (n) => { const o = set().order || []; const i = o.indexOf(n); return i < 0 ? 1e4 + bOrder(n) : i; };
  const byGroup = (L) => GROUPS.map(([k, l]) => [k, l, L.filter((n) => grpOf(n) === k).sort((a, b) => ordIx(a) - ordIx(b) || bOrder(a) - bOrder(b))]).filter(([k, , x]) => x.length || k !== '?');
  // practice teams chosen up front in the Players section (P.pt = { name: team index }, P.ptn = 2 | 3, P.ptc = colours);
  // every drill's "＋ Teams" starts from them
  const ptTeams = () => { const n = P.ptn || 2; return Array.from({ length: n }, (_, k) => ({ k, c: tcOf({ tc: P.ptc }, k), L: roster().filter((x) => (P.roster[x] || 'A') === 'A' && P.pt?.[x] === k).sort((a, b) => bOrder(a) - bOrder(b)) })); };
  const hasPt = () => Object.keys(P?.pt || {}).length > 0;
  const byPos = (L) => BUCKETS.map(([k, l]) => [k, l, L.filter((n) => posOf(n) === k)]).filter(([, , x]) => x.length);
  const posTag = (n) => { const k = posOf(n); return k === '?' ? '' : `<i class="pp-pos">${k}</i>`; };
  const posSum = (L) => { const c = {}; for (const n of L) { const k = posOf(n); c[k] = (c[k] || 0) + 1; } return BUCKETS.filter(([k]) => c[k]).map(([k]) => `${k}${c[k] > 1 ? '×' + c[k] : ''}`).join(' '); };
  const games = () => [...(SEED.el?.games || []).map((g) => ({ ...g, comp: 'EuroLeague', k: 'el:' + g.c })), ...(SEED.il?.games || []).map((g) => ({ ...g, comp: 'Winner League', k: 'il:' + g.c }))].sort((a, b) => a.date.localeCompare(b.date));
  const blank = () => { const g = games()[0]; return { id: uid('P'), date: today(), start: '10:30', subject: '', opp: g?.k || '', teaching: '', roster: Object.fromEntries(roster().map((n) => [n, 'A'])), blocks: [{ id: uid('b'), title: 'Warm-up', min: 10, notes: '', calls: [], tm: null }], sections: [], use: {}, match: [], notes: '' }; };
  // teams on a block: tm = [{ p: [players], s: [subs] }, …], tn = number of teams (2–3), ts = players per team (4 or 5)
  const teamsOf = (b) => { if (!b.tm) { b.tm = [{ p: b.a || [], s: [] }, { p: b.b || [], s: [] }]; delete b.a; delete b.b; } b.tn ||= 2; b.ts ||= 5; while (b.tm.length < b.tn) b.tm.push({ p: [], s: [] }); return b.tm.slice(0, b.tn); };
  const COV0 = ['1&Under', 'Avoid', 'Defensive personnel', 'Red', 'Square'];
  const covs = () => [...new Set([...COV0, ...(set().cov || [])])];
  const M = (m) => (Array.isArray(m) ? { us: m[0] ? [m[0]] : [], them: m[1] ? String(m[1]).split(/\s*[\/,]\s*/).filter(Boolean) : [], cov: [], note: '' } : m);
  const TCOL = [['red', 'Red', '#D0021B', '#FFFFFF'], ['blue', 'Blue', '#1747A6', '#FFFFFF'], ['black', 'Black', '#15171C', '#FFFFFF'], ['white', 'White', '#FFFFFF', '#15171C'], ['yellow', 'Yellow', '#F2C200', '#15171C'], ['green', 'Green', '#1A7F37', '#FFFFFF'], ['grey', 'Grey', '#8A8F98', '#FFFFFF']];
  const tcOf = (b, k) => { const def = ['red', 'white', 'black']; const c = (b.tc || [])[k] || def[k] || 'grey'; return TCOL.find((x) => x[0] === c) || TCOL[6]; };
  const tChip = (b, k, extra = '') => { const c = tcOf(b, k); return `<span class="pp-tchip" style="background:${c[2]};color:${c[3]}${c[0] === 'white' ? ';box-shadow:inset 0 0 0 1.5px #15171C' : ''}"${extra}>${c[1]}</span>`; };
  const hasTeams = (b) => teamsOf(b).some((t) => t.p.length || t.s.length);
  const mins = (t) => { const [h, m] = String(t || '0:0').split(':').map(Number); return (h || 0) * 60 + (m || 0); }, hhmm = (x) => `${String(Math.floor(x / 60) % 24).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}`;
  async function persist(mut, m, keep) { const was = dirty; msg = 'Saving…'; paint(); try { ST = await S.save(mut, m); if (keep && was) { dirty = true; msg = '✓ ' + m + ' saved for the whole staff — the practice itself is not saved yet'; } else { msg = '✓ Saved for the whole staff'; dirty = false; } } catch (e) { msg = 'Not saved: ' + e.message; dirty = was; } paint(); }
  const savePlan = () => { const x = { ...P, match: P.match.map((m) => { const y = { ...M(m) }; delete y.open; return y; }), by: WHO || 'Staff', updatedAt: nowIso() }; return persist((pl) => { pl.practice ||= {}; pl.practice[x.id] = x; }, 'Practice plan'); };
  const saveSet = (fn) => { const x = structuredClone(set()); fn(x); x.updatedAt = nowIso(); return persist((pl) => { pl.ppset ||= {}; pl.ppset.main = x; }, 'Practice settings', true); };
  const touch = () => { dirty = true; msg = 'Unsaved changes'; };
  // the staff's order of players inside each group: the group's new order goes first, everyone else keeps theirs
  const saveOrder = (L) => saveSet((x) => { const rest = (x.order || []).filter((n) => !L.includes(n)); x.order = [...L, ...rest]; });

  // ---------- the editable "paper" ----------
  function paper() {
    const g = games().find((x) => x.k === P.opp), active = roster().filter((n) => (P.roster[n] || 'A') === 'A');
    const groups = STATUS.filter(([k]) => k !== 'A').map(([k, l]) => [l, roster().filter((n) => P.roster[n] === k)]).filter(([, L]) => L.length);
    let t = mins(P.start); const total = P.blocks.reduce((a, b) => a + (+b.min || 0), 0);
    const teamEd = (b, i) => { const T = teamsOf(b), where = (n) => { for (let k = 0; k < T.length; k++) { if (T[k].p.includes(n)) return [k, 'p']; if (T[k].s.includes(n)) return [k, 's']; } return null; };
      return `<div class="pp-tctl no-print"><span>Teams</span>${[2, 3].map((n) => `<button type="button" class="pp-mini${b.tn === n ? ' on' : ''}" data-tn="${i}" data-v="${n}">${n}</button>`).join('')}<span>Players per team</span>${[4, 5].map((n) => `<button type="button" class="pp-mini${b.ts === n ? ' on' : ''}" data-ts="${i}" data-v="${n}">${n}</button>`).join('')}<button type="button" class="pp-t" data-autopos="${i}" title="One of each position in every team (PG, SG, SF, PF, C), the rest as subs">Split by position</button><button type="button" class="pp-t" data-auto="${i}">Auto-split</button>${hasPt() ? `<button type="button" class="pp-t" data-tplan="${i}" title="The teams chosen in the Players section">Practice teams</button>` : ''}<button type="button" class="pp-t" data-tclear="${i}">Clear</button>${b.tn === 3 && active.length < 15 ? `<span class="muted small">3 teams of ${b.ts} need ${3 * b.ts} players — ${active.length} active</span>` : ''}</div>
<div class="pp-tgrid" style="--n:${b.tn}">${T.map((t, k) => `<div class="pp-tcol" style="--tc:${tcOf(b, k)[2]};--tt:${tcOf(b, k)[3]}"><h4>${tChip(b, k)}<select class="pp-tcsel" data-tc="${i}" data-k="${k}" aria-label="Colour of team ${k + 1}">${TCOL.map((c) => `<option value="${c[0]}"${tcOf(b, k)[0] === c[0] ? ' selected' : ''}>${c[1]}</option>`).join('')}</select> <small class="${t.p.length > b.ts ? 'neg' : t.p.length === b.ts ? 'pos' : ''}">${t.p.length}/${b.ts}</small></h4>
<div class="pp-tpos">${esc(posSum(t.p)) || '&nbsp;'}</div><div class="pp-team">${byPos(active).map(([pk, , L]) => `<div class="pp-prow"><span class="pp-plab">${pk === '?' ? '–' : pk}</span>${L.map((n) => { const w = where(n), on = w && w[0] === k; return w && !on ? `<button type="button" class="pp-mini taken" disabled title="Already in ${tcOf(b, w[0])[1]}${w[1] === 's' ? ' (sub)' : ''} — take him out there first">${esc(nick(n))} <small>${tcOf(b, w[0])[1]}</small></button>` : `<button type="button" class="pp-mini${on && w[1] === 'p' ? ' on' : on ? ' sub' : ''}" data-tp="${i}" data-k="${k}" data-n="${esc(n)}" title="Tap: player → sub → off">${esc(nick(n))}${on && w[1] === 's' ? ' (sub)' : ''}</button>`; }).join('')}</div>`).join('')}</div></div>`).join('')}</div>
<p class="muted small no-print">Tap a name once to put him in the team, again to make him a sub, a third time to take him out. A player already in another team is greyed out with that team’s colour and can’t be chosen — take him out of that team first. Pick each team’s colour at the top of its column. Players are listed by position; “Split by position” gives every team one of each position. Set each player’s position in “✎ Add / remove players”.</p>`; };
    const teamView = (b) => `<div class="pp-tgrid view" style="--n:${b.tn || 2}">${teamsOf(b).map((t, k) => `<div><h4>${tChip(b, k)} (${t.p.length})</h4><p>${t.p.slice().sort((x, y) => bOrder(x) - bOrder(y)).map((n) => esc(nick(n)) + (posOf(n) !== '?' ? ` <small class="pp-posv">${posOf(n)}</small>` : '')).join(', ') || '–'}</p>${t.s.length ? `<p class="pp-subs">Subs: ${t.s.map((n) => esc(nick(n))).join(', ')}</p>` : ''}</div>`).join('')}</div>`;
    const lib = set().calls || {};
    return `<div class="pp-paper" id="pp-print">
<header class="pp-head"><img src="hapoel-crest.png" alt="" class="pp-crest"><h1>HAPOEL TEL AVIV <span>PRACTICE PLAN</span></h1></header>
<div class="pp-meta"><label>Practice date <input type="date" data-f="date" value="${esc(P.date)}"></label><label>Start <input type="time" data-f="start" value="${esc(P.start)}"></label><label class="grow">Subject <input type="text" data-f="subject" value="${esc(P.subject)}" placeholder="e.g. First practice after the break"></label>
<label>Preparing for <select data-f="opp"><option value="">—</option>${games().map((x) => `<option value="${esc(x.k)}"${x.k === P.opp ? ' selected' : ''}>${esc(x.date)} ${x.home ? 'vs' : '@'} ${esc(x.opp)}</option>`).join('')}</select></label></div>
<div class="pp-body">
<section class="pp-sec"><h2>Players <small>${rEdit ? 'tap × to remove · ↑ ↓ to reorder · pick the position to move him' : 'tap a name to change status · tap the dot to put him in a team · drag to move'}</small><button type="button" class="pp-t no-print pp-redit${rEdit ? ' on' : ''}" data-rosteredit="1">${rEdit ? 'Done ✓' : '✎ Add / remove / move players'}</button></h2>
<div class="pp-ptctl no-print"><span>Practice teams</span>${[2, 3].map((n) => `<button type="button" class="pp-mini${(P.ptn || 2) === n ? ' on' : ''}" data-ptn="${n}">${n}</button>`).join('')}${ptTeams().map((t) => `<select class="pp-tcsel" data-ptc="${t.k}" aria-label="Colour of team ${t.k + 1}" style="background:${t.c[2]};color:${t.c[3]}">${TCOL.map((c) => `<option value="${c[0]}"${t.c[0] === c[0] ? ' selected' : ''}>${c[1]}</option>`).join('')}</select>`).join('')}<button type="button" class="pp-t" data-ptauto="1" title="One of each position per team where possible">Split by position</button><button type="button" class="pp-t" data-ptclear="1">Clear teams</button></div>
<div class="pp-roster pp-groups${rEdit ? ' editing' : ''}">${byGroup(roster()).map(([gk, gl, L]) => `<div class="pp-rgrp" data-dropg="${gk}"><h5>${esc(gl)} <small>(${L.length})</small></h5>${L.map((n) => { const k = P.roster[n] || 'A', t = P.pt?.[n], tc = t != null ? tcOf({ tc: P.ptc }, t) : null; return rEdit ? `<span class="pp-pl st-${k} ed" data-photo-name="${esc(n)}" title="${esc(n)}"><b>${esc(nick(n))}</b><small>${esc(STATUS.find((s) => s[0] === k)[1])}</small><select class="pp-possel" data-ppos="${esc(n)}" aria-label="Position of ${esc(n)}">${['', 'PG', 'SG', 'G', 'SF', 'PF', 'F', 'C'].map((v) => `<option value="${v}"${(set().pos?.[n] || '') === v ? ' selected' : ''}>${v || (seedPos(n) !== '?' ? seedPos(n) + ' (league)' : 'Position')}</option>`).join('')}</select><span class="pp-ord"><button type="button" class="pp-mini" data-mvpl="${esc(n)}" data-dir="-1" aria-label="Move ${esc(n)} up">↑</button><button type="button" class="pp-mini" data-mvpl="${esc(n)}" data-dir="1" aria-label="Move ${esc(n)} down">↓</button></span><button type="button" class="pp-plx" data-rmpl="${esc(n)}" aria-label="Remove ${esc(n)}">×</button></span>` : `<span class="pp-plw" draggable="true" data-drag="${esc(n)}"><button type="button" class="pp-pl st-${k}" data-cycle="${esc(n)}" data-photo-name="${esc(n)}" title="${esc(n)}"><b>${esc(nick(n))} ${posTag(n)}</b><small>${esc(STATUS.find((s) => s[0] === k)[1])}</small></button>${k === 'A' ? `<button type="button" class="pp-ptdot no-print${tc ? ' on' : ''}" data-ptcyc="${esc(n)}" style="${tc ? `background:${tc[2]};color:${tc[3]}` : ''}" title="${tc ? tc[1] + ' team — tap to change' : 'Tap to put him in a team'}">${tc ? tc[1][0] : '+'}</button>` : ''}</span>`; }).join('') || '<span class="muted small">Drag a player here</span>'}</div>`).join('')}${rEdit ? '' : '<div class="pp-rgrp"><button type="button" class="pp-pl add no-print" data-rosteredit="1">＋ Player</button></div>'}</div>
${rEdit ? `<div class="pp-radd no-print"><input type="text" data-addplin="1" placeholder="New player’s name (e.g. a young player or a guest) + Enter"><button type="button" class="pp-t" data-addplbtn="1">＋ Add</button></div>${removed().length ? `<p class="pp-line no-print"><strong>Removed:</strong> ${removed().map((n) => `<button type="button" class="pp-mini" data-restorepl="${esc(n)}" title="Bring ${esc(n)} back">↺ ${esc(nick(n))}</button>`).join(' ')}</p>` : ''}<p class="muted small no-print">Removing, adding or moving a player changes the list for every practice plan and for the whole staff. Removed players can be brought back with ↺.</p>` : ''}
<p class="pp-line nav"><strong>Active (${active.length}):</strong> ${byGroup(active).filter(([, , L]) => L.length).map(([gk, , L]) => `<span class="pp-actg">${gk === '?' ? '' : `<i class="pp-pos">${gk}</i> `}${L.map((n) => esc(nick(n))).join(', ')}</span>`).join(' ') || '–'}${groups.map(([l, L]) => ` · <strong>${esc(l)}:</strong> ${L.map((n) => esc(nick(n))).join(', ')}`).join('')}</p>
${hasPt() ? `<p class="pp-line pp-ptline">${ptTeams().map((t) => `${`<span class="pp-tchip" style="background:${t.c[2]};color:${t.c[3]}${t.c[0] === 'white' ? ';box-shadow:inset 0 0 0 1.5px #15171C' : ''}">${t.c[1]}</span>`} ${t.L.map((n) => esc(nick(n))).join(', ') || '–'}`).join(' &nbsp; ')}</p>` : ''}</section>
<section class="pp-sec"><h2>Teaching focus</h2><textarea data-f="teaching" rows="2" class="pp-red" placeholder="e.g. 2 Side 4, 4 Down (from nose — screen the screener)">${esc(P.teaching)}</textarea></section>
${(P.sections || []).map((x, i) => `<section class="pp-sec pp-free"><input class="pp-h" data-sec="${i}" data-sf="h" value="${esc(x.h)}" placeholder="Headline (e.g. Rules W5 man)"><textarea rows="2" class="pp-red" data-sec="${i}" data-sf="t" placeholder="Write anything…">${esc(x.t)}</textarea><div class="pp-tools no-print"><button type="button" class="pp-t" data-secup="${i}">↑</button><button type="button" class="pp-t" data-secdown="${i}">↓</button><button type="button" class="pp-t del" data-secdel="${i}">Delete</button></div></section>`).join('')}
<div class="no-print pp-addsec"><button type="button" class="pp-big" data-addsec="1">＋ Add a headline and free text</button></div>
<section class="pp-sec"><h2>Practice <small>${total} min · ${esc(P.start)}–${hhmm(mins(P.start) + total)}</small></h2>
${P.blocks.map((b, i) => { const from = t; t += +b.min || 0; return `<article class="pp-block"><div class="pp-time"><b>${hhmm(from)}</b><input type="number" min="0" step="5" data-b="${i}" data-bf="min" value="${b.min}" aria-label="Minutes"><small>min</small></div>
<div class="pp-bmain"><input class="pp-btitle" data-b="${i}" data-bf="title" value="${esc(b.title)}" placeholder="Write the drill name…">
<textarea rows="2" data-b="${i}" data-bf="notes" placeholder="Points of emphasis, rules, details…">${esc(b.notes)}</textarea>
${b.calls.length ? `<div class="pp-calls">${b.calls.map((c, j) => `<span class="pp-call">${esc(c)}<button type="button" data-rmcall="${i}:${j}" aria-label="Remove">×</button></span>`).join('')}</div>` : ''}
<div class="pp-tools no-print"><button type="button" class="pp-t" data-teams="${i}">${hasTeams(b) ? (b.showTeams ? 'Done ✓' : 'Teams ✓ edit') : '＋ Teams'}</button><button type="button" class="pp-t" data-addcall="${i}">＋ Calls</button><button type="button" class="pp-t" data-up="${i}" aria-label="Move up">↑</button><button type="button" class="pp-t" data-down="${i}" aria-label="Move down">↓</button><button type="button" class="pp-t" data-dup="${i}">Duplicate</button><button type="button" class="pp-t" data-savedrill="${i}">☆ Save to my drills</button><button type="button" class="pp-t del" data-del="${i}">Delete</button></div>
${b.showTeams ? teamEd(b, i) : hasTeams(b) ? teamView(b) : ''}
${b.pick ? `<div class="pp-pick no-print">${CATS.filter((c) => (lib[c] || []).length).map((c) => `<div><h5>${esc(c)}</h5>${lib[c].map((x) => `<button type="button" class="pp-mini${b.calls.includes(x) ? ' on' : ''}" data-pickcall="${i}" data-call="${esc(x)}">${esc(x)}</button>`).join('')}</div>`).join('') || '<p class="muted small">Your calls library is empty — add calls below (“Calls library”).</p>'}<input type="text" placeholder="Or type a call and press Enter" data-typecall="${i}"></div>` : ''}
</div></article>`; }).join('')}
<div class="pp-addrow no-print"><button type="button" class="pp-big" data-tpl="" data-m="10">＋ Add a drill (write your own)</button><span>or quick:</span>${TEMPL.map(([n, m]) => `<button type="button" class="pp-mini" data-tpl="${esc(n)}" data-m="${m}">${esc(n)}</button>`).join('')}${(set().drills || []).length ? `<span>My drills:</span>${set().drills.map((x, j) => `<button type="button" class="pp-mini mine" data-mydrill="${j}">${esc(x.title)} · ${x.min}′</button>`).join('')}` : ''}</div></section>
<section class="pp-sec"><h2>Calls to use</h2>${CATS.map((c) => { const L = P.use[c] || []; return L.length || view === 'edit' ? `<p class="pp-line"><strong>${esc(c)}:</strong> ${L.map((x, j) => `<span class="pp-use">${esc(x)}<button type="button" class="no-print" data-rmuse="${esc(c)}:${j}">×</button></span>`).join(', ')}<input class="no-print pp-usein" data-usetype="${esc(c)}" placeholder="type + Enter">${(set().calls?.[c] || []).filter((x) => !L.includes(x)).length ? ` <select class="no-print pp-addsel" data-adduse="${esc(c)}"><option value="">＋ add</option>${set().calls[c].filter((x) => !L.includes(x)).map((x) => `<option>${esc(x)}</option>`).join('')}</select>` : ''}</p>` : ''; }).join('')}</section>
<section class="pp-sec"><h2>Matchups${g ? ' vs ' + esc(g.opp) : ''}</h2>${P.match.map((m0, j) => { const m = (P.match[j] = M(m0)), opp = (g?.oppRoster || []).map(([n]) => n.split(' ').slice(-1)[0]);
  const chips = (L, side) => L.map((x, k) => `<span class="pp-mc ${side}">${esc(side === 'us' ? nick(x) : x)}<button type="button" class="no-print" data-mrm="${j}:${side}:${k}">×</button></span>`).join('');
  return `<div class="pp-mrow"><div class="pp-mline"><div class="pp-mside">${chips(m.us, 'us') || '<span class="muted small no-print">our player(s)</span>'}</div><b class="pp-vs">vs</b><div class="pp-mside">${chips(m.them, 'them') || '<span class="muted small no-print">their player(s)</span>'}</div>${m.cov.length ? `<div class="pp-mcov">${m.cov.map((c, k) => `<span class="pp-cv">${esc(c)}<button type="button" class="no-print" data-mrm="${j}:cov:${k}">×</button></span>`).join('')}</div>` : ''}<span class="pp-mtools no-print"><button type="button" class="pp-t" data-medit="${j}">${m.open ? 'Done ✓' : 'Edit'}</button><button type="button" class="pp-t del" data-rmmatch="${j}">×</button></span></div>
${m.note || m.open ? `<input class="pp-mnote" data-mnote="${j}" value="${esc(m.note)}" placeholder="Note (e.g. no middle drive, show early)">` : ''}
${m.open ? `<div class="pp-mpick no-print"><div><h5>Our players <small class="muted">all players, active or not</small></h5>${[...roster().filter((n) => (P.roster[n] || 'A') === 'A'), ...roster().filter((n) => (P.roster[n] || 'A') !== 'A'), ...m.us.filter((n) => !roster().includes(n))].map((n) => { const k = roster().includes(n) ? P.roster[n] || 'A' : null; return `<button type="button" class="pp-mini${m.us.includes(n) ? ' on' : ''}${k && k !== 'A' ? ' na' : ''}" data-mtog="${j}:us" data-v="${esc(n)}"${k && k !== 'A' ? ` title="${esc(STATUS.find((s) => s[0] === k)[1])} at practice"` : ''}>${esc(nick(n))}${k && k !== 'A' ? ` <small>${esc(k)}</small>` : ''}</button>`; }).join('')}<input type="text" placeholder="Other name + Enter" data-mtype="${j}:us"></div>
<div><h5>Their players</h5>${opp.map((n) => `<button type="button" class="pp-mini${m.them.includes(n) ? ' on' : ''}" data-mtog="${j}:them" data-v="${esc(n)}">${esc(n)}</button>`).join('')}<input type="text" placeholder="Other name + Enter" data-mtype="${j}:them"></div>
<div><h5>Defensive coverage</h5>${covs().map((c) => `<button type="button" class="pp-mini cv${m.cov.includes(c) ? ' on' : ''}" data-mtog="${j}:cov" data-v="${esc(c)}">${esc(c)}</button>`).join('')}<input type="text" placeholder="Write a coverage + Enter (saved for next time)" data-mtype="${j}:cov"></div></div>` : ''}</div>`; }).join('')}
<button type="button" class="pp-t no-print" data-addmatch="1">＋ Matchup</button>${g && !P.match.length ? ` <button type="button" class="pp-t no-print" data-fillmatch="1">Start from their main players</button>` : ''}</section>
<section class="pp-sec"><h2>Notes</h2><textarea data-f="notes" rows="3" placeholder="Anything else…">${esc(P.notes)}</textarea></section>
</div><footer class="pp-foot">HTA LAB · ${esc(P.date)} · confidential</footer></div>`;
  }
  function libraryPanel() {
    const lib = set().calls || {};
    return `<section class="card pp-lib no-print"><h2>Calls library <small class="muted">shared by the staff, encrypted</small></h2>
<div class="pp-libgrid">${CATS.map((c) => `<div><h4>${esc(c)}</h4><div>${(lib[c] || []).map((x, j) => `<span class="pp-call">${esc(x)}<button type="button" data-rmlib="${esc(c)}:${j}">×</button></span>`).join('') || '<span class="muted small">—</span>'}</div><input type="text" placeholder="Add a call + Enter" data-addlib="${esc(c)}"></div>`).join('')}</div>
<details><summary>Paste your calls list</summary><p class="muted small">One category per line, e.g. <code>Set Plays – 2 Down, Fist 4, 25, Shorts</code>. Lines starting with a category name (Set plays, Vs X, Attack the 4 man, Vs switches, Spanish, Transition, BOB, SOB, Defense) go there; others go to “Other”.</p><textarea rows="5" id="pp-paste"></textarea><button type="button" class="btn small" id="pp-import">Add to the library</button></details>
<details><summary>Short names for players</summary><p class="muted small">How each player is written on the plan (e.g. Satoransky → Sato).</p><div class="pp-nicks">${roster().map((n) => `<label>${esc(n)} <input type="text" data-nick="${esc(n)}" value="${esc(set().nick?.[n] || '')}" placeholder="${esc(n.split(' ').slice(-1)[0])}"></label>`).join('')}</div><button type="button" class="btn small" id="pp-savenick">Save short names</button></details></section>`;
  }
  function list() {
    const L = Object.values(ST.practice || {}).filter((x) => !x.deleted).sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    return `<div class="pp-list">${L.map((x) => `<button type="button" class="pp-li${P && x.id === P.id ? ' on' : ''}" data-open="${esc(x.id)}"><b>${new Date(x.date + 'T12:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}${x.start ? ' · ' + esc(x.start) : ''}</b><span>${esc(x.subject || 'Practice')}</span><small>${x.blocks?.length || 0} blocks · ${x.blocks?.reduce((a, b) => a + (+b.min || 0), 0) || 0} min</small></button>`).join('') || '<p class="muted small">No saved practices yet.</p>'}</div>`;
  }
  function paint() {
    if (!ST) return;
    const y = window.scrollY; app.style.minHeight = app.offsetHeight + 'px'; // hold the page height while it redraws, so nothing jumps
    app.innerHTML = `<div class="ppl-bar no-print"><button type="button" class="btn" id="pp-new">＋ New practice</button>${P ? `<button type="button" class="btn" id="pp-save">Save</button><button type="button" class="btn ghost" id="pp-printbtn">Print / PDF</button><button type="button" class="btn ghost" id="pp-sheet">Play sheet</button><button type="button" class="btn ghost" id="pp-cards">Player cards</button><button type="button" class="btn ghost" id="pp-copy">Copy as new</button><button type="button" class="btn ghost danger" id="pp-delplan">Delete</button>` : ''}<span class="pp-msg ${dirty ? 'warn' : ''}">${esc(msg)}</span></div>
<div class="pp-layout"><aside class="no-print"><h3>Saved practices</h3>${list()}</aside><div>${P ? paper() : '<p class="muted">Start a new practice or open a saved one.</p>'}${libraryPanel()}</div></div>`;
    window.scrollTo({ top: y, left: 0, behavior: 'instant' });
    clearTimeout(paint.t); paint.t = setTimeout(() => { const h = window.scrollY; app.style.minHeight = ''; if (window.scrollY !== h) window.scrollTo({ top: h, behavior: 'instant' }); }, 800);
  }
  const B = (i) => P.blocks[+i];
  function addPlayer(v) { const n = String(v || '').trim().replace(/\s+/g, ' '); if (!n) return; const have = allNames().find((x) => x.toLowerCase() === n.toLowerCase()), name = have || n;
    if (roster().includes(name)) { msg = `${name} is already on the list`; paint(); return; }
    P.roster[name] = 'A'; touch(); saveSet((x) => { x.hide = (x.hide || []).filter((y) => y !== name); if (!have) x.extra = [...new Set([...(x.extra || []), name])]; }); }
  function removePlayer(n) { if (!confirm(`Remove ${n} from the players list? (You can bring him back later.)`)) return;
    delete P.roster[n]; for (const b of P.blocks) if (b.tm) for (const t of b.tm) { t.p = t.p.filter((y) => y !== n); t.s = t.s.filter((y) => y !== n); }
    touch(); saveSet((x) => { if ((x.extra || []).includes(n)) x.extra = x.extra.filter((y) => y !== n); else x.hide = [...new Set([...(x.hide || []), n])]; }); }
  app.addEventListener('input', (e) => { const d = e.target.dataset; if (!P) return;
    if (d.f) { P[d.f] = e.target.value; touch(); if (d.f === 'start') paintSoon(); }
    else if (d.bf) { B(d.b)[d.bf] = d.bf === 'min' ? Math.max(0, +e.target.value || 0) : e.target.value; touch(); if (d.bf === 'min') paintSoon(); }
    else if (d.mnote != null) { M(P.match[+d.mnote]).note = e.target.value; touch(); }
    else if (d.sec != null) { P.sections[+d.sec][d.sf] = e.target.value; touch(); } });
  let tm = null; const paintSoon = () => { clearTimeout(tm); tm = setTimeout(() => { const a = document.activeElement, sel = a?.dataset ? Object.entries(a.dataset).map(([k, v]) => `[data-${k.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase())}="${v}"]`).join('') : ''; paint(); if (sel) app.querySelector(sel)?.focus({ preventScroll: true }); }, 500); };
  // drag a player to another group (moves his position to that group) or onto another player (puts him before)
  let DRAG = null;
  app.addEventListener('dragstart', (e) => { const w = e.target.closest?.('[data-drag]'); if (!w) return; DRAG = w.dataset.drag; e.dataTransfer.effectAllowed = 'move'; try { e.dataTransfer.setData('text/plain', DRAG); } catch { /* old browsers */ } w.classList.add('dragging'); });
  app.addEventListener('dragend', () => { DRAG = null; app.querySelectorAll('.dragging,.drop-on').forEach((x) => x.classList.remove('dragging', 'drop-on')); });
  app.addEventListener('dragover', (e) => { if (!DRAG) return; const g = e.target.closest?.('[data-dropg]'); if (!g) return; e.preventDefault(); app.querySelectorAll('.drop-on').forEach((x) => x !== g && x.classList.remove('drop-on')); g.classList.add('drop-on'); });
  app.addEventListener('drop', (e) => { if (!DRAG) return; const g = e.target.closest?.('[data-dropg]'); if (!g) return; e.preventDefault();
    const n = DRAG, to = g.dataset.dropg, before = e.target.closest?.('[data-drag]')?.dataset.drag; DRAG = null;
    const L = (byGroup(roster()).find((x) => x[0] === to)?.[2] || []).filter((x) => x !== n), at = before && before !== n ? L.indexOf(before) : -1;
    if (at >= 0) L.splice(at, 0, n); else L.push(n);
    saveSet((x) => { if (grpOf(n) !== to) { x.pos ||= {}; if (to === '?') delete x.pos[n]; else x.pos[n] = to; } const rest = (x.order || []).filter((m) => !L.includes(m)); x.order = [...L, ...rest]; }); });
  app.addEventListener('change', (e) => { const d = e.target.dataset; if (!P && !d.adduse) return;
    if (d.f === 'opp') { P.opp = e.target.value; touch(); paint(); }
    if (d.ptc != null) { const k = +d.ptc, v = e.target.value, n = Math.max(3, P.ptn || 2); const cur = Array.from({ length: n }, (_, j) => tcOf({ tc: P.ptc }, j)[0]); const o = cur.indexOf(v); if (o >= 0 && o !== k) cur[o] = cur[k]; cur[k] = v; P.ptc = cur; touch(); paint(); return; }
    if (d.ppos != null) { const n = d.ppos, v = e.target.value; saveSet((x) => { x.pos ||= {}; if (v) x.pos[n] = v; else delete x.pos[n]; }); return; }
    if (d.tc != null) { const x = B(d.tc), k = +d.k, v = e.target.value, n = Math.max(3, x.tn || 2); const cur = Array.from({ length: n }, (_, j) => tcOf(x, j)[0]); const o = cur.indexOf(v); if (o >= 0 && o !== k) cur[o] = cur[k]; cur[k] = v; x.tc = cur; touch(); paint(); }
    if (d.adduse && e.target.value) { (P.use[d.adduse] ||= []).push(e.target.value); touch(); paint(); } });
  app.addEventListener('keydown', (e) => { if (e.key !== 'Enter') return; const d = e.target.dataset, v = e.target.value.trim(); if (!v) return;
    if (d.typecall != null) { e.preventDefault(); B(d.typecall).calls.push(v); touch(); paint(); }
    if (d.mtype) { e.preventDefault(); const [j, side] = d.mtype.split(':'), m = P.match[+j]; if (!m[side].includes(v)) m[side].push(v); touch(); if (side === 'cov' && !covs().includes(v)) saveSet((x) => { x.cov = [...new Set([...(x.cov || []), v])]; }); else paint(); return; }
    if (d.usetype) { e.preventDefault(); (P.use[d.usetype] ||= []).push(v); touch(); paint(); return; }
    if (d.addlib) { e.preventDefault(); saveSet((x) => { x.calls ||= {}; (x.calls[d.addlib] ||= []).push(v); }); }
    if (d.addplin) { e.preventDefault(); addPlayer(v); } });
  app.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
    if (b.id === 'pp-new') { if (dirty && !confirm('Discard unsaved changes?')) return; P = blank(); dirty = true; msg = 'New practice — not saved yet'; paint(); return; }
    if (b.id === 'pp-save') { savePlan(); return; }
    if (b.id === 'pp-printbtn') { printPlan(); return; }
    if (b.id === 'pp-sheet') { playSheet(); return; }
    if (b.id === 'pp-cards') { playerCards(); return; }
    if (b.id === 'pp-copy') { P = { ...structuredClone(P), id: uid('P'), date: today() }; touch(); msg = 'Copy — not saved yet'; paint(); return; }
    if (b.id === 'pp-delplan') { if (!confirm('Delete this practice plan?')) return; const id = P.id; P = null; dirty = false; persist((pl) => { const x = pl.practice?.[id]; if (x) { x.deleted = true; x.updatedAt = nowIso(); } }, 'Practice deleted'); return; }
    if (d.open) { if (dirty && !confirm('Discard unsaved changes?')) return; P = structuredClone(ST.practice[d.open]); P.sections ||= []; for (const n of roster()) P.roster[n] ||= 'A'; dirty = false; msg = ''; paint(); return; }
    if (b.id === 'pp-import') { const txt = app.querySelector('#pp-paste').value; saveSet((x) => { x.calls ||= {}; for (const line of txt.split('\n')) { const m = line.match(/^\s*([^–:\-]+?)\s*[–:\-]\s*(.+)$/); if (!m) continue; const head = m[1].toLowerCase(), cat = /switch/.test(head) ? 'Vs switches' : /vs\s*x|zone/.test(head) ? 'Vs X / zone' : /4\s*man/.test(head) ? 'Attack the 4 man' : /set/.test(head) ? 'Set plays' : /spanish/.test(head) ? 'Spanish' : /transition/.test(head) ? 'Transition' : /\bbob\b|baseline/.test(head) ? 'BOB (baseline out)' : /\bsob\b|sideline/.test(head) ? 'SOB (sideline out)' : /defen|rules/.test(head) ? 'Defense rules' : 'Other'; for (const c of m[2].split(',').map((s) => s.replace(/[()]/g, '').trim()).filter(Boolean)) { (x.calls[cat] ||= []); if (!x.calls[cat].includes(c)) x.calls[cat].push(c); } } }); return; }
    if (d.rmlib) { const [c, j] = d.rmlib.split(':'); saveSet((x) => { x.calls[c].splice(+j, 1); }); return; }
    if (b.id === 'pp-savenick') { const N = Object.fromEntries([...app.querySelectorAll('[data-nick]')].map((x) => [x.dataset.nick, x.value.trim()]).filter(([, v]) => v)); saveSet((x) => { x.nick = N; }); return; }
    if (!P) return;
    if (d.ptcyc) { const n = d.ptcyc, nT = P.ptn || 2; P.pt ||= {}; const c = P.pt[n]; if (c == null) P.pt[n] = 0; else if (c + 1 < nT) P.pt[n] = c + 1; else delete P.pt[n]; touch(); paint(); return; }
    if (d.ptn) { P.ptn = +d.ptn; for (const [n, k] of Object.entries(P.pt || {})) if (k >= P.ptn) delete P.pt[n]; touch(); paint(); return; }
    if (d.ptclear) { P.pt = {}; touch(); paint(); return; }
    if (d.ptauto) { const nT = P.ptn || 2, act = roster().filter((n) => (P.roster[n] || 'A') === 'A').sort((a, b) => bOrder(a) - bOrder(b)); P.pt = {}; act.forEach((n, j) => { P.pt[n] = j % nT; }); touch(); paint(); return; }
    if (d.tplan != null) { const x = B(d.tplan); x.tn = P.ptn || 2; x.tc = (P.ptc || []).slice(); x.tm = ptTeams().map((t) => ({ p: t.L.slice(), s: [] })); touch(); paint(); return; }
    if (d.mvpl) { const n = d.mvpl, g = grpOf(n), L = byGroup(roster()).find((x) => x[0] === g)[2], i = L.indexOf(n), j = i + (+d.dir); if (j < 0 || j >= L.length) return; [L[i], L[j]] = [L[j], L[i]]; saveOrder(L); return; }
    if (d.cycle) { const k = P.roster[d.cycle] || 'A', i = STATUS.findIndex((s) => s[0] === k); P.roster[d.cycle] = STATUS[(i + 1) % STATUS.length][0]; touch(); paint(); return; }
    if (d.rosteredit) { rEdit = !rEdit; paint(); if (rEdit) app.querySelector('[data-addplin]')?.focus({ preventScroll: true }); return; }
    if (d.addplbtn) { addPlayer(app.querySelector('[data-addplin]')?.value); return; }
    if (d.rmpl) { removePlayer(d.rmpl); return; }
    if (d.restorepl) { const n = d.restorepl; P.roster[n] = 'A'; touch(); saveSet((x) => { x.hide = (x.hide || []).filter((y) => y !== n); }); return; }
    if (d.addsec) { (P.sections ||= []).push({ id: uid('s'), h: '', t: '' }); touch(); paint(); app.querySelector(`[data-sec="${P.sections.length - 1}"][data-sf="h"]`)?.focus({ preventScroll: true }); return; }
    if (d.secdel != null) { P.sections.splice(+d.secdel, 1); touch(); paint(); return; }
    if (d.secup != null && +d.secup > 0) { const i = +d.secup; [P.sections[i - 1], P.sections[i]] = [P.sections[i], P.sections[i - 1]]; touch(); paint(); return; }
    if (d.secdown != null && +d.secdown < P.sections.length - 1) { const i = +d.secdown; [P.sections[i + 1], P.sections[i]] = [P.sections[i], P.sections[i + 1]]; touch(); paint(); return; }
    if (d.mydrill != null) { const x = set().drills[+d.mydrill]; P.blocks.push({ id: uid('b'), title: x.title, min: x.min, notes: x.notes || '', calls: [...(x.calls || [])], tm: null }); touch(); paint(); return; }
    if (d.savedrill != null) { const x = B(d.savedrill); if (!x.title.trim()) { alert('Write the drill name first.'); return; } saveSet((st0) => { st0.drills = [...(st0.drills || []).filter((y) => y.title !== x.title), { title: x.title, min: x.min, notes: x.notes, calls: x.calls }]; }); return; }
    if (d.tpl != null) { P.blocks.push({ id: uid('b'), title: d.tpl, min: +d.m, notes: '', calls: [], tm: null }); touch(); paint(); const k = P.blocks.length - 1; const el0 = app.querySelector(`[data-b="${k}"][data-bf="${d.tpl ? 'notes' : 'title'}"]`); el0?.focus({ preventScroll: true }); el0?.scrollIntoView({ block: 'center' }); return; }
    if (d.up != null && +d.up > 0) { const i = +d.up; [P.blocks[i - 1], P.blocks[i]] = [P.blocks[i], P.blocks[i - 1]]; touch(); paint(); return; }
    if (d.down != null && +d.down < P.blocks.length - 1) { const i = +d.down; [P.blocks[i + 1], P.blocks[i]] = [P.blocks[i], P.blocks[i + 1]]; touch(); paint(); return; }
    if (d.dup != null) { const i = +d.dup; P.blocks.splice(i + 1, 0, { ...structuredClone(P.blocks[i]), id: uid('b') }); touch(); paint(); return; }
    if (d.del != null) { P.blocks.splice(+d.del, 1); touch(); paint(); return; }
    if (d.teams != null) { const x = B(d.teams); x.showTeams = !x.showTeams; if (x.showTeams && !hasTeams(x) && hasPt()) { x.tn = P.ptn || 2; x.tc = (P.ptc || []).slice(); x.tm = ptTeams().map((t) => ({ p: t.L.slice(), s: [] })); touch(); } paint(); return; }
    if (d.tn != null) { const x = B(d.tn); teamsOf(x); x.tn = +d.v; teamsOf(x); x.tm = x.tm.slice(0, Math.max(x.tn, x.tm.filter((t) => t.p.length || t.s.length).length)); if (x.tn === 2 && x.tm[2]) { x.tm[2].p.concat(x.tm[2].s).forEach((n) => x.tm[1].s.push(n)); x.tm.length = 2; } touch(); paint(); return; }
    if (d.ts != null) { const x = B(d.ts); x.ts = +d.v; for (const t of teamsOf(x)) while (t.p.length > x.ts) t.s.unshift(t.p.pop()); touch(); paint(); return; }
    if (d.tclear != null) { const x = B(d.tclear); x.tm = teamsOf(x).map(() => ({ p: [], s: [] })); touch(); paint(); return; }
    if (d.autopos != null) { const x = B(d.autopos), act = roster().filter((n) => (P.roster[n] || 'A') === 'A'), T = teamsOf(x).map(() => ({ p: [], s: [] }));
      // fill slot by slot: PG, SG, SF, PF, C — the league's G / F / C count for either slot of that group
      const left = act.slice(), slotOf = { PG: ['PG', 'G'], SG: ['SG', 'G', 'PG'], SF: ['SF', 'F'], PF: ['PF', 'F', 'SF'], C: ['C', 'PF', 'F'] };
      for (const slot of POS.slice(0, x.ts === 4 ? 4 : 5)) for (let k = 0; k < x.tn; k++) { for (const want of slotOf[slot]) { const j = left.findIndex((n) => posOf(n) === want); if (j >= 0) { T[k].p.push(left.splice(j, 1)[0]); break; } } }
      for (let k = 0; left.length; k = (k + 1) % x.tn) { const n = left.shift(); if (T[k].p.length < x.ts) T[k].p.push(n); else T[k].s.push(n); }
      x.tm = T; touch(); paint(); return; }
    if (d.auto != null) { const x = B(d.auto), act = roster().filter((n) => (P.roster[n] || 'A') === 'A'), T = teamsOf(x).map(() => ({ p: [], s: [] }));
      act.forEach((n, j) => { const k = j % x.tn; if (T[k].p.length < x.ts) T[k].p.push(n); else T[j % x.tn].s.push(n); }); x.tm = T; touch(); paint(); return; }
    if (d.tp != null) { const x = B(d.tp), T = teamsOf(x), k = +d.k, n = d.n; let state = T[k].p.includes(n) ? 'p' : T[k].s.includes(n) ? 's' : null;
      for (const t of x.tm) { t.p = t.p.filter((y) => y !== n); t.s = t.s.filter((y) => y !== n); }
      if (!state) T[k].p.push(n); else if (state === 'p') T[k].s.push(n); touch(); paint(); return; }
    if (d.addcall != null) { const x = B(d.addcall); x.pick = !x.pick; paint(); return; }
    if (d.pickcall != null) { const x = B(d.pickcall), k = x.calls.indexOf(d.call); if (k >= 0) x.calls.splice(k, 1); else x.calls.push(d.call); touch(); paint(); return; }
    if (d.rmcall) { const [i, j] = d.rmcall.split(':').map(Number); B(i).calls.splice(j, 1); touch(); paint(); return; }
    if (d.rmuse) { const [c, j] = d.rmuse.split(':'); P.use[c].splice(+j, 1); touch(); paint(); return; }
    if (d.addmatch) { P.match.push({ us: [], them: [], cov: [], note: '', open: true }); touch(); paint(); return; }
    if (d.medit != null) { const m = P.match[+d.medit]; m.open = !m.open; paint(); return; }
    if (d.mtog) { const [j, side] = d.mtog.split(':'), m = P.match[+j], k = m[side].indexOf(d.v); if (k >= 0) m[side].splice(k, 1); else m[side].push(d.v); touch(); paint(); return; }
    if (d.mrm) { const [j, side, k] = d.mrm.split(':'); P.match[+j][side].splice(+k, 1); touch(); paint(); return; }
    if (d.rmmatch != null) { P.match.splice(+d.rmmatch, 1); touch(); paint(); return; }
    if (d.fillmatch) { const g = games().find((x) => x.k === P.opp); P.match = (g?.oppRoster || []).slice(0, 5).map(([n]) => ({ us: [], them: [n.split(' ').slice(-1)[0]], cov: [], note: '' })); touch(); paint(); }
  });

  // ---------- clean print version (opens in a new window) ----------

  // ---- one-page play sheet for the bench: the calls chosen for this practice / game, by category, big ----
  function openPrint(title, body, css) {
    const w = window.open('', '_blank'); if (!w) { alert('Allow pop-ups for this site to print.'); return; }
    w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>@page{size:A4;margin:10mm}*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}body{font:12px/1.35 system-ui,Arial,sans-serif;color:#111;margin:0}h1{margin:0;font-size:22px;color:#c8102e}.hd{display:flex;align-items:center;gap:10px;border-bottom:3px solid #c8102e;padding-bottom:6px;margin-bottom:8px}.hd img{width:40px}.ft{color:#999;font-size:9px;margin-top:8px}${css}</style></head><body>${body}<div class="ft">HTA LAB · staff only</div></body></html>`);
    w.document.close(); setTimeout(() => { w.focus({ preventScroll: true }); w.print(); }, 400);
  }
  function playSheet() {
    const g = games().find((x) => x.k === P.opp), use = Object.entries(P.use || {}).filter(([, L]) => L.length), lib = set().calls || {};
    const cats = use.length ? use : CATS.map((c) => [c, lib[c] || []]).filter(([, L]) => L.length);
    const ms = (P.match || []).map(M).filter((m) => m.us.length || m.them.length);
    openPrint('Play sheet', `<div class="hd"><img src="hapoel-crest.png" alt=""><div><h1>PLAY SHEET${g ? ' · ' + esc(g.home ? 'vs ' : '@ ') + esc(g.opp) : ''}</h1><div>${esc(P.date || '')}${P.teaching ? ' · ' + esc(P.teaching) : ''}</div></div></div>
<div class="cols">${cats.map(([c, L]) => `<section><h2>${esc(c)}</h2><ol>${L.map((x) => `<li>${esc(x)}</li>`).join('')}</ol></section>`).join('') || '<p>No calls chosen yet — add calls in the plan (“Calls to use”).</p>'}</div>
${ms.length ? `<h2 class="mh">Matchups</h2><table>${ms.map((m) => `<tr><td><b>${m.us.map((n) => esc(nick(n))).join(' / ')}</b></td><td>vs</td><td>${m.them.map(esc).join(' / ')}</td><td>${m.cov.map(esc).join(', ')}</td><td>${esc(m.note || '')}</td></tr>`).join('')}</table>` : ''}`,
    '.cols{columns:2;column-gap:14px}section{break-inside:avoid;border:2px solid #111;border-radius:10px;padding:6px 10px;margin:0 0 10px}h2{margin:0 0 4px;font-size:15px;background:#111;color:#fff;border-radius:6px;padding:3px 8px}ol{margin:0;padding-left:22px;font-size:17px;font-weight:700;line-height:1.45}.mh{background:#c8102e;color:#fff;border-radius:6px;padding:3px 8px;font-size:15px}table{width:100%;border-collapse:collapse;font-size:13px}td{border-bottom:1px solid #ddd;padding:4px 6px}');
  }
  // ---- one card per player: his matchups and coverages, the teaching focus, the calls ----
  function playerCards() {
    const g = games().find((x) => x.k === P.opp), ms = (P.match || []).map(M), act = [...new Set([...roster().filter((n) => (P.roster[n] || 'A') === 'A'), ...ms.flatMap((m) => m.us)])];
    const calls = Object.entries(P.use || {}).filter(([, L]) => L.length);
    openPrint('Player cards', `<div class="grid">${act.map((n) => { const mine = ms.filter((m) => m.us.includes(n));
      return `<div class="card"><div class="ch"><img src="hapoel-crest.png" alt=""><div><b>${esc(nick(n))}</b><span>${esc(n)}</span></div><em>${g ? (g.home ? 'vs ' : '@ ') + esc(g.opp) : esc(P.date || '')}</em></div>
${mine.length ? mine.map((m) => `<p class="mu"><b>Guard:</b> ${m.them.map(esc).join(' / ') || '—'}${m.cov.length ? `<br><b>Coverage:</b> ${m.cov.map(esc).join(', ')}` : ''}${m.note ? `<br><b>Note:</b> ${esc(m.note)}` : ''}</p>`).join('') : '<p class="mu muted">No matchup set.</p>'}
${P.teaching ? `<p><b>Focus:</b> ${window.HTAfmt ? HTAfmt.html(P.teaching) : esc(P.teaching)}</p>` : ''}${calls.length ? `<p class="calls">${calls.map(([c, L]) => `<b>${esc(c)}:</b> ${L.map(esc).join(', ')}`).join('<br>')}</p>` : ''}</div>`; }).join('')}</div>`,
    '.grid{display:grid;grid-template-columns:1fr 1fr;gap:8px}.card{border:2px solid #c8102e;border-radius:12px;padding:8px 10px;break-inside:avoid;min-height:60mm}.ch{display:flex;align-items:center;gap:8px;border-bottom:1px solid #eee;padding-bottom:4px;margin-bottom:4px}.ch img{width:28px}.ch b{font-size:18px;display:block}.ch span{color:#777;font-size:10px}.ch em{margin-left:auto;font-style:normal;font-weight:700;color:#c8102e}p{margin:4px 0}.mu{background:#fff4f5;border-radius:8px;padding:5px 7px;font-size:13px}.muted{color:#999;background:#f6f6f6}.calls{font-size:11px;color:#333}');
  }
  function printPlan() {
    const w = window.open('', '_blank'); if (!w) { alert('Allow pop-ups for this site to print.'); return; }
    const g = games().find((x) => x.k === P.opp), active = roster().filter((n) => (P.roster[n] || 'A') === 'A');
    const groups = STATUS.filter(([k]) => k !== 'A').map(([k, l]) => [l, roster().filter((n) => P.roster[n] === k)]).filter(([, L]) => L.length);
    let t = mins(P.start); const total = P.blocks.reduce((a, b) => a + (+b.min || 0), 0), N = (n) => esc(nick(n));
    const [y, m, d] = String(P.date || '').split('-'), crest = new URL('hapoel-crest.png', location.href).href;
    const nl = (x) => (window.HTAfmt ? HTAfmt.html(x) : esc(x)).replace(/\n/g, '<br>');
    const blocks = P.blocks.map((b) => { const from = t; t += +b.min || 0; return `<div class="blk"><div class="tm"><b>${hhmm(from)}</b><span>${b.min} min</span></div><div class="bd"><div class="tt">${esc(b.title || 'Drill')}</div>${b.notes ? `<div class="nt">${nl(b.notes)}</div>` : ''}${b.calls.length ? `<div class="cl"><span>Calls:</span> ${b.calls.map(esc).join(', ')}</div>` : ''}${hasTeams(b) ? `<div class="tms">${teamsOf(b).map((tt, k) => `<div><span><i style="background:${tcOf(b, k)[2]}"></i>${tcOf(b, k)[1]}:</span> ${tt.p.map(N).join(', ') || '–'}${tt.s.length ? ` <span>(subs: ${tt.s.map(N).join(', ')})</span>` : ''}</div>`).join('')}</div>` : ''}</div></div>`; }).join('');
    const use = CATS.filter((c) => (P.use[c] || []).length).map((c) => `<p><span class="k">${esc(c)} –</span> ${P.use[c].map(esc).join(', ')}</p>`).join('');
    const match = P.match.map(M).filter((x) => x.us.length || x.them.length).map((x) => `<p>${x.us.map(N).join('/') || '—'} vs ${x.them.map(esc).join('/') || '—'}${x.cov.length ? ` <span class="k">— ${x.cov.map(esc).join(', ')}</span>` : ''}${x.note ? ` <span class="k">(${esc(x.note)})</span>` : ''}</p>`).join('');
    w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Practice plan ${esc(P.date)}</title><style>
@page{size:A4;margin:12mm 12mm 14mm}*{box-sizing:border-box}body{font:600 12.5px/1.45 "Helvetica Neue",Arial,sans-serif;color:#1d3461;margin:0}
.hd{display:flex;align-items:center;justify-content:space-between}.hd img{width:70px;height:70px;object-fit:contain}
h1{flex:1;text-align:center;margin:0;font:italic 900 34px/1 Impact,"Arial Black",sans-serif;color:#d7182a;letter-spacing:.5px}
.meta{display:flex;flex-wrap:wrap;gap:4px 22px;font-size:13.5px;color:#111;margin:10px 0 4px;padding-bottom:6px;border-bottom:2px solid #d7182a}.meta span{white-space:nowrap}.meta b{text-decoration:underline;text-underline-offset:3px}
.body{border-left:2px solid #d7182a;padding:6px 0 0 12px;margin-left:2px}
p{margin:2px 0}.red{color:#d7182a}.k{color:#1d3461}.sec{margin-top:12px}.sec h2{font-size:14px;margin:0 0 3px;color:#1d3461}.sec p{color:#d7182a}
.blk{display:flex;gap:10px;padding:5px 0;border-bottom:1px solid #eef0f4;break-inside:avoid}.tm{width:62px;flex:none;text-align:center;background:#f4f5f8;border-radius:6px;padding:4px 2px}.tm b{display:block;font-size:13px}.tm span{font-size:10.5px;color:#d7182a}
.tt{color:#d7182a;font-weight:800;text-transform:uppercase}.nt{color:#1d3461}.cl{color:#d7182a}.cl span,.tms span{color:#1d3461}.tms i{display:inline-block;width:11px;height:11px;border-radius:50%;margin-right:5px;border:1px solid #15171C;vertical-align:-1px;-webkit-print-color-adjust:exact;print-color-adjust:exact}.tms{display:flex;flex-wrap:wrap;gap:4px 24px;color:#d7182a}
.ft{position:fixed;bottom:0;right:0;font-size:9px;color:#8a94a6}</style></head><body>
<div class="hd"><span style="width:70px"></span><h1>HAPOEL TEL AVIV PRACTICE PLAN</h1><img src="${crest}"></div>
<div class="meta"><span>Practice Date: <b>${d || ''} / ${m || ''} / ${y || ''}</b></span><span>Start: <b>${esc(P.start)}</b> (${total} min)</span><span>Subject: <b>${esc(P.subject || '')}</b></span>${g ? `<span>Next: <b>${g.home ? 'vs' : '@'} ${esc(g.opp)}</b></span>` : ''}</div>
<div class="body">
<p><span class="k">Active Players (${active.length}):</span> <span class="red">${byGroup(active).filter(([, , L]) => L.length).map(([gk, gl, L]) => (gk === '?' ? '' : gl + ': ') + L.map(N).join(', ')).join(' · ')}</span></p>
${hasPt() ? `<p class="tms">${ptTeams().map((t) => `<span><i style="background:${t.c[2]}"></i>${esc(t.c[1])}: ${t.L.map(N).join(', ') || '–'}</span>`).join('')}</p>` : ''}
${groups.map(([l, L]) => `<p><span class="k">${esc(l)}:</span> <span class="red">${L.map(N).join(', ')}</span></p>`).join('')}
${P.teaching ? `<p class="red"><span class="k">Teaching –</span> ${nl(P.teaching)}</p>` : ''}
${(P.sections || []).filter((x) => x.h || x.t).map((x) => `<p><span class="k">*${esc(x.h)}${x.h && x.t ? ':' : ''}</span> <span class="red">${nl(x.t)}</span></p>`).join('')}
<div class="sec"><h2>Practice</h2>${blocks}</div>
${use ? `<div class="sec"><h2>Calls to Use:</h2>${use}</div>` : ''}
${match ? `<div class="sec"><h2>MatchUps${g ? ' vs ' + esc(g.opp.split(' ').slice(-1)[0]) : ''}:</h2>${match}</div>` : ''}
${P.notes ? `<div class="sec"><h2>Notes</h2><p>${nl(P.notes)}</p></div>` : ''}
</div><div class="ft">HTA LAB · confidential</div></body></html>`);
    w.document.close(); const go = () => { w.focus({ preventScroll: true }); w.print(); }; const img = w.document.querySelector('img'); if (img && !img.complete) { img.onload = go; img.onerror = go; } else setTimeout(go, 300);
  }
  window.addEventListener('beforeunload', (e) => { if (dirty) { e.preventDefault(); e.returnValue = ''; } });
  async function boot() {
    for (const [k, u] of [['el', 'plan-seed.json'], ['il', 'il/plan-seed.json']]) { try { SEED[k] = await (await fetch(u, { cache: 'no-store' })).json(); } catch { /* none */ } }
    // local preview only (never on the real site): ?demo works without the password and saves nothing
    if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname) && new URLSearchParams(location.search).has('demo')) { const mem = {}; window.HTAStaff = { ready: async () => mem, save: async (fn) => { fn(mem); return mem; }, canSave: () => true }; }
    S = window.HTAStaff; if (!S) { app.textContent = 'The staff store could not load.'; return; }
    ST = await S.ready();
    if (!ST) { app.replaceChildren(S.unlockForm((pl) => { ST = pl; start(); }, 'Practice plans are for the staff only.')); return; }
    start();
  }
  function start() { if (!S.canSave()) msg = 'Viewing only — connect this device on the Scouting page to save.'; const L = Object.values(ST.practice || {}).filter((x) => !x.deleted).sort((a, b) => (b.date || '').localeCompare(a.date || '')); const want = new URLSearchParams(location.search).get('open'), W0 = want && ST.practice?.[want] && !ST.practice[want].deleted ? ST.practice[want] : null; P = W0 ? structuredClone(W0) : L[0] ? structuredClone(L[0]) : blank(); P.sections ||= []; if (!W0 && !L[0]) { dirty = true; msg = 'New practice — not saved yet'; } paint(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
