// HTA LAB — Hapoel pre-game routine: every staff document for one opponent in one place.
// Tabs: Individual characteristics (the existing sheet, embedded), Game plan, Bench plan, Practice plans, Rotations,
// Game objectives. Practice plans: drills, active/inactive players with photos, matchups and plays can be added and
// deleted, and any session can be saved to / loaded from the staff's practice library (record type "pplib"). Every text — titles, labels and the staff's notes — can be typed over; rows can be added and removed
// where it makes sense. Saved encrypted in the staff store (record type "routine", one record per opponent) and
// downloaded as PDF pages in the Hapoel red design.
(() => {
  const app = document.getElementById('rt-app'); if (!app) return;
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const nowIso = () => new Date().toISOString();
  const uid = () => Math.random().toString(36).slice(2, 8);
  const qs0 = new URLSearchParams(location.search);
  let LG = qs0.get('lg') === 'il' ? 'il' : 'el';
  const BASE = () => (LG === 'il' ? 'il/pregame/' : 'pregame/'), RK = () => (LG === 'il' ? 'il:' + code : code);
  let IDX = null, D = null, S = null, ST = null, code = '', msg = '', tab = qs0.get('doc') || 'ic', draft = null;
  const DOCS = [['ic', 'Individual characteristics'], ['gp', 'Game plan'], ['bp', 'Bench plan'], ['pp', 'Practice plans'], ['rot', 'Rotations'], ['obj', 'Game objectives']];

  // ---------- saved record + unsaved changes ----------
  const saved = () => (ST?.routine?.[RK()] && !ST.routine[RK()].deleted ? ST.routine[RK()] : {});
  const get = (k) => (draft?.v && k in draft.v ? draft.v[k] : saved().v?.[k]);
  const getL = (k) => (draft?.L && k in draft.L ? draft.L[k] : saved().L?.[k]);
  const touch = () => { draft ||= { v: {}, L: {} }; };
  const set = (k, v) => { touch(); draft.v[k] = v; };
  const setL = (k, v) => { touch(); draft.L[k] = v; };
  const dirty = () => !!draft;
  // unsaved changes are also kept on this device, so nothing is lost before you unlock and save
  const DKEY = () => 'hta-draft:rt:' + RK();
  const keepDraft = () => { try { if (draft && code) localStorage.setItem(DKEY(), JSON.stringify(draft)); } catch { /* storage off */ } };
  const dropDraft = () => { try { localStorage.removeItem(DKEY()); } catch { /* */ } };
  const loadDraft = () => { try { const x = JSON.parse(localStorage.getItem(DKEY()) || 'null'); return x && x.v ? x : null; } catch { return null; } };
  setInterval(() => { if (draft) keepDraft(); }, 3000);
  window.addEventListener('pagehide', () => { if (draft) keepDraft(); });
  const markDirty = () => { keepDraft(); const b = app.querySelector('[data-save]'); if (b) { b.disabled = false; b.classList.remove('ghost'); b.textContent = '💾 Save for the staff'; } const m = app.querySelector('.rt-msg'); if (m) { m.textContent = 'Unsaved changes'; m.classList.add('warn'); } };

  // editable text: every label and every note is one of these
  const ce = (k, def = '', cls = '', ph = '') => { const v = get(k); return `<div class="ce ${cls}" contenteditable="true" spellcheck="false" data-k="${esc(k)}" data-ph="${esc(ph)}">${window.HTAfmt ? HTAfmt.html(v ?? def) : esc(v ?? def)}</div>`; };
  const inp = (k, def = '', list = '', cls = '', ph = '') => { const v = get(k); return `<input class="rt-in ${cls}" data-k="${esc(k)}" value="${esc(v ?? def)}"${list ? ` list="${list}"` : ''} placeholder="${esc(ph)}">`; };

  // ---------- opponent facts ----------
  const tz = 'Asia/Jerusalem';
  const nextDate = () => (D?.next?.utc ? new Date(D.next.utc).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: tz }) : '');
  const nextTime = () => (D?.next?.utc ? new Date(D.next.utc).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: tz }) : '');
  const venue = () => D?.next?.venue || '';
  // players who left the club (config.json → hapoelRoster.gone, sent in plan-seed.json): never in any squad list
  const nk = (n) => String(n || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z ]/g, ' ').split(/\s+/).filter(Boolean).sort().join(' '); // word order free: "German, Eugene" = "Eugene German"
  let GONE = new Set();
  const gone = (n) => GONE.has(nk(n));
  const hapNames = () => (D?.hap?.roster || []).map((p) => p.n).filter((n) => !gone(n));
  // the whole squad: players with games (this opponent's file), + everyone on the club roster in both leagues
  // (new signings, injured, young players: plan-seed.json), + players the staff added on the Practice plan page;
  // players the staff removed there stay hidden. Positions set by the staff win.
  let SEEDR = null;
  async function loadSeed() {
    if (SEEDR) return; const m = new Map();
    for (const u of ['plan-seed.json', 'il/plan-seed.json']) { try { const j = await (await fetch(u, { cache: 'no-store' })).json(); for (const g of j.gone || []) GONE.add(nk(g)); for (const r of j.roster || []) if (r?.[0] && !m.has(r[0])) m.set(r[0], r[3] || ''); } catch { /* none */ } }
    SEEDR = m;
  }
  const ppset = () => ST?.ppset?.main || {};
  function squad() {
    const m = new Map();
    for (const p of D?.hap?.roster || []) m.set(p.n, { n: p.n, no: p.no, pos: p.pos });
    for (const [n, pos] of SEEDR || []) if (!m.has(n)) m.set(n, { n, no: '', pos });
    for (const n of ppset().extra || []) if (!m.has(n)) m.set(n, { n, no: '', pos: '' });
    const hide = ppset().hide || [];
    return [...m.values()].filter((p) => !hide.includes(p.n) && !gone(p.n)).map((p) => ({ ...p, pos: ppset().pos?.[p.n] || p.pos }));
  }
  const oppNames = () => (D?.players || []).map((p) => p.n);
  const lists = () => `<datalist id="rt-hap">${squad().map((p) => p.n).map((n) => `<option value="${esc(n)}">`).join('')}</datalist><datalist id="rt-opp">${(D?.players || []).map((p) => `<option value="${esc(p.n)}">#${esc(p.no || '')}</option>`).join('')}</datalist>`;

  // ---------- page frame (screen and PDF) ----------
  const page = (doc, titleDef, body, orient = 'l', tag = '', pageKey = '') => `<section class="rt-page rt-${orient}">
<div class="rt-top">${D.hapCrest ? `<img src="${esc(D.hapCrest)}" alt="">` : ''}<div class="rt-tt">${ce(doc + '.kicker', 'HAPOEL TEL AVIV', 'rt-kick')}${ce((pageKey || doc) + '.title', titleDef, 'rt-title')}</div>
${tag}<div class="rt-opp"><b>${esc(D.name)}</b><span>${esc([nextDate(), nextTime(), D.next ? (D.next.home ? 'HOME' : 'AWAY') : ''].filter(Boolean).join(' · '))}</span></div>${D.crest ? `<img src="${esc(D.crest)}" alt="">` : ''}</div>
${body}
<div class="rt-ft"><span>Prepared by Danny Danieli, Head of Scouting. Confidential: staff only.</span><span>${esc(D.comp)}</span></div></section>`;
  const head = (k, def) => `<div class="rt-h">${ce(k, def)}</div>`;
  const labRow = (lk, ldef, vk, ph = '') => `<div class="rt-lr">${ce(lk, ldef, 'rt-lab')}${ce(vk, '', 'rt-val', ph)}</div>`;
  const infoRow = (doc) => `<div class="rt-info">${[['opp', 'OPPONENT', D.name], ['date', 'DATE', nextDate()], ['time', 'TIP-OFF', nextTime()], ['venue', 'CITY / VENUE', venue()]].map(([k, l, v]) => `<div>${ce(`${doc}.l.${k}`, l, 'rt-il')}${ce(`${doc}.${k}`, v, 'rt-iv')}</div>`).join('')}</div>`;

  // ---------- GAME PLAN ----------
  function gamePlan() {
    const D1 = [['general', 'GENERAL'], ['trans', 'TRANSITION DEFENSE'], ['pr5', 'P&R WITH 5'], ['pr4', 'P&R WITH 4'], ['post', 'LOW POST'], ['pin', 'PIN DOWNS / STAGGER'], ['other', 'OTHER']];
    const O1 = [['general', 'GENERAL'], ['trans', 'TRANSITION'], ['pr5', 'P&R WITH 5'], ['pr4', 'P&R WITH 4'], ['offs', 'OFF-BALL SCREENS'], ['inside', 'INSIDE PLAY'], ['other', 'OTHER']];
    const pos = ['PG', 'SG', 'SF', 'PF', 'C'];
    const body = `${infoRow('gp')}
<div class="rt-2"><div>${head('gp.l.keys', 'KEYS TO WIN')}${[1, 2, 3, 4].map((i) => `<div class="rt-lr">${ce('gp.l.k' + i, String(i), 'rt-lab rt-num')}${ce('gp.k' + i, '', 'rt-val', 'Key to win…')}</div>`).join('')}</div>
<div>${head('gp.l.mu', 'STARTING MATCHUPS')}<div class="rt-mu rt-muh">${ce('gp.l.mpos', 'POS', 'rt-lab')}${ce('gp.l.mno', '#', 'rt-lab')}${ce('gp.l.mthem', 'THEIR PLAYER', 'rt-lab')}${ce('gp.l.mus', 'OUR PLAYER', 'rt-lab')}</div>
${pos.map((p, i) => `<div class="rt-mu">${ce('gp.l.p' + i, p, 'rt-pos')}${inp('gp.mno' + i, '', '', 'c')}${inp('gp.mthem' + i, '', 'rt-opp', '', 'Their player')}${inp('gp.mus' + i, '', 'rt-hap', '', 'Our player')}</div>`).join('')}</div></div>
<div class="rt-2"><div>${head('gp.l.def', 'DEFENSIVE KEYS')}${D1.map(([k, l]) => labRow('gp.l.d.' + k, l, 'gp.d.' + k)).join('')}</div>
<div>${head('gp.l.off', 'OFFENSIVE KEYS')}${O1.map(([k, l]) => labRow('gp.l.o.' + k, l, 'gp.o.' + k)).join('')}</div></div>
${labRow('gp.l.adj', 'IN-GAME ADJUSTMENTS', 'gp.adj')}`;
    return page('gp', 'GAME PLAN', body, 'l');
  }

  // ---------- BENCH PLAN ----------
  const PLAYS = [['trans', 'TRANSITION'], ['top', 'TOP SERIES'], ['side', 'SIDE SERIES'], ['horns', 'HORNS'], ['zip', 'ZIP SERIES'], ['s40', '40 SERIES'], ['short', 'SHORT PLAYS'], ['post', 'LOW POST'], ['zone', 'VS. ZONE']];
  function playsBox(doc, title, cats, n = 2) {
    return `<div>${head(doc + '.l.plays', title)}${cats.map(([k, l]) => `<div class="rt-pl">${ce(`${doc}.l.pc.${k}`, l, 'rt-lab')}<div class="rt-pll">${Array.from({ length: n }, (_, i) => `<div class="rt-plr"><span class="rt-ck${get(`${doc}.pk.${k}.${i}`) ? ' on' : ''}" data-tog="${doc}.pk.${k}.${i}">✓</span>${ce(`${doc}.p.${k}.${i}`, '', 'rt-val1', 'Play')}</div>`).join('')}</div></div>`).join('')}</div>`;
  }
  const special = (doc) => `<div>${head(doc + '.l.sp', 'SPECIAL SITUATIONS')}${[['sob', 'SOB'], ['bob', 'BOB'], ['eob', 'EOB']].map(([k, l]) => `<div class="rt-pl">${ce(`${doc}.l.sp.${k}`, l, 'rt-lab rt-red')}<div class="rt-pll">${[0, 1].map((i) => `<div class="rt-plr">${ce(`${doc}.sp.${k}.${i}`, '', 'rt-val1', 'Play')}</div>`).join('')}</div></div>`).join('')}</div>`;

  // one page per practice plan: lay each page out at its print width, and if it is taller than the sheet, zoom it down
  function fitPages() {
    app.classList.add('rt-fitm');
    app.querySelectorAll('.rt-page.rt-p').forEach((pg) => { pg.style.removeProperty('--z'); const h = pg.scrollHeight + 40, base = pg.classList.contains('rt-rotp') ? 0.603 : 0.705, maxH = (pg.classList.contains('rt-rotp') ? 1785 : 1525) - 25; if (h > maxH) pg.style.setProperty('--z', String(+(base * maxH / h).toFixed(4))); });
    app.classList.remove('rt-fitm');
  }
  window.addEventListener('beforeprint', () => { try { fitPages(); } catch { /* print anyway */ } });
  // HAPOEL OFFENSE playbook: the same table in the bench plan and in every practice plan. The staff can add, delete,
  // move and change plays and categories (✎ Edit → Save: saved for the whole staff). ✓ marks plays for this game/practice.
  const PB_DEF = [
    ['TRANSITION', [['2 ↑', '(face)', 'Flow: Side/4; Step/5', 'Elijah – Vasa – Jared'], ['HEAD', '(shirt)', 'Double away: Mid/5', 'Vasa – Elijah – Jared – AB']]],
    ['PICK AND ROLL', [['25', '(shirt; chase)', 'Zip-Mid/5; Pop + Side/5', 'Elijah – Vasa – Jared – AB'], ['NOSE', '', 'Side/4; Step/5', '✱'], ['NOSE 5', '', 'Side/5; Step/4', '✱'], ['HORNS SIDE', '(shirt)', 'Angle/5', '✱'], ['HORNS CIRCLE', '', 'Pop + DHO-Mid/5', '✱'], ['3 ↑', '(shirt)', 'Step/5', '✱'], ['24', '', 'Zip/4 (Pop/short roll)', 'Zach – Tomer – Ish'], ['12', '', 'Spanish (2 sets)', '✱'], ['14', '(X)', 'Spanish (4 sets)', '✱']]],
    ['PINDOWNS', [['NOSE PUSH', '', 'Iverson + double exit', 'AB; Elijah'], ['HEAD PUSH', '', 'Double away + double exit', 'AB; Elijah']]],
    ['POST-UP & SEAL', [['24/25 POST', '', 'Zip / Post-up 5/4', 'Dan – Tai – Zach – Tomer'], ['12 X', '', 'Spanish; Post-up 4 vs X', 'Dan – Tai – Zach – Tomer'], ['14 SEAL', '', 'Spanish; Seal 5', 'Dan – Tai']]],
    ['QUICK PLAYS', [['THUMB UP', '', 'Mid/5', '✱'], ['THUMB 2', '', 'Angle 2-1/5', '✱'], ['THUMB DOWN', '', 'Iso 1/2', '✱'], ['THUMB 4', '', 'Knock off – P/pop/4', 'Zach – Tomer – Ish']]],
    ['SOB', [['24-25', '(chase-post)', 'Zip/Mid or post-up w 5/4', '✱'], ['3 ↑', '(shirt)', 'Floppy + Step', '✱']]],
    ['BOB', [['12', '', 'Stepper/4 + Spanish/5', '✱'], ['THUMB', '', 'Back pick/4 – DHO/5', '✱'], ['BIG 3', '', 'Short clock; Flare x2', '']]],
    ['SPECIAL SITUATIONS', [['SPECIAL 5', '', 'Press breaker + quick', '✱'], ['SPECIAL 3', '', 'Full court actions', '✱'], ['JUMP BALL', '', 'Back pick/5', 'Dan – Tai']]],
  ];
  const pbDefault = () => ({ cats: PB_DEF.map(([n, R], ci) => ({ id: 'c' + ci, n, rows: R.map(([c, x, a, pl], ri) => ({ id: `p${ci}_${ri}`, c, x, a, pl })) })) });
  const pbMaster = () => ppset().pb || pbDefault();
  let pbEd = null; // the copy being edited (null = view)
  function playbook(doc) {
    const P = pbEd || pbMaster(), ed = !!pbEd;
    const inp = (ci, ri, k, v, ph) => `<input class="rt-pbin" data-pbf="${ci}|${ri}|${k}" value="${esc(v || '')}" placeholder="${ph}">`;
    const rows = P.cats.map((C, ci) => C.rows.map((r, ri) => `<tr>${ri === 0 ? `<th rowspan="${C.rows.length + (ed ? 1 : 0)}" class="rt-pbt">${ed ? `<input class="rt-pbin cat" data-pbc="${ci}" value="${esc(C.n)}"><span class="rt-pbct"><button type="button" data-pbop="cup|${ci}" title="Category up">▲</button><button type="button" data-pbop="cdown|${ci}" title="Category down">▼</button><button type="button" data-pbop="cdel|${ci}" title="Delete category">✕</button></span>` : esc(C.n)}</th>` : ''}
<td class="rt-pbcall">${ed ? `${inp(ci, ri, 'c', r.c, 'CALL')}${inp(ci, ri, 'x', r.x, '(note)')}` : `${!ed ? `<span class="rt-ck${get(`${doc}.pbk.${r.id}`) ? ' on' : ''} rt-pbck" data-tog="${doc}.pbk.${r.id}">✓</span>` : ''}<b>${esc(r.c)}</b>${r.x ? ` ${esc(r.x)}` : ''}`}</td>
<td class="rt-pba">${ed ? inp(ci, ri, 'a', r.a, 'Action') : esc(r.a)}</td><td class="rt-pbp${r.pl === '✱' ? ' all' : ''}">${ed ? `${inp(ci, ri, 'pl', r.pl, 'Players or ✱')}<span class="rt-pbct"><button type="button" data-pbop="up|${ci}|${ri}" title="Up">▲</button><button type="button" data-pbop="down|${ci}|${ri}" title="Down">▼</button><button type="button" data-pbop="del|${ci}|${ri}" title="Delete play">✕</button></span>` : esc(r.pl)}</td></tr>`).join('') + (ed ? `<tr class="rt-pbadd"><td colspan="3"><button type="button" class="rt-plus" data-pbop="add|${ci}">+ Play in ${esc(C.n)}</button></td></tr>` : '') + (!C.rows.length ? `<tr><th class="rt-pbt">${ed ? `<input class="rt-pbin cat" data-pbc="${ci}" value="${esc(C.n)}"><span class="rt-pbct"><button type="button" data-pbop="cdel|${ci}">✕</button></span>` : esc(C.n)}</th><td colspan="3">${ed ? `<button type="button" class="rt-plus" data-pbop="add|${ci}">+ Play</button>` : '—'}</td></tr>` : '') + `<tr class="rt-pbgap"><td colspan="4"></td></tr>`).join('');
    const bar = ed ? `<span class="no-print rt-pbbar"><button type="button" class="rt-tb" data-pbop="addcat">+ Category</button><button type="button" class="rt-tb" data-pbop="reset">Original list</button><button type="button" class="rt-tb" data-pbop="cancel">Cancel</button><button type="button" class="rt-tb on" data-pbop="save">Save ✓</button></span>` : `<span class="no-print rt-pbbar"><button type="button" class="rt-tb" data-pbop="edit">✎ Edit plays</button></span>`;
    return `<div class="rt-pb"><div class="rt-pbh"><img src="/hapoel-crest.png" alt="" onerror="this.remove()"><div><small>HAPOEL TEL AVIV</small><b>HAPOEL OFFENSE</b></div>${bar}</div>
<table class="rt-pbtab"><thead><tr><th>PLAY TYPE</th><th>PLAY CALL</th><th>ACTION</th><th>PLAYERS</th></tr></thead><tbody>${rows}</tbody></table>${ed ? '<p class="no-print rt-hint">Players: names, or ✱ for everyone. Save keeps the list for every bench plan and practice plan, for the whole staff.</p>' : ''}</div>`;
  }
  async function pbSave() {
    if (!ST) { msg = 'Unlock with the team password to save the plays'; render(); return; }
    if (!S?.canSave?.()) { msg = 'Connect this device to save (Scouting page → Connect this device)'; render(); return; }
    const v = structuredClone(pbEd); msg = 'Saving the plays…'; render();
    try { ST = await S.save((pl) => { pl.ppset ||= {}; const x = pl.ppset.main || { id: 'main', nick: {}, extra: [], hide: [], calls: {} }; x.pb = v; x.updatedAt = nowIso(); pl.ppset.main = x; }, 'Hapoel offense plays'); pbEd = null; msg = '✓ Plays saved for every bench plan and practice plan'; } catch (e) { msg = 'Not saved: ' + e.message; }
    render();
  }
  // BENCH PLAN: every section, row, category and play can be edited, added, moved or deleted (layout in L 'bp.lay').
  // Built-in sections keep their old keys, so plans written before still show.
  const BP_DEF = [['mu', 'MATCHUPS'], ['pr', 'P&R COVERAGE'], ['alt', 'ALTERNATIVES'], ['ft', 'FREE THROWS']];
  const BP_OFF = [['open', 'OPENING SETS'], ['targets', 'TARGETS'], ['drop', 'VS. DROP'], ['switch', 'VS. SWITCHES'], ['show', 'VS. SHOW'], ['rot', 'ROTATION']];
  const BP_SP = [['sob', 'SOB'], ['bob', 'BOB'], ['eob', 'EOB']];
  const BP_TITLE = { def: 'DEFENSE', off: 'OFFENSE', fouls: 'FOULS & TIMEOUTS', rot: 'ROTATION PLAN', plays: 'PLAYS', sp: 'SPECIAL SITUATIONS' };
  const BP_HEADK = { def: 'bp.l.def', off: 'bp.l.off', fouls: 'bp.l.fouls', rot: 'bp.l.lu', plays: 'bp.l.plays', sp: 'bp.l.sp' };
  const bpLayDef = () => ({ cols: [['def', 'off', 'fouls'], ['rot', 'plays', 'sp']], secs: {
    def: { t: 'rows', rows: BP_DEF.map((x) => x[0]) }, off: { t: 'rows', rows: BP_OFF.map((x) => x[0]) }, fouls: { t: 'fouls' }, rot: { t: 'rot' },
    plays: { t: 'plays', cats: PLAYS.map((x) => x[0]), rows: PLAYS.flatMap(([k]) => [0, 1].map((i) => ({ id: `${k}.${i}`, k }))) },
    sp: { t: 'sp', cats: BP_SP.map((x) => x[0]), rows: BP_SP.flatMap(([k]) => [0, 1].map((i) => ({ id: `${k}.${i}`, k }))) } } });
  const bpLay = () => getL('bp.lay') || bpLayDef();
  const bpMut = (fn) => { const x = structuredClone(bpLay()); fn(x); setL('bp.lay', x); markDirty(); render(); };
  const bpRowK = (sec, r) => (sec === 'def' ? [`bp.l.d.${r}`, `bp.d.${r}`] : sec === 'off' ? [`bp.l.o.${r}`, `bp.o.${r}`] : [`bp.l.s.${sec}.${r}`, `bp.s.${sec}.${r}`]);
  const bpRowDef = (sec, r) => ((sec === 'def' ? BP_DEF : sec === 'off' ? BP_OFF : []).find((x) => x[0] === r) || [r, 'NEW ROW'])[1];
  const bpCatK = (sec, k) => (sec === 'plays' ? `bp.l.pc.${k}` : sec === 'sp' ? `bp.l.sp.${k}` : `bp.l.c.${sec}.${k}`);
  const bpCatDef = (sec, k) => ((sec === 'plays' ? PLAYS : sec === 'sp' ? BP_SP : []).find((x) => x[0] === k) || [k, 'NEW CATEGORY'])[1];
  const bpPlayK = (sec, id) => (sec === 'plays' ? [`bp.p.${id}`, `bp.pk.${id}`] : sec === 'sp' ? [`bp.sp.${id}`, ''] : [`bp.x.${sec}.${id}`, `bp.xk.${sec}.${id}`]);
  function benchPlan() {
    const Q = ['1Q', '2Q', '3Q', '4Q', 'OT'];
    const fouls = `<div class="rt-fo rt-foh"><span></span>${ce('bp.l.tf', 'TEAM FOULS', 'rt-lab')}${ce('bp.l.to', 'TIMEOUTS', 'rt-lab')}</div>${Q.map((q) => `<div class="rt-fo"><span class="rt-q">${q}</span><span class="rt-fb">${[1, 2, 3, 4, 5].map((i) => `<span class="rt-ck n${get(`bp.f.${q}.${i}`) ? ' on' : ''}" data-tog="bp.f.${q}.${i}">${i}</span>`).join('')}</span><span class="rt-fb">${[1, 2].map((i) => `<span class="rt-ck n${get(`bp.t.${q}.${i}`) ? ' on' : ''}" data-tog="bp.t.${q}.${i}">T</span>`).join('')}</span></div>`).join('')}`;
    const lineups = `<div>${''}${(() => { const Qs = ['1Q', '2Q', '3Q', '4Q']; const g = (q, m) => [0, 1, 2, 3, 4].map((s) => get(`rot.g.${q}.${m}.${s}`) || '');
      if (!Qs.some((q) => Array.from({ length: 10 }, (_, m) => g(q, m).some(Boolean)).some(Boolean))) return '<p class="rt-rpe">No rotation yet: build it on the Rotations page and it shows here.</p>';
      return `<div class="rt-rph"><span>MIN</span>${['PG', 'SG', 'SF', 'PF', 'C'].map((p) => `<span>${p}</span>`).join('')}</div>` + Qs.map((q) => { const st = []; for (let m = 0; m < 10; m++) { const A = g(q, m), k = A.join('|'), L = st[st.length - 1]; if (L && L.k === k) L.to = m; else st.push({ k, A, from: m, to: m }); }
        let prev = null; return `<div class="rt-rpq"><span class="rt-q">${q}</span><div>${st.map((x) => { const r = `<div class="rt-rp"><span class="rt-rpm">${x.from === x.to ? `${10 - x.from}'` : `${10 - x.from}'–${10 - x.to}'`}</span>${x.A.map((n, i) => `<span class="${prev && n && !prev.includes(n) ? 'new' : ''}">${n ? esc(short(n)) : '—'}</span>`).join('')}</div>`; prev = x.A; return r; }).join('')}</div></div>`; }).join(''); })()}</div>`;
    const Lay = bpLay();
    const secHtml = (id, ci, si, n) => { const S = Lay.secs[id]; if (!S) return '';
      const ctl = `<span class="no-print rt-bpc"><button type="button" class="rt-bpb" data-bp="up|${id}" title="Move up"${si ? '' : ' disabled'}>▲</button><button type="button" class="rt-bpb" data-bp="down|${id}" title="Move down"${si < n - 1 ? '' : ' disabled'}>▼</button><button type="button" class="rt-bpb" data-bp="col|${id}" title="Move to the other column">${ci ? '◀' : '▶'}</button><button type="button" class="rt-bpb del" data-bp="delsec|${id}" title="Delete this section">✕</button></span>`;
      const hd = `<div class="rt-h rt-bph">${ce(BP_HEADK[id] || `bp.l.s.${id}`, BP_TITLE[id] || 'NEW SECTION')}${ctl}</div>`;
      let inner = '';
      if (S.t === 'rows') inner = S.rows.map((r) => { const [lk, vk] = bpRowK(id, r); return `<div class="rt-lr rt-lrx">${ce(lk, bpRowDef(id, r), 'rt-lab')}${ce(vk, '', 'rt-val')}<button type="button" class="no-print rt-x" data-bp="delrow|${id}|${esc(r)}" title="Delete this row">✕</button></div>`; }).join('') + `<p class="no-print rt-add"><button type="button" class="rt-plus" data-bp="addrow|${id}">+ Row</button></p>`;
      else if (S.t === 'fouls') inner = fouls;
      else if (S.t === 'rot') inner = lineups.replace(/^<div>/, '<div>');
      else if (S.t === 'plays') inner = playbook('bp');
      else inner = S.cats.map((k) => { const R = S.rows.filter((r) => r.k === k), chk = S.t !== 'sp'; return `<div class="rt-pl">${ce(bpCatK(id, k), bpCatDef(id, k), 'rt-lab' + (S.t === 'sp' ? ' rt-red' : ''))}<div class="rt-pll">${R.map((r) => { const [pk, ck] = bpPlayK(id, r.id); return `<div class="rt-plr">${chk ? `<span class="rt-ck${get(ck) ? ' on' : ''}" data-tog="${ck}">✓</span>` : ''}${ce(pk, '', 'rt-val1', 'Play')}<button type="button" class="no-print rt-x" data-bp="delplay|${id}|${esc(r.id)}" title="Delete this play">✕</button></div>`; }).join('')}
<div class="rt-plr no-print rt-pla"><button type="button" class="rt-plus" data-bp="addplay|${id}|${esc(k)}">+ Play</button><button type="button" class="rt-plus" data-bp="delcat|${id}|${esc(k)}">✕ Category</button></div></div></div>`; }).join('') + `<p class="no-print rt-add"><button type="button" class="rt-plus" data-bp="addcat|${id}">+ Category</button></p>`;
      return `<div class="rt-bps">${hd}${inner}</div>`; };
    const missing = ['def', 'off', 'fouls', 'rot', 'plays', 'sp'].filter((x) => !Lay.cols.flat().includes(x));
    const adder = (ci) => `<div class="no-print rt-bpadd"><select data-bpnew="${ci}"><option value="">+ Add a section…</option><option value="rows">Notes (label + text rows)</option><option value="plays">Plays list (categories + plays)</option>${missing.map((x) => `<option value="re:${x}">Bring back: ${BP_TITLE[x]}</option>`).join('')}</select></div>`;
    const cols = Lay.cols.map((C, ci) => `<div>${C.map((id, si) => secHtml(id, ci, si, C.length)).join('')}${adder(ci)}</div>`).join('');
    const body = `${infoRow('bp')}<div class="rt-2 rt-bp">${cols}</div><p class="no-print rt-add"><button type="button" class="btn ghost small" data-bp="reset">↺ Standard layout</button> <span class="rt-hint">Click any title or label to change its text. ✕ deletes, + adds, ▲ ▼ ◀ ▶ move a section.</span></p>`;
    return page('bp', 'BENCH PLAN', body, 'p', `<div class="rt-tag">${ce('bp.tag', 'GAME DAY', 'rt-tagt')}</div>`);
  }
  function bpAct(a) {
    const [op, sec, arg] = a.split('|');
    if (op === 'reset') { if (confirm('Go back to the standard bench-plan layout? What you wrote in the standard rows stays.')) { setL('bp.lay', bpLayDef()); markDirty(); render(); } return; }
    if (op === 'delsec') { if (confirm('Delete this whole section?')) bpMut((L) => { L.cols = L.cols.map((C) => C.filter((x) => x !== sec)); if (!['def', 'off', 'fouls', 'rot', 'plays', 'sp'].includes(sec)) delete L.secs[sec]; }); return; }
    if (op === 'up' || op === 'down') return bpMut((L) => { const C = L.cols.find((c) => c.includes(sec)), i = C.indexOf(sec), j = i + (op === 'up' ? -1 : 1); if (j < 0 || j >= C.length) return; [C[i], C[j]] = [C[j], C[i]]; });
    if (op === 'col') return bpMut((L) => { const ci = L.cols.findIndex((c) => c.includes(sec)); L.cols[ci] = L.cols[ci].filter((x) => x !== sec); L.cols[1 - ci].push(sec); });
    if (op === 'addrow') return bpMut((L) => { L.secs[sec].rows.push('r' + uid()); });
    if (op === 'delrow') { if (confirm('Delete this row?')) bpMut((L) => { L.secs[sec].rows = L.secs[sec].rows.filter((r) => r !== arg); }); return; }
    if (op === 'addplay') return bpMut((L) => { const P = L.secs[sec], at = P.rows.map((r) => r.k).lastIndexOf(arg); P.rows.splice(at < 0 ? P.rows.length : at + 1, 0, { id: 'x' + uid(), k: arg }); });
    if (op === 'delplay') { if (confirm('Delete this play?')) bpMut((L) => { L.secs[sec].rows = L.secs[sec].rows.filter((r) => r.id !== arg); }); return; }
    if (op === 'addcat') return bpMut((L) => { const k = 'c' + uid(); L.secs[sec].cats.push(k); L.secs[sec].rows.push({ id: 'x' + uid(), k }); });
    if (op === 'delcat') { if (confirm('Delete this category and its plays?')) bpMut((L) => { const P = L.secs[sec]; P.cats = P.cats.filter((c) => c !== arg); P.rows = P.rows.filter((r) => r.k !== arg); }); }
  }
  function bpNew(ci, v) {
    if (!v) return;
    bpMut((L) => { if (v.startsWith('re:')) { const id = v.slice(3); L.secs[id] ||= bpLayDef().secs[id]; L.cols[ci].push(id); return; }
      const id = 'n' + uid(); L.secs[id] = v === 'rows' ? { t: 'rows', rows: ['r' + uid()] } : { t: 'plays2', cats: ['c' + uid()], rows: [] }; if (v !== 'rows') L.secs[id].rows.push({ id: 'x' + uid(), k: L.secs[id].cats[0] }); L.cols[ci].push(id); });
  }

  // ---------- PRACTICE PLANS ----------
  const SESS = [['TAPED', ['VIDEO', 'WT', 'WARM UP', '5-ON-0', 'D: 1/2', 'O: 1/2', 'O: ½+1', 'WATER BREAK', 'D: 1/2', 'SHOOT']], ['TAPED', ['WT', 'WARM UP', '5-ON-0', 'D: ½+1', 'D: 1/2', 'O: 1/2', 'WATER BREAK', 'HC', 'D: 1/2', 'O: ½+1', 'SHOOT']],
    ['TAPED', ['WT', 'WARM UP', '5-ON-0', 'D: ½+1', 'D: 1/2', 'O: ½+1', 'WATER BREAK', 'O: 1/2', 'D: 1/2', 'SHOOT']], ['PRE-GAME', ['VID + WT', 'WARM UP', '5-ON-0', 'SHOOT', 'D: 1/2', 'SHOOT']],
    ['RECOVERY', ['VID + WT', 'WARM UP', '5-ON-0', 'D: 1/2', 'WATER BREAK', '5-ON-0', 'D: 1/2', 'SHOOT']], ['PRE-GAME', ['VIDEO', 'WT', 'WARM UP', '5-ON-0', 'SHOOT', 'D: 1/2', 'SHOOT']],
    ['UNTAPED', ['MEET', 'OBJECTIVES', 'WT', 'WARM UP', '5-ON-0', 'DEF', 'SHOOT', 'WATER BREAK', 'D: 1/2', 'D: 1/2', 'SHOOT']]];
  const sessions = () => getL('pp.sessions') || SESS.map((s, i) => ({ id: 's' + (i + 1), tag: s[0], blocks: s[1].map((n, j) => ({ id: `b${j}`, n })) }));
  const PCATS = PLAYS.filter(([k]) => k !== 's40');
  // active / inactive players of this session, with their photos (photos.js adds the photo to [data-photo-name])
  // ---------- practice teams: 2 or 3 teams of 3, 4 or 5 players, subs, players by position ----------
  const PPOS = { micic: 1, heidegger: 1, blatt: 1, ennis: 1, butler: 1, bryant: 2, blakeney: 2, carrington: 2, timor: 2, coffey: 3, toppin: 3, palatin: 3, fred: 3, leday: 4, wainright: 4, ginat: 4, blayzer: 4, oturu: 5, odiase: 5, caboclo: 5, segev: 5 };
  const pnorm = (x) => String(x).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const ppPos = (n, pos) => { const own = get(`pp.pos.${n}`); if (own) return +own; for (const w of pnorm(n).split(/\s+/)) if (PPOS[w]) return PPOS[w]; const v = String(pos || '').toUpperCase(); return { PG: 1, SG: 2, SF: 3, PF: 4, C: 5 }[v] || (v.startsWith('G') ? 2 : v.startsWith('F') ? 3 : v.startsWith('C') ? 5 : 0); };
  const pool = (s) => {
    const m = new Map(squad().map((p) => [p.n, p]));
    for (const w of Object.keys(PPOS)) if (!gone(w) && ![...m.keys()].some((n) => pnorm(n).split(/\s+/).includes(w))) m.set(w[0].toUpperCase() + w.slice(1), { n: w[0].toUpperCase() + w.slice(1), no: '', pos: '' });
    return [...m.values()].filter((p) => !get(`pp.${s.id}.out.${p.n}`) && !gone(p.n)).map((p) => ({ ...p, k: ppPos(p.n, p.pos) }));
  };
  const short = (n) => String(n).split(' ').slice(-1)[0];
  const tsets = (s) => getL(`pp.${s.id}.tsets`) || [{ n: 3, sz: 5, t: [] }];
  const tsMut = (sid, fn) => { const s = sessOf(sid), L = structuredClone(tsets(s)); fn(L); setL(`pp.${sid}.tsets`, L); markDirty(); render(); };
  const SLOTS = { 5: [1, 2, 3, 4, 5], 4: [1, 2, 4, 5], 3: [1, 3, 5] }, NEARP = { 1: [2], 2: [1, 3], 3: [2, 4], 4: [3, 5], 5: [4] };
  function teamsBox(s) {
    const P = pool(s), T = tsets(s), tc = TCOL3.map((c) => c[1]), tt = TCOL3.map((c) => c[2]);
    return `<div class="rt-tsw${T.length < 2 ? ' one' : ''}" data-tsw="${esc(s.id)}">${T.map((x, k) => {
      const team = (i) => x.t[i] || { p: [], s: [] }, where = (n) => { for (let i = 0; i < x.n; i++) { if (team(i).p.includes(n)) return [i, 0]; if (team(i).s.includes(n)) return [i, 1]; } return (x.sub || []).includes(n) ? [0, 1] : null; };
      const byP = (L) => [...L].sort((a, b) => (ppPos(a) || 9) - (ppPos(b) || 9));
      const cols = Array.from({ length: x.n }, (_, i) => { const t = team(i); return `<div class="rt-tsc"><div class="rt-tsh${i === 1 ? ' wh' : ''}" style="background:${tc[i]};color:${tt[i]}">${ce(`pp.l.tm${i + 1}`, TCOL3[i][0], 'rt-lab')}<small>${t.p.length}/${x.sz}</small></div>${byP(t.p).map((n) => `<div class="rt-tsp"><i>${ppPos(n) || '–'}</i>${esc(short(n))}</div>`).join('') || '<div class="rt-tsp rt-none">—</div>'}${t.s.length ? `<div class="rt-tss"><b>SUBS</b> ${byP(t.s).map((n) => `${esc(short(n))} <i>${ppPos(n) || ''}</i>`).join(', ')}</div>` : ''}</div>`; }).join('');
      const chip = (p) => { const w = where(p.n); return `<button type="button" class="rt-tch${w ? ' on' : ''}" style="${w ? `--tc:${tc[w[0]]}` : ''}" data-tsp="${esc(s.id)}|${k}|${esc(p.n)}" title="Tap: team 1 → team 2${x.n > 2 ? ' → team 3' : ''} → subs → out">${esc(short(p.n))}${w ? `<small>T${w[0] + 1}${w[1] ? ' sub' : ''}</small>` : ''}</button>`; };
      const rows = [1, 2, 3, 4, 5, 0].map((q) => [q, P.filter((p) => p.k === q)]).filter(([, L]) => L.length).map(([q, L]) => `<div class="rt-tpr"><span>${q || '–'}</span>${L.map(chip).join('')}</div>`).join('');
      return `<div class="rt-ts">${head(`pp.${s.id}.l.ts${k}`, k ? 'TEAMS ' + (k + 1) : 'TEAMS')}
<div class="no-print rt-tsctl">Teams ${[2, 3].map((v) => `<button type="button" class="rt-tb${x.n === v ? ' on' : ''}" data-tsn="${esc(s.id)}|${k}|${v}">${v}</button>`).join('')} Players ${[3, 4, 5].map((v) => `<button type="button" class="rt-tb${x.sz === v ? ' on' : ''}" data-tssz="${esc(s.id)}|${k}|${v}">${v}</button>`).join('')}<button type="button" class="btn small" data-tsauto="${esc(s.id)}|${k}">Split by position</button><button type="button" class="btn ghost small" data-tsclr="${esc(s.id)}|${k}">Clear</button>${T.length > 1 ? `<button type="button" class="btn ghost small" data-tsdel="${esc(s.id)}|${k}">✕</button>` : ''}</div>
<div class="rt-tsg" style="grid-template-columns:repeat(${x.n},1fr)">${cols}</div>${(x.sub || []).length ? `<div class="rt-tss rt-tsub"><b>SUBS</b> ${byP(x.sub).map((n) => `${esc(short(n))} <i>${ppPos(n) || ''}</i>`).join(', ')}</div>` : ''}
<div class="no-print rt-tpool">${rows}<p class="rt-hint">Tap a player: team 1 → team 2${x.n > 2 ? ' → team 3' : ''} → sub of team 1 → … → out. “Split by position” puts a ${SLOTS[x.sz].join('-')} in every team and the rest as subs. Only active players are listed.</p></div></div>`;
    }).join('')}<p class="no-print rt-add"><button type="button" class="btn ghost small" data-tsadd="${esc(s.id)}">+ Teams for another drill</button></p></div>`;
  }
  // active / inactive: active players in Guards / Forwards / Centers, in the staff's order (drag, or ◀ ▶ ▲ ▼ in Move mode);
  // the dot on each active player puts him in a team — those are the session's first TEAMS
  const TCOL3 = [['RED', '#D7102A', '#FFFFFF'], ['WHITE', '#FFFFFF', '#15171C'], ['BLACK', '#1C1D24', '#FFFFFF']];
  const RGRP = [['G', 'GUARDS', [1, 2], 2], ['F', 'FORWARDS', [3, 4], 3], ['C', 'CENTERS', [5], 5], ['?', 'NO POSITION', [0], 0]];
  const rgOf = (n, pos) => (RGRP.find((g) => g[2].includes(ppPos(n, pos))) || RGRP[3])[0];
  const rOrd = (n) => { const o = getL('pp.order') || []; const i = o.indexOf(n); return i < 0 ? 1e4 + (ppPos(n) || 9) : i; };
  let rtMove = false, rtDrag = null, rtBrush = null; // rtBrush: team index the next taps put players in, 'x' = take out
  const tIn = (s, n) => { const x = tsets(s)[0]; for (let i = 0; i < x.n; i++) { const t = x.t[i] || { p: [], s: [] }; if (t.p.includes(n)) return [i, 0]; if (t.s.includes(n)) return [i, 1]; } return (x.sub || []).includes(n) ? ['S', 1] : null; };
  // put a player in the picked team (or take him out) and repaint only the chips and the TEAMS box: the page stays still
  function assignTeam(sid, n) {
    const s = sessOf(sid), L = structuredClone(tsets(s)), x = L[0]; x.t = Array.from({ length: x.n }, (_, i) => x.t[i] || { p: [], s: [] }); x.sub ||= [];
    // with a team picked, each tap on a player: player of that team → sub of that team → out
    const k = rtBrush, st = Number.isInteger(k) ? (x.t[k].p.includes(n) ? 'p' : x.t[k].s.includes(n) ? 's' : null) : null;
    x.t.forEach((t) => { t.p = t.p.filter((m) => m !== n); t.s = t.s.filter((m) => m !== n); }); x.sub = x.sub.filter((m) => m !== n);
    if (Number.isInteger(k)) { if (st === null) x.t[k].p.push(n); else if (st === 'p') x.t[k].s.push(n); }
    setL(`pp.${sid}.tsets`, L); markDirty(); redrawRoster(s);
  }
  // redraw only this session's players box and TEAMS box (the rest of the page stays where it is)
  function redrawRoster(s) {
    const y = window.scrollY, rb = rosterBox(s), tb = teamsBox(s);
    app.querySelectorAll(`[data-rbox="${CSS.escape(s.id)}"]`).forEach((el) => { el.outerHTML = rb; });
    app.querySelectorAll(`[data-tsw="${CSS.escape(s.id)}"]`).forEach((el) => { el.outerHTML = tb; });
    window.scrollTo(0, y);
  }
  function rosterBox(s) {
    const R = squad(), off = (n) => !!get(`pp.${s.id}.out.${n}`), TC = TCOL3.map((c) => c[1]), x0 = tsets(s)[0];
    const chip = (p, act) => { const w = act ? tIn(s, p.n) : null;
      const mv = rtMove && act ? `<span class="no-print rt-pmv"><button type="button" data-rgmv="${esc(p.n)}|-1" title="To the group before">◀</button><button type="button" data-romv="${esc(p.n)}|-1" title="Up">▲</button><button type="button" data-romv="${esc(p.n)}|1" title="Down">▼</button><button type="button" data-rgmv="${esc(p.n)}|1" title="To the group after">▶</button><button type="button" class="rt-pdel" data-rdel="${esc(p.n)}" title="Remove ${esc(p.n)} from the players list">✕</button></span>` : '';
      return `<span class="rt-pcw"${act ? ` draggable="true" data-rdrag="${esc(p.n)}"` : ''}><button type="button" class="rt-pc${off(p.n) ? ' off' : ''}${w ? ' tm' + (w[0] === 1 ? ' wh' : '') : ''}" data-pout="${esc(s.id)}" data-n="${esc(p.n)}" data-photo-name="${esc(p.n)}" style="${w && w[0] !== 'S' ? `--tc:${TC[w[0]]};--tt:${TCOL3[w[0]][2]}` : w ? '--tc:#8A8F98;--tt:#fff' : ''}" title="${esc(p.n)}"><span class="rt-pcn">${esc(String(p.no || '').replace(/^0+(?=\d)/, ''))}</span><b>${esc(String(p.n).split(' ').slice(-1)[0])}</b>${p.pos ? `<small>${esc(/^(PG|SG|SF|PF|C)$/.test(p.pos) ? p.pos : String(p.pos).slice(0, 1).toUpperCase())}</small>` : ''}<em class="rt-pct">${w ? (w[0] === 'S' ? 'SUB' : TCOL3[w[0]][0] + (w[1] ? ' SUB' : '')) : ''}</em></button>${mv}</span>`; };
    const A = R.filter((p) => !off(p.n)), I = R.filter((p) => off(p.n));
    const inT = (p) => !!tIn(s, p.n), free = A.filter((p) => !inT(p)), byPp = (L) => [...L].sort((a, b) => (ppPos(a.n, a.pos) || 9) - (ppPos(b.n, b.pos) || 9) || rOrd(a.n) - rOrd(b.n));
    const trow = (lab, col, txt, L, key) => `<div class="rt-trow"><span class="rt-trl${key === 1 ? ' wh' : ''}" style="background:${col};color:${txt}">${lab} <small>${L.length}</small></span><div class="rt-pcs">${L.map((p) => chip(p, true)).join('') || `<span class="rt-none no-print">tap ${lab} above, then the players</span>`}</div></div>`;
    const teamRows = Array.from({ length: x0.n }, (_, i) => { const P = byPp(A.filter((p) => (x0.t[i]?.p || []).includes(p.n))), Sb = byPp(A.filter((p) => (x0.t[i]?.s || []).includes(p.n))), lab = TCOL3[i][0];
      return `<div class="rt-trow"><span class="rt-trl${i === 1 ? ' wh' : ''}" style="background:${TCOL3[i][1]};color:${TCOL3[i][2]}">${lab} <small>${P.length}${Sb.length ? '+' + Sb.length : ''}</small></span><div class="rt-pcs">${P.map((p) => chip(p, true)).join('') || `<span class="rt-none no-print">tap ${lab} above, then the players</span>`}${Sb.length ? `<span class="rt-subl">SUBS</span>${Sb.map((p) => chip(p, true)).join('')}` : ''}</div></div>`; }).join('') + ((x0.sub || []).length ? trow('SUBS', '#8A8F98', '#fff', byPp(A.filter((p) => (x0.sub || []).includes(p.n))), 's') : '');
    const grp = RGRP.map(([k, l]) => [k, l, free.filter((p) => rgOf(p.n, p.pos) === k).sort((a, b) => rOrd(a.n) - rOrd(b.n))]).filter(([k, , L]) => L.length || k !== '?');
    return `<div data-rbox="${esc(s.id)}">${head(`pp.${s.id}.l.ros`, 'ACTIVE / INACTIVE')}<div class="rt-ros"><div class="rt-rosl">ACTIVE (${A.length}) <span class="no-print rt-rosc"><button type="button" class="rt-tb${rtMove ? ' on' : ''}" data-rtmove="1">${rtMove ? 'Done ✓' : '⇅ Move'}</button></span></div>
<div class="no-print rt-brush"><span>Pick teams:</span>${Array.from({ length: x0.n }, (_, i) => `<button type="button" class="rt-br${i === 1 ? ' wh' : ''}${rtBrush === i ? ' on' : ''}" data-brush="${i}" style="--tc:${TC[i]};--tt:${TCOL3[i][2]}">${TCOL3[i][0]}</button>`).join('')}<button type="button" class="rt-br x${rtBrush === 'x' ? ' on' : ''}" data-brush="x">✕ Take out</button><span class="rt-brs">${[2, 3].map((v) => `<button type="button" class="rt-tb${x0.n === v ? ' on' : ''}" data-tsn="${esc(s.id)}|0|${v}">${v} teams</button>`).join('')}<button type="button" class="rt-tb" data-tsauto="${esc(s.id)}|0">Split by position</button><button type="button" class="rt-tb" data-tsclr="${esc(s.id)}|0">Clear</button></span>${rtBrush != null ? `<button type="button" class="rt-br done" data-brush="off">Done ✓</button>` : ''}<p>${rtBrush == null ? 'Tap RED, WHITE or BLACK, then tap the players: once = in the team, twice = sub of that team, three times = out. Tap Done when finished.' : rtBrush === 'x' ? 'Tap players to take them out of the teams.' : `${TCOL3[rtBrush][0]}: tap a player once = ${TCOL3[rtBrush][0]}, twice = ${TCOL3[rtBrush][0]} SUB, three times = out.`}</p></div>
${teamRows}<div class="rt-rgl rt-rest">NOT IN A TEAM</div>
${grp.map(([k, l, L]) => `<div class="rt-rgrp" data-rdropg="${k}"><div class="rt-rgl">${l} <small>(${L.length})</small></div><div class="rt-pcs">${L.map((p) => chip(p, true)).join('') || '<span class="rt-none no-print">drag a player here</span>'}</div></div>`).join('')}
<div class="rt-rosl out">INACTIVE (${I.length})</div><div class="rt-pcs">${I.map((p) => chip(p, false)).join('') || '<span class="rt-none">—</span>'}</div><p class="no-print rt-hint">Tap a player to move him between active and inactive (while no team is picked). The teams you pick here are the TEAMS below. Drag a player to another group or before another player, or use ⇅ Move (✕ there removes a player; ↺ brings him back). ${R.length} players.</p>
<div class="no-print rt-addpl"><input class="rt-in" data-addpl="1" placeholder="Missing a player? Write his name + Enter"><button type="button" class="btn ghost small" data-addplb="1">+ Add player</button>${rtMove ? '' : '<button type="button" class="btn ghost small" data-rtmove="1">✕ Remove players</button>'}</div>${(ppset().hide || []).filter((n) => !gone(n)).length ? `<div class="no-print rt-hint"><b>Removed:</b> ${(ppset().hide || []).filter((n) => !gone(n)).map((n) => `<button type="button" class="rt-tb" data-rback="${esc(n)}" title="Bring ${esc(n)} back">↺ ${esc(String(n).split(' ').slice(-1)[0])}</button>`).join(' ')}</div>` : ''}</div>
${labRow('pp.l.out', 'OUT / LIMITED', `pp.${s.id}.out`)}</div>`;
  }
  // matchups of this session: our player vs their player, a note, ◎ = defensive target
  const muL = (s) => getL(`pp.${s.id}.mu`) || [];
  function muBox(s) {
    const L = muL(s);
    return `<div class="rt-mub">${head(`pp.${s.id}.l.mu`, 'MATCHUPS')}${L.length ? `<div class="rt-pm rt-pmh">${ce('pp.l.mus', 'OUR PLAYER', 'rt-lab')}<span></span>${ce('pp.l.mthem', 'THEIR PLAYER', 'rt-lab')}${ce('pp.l.mnote', 'NOTE', 'rt-lab')}<span></span></div>` : ''}
${L.map((m, j) => { const k = `pp.${s.id}.mu.${m.id}`, t = !!get(k + '.tgt'); return `<div class="rt-pm">${inp(k + '.us', '', 'rt-hap', '', 'Our player')}<span class="rt-vs">VS</span>${inp(k + '.them', '', 'rt-opp', '', 'Their player')}${inp(k + '.note', '', '', '', 'Note')}<span class="rt-pmc"><span class="rt-tg${t ? ' on' : ''}" data-tog="${k}.tgt" title="Defensive target">◎</span><button type="button" class="no-print rt-x" data-mudel="${s.id}|${j}" title="Remove this matchup">✕</button></span></div>`; }).join('')}
<p class="no-print rt-add"><button type="button" class="btn ghost small" data-muadd="${s.id}">+ Add a matchup</button></p></div>`;
  }
  // plays to run: categories and plays can be added and deleted (old saved plays keep their place: ids "<category>.<0|1>")
  const playsL = (s) => getL(`pp.${s.id}.plays`) || { cats: PCATS.map(([k]) => k), rows: PCATS.flatMap(([k]) => [0, 1].map((i) => ({ id: `${k}.${i}`, k }))) };
  const catDef = (k) => (PCATS.find((c) => c[0] === k) || [k, 'NEW CATEGORY'])[1];
  function playsDyn(s) {
    const doc = `pp.${s.id}`, P = playsL(s);
    return `<div>${head(doc + '.l.plays', 'PLAYS TO RUN')}${P.cats.map((k) => { const R = P.rows.filter((r) => r.k === k); return `<div class="rt-pl">${ce(`${doc}.l.pc.${k}`, catDef(k), 'rt-lab')}<div class="rt-pll">${R.map((r) => `<div class="rt-plr"><span class="rt-ck${get(`${doc}.pk.${r.id}`) ? ' on' : ''}" data-tog="${doc}.pk.${r.id}">✓</span>${ce(`${doc}.p.${r.id}`, '', 'rt-val1', 'Play')}<button type="button" class="no-print rt-x" data-pldel="${s.id}|${esc(r.id)}" title="Delete this play">✕</button></div>`).join('')}
<div class="rt-plr no-print rt-pla"><button type="button" class="rt-plus" data-pladd="${s.id}|${esc(k)}">+ Play</button><button type="button" class="rt-plus" data-pcdel="${s.id}|${esc(k)}">✕ Category</button></div></div></div>`; }).join('')}
<p class="no-print rt-add"><button type="button" class="btn ghost small" data-pcadd="${s.id}">+ Add a category</button></p></div>`;
  }
  // practice library: saved practice sessions shared by the staff (encrypted store, record type "pplib")
  const lib = () => Object.values(ST?.pplib || {}).filter((x) => !x.deleted).sort((a, b) => (b.savedAt || '').localeCompare(a.savedAt || ''));
  function libPanel() {
    if (!ST) return `<div class="no-print rt-libp"><div class="rt-h">PRACTICE LIBRARY</div><p class="small">Unlock with the team password to see and use the saved practices.</p></div>`;
    const L = lib();
    return `<div class="no-print rt-libp"><div class="rt-h">PRACTICE LIBRARY <small>saved practices for every opponent · shared by the staff, encrypted</small></div>${L.length ? L.map((x) => `<div class="rt-libr"><div><b>${esc(x.name)}</b><span>${esc(x.opp || '')} · ${(x.sess?.blocks || []).length} drills · saved ${esc(new Date(x.savedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }))}</span></div><button type="button" class="btn small" data-libadd="${esc(x.id)}">+ Add to this routine</button><button type="button" class="btn ghost small" data-libdel="${esc(x.id)}">Delete</button></div>`).join('') : '<p class="small">Nothing saved yet. Use “☆ Save to practice library” under any session.</p>'}</div>`;
  }
  function practice(s, si, n) {
    const B = s.blocks, total = B.reduce((a, b) => a + (Number(get(`pp.${s.id}.${b.id}.min`)) || 0), 0), skip = !!get(`pp.${s.id}.skip`);
    // times: type the first start (e.g. 10:00) and the minutes — every next drill starts when the one before ends; a time you type yourself wins
    const tm = (v) => { const m = /^(\d{1,2})[:.]?(\d{2})$/.exec(String(v || '').trim()); return m ? +m[1] * 60 + +m[2] : null; };
    const hm = (x) => `${String(Math.floor(x / 60) % 24).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}`;
    let clock = null; const autoT = {};
    for (const b of B) { const own = tm(get(`pp.${s.id}.${b.id}.t`)); if (own != null) clock = own; else if (clock != null) autoT[b.id] = hm(clock); if (clock != null) clock += Number(get(`pp.${s.id}.${b.id}.min`)) || 0; }
    const rows = B.map((b, j) => {
      const water = /^WATER/i.test(get(`pp.${s.id}.${b.id}.n`) ?? b.n);
      const ctl = `<span class="rt-rc no-print"><button type="button" data-bmv="${si}|${j}|-1" title="Up">▲</button><button type="button" data-bmv="${si}|${j}|1" title="Down">▼</button><button type="button" data-bdel="${si}|${j}" title="Delete this drill">✕</button></span>`;
      return `<div class="rt-sr${water ? ' water' : ''}">${autoT[b.id] ? `<input class="rt-in c rt-auto" data-k="pp.${s.id}.${b.id}.t" value="${autoT[b.id]}" title="Worked out from the drill before. Type a time to fix it.">` : inp(`pp.${s.id}.${b.id}.t`, '', '', 'c', '00:00')}${inp(`pp.${s.id}.${b.id}.min`, '', '', 'c rt-min', 'min')}${ce(`pp.${s.id}.${b.id}.n`, b.n, 'rt-blk')}${ce(`pp.${s.id}.${b.id}.d`, '', 'rt-val', water ? '' : 'Drills & teaching points')}${ctl}</div>`;
    }).join('');
    const groups = teamsBox(s, si);
    const body = `<div class="rt-info">${[['date', 'DATE'], ['day', 'DAY'], ['session', 'SESSION'], ['start', 'START TIME']].map(([k, l]) => `<div>${ce(`pp.l.${k}`, l, 'rt-il')}${ce(`pp.${s.id}.${k}`, '', 'rt-iv')}</div>`).join('')}</div>
<div class="rt-pp"><div><div class="rt-sr rt-srh">${ce('pp.l.time', 'TIME', 'rt-lab')}${ce('pp.l.min', 'MIN', 'rt-lab')}${ce('pp.l.block', 'BLOCK', 'rt-lab')}${ce('pp.l.drills', 'DRILLS & TEACHING POINTS', 'rt-lab')}</div>${rows}
<div class="rt-sr rt-tot"><span>${ce('pp.l.total', 'TOTAL', '')}</span><b>${total || ''}</b><span></span></div>
<p class="no-print rt-add"><button type="button" class="btn ghost small" data-badd="${si}">+ Add a drill</button></p></div>
<div>${rosterBox(s)}${groups}${playbook(`pp.${s.id}`)}${special(`pp.${s.id}`)}</div></div>
<div class="no-print rt-sctl"><span class="muted small">Session ${si + 1} of ${n}</span><label class="rt-ckl"><input type="checkbox" data-skip="${s.id}"${skip ? '' : ' checked'}> In the download</label><button type="button" class="btn ghost small" data-smv="${si}|-1">▲ Move up</button><button type="button" class="btn ghost small" data-smv="${si}|1">▼ Move down</button><button type="button" class="btn ghost small" data-sdup="${si}">Copy this session</button><button type="button" class="btn ghost small" data-libsave="${si}">☆ Save to practice library</button><button type="button" class="btn ghost small" data-sdel="${si}">Remove this session</button></div>`;
    return page('pp', 'PRACTICE PLAN', body, 'p', `<div class="rt-tag">${ce(`pp.${s.id}.tag`, s.tag, 'rt-tagt')}</div>`, 'pp').replace('<section class="rt-page', `<section${skip ? ' data-skip="1"' : ''} class="rt-page`);
  }
  const practicePlans = () => { const L = sessions(); return L.map((s, i) => practice(s, i, L.length)).join('') + `<p class="no-print rt-add"><button type="button" class="btn small" data-sadd="1">+ Add a practice session</button></p>` + libPanel(); };

  // ---------- ROTATIONS ----------
  const rotNames = () => { const a = hapNames(); for (const p of squad()) if (!a.includes(p.n)) a.push(p.n); return a; }; // players with games first, then the rest of the squad (injured, new, young)
  const rotDel = () => String(get('rot.del') || '').split('|').filter(Boolean);
  const rotPlayers = () => { const del = rotDel(), d = rotNames().filter((n) => !del.includes(n)), L = Array.from({ length: Math.max(15, d.length, +get('rot.cnt') || 0) }, (_, i) => (get(`rot.n.${i}`) ?? d[i] ?? '').trim());
    // anyone in the squad still missing (e.g. a rotation saved before he joined the list) takes the first empty row, or a new one
    for (const n of d) if (!L.includes(n)) { const k = L.findIndex((x, i) => !x && get(`rot.n.${i}`) == null); if (k >= 0) L[k] = n; else L.push(n); }
    return L; };
  // the staff adds and removes players in the rotation themselves
  function rotAdd(name) { const n = String(name || '').trim().replace(/\s+/g, ' '); if (!n) return; const L = rotPlayers(); if (L.includes(n)) return;
    set('rot.del', rotDel().filter((x) => x !== n).join('|'));
    let k = L.findIndex((x) => !x); if (k < 0) { k = L.length; set('rot.cnt', String(k + 1)); }
    set(`rot.n.${k}`, n); }
  function rotRemove(i) { const n = rotPlayers()[i]; if (!n) return;
    set('rot.del', [...new Set([...rotDel(), n])].join('|')); set(`rot.n.${i}`, ''); set(`rot.st.${i}`, ''); set(`rot.pos.${i}`, ''); set(`rot.t.${i}`, '');
    for (let qi = 0; qi < 4; qi++) for (let m = 0; m < 10; m++) { const A = slots(qi, m); if (A.includes(n)) putSlots(qi, m, A.map((x) => (x === n ? '' : x))); } }
  function rotations() {
    const names = rotPlayers(), Q = ['1Q', '2Q', '3Q', '4Q'];
    const RI = rotInfo(), posOfN = (n) => RI.find((x) => x.n === n)?.pos || '';
    const on = (q, m) => [0, 1, 2, 3, 4].map((s) => get(`rot.g.${q}.${m}.${s}`) || '').filter(Boolean);
    const mins = (n, q) => Array.from({ length: 10 }, (_, m) => on(q, m).filter((x) => x === n).length).reduce((a, b) => a + b, 0);
    const hp = D.hap?.roster || [];
    const top = `<div>${head('rot.l.min', 'MINUTES BY QUARTER (from the grid below)')}<div class="rt-rt rt-rth">${['#', 'PLAYER', 'POS', ...Q, 'TOTAL'].map((l, i) => ce('rot.l.c' + i, l, 'rt-lab')).join('')}</div>
${names.map((n, i) => { const p = hp.find((x) => x.n === n); const m = Q.map((q) => (n ? mins(n, q) : 0)); const t = m.reduce((a, b) => a + b, 0); return `<div class="rt-rt">${inp(`rot.no.${i}`, p?.no || '', '', 'c')}${inp(`rot.n.${i}`, n || '', 'rt-hap', '', 'Player')}<span class="rt-calc">${n ? esc(RI.find((x) => x.n === n)?.pos || '') : ''}</span>${m.map((x) => `<span class="rt-calc">${n && x ? x : ''}</span>`).join('')}<span class="rt-calc b">${n && t ? t : ''}</span></div>`; }).join('')}
<div class="rt-rt rt-rtt"><span></span><span>TOTAL (50 per quarter)</span><span></span>${Q.map((q) => { const s = Array.from({ length: 10 }, (_, m) => on(q, m).length).reduce((a, b) => a + b, 0); return `<span class="rt-calc${s && s !== 50 ? ' bad' : ''}">${s || ''}</span>`; }).join('')}<span></span></div></div>`;
    const opts = (v, sl) => { const P = SLOT[sl], mine = names.filter((n) => n && posOfN(n) === P), rest = names.filter((n) => n && posOfN(n) !== P); return `<option value=""></option><optgroup label="${P}">${mine.map((n) => `<option${n === v ? ' selected' : ''}>${esc(n)}</option>`).join('')}</optgroup><optgroup label="Out of position">${rest.map((n) => `<option${n === v ? ' selected' : ''}>${esc(n)} (${posOfN(n) || '–'})</option>`.replace(`<option${n === v ? ' selected' : ''}>`, `<option value="${esc(n)}"${n === v ? ' selected' : ''}>`)).join('')}</optgroup>${v && !names.includes(v) ? `<option selected>${esc(v)}</option>` : ''}`; };
    const grid = (q, title) => `<div>${head(`rot.l.q${q}`, title)}<div class="rt-gr rt-grh"><span>MIN</span>${SLOT.map((p) => `<span>${p}</span>`).join('')}<span>ON</span></div>${Array.from({ length: 10 }, (_, m) => { const c = on(q, m).length; return `<div class="rt-gr"><span class="rt-q">${10 - m}'</span>${[0, 1, 2, 3, 4].map((s) => { const v = get(`rot.g.${q}.${m}.${s}`) || '', off = v && posOfN(v) && posOfN(v) !== SLOT[s]; return `<select data-k="rot.g.${q}.${m}.${s}"${off ? ' class="off"' : ''}>${opts(v, s)}</select>`; }).join('')}<span class="rt-calc${c && c !== 5 ? ' bad' : ''}">${c || ''}</span></div>`; }).join('')}</div>`;
    const body = `${top}<div class="rt-2">${grid('1Q', '1ST QUARTER')}${grid('2Q', '2ND QUARTER')}</div><div class="rt-2">${grid('3Q', '3RD QUARTER')}${grid('4Q', '4TH QUARTER')}</div>`;
    return planner() + page('rot', 'ROTATIONS', body, 'p rt-rotp');
  }
  // ---------- rotation planner (screen only): positions, target minutes, starters -> the whole 40-minute grid; drag to change ----------
  // every minute has five places: PG, SG, SF, PF, C. A player plays his own position unless you put him somewhere else.
  const QS = ['1Q', '2Q', '3Q', '4Q'], SLOT = ['PG', 'SG', 'SF', 'PF', 'C'];
  const OURPOS = { micic: 'PG', satoransky: 'PG', heidegger: 'PG', blatt: 'PG', ennis: 'PG', butler: 'PG', bryant: 'SG', blakeney: 'SG', carrington: 'SG', timor: 'SG', coffey: 'SF', toppin: 'SF', palatin: 'SF', fred: 'SF', leday: 'PF', wainright: 'PF', ginat: 'PF', blayzer: 'PF', oturu: 'C', odiase: 'C', caboclo: 'C', segev: 'C' };
  const slots = (qi, m) => [0, 1, 2, 3, 4].map((s) => get(`rot.g.${QS[qi]}.${m}.${s}`) || '');
  const lineup = (qi, m) => slots(qi, m).filter(Boolean);
  const putSlots = (qi, m, A) => { for (let s = 0; s < 5; s++) set(`rot.g.${QS[qi]}.${m}.${s}`, A[s] || ''); };
  const putLineup = putSlots;
  const posGuess = (n, lg) => { const w = String(n).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/\s+/); for (const x of w) if (OURPOS[x]) return OURPOS[x]; const l = String(lg || '').toUpperCase(); return SLOT.includes(l) ? l : l.startsWith('G') ? 'SG' : l.startsWith('F') ? 'SF' : l.startsWith('C') ? 'C' : ''; };
  const rotInfo = () => {
    const hp = D.hap?.roster || [];
    return rotPlayers().map((n, i) => {
      if (!n) return null;
      const p = hp.find((x) => x.n === n), avg = p && p.gp ? p.min / p.gp : null;
      const own = String(get(`rot.pos.${i}`) || '').toUpperCase(), pos = SLOT.includes(own) ? own : posGuess(n, own || p?.pos);
      const t = get(`rot.t.${i}`); return { i, n, pos, avg, target: t === '' || t == null ? (avg ? Math.round(avg) : 0) : Math.max(0, Math.min(40, +t || 0)), st: !!get(`rot.st.${i}`) };
    }).filter(Boolean);
  };
  const NEAR = { PG: ['SG'], SG: ['PG', 'SF'], SF: ['SG', 'PF'], PF: ['SF', 'C'], C: ['PF'] };
  function autoRotation() {
    const R = rotInfo().filter((x) => x.target > 0 || x.st);
    const miss = SLOT.filter((p) => !R.some((x) => x.pos === p));
    // each position: its players share its 40 minutes in proportion to the minutes you want
    const grp = SLOT.map((p) => { let G = R.filter((x) => x.pos === p); if (!G.length) G = R.filter((x) => NEAR[p].includes(x.pos)); const sum = G.reduce((a, x) => a + x.target, 0) || 1; return G.map((x) => ({ ...x, need: (x.target || 1) * 40 / sum })); });
    if (grp.some((G) => !G.length)) return 'Give minutes to at least one player in every position (PG, SG, SF, PF, C).';
    const played = new Map(), run = new Map(), rest = new Map(); for (const x of R) { played.set(x.n, 0); run.set(x.n, 0); rest.set(x.n, 99); }
    const cur = [null, null, null, null, null];
    for (let t = 0; t < 40; t++) {
      const qi = Math.floor(t / 10), m = t % 10, left = 40 - t, used = new Set();
      for (let s = 0; s < 5; s++) {
        const G = grp[s], need = (n) => G.find((x) => x.n === n)?.need ?? 0, pr = (n) => (need(n) - played.get(n)) / Math.max(1, left);
        const free = G.filter((x) => !used.has(x.n));
        let pick = cur[s] && !used.has(cur[s]) ? cur[s] : null;
        if (t === 0 || t === 20) pick = (free.find((x) => x.st) || [...free].sort((a, b) => b.need - a.need)[0])?.n;
        else if (t >= 37) pick = [...free].sort((a, b) => b.need - a.need)[0]?.n;
        else if (!pick || (m % 2 === 0 && (m === 0 || run.get(pick) >= 3))) {
          const best = [...free].filter((x) => x.n === pick || rest.get(x.n) >= 2).sort((a, b) => pr(b.n) - pr(a.n))[0]?.n;
          if (!pick || (best && best !== pick && (pr(best) > pr(pick) + 0.1 || need(pick) - played.get(pick) <= 0))) pick = best || pick;
        }
        if (!pick) pick = free[0]?.n || null;
        cur[s] = pick; if (pick) used.add(pick);
      }
      for (const x of R) { if (used.has(x.n)) { played.set(x.n, played.get(x.n) + 1); run.set(x.n, run.get(x.n) + 1); rest.set(x.n, 0); } else { run.set(x.n, 0); rest.set(x.n, rest.get(x.n) + 1); } }
      putSlots(qi, m, cur);
    }
    return miss.length ? `No player marked ${miss.join(', ')} — filled with the nearest position.` : '';
  }
  let rotMsg = '';
  function planner() {
    const R = rotInfo(); if (!R.length) return '';
    const mins = new Map(R.map((x) => [x.n, 0])), cnt = [], wrong = [];
    for (let t = 0; t < 40; t++) { const A = slots(Math.floor(t / 10), t % 10); cnt.push(A.filter(Boolean).length); A.forEach((n, s) => { if (!n) return; if (mins.has(n)) mins.set(n, mins.get(n) + 1); const x = R.find((r) => r.n === n); if (x && x.pos && x.pos !== SLOT[s]) wrong.push(t); }); }
    const posSum = Object.fromEntries(SLOT.map((p) => [p, R.filter((x) => x.pos === p).reduce((a, x) => a + x.target, 0)]));
    const tsum = R.reduce((a, x) => a + x.target, 0);
    const run = new Map();
    const cell = (x, t) => { const A = slots(Math.floor(t / 10), t % 10), s = A.indexOf(x.n), off = s >= 0 && x.pos && SLOT[s] !== x.pos; const c = s >= 0 ? (run.get(x.n) || 0) + 1 : 0; if (s >= 0) run.set(x.n, c);
      return `<span class="rt-tl${s >= 0 ? ' on' : ''}${off ? ' off' : ''}${t % 10 === 0 ? ' qs' : ''}" data-tl="${x.i}|${t}" title="${esc(x.n)} · ${QS[Math.floor(t / 10)]} ${10 - (t % 10)}'${s >= 0 ? ` · minute ${c} for him · plays ${SLOT[s]}` : ''}">${s >= 0 ? c : ''}</span>`; };
    const order = [...R].sort((a, b) => (SLOT.indexOf(a.pos) + 9 * !a.pos) - (SLOT.indexOf(b.pos) + 9 * !b.pos) || b.target - a.target);
    return `<section class="rt-plan no-print"><h3 style="display:flex;gap:16px;align-items:center;flex-wrap:wrap">Rotation planner <button type="button" class="btn small" data-rpic="1">⬇ Download as picture</button></h3>
<p class="muted small">Every minute has five places — <b>PG, SG, SF, PF, C</b> — and each player plays his own position. 1) Check each player’s position and tick the starters (minutes start from his season average). 2) <strong>Build the rotation</strong>: each position’s 40 minutes are shared by its players by their season averages; starters open the 1st and 3rd quarters, the players with the most minutes close the game, changes come every 2–4 minutes. 3) <strong>Drag</strong> along a row: putting a player on puts him in his position if it is free, otherwise in any free place — anyone can play anywhere; taking him off frees his place and you choose who comes in. The number in each box counts his minutes so far. Add or remove players with ＋ Add player and ×.</p>
<div class="rt-plt"><div class="rt-plh"><span>PLAYER</span><span>POS</span><span>START</span><span>HAS</span><span class="rt-tlh">${QS.map((q) => `<b>${q}</b>`).join('')}</span></div>
${order.map((x) => { const h = mins.get(x.n), ps = posSum[x.pos] || 0, want = ps ? x.target * 40 / ps : x.target, d = h - want; return `<div class="rt-plr p-${(x.pos || 'x').toLowerCase()}"><span class="rt-pln"><button type="button" class="rt-pdel" data-rtdel="${x.i}" title="Remove ${esc(x.n)} from the rotation">×</button>${esc(x.n)}</span><span><select class="rt-psel" data-k="rot.pos.${x.i}">${['', ...SLOT].map((v) => `<option value="${v}"${x.pos === v ? ' selected' : ''}>${v || '–'}</option>`).join('')}</select></span><span class="c"><input type="checkbox" data-rst="${x.i}"${x.st ? ' checked' : ''}></span><span class="c ${!h ? '' : Math.abs(d) <= 1.5 ? 'ok' : 'bad'}" title="Minutes in the grid now">${h}</span><span class="rt-tlr">${Array.from({ length: 40 }, (_, t) => cell(x, t)).join('')}</span></div>`; }).join('')}
<div class="rt-plr rt-plc"><span class="rt-pln">ON COURT</span><span></span><span class="c">${R.filter((x) => x.st).length}/5</span><span class="c">${[...mins.values()].reduce((a, b) => a + b, 0)}</span><span class="rt-tlr">${cnt.map((c, t) => `<span class="rt-tlc${c === 5 ? '' : ' bad'}${t % 10 === 0 ? ' qs' : ''}">${c}</span>`).join('')}</span></div></div>
<div class="rt-plb rt-padd"><input type="text" list="rt-hap" data-raddn="1" placeholder="Player's name"><button type="button" class="btn small" data-radd="1">＋ Add player</button>${rotDel().length ? `<span class="muted small">Removed: ${rotDel().map((n) => `<button type="button" class="btn ghost small" data-rtback="${esc(n)}">↩ ${esc(n)}</button>`).join(' ')}</span>` : ''}</div>
<div class="rt-plb"><button type="button" class="btn small" data-rauto="1">⚡ Build the rotation</button><button type="button" class="btn small" data-rpic="1">⬇ Download as picture</button><button type="button" class="btn ghost small" data-ravg="1">Minutes = season averages</button><button type="button" class="btn ghost small" data-rclear="1">Clear the grid</button>${rotMsg ? `<span class="bad small">${esc(rotMsg)}</span>` : ''}<span class="small">Minutes wanted per position (40 each = exact): ${SLOT.map((p) => `<b class="${posSum[p] === 40 ? 'ok' : 'bad'}">${p} ${posSum[p]}</b>`).join(' · ')}</span><span class="muted small">Orange box = playing out of his position.</span></div></section>`;
  }
  // ---------- "Download as picture": the rotation planner only (players, positions, minutes, the 40-minute grid) ----------
  async function rotPicture(btn) {
    const old = btn.textContent; btn.disabled = true; btn.textContent = 'Making the picture…';
    try {
      try { await document.fonts?.ready; } catch { /* no font API */ }
      const R = rotInfo(); if (!R.length) throw new Error('empty');
      const mins = new Map(R.map((x) => [x.n, 0])), cnt = [];
      for (let t = 0; t < 40; t++) { const A = slots(Math.floor(t / 10), t % 10); cnt.push(A.filter(Boolean).length); A.forEach((n) => { if (n && mins.has(n)) mins.set(n, mins.get(n) + 1); }); }
      const order = [...R].sort((a, b) => (SLOT.indexOf(a.pos) + 9 * !a.pos) - (SLOT.indexOf(b.pos) + 9 * !b.pos) || b.target - a.target);
      const F = getComputedStyle(document.body).fontFamily || 'Arial, sans-serif';
      const hF = getComputedStyle(document.querySelector('h1') || document.body).fontFamily || F;
      const PAD = 40, NW = 290, PW = 70, HW = 70, CW = 27, QG = 10, RH = 38, HEAD = 170, TH = 40, FOOT = 84;
      const GW = CW * 40 + QG * 3, W = PAD * 2 + NW + PW + HW + GW, H = HEAD + TH + RH * (order.length + 1) + FOOT;
      const k = 2, cv = document.createElement('canvas'); cv.width = W * k; cv.height = H * k;
      const c = cv.getContext('2d'); c.scale(k, k);
      c.fillStyle = '#ffffff'; c.fillRect(0, 0, W, H);
      const g = c.createRadialGradient(W * 0.82, 0, 10, W * 0.82, 0, W * 0.9); g.addColorStop(0, '#F0243C'); g.addColorStop(0.45, '#D7102A'); g.addColorStop(1, '#6E0010');
      c.fillStyle = g; c.fillRect(0, 0, W, HEAD - 24);
      c.fillStyle = '#ffffff'; c.textAlign = 'left'; c.font = `800 16px ${F}`; c.fillText('HAPOEL TEL AVIV · ROTATION PLAN', PAD, 48);
      c.font = `400 58px ${hF}`; c.fillText(String(D?.name ? (D.next ? (D.next.home ? 'VS ' : '@ ') : 'VS ') + D.name : 'ROTATION').toUpperCase(), PAD, 110);
      c.font = `600 19px ${F}`; c.fillText([nextDate(), nextTime(), D?.comp].filter(Boolean).join(' · '), PAD, 140);
      const gx = PAD + NW + PW + HW, cx = (t) => gx + CW * t + QG * Math.floor(t / 10);
      let y = HEAD;
      c.fillStyle = '#15171C'; c.fillRect(PAD, y, W - PAD * 2, TH); c.fillStyle = '#ffffff'; c.font = `800 14px ${F}`;
      c.fillText('PLAYER', PAD + 14, y + 26); c.textAlign = 'center'; c.fillText('POS', PAD + NW + PW / 2, y + 26); c.fillText('MIN', PAD + NW + PW + HW / 2, y + 26);
      QS.forEach((q, i) => c.fillText(q, cx(i * 10) + CW * 5, y + 26));
      y += TH;
      const PC = { PG: '#D7102A', SG: '#F07A8A', SF: '#2B4CC8', PF: '#8FA8F0', C: '#15171C' };
      const box = (x0, y0, w, h, r) => { c.beginPath(); c.roundRect ? c.roundRect(x0, y0, w, h, r) : c.rect(x0, y0, w, h); c.fill(); };
      order.forEach((x, ri) => {
        if (ri % 2) { c.fillStyle = '#F6F3F2'; c.fillRect(PAD, y, W - PAD * 2, RH); }
        c.fillStyle = PC[x.pos] || '#B9BCC2'; c.fillRect(PAD, y + 4, 6, RH - 8);
        c.textAlign = 'left'; c.fillStyle = '#15171C'; c.font = `700 18px ${F}`;
        let nm = x.n; while (c.measureText(nm).width > NW - 30 && nm.length > 3) nm = nm.slice(0, -2) + '…';
        c.fillText(nm + (x.st ? ' ★' : ''), PAD + 18, y + 25);
        c.textAlign = 'center'; c.font = `700 16px ${F}`; c.fillText(x.pos || '–', PAD + NW + PW / 2, y + 25);
        const h = mins.get(x.n) || 0; c.fillStyle = h ? '#D7102A' : '#5A5E66'; c.font = `800 19px ${F}`; c.fillText(String(h), PAD + NW + PW + HW / 2, y + 26);
        let run = 0;
        for (let t = 0; t < 40; t++) {
          const A = slots(Math.floor(t / 10), t % 10), s = A.indexOf(x.n), off = s >= 0 && x.pos && SLOT[s] !== x.pos;
          c.fillStyle = s >= 0 ? (off ? '#E08A2E' : '#C8102E') : '#EEEFF2'; box(cx(t) + 1.5, y + 5, CW - 3, RH - 10, 4);
          if (s >= 0) { run++; c.fillStyle = '#ffffff'; c.font = `800 12px ${F}`; c.fillText(String(run), cx(t) + CW / 2, y + 24); }
        }
        y += RH;
      });
      c.fillStyle = '#15171C'; c.fillRect(PAD, y, W - PAD * 2, RH); c.fillStyle = '#ffffff'; c.textAlign = 'left'; c.font = `800 16px ${F}`; c.fillText('ON COURT', PAD + 18, y + 25);
      c.textAlign = 'center'; c.fillText(`${[...mins.values()].reduce((a, b) => a + b, 0)}`, PAD + NW + PW + HW / 2, y + 25);
      cnt.forEach((n, t) => { c.fillStyle = n === 5 ? '#ffffff' : '#FF6B7A'; c.font = `800 13px ${F}`; c.fillText(String(n), cx(t) + CW / 2, y + 24); });
      y += RH;
      c.textAlign = 'left'; c.fillStyle = '#5A5E66'; c.font = `500 14px ${F}`;
      c.fillText('★ starter · number in a box = his minutes so far · orange = out of his position', PAD, y + 24);
      c.fillText('Prepared by Danny Danieli, Head of Scouting. Confidential: staff only.', PAD, H - 18);
      const name = `rotation-${String(D?.name || 'plan').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}.png`;
      const blob = await new Promise((r) => cv.toBlob(r, 'image/png')); if (!blob) throw new Error('no image');
      const file = new File([blob], name, { type: 'image/png' });
      if (navigator.canShare && navigator.canShare({ files: [file] }) && /iPhone|iPad|Android/i.test(navigator.userAgent)) { try { await navigator.share({ files: [file] }); return; } catch { /* fall back to download */ } }
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    } catch (e) { btn.textContent = 'Could not make the picture'; await new Promise((r) => setTimeout(r, 2500)); }
    finally { btn.disabled = false; btn.textContent = old; }
  }
  // drag on the timeline
  let drag = null;
  const paint = (el) => {
    if (!drag || !el?.dataset?.tl) return; const [i, t] = el.dataset.tl.split('|').map(Number); if (+i !== drag.i) return; if (drag.done.has(t)) return; drag.done.add(t);
    const R = rotInfo(), x = R.find((r) => r.i === drag.i); if (!x) return;
    const qi = Math.floor(t / 10), m = t % 10, A = slots(qi, m), at = A.indexOf(x.n);
    const mins = new Map(R.map((r) => [r.n, 0])); for (let u = 0; u < 40; u++) for (const n of lineup(Math.floor(u / 10), u % 10)) if (mins.has(n)) mins.set(n, mins.get(n) + 1);
    if (drag.on && at < 0) { let s = SLOT.indexOf(x.pos); if (s < 0 || A[s]) { const e = A.indexOf(''); if (e >= 0) s = e; } if (s < 0) s = 0; A[s] = x.n; }
    else if (!drag.on && at >= 0) { A[at] = ''; } // taking a player off just frees his place: you decide who comes in
    putSlots(qi, m, A); markDirty(); el.classList.toggle('on', drag.on);
  };
  app.addEventListener('pointerdown', (e) => { const el = e.target.closest('.rt-tl'); if (!el) return; e.preventDefault(); const [i] = el.dataset.tl.split('|').map(Number); drag = { i, on: !el.classList.contains('on'), done: new Set() }; paint(el); });
  app.addEventListener('pointermove', (e) => { if (!drag) return; paint(document.elementFromPoint(e.clientX, e.clientY)?.closest?.('.rt-tl')); });
  window.addEventListener('pointerup', () => { if (drag) { drag = null; rr(); } });


  // ---------- GAME OBJECTIVES ----------
  const MET = [['drtg', 'DEFENSIVE RATING', 'Points allowed per 100 possessions'], ['fbp', 'FAST BREAK POINTS', 'Points scored in transition'], ['dreb', 'DEFENSIVE REBOUNDS', 'Total defensive rebounds'], ['oreb', 'OFFENSIVE REBOUNDS', 'Total offensive rebounds']];
  function objectives() {
    const metric = ([k, n, d]) => { const met = get(`obj.${k}.met`); return page('obj', 'GAME OBJECTIVES', `<div class="rt-obj"><div class="rt-on">${ce(`obj.${k}.name`, n, 'rt-big')}${ce(`obj.${k}.desc`, d, 'rt-desc')}</div>
<div class="rt-ob"><div class="rt-obh dark">${ce('obj.l.target', 'TARGET', '')}</div>${ce(`obj.${k}.target`, '', 'rt-huge dark')}</div><div class="rt-ob"><div class="rt-obh">${ce('obj.l.game', 'GAME', '')}</div>${ce(`obj.${k}.game`, '', 'rt-huge')}</div></div>
<div class="rt-met">${ce('obj.l.met', 'OBJECTIVE MET?', 'rt-metl')}<span class="rt-yn${met === 'yes' ? ' on yes' : ''}" data-met="${k}|yes">YES</span><span class="rt-yn${met === 'no' ? ' on no' : ''}" data-met="${k}|no">NO</span></div>`, 'l', '', 'obj.p.' + k); };
    const num = (k) => { const v = parseFloat(String(get(k) ?? '').replace(',', '.')); return Number.isFinite(v) ? v : null; };
    const pw = num('obj.pt.with.poss'), po = num('obj.pt.without.poss'), qw = num('obj.pt.with.pts'), qo = num('obj.pt.without.pts');
    const tp = pw != null || po != null ? (pw || 0) + (po || 0) : null, tq = qw != null || qo != null ? (qw || 0) + (qo || 0) : null;
    const r = (a, b) => (a != null && b ? (a / b).toFixed(2) : ''), p = (a, b) => (a != null && b ? Math.round(100 * a / b) + '%' : '');
    const pt = page('obj', 'POSSESSIONS: PAINT TOUCHES', `<div class="rt-tb rt-tb5"><span></span>${['POSS.', '% PAINT TOUCH', 'PTS', 'PTS / POSS.'].map((l, i) => ce('obj.l.pt' + i, l, 'rt-lab')).join('')}
${ce('obj.l.ptw', 'WITH', 'rt-lab rt-red')}${inp('obj.pt.with.poss', '', '', 'c big')}<span class="rt-calc">${p(pw, tp)}</span>${inp('obj.pt.with.pts', '', '', 'c big')}<span class="rt-calc">${r(qw, pw)}</span>
${ce('obj.l.pto', 'WITHOUT', 'rt-lab rt-red')}${inp('obj.pt.without.poss', '', '', 'c big')}<span class="rt-calc">${p(po, tp)}</span>${inp('obj.pt.without.pts', '', '', 'c big')}<span class="rt-calc">${r(qo, po)}</span>
${ce('obj.l.ptt', 'TOTAL', 'rt-lab')}<span class="rt-calc b">${tp ?? ''}</span><span class="rt-calc">${tp ? '100%' : ''}</span><span class="rt-calc b">${tq ?? ''}</span><span class="rt-calc">${r(tq, tp)}</span></div>
${labRow('obj.l.ptn', 'NOTES', 'obj.pt.notes')}`, 'l', '', 'obj.p.pt');
    const sum = page('obj', 'GAME OBJECTIVES: SUMMARY', `<div class="rt-tb rt-tb4"><span></span>${['TARGET', 'GAME', 'MET?', 'SEASON AVERAGE'].map((l, i) => ce('obj.l.s' + i, l, 'rt-lab')).join('')}
${MET.map(([k, n]) => `<div class="rt-lab rt-red">${esc(get(`obj.${k}.name`) ?? n)}</div><span class="rt-calc b">${esc(get(`obj.${k}.target`) ?? '')}</span><span class="rt-calc b">${esc(get(`obj.${k}.game`) ?? '')}</span><span class="rt-calc ${get(`obj.${k}.met`) || ''}">${(get(`obj.${k}.met`) || '').toUpperCase()}</span>${ce(`obj.${k}.avg`, '', 'rt-val c')}`).join('')}
${ce('obj.l.spt', 'PAINT TOUCHES', 'rt-lab rt-red')}${ce('obj.pt.target', '', 'rt-val c')}<span class="rt-calc b">${p(pw, tp)}</span><span class="rt-calc"></span>${ce('obj.pt.avg', '', 'rt-val c')}</div>`, 'l', '', 'obj.p.sum');
    return MET.map(metric).join('') + pt + sum;
  }

  // ---------- page ----------
  function docHtml(t) { return t === 'gp' ? gamePlan() : t === 'bp' ? benchPlan() : t === 'pp' ? practicePlans() : t === 'rot' ? rotations() : t === 'obj' ? objectives() : ''; }
  function render() {
    const keepScroll = window.scrollY;
    const lgBtn = (k, l) => `<button type="button" class="btn small${LG === k ? '' : ' ghost'}" data-lg="${k}">${l}</button>`;
    const saveBtn = !ST ? `<button type="button" class="btn ghost" data-needunlock="1">🔒 Unlock to save</button>` : !S?.canSave?.() ? `<a class="btn ghost" href="scouting.html">🔗 Connect this device to save</a>` : `<button type="button" class="btn${dirty() ? '' : ' ghost'}" data-save="1"${dirty() ? '' : ' disabled'}>${dirty() ? '💾 Save for the staff' : '✓ Nothing new to save'}</button>${dirty() ? '<button type="button" class="btn ghost small" data-discard="1">Discard changes</button>' : ''}`;
    app.innerHTML = `${lists()}<div class="rt-bar no-print"><div class="rt-lg">${lgBtn('el', 'EuroLeague')}${lgBtn('il', 'Winner League')}</div>
<label>Opponent <select data-team="1">${IDX.teams.map(([c, n, , u]) => `<option value="${esc(c)}"${c === code ? ' selected' : ''}>${esc(n)}${u ? ' · ' + new Date(u).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: tz }) : ''}</option>`).join('')}</select></label>
${saveBtn}<span class="rt-msg ${dirty() ? 'warn' : ''}">${esc(msg || (dirty() ? 'Unsaved changes' : ''))}</span></div>
${ST ? '' : '<div class="card no-print rt-lock"></div>'}
<nav class="rt-tabs no-print">${DOCS.map(([k, l]) => `<button type="button" class="${tab === k ? 'on' : ''}" data-tab="${k}">${l}</button>`).join('')}</nav>
${tab === 'ic' ? `<iframe class="rt-ic" src="individual-characteristics.html?embed=1&${LG === 'il' ? 'lg=il&' : ''}team=${encodeURIComponent(code)}" title="Individual characteristics"></iframe>`
    : `<div class="rt-dbar no-print"><button type="button" class="btn" data-print="one">⬇ Download ${esc(DOCS.find((d) => d[0] === tab)[1].toLowerCase())} (PDF)</button><button type="button" class="btn ghost" data-word="1" title="Editable file for Word or Google Docs">⬇ Word (.docx), editable</button><button type="button" class="btn ghost" data-print="all">⬇ Download the whole routine</button><span class="muted small">Tap any text to change it — titles and labels too. Gray text is a hint and is not printed.</span>${tab !== 'pp' ? `<button type="button" class="btn ghost small" data-clear="${tab}">Clear this document</button>` : ''}</div>
