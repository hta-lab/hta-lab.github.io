// HTA LAB — Individual characteristics sheet (the staff's "Individual Characteristics" Excel, on the site).
// One card per opponent player: number, name, position, threat level, photo, height / age / club / role,
// scouting keys and two stats lines. Each stats line uses the games the staff choose (all, last 3, home, wins,
// or games picked one by one), has its own name, and any number can be typed over by hand.
// Titles, labels and stats columns can be renamed or hidden. Numbers come from pregame/<team>.json
// (EuroLeague) or il/pregame/<team>.json (Winner League). What the staff write is saved encrypted in the staff store
// (record type "isheet", one record per opponent); photos are the same encrypted scouting photos as the pre-game report.
(() => {
  const app = document.getElementById('is-app'); if (!app) return;
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const nowIso = () => new Date().toISOString();
  let LG = new URLSearchParams(location.search).get('lg') === 'il' ? 'il' : 'el';
  const BASE = () => (LG === 'il' ? 'il/pregame/' : 'pregame/'), RK = () => (LG === 'il' ? 'il:' + code : code), PH = () => (LG === 'il' ? 'IL_' : 'EL_');
  let IDX = null, D = null, S = null, ST = null, code = '', msg = '', showHidden = false, pickOpen = 0, custOpen = false, dragId = null;
  let draft = null; // unsaved changes: { p: {id: {...}}, top: {...} }
  const editing = new Set(); // players whose numbers are open for typing
  const PHOTOS = {}, photoState = {};
  const THREATS = ['HIGH', 'MEDIUM', 'LOW'];

  // ---------- columns and labels (all renamable) ----------
  const COLS = [['gp', 'GP', ['gp']], ['min', 'MIN', ['min']], ['pts', 'PTS', ['pts']], ['p2', '2PT', ['m2', 'a2', 'p2']], ['p3', '3PT', ['m3', 'a3', 'p3']], ['pf', 'FT', ['mf', 'af', 'pf']],
    ['reb', 'REB', ['or', 'dr', 'tr']], ['ast', 'AST', ['ast']], ['stl', 'STL', ['stl']], ['to', 'TO', ['to']], ['blk', 'BLK', ['blk']], ['eff', 'EFF', ['eff']]];
  const SUBN = { m2: 'M', a2: 'A', p2: '%', m3: 'M', a3: 'A', p3: '%', mf: 'M', af: 'A', pf: '%', or: 'OFF', dr: 'DEF', tr: 'TOT' };
  const LABELS = [['title', 'INDIVIDUAL CHARACTERISTICS', 'Sheet title'], ['kicker', 'HAPOEL TEL AVIV · SCOUTING', 'Line above the title'], ['ht', 'HEIGHT', 'Height'], ['age', 'AGE', 'Age'], ['club', 'CLUB', 'Club'], ['role', 'ROLE', 'Role'], ['keys', 'SCOUTING KEYS', 'Scouting keys box'], ['threat', 'THREAT', 'Threat'], ['stats', 'STATS', 'Stats table corner'], ['u1', 'FIRST UNIT', 'First section'], ['u2', 'SECOND UNIT', 'Second section'], ['u3', 'REST OF THE ROTATION', 'Third section']];
  const lab = (k) => { const v = cur().lab?.[k]; return v != null && String(v).trim() !== '' ? String(v) : (LABELS.find((x) => x[0] === k)?.[1] ?? COLS.find((c) => 'c_' + c[0] === k)?.[1] ?? ''); };
  const colOn = (k) => !cur().hideCols?.[k];
  const shownCols = () => COLS.filter((c) => colOn(c[0]));

  // ---------- the saved record + unsaved changes ----------
  const TOPK = ['lines', 'order', 'lab', 'hideCols', 'extra'];
  const saved = () => {
    const s = ST?.isheet?.[RK()] && !ST.isheet[RK()].deleted ? ST.isheet[RK()] : {};
    if (!s.lines && (s.games || s.gk || s.l1 || s.l2 || s.noSeason)) return { ...s, lines: [{ n: s.l1 || '', g: s.games || null, k: s.gk || null }, { n: s.l2 || '', g: null, k: 'all', off: !!s.noSeason }] };
    return s;
  };
  const cur = () => {
    const s = saved(), o = { p: { ...(s.p || {}) } };
    for (const [k, v] of Object.entries(draft?.p || {})) o.p[k] = { ...(s.p?.[k] || {}), ...v, ov: { ...(s.p?.[k]?.ov || {}), ...(v.ov || {}) } };
    for (const k of TOPK) o[k] = draft?.top && k in draft.top ? draft.top[k] : s[k];
    return o;
  };
  const pf = (id, k) => cur().p[id]?.[k];
  const touch = () => { draft ||= { p: {}, top: {} }; draft.p ||= {}; draft.top ||= {}; };
  const setP = (id, k, v) => { touch(); draft.p[id] = { ...(draft.p[id] || {}), [k]: v }; };
  const setOv = (id, line, key, v) => { touch(); const base = { ...(cur().p[id]?.ov || {}) }; const ln = { ...(base[line] || {}) }; if (v === '') delete ln[key]; else ln[key] = v; base[line] = ln; draft.p[id] = { ...(draft.p[id] || {}), ov: base }; };
  const setTop = (k, v) => { touch(); draft.top[k] = v; };
  const dirty = () => !!draft;
  const DKEY = () => 'hta-draft:is:' + (typeof LG !== 'undefined' ? LG : 'el') + ':' + code;
  const keepDraft = () => { try { if (draft && code) localStorage.setItem(DKEY(), JSON.stringify(draft)); } catch { /* storage off */ } };
  const dropDraft = () => { try { localStorage.removeItem(DKEY()); } catch { /* */ } };
  const loadDraft = () => { try { const x = JSON.parse(localStorage.getItem(DKEY()) || 'null'); return x && (x.p || x.top) ? x : null; } catch { return null; } };
  setInterval(() => { if (draft) keepDraft(); }, 3000);
  window.addEventListener('pagehide', () => { if (draft) keepDraft(); });
  const markDirty = () => { keepDraft(); const b = app.querySelector('[data-save]'); if (b) { b.disabled = false; b.classList.remove('ghost'); b.textContent = '💾 Save for the staff'; } const m = app.querySelector('.is-msg'); if (m) { m.textContent = 'Unsaved changes'; m.classList.add('warn'); } };

  // ---------- the two stats lines ----------
  const allCodes = () => D.games.map((g) => g.c);
  const AUTO = { all: 'SEASON', l3: 'LAST 3 GAMES', l5: 'LAST 5 GAMES', l10: 'LAST 10 GAMES', h: 'HOME GAMES', a: 'AWAY GAMES', w: 'IN WINS', lo: 'IN LOSSES', pick: 'SELECTED GAMES' };
  const lines = () => { const L = cur().lines; return [{ n: '', g: null, k: 'all', ...(L?.[0] || {}) }, { n: '', g: null, k: 'all', off: true, ...(L?.[1] || {}) }]; };
  const setLine = (i, patch) => { const L = lines(); L[i] = { ...L[i], ...patch }; setTop('lines', L); };
  const codesOf = (ln) => (Array.isArray(ln.g) ? ln.g.filter((c) => allCodes().includes(c)) : allCodes());
  const autoName = (ln) => (Array.isArray(ln.g) && ln.g.length !== allCodes().length ? AUTO[ln.k] || 'SELECTED GAMES' : 'SEASON');
  const nameOf = (ln) => String(ln.n || '').trim() || autoName(ln);
  const activeLines = () => lines().map((ln, i) => ({ ...ln, i })).filter((ln) => !ln.off);

  // ---------- stats ----------
  // box row: [no,name,min,pts,fgm2,fga2,fgm3,fga3,ftm,fta,ast,tov,oreb,reb,stl,blk,pf,pm,starter,id,pir?,dreb?]
  function statsOf(id, codes) {
    const t = { gp: 0, min: 0, pts: 0, m2: 0, a2: 0, m3: 0, a3: 0, mf: 0, af: 0, or: 0, dr: 0, ast: 0, stl: 0, to: 0, blk: 0, eff: 0, effOk: true };
    for (const g of D.games) {
      if (!codes.includes(g.c)) continue;
      const r = g.pl.find((x) => x[19] === id); if (!r || !(r[2] > 0)) continue;
      t.gp++; t.min += r[2]; t.pts += r[3]; t.m2 += r[4]; t.a2 += r[5]; t.m3 += r[6]; t.a3 += r[7]; t.mf += r[8]; t.af += r[9];
      t.ast += r[10]; t.to += r[11]; t.or += r[12]; t.dr += r[21] != null ? r[21] : r[13] - r[12]; t.stl += r[14]; t.blk += r[15];
      if (r[20] != null) t.eff += r[20]; else t.effOk = false;
    }
    return t;
  }
  const f1 = (v) => (v == null || !Number.isFinite(v) ? '–' : v.toFixed(1));
  const pc = (m, a) => (a ? Math.round(100 * m / a) + '%' : '–');
  function autoVals(t) {
    if (!t.gp) return null;
    const A = (k) => t[k] / t.gp;
    return { gp: String(t.gp), min: f1(A('min')), pts: f1(A('pts')), m2: f1(A('m2')), a2: f1(A('a2')), p2: pc(t.m2, t.a2), m3: f1(A('m3')), a3: f1(A('a3')), p3: pc(t.m3, t.a3), mf: f1(A('mf')), af: f1(A('af')), pf: pc(t.mf, t.af), or: f1(A('or')), dr: f1(A('dr')), tr: f1(A('or') + A('dr')), ast: f1(A('ast')), stl: f1(A('stl')), to: f1(A('to')), blk: f1(A('blk')), eff: t.effOk ? f1(A('eff')) : '–' };
  }
  // the numbers shown for one player on one line: the computed ones, with the staff's typed numbers on top
  function lineVals(p, ln) {
    const a = autoVals(statsOf(p.id, codesOf(ln))), ov = pf(p.id, 'ov')?.[ln.i] || {};
    if (!a && !Object.keys(ov).length) return null;
    const out = { ...(a || {}) }; for (const [k, v] of Object.entries(ov)) out[k] = v;
    out._ov = ov; out._auto = a || {}; return out;
  }
  const HEAD = () => `<thead><tr><th rowspan="2">${esc(lab('stats'))}</th>${shownCols().map(([k, , sub]) => (sub.length > 1 ? `<th colspan="${sub.length}">${esc(lab('c_' + k))}</th>` : `<th rowspan="2">${esc(lab('c_' + k))}</th>`)).join('')}</tr><tr class="sub">${shownCols().filter((c) => c[2].length > 1).map(([, , sub]) => sub.map((s) => `<th>${SUBN[s]}</th>`).join('')).join('')}</tr></thead>`;
  const BOLD = new Set(['pts', 'tr', 'eff']), PCT = new Set(['p2', 'p3', 'pf']);
  function statRow(p, ln, ed) {
    const v = lineVals(p, ln), cls = ln.i === 0 ? 'is-sel' : 'is-all', n = shownCols().reduce((a, c) => a + c[2].length, 0);
    if (!v && !ed) return `<tr class="${cls}"><th>${esc(nameOf(ln))}</th><td colspan="${n}" class="is-none">Did not play in these games</td></tr>`;
    const cell = (k) => { const val = v?.[k] ?? '–', o = v?._ov?.[k] != null; return ed ? `<td class="ed"><input data-ov="${esc(p.id)}|${ln.i}|${k}" value="${esc(o ? v._ov[k] : '')}" placeholder="${esc(v?._auto?.[k] ?? '')}"></td>` : `<td class="${BOLD.has(k) ? 'b' : ''}${PCT.has(k) ? ' p' : ''}${o ? ' ov' : ''}">${esc(val)}</td>`; };
    return `<tr class="${cls}"><th>${esc(nameOf(ln))}</th>${shownCols().map((c) => c[2].map(cell).join('')).join('')}</tr>`;
  }

  // ---------- one player card (screen) ----------
  const posLabel = (p) => { const s = String(p || '').toLowerCase(); return s.startsWith('g') ? 'GUARD' : s.startsWith('f') ? 'FORWARD' : s.startsWith('c') ? 'CENTER' : String(p || '').toUpperCase(); };
  const nm = (p) => pf(p.id, 'name') ?? p.n, no = (p) => pf(p.id, 'no') ?? String(p.no || '').replace(/^0+(?=[1-9])/, '');
  const infoOf = (p) => [['ht', pf(p.id, 'ht') ?? (p.ht ? p.ht + ' cm' : '')], ['age', pf(p.id, 'age') ?? (p.age ?? '')], ['club', pf(p.id, 'club') ?? D.name], ['role', pf(p.id, 'role') ?? '']];
  function card(p) {
    const id = p.id, hidden = unitOf(p) === 0, th = pf(id, 'threat') || '', ed = editing.has(id), hasOv = Object.values(pf(id, 'ov') || {}).some((o) => Object.keys(o || {}).length);
    const field = (k, v, ph) => `<div class="is-f"><label>${esc(lab(k))}</label><input data-pf="${esc(id)}|${k}" value="${esc(v)}" placeholder="${esc(ph || '')}"></div>`;
    return `<article class="is-card${hidden ? ' is-hid' : ''}" data-pid="${esc(id)}" data-drop="1">
<header class="is-h"><span class="is-mv no-print"><span class="is-grip" draggable="true" title="Drag to move">⠿</span><button type="button" data-mv="${esc(id)}|-1" title="Move up">▲</button><button type="button" data-mv="${esc(id)}|1" title="Move down">▼</button></span>
<input class="is-no${pf(id, 'mark') ? ' mk-' + esc(pf(id, 'mark')) : ''}" data-pf="${esc(id)}|no" value="${esc(no(p))}" placeholder="#" aria-label="Number"><select class="is-mk no-print" data-pf="${esc(id)}|mark" title="Colour of the number square (warning level)" aria-label="Colour of the number square">${[['', '■ Red'], ['y', '■ Yellow'], ['ry', '◩ Red + yellow']].map(([v, l]) => `<option value="${v}"${(pf(id, 'mark') || '') === v ? ' selected' : ''}>${l}</option>`).join('')}</select><input class="is-name" data-pf="${esc(id)}|name" value="${esc(nm(p))}" aria-label="Name">
<input class="is-pos${pf(id, 'mark') ? ' mk-' + esc(pf(id, 'mark')) : ''}" data-pf="${esc(id)}|pos" value="${esc(pf(id, 'pos') ?? posLabel(p.pos))}" placeholder="POS"><select class="is-hand" data-pf="${esc(id)}|hand" title="Shooting hand" aria-label="Shooting hand">${[['', 'Hand –'], ['R', 'Right hand'], ['L', 'Left hand']].map(([v, l]) => `<option value="${v}"${(pf(id, 'hand') || '') === v ? ' selected' : ''}>${l}</option>`).join('')}</select>
<label class="is-tgt${pf(id, 'tgt') ? ' on' : ''}" title="Defensive target"><input type="checkbox" data-tgt="${esc(id)}"${pf(id, 'tgt') ? ' checked' : ''}> ◎ Target</label><label class="is-thl">${esc(lab('threat'))}</label><select class="is-th is-th-${th.toLowerCase() || 'none'}" data-pf="${esc(id)}|threat"><option value=""${th ? '' : ' selected'}>–</option>${THREATS.map((t) => `<option${t === th ? ' selected' : ''}>${t}</option>`).join('')}</select></header>
<div class="is-body"><div class="is-photo" data-photo="${esc(id)}"><span>PHOTO</span></div>
<div class="is-info">${infoOf(p).map(([k, v]) => field(k, v, k === 'role' ? 'e.g. Starter, scorer' : '')).join('')}
${ST ? `<label class="is-phbtn no-print"><input type="file" accept="image/*" data-photofile="${esc(id)}" hidden>📷 ${photoState[id] || 'Add photo'}</label>` : ''}</div>
<div class="is-keys"><label>${esc(lab('keys'))}</label><div class="is-ked" contenteditable="true" role="textbox" aria-multiline="true" data-pfce="${esc(id)}|keys" data-ph="Strengths, weaknesses, how to guard him…">${keysHtml(pf(id, 'keys'))}</div><div class="is-kbar no-print"><button type="button" class="is-kb" data-kfx="b" title="Bold (Ctrl+B)"><b>B</b></button><button type="button" class="is-kb red" data-kfx="red" title="Red">A</button><button type="button" class="is-kb" data-kfx="x" title="Plain">⌫</button><span>Select words, then B (or Ctrl+B)</span></div></div></div>
<div class="is-tw"><table class="is-st${ed ? ' is-ed' : ''}">${HEAD()}<tbody>${activeLines().map((ln) => statRow(p, ln, ed)).join('')}</tbody></table></div>
<footer class="is-foot no-print"><span class="muted small">${ed ? 'Type over any number. Leave a box empty to use the automatic number (shown in grey).' : `${statsOf(id, allCodes()).gp} games this season${hasOv ? ' · <b>some numbers typed by hand</b>' : ''}`}</span><span class="is-fb">${p.extra ? `<button type="button" class="btn ghost small" data-delx="${esc(id)}">Remove from the sheet</button>` : ''}${ed && hasOv ? `<button type="button" class="btn ghost small" data-clrov="${esc(id)}">Back to automatic numbers</button>` : ''}<button type="button" class="btn${ed ? '' : ' ghost'} small" data-ednum="${esc(id)}">${ed ? '✓ Done' : '✎ Edit numbers'}</button><label class="is-us">Section <select data-unit="${esc(id)}">${[...UNITS, [0, 'NOT ON THE SHEET']].map(([u, l]) => `<option value="${u}"${unitOf(p) === u ? ' selected' : ''}>${u ? esc(lab('u' + u)) : l}</option>`).join('')}</select></label></span></footer></article>`;
  }

  // ---------- printed / downloaded sheet: the website design, one unit (max 6 players) per A4 landscape page, built as a real PDF in the browser ----------
  const F = (x) => (window.HTAfmt ? HTAfmt.html(x) : esc(x));
  // scouting keys are edited as rich text (bold / red show as they will print) and saved as text with **bold** marks
  const keysHtml = (t) => !String(t ?? '').trim() ? '' : String(t ?? '').split('\n').map((l) => `<div>${F(l) || '<br>'}</div>`).join('');
  const keysText = (el) => (window.HTAfmt ? HTAfmt.toText(el) : el.innerText).replace(/\u00a0/g, ' ').replace(/\n{3,}/g, '\n\n').replace(/^\n+|\n+$/g, '');
  const bullet = (line) => { const t = line.replace(/^[-•·](?!\*)\s*|^\*(?!\*)\s*/, ''), m = t.match(/^([^*\[]{2,40}?)\s+[-–—:]\s+(.+)$/); return m ? `<li><b>${F(m[1])}</b> ${F(m[2])}</li>` : `<li>${F(t)}</li>`; };
  function pRow(p, ln) {
    const v = lineVals(p, ln), cols = shownCols();
    if (!v) return `<tr class="${ln.i ? 'b' : 'a'}"><th class="l">${esc(nameOf(ln))}</th><td colspan="${cols.length}" class="none">Did not play in these games</td></tr>`;
    const td = ([k, , sub]) => {
      if (sub.length === 1) return `<td class="${BOLD.has(k) ? 'k' : ''}">${esc(v[k] ?? '–')}</td>`;
      if (k === 'reb') return `<td class="sh"><b>${esc(v.tr ?? '–')}</b><small>${esc(v.or ?? '–')}+${esc(v.dr ?? '–')}</small></td>`;
      const [m, a, pp] = sub; return `<td class="sh va"><b>${esc(v[m] ?? '–')}/${esc(v[a] ?? '–')}</b><small>${esc(v[pp] ?? '–')}</small></td>`;
    };
    return `<tr class="${ln.i ? 'b' : 'a'}"><th class="l">${esc(nameOf(ln))}</th>${cols.map(td).join('')}</tr>`;
  }
  function printCard(p) {
    const id = p.id, th = pf(id, 'threat') || '';
    const keys = String(pf(id, 'keys') ?? '').split('\n').map((x) => x.trim()).filter(Boolean);
    const dense = '';
    const meta = infoOf(p).filter(([k, v]) => k !== 'club' && String(v ?? '').trim() !== '').map(([k, v]) => (k === 'age' ? `${v} yrs` : v)).join(' · ');
    return `<div class="isp-card"><div class="isp-h"><span class="isp-no${pf(id, 'mark') ? ' mk-' + esc(pf(id, 'mark')) : ''}">${esc(no(p))}</span><span class="isp-nm">${esc(nm(p))}</span>${meta ? `<span class="isp-meta">${esc(meta)}</span>` : ''}<span class="isp-pos${pf(id, 'mark') ? ' mk-' + esc(pf(id, 'mark')) : ''}">${esc(pf(id, 'pos') ?? posLabel(p.pos))}</span>${pf(id, 'tgt') ? '<span class="isp-tgt">◎ DEFENSIVE TARGET</span>' : ''}${pf(id, 'hand') ? `<span class="isp-hand${pf(id, 'hand') === 'L' ? ' l' : ''}">${pf(id, 'hand') === 'L' ? 'LEFT HAND' : 'RIGHT HAND'}</span>` : ''}<span class="isp-thl">${esc(lab('threat'))}</span><span class="isp-th isp-th-${th.toLowerCase() || 'none'}">${esc(th || '–')}</span></div>
<div class="isp-b"><div class="isp-ph" data-photo="${esc(id)}"></div>
<div class="isp-keys${dense}"><div class="isp-kh">${esc(lab('keys'))}</div>${keys.length ? `<ul>${keys.map(bullet).join('')}</ul>` : '<div class="isp-empty">–</div>'}</div></div>
<table class="isp-st"><thead><tr><th class="l">${esc(lab('stats'))}</th>${shownCols().map(([k, , sub]) => `<th${sub.length === 3 && k !== 'reb' ? ' class="w"' : ''}>${esc(lab('c_' + k))}</th>`).join('')}</tr></thead><tbody>${activeLines().map((ln) => pRow(p, ln)).join('')}</tbody></table></div>`;
  }
  function printView() {
    // one A4 landscape page: first unit on the left, second unit on the right, the rest of the rotation underneath
    const U1 = inUnit(1), U2 = inUnit(2), U3 = inUnit(3), n = Math.max(U1.length, U2.length, 1), r3 = Math.ceil(U3.length / 2);
    const sub = `${D.comp} · ${activeLines().map((ln) => `${nameOf(ln)} (${codesOf(ln).length} game${codesOf(ln).length === 1 ? '' : 's'})`).join(' · ')}`;
    const blank = '<div class="isp-card isp-blank"></div>';
    const cells = [`<div class="isp-uh">${esc(lab('u1'))}</div>`, `<div class="isp-uh">${esc(lab('u2'))}</div>`];
    for (let i = 0; i < n; i++) cells.push(U1[i] ? printCard(U1[i]) : blank, U2[i] ? printCard(U2[i]) : blank);
    if (U3.length) { cells.push(`<div class="isp-uh wide">${esc(lab('u3'))}</div>`); for (const p of U3) cells.push(printCard(p)); if (U3.length % 2) cells.push(blank); }
    const rows = `auto repeat(${n}, minmax(0, 1fr))${U3.length ? ` auto repeat(${r3}, minmax(0, 1fr))` : ''}`;
    return `<div class="isp isp-one"><section class="isp-page"><div class="isp-top"><div class="isp-tl">${D.hapCrest ? `<img src="${esc(D.hapCrest)}" alt="">` : ''}<div><span>${esc(lab('kicker'))}</span><h2>${esc(lab('title'))}</h2></div></div><div class="isp-tr"><div><h3>${esc(D.name)}</h3><span>${esc(sub)}</span></div>${D.crest ? `<img src="${esc(D.crest)}" alt="">` : ''}</div></div>
<div class="isp-grid" style="grid-template-rows:${rows}">${cells.join('')}</div>
<div class="isp-ft"><span>Prepared by Danny Danieli, Head of Scouting. Confidential: staff only.</span><span></span></div></section></div>`;
  }



  // ---------- panel: the two stats lines ----------
  const QUICK = [['all', 'All games'], ['l3', 'Last 3'], ['l5', 'Last 5'], ['l10', 'Last 10'], ['h', 'Home'], ['a', 'Away'], ['w', 'Wins'], ['lo', 'Losses']];
  function linePanel(ln, i) {
    const cs = codesOf(ln), N = D.games.length, k = Array.isArray(ln.g) && cs.length !== N ? ln.k || 'pick' : 'all';
    const chip = (g) => { const on = cs.includes(g.c), w = g.us > g.them, d = new Date(g.date + 'T12:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }); return `<label class="is-g${on ? ' on' : ''}"><input type="checkbox" data-g="${i}|${g.c}"${on ? ' checked' : ''}><span class="is-gr ${w ? 'w' : 'l'}">${w ? 'W' : 'L'}</span><span><b>${g.home ? 'vs' : '@'} ${esc(g.opp)}</b><span class="muted small"> ${d} · ${g.us}-${g.them}</span></span></label>`; };
    return `<div class="is-line${ln.off ? ' off' : ''}"><div class="is-lh"><span class="is-ln">${i ? 'SECOND' : 'FIRST'} LINE</span>
<label>Name <input data-lname="${i}" value="${esc(ln.n || '')}" placeholder="${esc(autoName(ln))}" maxlength="30"></label>
${i ? `<label class="is-ck"><input type="checkbox" data-loff="1"${ln.off ? '' : ' checked'}> Show this line</label>` : ''}
<span class="muted small">${cs.length === N ? `all ${N} games` : `${cs.length} of ${N} games`}</span></div>
${ln.off ? '' : `<div class="is-quick">${QUICK.map(([q, l]) => `<button type="button" class="btn small${k === q ? '' : ' ghost'}" data-quick="${i}|${q}">${l}</button>`).join('')}<button type="button" class="btn small${k === 'pick' ? '' : ' ghost'}" data-pick="${i}">${pickOpen === i + 1 ? 'Close the list' : 'Pick games one by one'}</button></div>
${pickOpen === i + 1 ? `<div class="is-glist">${D.games.map(chip).join('')}</div>` : ''}`}</div>`;
  }
  function custPanel() {
    return `<details class="card no-print is-cust"${custOpen ? ' open' : ''}><summary data-cust="1"><strong>✎ Rename titles, labels and stats columns</strong> <span class="muted small">— change any text on the sheet, hide columns you don’t need</span></summary>
<div class="is-cg"><div><h4>Titles and labels</h4>${LABELS.map(([k, def, l]) => `<label class="is-cf"><span>${esc(l)}</span><input data-lab="${k}" value="${esc(cur().lab?.[k] ?? '')}" placeholder="${esc(def)}"></label>`).join('')}</div>
<div><h4>Stats columns</h4>${COLS.map(([k, def]) => `<label class="is-cf is-cc"><input type="checkbox" data-col="${k}"${colOn(k) ? ' checked' : ''}><input data-lab="c_${k}" value="${esc(cur().lab?.['c_' + k] ?? '')}" placeholder="${esc(def)}"></label>`).join('')}</div></div>
<p><button type="button" class="btn ghost small" data-labreset="1">Back to the standard texts and columns</button></p></details>`;
  }

  // ---------- the page ----------
  // ---------- units: first unit, second unit, rest of the rotation (11th and 12th man) ----------
  const UNITS = [[1, 'FIRST UNIT'], [2, 'SECOND UNIT'], [3, 'REST OF THE ROTATION']];
  let DEFU = null;
  function defaultUnits() {
    if (DEFU) return DEFU;
    const starts = {}, mins = {};
    for (const g of D.games) for (const r of g.pl) { if (!(r[2] > 0)) continue; starts[r[19]] = (starts[r[19]] || 0) + (r[18] ? 1 : 0); mins[r[19]] = (mins[r[19]] || 0) + r[2]; }
    const P = D.players.filter((p) => (mins[p.id] || 0) > 0 || p.min > 0);
    const byMin = (a, b) => (mins[b.id] || b.min || 0) - (mins[a.id] || a.min || 0);
    let first = (D.pf5?.ids || []).filter((id) => P.some((p) => p.id === id));
    if (first.length !== 5) first = P.slice().sort((a, b) => (starts[b.id] || 0) - (starts[a.id] || 0) || byMin(a, b)).slice(0, 5).map((p) => p.id);
    const rest = P.filter((p) => !first.includes(p.id)).sort(byMin);
    DEFU = {}; for (const p of D.players) DEFU[p.id] = 0;
    first.forEach((id) => { DEFU[id] = 1; }); rest.slice(0, 5).forEach((p) => { DEFU[p.id] = 2; }); rest.slice(5, 7).forEach((p) => { DEFU[p.id] = 3; });
    return DEFU;
  }
  const unitOf = (p) => { const u = pf(p.id, 'unit'); if (u != null && u !== '') return Number(u); if (pf(p.id, 'hide')) return 0; return defaultUnits()[p.id] ?? 0; };
  const POSR = [[/^(pg|point)/, 1], [/^(sg|shoot)/, 2], [/^(g|guard)/, 1.5], [/^(sf|small)/, 3], [/^(pf|power)/, 4], [/^(f|forward)/, 3.5], [/^(c|center|centre)/, 5]];
  const posRank = (p) => { const t = String(pf(p.id, 'pos') ?? p.pos ?? '').trim().toLowerCase(); for (const [re, r] of POSR) if (re.test(t)) return r; return 9; };
  function ordered() {
    const base = D.players.slice().sort((a, b) => posRank(a) - posRank(b) || (b.min || 0) - (a.min || 0)), ord = cur().order || [];
    const ix = (id) => { const i = ord.indexOf(id); return i < 0 ? 1e6 : i; };
    return base.map((p, i) => [p, ix(p.id), i]).sort((a, b) => a[1] - b[1] || a[2] - b[2]).map((x) => x[0]);
  }
  const inUnit = (u) => ordered().filter((p) => unitOf(p) === u);
  function moveTo(id, beforeId, dir) {
    const L = ordered().map((p) => p.id), i = L.indexOf(id); if (i < 0) return;
    L.splice(i, 1);
    if (beforeId) { const j = L.indexOf(beforeId); L.splice(j < 0 ? L.length : j, 0, id); }
    else { const me = D.players.find((p) => p.id === id), vis = inUnit(unitOf(me)).map((p) => p.id), k = vis.indexOf(id), nb = vis[k + dir]; if (!nb) return; const j = L.indexOf(nb); L.splice(dir < 0 ? j : j + 1, 0, id); }
    setTop('order', L); msg = ''; render();
    app.querySelector(`.is-card[data-pid="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'nearest' });
  }
  // players the staff add by hand (new signings with no EuroLeague games yet): stored in the sheet as extra
  function withExtra() {
    D.base ||= D.players.slice();
    const ex = (cur().extra || []).filter((x) => x && x.id && !D.base.some((p) => p.id === x.id));
    const key = ex.map((x) => x.id).join(',');
    if (D._exKey !== key) { D._exKey = key; DEFU = null; }
    D.players = [...D.base, ...ex.map((x) => ({ id: x.id, n: x.n, no: x.no || '', pos: x.pos || '', min: 0, extra: true }))];
  }
  const addBox = () => ST ? `<details class="card no-print is-addp"><summary><b>+ Add a player</b> <span class="muted small">— for a player with no EuroLeague games yet (new signing, back from injury)</span></summary><div class="is-addf"><label>Name <input data-addn placeholder="e.g. Ze'Rik Onyema"></label><label>Number <input data-addno size="4"></label><label>Position <input data-addpos size="6" placeholder="5"></label><button type="button" class="btn small" data-addgo="1">Add to the sheet</button></div></details>` : '';
  function render() {
    withExtra();
    const hid = inUnit(0);
    const unitBlock = ([u, def]) => { const L = inUnit(u); return `<section class="is-unit" data-unit-sec="${u}"><div class="is-uh"><div class="ce-u" contenteditable="true" data-labu="u${u}">${esc(lab('u' + u))}</div><span>${L.length} player${L.length === 1 ? '' : 's'}</span></div>${L.length ? `<div class="is-grid">${L.map(card).join('')}</div>` : '<p class="is-uempty">No players here — choose a unit at the bottom of any player card.</p>'}</section>`; };
    const lgBtn = (k, l) => `<button type="button" class="btn small${LG === k ? '' : ' ghost'}" data-lg="${k}">${l}</button>`;
    const sub = `${D.comp} · ${activeLines().map((ln) => `${nameOf(ln)} (${codesOf(ln).length})`).join(' · ')}`;
    const saveBtn = !ST ? `<button type="button" class="btn ghost" data-needunlock="1">🔒 Unlock to save</button>` : !S?.canSave?.() ? `<a class="btn ghost" href="scouting.html">🔗 Connect this device to save</a>` : `<button type="button" class="btn${dirty() ? '' : ' ghost'}" data-save="1"${dirty() ? '' : ' disabled'}>${dirty() ? '💾 Save for the staff' : '✓ Nothing new to save'}</button>${dirty() ? '<button type="button" class="btn ghost small" data-discard="1">Discard changes</button>' : ''}`;
    app.innerHTML = `<div class="is-bar no-print"><div class="is-lg">${lgBtn('el', 'EuroLeague')}${lgBtn('il', 'Winner League')}</div>
<label>Opponent <select data-team="1">${IDX.teams.map(([c, n]) => `<option value="${esc(c)}"${c === code ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select></label>
<button type="button" class="btn" data-print="1">⬇ Download / print PDF</button><button type="button" class="btn ghost small" data-resetorder="1"${cur().order ? '' : ' hidden'}>Order by position</button>
${saveBtn}<span class="is-msg ${dirty() ? 'warn' : ''}">${esc(msg || (dirty() ? 'Unsaved changes' : ''))}</span></div>
${ST ? '' : `<div class="card no-print is-lock"></div>`}
<section class="card is-games no-print"><div class="is-gtop"><div><strong>Stats lines</strong><span class="muted small"> — choose the games and the name of each line. The first line is on top of every card.</span></div><button type="button" class="btn ghost small" data-swap="1">⇅ Swap the two lines</button></div>
${lines().map(linePanel).join('')}</section>
${custPanel()}
${addBox()}
<div class="is-sheet"><header class="is-ph"><div class="is-phl">${D.hapCrest ? `<img src="${esc(D.hapCrest)}" alt="">` : ''}<div><span>${esc(lab('kicker'))}</span><h2>${esc(lab('title'))}</h2></div></div><div class="is-phr">${D.crest ? `<img src="${esc(D.crest)}" alt="">` : ''}<div><h3>${esc(D.name)}</h3><span>${esc(sub)}</span></div></div></header>
${UNITS.map(unitBlock).join('')}
<p class="is-foottxt">Prepared by Danny Danieli, Head of Scouting. Confidential: staff only.</p></div>
${hid.length ? `<section class="card no-print"><button type="button" class="btn ghost small" data-showhid="1">${showHidden ? 'Hide' : 'Show'} the ${hid.length} player${hid.length === 1 ? '' : 's'} not on the sheet</button>${showHidden ? `<div class="is-grid">${hid.map(card).join('')}</div>` : ''}</section>` : ''}
${printView()}`;
    if (!ST && S?.unlockForm) app.querySelector('.is-lock').append(S.unlockForm(async () => { ST = S.plan; render(); }, 'The stats are open to everyone. Unlock with the team password to write, edit and save for the staff.'));
    loadPhotos();
  }

  // ---------- photos (same encrypted files as the pre-game report) ----------
  let PK = null, PCFG = null;
  async function loadPhotos() {
    for (const el of app.querySelectorAll('[data-photo]')) { const v = PHOTOS[el.dataset.photo]; if (v) { const i = new Image(); i.src = v; el.replaceChildren(i); el.classList.add('has'); el.dataset.done = '1'; } }
    try {
      const raw = sessionStorage.getItem('hta-internal-key') || localStorage.getItem('hta-photo-key'); if (!raw) return;
      const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
      PK ||= await crypto.subtle.importKey('raw', unb64(raw), 'AES-GCM', false, ['decrypt']);
      PCFG ||= await fetch('staff-cfg.json', { cache: 'no-store' }).then((r) => r.json());
      const slot = Math.floor(Date.now() / 6e5);
      for (const el of app.querySelectorAll('[data-photo]:not([data-done])')) {
        el.dataset.done = '1';
        const pid = el.dataset.photo, id = (PH() + pid).replace(/[^A-Za-z0-9_-]/g, '_');
        (async () => {
          let src = null; try { src = sessionStorage.getItem('hta-ph:pg:' + id); } catch { /* */ }
          if (!src) { try { const r = await fetch(`https://raw.githubusercontent.com/${PCFG.repo}/${PCFG.branch || 'main'}/scouting/photos/${id}.enc?t=${slot}`, { cache: 'no-store' }); if (r.ok) { const o = JSON.parse(await r.text()); src = JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(o.iv) }, PK, unb64(o.ct)))).data || null; if (src) try { sessionStorage.setItem('hta-ph:pg:' + id, src); } catch { /* full */ } } } catch { /* none */ } }
          if (src) { PHOTOS[pid] = src; for (const x of app.querySelectorAll(`[data-photo="${CSS.escape(pid)}"]`)) { const i = new Image(); i.src = src; i.alt = ''; x.replaceChildren(i); x.classList.add('has'); } }
        })();
      }
    } catch { /* photos are optional */ }
  }
  function resizeImage(file, max = 900) {
    return new Promise((res, rej) => {
      const img = new Image(), url = URL.createObjectURL(file);
      img.onload = () => { const k = Math.min(1, max / Math.max(img.width, img.height)), c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url); res(/png|webp/.test(file.type) ? c.toDataURL('image/png') : c.toDataURL('image/jpeg', 0.86)); };
      img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('this file is not an image')); };
      img.src = url;
    });
  }
  async function uploadPhoto(id, file) {
    try {
      photoState[id] = 'Saving…';
      const data = await resizeImage(file); PHOTOS[id] = data;
      try { sessionStorage.setItem('hta-ph:pg:' + (PH() + id).replace(/[^A-Za-z0-9_-]/g, '_'), data); } catch { /* full */ }
      render();
      await S.putPhoto(PH() + id, data);
      photoState[id] = '✓ Saved'; render();
      setTimeout(() => { delete photoState[id]; render(); }, 4000);
    } catch (e) { photoState[id] = 'Not saved'; msg = 'Photo not saved: ' + e.message; render(); }
  }

  // ---------- saving ----------
  async function save() {
    if (!draft) return;
    msg = 'Saving…'; render();
    const d = draft;
    try {
      ST = await S.save((pl) => {
        pl.isheet ||= {}; const k = RK(); const b0 = pl.isheet[k] && !pl.isheet[k].deleted ? pl.isheet[k] : {};
        const b = { ...b0 }; if (!b.lines && (b.games || b.gk || b.l1 || b.l2 || b.noSeason)) b.lines = [{ n: b.l1 || '', g: b.games || null, k: b.gk || null }, { n: b.l2 || '', g: null, k: 'all', off: !!b.noSeason }];
        for (const x of ['games', 'gk', 'l1', 'l2', 'noSeason']) delete b[x];
        const p = { ...(b.p || {}) }; for (const [id, v] of Object.entries(d.p || {})) p[id] = { ...(p[id] || {}), ...v, ...(v.ov ? { ov: v.ov } : {}) };
        pl.isheet[k] = { ...b, p, ...(d.top || {}), code, lg: LG, updatedAt: nowIso() };
      }, `Individual characteristics: ${D.name}`);
      draft = null; dropDraft(); msg = '✓ Saved for the whole staff';
    } catch (e) { msg = 'Not saved: ' + e.message; }
    render();
  }

  // ---------- events ----------
  const splitLast = (s) => { const i = s.lastIndexOf('|'); return [s.slice(0, i), s.slice(i + 1)]; };
  app.addEventListener('input', (e) => {
    const d = e.target.dataset, v = e.target.value;
    const ke = e.target.closest?.('[data-pfce]'); if (ke) { const [id, k] = splitLast(ke.dataset.pfce); setP(id, k, keysText(ke)); markDirty(); return; }
    if (d.pf && e.target.tagName !== 'SELECT') { const [id, k] = splitLast(d.pf); setP(id, k, v); markDirty(); return; }
    if (d.ov) { const [id, ln, k] = d.ov.split('|'); setOv(id, Number(ln), k, v.trim()); markDirty(); return; }
    if (d.lname) { setLine(Number(d.lname), { n: v }); markDirty(); const i = Number(d.lname), L = { ...lines()[i], i }; app.querySelectorAll(`.is-st tr.${i ? 'is-all' : 'is-sel'} th`).forEach((th) => { th.textContent = nameOf(L); }); return; }
    if (d.lab) { const L = { ...(cur().lab || {}) }; L[d.lab] = v; setTop('lab', L); markDirty(); return; }
    if (d.labu) { const L = { ...(cur().lab || {}) }; L[d.labu] = (window.HTAfmt ? HTAfmt.toText(e.target) : e.target.innerText).trim(); setTop('lab', L); markDirty(); return; }
  });
  app.addEventListener('change', (e) => {
    const d = e.target.dataset;
    if (d.team) { if (dirty() && !confirm('You have unsaved changes on this team. Leave without saving?')) { e.target.value = code; return; } load(e.target.value); return; }
    if (d.tgt) { setP(d.tgt, 'tgt', e.target.checked); markDirty(); render(); return; }
    if (d.pf && e.target.tagName === 'SELECT') { const [id, k] = splitLast(d.pf); setP(id, k, e.target.value); msg = ''; render(); return; }
    if (d.lab || d.lname) { msg = ''; render(); return; }
    if (d.unit) { setP(d.unit, 'unit', Number(e.target.value)); setP(d.unit, 'hide', false); msg = ''; render(); app.querySelector(`.is-card[data-pid="${CSS.escape(d.unit)}"]`)?.scrollIntoView({ block: 'center' }); return; }
    if (d.loff) { setLine(1, { off: !e.target.checked }); render(); return; }
    if (d.col) { const h = { ...(cur().hideCols || {}) }; if (e.target.checked) delete h[d.col]; else h[d.col] = true; setTop('hideCols', h); render(); return; }
    if (d.g) { const [i, c] = d.g.split('|').map(Number), h = new Set(codesOf(lines()[i])); if (e.target.checked) h.add(c); else h.delete(c); const L = allCodes().filter((x) => h.has(x)); setLine(i, { g: L.length === allCodes().length ? null : L, k: L.length === allCodes().length ? 'all' : 'pick' }); render(); return; }
    if (d.photofile) { const f = e.target.files?.[0]; if (f) uploadPhoto(d.photofile, f); }
  });
  // B / red / plain on the selected words of a scouting-keys box; Ctrl+B and Ctrl+I-free typing work as usual
  const kfx = (ed, k) => { if (!ed) return; ed.focus(); try { document.execCommand('styleWithCSS', false, false); } catch { /* old browsers */ }
    if (k === 'b') document.execCommand('bold'); else if (k === 'red') document.execCommand('foreColor', false, '#D7102A'); else { document.execCommand('removeFormat'); if (document.queryCommandState('bold')) document.execCommand('bold'); }
    ed.dispatchEvent(new Event('input', { bubbles: true })); };
  app.addEventListener('mousedown', (e) => { if (e.target.closest('[data-kfx]')) e.preventDefault(); });
  app.addEventListener('keydown', (e) => { const ed = e.target.closest?.('[data-pfce]'); if (!ed) return; if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') { e.preventDefault(); kfx(ed, 'b'); } });
  app.addEventListener('paste', (e) => { const ed = e.target.closest?.('[data-pfce]'); if (!ed) return; e.preventDefault(); document.execCommand('insertText', false, e.clipboardData.getData('text/plain')); });
  app.addEventListener('click', (e) => {
    const kb = e.target.closest('[data-kfx]'); if (kb) { kfx(kb.closest('.is-keys')?.querySelector('[data-pfce]'), kb.dataset.kfx); return; }
    const sm = e.target.closest('summary[data-cust]'); if (sm) { custOpen = !sm.parentElement.open; return; }
    const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
    if (d.lg) { if (d.lg !== LG) { if (dirty() && !confirm('Leave without saving your changes?')) return; LG = d.lg; boot(true); } return; }
    if (d.print) { editing.clear(); render(); downloadPdf(app.querySelector('button[data-print]')); return; }
    if (d.save) { save(); return; }
    if (d.needunlock) { const f = app.querySelector('.is-lock'); f?.scrollIntoView({ block: 'center' }); f?.querySelector('input[type=password]')?.focus(); const m = app.querySelector('.is-msg'); if (m) m.textContent = 'Type the team password below and press Unlock, then Save.'; return; }
    if (d.discard) { if (confirm('Discard your unsaved changes?')) { draft = null; dropDraft(); msg = ''; render(); } return; }
    if (d.mv) { const [id, dir] = splitLast(d.mv); moveTo(id, null, Number(dir)); return; }
    if (d.resetorder) { setTop('order', null); render(); return; }
    if (d.addgo) { const n = app.querySelector('[data-addn]')?.value.trim(); if (!n) return; const id = 'X_' + n.toLowerCase().replace(/[^a-z0-9]+/g, ''); const ex = (cur().extra || []).filter((x) => x.id !== id); ex.push({ id, n, no: app.querySelector('[data-addno]')?.value.trim() || '', pos: app.querySelector('[data-addpos]')?.value.trim() || '' }); setTop('extra', ex); setP(id, 'unit', 2); markDirty(); render(); return; }
    if (d.delx) { setTop('extra', (cur().extra || []).filter((x) => x.id !== d.delx)); markDirty(); render(); return; }
    if (d.swap) { const [a, c] = lines(); setTop('lines', [{ ...c, off: false }, { ...a, off: false }]); for (const p of D.players) { const ov = pf(p.id, 'ov'); if (ov && (Object.keys(ov[0] || {}).length || Object.keys(ov[1] || {}).length)) { touch(); draft.p[p.id] = { ...(draft.p[p.id] || {}), ov: { 0: ov[1] || {}, 1: ov[0] || {} } }; } } render(); return; }
    if (d.pick) { const i = Number(d.pick); pickOpen = pickOpen === i + 1 ? 0 : i + 1; render(); return; }
    if (d.quick) {
      const [i, q] = d.quick.split('|'), G = D.games;
      const L = q === 'all' ? G : q === 'l3' ? G.slice(0, 3) : q === 'l5' ? G.slice(0, 5) : q === 'l10' ? G.slice(0, 10) : G.filter((g) => (q === 'h' ? g.home : q === 'a' ? !g.home : q === 'w' ? g.us > g.them : g.us < g.them));
      setLine(Number(i), { g: q === 'all' ? null : L.map((g) => g.c), k: q }); render(); return;
    }
    if (d.ednum) { const id = d.ednum; if (editing.has(id)) editing.delete(id); else editing.add(id); render(); return; }
    if (d.clrov) { const id = d.clrov; if (!confirm('Use the automatic numbers again for this player?')) return; touch(); draft.p[id] = { ...(draft.p[id] || {}), ov: { 0: {}, 1: {} } }; render(); return; }
    if (d.labreset) { if (!confirm('Use the standard texts and show all columns again?')) return; setTop('lab', {}); setTop('hideCols', {}); render(); return; }
    if (d.showhid) { showHidden = !showHidden; render(); return; }
    if (d.hide) { setP(d.hide, 'hide', !pf(d.hide, 'hide')); msg = ''; render(); return; }
  });
  window.addEventListener('beforeprint', () => { if (D) render(); });
  window.addEventListener('beforeunload', (e) => { if (dirty()) { e.preventDefault(); e.returnValue = ''; } });
  app.addEventListener('dragstart', (e) => { const g = e.target.closest?.('.is-grip'); const c = g?.closest('.is-card'); if (!c) return; dragId = c.dataset.pid; c.classList.add('dragging'); try { e.dataTransfer.setData('text/plain', dragId); e.dataTransfer.effectAllowed = 'move'; } catch { /* */ } });
  app.addEventListener('dragend', () => { dragId = null; app.querySelectorAll('.dragging,.drop-before').forEach((x) => x.classList.remove('dragging', 'drop-before')); });
  app.addEventListener('dragover', (e) => { if (!dragId) return; const c = e.target.closest('.is-card[data-drop]'); if (!c || c.dataset.pid === dragId) return; e.preventDefault(); app.querySelectorAll('.drop-before').forEach((x) => x.classList.remove('drop-before')); c.classList.add('drop-before'); });
  app.addEventListener('drop', (e) => { if (!dragId) return; const c = e.target.closest('.is-card[data-drop]'); const id = dragId; dragId = null; if (!c || c.dataset.pid === id) return; e.preventDefault(); moveTo(id, c.dataset.pid); });

  async function load(c) {
    code = c; draft = loadDraft(); msg = draft ? 'Unsaved changes from before were kept on this device — save them for the staff' : ''; DEFU = null; pickOpen = 0; showHidden = false; editing.clear();
    try { D = await (await fetch(`${BASE()}${encodeURIComponent(c)}.json`, { cache: 'no-store' })).json(); } catch { app.innerHTML = '<p class="muted">Could not load this team.</p>'; return; }
    try { history.replaceState(null, '', `?${LG === 'il' ? 'lg=il&' : ''}team=${encodeURIComponent(c)}`); } catch { /* */ }
    render();
  }
  // ---------- the download: every page drawn to an image and saved as one PDF, so it looks the same on every device ----------
  const toData = (blob) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(blob); });
  let FONTCSS = null;
  async function fontCss() {
    if (FONTCSS) return FONTCSS;
    const F = [['HTA Anton', 400, 'Anton-Regular'], ['HTA Fira', 400, 'FiraSans-Regular'], ['HTA Fira', 600, 'FiraSans-SemiBold'], ['HTA Fira', 700, 'FiraSans-Bold'], ['HTA Fira', 800, 'FiraSans-ExtraBold']];
    const out = await Promise.all(F.map(async ([f, w, n]) => `@font-face{font-family:'${f}';font-weight:${w};src:url(${await toData(await (await fetch(new URL(`fonts/${n}.woff`, document.baseURI))).blob())}) format('woff')}`));
    return (FONTCSS = out.join('\n'));
  }
  function ispCss() {
    let t = '';
    for (const sh of document.styleSheets) { let R; try { R = sh.cssRules; } catch { continue; } for (const r of R) if (r.selectorText && /\.isp/.test(r.selectorText) && !/\.isp-r|^\.isp$/.test(r.selectorText)) t += r.cssText + '\n'; }
    return t;
  }
  function pdfBytes(pages, W, H) {
    // pages: [{jpg: Uint8Array, w, h}] — one full-page JPEG per page
    const enc = new TextEncoder(), parts = [], offs = [];
    let len = 0; const push = (x) => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); len += b.length; };
    const obj = (n, body) => { offs[n] = len; push(`${n} 0 obj\n`); for (const b of [].concat(body)) push(b); push('\nendobj\n'); };
    push('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
    const n = pages.length, kids = pages.map((_, i) => `${3 + i * 3} 0 R`).join(' ');
    obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
    obj(2, `<< /Type /Pages /Kids [${kids}] /Count ${n} >>`);
    pages.forEach((p, i) => {
      const pg = 3 + i * 3, ct = pg + 1, im = pg + 2, cs = `q ${W} 0 0 ${H} 0 0 cm /Im0 Do Q`;
      obj(pg, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /XObject << /Im0 ${im} 0 R >> >> /Contents ${ct} 0 R >>`);
      obj(ct, [`<< /Length ${cs.length} >>\nstream\n`, cs, '\nendstream']);
      obj(im, [`<< /Type /XObject /Subtype /Image /Width ${p.w} /Height ${p.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpg.length} >>\nstream\n`, p.jpg, '\nendstream']);
    });
    const xref = len, total = 3 + n * 3;
    push(`xref\n0 ${total}\n0000000000 65535 f \n`);
    for (let i = 1; i < total; i++) push(`${String(offs[i]).padStart(10, '0')} 00000 n \n`);
    push(`trailer\n<< /Size ${total} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
    return new Blob(parts, { type: 'application/pdf' });
  }
  function fitKeys(root) {
    for (const k of root.querySelectorAll('.isp-keys')) {
      const ul = k.querySelector('ul'); if (!ul) continue;
      const F0 = root.querySelector('.isp-one') || root.classList?.contains('isp-one') ? 8.6 : 10.5;
      const run = () => { let fs = F0; ul.style.fontSize = fs + 'pt'; ul.style.lineHeight = '1.22'; while (k.scrollHeight > k.clientHeight + 1 && fs > 5.8) { fs -= 0.3; ul.style.fontSize = fs.toFixed(1) + 'pt'; ul.style.lineHeight = fs < 8.5 ? '1.15' : '1.22'; } return fs; };
      const one = run();
      if (one < F0 - 1.2 && ul.children.length > 3) { ul.style.columns = '2'; ul.style.columnGap = '5mm'; const two = run(); if (two <= one) { ul.style.columns = ''; run(); } }
    }
  }
  let busy = false;
  async function downloadPdf(btn) {
    if (busy) return; busy = true;
    const label = btn?.textContent; if (btn) { btn.disabled = true; btn.textContent = 'Preparing the PDF…'; }
    const host = document.createElement('div'); host.className = 'isp-r';
    try {
      await document.fonts?.load?.("16px 'HTA Anton'"); await Promise.all([400, 600, 700, 800].map((w) => document.fonts?.load?.(`${w} 12px 'HTA Fira'`)));
      host.innerHTML = printView(); document.body.appendChild(host);
      // pictures: photos and crests must be inside the file
      await Promise.all([...host.querySelectorAll('[data-photo]')].map(async (el) => { const v = PHOTOS[el.dataset.photo]; if (v) { el.innerHTML = `<img src="${esc(v)}" alt="">`; el.classList.add('has'); } }));
      await Promise.all([...host.querySelectorAll('img')].map(async (im) => { if (/^data:/.test(im.src)) return; try { im.src = await toData(await (await fetch(im.src, { mode: 'cors' })).blob()); } catch { im.remove(); } }));
      await Promise.all([...host.querySelectorAll('img')].map((im) => (im.complete ? 0 : new Promise((r) => { im.onload = im.onerror = r; }))));
      fitKeys(host);
      const css = (await fontCss()) + '\n' + ispCss();
      const SC = 2.4, out = [];
      for (const sec of host.querySelectorAll('.isp-page')) {
        const w = sec.offsetWidth, h = sec.offsetHeight;
        const xml = new XMLSerializer().serializeToString(sec);
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.round(w * SC)}" height="${Math.round(h * SC)}" viewBox="0 0 ${w} ${h}"><foreignObject x="0" y="0" width="${w}" height="${h}"><div xmlns="http://www.w3.org/1999/xhtml" class="${esc(host.querySelector('.isp')?.className || 'isp')}" style="display:block;margin:0;font-family:'HTA Fira',Arial,sans-serif;color:#1C1D24"><style>${css.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</style>${xml}</div></foreignObject></svg>`;
        const img = new Image(); img.decoding = 'sync';
        const url = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
        await new Promise((res, rej) => { img.onload = res; img.onerror = () => rej(new Error('draw')); img.src = url; });
        const cv = document.createElement('canvas'); cv.width = Math.round(w * SC); cv.height = Math.round(h * SC);
        const cx = cv.getContext('2d'); cx.fillStyle = '#fff'; cx.fillRect(0, 0, cv.width, cv.height);
        cx.drawImage(img, 0, 0, cv.width, cv.height);
        await new Promise((r) => setTimeout(r, 60)); cx.drawImage(img, 0, 0, cv.width, cv.height); // Safari: second draw once pictures are decoded
        const b = await new Promise((r) => cv.toBlob(r, 'image/jpeg', 0.92));
        out.push({ jpg: new Uint8Array(await b.arrayBuffer()), w: cv.width, h: cv.height });
      }
      const pdf = pdfBytes(out, 841.89, 595.28);
      const a = document.createElement('a'); a.href = URL.createObjectURL(pdf); a.download = `${D.name} - Individual characteristics.pdf`;
      document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
    } catch (e) {
      console.warn('PDF build failed, printing instead', e);
      setTimeout(() => window.print(), 50);
    } finally { host.remove(); busy = false; if (btn) { btn.disabled = false; btn.textContent = label; } }
  }
  async function boot(switching) {
    const qs = new URLSearchParams(location.search);
    if (qs.has('embed') && !switching) {
      document.documentElement.classList.add('is-embed');
      const post = () => { try { parent.postMessage({ isH: document.documentElement.scrollHeight }, '*'); } catch { /* */ } };
      try { new ResizeObserver(post).observe(document.body); } catch { setInterval(post, 1500); }
    }
    if (!switching && !qs.get('lg') && !qs.get('team')) {
      try {
        const nx = (ix) => Math.min(...(ix?.teams || []).map((t) => (t[3] ? new Date(t[3]).getTime() : Infinity)).filter((u) => u > Date.now() - 3 * 3600e3), Infinity);
        const [e, i] = await Promise.all(['pregame/', 'il/pregame/'].map((b) => fetch(b + 'index.json', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null)));
        if (nx(i) < nx(e)) LG = 'il';
      } catch { /* keep EuroLeague */ }
    }
    try { IDX = await (await fetch(BASE() + 'index.json', { cache: 'no-store' })).json(); } catch { app.textContent = 'Could not load the list of opponents.'; return; }
    if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname) && qs.has('demo')) { const mem = { isheet: {} }; window.HTAStaff = { ready: async () => mem, save: async (fn) => { fn(mem); return mem; }, canSave: () => true, putPhoto: async () => 'demo', plan: mem }; }
    if (!switching) { S = window.HTAStaff; ST = S ? await S.ready() : null; S?.onChange?.((pl) => { ST = pl; }); }
    const want = switching ? null : qs.get('team');
    const now = Date.now(), next = IDX.teams.find((t) => t[3] && new Date(t[3]).getTime() > now - 3 * 3600e3);
    await load(IDX.teams.some((t) => t[0] === want) ? want : (next || IDX.teams[0])[0]);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => boot()); else boot();
})();
