// HTA LAB — Pre-game scouting report, modelled on the staff's printed report: depth chart, leaders, team stats,
// players by position with the staff's descriptions, box scores, shot charts and the opponent's last games.
// Numbers come from pregame/<team>.json (built after every round). What the staff writes — descriptions, depth chart,
// groups, notes — is saved encrypted in the staff store (record type "scout", one record per opponent).
(() => {
  const app = document.getElementById('pg-app'); if (!app) return;
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const norm = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z\s]/g, ' ').split(/\s+/).filter(Boolean).sort().join(' ');
  const nowIso = () => new Date().toISOString();
  const f1 = (v) => (v == null || !Number.isFinite(v) ? '–' : v.toFixed(1));
  const pc = (m, a) => (a ? (100 * m / a).toFixed(1) + '%' : '-');
  const K = {}; // index of the stat keys
  let free = false, freeT = 0, showSnap = true, IDX = null, D = null, S = null, ST = null, code = '', edit = false, msg = '', importing = false, importText = '', drafts = {}, photoState = {};
  const PHOTOS = {};
  let LG = new URLSearchParams(location.search).get('lg') === 'il' ? 'il' : 'el';
  const BASE = () => (LG === 'il' ? 'il/pregame/' : 'pregame/'), RK = () => (LG === 'il' ? 'il:' + code : code), PH = () => (LG === 'il' ? 'IL_' : 'EL_');
  const R = () => (ST?.scout?.[RK()] && !ST.scout[RK()].deleted ? ST.scout[RK()] : {});

  // ---------- helpers on stat lines ----------
  const tv = (line, k) => line.t[K[k]] || 0;
  const pg = (line, k) => (line.gp ? tv(line, k) / line.gp : 0);
  const ma = (line, m, a) => `${f1(pg(line, m))}-${f1(pg(line, a))}`;
  const mat = (line, m, a) => `${tv(line, m)}-${tv(line, a)}`;
  const posShort = (p) => { const s = String(p || '').toLowerCase(); return s.startsWith('c') ? 'C' : s.startsWith('f') ? 'F' : s.startsWith('g') ? 'G' : ''; };
  const short = (n) => { const w = String(n || '').split(' '); return w.length > 1 ? w.slice(1).join(' ') : n; };
  const byId = (id) => D.players.find((p) => p.id === id) || extras().find((p) => p.id === id);
  const nameNo = (p) => `${p.no ? p.no + ' ' : ''}${esc(p.n)}`;

  // depth chart: saved one, else a first guess from positions, assists and height
  function autoDepth() {
    const L = D.players.filter((p) => p.gp >= 2), out = { PG: [], SG: [], SF: [], PF: [], C: [] };
    for (const p of L) {
      const ps = posShort(p.pos);
      if (ps === 'G') (pg(p, 'ast') >= 2.5 ? out.PG : out.SG).push(p.id);
      else if (ps === 'F') ((p.ht || 0) >= 203 ? out.PF : out.SF).push(p.id);
      else if (ps === 'C') out.C.push(p.id);
      else out.SF.push(p.id);
    }
    for (const k of Object.keys(out)) out[k] = out[k].slice(0, 3);
    if (!out.PG.length && out.SG.length > 1) out.PG.push(out.SG.shift());
    return out;
  }
  const depth = () => R().depth || autoDepth();
  const slotOf = (id) => { const d = depth(); for (const k of Object.keys(d)) if ((d[k] || []).includes(id)) return k; return ''; };
  const groupOf = (p) => { const g = R().grp?.[p.id]; if (g) return g; if (p.gp < 3 || (p.min / Math.max(1, p.gp)) < 8) return 'L'; const s = slotOf(p.id); if (s === 'PG' || s === 'SG') return 'G'; if (s === 'SF' || s === 'PF') return 'F'; if (s === 'C') return 'C'; return posShort(p.pos) || 'F'; };
  const descOf = (p) => (R().desc?.[p.id] != null ? R().desc[p.id] : null);
  const linesOf = (txt) => String(txt || '').split('\n').map((x) => x.trim()).filter(Boolean);
  const bulletHtml = (line) => { const m = line.replace(/^[-•·*]\s*/, '').match(/^(.{2,48}?)\s+[-–—]\s+(.+)$/); return m ? `<li><b>${esc(m[1])}</b> - ${esc(m[2])}</li>` : `<li>${esc(line.replace(/^[-•·*]\s*/, ''))}</li>`; };

  // ---------- header shown on every printed page ----------
  function when() { if (!D.next?.utc) return ''; return new Date(D.next.utc).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }).replace(/(\d+),/, (m, d) => d + ({ 1: 'st', 2: 'nd', 3: 'rd', 21: 'st', 22: 'nd', 23: 'rd', 31: 'st' }[d] || 'th')); }
  function head() {
    const r = R(), n = D.next;
    const title = r.title || `Hapoel Tel Aviv vs ${short(D.name).replace(/^Basketball |^Basket /, '')} - ${D.comp || 'EuroLeague'}${n ? ` Round ${n.r} (${n.home ? 'Home' : 'Away'})` : ''}`;
    return `<header class="pg-head"><span class="pg-cr">${D.hapCrest ? `<img src="${esc(D.hapCrest)}" alt="">` : ''}</span><div><h2>${esc(title)}</h2><p>Hapoel Tel Aviv vs. ${esc(D.name)}${n ? ' | ' + esc(when()) : ''}</p></div><span class="pg-cr">${D.crest ? `<img src="${esc(D.crest)}" alt="">` : ''}</span></header>`;
  }
  const SECNO = { 'pg-depth': '01', 'pg-team': '02', 'pg-G': '03', 'pg-box': '04', 'pg-hbox': '04', 'pg-shots': '05', 'pg-last': '06' };
  let SEEN = new Set(), PL1 = false;
  const SECNAMES = { 'pg-depth': 'Depth chart page', 'pg-team': 'Team stats page', 'pg-G': 'Guards', 'pg-F': 'Forwards', 'pg-C': 'Centers', 'pg-L': 'Limited role', 'pg-box': 'Opponent box scores', 'pg-hbox': 'Hapoel box scores', 'pg-shots': 'Shot charts', 'pg-games': 'Games in full' };
  function secTools(key, title, hidden) {
    const r = R(), t = drafts['t:' + key] ?? r.titles?.[key] ?? '', n = drafts['n:' + key] ?? r.secNote?.[key] ?? '';
    return `<div class="pg-sectools no-print"><div class="pg-str"><b>✎ ${esc(SECNAMES[key] || 'Section')}</b><input data-sectitle="${key}" value="${esc(t)}" placeholder="${esc(title || 'Title')}" aria-label="Section title"><button type="button" class="btn small" data-savesec="${key}">Save</button>${t || n ? `<button type="button" class="btn ghost small" data-resetsec="${key}">Reset</button>` : ''}<button type="button" class="btn ghost small" data-togsec="${key}">${hidden ? '👁 Show in report' : '✕ Hide section'}</button></div><textarea data-secnote="${key}" rows="${Math.max(2, linesOf(n).length + 1)}" placeholder="Your note for this section — printed in a box under the title (optional)">${esc(n)}</textarea></div>`;
  }
  const page = (title, body, cls = '', id = '', key = id) => {
    const r = R(), hidden = !!key && (r.hideSec || []).includes(key), first = !!key && !SEEN.has(key);
    if (key) SEEN.add(key);
    if (hidden && !edit) return '';
    // printed PDF: only chapters start a new page; everything else flows on (no table is ever split)
    const chap = first && (['pg-depth', 'pg-box', 'pg-shots', 'pg-games'].includes(key) || (/^pg-[GFCLX]$/.test(key) && !PL1 && (PL1 = true)));
    const t0 = key ? r.titles?.[key] : '', t = t0 ? (/\(cont\.\)$/.test(title) ? t0 + ' (cont.)' : t0) : title;
    const note = first && key ? r.secNote?.[key] : '';
    const no = SECNO[key] && first ? `<small>${SECNO[key]}</small>` : '';
    return `<section class="pg-page ${cls}${chap ? ' pg-chap' : ''}${hidden ? ' pg-secoff no-print' : ''}"${id ? ` id="${id}"` : ''}>${head()}${edit && ST && first && key ? secTools(key, title, hidden) : ''}${t ? `<h3 class="pg-title">${no}<span>${esc(t)}</span></h3>` : ''}${note ? `<div class="pg-snote">${linesOf(note).map((x) => `<p>${esc(x)}</p>`).join('')}</div>` : ''}${hidden ? '<p class="pg-offmsg">Hidden — not in the PDF. Click “Show in report” to bring it back.</p>' : body}</section>`;
  };

  // ---------- per-section choice of games and players (saved with the report) ----------
  const SECMODES = { all: 'All games', h: 'Home games', a: 'Away games', w: 'Wins', l: 'Losses', l5: 'Last 5 games', l3: 'Last 3 games', pick: 'Games I choose' };
  const sc = (sec) => ({ k: 'all', g: [], hide: [], ...(R().sec?.[sec] || {}) });
  const secGames = (sec, list) => { const c = sc(sec); return c.k === 'pick' ? list.filter((g) => c.g.includes(g.c)) : pick(list, c.k); };
  const secHide = (sec) => new Set(sc(sec).hide || []);
  const secLabel = (sec, list) => { const c = sc(sec); if (c.k === 'all') return ''; const G = secGames(sec, list); return ` · ${c.k === 'pick' ? 'chosen games' : SECMODES[c.k].toLowerCase()} (${G.length})`; };
  // player lines for a section: the season line, or the line from the chosen games
  function secLines(sec) { const c = sc(sec); if (c.k === 'all') return null; return new Map(linesFrom(secGames(sec, D.games), new Set()).map((x) => [x.id, x])); }
  const ZL0 = () => ({ gp: 0, gs: 0, min: 0, t: new Array(D.tk.length).fill(0) });
  function teamAgg(G) {
    const T = ['pts', 'fgm2', 'fga2', 'fgm3', 'fga3', 'ftm', 'fta', 'ast', 'tov', 'oreb', 'reb', 'stl', 'blk', 'pf'];
    const z = () => Object.fromEntries(T.map((k) => [k, 0])), off = z(), def = z();
    for (const g of G) T.forEach((k, i) => { off[k] += g.tot[i] || 0; def[k] += g.otot[i] || 0; });
    return { off: { n: G.length, t: off }, def: { n: G.length, t: def } };
  }
  function secEditor(sec, { list = D.games, players = null, games = true, note = '' } = {}) {
    if (!edit) return '';
    const c = sc(sec), hide = new Set(c.hide || []), sel = new Set(c.g || []);
    return `<div class="pg-boxed pg-sec no-print">${games ? `<div class="pg-bxr"><b>Games:</b><select data-secmode="${sec}">${Object.entries(SECMODES).map(([k, l]) => `<option value="${k}"${c.k === k ? ' selected' : ''}>${l}</option>`).join('')}</select>${c.k !== 'all' ? `<span class="muted small">${secGames(sec, list).length} games</span>` : ''}</div>
${c.k === 'pick' ? `<div class="pg-bxr"><button type="button" class="linkish" data-secset="${sec}|all">all</button> · <button type="button" class="linkish" data-secset="${sec}|none">none</button> · <button type="button" class="linkish" data-secset="${sec}|h">home</button> · <button type="button" class="linkish" data-secset="${sec}|a">away</button></div><div class="pg-glist">${list.map((g) => `<label class="pg-pchk${sel.has(g.c) ? ' on' : ''}"><input type="checkbox" data-secg="${sec}|${g.c}"${sel.has(g.c) ? ' checked' : ''}>${esc(new Date(g.date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }))} ${g.home ? 'vs' : 'at'} ${esc(g.opp)} <b class="${g.us > g.them ? 'pos' : 'neg'}">${g.us > g.them ? 'W' : 'L'} ${g.us}-${g.them}</b></label>`).join('')}</div>` : ''}` : ''}
${players ? `<div class="pg-bxr"><b>Players:</b>${players.map((p) => `<label class="pg-pchk${hide.has(p.id) ? '' : ' on'}"><input type="checkbox" data-secpl="${sec}|${esc(p.id)}"${hide.has(p.id) ? '' : ' checked'}>${p.no ? '#' + esc(p.no) + ' ' : ''}${esc(p.n)}</label>`).join('')}</div>` : ''}${note ? `<p class="muted small" style="margin:0">${note}</p>` : ''}</div>`;
  }
  function secSave(sec, fn) { return put((o) => { const all = { ...(o.sec || {}) }; all[sec] = fn({ k: 'all', g: [], hide: [], ...(all[sec] || {}) }); return { ...o, sec: all }; }, `Scouting report (${sec}): ${D.name}`); }

  // ---------- page 1: depth chart, leaders, comparison, points per period ----------
  function depthHtml() {
    const d = depth(), cols = ['PG', 'SG', 'SF', 'PF', 'C'], opts = PL().filter((p) => p.gp >= 1 || p.extra);
    if (edit) return `<table class="pg-depth"><thead><tr>${cols.map((c) => `<th>${c}</th>`).join('')}</tr></thead><tbody>${[0, 1, 2].map((i) => `<tr>${cols.map((c) => `<td><select data-depth="${c}" data-i="${i}"><option value="">—</option>${opts.map((p) => `<option value="${esc(p.id)}"${(d[c] || [])[i] === p.id ? ' selected' : ''}>${p.no ? '#' + esc(p.no) + ' ' : ''}${esc(p.n)}</option>`).join('')}</select></td>`).join('')}</tr>`).join('')}</tbody></table><p class="pg-hint no-print">Choose up to three players per position. <button type="button" class="linkish" data-autodepth="1">Reset to the automatic guess</button></p>`;
    const cell = (p) => { if (!p) return '<td class="e"></td>'; const pp = p.gp ? pg(p, 'pts') : null, mm = p.gp ? p.min / p.gp : null; return `<td><div class="pg-dp">${p.no ? `<b>${esc(p.no)}</b>` : '<b>–</b>'}<span><em>${esc(p.n)}</em>${pp != null ? `<small>${f1(pp)} PTS · ${Math.round(mm)} MIN</small>` : ''}</span></div></td>`; };
    return `<table class="pg-depth pg-depthv"><thead><tr><th class="rk"></th>${cols.map((c) => `<th>${c}</th>`).join('')}</tr></thead><tbody>${[0, 1, 2].map((i) => `<tr><th class="rk">${['1st', '2nd', '3rd'][i]}</th>${cols.map((c) => cell(byId((d[c] || [])[i]))).join('')}</tr>`).join('')}</tbody></table>`;
  }
  function leaders() {
    const FL = secLines('lead'), hide = secHide('lead');
    const L = D.players.filter((p) => groupOf(p) !== 'X' && !hide.has(p.id)).map((p) => (FL ? { ...p, ...(FL.get(p.id) || ZL0()) } : p)).filter((p) => p.gp >= (FL ? 1 : 2));
    const tbl = (title, rows, heads) => { const mx = Math.max(...rows.map((r) => parseFloat(String(r[1]).split('-')[0]) || 0), 0.01); return `<div class="pg-lead"><h4>${title}</h4><table><thead><tr><th>#</th><th>Player</th>${heads.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr><td>${esc(r[0].no)}</td><td class="pl"><span>${esc(r[0].n)}</span><i class="lb" style="width:${Math.round(100 * (parseFloat(String(r[1]).split('-')[0]) || 0) / mx)}%"></i></td>${r.slice(1).map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`; };
    const top = (arr, f) => arr.slice().sort((a, b) => f(b) - f(a)).slice(0, 5);
    const min3 = FL ? 3 : 8;
    return `${secEditor('lead', { players: D.players.filter((p) => groupOf(p) !== 'X') })}${secLabel('lead', D.games) ? `<p class="pg-note">Leader tables${secLabel('lead', D.games)}</p>` : ''}<div class="pg-leads">
${tbl('Top Scorers', top(L, (p) => pg(p, 'pts')).map((p) => [p, f1(pg(p, 'pts')), `${f1(pg(p, 'fgm2') + pg(p, 'fgm3'))}-${f1(pg(p, 'fga2') + pg(p, 'fga3'))}`, `${tv(p, 'fgm2') + tv(p, 'fgm3')}-${tv(p, 'fga2') + tv(p, 'fga3')}`, pc(tv(p, 'fgm2') + tv(p, 'fgm3'), tv(p, 'fga2') + tv(p, 'fga3'))]), ['PTS', 'FGM-A', 'FGM-A', 'FG%'])}
${tbl('Top 3PT Shooters', top(L.filter((p) => tv(p, 'fga3') >= min3), (p) => pg(p, 'fgm3')).map((p) => [p, ma(p, 'fgm3', 'fga3'), mat(p, 'fgm3', 'fga3'), pc(tv(p, 'fgm3'), tv(p, 'fga3'))]), ['3PM-A', '3PM-A', '3P%'])}
${tbl('Free Throw Shooters (worst first)', L.filter((p) => tv(p, 'fta') >= min3).sort((a, b) => tv(a, 'ftm') / tv(a, 'fta') - tv(b, 'ftm') / tv(b, 'fta')).slice(0, 5).map((p) => [p, ma(p, 'ftm', 'fta'), mat(p, 'ftm', 'fta'), pc(tv(p, 'ftm'), tv(p, 'fta'))]), ['FTM-A', 'FTM-A', 'FT%'])}
${tbl('Top Rebounders', top(L, (p) => pg(p, 'reb')).map((p) => [p, f1(pg(p, 'reb')), f1(pg(p, 'oreb'))]), ['REB', 'ORB'])}
${tbl('Ball Control', top(L, (p) => pg(p, 'ast')).map((p) => [p, f1(pg(p, 'ast')), f1(pg(p, 'tov'))]), ['AST', 'TO'])}
${tbl('Top Steals & Blocks', top(L, (p) => pg(p, 'stl') + pg(p, 'blk')).map((p) => [p, f1(pg(p, 'stl')), f1(pg(p, 'blk'))]), ['STL', 'BLK'])}
</div>`;
  }
  const TROWS = [['PTS', (t, n) => f1(t.pts / n)], ['FGM-A', (t, n) => `${f1((t.fgm2 + t.fgm3) / n)}-${f1((t.fga2 + t.fga3) / n)}`], ['FG%', (t) => pc(t.fgm2 + t.fgm3, t.fga2 + t.fga3)], ['3PM-A', (t, n) => `${f1(t.fgm3 / n)}-${f1(t.fga3 / n)}`], ['3P%', (t) => pc(t.fgm3, t.fga3)], ['FTM-A', (t, n) => `${f1(t.ftm / n)}-${f1(t.fta / n)}`], ['FT%', (t) => pc(t.ftm, t.fta)], ['AST', (t, n) => f1(t.ast / n)], ['ORB', (t, n) => f1(t.oreb / n)], ['REB', (t, n) => f1(t.reb / n)], ['STL', (t, n) => f1(t.stl / n)], ['BLK', (t, n) => f1(t.blk / n)], ['TO', (t, n) => f1(t.tov / n)]];
  const cell = (x, f) => (x && x.n ? f(x.t, x.n) : '–');
  function compareHtml() {
    const me = short(D.name), cO = sc('cmp'), cH = sc('cmpH');
    const O = cO.k === 'all' ? D.split.all : teamAgg(secGames('cmp', D.games)), H = cH.k === 'all' ? D.hap.split.all : teamAgg(secGames('cmpH', D.hap.games));
    return `<h4 class="pg-sub">Team Stats Comparison — ${D.comp || 'EuroLeague'}${secLabel('cmp', D.games) ? ` · ${esc(me)}${secLabel('cmp', D.games)}` : ''}${secLabel('cmpH', D.hap.games) ? ` · Hapoel${secLabel('cmpH', D.hap.games)}` : ''}</h4>${edit ? `<div class="pg-two no-print"><div><b class="small">${esc(me)}</b>${secEditor('cmp')}</div><div><b class="small">Hapoel</b>${secEditor('cmpH', { list: D.hap.games })}</div></div>` : ''}<table class="pg-tab pg-cmp"><thead><tr><th>Stat</th><th>Hapoel</th><th>${esc(me)}</th><th>Hapoel allows</th><th>${esc(me)} allows</th></tr></thead><tbody>${TROWS.map(([l, f]) => `<tr><th>${l}</th><td>${cell(H.off, f)}</td><td>${cell(O.off, f)}</td><td>${cell(H.def, f)}</td><td>${cell(O.def, f)}</td></tr>`).join('')}</tbody></table>`;
  }
  function butterfly(H, O, me) {
    const rows = [['Points', (x) => x.t.pts / x.n, 1], ['FG%', (x) => 100 * (x.t.fgm2 + x.t.fgm3) / Math.max(1, x.t.fga2 + x.t.fga3), 1], ['3P%', (x) => 100 * x.t.fgm3 / Math.max(1, x.t.fga3), 1], ['3PA', (x) => x.t.fga3 / x.n, 0], ['FT made', (x) => x.t.ftm / x.n, 1], ['Assists', (x) => x.t.ast / x.n, 1], ['Off. rebounds', (x) => x.t.oreb / x.n, 1], ['Turnovers', (x) => x.t.tov / x.n, -1], ['Steals', (x) => x.t.stl / x.n, 1]];
    if (!H?.off?.n || !O?.off?.n) return '';
    return `<div class="pg-bf"><div class="pg-bfh"><b>Hapoel</b><span>offense, per game</span><b>${esc(me)}</b></div>${rows.map(([l, f, dir]) => { const a = f(H.off), b = f(O.off), m = Math.max(a, b, 0.01), wa = dir === 0 ? '' : (dir > 0 ? a > b : a < b) ? ' w' : '', wb = dir === 0 ? '' : (dir > 0 ? b > a : b < a) ? ' w' : ''; return `<div class="pg-bfr"><span class="v${wa}">${a.toFixed(1)}</span><i class="l${wa}"><s style="width:${Math.round(100 * a / m)}%"></s></i><em>${l}</em><i class="r${wb}"><s style="width:${Math.round(100 * b / m)}%"></s></i><span class="v${wb}">${b.toFixed(1)}</span></div>`; }).join('')}</div>`;
  }
  function periodsHtml() {
    const c = sc('per'), L = (c.k === 'all' ? D.games.slice(0, 4) : secGames('per', D.games)).filter((g) => g.q && g.q[0] && g.q[1]);
    const ed = secEditor('per', { note: '“All games” shows the last 4.' });
    if (!L.length) return ed;
    return `<h4 class="pg-sub">${esc(short(D.name))} — ${c.k === 'all' ? 'recent games' : 'chosen games'}, points per period</h4>${ed}<div class="pg-periods">${L.map((g) => `<table class="pg-tab"><thead><tr><th>${esc(new Date(g.date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }))} ${g.home ? 'vs' : 'at'}</th><th>1ST</th><th>2ND</th><th>3RD</th><th>4TH</th><th>Game</th></tr></thead><tbody><tr><th>${esc(short(D.name))}</th>${g.q[0].map((x) => `<td>${x}</td>`).join('')}<td><b>${g.us}</b></td></tr><tr><th>${esc(g.opp)}</th>${g.q[1].map((x) => `<td>${x}</td>`).join('')}<td><b>${g.them}</b></td></tr></tbody></table>`).join('')}</div>`;
  }
  function pfHtml() {
    if (!D.pf5) return '';
    return `<p class="pg-pf5"><b>Probable starting five</b> (confidence ${esc(D.pf5.conf.toLowerCase())}): ${D.pf5.ids.map((id) => { const p = byId(id); return p ? `${p.no ? '#' + esc(p.no) + ' ' : ''}${esc(p.n)}` : ''; }).filter(Boolean).join(' · ')}</p>`;
  }

  // ---------- page 2: team splits and results ----------
  function splitsHtml() {
    const cols = [['all', 'off', 'All (Off)'], ['w', 'off', 'Wins (Off)'], ['l', 'off', 'Losses (Off)'], ['h', 'off', 'Home (Off)'], ['a', 'off', 'Away (Off)'], ['all', 'def', 'All (Def)'], ['w', 'def', 'Wins (Def)'], ['l', 'def', 'Losses (Def)'], ['h', 'def', 'Home (Def)'], ['a', 'def', 'Away (Def)']];
    return `<div class="pg-scroll"><table class="pg-tab pg-splits"><thead><tr><th>Stat</th>${cols.map((c) => `<th class="${c[1]}">${c[2]}<br><small>${D.split[c[0]][c[1]].n} g</small></th>`).join('')}</tr></thead><tbody>${TROWS.map(([l, f]) => `<tr><th>${l}</th>${cols.map(([k, w]) => `<td class="${w}">${cell(D.split[k][w], f)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
<table class="pg-tab pg-results"><thead><tr><th>Opponent</th><th>Date</th><th>Site</th><th>Result</th><th>Score</th></tr></thead><tbody>${D.recent.map((g) => `<tr><td>${esc(g.opp)}</td><td>${esc(new Date(g.date).toLocaleDateString('en-US'))}</td><td>${g.home ? 'Home' : 'Away'}</td><td class="${g.us > g.them ? 'pos' : 'neg'}">${g.us > g.them ? 'Win' : 'Loss'}</td><td>${g.us}-${g.them}</td></tr>`).join('')}</tbody></table>`;
  }

  // ---------- player cards ----------
  const LINEHEAD = ['', 'GP-GS', 'MIN', 'PTS', '2PM-A', '2PM-A', '2P%', '3PM-A', '3PM-A', '3P%', 'FTM-A', 'FTM-A', 'FT%', 'AST', 'TO', 'ORB', 'REB', 'STL', 'BLK', 'PF'];
  const lineRow = (label, x) => `<tr><th>${esc(label)}</th><td>${x.gp}-${x.gs}</td><td>${f1(x.min / Math.max(1, x.gp))}</td><td><b>${f1(pg(x, 'pts'))}</b></td><td>${ma(x, 'fgm2', 'fga2')}</td><td>${mat(x, 'fgm2', 'fga2')}</td><td>${pc(tv(x, 'fgm2'), tv(x, 'fga2'))}</td><td>${ma(x, 'fgm3', 'fga3')}</td><td>${mat(x, 'fgm3', 'fga3')}</td><td>${pc(tv(x, 'fgm3'), tv(x, 'fga3'))}</td><td>${ma(x, 'ftm', 'fta')}</td><td>${mat(x, 'ftm', 'fta')}</td><td>${pc(tv(x, 'ftm'), tv(x, 'fta'))}</td>${['ast', 'tov', 'oreb', 'reb', 'stl', 'blk', 'pf'].map((k) => `<td>${f1(pg(x, k))}</td>`).join('')}</tr>`;
  // other competitions: lines found automatically + a line the staff typed in (per game numbers)
  const OTHF = [['gp', 'GP'], ['gs', 'GS'], ['min', 'MIN'], ['pts', 'PTS'], ['fgm2', '2PM'], ['fga2', '2PA'], ['fgm3', '3PM'], ['fga3', '3PA'], ['ftm', 'FTM'], ['fta', 'FTA'], ['ast', 'AST'], ['tov', 'TO'], ['oreb', 'ORB'], ['reb', 'REB'], ['stl', 'STL'], ['blk', 'BLK'], ['pf', 'PF']];
  function othLine(p) {
    const o = R().oth?.[p.id]; if (!o || !(Number(o.gp) > 0)) return null;
    const gp = Number(o.gp), t = new Array(D.tk.length).fill(0), v = (k) => Number(o[k]) || 0;
    for (const [k] of OTHF.slice(3)) if (K[k] != null) t[K[k]] = Math.round(v(k) * gp * 10) / 10;
    if (K.dreb != null) t[K.dreb] = t[K.reb] - t[K.oreb];
    return { lg: o.lg || 'Other', gp, gs: Math.min(gp, v('gs')), min: v('min') * gp, t, staff: true };
  }
  const domOf = (p) => { const m = othLine(p); return [...(p.dom || []).filter((x) => !m || x.lg !== m.lg), ...(m ? [m] : [])]; };
  function othEditor(p) {
    const o = R().oth?.[p.id] || {}, val = (k) => esc(drafts['o:' + p.id + '|' + k] ?? o[k] ?? '');
    return `<div class="pg-oth no-print"><div class="pg-bxr"><b>Other competition line</b><small class="muted">type his per-game numbers from the league site — shown as its own row + the combined row</small></div><div class="pg-othf"><label class="w">Competition<input data-oth="${esc(p.id)}|lg" value="${val('lg')}" placeholder="e.g. LNB, BSL, Europe Cup"></label>${OTHF.map(([k, l]) => `<label>${l}<input inputmode="decimal" data-oth="${esc(p.id)}|${k}" value="${val(k)}"></label>`).join('')}</div><div class="pg-edb"><button type="button" class="btn small" data-saveoth="${esc(p.id)}">Save line</button>${R().oth?.[p.id] ? `<button type="button" class="linkish" data-clroth="${esc(p.id)}">Remove line</button>` : ''}</div></div>`;
  }
  // every competition added together (this report's league + the other lines found for the player)
  function comboRow(p) {
    const L = domOf(p).filter((x) => x.gp); if (!L.length || !p.gp) return '';
    const c = { gp: p.gp, gs: p.gs || 0, min: p.min || 0, t: [...p.t] };
    for (const x of L) { c.gp += x.gp; c.gs += x.gs || 0; c.min += x.min || 0; (x.t || []).forEach((v, i) => { c.t[i] = (c.t[i] || 0) + (v || 0); }); }
    return lineRow(`26-27 All (${[LG === 'il' ? 'WL' : 'EL', ...L.map((x) => x.lg)].join(' + ')})`, c).replace('<tr>', '<tr class="pg-combo">');
  }
  function role(p) { return p.gs >= Math.max(3, 0.7 * p.gp) ? 'Starter' : p.gs > 0 ? 'Rotation' : (p.min / Math.max(1, p.gp)) >= 15 ? 'Bench scorer' : 'Bench'; }
  function card(p) {
    const slot = slotOf(p.id) || posShort(p.pos), d = descOf(p), auto = p.b || [], lines = d != null ? linesOf(d) : auto, g = groupOf(p);
    const draft = drafts[p.id] ?? (d != null ? d : auto.join('\n'));
    const FL = CARDL, x = FL ? { ...(FL.get(p.id) || ZL0()) } : p;
    const tiles = [['PTS', f1(pg(x, 'pts'))], ['REB', f1(pg(x, 'reb'))], ['AST', f1(pg(x, 'ast'))], ['3P%', tv(x, 'fga3') ? (100 * tv(x, 'fgm3') / tv(x, 'fga3')).toFixed(1) : '–'], ['MIN', f1(x.min / Math.max(1, x.gp))]];
    const gk = groupOf(p);
    return `<article class="pg-card${edit ? ' pg-drag' : ''}" data-pid="${esc(p.id)}" data-grpk="${gk}">${edit ? `<div class="pg-ctl no-print"><span class="pg-grip" draggable="true" title="Drag to move">⋮⋮ drag</span><button type="button" data-mv="${esc(p.id)}|-1" title="Move up">↑</button><button type="button" data-mv="${esc(p.id)}|1" title="Move down">↓</button>${gk !== 'X' ? `<button type="button" data-hide="${esc(p.id)}" title="Hide from the report">✕</button>` : ''}${p.extra ? `<button type="button" data-delx="${esc(p.id)}" title="Delete this added player">🗑</button>` : ''}</div>` : ''}
<div class="pg-left"><div class="pg-ph" data-photo="${esc(p.id)}"><span>${esc(p.no || '')}</span></div>${ST ? `<label class="pg-phbtn no-print"><input type="file" accept="image/*" data-photofile="${esc(p.id)}" hidden>📷 ${photoState[p.id] || 'Photo'}</label>` : ''}</div>
<div class="pg-cb">
<div class="pg-name"><span class="pg-no">${esc(p.no || '')}</span><h4>${esc(p.n)}</h4><span class="pg-chips">${slot ? `<i>${esc(slot)}</i>` : ''}${p.ht ? `<i>${p.ht} cm</i>` : ''}${p.age ? `<i>${p.age} yo</i>` : ''}<i class="r">${role(p)} · ${p.gs}/${p.gp} GS</i></span><span class="pg-threat t${threat(p)}" title="Threat level"><em>Threat</em><s></s><s></s><s></s></span></div>
<div class="pg-tiles">${tiles.map(([l, v]) => `<div><b>${v}</b><span>${l}</span></div>`).join('')}</div>
<div class="pg-scroll"><table class="pg-line"><thead><tr>${LINEHEAD.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${FL ? lineRow(`26-27 ${LG === 'il' ? 'WL' : 'EL'}${secLabel('cards', D.games)}`, x) : ''}${lineRow(p.lineLabel || (p.extra ? 'Added by the staff' : `26-27 ${D.comp || 'EuroLeague'}`), p)}${domOf(p).map((x) => lineRow(`26-27 ${x.lg}`, x)).join('')}${comboRow(p)}</tbody></table></div>${edit && ST ? othEditor(p) : ''}
${edit ? `<div class="pg-ed no-print"><label>Group <select data-grp="${esc(p.id)}">${[['G', 'Guards'], ['F', 'Forwards'], ['C', 'Centers'], ['L', 'Limited role / injuries'], ['X', 'Leave out of the report']].map(([k, l]) => `<option value="${k}"${g === k ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
<label class="pg-ta">Main description <small>one point per line — “Label - text” makes the label bold${d == null ? ' · this is the automatic draft from the numbers' : ''}</small><textarea data-desc="${esc(p.id)}" rows="${Math.max(5, linesOf(draft).length + 1)}">${esc(draft)}</textarea></label>
<div class="pg-edb"><button type="button" class="btn small" data-savedesc="${esc(p.id)}">Save</button><button type="button" class="btn ghost small" data-autodesc="${esc(p.id)}">＋ Add the automatic points</button>${d != null ? `<button type="button" class="linkish" data-cleardesc="${esc(p.id)}">Clear (back to automatic)</button>` : ''}</div></div>`
    : `<div class="pg-mdh"><span>Main Description</span>${d == null && auto.length ? '<small class="pg-auto no-print">automatic — press Edit to write yours</small>' : ''}</div><ul class="pg-desc">${lines.map(bulletHtml).join('') || '<li class="muted">—</li>'}</ul>`}
</div></article>`;
  }
  let CARDL = null;
  // ---------- players the staff added by hand (new signings, injured, from another league) ----------
  const LGNAME = { EL: 'EuroLeague', EC: 'EuroCup', IL: 'Winner League', LBA: 'Serie A', ACB: 'ACB', BBL: 'BBL', GR: 'Greek League', NBL: 'NBL', ABA: 'ABA League', VTB: 'VTB' };
  let POOLP = null, adding2 = null;
  const extras = () => (R().extra || []).map((x) => ({ gp: 0, gs: 0, min: 0, t: new Array(D.tk.length).fill(0), b: [], ...x, extra: true }));
  const PL = () => { const ids = new Set(D.players.map((p) => p.id)); return [...D.players, ...extras().filter((x) => !ids.has(x.id))]; };
  async function loadPool() { if (POOLP) return POOLP; try { POOLP = (await (await fetch('scouting-pool.json', { cache: 'no-store' })).json()).players; } catch { POOLP = []; } return POOLP; }
  function fromPoolRow(r) {
    const K2 = ['src', 'pid', 'name', 'team', 'teamName', 'pos', 'height', 'age', 'nat', 'gp', 'mpg', 'ppg', 'rpg', 'apg', 'spg', 'bpg', 'tpg', 'fgm2', 'fga2', 'fgm3', 'fga3', 'ftm', 'fta', 'ts', 'usg', 'pir', 'orpg', 'drpg', 'crest'];
    const o = Object.fromEntries(K2.map((k, i) => [k, r[i]])), g = o.gp || 0, t = new Array(D.tk.length).fill(0);
    const put2 = (k, v) => { if (K[k] != null) t[K[k]] = Math.round((v || 0) * 10) / 10; };
    put2('pts', o.ppg * g); put2('fgm2', o.fgm2); put2('fga2', o.fga2); put2('fgm3', o.fgm3); put2('fga3', o.fga3); put2('ftm', o.ftm); put2('fta', o.fta); put2('oreb', (o.orpg || 0) * g); put2('dreb', (o.drpg || 0) * g); put2('reb', o.rpg * g); put2('ast', o.apg * g); put2('stl', o.spg * g); put2('tov', o.tpg * g); put2('blk', o.bpg * g);
    return { id: o.src + '_' + o.pid, n: o.name, no: '', pos: o.pos || '', ht: o.height || null, age: o.age || null, gp: g, gs: 0, min: (o.mpg || 0) * g, t, lineLabel: `26-27 ${LGNAME[o.src] || o.src} (${o.teamName})` };
  }
  function addPanel() {
    if (!adding2) return '';
    const q = norm(adding2.q || ''), L = q.length >= 2 && POOLP ? POOLP.filter((r) => norm(r[2] + ' ' + r[4]).includes(q)).slice(0, 12) : [];
    return `<div class="pg-boxed pg-addp no-print"><div class="pg-bxr"><b>Add a player</b> <button type="button" class="linkish" data-addclose="1">close</button></div>
<div class="pg-bxr"><input type="search" data-addq="1" placeholder="Search any player on the site (all leagues)…" value="${esc(adding2.q || '')}" style="flex:1;min-width:240px"></div>
${L.length ? `<div class="pg-glist">${L.map((r) => `<button type="button" class="pg-pchk on" data-addpool="${esc(r[0])}|${esc(r[1])}">＋ ${esc(r[2])} <span class="muted">· ${esc(r[4])} · ${esc(LGNAME[r[0]] || r[0])}</span></button>`).join('')}</div>` : (q.length >= 2 ? '<p class="muted small" style="margin:0">Not on the site — add him by hand below.</p>' : '')}
<div class="pg-bxr"><b>Or by hand:</b><input data-addf="n" placeholder="Name" value="${esc(adding2.n || '')}"><input data-addf="no" placeholder="#" size="3" value="${esc(adding2.no || '')}"><select data-addf="g">${[['G', 'Guard'], ['F', 'Forward'], ['C', 'Center'], ['L', 'Limited role / injury']].map(([k, l]) => `<option value="${k}"${(adding2.g || 'G') === k ? ' selected' : ''}>${l}</option>`).join('')}</select><input data-addf="ht" placeholder="Height cm" size="7" value="${esc(adding2.ht || '')}"><input data-addf="age" placeholder="Age" size="4" value="${esc(adding2.age || '')}"><button type="button" class="btn small" data-addman="1">Add</button></div></div>`;
  }
  // order inside each group: saved order first, then by minutes
  const ordIdx = (k, id) => { const o = R().order?.[k] || []; const i = o.indexOf(id); return i < 0 ? 1e6 : i; };
  function moveTo(id, k, beforeId) {
    return put((o) => {
      const order = { ...(o.order || {}) }, grp = { ...(o.grp || {}) };
      for (const g of Object.keys(order)) order[g] = order[g].filter((x) => x !== id);
      const cur = PL().filter((p) => p.id !== id && groupOf(p) === k).sort((a, b) => ordIdx(k, a.id) - ordIdx(k, b.id) || b.min - a.min).map((p) => p.id);
      const at = beforeId ? cur.indexOf(beforeId) : -1; cur.splice(at < 0 ? cur.length : at, 0, id);
      order[k] = cur; grp[id] = k;
      return { ...o, order, grp };
    }, `Player order: ${D.name}`);
  }
  function groupPages() {
    CARDL = secLines('cards');
    const order = [['G', 'Guards'], ['F', 'Forwards'], ['C', 'Centers'], ['L', 'Limited Role/Injuries']];
    const pages = [];
    for (const [k, l] of order) {
      const L = PL().filter((p) => groupOf(p) === k).sort((a, b) => ordIdx(k, a.id) - ordIdx(k, b.id) || b.min - a.min);
      for (let i = 0; i < L.length; i += 4) pages.push(page(i ? `${l} (cont.)` : l, (k === 'G' && !i ? secEditor('cards', { note: 'Games for the numbers on every player card (the season line stays under it).' }) + (edit ? `<div class="pg-bxr no-print" style="margin:4px 0 10px"><button type="button" class="btn small" data-addopen="1">＋ Add a player</button><span class="muted small">Drag a card by ⋮⋮ (or use ↑ ↓) to change the order or move it to another group · ✕ hides a player from the report</span></div>${addPanel()}` : '') : '') + L.slice(i, i + 4).map(card).join(''), 'pg-players', i ? '' : 'pg-' + k, 'pg-' + k));
    }
    if (edit) { const X = PL().filter((p) => groupOf(p) === 'X'); if (X.length) pages.push(`<section class="pg-page no-print"><h3 class="pg-title">Hidden from the report</h3><p class="muted small">Choose a group on a card to bring the player back.</p>${X.map(card).join('')}</section>`); }
    return pages.join('');
  }

  // ---------- box scores built from the games (any split, any players) ----------
  const SPL = { all: 'All games', h: 'Home games', a: 'Away games', w: 'Wins', l: 'Losses', l5: 'Last 5 games', l3: 'Last 3 games', pick: 'Games I choose' };
  const nv = (v) => (v === 'sel' ? { k: 'pick', g: (R().games && R().games.length ? R().games : D.games.slice(0, 3).map((g) => g.c)) } : typeof v === 'string' ? { k: v } : v || { k: 'all' });
  const vTitle = (v) => (v.k === 'pick' ? `Chosen games` : SPL[v.k] || v.k);
  const selCodes = () => (R().games && R().games.length ? R().games : D.games.slice(0, 3).map((g) => g.c));
  const pick = (list, k) => (k === 'h' ? list.filter((g) => g.home) : k === 'a' ? list.filter((g) => !g.home) : k === 'w' ? list.filter((g) => g.us > g.them) : k === 'l' ? list.filter((g) => g.us < g.them) : k === 'l5' ? list.slice(0, 5) : k === 'l3' ? list.slice(0, 3) : k === 'pick' ? list : list);
  const pickV = (list, v) => (v.k === 'pick' ? list.filter((g) => (v.g || []).includes(g.c)) : pick(list, v.k));
  function linesFrom(list, hide) {
    const M = new Map();
    for (const g of list) for (const r of g.pl) {
      const id = r[19]; if (!id || hide.has(id) || !(r[2] > 0)) continue;
      const x = M.get(id) || { id, n: r[1], no: r[0], gp: 0, gs: 0, min: 0, t: new Array(D.tk.length).fill(0) };
      x.gp++; x.gs += r[18] ? 1 : 0; x.min += r[2] || 0;
      const add = (k, v) => { x.t[K[k]] += v || 0; };
      add('pts', r[3]); add('fgm2', r[4]); add('fga2', r[5]); add('fgm3', r[6]); add('fga3', r[7]); add('ftm', r[8]); add('fta', r[9]); add('ast', r[10]); add('tov', r[11]); add('oreb', r[12]); add('reb', r[13]); add('dreb', (r[13] || 0) - (r[12] || 0)); add('stl', r[14]); add('blk', r[15]); add('pf', r[16]);
      M.set(id, x);
    }
    return [...M.values()];
  }
  const recOf = (list) => { const w = list.filter((g) => g.us > g.them).length; return `${list.length} games, ${w}–${list.length - w}`; };
  function boxEditor(which) {
    const views = which === 'o' ? (R().boxViews || ['all']) : (R().hapViews || ['all']), hide = new Set(which === 'o' ? R().hideO || [] : R().hideH || []);
    const roster = which === 'o' ? D.players.map((p) => [p.id, p.n, p.no]) : linesFrom(D.hap.games, new Set()).sort((a, b) => b.min - a.min).map((x) => [x.id, x.n, x.no]);
    const games = which === 'o' ? D.games : D.hap.games;
    return `<div class="pg-boxed no-print"><div class="pg-bxr"><b>Box scores:</b>${views.map((v0, i) => { const v = nv(v0); return `<span class="pg-chipx">${esc(vTitle(v))}${v.k === 'pick' ? ` (${(v.g || []).length})` : ''}<button type="button" data-rmview="${which}|${i}" aria-label="Remove">✕</button></span>`; }).join('')}<button type="button" class="btn small" data-addpick="${which}">＋ Box score from games I choose</button><select data-addview="${which}"><option value="">＋ Other box score…</option>${Object.entries(SPL).filter(([k]) => k !== 'pick').map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></div>
${views.map((v0, i) => { const v = nv(v0); if (v.k !== 'pick') return ''; const sel = new Set(v.g || []); return `<div class="pg-bxr pg-vg"><b>Games for box score ${i + 1}:</b> <button type="button" class="linkish" data-vgall="${which}|${i}">all</button> · <button type="button" class="linkish" data-vgnone="${which}|${i}">none</button> · <button type="button" class="linkish" data-vgh="${which}|${i}|h">home</button> · <button type="button" class="linkish" data-vgh="${which}|${i}|a">away</button></div><div class="pg-glist">${games.map((g) => `<label class="pg-pchk${sel.has(g.c) ? ' on' : ''}"><input type="checkbox" data-vg="${which}|${i}|${g.c}"${sel.has(g.c) ? ' checked' : ''}>${esc(new Date(g.date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }))} ${g.home ? 'vs' : 'at'} ${esc(g.opp)} <b class="${g.us > g.them ? 'pos' : 'neg'}">${g.us > g.them ? 'W' : 'L'} ${g.us}-${g.them}</b></label>`).join('')}</div>`; }).join('')}
<div class="pg-bxr"><b>Players:</b>${roster.map(([id, n, no]) => `<label class="pg-pchk${hide.has(id) ? '' : ' on'}"><input type="checkbox" data-boxpl="${which}|${esc(id)}"${hide.has(id) ? '' : ' checked'}>${no ? '#' + esc(no) + ' ' : ''}${esc(n)}</label>`).join('')}</div></div>`;
  }
  function boxPage(which) {
    const isO = which === 'o', views = isO ? (R().boxViews || ['all']) : (R().hapViews || ['all']), hide = new Set(isO ? R().hideO || [] : R().hideH || []);
    const list = isO ? D.games : D.hap.games, team = isO ? D.name : 'Hapoel Tel Aviv';
    let html = edit ? boxEditor(which) : (ST ? `<p class="no-print pg-boxhint"><button type="button" class="btn ghost small" data-editbox="${which}">✎ Choose games and players for these box scores</button></p>` : '');
    for (const v0 of views) { const v = nv(v0), G = pickV(list, v); if (v.k === 'pick' && !G.length) { if (edit) html += `<p class="muted no-print">Tick the games for this box score above.</p>`; continue; } html += seasonBox(`${team} Box Score - ${D.comp || 'EuroLeague'} · ${vTitle(v)} (${recOf(G)}${v.k === 'pick' ? ': ' + G.map((g) => `${g.home ? 'vs' : 'at'} ${g.opp}`).join(', ') : ''})`, linesFrom(G, hide), null, teamLine(G)); }
    if (isO && D.players.some((p) => domOf(p).length)) html += seasonBox(`${D.name} - other competition (${[...new Set(D.players.flatMap((p) => domOf(p).slice(0, 1).map((x) => x.lg)))].join(', ')})`, D.players.filter((p) => domOf(p).length && !hide.has(p.id)).map((p) => ({ ...domOf(p)[0], n: p.n, no: p.no })), null, null);
    if (!isO && D.hap.il?.length) html += seasonBox('Hapoel Tel Aviv Box Score - Winner League', D.hap.il);
    if (!isO && D.hap.el?.length) html += seasonBox('Hapoel Tel Aviv Box Score - EuroLeague', D.hap.el);
    return html;
  }
  function gamesPicker() {
    const sel = new Set(selCodes());
    return `<div class="pg-boxed no-print"><div class="pg-bxr"><b>Games in the report:</b> <button type="button" class="linkish" data-gamesdef="1">last 3 (default)</button></div><div class="pg-glist">${D.games.map((g) => `<label class="pg-pchk${sel.has(g.c) ? ' on' : ''}"><input type="checkbox" data-gsel="${g.c}"${sel.has(g.c) ? ' checked' : ''}>${esc(new Date(g.date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }))} ${g.home ? 'vs' : 'at'} ${esc(g.opp)} <b class="${g.us > g.them ? 'pos' : 'neg'}">${g.us > g.them ? 'W' : 'L'} ${g.us}-${g.them}</b></label>`).join('')}</div></div>`;
  }

  // ---------- box scores ----------
  // team per-game line from the official team totals of the chosen games
  function teamLine(G) {
    const T = ['pts', 'fgm2', 'fga2', 'fgm3', 'fga3', 'ftm', 'fta', 'ast', 'tov', 'oreb', 'reb', 'stl', 'blk', 'pf'], t = new Array(D.tk.length).fill(0);
    let min = 0;
    for (const g of G) { T.forEach((k, i) => { if (K[k] != null) t[K[k]] += g.tot?.[i] || 0; }); for (const r of g.pl || []) min += r[2] || 0; }
    if (K.dreb != null) t[K.dreb] = t[K.reb] - t[K.oreb];
    return { gp: G.length, gs: G.length, min, t };
  }
  // no game list (other competition lines): add the players up, team games = most games played by anyone
  function teamFromLines(L) {
    const t = new Array(D.tk.length).fill(0); let min = 0;
    for (const x of L) { (x.t || []).forEach((v, i) => { t[i] += v || 0; }); min += x.min || 0; }
    const gp = Math.max(0, ...L.map((x) => x.gp || 0));
    return gp ? { gp, gs: gp, min, t } : null;
  }
  function seasonBox(title, list, key = null, team = undefined) {
    const L = list.filter((x) => x.gp > 0).sort((a, b) => pg(b, 'pts') - pg(a, 'pts'));
    if (!L.length) return '';
    const tot = (k) => L.reduce((s2, x) => s2 + tv(x, k), 0);
    return `<h4 class="pg-sub">${esc(title)}</h4><div class="pg-scroll"><table class="pg-tab pg-box"><thead><tr><th>#</th><th>Player</th>${LINEHEAD.slice(1).map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${L.map((x) => `<tr><td>${esc(x.no || '')}</td><td class="nm">${esc(x.n)}</td>${lineRow('', x).replace(/^<tr><th><\/th>/, '').replace(/<\/tr>$/, '')}</tr>`).join('')}${(() => { const T = team === undefined ? teamFromLines(L) : team; return T ? `<tr class="pg-tavg"><td></td><td class="nm">TEAM AVERAGE</td>${lineRow('', T).replace(/^<tr><th><\/th>/, '').replace(/<\/tr>$/, '').replace(/^<td>[^<]*<\/td>/, `<td>${T.gp} G</td>`)}</tr>` : ''; })()}</tbody></table></div>`;
  }
  function gameBox(b) {
    const H = ['#', 'Player', 'MIN', 'PTS', '2PM-A', '2P%', '3PM-A', '3P%', 'FTM-A', 'FT%', 'AST', 'TO', 'ORB', 'REB', 'STL', 'BLK', 'PF', '+/-'];
    const row = (r) => `<tr class="${r[18] ? 'st' : ''}"><td>${esc(r[0])}</td><td class="nm">${esc(r[1])}</td><td>${r[2] != null ? `${Math.floor(r[2])}:${String(Math.round((r[2] % 1) * 60)).padStart(2, '0')}` : ''}</td><td><b>${r[3]}</b></td><td>${r[4]}-${r[5]}</td><td>${pc(r[4], r[5])}</td><td>${r[6]}-${r[7]}</td><td>${pc(r[6], r[7])}</td><td>${r[8]}-${r[9]}</td><td>${pc(r[8], r[9])}</td>${[10, 11, 12, 13, 14, 15, 16].map((i) => `<td>${r[i]}</td>`).join('')}<td class="${r[17] > 0 ? 'pos' : r[17] < 0 ? 'neg' : ''}">${r[17] > 0 ? '+' : ''}${r[17]}</td></tr>`;
    const trow = (l, t) => `<tr class="tt"><td></td><td class="nm">${l}</td><td></td><td><b>${t[0]}</b></td><td>${t[1]}-${t[2]}</td><td>${pc(t[1], t[2])}</td><td>${t[3]}-${t[4]}</td><td>${pc(t[3], t[4])}</td><td>${t[5]}-${t[6]}</td><td>${pc(t[5], t[6])}</td><td>${t[7]}</td><td>${t[8]}</td><td>${t[9]}</td><td>${t[10]}</td><td>${t[11]}</td><td>${t[12]}</td><td>${t[13]}</td><td></td></tr>`;
    const day = new Date(b.date).toLocaleDateString('en-US', { weekday: 'short', month: 'long', day: 'numeric', year: 'numeric' }).toUpperCase();
    return `<div class="pg-game"><div class="pg-gh"><div>${D.crest ? `<img src="${esc(D.crest)}" alt="">` : ''}<b>${esc(D.name)}</b></div><div class="pg-gs"><span class="${b.us > b.them ? 'w' : ''}">${b.us}</span><span class="${b.them > b.us ? 'w' : ''}">${b.them}</span><small>${esc(day)} · ${b.home ? 'Home' : 'Away'}</small></div><div><b>${esc(b.opp)}</b>${b.oppCrest ? `<img src="${esc(b.oppCrest)}" alt="">` : ''}</div></div>
<div class="pg-scroll"><table class="pg-tab pg-box"><thead><tr>${H.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${b.pl.filter((r) => !new Set(R().hideO || []).has(r[19]) && (r[2] > 0 || r[18])).map(row).join('')}${trow('Team Total', b.tot)}${trow(esc(b.opp), b.otot)}</tbody></table></div></div>`;
  }
  function shotsPages() {
    const hide = secHide('shots'), ed = secEditor('shots', { games: false, players: D.players.filter((p) => p.shots), note: 'Shot charts are the whole season (the shot locations are not split by game here).' });
    const L = D.players.filter((p) => p.shots && groupOf(p) !== 'X' && !hide.has(p.id)).sort((a, b) => b.shots.a - a.shots.a);
    const out = [];
    for (let i = 0; i < L.length; i += 9) out.push(page(i ? 'Shot charts (cont.)' : `Shot charts — ${D.comp || 'EuroLeague'}`, `${i ? '' : ed}<div class="pg-shots">${L.slice(i, i + 9).map((p) => `<div class="pg-shot"><div class="pg-sch">${p.shots.svg}</div><div class="pg-scap"><span class="pg-big">${esc(p.no || '')}</span><b>${esc(p.n).toUpperCase()}</b><small>Overall ${p.shots.m}/${p.shots.a} · ${pc(p.shots.m, p.shots.a)}</small></div></div>`).join('')}</div><p class="pg-legend">Zones are coloured against the league: red = hotter than the league in that zone, blue = colder. Numbers are made/attempted.</p>`, 'pg-shotpage', i ? '' : 'pg-shots', 'pg-shots'));
    return out.join('');
  }

  function hero() {
    const n = D.next, r = R(), wrote = D.players.filter((p) => r.desc?.[p.id] != null).length, total = D.players.filter((p) => groupOf(p) !== 'X').length;
    const nav = [['pg-depth', 'Depth chart'], ['pg-team', 'Team stats'], ['pg-G', 'Guards'], ['pg-F', 'Forwards'], ['pg-C', 'Centers'], ['pg-L', 'Limited role'], ['pg-box', 'Box scores'], ['pg-hbox', 'Hapoel box'], ['pg-shots', 'Shot charts'], ['pg-last', 'Games']];
    return `<div class="pg-hero no-print"><div class="pg-hm"><span class="pg-hc">${D.hapCrest ? `<img src="${esc(D.hapCrest)}" alt="Hapoel">` : ''}</span><div><p class="pg-k">Pre-game scouting report${n ? ` · ${D.comp || 'EuroLeague'} Round ${n.r} · ${n.home ? 'Home' : 'Away'}` : ''}</p><h2>Hapoel <span>vs</span> ${esc(D.name)}</h2><p class="pg-hs">${n ? esc(when()) + (n.venue ? ' · ' + esc(n.venue) : '') + ' · ' : ''}${D.w}–${D.l} this season</p></div><span class="pg-hc">${D.crest ? `<img src="${esc(D.crest)}" alt="">` : ''}</span></div>
<div class="pg-prog"><div><b>${wrote}/${total}</b><span>players with your description</span></div><div><b>${r.depth ? '✓ yours' : 'auto'}</b><span>depth chart</span></div><div><b>${r.keys ? linesOf(r.keys).length : 0}</b><span>keys to the game</span></div><div><b>${selCodes().length}</b><span>games in full</span></div></div>
<nav class="pg-nav">${nav.map(([id, l]) => `<a href="#${id}">${l}</a>`).join('')}</nav></div>`;
  }

  // ---------- printed cover page ----------
  function cover() {
    const n = D.next, r = R(), A = D.split.all, t = A.off.t, d = A.def.t, g = Math.max(1, A.off.n);
    const big = [[`${D.w}–${D.l}`, 'Record'], [f1(t.pts / g), 'Points scored'], [f1(d.pts / g), 'Points allowed'], [pc(t.fgm3, t.fga3), '3-point %'], [f1(t.tov / g), 'Turnovers']];
    const five = (D.pf5?.ids || []).map(byId).filter(Boolean);
    const keys = linesOf(r.keys || '');
    const toc = [['01', 'Depth chart & leaders'], ['02', 'Team stats'], ['03', 'Players & scouting'], ['04', 'Box scores'], ['05', 'Shot charts'], ['06', 'Games in full']];
    return `<section class="pg-cover"><div class="pgc-top"><span class="pgc-cr">${D.hapCrest ? `<img src="${esc(D.hapCrest)}" alt="">` : ''}</span><div class="pgc-k">Hapoel Tel Aviv · Scouting report</div><span class="pgc-cr">${D.crest ? `<img src="${esc(D.crest)}" alt="">` : ''}</span></div>
<div class="pgc-mid"><p class="pgc-r">${D.comp || 'EuroLeague'}${n ? ` · Round ${n.r} · ${n.home ? 'Home' : 'Away'}` : ''}</p><h1><span>Hapoel Tel Aviv</span><em>vs</em><span>${esc(D.name)}</span></h1><p class="pgc-d">${n ? esc(when()) + (n.venue ? ' · ' + esc(n.venue) : '') : ''}</p></div>
<div class="pgc-big">${big.map(([v, l]) => `<div><b>${v}</b><span>${l}</span></div>`).join('')}</div>
<div class="pgc-cols"><div>${five.length ? `<h4>Probable starting five</h4><ol class="pgc-five">${five.map((p) => `<li><b>${esc(p.no || '')}</b>${esc(p.n)}<i>${esc(slotOf(p.id) || posShort(p.pos))}</i></li>`).join('')}</ol>` : ''}</div>
<div>${keys.length ? `<h4>Keys to the game</h4><ol class="pgc-keys">${keys.map((k) => `<li>${esc(k)}</li>`).join('')}</ol>` : `<h4>In this report</h4><ul class="pgc-toc">${toc.map(([a, b]) => `<li><b>${a}</b>${b}</li>`).join('')}</ul>`}</div></div>
<div class="pgc-foot"><span>Prepared by Danny Danieli — Head of Scouting</span><span>Hapoel Tel Aviv · Confidential — staff only</span></div></section>`;
  }
  const threat = (p) => { const L = D.players.filter((q) => q.gp >= 2).sort((a, b) => (pg(b, 'pts') + 0.5 * pg(b, 'ast')) - (pg(a, 'pts') + 0.5 * pg(a, 'ast'))); const i = L.findIndex((q) => q.id === p.id); return i < 0 ? 0 : i < 3 ? 3 : i < 6 ? 2 : 1; };
  const tags = (lines) => lines.map((l) => (l.replace(/^[-•·*]\s*/, '').match(/^(.{2,30}?)\s+[-–—]\s+/) || [])[1]).filter(Boolean).slice(0, 5);

  // ---------- the whole report ----------
  // ---------- "type anywhere": the printed report itself is editable; kept on this device ----------
  const FK = () => `hta-pg-free:${LG}:${RK()}`;
  function getSnap() { try { return JSON.parse(localStorage.getItem(FK()) || 'null'); } catch { return null; } }
  function saveFree() {
    const doc = app.querySelector('#pg-doc'); if (!doc) return;
    const c = doc.cloneNode(true);
    c.removeAttribute('contenteditable');
    c.querySelectorAll('[data-photo].has').forEach((e) => { e.classList.remove('has'); delete e.dataset.done; e.replaceChildren(); });
    try { localStorage.setItem(FK(), JSON.stringify({ html: c.innerHTML, at: Date.now(), up: D.updated })); const n = app.querySelector('.pg-freest'); if (n) n.textContent = '✓ Kept on this device ' + new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' }); }
    catch { const n = app.querySelector('.pg-freest'); if (n) n.textContent = 'Could not keep the changes (browser storage is full)'; }
  }
  function freeTop() {
    const sn = getSnap(); if (!sn && !free) return '';
    const t = sn ? new Date(sn.at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
    const stale = sn && R().updatedAt && new Date(R().updatedAt).getTime() > sn.at;
    if (edit) return sn ? `<div class="pg-freebar no-print"><b>Your typed changes (${esc(t)}) are hidden while you edit.</b> They come back when you click “Done editing”.</div>` : '';
    return `<div class="pg-freebar no-print${free ? ' on' : ''}">${free ? '<b>✏️ Typing mode — click any text, number or title in the report and type. Changes are kept on this device automatically.</b>' : sn && showSnap ? `<b>This report shows your typed changes (${esc(t)}).</b>` : sn ? '<b>Showing the clean report (your typed changes are kept).</b>' : ''}
<span class="pg-freest muted small"></span>${stale ? '<span class="pg-warn small">You changed the report settings after typing — discard the typed changes to see them.</span>' : ''}
${sn && !free ? `<button type="button" class="btn ghost small" data-snaptog="1">${showSnap ? 'Show clean report' : 'Show my typed changes'}</button>` : ''}${sn ? '<button type="button" class="btn ghost small" data-freediscard="1">Discard typed changes</button>' : ''}</div>`;
  }
  function afterRender() {
    const doc = app.querySelector('#pg-doc'); if (!doc || edit) return;
    const sn = getSnap();
    if (sn && (showSnap || free)) doc.innerHTML = sn.html;
    if (free) { doc.setAttribute('contenteditable', 'true'); doc.setAttribute('spellcheck', 'false'); doc.classList.add('pg-free'); doc.querySelectorAll('button,input,select,textarea,.pg-grip').forEach((x) => x.setAttribute('contenteditable', 'false')); }
  }

  function render() {
    if (!D) return;
    SEEN = new Set(); PL1 = false;
    const r = R();
    const notes = edit
      ? `<label class="pg-ta no-print">Keys to the game (shown on page 1) <textarea data-keys="1" rows="4" placeholder="One key per line">${esc(drafts.__keys ?? r.keys ?? '')}</textarea></label><div class="pg-edb no-print"><button type="button" class="btn small" data-savekeys="1">Save keys</button></div>`
      : (r.keys ? `<h4 class="pg-sub">Keys to the game</h4><ol class="pg-keys">${linesOf(r.keys).map((k) => `<li>${esc(k)}</li>`).join('')}</ol>` : '');
    app.innerHTML = `<div class="pg-bar no-print">
<span class="pg-lgt" role="tablist">${[['el', 'EuroLeague'], ['il', 'Winner League']].map(([k, l]) => `<button type="button" role="tab" class="${LG === k ? 'on' : ''}" aria-selected="${LG === k}" data-lg="${k}">${l}</button>`).join('')}</span>
<label>Opponent <select data-team="1">${IDX.teams.map(([c, n, , u]) => `<option value="${esc(c)}"${c === code ? ' selected' : ''}>${esc(n)}${u ? ' — ' + new Date(u).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : ''}</option>`).join('')}</select></label>
${ST ? `<button type="button" class="btn${edit ? '' : ' ghost'}" data-edit="1" aria-pressed="${edit}">${edit ? '✓ Done editing' : '✎ Edit'}</button>` : '<span class="muted small">Unlock (Scouting page) to write descriptions.</span>'}
${ST ? '<button type="button" class="btn ghost" data-import="1">Import descriptions</button>' : ''}
${!edit ? `<button type="button" class="btn${free ? '' : ' ghost'}" data-free="1" aria-pressed="${free}" title="Click any text in the report and type over it">${free ? '✓ Done typing' : '✏️ Type anywhere'}</button>` : ''}
<button type="button" class="btn ghost" data-print="1">Print / Save PDF</button>
<span class="muted small">Numbers updated ${esc(D.updated)}${r.updatedAt ? ` · your scouting saved ${esc(new Date(r.updatedAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }))}` : ''}</span>${msg ? `<span class="im-msg">${esc(msg)}</span>` : ''}</div>
${importing ? `<div class="im-edit no-print"><h3>Import descriptions</h3><p class="muted small">Paste text copied from an earlier report (PDF or Word). Every player heading like “#13•Darius Thompson•PG…” followed by its points is matched to his card. Players not found are listed after the import.</p><textarea data-imp="1" rows="10" style="width:100%">${esc(importText)}</textarea><div class="im-eb"><button type="button" class="btn" data-doimport="1">Import</button><button type="button" class="btn ghost" data-import="1">Cancel</button></div></div>` : ''}
${edit && ST ? `<div class="im-edit no-print"><label>Report title <input data-title="1" value="${esc(drafts.__title ?? r.title ?? '')}" placeholder="Hapoel Tel Aviv vs … - EuroLeague Round … (Home)" style="width:100%"></label><div class="im-eb"><button type="button" class="btn small" data-savetitle="1">Save title</button></div></div>` : ''}
${freeTop()}<div id="pg-doc">
${hero()}
${cover()}
${page(`Depth Chart - ${D.name} 2026/27`, depthHtml() + pfHtml() + notes + leaders() + compareHtml() + periodsHtml(), 'pg-first', 'pg-depth')}
${page(`Team Stats - ${D.comp || 'EuroLeague'} 2026/27 (${D.w}-${D.l})`, (() => { const cO = sc('cmp'), cH = sc('cmpH'); const O = cO.k === 'all' ? D.split.all : teamAgg(secGames('cmp', D.games)), H = cH.k === 'all' ? D.hap.split.all : teamAgg(secGames('cmpH', D.hap.games)); return butterfly(H, O, short(D.name)); })() + splitsHtml(), '', 'pg-team')}
${groupPages()}
${page('', boxPage('o'), '', 'pg-box')}
${page('', boxPage('h'), '', 'pg-hbox')}
${shotsPages()}
${edit ? `<section class="pg-page no-print" id="pg-last"><h3 class="pg-title"><span>${esc(D.name)} — games in the report</span></h3>${gamesPicker()}</section>` : ''}
${D.games.filter((g) => selCodes().includes(g.c)).map((b, i) => page(i ? '' : `${D.name} — games`, gameBox(b), 'pg-gamepage', i || edit ? '' : 'pg-last', 'pg-games')).join('')}</div>`;
    afterRender();
    loadPhotos();
  }

  // ---------- photos (the staff's encrypted scouting photos) ----------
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
        const id = (PH() + el.dataset.photo).replace(/[^A-Za-z0-9_-]/g, '_');
        (async () => {
          let src = null; try { const c = sessionStorage.getItem('hta-ph:pg:' + id); if (c) src = c; } catch { /* */ }
          if (!src) { try { const r = await fetch(`https://raw.githubusercontent.com/${PCFG.repo}/${PCFG.branch || 'main'}/scouting/photos/${id}.enc?t=${slot}`, { cache: 'no-store' }); if (r.ok) { const o = JSON.parse(await r.text()); src = JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(o.iv) }, PK, unb64(o.ct)))).data || null; try { if (src) sessionStorage.setItem('hta-ph:pg:' + id, src); } catch { /* full */ } } } catch { /* no photo */ } }
          if (src) { const i = new Image(); i.src = src; i.alt = ''; el.replaceChildren(i); el.classList.add('has'); }
        })();
      }
    } catch { /* photos are optional */ }
  }

  function resizeImage(file, max = 900) {
    return new Promise((res, rej) => {
      const img = new Image(), url = URL.createObjectURL(file);
      img.onload = () => { const k = Math.min(1, max / Math.max(img.width, img.height)), c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url); res(/png|webp|gif/.test(file.type) ? c.toDataURL('image/webp', 0.9) : c.toDataURL('image/jpeg', 0.85)); };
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
      setTimeout(() => { delete photoState[id]; }, 4000);
    } catch (e) { photoState[id] = 'Not saved'; msg = 'Photo not saved: ' + e.message; render(); }
  }

  // ---------- saving ----------
  async function put(fn, label) {
    msg = 'Saving…'; render();
    try { ST = await S.save((pl) => { pl.scout ||= {}; const k = RK(); const b = pl.scout[k] && !pl.scout[k].deleted ? pl.scout[k] : { code, lg: LG }; pl.scout[k] = { ...fn({ ...b, desc: { ...(b.desc || {}) }, grp: { ...(b.grp || {}) } }), code, updatedAt: nowIso() }; }, label || `Scouting report: ${D.name}`); msg = '✓ Saved for the whole staff'; }
    catch (e) { msg = 'Not saved: ' + e.message; }
    render();
  }
  function parseImport(txt) {
    const out = new Map(), miss = [];
    const lines = String(txt).replace(/\r/g, '').split('\n').map((x) => x.trim());
    let cur = null, inDesc = false;
    const head = /^#?\s*(\d{1,2})\s*[•·|]\s*([^•·|]+?)\s*[•·|]/;
    for (let ln of lines) {
      ln = ln.replace(/\s*\d*\s*Hapoel (SP |IBI )?Tel Aviv vs\.? .*$/i, '').replace(/^\d{1,2}$/, '').trim();
      const m = ln.match(head);
      if (m) { const nm = norm(m[2]); const p = D.players.find((x) => norm(x.n) === nm) || D.players.find((x) => String(x.no) === m[1] && norm(x.n).split(' ').some((w) => nm.includes(w))) || D.players.find((x) => nm.split(' ').every((w) => norm(x.n).includes(w))); cur = p ? { p, pts: [] } : null; if (!p) miss.push(m[2]); else out.set(p.id, cur); inDesc = false; continue; }
      if (!cur) continue;
      if (/^main description:?$/i.test(ln)) { inDesc = true; continue; }
      if (!inDesc || !ln) continue;
      if (/^(GUARDS|FORWARDS|CENTERS|LIMITED ROLE|Hapoel Tel Aviv vs|GP-GS|\d{2}-\d{2} \()/i.test(ln)) { if (/^(GUARDS|FORWARDS|CENTERS|LIMITED ROLE)/i.test(ln)) { cur = null; } continue; }
      if (/^[A-Z][A-Za-z0-9&/'’+ .]{1,40} [-–] /.test(ln) || !cur.pts.length) cur.pts.push(ln); else cur.pts[cur.pts.length - 1] += ' ' + ln;
    }
    return { found: [...out.values()].filter((x) => x.pts.length), miss };
  }

  // ---------- events ----------
  app.addEventListener('input', (e) => { if (free && e.target.closest?.('#pg-doc')) { clearTimeout(freeT); freeT = setTimeout(saveFree, 500); return; } const d = e.target.dataset; if (d.sectitle) { drafts['t:' + d.sectitle] = e.target.value; return; } if (d.oth) { drafts['o:' + d.oth] = e.target.value; return; } if (d.secnote) { drafts['n:' + d.secnote] = e.target.value; return; } if (d.addq != null && adding2) { adding2.q = e.target.value; render(); const n = app.querySelector('[data-addq]'); if (n) { n.focus(); n.setSelectionRange(n.value.length, n.value.length); } return; } if (d.addf && adding2) { adding2[d.addf] = e.target.value; return; } if (d.desc) drafts[d.desc] = e.target.value; else if (d.keys) drafts.__keys = e.target.value; else if (d.title) drafts.__title = e.target.value; else if (d.imp) importText = e.target.value; });
  app.addEventListener('change', (e) => {
    const d = e.target.dataset;
    if (d.team) { load(e.target.value); return; }
    if (d.addview) { const [w] = [d.addview], v = e.target.value; if (!v) return; const key = w === 'o' ? 'boxViews' : 'hapViews'; put((o) => ({ ...o, [key]: [...(o[key] || ['all']), v === 'pick' ? { k: 'pick', g: [] } : v] }), `Box scores: ${D.name}`); return; }
    if (d.boxpl) { const [w, id] = [d.boxpl.slice(0, 1), d.boxpl.slice(2)], on = e.target.checked, key = w === 'o' ? 'hideO' : 'hideH'; put((o) => { const h = new Set(o[key] || []); if (on) h.delete(id); else h.add(id); return { ...o, [key]: [...h] }; }, `Box score players: ${D.name}`); return; }
    if (d.secmode) { const v = e.target.value; secSave(d.secmode, (c) => ({ ...c, k: v, g: v === 'pick' && !(c.g || []).length ? [] : c.g })); return; }
    if (d.secg) { const [sec, cc] = d.secg.split('|'), on = e.target.checked; secSave(sec, (c) => { const h = new Set(c.g || []); if (on) h.add(Number(cc)); else h.delete(Number(cc)); return { ...c, g: [...h] }; }); return; }
    if (d.secpl) { const i = d.secpl.indexOf('|'), sec = d.secpl.slice(0, i), id = d.secpl.slice(i + 1), on = e.target.checked; secSave(sec, (c) => { const h = new Set(c.hide || []); if (on) h.delete(id); else h.add(id); return { ...c, hide: [...h] }; }); return; }
    if (d.vg) { const [w, i, c] = d.vg.split('|'), on = e.target.checked, key = w === 'o' ? 'boxViews' : 'hapViews'; put((o) => { const vs = [...(o[key] || ['all'])].map(nv); const v = { ...vs[+i] }; const h = new Set(v.g || []); if (on) h.add(Number(c)); else h.delete(Number(c)); v.g = [...h]; vs[+i] = v; return { ...o, [key]: vs }; }, `Box score games: ${D.name}`); return; }
    if (d.gsel) { const c = Number(d.gsel), on = e.target.checked; put((o) => { const h = new Set(o.games && o.games.length ? o.games : D.games.slice(0, 3).map((g) => g.c)); if (on) h.add(c); else h.delete(c); return { ...o, games: D.games.map((g) => g.c).filter((x) => h.has(x)) }; }, `Games in the report: ${D.name}`); return; }
    if (d.photofile) { const id = d.photofile, file = e.target.files?.[0]; if (file) uploadPhoto(id, file); return; }
    if (d.grp) { const id = d.grp, v = e.target.value; put((o) => { o.grp[id] = v; return o; }); return; }
    if (d.depth) { const cur = JSON.parse(JSON.stringify(depth())), c = d.depth, i = +d.i, v = e.target.value; cur[c] ||= []; for (const k of Object.keys(cur)) cur[k] = (cur[k] || []).map((x) => (x === v && !(k === c) ? '' : x)); cur[c][i] = v; for (const k of Object.keys(cur)) cur[k] = cur[k].filter(Boolean); put((o) => ({ ...o, depth: cur }), `Depth chart: ${D.name}`); }
  });
  app.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
    if (d.addopen) { adding2 = { q: '', g: 'G' }; loadPool().then(() => { render(); app.querySelector('[data-addq]')?.focus(); }); return; }
    if (d.addclose) { adding2 = null; render(); return; }
    if (d.addpool) { const [src, pid] = d.addpool.split('|'), r = (POOLP || []).find((x) => x[0] === src && String(x[1]) === pid); if (!r) return; const x = fromPoolRow(r); const ps = posShort(x.pos) || 'G'; adding2 = null; put((o) => ({ ...o, extra: [...(o.extra || []).filter((y) => y.id !== x.id), x], grp: { ...(o.grp || {}), [x.id]: ps } }), `Added ${x.n}: ${D.name}`); return; }
    if (d.addman) { const a = adding2 || {}; if (!String(a.n || '').trim()) return; const id = 'M_' + Date.now().toString(36); const x = { id, n: a.n.trim(), no: (a.no || '').trim(), pos: { G: 'Guard', F: 'Forward', C: 'Center', L: '' }[a.g || 'G'], ht: a.ht ? +a.ht : null, age: a.age ? +a.age : null }; adding2 = null; put((o) => ({ ...o, extra: [...(o.extra || []), x], grp: { ...(o.grp || {}), [id]: a.g || 'G' } }), `Added ${x.n}: ${D.name}`); return; }
    if (d.hide) { const id = d.hide; put((o) => ({ ...o, grp: { ...(o.grp || {}), [id]: 'X' } }), `Hid a player: ${D.name}`); return; }
    if (d.delx) { const id = d.delx; if (!window.confirm('Delete this added player from the report?')) return; put((o) => { const g = { ...(o.grp || {}) }; delete g[id]; const desc = { ...(o.desc || {}) }; delete desc[id]; return { ...o, extra: (o.extra || []).filter((y) => y.id !== id), grp: g, desc }; }); return; }
    if (d.mv) { const [id, dir] = d.mv.split('|'), p = byId(id); if (!p) return; const k = groupOf(p); const L = PL().filter((q) => groupOf(q) === k).sort((a, b) => ordIdx(k, a.id) - ordIdx(k, b.id) || b.min - a.min).map((q) => q.id); const i = L.indexOf(id), j = i + +dir; if (j < 0 || j >= L.length) return; [L[i], L[j]] = [L[j], L[i]]; put((o) => ({ ...o, order: { ...(o.order || {}), [k]: L } }), `Player order: ${D.name}`); return; }
    if (d.free) { if (free) { clearTimeout(freeT); saveFree(); } free = !free; showSnap = true; render(); if (free) app.querySelector('#pg-doc .pg-title')?.scrollIntoView({ block: 'center' }); return; }
    if (d.snaptog) { showSnap = !showSnap; render(); return; }
    if (d.freediscard) { if (!window.confirm('Discard everything you typed in the report on this device?')) return; try { localStorage.removeItem(FK()); } catch { /* */ } free = false; render(); return; }
    if (free && b.closest('#pg-doc')) return;
    if (d.saveoth) { const id = d.saveoth, o = {}; app.querySelectorAll(`[data-oth^="${CSS.escape(id)}|"]`).forEach((i) => { const k = i.dataset.oth.slice(id.length + 1), v = i.value.trim(); if (v !== '') o[k] = k === 'lg' ? v : Number(v.replace(',', '.')); delete drafts['o:' + id + '|' + k]; }); if (!(o.gp > 0)) { msg = 'Type at least GP (games played) for the other competition line.'; render(); return; } put((r) => ({ ...r, oth: { ...(r.oth || {}), [id]: o } }), `Other competition line: ${byId(id)?.n || id}`); return; }
    if (d.clroth) { const id = d.clroth; put((r) => { const x = { ...(r.oth || {}) }; delete x[id]; return { ...r, oth: x }; }); return; }
    if (d.savesec) { const k = d.savesec, t = (drafts['t:' + k] ?? app.querySelector(`[data-sectitle="${k}"]`)?.value ?? '').trim(), n = (drafts['n:' + k] ?? app.querySelector(`[data-secnote="${k}"]`)?.value ?? '').trim(); delete drafts['t:' + k]; delete drafts['n:' + k]; put((o) => { const ti = { ...(o.titles || {}) }, no = { ...(o.secNote || {}) }; if (t) ti[k] = t; else delete ti[k]; if (n) no[k] = n; else delete no[k]; return { ...o, titles: ti, secNote: no }; }, `Section ${SECNAMES[k] || k}: ${D.name}`); return; }
    if (d.resetsec) { const k = d.resetsec; delete drafts['t:' + k]; delete drafts['n:' + k]; put((o) => { const ti = { ...(o.titles || {}) }, no = { ...(o.secNote || {}) }; delete ti[k]; delete no[k]; return { ...o, titles: ti, secNote: no }; }); return; }
    if (d.togsec) { const k = d.togsec; put((o) => { const h = new Set(o.hideSec || []); if (h.has(k)) h.delete(k); else h.add(k); return { ...o, hideSec: [...h] }; }, `Section ${SECNAMES[k] || k}: ${D.name}`); return; }
    if (d.lg) { if (d.lg !== LG) { LG = d.lg; edit = false; boot(true); } return; }
    if (d.edit) { edit = !edit; free = false; drafts = {}; msg = ''; render(); }
    else if (d.print) window.print();
    else if (d.import) { importing = !importing; render(); }
    else if (d.doimport) { const { found, miss } = parseImport(importText); if (!found.length) { msg = 'No player headings found in the text.'; render(); return; } importing = false; importText = ''; put((o) => { for (const x of found) o.desc[x.p.id] = x.pts.join('\n'); return o; }, `Scouting report: imported ${found.length} descriptions (${D.name})`).then(() => { msg = `✓ Imported ${found.length} players${miss.length ? ` · not found: ${miss.join(', ')}` : ''}`; render(); }); }
    else if (d.savedesc) { const id = d.savedesc, v = (drafts[id] ?? app.querySelector(`[data-desc="${CSS.escape(id)}"]`)?.value ?? '').trim(); delete drafts[id]; put((o) => { o.desc[id] = v; return o; }); }
    else if (d.autodesc) { const p = byId(d.autodesc); const ta = app.querySelector(`[data-desc="${CSS.escape(d.autodesc)}"]`); if (p && ta) { const have = linesOf(ta.value); const add = (p.b || []).filter((x) => !have.includes(x)); ta.value = [...have, ...add].join('\n'); drafts[p.id] = ta.value; ta.rows = Math.max(4, linesOf(ta.value).length + 1); } }
    else if (d.cleardesc) { const id = d.cleardesc; delete drafts[id]; put((o) => { delete o.desc[id]; return o; }); }
    else if (d.savekeys) { const v = (drafts.__keys ?? '').trim(); delete drafts.__keys; put((o) => ({ ...o, keys: v })); }
    else if (d.savetitle) { const v = (drafts.__title ?? '').trim(); delete drafts.__title; put((o) => ({ ...o, title: v })); }
    else if (d.autodepth) put((o) => { delete o.depth; return o; });
    else if (d.rmview) { const [w, i] = d.rmview.split('|'), key = w === 'o' ? 'boxViews' : 'hapViews'; put((o) => { const v = [...(o[key] || ['all'])]; v.splice(+i, 1); return { ...o, [key]: v }; }); }
    else if (d.gamesdef) put((o) => { delete o.games; return o; });
    else if (d.secset) { const [sec, m] = d.secset.split('|'), list = sec === 'cmpH' ? D.hap.games : D.games; secSave(sec, (c) => ({ ...c, g: m === 'none' ? [] : list.filter((g) => m === 'all' || (m === 'h' ? g.home : !g.home)).map((g) => g.c) })); }
    else if (d.addpick) { const w = d.addpick, key = w === 'o' ? 'boxViews' : 'hapViews'; put((o) => ({ ...o, [key]: [...(o[key] || ['all']).map(nv), { k: 'pick', g: [] }] }), `Box scores: ${D.name}`).then(() => app.querySelector(`#${w === 'o' ? 'pg-box' : 'pg-hbox'} .pg-vg:last-of-type`)?.scrollIntoView({ block: 'center' })); }
    else if (d.editbox) { edit = true; drafts = {}; render(); app.querySelector(d.editbox === 'o' ? '#pg-box' : '#pg-hbox')?.scrollIntoView(); }
    else if (d.vgall || d.vgnone || d.vgh) { const [w, i, hk] = (d.vgall || d.vgnone || d.vgh).split('|'), key = w === 'o' ? 'boxViews' : 'hapViews', list = w === 'o' ? D.games : D.hap.games; put((o) => { const vs = [...(o[key] || ['all'])].map(nv); vs[+i] = { ...vs[+i], g: d.vgnone ? [] : list.filter((g) => !hk || (hk === 'h' ? g.home : !g.home)).map((g) => g.c) }; return { ...o, [key]: vs }; }); }
  });

  let dragId = null;
  app.addEventListener('dragstart', (e) => { const g0 = e.target.closest?.('.pg-grip'); const a = g0?.closest('.pg-card'); if (!a) return; dragId = a.dataset.pid; e.dataTransfer.effectAllowed = 'move'; try { e.dataTransfer.setData('text/plain', dragId); } catch { /* */ } a.classList.add('dragging'); });
  app.addEventListener('dragend', (e) => { app.querySelectorAll('.dragging').forEach((x) => x.classList.remove('dragging')); app.querySelectorAll('.drop-before').forEach((x) => x.classList.remove('drop-before')); });
  app.addEventListener('dragover', (e) => { if (!dragId) return; const a = e.target.closest('.pg-card.pg-drag'); if (!a || a.dataset.pid === dragId) return; e.preventDefault(); app.querySelectorAll('.drop-before').forEach((x) => x.classList.remove('drop-before')); a.classList.add('drop-before'); });
  app.addEventListener('drop', (e) => { if (!dragId) return; const a = e.target.closest('.pg-card.pg-drag'); const id = dragId; dragId = null; if (!a || a.dataset.pid === id) return; e.preventDefault(); moveTo(id, a.dataset.grpk === 'X' ? 'X' : a.dataset.grpk, a.dataset.pid); });

  async function load(c) {
    code = c; drafts = {}; msg = ''; free = false; showSnap = true; app.querySelector('.pg-page') && (app.style.opacity = '.5');
    try { D = await (await fetch(`${BASE()}${encodeURIComponent(c)}.json`, { cache: 'no-store' })).json(); } catch { app.innerHTML = '<p class="muted">Could not load this team.</p>'; return; }
    D.tk.forEach((k, i) => { K[k] = i; });
    app.style.opacity = '';
    try { history.replaceState(null, '', `?${LG === 'il' ? 'lg=il&' : ''}team=${encodeURIComponent(c)}`); } catch { /* */ }
    render();
  }
  async function boot(switching) {
    // No league or team in the link: open the opponent Hapoel plays next, in either competition.
    const qs = new URLSearchParams(location.search);
    if (!switching && !qs.get('lg') && !qs.get('team')) {
      try {
        const nx = (ix) => Math.min(...(ix?.teams || []).map((t) => (t[3] ? new Date(t[3]).getTime() : Infinity)).filter((u) => u > Date.now() - 3 * 3600e3), Infinity);
        const [e, i] = await Promise.all(['pregame/', 'il/pregame/'].map((b) => fetch(b + 'index.json', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null)));
        if (nx(i) < nx(e)) LG = 'il';
      } catch { /* keep EuroLeague */ }
    }
    try { IDX = await (await fetch(BASE() + 'index.json', { cache: 'no-store' })).json(); } catch { app.textContent = 'Could not load the list of opponents.'; return; }
    if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname) && new URLSearchParams(location.search).has('demo')) { const mem = {}; window.HTAStaff = { ready: async () => mem, save: async (fn) => { fn(mem); return mem; }, canSave: () => true, putPhoto: async () => 'demo' }; }
    if (!switching) { S = window.HTAStaff; ST = S ? await S.ready() : null; }
    const want = switching ? null : new URLSearchParams(location.search).get('team');
    const now = Date.now(), next = IDX.teams.find((t) => t[3] && new Date(t[3]).getTime() > now - 3 * 3600e3);
    await load(IDX.teams.some((t) => t[0] === want) ? want : (next || IDX.teams[0])[0]);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