<div class="rt-doc on" data-doc="${tab}">${docHtml(tab)}</div>`}
<div class="rt-all">${DOCS.filter(([k]) => k !== 'ic' && k !== tab).map(([k]) => `<div class="rt-doc" data-doc="${k}">${docHtml(k)}</div>`).join('')}</div>`;
    if (!ST && S?.unlockForm) app.querySelector('.rt-lock').append(S.unlockForm(async () => { ST = S.plan; render(); }, 'Unlock with the team password to write, edit and save the pre-game routine for the staff.'));
    window.scrollTo(0, keepScroll);
  }

  // re-draw after a change, keeping the cursor in the field the user moved to
  function rr() { setTimeout(() => { const a = document.activeElement, k = a?.dataset?.k; render(); if (k) { const el = app.querySelector(`.rt-doc.on [data-k="${CSS.escape(k)}"]`); if (el) { el.focus(); if (el.isContentEditable) { const r = document.createRange(); r.selectNodeContents(el); r.collapse(false); const s = getSelection(); s.removeAllRanges(); s.addRange(r); } } } }, 0); }

  // ---------- saving ----------
  async function save() {
    if (!draft) return;
    msg = 'Saving…'; render();
    const d = draft;
    try {
      ST = await S.save((pl) => {
        pl.routine ||= {}; const k = RK(), b = pl.routine[k] && !pl.routine[k].deleted ? pl.routine[k] : {};
        pl.routine[k] = { ...b, v: { ...(b.v || {}), ...d.v }, L: { ...(b.L || {}), ...d.L }, code, lg: LG, updatedAt: nowIso() };
      }, `Pre-game routine: ${D.name}`);
      draft = null; dropDraft(); msg = '✓ Saved for the whole staff';
    } catch (e) { msg = 'Not saved: ' + e.message; }
    render();
  }

  // ---------- events ----------
  const calcDocs = /^(rot\.|obj\.|pp\..*\.(min|t)$)/;
  app.addEventListener('input', (e) => {
    if (pbEd && e.target.dataset.pbf) { const [ci, ri, k] = e.target.dataset.pbf.split('|'); pbEd.cats[+ci].rows[+ri][k] = e.target.value; return; }
    if (pbEd && e.target.dataset.pbc != null) { pbEd.cats[+e.target.dataset.pbc].n = e.target.value; return; }
    const t = e.target, k = t.dataset?.k; if (!k) return;
    set(k, t.isContentEditable ? (window.HTAfmt ? HTAfmt.toText(t) : t.innerText).replace(/\n$/, '') : t.value); markDirty();
  });
  app.addEventListener('change', (e) => {
    const t = e.target, d = t.dataset;
    if (d.bpnew != null) { const v = t.value; t.value = ''; bpNew(Number(d.bpnew), v); return; }
    if (d.team) { if (dirty() && !confirm('You have unsaved changes for this opponent. Leave without saving?')) { t.value = code; return; } load(t.value); return; }
    if (d.k && t.tagName === 'SELECT') { set(d.k, t.value); rr(); return; }
    if (d.k && calcDocs.test(d.k)) { rr(); return; }
    if (d.skip) { set(`pp.${d.skip}.skip`, !t.checked); render(); return; }
    if (d.rst != null) { set(`rot.st.${d.rst}`, t.checked ? '1' : ''); markDirty(); render(); return; }
  });
  app.addEventListener('focusout', (e) => { const k = e.target.dataset?.k; if (k && e.target.isContentEditable && /^(obj\.(drtg|fbp|dreb|oreb)\.(name|target|game)|pp\..*\.n$)/.test(k)) rr(); });
  app.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.dataset?.addpl) { e.preventDefault(); addPlayer(e.target.value); return; } });
  app.addEventListener('keydown', (e) => { if (e.target.isContentEditable && e.target.classList.contains('rt-lab') && e.key === 'Enter') { e.preventDefault(); e.target.blur(); } });
  app.addEventListener('paste', (e) => { if (!e.target.isContentEditable) return; e.preventDefault(); const txt = (e.clipboardData || window.clipboardData).getData('text/plain'); document.execCommand('insertText', false, txt); });
  const sMut = (fn) => { const L = structuredClone(sessions()); fn(L); setL('pp.sessions', L); render(); };
  // remove a player from the practice lists (whole staff: Practice plan page and every routine), or bring him back
  async function hidePlayer(n, back) {
    if (!ST) { msg = 'Unlock with the team password to change the players list'; render(); return; }
    if (!S?.canSave?.()) { msg = 'Connect this device to save (Scouting page → Connect this device)'; render(); return; }
    if (!back && !confirm(`Remove ${n} from the practice players for the whole staff? You can bring him back later.`)) return;
    msg = back ? 'Bringing back…' : 'Removing…'; render();
    try { ST = await S.save((pl) => { pl.ppset ||= {}; const x = pl.ppset.main || { id: 'main', nick: {}, extra: [], hide: [], calls: {} }; x.hide = back ? (x.hide || []).filter((y) => y !== n) : [...new Set([...(x.hide || []), n])]; x.updatedAt = nowIso(); pl.ppset.main = x; }, `Practice players: ${back ? 'restore' : 'remove'} ${n}`); msg = back ? `✓ ${n} is back on the players list` : `✓ ${n} removed from the players list for the whole staff`; } catch (e) { msg = 'Not saved: ' + e.message; }
    render();
  }
  async function addPlayer(v) {
    const n = String(v || '').trim().replace(/\s+/g, ' '); if (!n) return;
    if (!ST) { msg = 'Unlock with the team password to add a player'; render(); return; }
    if (!S?.canSave?.()) { msg = 'Connect this device to save (Scouting page → Connect this device)'; render(); return; }
    const have = squad().find((p) => p.n.toLowerCase() === n.toLowerCase()); if (have) { msg = `${have.n} is already on the list`; render(); return; }
    msg = 'Adding…'; render();
    try { ST = await S.save((pl) => { pl.ppset ||= {}; const x = pl.ppset.main || { id: 'main', nick: {}, extra: [], hide: [], calls: {} }; x.extra = [...new Set([...(x.extra || []), n])]; x.hide = (x.hide || []).filter((y) => y !== n); x.updatedAt = nowIso(); pl.ppset.main = x; }, 'Practice players: add ' + n); msg = `✓ ${n} added to the players list for the whole staff`; } catch (e) { msg = 'Not added: ' + e.message; }
    render();
  }
  const lMut = (k, def, fn) => { const x = structuredClone(getL(k) || def); fn(x); setL(k, x); render(); };
  const sessOf = (id) => sessions().find((x) => x.id === id);
  async function libSave(si) {
    if (!ST) { msg = 'Unlock with the team password to use the practice library'; render(); return; }
    if (!S?.canSave?.()) { msg = 'Connect this device to save (Scouting page → Connect this device)'; render(); return; }
    const s = sessions()[si], pre = `pp.${s.id}.`;
    const name = prompt('Name for this practice in the library:', `${get(pre + 'tag') ?? s.tag} · ${D.name}${get(pre + 'date') ? ' · ' + get(pre + 'date') : ''}`); if (name == null) return;
    const all = { ...(saved().v || {}), ...(draft?.v || {}) }, v = {}, L = {};
    for (const [k, x] of Object.entries(all)) if (k.startsWith(pre) && x != null) v[k.slice(pre.length)] = x;
    for (const k of ['plays', 'mu']) { const x = getL(pre + k); if (x) L[k] = x; }
    const rec = { id: 'L' + uid() + uid(), name: name.trim() || 'Practice', opp: D.name, savedAt: nowIso(), updatedAt: nowIso(), sess: structuredClone(s), v, L };
    msg = 'Saving to the practice library…'; render();
    try { ST = await S.save((pl) => { pl.pplib ||= {}; pl.pplib[rec.id] = rec; }, `Practice library: ${rec.name}`); msg = '✓ Saved to the practice library for the whole staff'; } catch (e) { msg = 'Not saved: ' + e.message; }
    render();
  }
  function libAdd(id) {
    const rec = ST?.pplib?.[id]; if (!rec) return; const nid = 's' + uid();
    for (const [k, x] of Object.entries(rec.v || {})) set(`pp.${nid}.${k}`, x);
    for (const [k, x] of Object.entries(rec.L || {})) setL(`pp.${nid}.${k}`, structuredClone(x));
    sMut((L) => { L.push({ ...structuredClone(rec.sess), id: nid }); });
    msg = `“${rec.name}” added as the last session — save to keep it`; render();
    setTimeout(() => [...app.querySelectorAll('.rt-doc.on .rt-page')].pop()?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 50);
  }
  async function libDel(id) {
    const rec = ST?.pplib?.[id]; if (!rec || !confirm(`Delete “${rec.name}” from the practice library for the whole staff?`)) return;
    if (!S?.canSave?.()) { msg = 'Connect this device to save (Scouting page → Connect this device)'; render(); return; }
    msg = 'Deleting…'; render();
    try { ST = await S.save((pl) => { const x = pl.pplib?.[id]; if (x) { x.deleted = true; x.updatedAt = nowIso(); } }, 'Practice library: delete'); msg = '✓ Deleted from the practice library'; } catch (e) { msg = 'Not deleted: ' + e.message; }
    render();
  }
  app.addEventListener('dragstart', (e) => { const w = e.target.closest?.('[data-rdrag]'); if (!w) return; rtDrag = w.dataset.rdrag; try { e.dataTransfer.setData('text/plain', rtDrag); e.dataTransfer.effectAllowed = 'move'; } catch { /* old browsers */ } w.classList.add('dragging'); });
  app.addEventListener('dragend', () => { rtDrag = null; app.querySelectorAll('.dragging,.drop-on').forEach((x) => x.classList.remove('dragging', 'drop-on')); });
  app.addEventListener('dragover', (e) => { if (!rtDrag) return; const g = e.target.closest?.('[data-rdropg]'); if (!g) return; e.preventDefault(); app.querySelectorAll('.drop-on').forEach((x) => x !== g && x.classList.remove('drop-on')); g.classList.add('drop-on'); });
  app.addEventListener('drop', (e) => { if (!rtDrag) return; const g = e.target.closest?.('[data-rdropg]'); if (!g) return; e.preventDefault();
    const n = rtDrag, to = RGRP.find((x) => x[0] === g.dataset.rdropg), before = e.target.closest?.('[data-rdrag]')?.dataset.rdrag; rtDrag = null;
    const p = squad().find((q) => q.n === n); if (to && rgOf(n, p?.pos) !== to[0]) set(`pp.pos.${n}`, String(to[3]));
    const L = squad().filter((q) => q.n !== n && rgOf(q.n, q.pos) === to[0]).map((q) => q.n).sort((a, b) => rOrd(a) - rOrd(b)), at = before && before !== n ? L.indexOf(before) : -1;
    if (at >= 0) L.splice(at, 0, n); else L.push(n);
    const rest = (getL('pp.order') || []).filter((m) => !L.includes(m)); setL('pp.order', [...L, ...rest]); markDirty(); render(); });
  app.addEventListener('click', (e) => {
    const br = e.target.closest('[data-brush]'); if (br) { const v = br.dataset.brush; rtBrush = v === 'off' ? null : (v === 'x' || v === 's') ? (rtBrush === v ? null : v) : (rtBrush === +v ? null : +v); const ss = sessOf(br.closest('[data-rbox]')?.dataset.rbox); if (ss) redrawRoster(ss); else render(); return; }
    const pc = rtBrush != null && e.target.closest('[data-pout]'); if (pc && !pc.classList.contains('off')) { assignTeam(pc.dataset.pout, pc.dataset.n); return; }
    const rt = e.target.closest('[data-rtt]'); if (rt) { const [sid, ...nn] = rt.dataset.rtt.split('|'), n = nn.join('|'); tsMut(sid, (L) => { const x = L[0]; x.t = Array.from({ length: x.n }, (_, i) => x.t[i] || { p: [], s: [] }); const seq = [...Array.from({ length: x.n }, (_, i) => [i, 0]), ...Array.from({ length: x.n }, (_, i) => [i, 1]), null]; let cur = -1; x.t.forEach((t, i) => { if (t.p.includes(n)) cur = i; else if (t.s.includes(n)) cur = x.n + i; }); x.t.forEach((t) => { t.p = t.p.filter((m) => m !== n); t.s = t.s.filter((m) => m !== n); }); const nx = seq[cur + 1]; if (nx) (nx[1] ? x.t[nx[0]].s : x.t[nx[0]].p).push(n); }); return; }
    const pbo = e.target.closest('[data-pbop]'); if (pbo) { const [op, a, b] = pbo.dataset.pbop.split('|'), ci = Number(a), ri = Number(b);
      if (op === 'edit') pbEd = structuredClone(pbMaster());
      else if (op === 'cancel') pbEd = null;
      else if (op === 'save') { pbSave(); return; }
      else if (op === 'reset') { if (confirm('Go back to the original list of plays? (Nothing is saved until you tap Save.)')) pbEd = pbDefault(); }
      else if (op === 'addcat') pbEd.cats.push({ id: 'c' + uid(), n: 'NEW CATEGORY', rows: [{ id: 'p' + uid(), c: '', x: '', a: '', pl: '✱' }] });
      else if (op === 'cdel') { if (confirm(`Delete ${pbEd.cats[ci].n} and its plays?`)) pbEd.cats.splice(ci, 1); }
      else if (op === 'cup' || op === 'cdown') { const j = ci + (op === 'cup' ? -1 : 1); if (j >= 0 && j < pbEd.cats.length) [pbEd.cats[ci], pbEd.cats[j]] = [pbEd.cats[j], pbEd.cats[ci]]; }
      else if (op === 'add') pbEd.cats[ci].rows.push({ id: 'p' + uid(), c: '', x: '', a: '', pl: '✱' });
      else if (op === 'del') pbEd.cats[ci].rows.splice(ri, 1);
      else if (op === 'up' || op === 'down') { const R = pbEd.cats[ci].rows, j = ri + (op === 'up' ? -1 : 1); if (j >= 0 && j < R.length) [R[ri], R[j]] = [R[j], R[ri]]; }
      render(); return; }
    const rd = e.target.closest('[data-rdel]'); if (rd) { hidePlayer(rd.dataset.rdel, false); return; }
    const rb = e.target.closest('[data-rback]'); if (rb) { hidePlayer(rb.dataset.rback, true); return; }
    const rm = e.target.closest('[data-rtmove]'); if (rm) { rtMove = !rtMove; render(); return; }
    const ro = e.target.closest('[data-romv]'); if (ro) { const [n, dir] = ro.dataset.romv.split('|'); const p = squad().find((q) => q.n === n), g = rgOf(n, p?.pos); const L = squad().filter((q) => rgOf(q.n, q.pos) === g).map((q) => q.n).sort((a, b) => rOrd(a) - rOrd(b)), i = L.indexOf(n), j = i + Number(dir); if (j < 0 || j >= L.length) return; [L[i], L[j]] = [L[j], L[i]]; const rest = (getL('pp.order') || []).filter((m) => !L.includes(m)); setL('pp.order', [...L, ...rest]); markDirty(); render(); return; }
    const rg = e.target.closest('[data-rgmv]'); if (rg) { const [n, dir] = rg.dataset.rgmv.split('|'); const p = squad().find((q) => q.n === n), gi = RGRP.findIndex((g) => g[0] === rgOf(n, p?.pos)), to = RGRP[Math.min(2, Math.max(0, gi + Number(dir)))]; if (to[0] !== RGRP[gi]?.[0]) { set(`pp.pos.${n}`, String(to[3])); markDirty(); render(); } return; }
    const po = e.target.closest('[data-pout]'); if (po) { const k = `pp.${po.dataset.pout}.out.${po.dataset.n}`; set(k, !get(k)); render(); return; }
    const tg = e.target.closest('[data-tog]'); if (tg) { set(tg.dataset.tog, !get(tg.dataset.tog)); tg.classList.toggle('on'); markDirty(); return; }
    const mt = e.target.closest('[data-met]'); if (mt) { const [k, v] = mt.dataset.met.split('|'); set(`obj.${k}.met`, get(`obj.${k}.met`) === v ? '' : v); render(); return; }
    const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
    if (d.tsp) { const [sid, k, n] = [d.tsp.slice(0, d.tsp.indexOf('|')), +d.tsp.split('|')[1], d.tsp.split('|').slice(2).join('|')]; tsMut(sid, (L) => { const x = L[k]; x.t = Array.from({ length: x.n }, (_, i) => x.t[i] || { p: [], s: [] }); const seq = [...Array.from({ length: x.n }, (_, i) => [i, 0]), ...Array.from({ length: x.n }, (_, i) => [i, 1]), null]; let cur = -1; x.t.forEach((t, i) => { if (t.p.includes(n)) cur = i; else if (t.s.includes(n)) cur = x.n + i; }); x.t.forEach((t) => { t.p = t.p.filter((y) => y !== n); t.s = t.s.filter((y) => y !== n); }); const nx = seq[cur + 1]; if (nx) (nx[1] ? x.t[nx[0]].s : x.t[nx[0]].p).push(n); }); return; }
    if (d.tsn) { const [sid, k, v] = d.tsn.split('|'); tsMut(sid, (L) => { const x = L[+k]; x.n = +v; const extra = x.t.slice(+v); x.t = x.t.slice(0, +v); }); return; }
    if (d.tssz) { const [sid, k, v] = d.tssz.split('|'); tsMut(sid, (L) => { L[+k].sz = +v; }); return; }
    if (d.tsclr) { const [sid, k] = d.tsclr.split('|'); tsMut(sid, (L) => { L[+k].t = []; L[+k].sub = []; }); return; }
    if (d.tsdel) { const [sid, k] = d.tsdel.split('|'); tsMut(sid, (L) => { L.splice(+k, 1); }); return; }
    if (d.tsadd) { tsMut(d.tsadd, (L) => { L.push(L[0] ? structuredClone(L[0]) : { n: 2, sz: 5, t: [] }); }); return; }
    if (d.tsauto) { const [sid, k] = d.tsauto.split('|'); const P = pool(sessOf(sid)); tsMut(sid, (L) => { const x = L[+k], left = P.filter((p) => p.k).sort((a, b) => a.k - b.k), T = Array.from({ length: x.n }, () => ({ p: [], s: [] }));
      for (const slot of SLOTS[x.sz]) for (let i = 0; i < x.n; i++) { for (const want of [slot, ...NEARP[slot]]) { const j = left.findIndex((p) => p.k === want); if (j >= 0) { T[i].p.push(left.splice(j, 1)[0].n); break; } } }
      let i = 0; for (const p of left) { T[i % x.n].s.push(p.n); i++; } x.t = T; }); return; }
    if (d.rpic) { rotPicture(b); return; }
    if (d.rtdel != null) { rotRemove(+d.rtdel); markDirty(); render(); return; }
    if (d.radd) { const f = app.querySelector('[data-raddn]'); rotAdd(f?.value); markDirty(); render(); return; }
    if (d.rtback) { rotAdd(d.rtback); markDirty(); render(); return; }
    if (d.rauto) { rotMsg = autoRotation(); markDirty(); render(); return; }
    if (d.ravg) { for (const x of rotInfo()) set(`rot.t.${x.i}`, x.avg ? String(Math.round(x.avg)) : ''); rotMsg = ''; markDirty(); render(); return; }
    if (d.rclear) { if (!confirm('Clear all 40 minutes of the rotation grid?')) return; for (let qi = 0; qi < 4; qi++) for (let m = 0; m < 10; m++) putLineup(qi, m, []); markDirty(); render(); return; }
    if (d.lg) { if (d.lg !== LG) { if (dirty() && !confirm('Leave without saving your changes?')) return; LG = d.lg; boot(true); } return; }
    if (d.tab) { tab = d.tab; try { history.replaceState(null, '', `?${LG === 'il' ? 'lg=il&' : ''}team=${encodeURIComponent(code)}&doc=${tab}`); } catch { /* */ } render(); return; }
    if (d.save) { save(); return; }
    if (d.needunlock) { const f = app.querySelector('.rt-lock'); f?.scrollIntoView({ block: 'center' }); f?.querySelector('input[type=password]')?.focus(); return; }
    if (d.discard) { if (confirm('Discard your unsaved changes?')) { draft = null; dropDraft(); msg = ''; render(); } return; }
    if (d.word) { document.activeElement?.blur?.(); const go = () => { const P = [...app.querySelectorAll('.rt-page')].filter((el) => !el.closest('.rt-all') && el.offsetParent !== null); if (!P.length) return; const dn = DOCS.find((x) => x[0] === tab)[1]; const tn = (IDX?.teams?.find((t) => t[0] === code) || [])[1] || code; window.HTAdocx.download(P.map((el) => ({ el, landscape: el.classList.contains('rt-l') })), `${tn} - ${dn}`); };
      if (window.HTAdocx) go(); else { const sc = document.createElement('script'); sc.src = new URL('docx.js', document.baseURI).href; sc.onload = go; sc.onerror = () => { msg = 'Could not prepare the Word file. Try again.'; render(); }; document.head.appendChild(sc); } return; }
    if (d.print) { document.activeElement?.blur?.(); render(); app.classList.toggle('rt-print-all', d.print === 'all'); setTimeout(() => { fitPages(); window.print(); }, 80); return; }
    if (d.clear) { if (!confirm('Clear everything written in this document (titles and labels go back to the standard text)?')) return; const pre = d.clear + '.'; const all = { ...(saved().v || {}), ...(draft?.v || {}) }; for (const k of Object.keys(all)) if (k.startsWith(pre)) set(k, null); render(); return; }
    if (d.bp) { bpAct(d.bp); return; }
    if (d.badd) sMut((L) => { L[Number(d.badd)].blocks.push({ id: 'b' + uid(), n: 'NEW BLOCK' }); });
    else if (d.bdel) { const [si, j] = d.bdel.split('|').map(Number); if (confirm('Remove this block?')) sMut((L) => { L[si].blocks.splice(j, 1); }); }
    else if (d.bmv) { const [si, j, dir] = d.bmv.split('|').map(Number); sMut((L) => { const B = L[si].blocks, k = j + dir; if (k < 0 || k >= B.length) return; [B[j], B[k]] = [B[k], B[j]]; }); }
    else if (d.sadd) sMut((L) => { L.push({ id: 's' + uid(), tag: 'TAPED', blocks: SESS[0][1].map((n, j) => ({ id: 'b' + j, n })) }); });
    else if (d.sdup) { const si = Number(d.sdup); const src = sessions()[si], nid = 's' + uid(); const all = { ...(saved().v || {}), ...(draft?.v || {}) }; for (const [k, v] of Object.entries(all)) if (k.startsWith(`pp.${src.id}.`) && v != null) set(k.replace(`pp.${src.id}.`, `pp.${nid}.`), v); for (const k of ['plays', 'mu']) { const x = getL(`pp.${src.id}.${k}`); if (x) setL(`pp.${nid}.${k}`, structuredClone(x)); } sMut((L) => { L.splice(si + 1, 0, { ...structuredClone(src), id: nid }); }); }
    else if (d.muadd) lMut(`pp.${d.muadd}.mu`, [], (L) => { L.push({ id: 'm' + uid() }); });
    else if (d.mudel) { const [sid, j] = d.mudel.split('|'); if (confirm('Remove this matchup?')) lMut(`pp.${sid}.mu`, [], (L) => { L.splice(Number(j), 1); }); }
    else if (d.pladd) { const [sid, k] = d.pladd.split('|'); lMut(`pp.${sid}.plays`, playsL(sessOf(sid)), (P) => { const at = P.rows.map((r) => r.k).lastIndexOf(k); P.rows.splice(at < 0 ? P.rows.length : at + 1, 0, { id: 'x' + uid(), k }); }); }
    else if (d.pldel) { const [sid, id] = d.pldel.split('|'); if (confirm('Delete this play?')) lMut(`pp.${sid}.plays`, playsL(sessOf(sid)), (P) => { P.rows = P.rows.filter((r) => r.id !== id); }); }
    else if (d.pcadd) lMut(`pp.${d.pcadd}.plays`, playsL(sessOf(d.pcadd)), (P) => { const k = 'c' + uid(); P.cats.push(k); P.rows.push({ id: 'x' + uid(), k }); });
    else if (d.pcdel) { const [sid, k] = d.pcdel.split('|'); if (confirm('Delete this category and its plays?')) lMut(`pp.${sid}.plays`, playsL(sessOf(sid)), (P) => { P.cats = P.cats.filter((c) => c !== k); P.rows = P.rows.filter((r) => r.k !== k); }); }
    else if (d.libsave) libSave(Number(d.libsave));
    else if (d.addplb) addPlayer(b.closest('.rt-addpl')?.querySelector('[data-addpl]')?.value);
    else if (d.libadd) libAdd(d.libadd);
    else if (d.libdel) libDel(d.libdel);
    else if (d.sdel) { if (confirm('Remove this practice session?')) sMut((L) => { L.splice(Number(d.sdel), 1); }); }
    else if (d.smv) { const [si, dir] = d.smv.split('|').map(Number); sMut((L) => { const k = si + dir; if (k < 0 || k >= L.length) return; [L[si], L[k]] = [L[k], L[si]]; }); }
  });
  window.addEventListener('afterprint', () => app.classList.remove('rt-print-all'));
  window.addEventListener('beforeunload', (e) => { if (dirty()) { e.preventDefault(); e.returnValue = ''; } });
  window.addEventListener('message', (e) => { if (e.data && typeof e.data.isH === 'number') { const f = app.querySelector('.rt-ic'); if (f) f.style.height = Math.max(600, e.data.isH + 20) + 'px'; } });

  async function load(c) {
    code = c; draft = loadDraft(); msg = draft ? 'Unsaved changes from before were kept on this device — save them for the staff' : '';
    try { D = await (await fetch(`${BASE()}${encodeURIComponent(c)}.json`, { cache: 'no-store' })).json(); } catch { app.innerHTML = '<p class="muted">Could not load this opponent.</p>'; return; }
    try { history.replaceState(null, '', `?${LG === 'il' ? 'lg=il&' : ''}team=${encodeURIComponent(c)}&doc=${tab}`); } catch { /* */ }
    render();
  }
  async function boot(switching) {
    const qs = new URLSearchParams(location.search);
    if (!switching && !qs.get('lg') && !qs.get('team')) {
      try {
        const nx = (ix) => Math.min(...(ix?.teams || []).map((t) => (t[3] ? new Date(t[3]).getTime() : Infinity)).filter((u) => u > Date.now() - 3 * 3600e3), Infinity);
        const [e, i] = await Promise.all(['pregame/', 'il/pregame/'].map((b) => fetch(b + 'index.json', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null)));
        if (nx(i) < nx(e)) LG = 'il';
      } catch { /* keep EuroLeague */ }
    }
    await loadSeed();
    try { IDX = await (await fetch(BASE() + 'index.json', { cache: 'no-store' })).json(); } catch { app.textContent = 'Could not load the list of opponents.'; return; }
    if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname) && qs.has('demo')) { const mem = { routine: {} }; window.HTAStaff = { ready: async () => mem, save: async (fn) => { fn(mem); return mem; }, canSave: () => true, plan: mem }; }
    if (!switching) { S = window.HTAStaff; ST = S ? await S.ready() : null; S?.onChange?.((pl) => { ST = pl; }); }
    const want = switching ? null : qs.get('team');
    const now = Date.now(), next = IDX.teams.find((t) => t[3] && new Date(t[3]).getTime() > now - 3 * 3600e3);
    await load(IDX.teams.some((t) => t[0] === want) ? want : (next || IDX.teams[0])[0]);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => boot()); else boot();
})();
