// HTA LAB — Defensive points: the staff's season file (Excel) as a page. Game by game, season averages,
// splits, referees and fouls, and the games still to come. The file is read in the browser and saved
// encrypted with the team password (staff store, key "dpts"); nothing of it is in the public repo.
(() => {
  const app = document.getElementById('dp-app');
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const num = (v) => { if (v == null) return null; const s = String(v).trim(); if (s === '') return null; const n = +s; return Number.isFinite(n) ? n : null; };
  const f1 = (n) => n == null || !Number.isFinite(n) ? '–' : (Math.round(n * 10) / 10).toFixed(1);
  const f2 = (n) => n == null || !Number.isFinite(n) ? '–' : n.toFixed(2);
  const sg = (n, d = 1) => n == null || !Number.isFinite(n) ? '–' : (n > 0 ? '+' : '') + (d === 0 ? Math.round(n) : n.toFixed(d));
  const avg = (a) => { const b = a.filter((x) => x != null && Number.isFinite(x)); return b.length ? b.reduce((s, x) => s + x, 0) / b.length : null; };
  const sum = (a) => a.reduce((s, x) => s + (x || 0), 0);
  const fmtD = (d) => d ? new Date(d + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }) : '';
  const today = (() => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); })();
  const FOOT = 'Prepared by Danny Danieli, Head of Scouting. Confidential: staff only.';

  // ---------- .xlsx reader (zip + XML, no library) ----------
  async function readXlsx(buf) {
    const u8 = new Uint8Array(buf), dv = new DataView(buf), td = new TextDecoder();
    let e = u8.length - 22; while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0) throw new Error('This is not an Excel (.xlsx) file.');
    const n = dv.getUint16(e + 10, true); let p = dv.getUint32(e + 16, true); const Z = {};
    for (let i = 0; i < n; i++) {
      const m = dv.getUint16(p + 10, true), csz = dv.getUint32(p + 20, true), fl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), off = dv.getUint32(p + 42, true);
      const name = td.decode(u8.subarray(p + 46, p + 46 + fl)); p += 46 + fl + xl + cl;
      const s = off + 30 + dv.getUint16(off + 26, true) + dv.getUint16(off + 28, true); Z[name] = { m, data: u8.subarray(s, s + csz) };
    }
    const get = async (name) => { const z = Z[name]; if (!z) return null; if (z.m === 0) return td.decode(z.data);
      const st = new Blob([z.data]).stream().pipeThrough(new DecompressionStream('deflate-raw')); return td.decode(await new Response(st).arrayBuffer()); };
    const un = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, d) => String.fromCharCode(+d)).replace(/&amp;/g, '&');
    const tx = (x) => [...x.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((m) => un(m[1])).join('');
    const ss = [...((await get('xl/sharedStrings.xml')) || '').matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => tx(m[1]));
    const wb = await get('xl/workbook.xml'), rels = (await get('xl/_rels/workbook.xml.rels')) || '';
    const R = {}; for (const m of rels.matchAll(/<Relationship\b[^>]*>/g)) { const id = /Id="([^"]+)"/.exec(m[0])?.[1], t = /Target="([^"]+)"/.exec(m[0])?.[1]; if (id && t) R[id] = t.startsWith('/') ? t.slice(1) : 'xl/' + t; }
    const out = [];
    for (const m of wb.matchAll(/<sheet\b[^>]*>/g)) {
      const name = un(/name="([^"]*)"/.exec(m[0])[1]), rid = /r:id="([^"]+)"/.exec(m[0])?.[1], xml = await get(R[rid]); if (!xml) continue;
      const G = [];
      for (const c of xml.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const ref = /r="([A-Z]+)(\d+)"/.exec(c[1]); if (!ref) continue; const t = /t="([^"]+)"/.exec(c[1])?.[1], body = c[2] || '';
        let col = 0; for (const ch of ref[1]) col = col * 26 + ch.charCodeAt(0) - 64; col--; const row = +ref[2] - 1;
        const v = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1]; let val = null;
        if (t === 's') val = ss[+v] ?? null; else if (t === 'inlineStr') val = tx(body); else if (t === 'str' || t === 'e') val = v != null ? un(v) : null; else if (t === 'b') val = v === '1'; else if (v != null) val = +v;
        if (val === null || val === '') continue; (G[row] ||= [])[col] = val;
      }
      for (let i = 0; i < G.length; i++) G[i] ||= [];
      out.push({ name, G });
    }
    return out;
  }

  // ---------- the file's layout → data ----------
  const S0 = (v) => typeof v === 'string' ? v.trim() : v;
  function parseBook(sheets, file) {
    const A = sheets.find((s) => /all games/i.test(s.name)), P = sheets.find((s) => /plus minus/i.test(s.name));
    if (!A) throw new Error('No “All games” sheet in this file.');
    const head = A.G[0] || [], players = [], pcol = {}; let cCol = -1, tCol = -1;
    head.forEach((v, i) => { const s = S0(v); if (typeof s !== 'string' || i === 0) return; if (s === 'C') cCol = i; else if (/^total$/i.test(s)) tCol = i; else if (!pcol[s]) { pcol[s] = i; players.push(s); } });
    const games = [];
    for (let r = 2; r < A.G.length; r++) { const row = A.G[r], nm = S0(row[0]); if (!nm || typeof nm !== 'string') continue; if (/^total$/i.test(nm)) break;
      const pts = {}; for (const p of players) { const a = num(row[pcol[p]]), b = num(row[pcol[p] + 1]); if (a != null || b != null) pts[p] = [a, b]; }
      games.push({ opp: nm, pts, c: num(row[cCol]), tot: [num(row[tCol]), num(row[tCol + 1])] }); }
    if (P) { const ph = P.G[0] || [], pc = {}; let pt = -1; ph.forEach((v, i) => { const s = S0(v); if (typeof s === 'string' && i) { if (/^total$/i.test(s)) pt = i; else pc[s] ??= i; } });
      const rows = []; for (let r = 2; r < P.G.length; r++) { const row = P.G[r], nm = S0(row[0]); if (!nm || typeof nm !== 'string') continue; if (/^total$/i.test(nm)) break; rows.push(row); }
      const off = games.length - rows.length;
      rows.forEach((row, i) => { const g = games[off + i]; if (!g) return; g.pm = {}; for (const p of players) if (pc[p] != null) { const a = num(row[pc[p]]), b = num(row[pc[p] + 1]); if (a != null) g.pm[p] = [a, b]; } g.pmTot = [num(row[pt]), num(row[pt + 1])]; }); }
    const per = sheets.filter((s) => s !== A && s !== P), off = games.length - per.length;
    per.forEach((s, i) => { const g = games[off + i]; if (!g) return; g.sheet = s.name; g.venue = /^\s*at\b/i.test(s.name) ? 'at' : /^\s*vs\b/i.test(s.name) ? 'vs' : null; g.det = parseGame(s.G); });
    games.forEach((g, i) => { g.i = i; g.pre = !g.pm; });
    return { file, players, games, at: new Date().toISOString() };
  }
  function findAll(G, re) { const o = []; G.forEach((row, r) => row.forEach((v, c) => { if (typeof v === 'string' && re.test(v.trim())) o.push([r, c]); })); return o; }
  function parseGame(G) {
    const d = {}, isName = (v) => typeof v === 'string' && v.trim() && !/^total$/i.test(v.trim());
    const k = findAll(G, /^kick\+? ?extra$/i)[0];
    if (k) { const [r, c] = k, cats = []; for (let j = c; G[r][j] != null; j++) cats.push(String(G[r][j]).trim()); d.hcats = cats; d.hustle = {};
      for (let i = r + 1; i < G.length; i++) { const nm = S0(G[i][0]); if (/^total$/i.test(nm || '')) break; if (!isName(nm)) continue; const o = {}; let any = false; cats.forEach((ct, j) => { const v = num(G[i][c + j]); if (v != null) { o[ct] = v; any = true; } }); if (any) d.hustle[nm] = o; } }
    const t = findAll(G, /^pts\s*tos$/i)[0];
    if (t) { const [r, c] = t, c2 = G[r].findIndex((v) => typeof v === 'string' && /^pts\s*off\s*rebs$/i.test(v.trim())); d.tos = {}; d.reb = {};
      for (let i = r + 1; i < G.length; i++) { const nm = S0(G[i][0]); if (nm == null) continue; if (typeof nm !== 'string') continue; if (/^fouls/i.test(nm)) break;
        const a = [num(G[i][c]), num(G[i][c + 1])], b = c2 > 0 ? [num(G[i][c2]), num(G[i][c2 + 1])] : [null, null];
        if (/^total$/i.test(nm)) { d.tosTot = a; d.rebTot = b; break; } if (a.some((x) => x != null)) d.tos[nm] = a; if (b.some((x) => x != null)) d.reb[nm] = b; } }
    const f = findAll(G, /^fouls spent/i)[0];
    if (f) { const [r, c] = f, q = ['Q1', 'Q2', 'Q3', 'Q4'].map((Q) => G[r].findIndex((v) => typeof v === 'string' && v.trim() === Q)); const nx = G[r + 1] || [];
      d.fouls = { t: num(nx[c]), q: q.map((j) => j >= 0 ? num(nx[j]) : null) }; if (d.fouls.t == null && d.fouls.q.some((x) => x != null)) d.fouls.t = sum(d.fouls.q); }
    const blocks = findAll(G, /^(1st|2nd|3rd|4th) Q$|^All Qs$/i).map(([r, c]) => {
      const lt = [S0(G[r + 1]?.[c + 1]), S0(G[r + 1]?.[c + 2])].map((x) => String(x || '').toUpperCase()); const hi = lt[0] === 'H' || lt[0] === 'HTA' ? 0 : lt[1] === 'H' || lt[1] === 'HTA' ? 1 : 0;
      const pick = (row) => { const o = []; for (let j = 0; j < 5; j++) { const a = num(row[c + 1 + 2 * j]), b = num(row[c + 2 + 2 * j]); o.push(hi === 0 ? [a, b] : [b, a]); } return o; };
      const refs = []; let tot = null;
      for (let i = r + 2; i < G.length; i++) { const nm = S0(G[i]?.[c]); if (!isName(nm) && !/^total$/i.test(nm || '')) break; const v = pick(G[i]); if (/^total$/i.test(nm)) { tot = v; break; } refs.push({ n: nm, v }); }
      return { q: String(G[r][c]).trim(), opp: lt[1 - hi] || '', refs, tot }; });
    if (blocks.length) { let all = blocks.find((b) => /all/i.test(b.q));
      if (!all || !all.refs.some((x) => x.v.some((p) => p[0] != null || p[1] != null))) { const qs = blocks.filter((b) => !/all/i.test(b.q)), M = new Map();
        for (const b of qs) for (const x of b.refs) { const m = M.get(x.n) || x.v.map(() => [0, 0]); x.v.forEach((p, j) => { m[j][0] += p[0] || 0; m[j][1] += p[1] || 0; }); M.set(x.n, m); }
        all = { q: 'All Qs', refs: [...M].map(([n, v]) => ({ n, v })), tot: null }; }
      if (!all.tot || all.tot.every((p) => p[0] == null && p[1] == null)) all.tot = [0, 1, 2, 3, 4].map((j) => [sum(all.refs.map((x) => x.v[j][0])), sum(all.refs.map((x) => x.v[j][1]))]);
      d.calls = all; }
    return d;
  }

  // ---------- link to the site's schedule (date, competition, score) ----------
  const ALIAS = { 'crvena zvezda': 'zvezda', 'real madrid': 'real madrid', 'anadolu efes': 'efes', 'virtus bologna': 'virtus|bologna', olympiakos: 'olympia?cos|olympiakos', milano: 'milan', asvel: 'asvel|villeurbanne', haemek: 'haemek|ha.?emek|gilat', fenerbahce: 'fenerbah', 'kiryat ata': 'kiryat', 'beer sheva': 'sheva', 'ness ziona': 'ness|ziona', herzliya: 'herzl', panathinaikos: 'panath', baskonia: 'baskonia', zalgiris: 'zalgir', besiktas: 'besikt', 'maccabi ashdod': 'ashdod', ashdod: 'ashdod', rishon: 'rishon', maccabi: 'maccabi .*tel aviv|maccabi rapyd', paris: 'paris', dubai: 'dubai', eilat: 'eilat', jerusalem: 'jerusalem', barcelona: 'barcelona', valencia: 'valencia', bayern: 'bayern', partizan: 'partizan', galil: 'galil|gilboa', holon: 'holon' };
  const ILRE = /sheva|ziona|ashdod|jerusalem|herzl|kiryat|eilat|haemek|rishon|galil|holon|ramat|gan|nahariya|hapoel|maccabi isr/i;
  const reFor = (opp) => new RegExp(ALIAS[opp.toLowerCase().trim()] || opp.toLowerCase().trim().split(/\s+/).filter((w) => w.length > 3).join('|') || opp, 'i');
  function link(D, SCH) {
    const played = SCH.filter((g) => g[5]).sort((a, b) => a[0].localeCompare(b[0])); let k = 0;
    for (const g of D.games) { g.d = g.c2 = g.res = g.home = null;
      if (g.pre) { g.comp = 'pre'; continue; }
      const re = reFor(g.opp);
      for (let j = k; j < Math.min(played.length, k + 4); j++) { const s = played[j]; if (!re.test(s[4])) continue; if (g.venue && (g.venue === 'vs') !== !!s[3]) continue;
        g.d = s[0]; g.comp = s[2]; g.home = !!s[3]; g.res = s[5]; g.full = s[4]; k = j + 1; break; }
      if (!g.d) { g.comp = /\bisr\b/i.test(g.sheet || '') ? 'il' : /\bel\b/i.test(g.sheet || '') ? 'el' : ILRE.test(g.opp) ? 'il' : g.opp === 'Maccabi' ? '' : 'el'; g.home = g.venue ? g.venue === 'vs' : null; } }
  }

  // ---------- state ----------
  let D = null, SCH = [], GONE = [], F = { comp: 'all', pre: false, sort: 'ppm', dir: 1, open: null }, ST = null, msg = '';
  const S = window.HTAStaff;
  const win = (g) => g.res ? g.res[0] > g.res[1] : null;
  const sel = () => D.games.filter((g) => (F.pre || !g.pre) && (F.comp === 'all' || g.comp === F.comp));
  const minutes = (x) => x && x[0] && num(x[1]) ? x[0] / num(x[1]) : null;

  function playerRows(G) {
    return D.players.map((p) => { const gs = G.filter((g) => g.pts[p]); if (!gs.length) return null;
      const pts = gs.map((g) => g.pts[p][0] ?? 0), ppm = gs.map((g) => g.pts[p][1]), min = sum(gs.map((g) => minutes(g.pts[p]) || 0));
      const pmG = G.filter((g) => g.pm?.[p]), pm = pmG.map((g) => g.pm[p][0]);
      const okG = gs.filter((g) => (minutes(g.pts[p]) || 0) >= 10 && num(g.pts[p][1]) != null), best = (okG.length ? okG : gs).reduce((b, g) => (num(g.pts[p][1]) ?? 9) < (num(b.pts[p][1]) ?? 9) ? g : b, (okG.length ? okG : gs)[0]);
      const l5 = gs.slice(-5).map((g) => g.pts[p][0] ?? 0);
      return { p, gp: gs.length, tot: sum(pts), ppg: sum(pts) / gs.length, ppm: min ? sum(pts) / min : avg(ppm), best, pmt: pmG.length ? sum(pm) : null, pmg: pmG.length ? sum(pm) / pmG.length : null, l5: avg(l5), gone: GONE.some((x) => x.toLowerCase().includes(p.toLowerCase())) }; }).filter(Boolean);
  }
  const short = (o) => o.replace(/^Maccabi Ashdod$/, 'Ashdod').replace('Crvena Zvezda', 'Zvezda').replace('Panathinaikos', 'Panathin.').replace('Virtus Bologna', 'Bologna').replace('Anadolu Efes', 'Efes').replace('Real Madrid', 'Real');
  const badge = (c) => c === 'el' ? '<span class="dp-c el">EL</span>' : c === 'il' ? '<span class="dp-c il">IL</span>' : c === 'pre' ? '<span class="dp-c pre">PRE</span>' : '<span class="dp-c">–</span>';
  const resTxt = (g) => g.res ? `<span class="${win(g) ? 'pos' : 'neg'}">${win(g) ? 'W' : 'L'} ${g.res[0]}–${g.res[1]}</span>` : '';

  function hero(G) {
    const T = G.map((g) => g.tot[0]).filter((x) => x != null), P = G.map((g) => num(g.tot[1])), M = G.filter((g) => g.pmTot).map((g) => g.pmTot[0]);
    const best = G.reduce((b, g) => !b || (num(g.tot[1]) ?? 9) < (num(b.tot[1]) ?? 9) ? g : b, null), worst = G.reduce((b, g) => !b || (num(g.tot[1]) ?? 0) > (num(b.tot[1]) ?? 0) ? g : b, null);
    const a = avg(T), hi = G.filter((g) => g.tot[0] <= a && g.res), lo = G.filter((g) => g.tot[0] > a && g.res);
    const rec = (L) => `${L.filter(win).length}–${L.filter((g) => win(g) === false).length}`;
    return `<header class="dp-hero"><div class="dp-crest"><img src="hapoel-crest.png" alt=""></div><div class="dp-ht"><span>Hapoel Tel Aviv · season 2026-27</span><h1>Defensive points</h1><p>Points we allow, charged to the player who was guarding. Lower is better. ${G.length} games graded.</p></div>
<div class="dp-kpis"><div><b>${f1(a)}</b><span>points allowed per game</span></div><div><b>${f2(avg(P))}</b><span>allowed per minute</span></div><div><b>${M.length ? sg(avg(M)) : '–'}</b><span>real +/- per game</span></div>
<div><b>${best ? f2(best.tot[1]) : '–'}</b><span>best per minute: ${best ? esc(short(best.opp)) : ''}</span></div><div><b>${worst ? f2(worst.tot[1]) : '–'}</b><span>worst per minute: ${worst ? esc(short(worst.opp)) : ''}</span></div><div><b>${rec(hi)}</b><span>record when we hold them to our average or less (${rec(lo)} when we allow more)</span></div></div></header>`;
  }
  function controls() {
    const ch = (k, v, t) => `<button class="dp-chip${F[k] === v ? ' on' : ''}" data-f="${k}" data-v="${v}">${t}</button>`;
    return `<div class="dp-bar no-print">${ch('comp', 'all', 'All games')}${ch('comp', 'el', 'EuroLeague')}${ch('comp', 'il', 'Winner League')}
<label class="dp-chk"><input type="checkbox" data-pre ${F.pre ? 'checked' : ''}> Include preseason</label><span class="dp-sp"></span>
<button class="btn small" data-print>Download PDF</button>${ST ? `<label class="btn small ghost dp-up">Upload a new version (.xlsx)<input type="file" accept=".xlsx" data-file hidden></label>` : ''}</div>${msg ? `<p class="dp-msg no-print">${msg}</p>` : ''}`;
  }
  function upcoming() {
    const up = SCH.filter((g) => !g[5] && g[0] >= today).sort((a, b) => a[0].localeCompare(b[0]));
    if (!up.length) return '';
    const G = D.games.filter((g) => !g.pre), a = avg(G.map((g) => g.tot[0])), ap = avg(G.map((g) => num(g.tot[1])));
    const info = (s) => { const prev = G.filter((g) => g.full ? g.full === s[4] : reFor(g.opp).test(s[4]) && (g.comp === s[2] || !g.comp)); return { prev, last: prev[prev.length - 1] }; };
    const rest = up.slice(4).map((s) => { const { prev, last } = info(s); return `<tr><td class="l nw">${fmtD(s[0])}${s[1] ? ' · ' + esc(s[1]) : ''}</td><td>${badge(s[2])}</td><td class="l">${s[3] ? 'vs' : '@'} <b>${esc(s[4])}</b></td><td>${last ? `<b>${last.tot[0]}</b> · ${f2(num(last.tot[1]))}/min` : '<span class="muted">first game</span>'}</td><td>${last?.pmTot ? sg(last.pmTot[0], 0) : ''}</td><td class="nw">${last ? resTxt(last) : ''}</td><td>${prev.length > 1 ? `${f1(avg(prev.map((g) => g.tot[0])))} in ${prev.length}` : ''}</td></tr>`; }).join('');
    const cards = up.slice(0, 4).map((s) => {
      const { prev, last } = info(s);
      const top = last ? Object.entries(last.pts).sort((x, y) => (y[1][0] ?? 0) - (x[1][0] ?? 0))[0] : null, low = last ? Object.entries(last.pts).filter(([, x]) => (minutes(x) || 0) >= 10).sort((x, y) => (num(x[1][1]) ?? 9) - (num(y[1][1]) ?? 9))[0] : null;
      return `<div class="dp-up-g${s[0] === up[0][0] ? ' next' : ''}"><div class="dp-ud">${fmtD(s[0])}${s[1] ? ' · ' + esc(s[1]) : ''}</div><div class="dp-uo">${badge(s[2])} ${s[3] ? 'vs' : '@'} <b>${esc(s[4])}</b></div>
${last ? `<div class="dp-ul">Last time${prev.length > 1 ? ` (of ${prev.length})` : ''}: allowed <b>${last.tot[0] ?? '–'}</b> · ${f2(num(last.tot[1]))}/min${last.pmTot ? ` · +/- ${sg(last.pmTot[0], 0)}` : ''} ${resTxt(last)}${top ? `<br>Allowed most: ${esc(top[0])} ${top[1][0]}` : ''}${low ? ` · best: ${esc(low[0])} ${f2(num(low[1][1]))}/min` : ''}</div>` : '<div class="dp-ul muted">First game vs them this season</div>'}
<div class="dp-ut">Target: hold them to ${Math.floor(a ?? 0)} or less · ${f2(ap)}/min</div></div>`; }).join('');
    return `<section class="dp-card"><h2>Next games</h2><p class="muted small">Every game still to play. “Last time” is what we allowed in the last game against them; the target is our season average.</p><div class="dp-ups">${cards}</div>${rest ? `<h3>All the other games still to play (${up.length - 4})</h3><div class="dp-tw"><table class="dp-t sm"><thead><tr><th class="l">Date</th><th></th><th class="l">Opponent</th><th>Last time allowed</th><th>Real +/-</th><th>Result</th><th>Average vs them</th></tr></thead><tbody>${rest}</tbody></table></div>` : ''}</section>`;
  }
  function trend(G) {
    if (!G.length) return ''; const W = Math.max(640, G.length * 26), H = 230, mx = Math.max(...G.map((g) => g.tot[0] || 0), 1) * 1.1, bw = (W - 40) / G.length, a = avg(G.map((g) => g.tot[0]));
    const y = (v) => H - 40 - (v / mx) * (H - 60);
    const bars = G.map((g, i) => { const x = 30 + i * bw, v = g.tot[0] || 0, c = win(g) === false ? '#1C1D24' : g.pre ? '#9aa0a8' : '#D7102A';
      return `<g><title>${esc(g.opp)}${g.d ? ' · ' + g.d : ''}: ${v} allowed, ${f2(num(g.tot[1]))}/min${g.res ? ` · ${win(g) ? 'W' : 'L'} ${g.res[0]}–${g.res[1]}` : ''}</title><rect x="${x + 2}" y="${y(v)}" width="${bw - 4}" height="${H - 40 - y(v)}" rx="2" fill="${c}"/><text x="${x + bw / 2}" y="${y(v) - 4}" text-anchor="middle" class="v">${v}</text>
<text transform="translate(${x + bw / 2},${H - 34}) rotate(-55)" text-anchor="end" class="l">${esc(short(g.opp))}</text></g>`; }).join('');
    return `<section class="dp-card"><h2>Game by game</h2><p class="muted small">Points allowed per game, as charged in the file (lower is better). <i class="dp-k r"></i> win <i class="dp-k b"></i> loss <i class="dp-k g"></i> preseason / no score · dashed line: average ${f1(a)}</p>
<div class="dp-svg"><svg viewBox="0 0 ${W} ${H + 40}" width="100%" preserveAspectRatio="xMinYMin meet">${bars}<line x1="28" x2="${W - 8}" y1="${y(a)}" y2="${y(a)}" stroke="#D7102A" stroke-dasharray="5 4" stroke-width="1.5"/></svg></div></section>`;
  }
  function playersTable(G) {
    const R = playerRows(G), k = F.sort; R.sort((a, b) => F.dir * (((typeof a[k] === 'string' ? 0 : a[k] ?? -1e9)) - ((typeof b[k] === 'string' ? 0 : b[k] ?? -1e9))) || a.p.localeCompare(b.p));
    if (k === 'p') R.sort((a, b) => F.dir * b.p.localeCompare(a.p));
    const th = (key, t, cls = '') => `<th class="${cls} dp-s${F.sort === key ? ' on' : ''}" data-sort="${key}">${t}${F.sort === key ? (F.dir < 0 ? ' ▼' : ' ▲') : ''}</th>`;
    const mxP = Math.max(...R.map((r) => r.ppg), 1);
    return `<section class="dp-card"><h2>Season averages by player</h2><p class="muted small">Points allowed by the man each player guarded. Lower is better; sorted by points allowed per minute. Click a column to sort. Per minute is total points over total minutes. Best game is his lowest per minute with 10+ minutes.</p>
<div class="dp-tw"><table class="dp-t"><thead><tr>${th('p', 'Player', 'l')}${th('gp', 'GP')}${th('tot', 'Allowed')}${th('ppg', 'Per game')}${th('ppm', 'Per minute')}${th('l5', 'Last 5 per game')}<th>Best game</th>${th('pmt', 'Real +/-')}${th('pmg', '+/- per G')}</tr></thead><tbody>
${R.map((r) => `<tr${r.gone ? ' class="gone"' : ''}><td class="l"><b>${esc(r.p)}</b>${r.gone ? ' <span class="muted small">left</span>' : ''}</td><td>${r.gp}</td><td>${r.tot}</td><td class="dp-bc"><i style="width:${Math.round(r.ppg / mxP * 100)}%"></i><b>${f1(r.ppg)}</b></td><td>${f2(r.ppm)}</td>
<td class="${r.l5 < r.ppg - .5 ? 'pos' : r.l5 > r.ppg + .5 ? 'neg' : ''}">${f1(r.l5)}</td><td class="l small">${f2(num(r.best.pts[r.p][1]))}/min vs ${esc(short(r.best.opp))}</td><td class="${r.pmt > 0 ? 'pos' : r.pmt < 0 ? 'neg' : ''}">${sg(r.pmt, 0)}</td><td>${sg(r.pmg)}</td></tr>`).join('')}</tbody></table></div></section>`;
  }
  function splits() {
    const G = D.games.filter((g) => !g.pre), row = (t, L) => { const M = L.filter((g) => g.pmTot); return `<tr><td class="l"><b>${t}</b></td><td>${L.length}</td><td>${f1(avg(L.map((g) => g.tot[0])))}</td><td>${f2(avg(L.map((g) => num(g.tot[1]))))}</td><td>${M.length ? sg(avg(M.map((g) => g.pmTot[0]))) : '–'}</td><td>${f1(avg(L.map((g) => g.det?.fouls?.t)))}</td></tr>`; };
    const pre = D.games.filter((g) => g.pre);
    return `<section class="dp-card"><h2>Splits</h2><div class="dp-tw"><table class="dp-t"><thead><tr><th class="l"></th><th>Games</th><th>Allowed per game</th><th>Per minute</th><th>Real +/-</th><th>Fouls spent</th></tr></thead><tbody>
${row('All official games', G)}${row('EuroLeague', G.filter((g) => g.comp === 'el'))}${row('Winner League', G.filter((g) => g.comp === 'il'))}${row('Home', G.filter((g) => g.home === true))}${row('Away', G.filter((g) => g.home === false))}${row('Wins', G.filter((g) => win(g) === true))}${row('Losses', G.filter((g) => win(g) === false))}${row('Last 5 games', G.slice(-5))}${pre.length ? row('Preseason', pre) : ''}</tbody></table></div></section>`;
  }
  function matrix(G) {
    const P = D.players.filter((p) => G.some((g) => g.pts[p])), mx = Math.max(...G.flatMap((g) => P.map((p) => g.pts[p]?.[0] || 0)), 1);
    const cell = (g, p) => { const x = g.pts[p]; if (!x) return '<td class="dp-e"></td>'; const v = x[0] ?? 0, a = Math.min(1, v / mx); return `<td style="background:rgba(215,16,42,${(a * .85).toFixed(2)});color:${a > .55 ? '#fff' : 'inherit'}" title="${esc(p)}: ${v} allowed · ${f2(num(x[1]))}/min${g.pm?.[p] ? ` · +/- ${sg(g.pm[p][0], 0)}` : ''}">${v}</td>`; };
    const rows = G.slice().reverse().map((g) => `<tr class="dp-gr${F.open === g.i ? ' open' : ''}" data-g="${g.i}"><td class="l nw">${g.d ? fmtD(g.d) : '<span class="muted">—</span>'}</td><td>${badge(g.comp)}</td><td class="l nw"><b>${g.home === false ? '@ ' : g.home ? 'vs ' : ''}${esc(g.opp)}</b></td><td class="nw">${resTxt(g)}</td><td><b>${g.tot[0] ?? '–'}</b></td><td>${f2(num(g.tot[1]))}</td><td class="${g.pmTot?.[0] > 0 ? 'pos' : g.pmTot?.[0] < 0 ? 'neg' : ''}">${g.pmTot ? sg(g.pmTot[0], 0) : '–'}</td>${P.map((p) => cell(g, p)).join('')}<td>${g.c ?? ''}</td></tr>${F.open === g.i ? `<tr class="dp-det"><td colspan="${8 + P.length}">${detail(g)}</td></tr>` : ''}`).join('');
    return `<section class="dp-card"><h2>Every game</h2><p class="muted small">Newest first; each player’s cell is the points he allowed (darker = more). Click a game for the full breakdown: every player, points off turnovers and offensive rebounds, fouls by quarter and the referees’ calls.</p>
<div class="dp-tw"><table class="dp-t dp-m"><thead><tr><th class="l">Date</th><th></th><th class="l">Opponent</th><th>Result</th><th>Allowed</th><th>/min</th><th>+/-</th>${P.map((p) => `<th class="dp-v"><span>${esc(p)}</span></th>`).join('')}<th title="Coach">C</th></tr></thead><tbody>${rows}</tbody></table></div></section>`;
  }
  function detail(g) {
    const d = g.det || {}, P = D.players.filter((p) => g.pts[p] || g.pm?.[p] || d.tos?.[p] || d.reb?.[p]);
    const pair = (x) => x ? `${x[0] ?? '–'} | ${x[1] ?? '–'}` : '';
    let h = `<div class="dp-dg"><div><h3>${esc(g.sheet || g.opp)}${g.d ? ` · ${fmtD(g.d)}` : ''} ${resTxt(g)}</h3><table class="dp-t sm"><thead><tr><th class="l">Player</th><th>Allowed</th><th>/min</th><th>Real +/-</th><th>/min</th>${d.tos ? '<th>Pts TOs</th><th>Pts off rebs</th>' : ''}</tr></thead><tbody>
${P.map((p) => `<tr><td class="l">${esc(p)}</td><td><b>${g.pts[p]?.[0] ?? ''}</b></td><td>${f2(num(g.pts[p]?.[1]))}</td><td>${g.pm?.[p] ? sg(g.pm[p][0], 0) : ''}</td><td>${g.pm?.[p] ? f2(num(g.pm[p][1])) : ''}</td>${d.tos ? `<td>${pair(d.tos[p])}</td><td>${pair(d.reb[p])}</td>` : ''}</tr>`).join('')}
<tr class="tot"><td class="l">Total</td><td>${g.tot[0] ?? ''}</td><td>${f2(num(g.tot[1]))}</td><td>${g.pmTot ? sg(g.pmTot[0], 0) : ''}</td><td>${g.pmTot ? f2(num(g.pmTot[1])) : ''}</td>${d.tos ? `<td>${pair(d.tosTot)}</td><td>${pair(d.rebTot)}</td>` : ''}</tr></tbody></table>${g.c ? `<p class="small muted">Coach (C): ${g.c}</p>` : ''}</div><div>`;
    if (d.fouls) h += `<h3>Fouls spent: ${d.fouls.t ?? '–'}</h3><div class="dp-q">${d.fouls.q.map((v, i) => `<div><b>${v ?? '–'}</b><span>Q${i + 1}</span></div>`).join('')}</div>`;
    if (d.calls) { const L = ['Calls', 'Non calls', 'FT', 'Pts calls', 'Pts non calls'];
      h += `<h3>Referees (us | ${esc(d.calls.opp || 'them')})</h3><table class="dp-t sm"><thead><tr><th class="l">Referee</th>${L.map((x) => `<th>${x}</th>`).join('')}</tr></thead><tbody>${d.calls.refs.map((r) => `<tr><td class="l">${esc(r.n)}</td>${r.v.map(pair).map((x) => `<td>${x}</td>`).join('')}</tr>`).join('')}<tr class="tot"><td class="l">Total</td>${d.calls.tot.map((x) => `<td>${pair(x)}</td>`).join('')}</tr></tbody></table>`; }
    if (d.hustle && Object.keys(d.hustle).length) { const C = d.hcats; h += `</div></div><h3>Team spirit · doing extras · hustling</h3><div class="dp-tw"><table class="dp-t sm"><thead><tr><th class="l">Player</th>${C.map((c) => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${Object.entries(d.hustle).map(([p, o]) => `<tr><td class="l">${esc(p)}</td>${C.map((c) => `<td class="${o[c] < 0 ? 'neg' : ''}">${o[c] ?? ''}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`; }
    else h += '</div></div>';
    return h;
  }
  function officiating(G) {
    const L = G.filter((g) => g.det?.calls), F2 = G.filter((g) => g.det?.fouls);
    if (!L.length && !F2.length) return '';
    const t = (j, s) => sum(L.map((g) => g.det.calls.tot[j]?.[s] || 0));
    const fq = [0, 1, 2, 3].map((i) => avg(F2.map((g) => g.det.fouls.q[i])));
    const R = new Map(); for (const g of L) for (const r of g.det.calls.refs) { const m = R.get(r.n) || { n: r.n, g: 0, c: [0, 0], ft: [0, 0], w: 0, l: 0 }; m.g++; m.c[0] += r.v[0][0] || 0; m.c[1] += r.v[0][1] || 0; m.ft[0] += r.v[2][0] || 0; m.ft[1] += r.v[2][1] || 0; if (win(g)) m.w++; else if (win(g) === false) m.l++; R.set(r.n, m); }
    const allR = [...R.values()].sort((a, b) => b.g - a.g || a.n.localeCompare(b.n)), refs = allR.filter((r) => r.g >= 2), one = allR.length - refs.length;
    return `<section class="dp-card"><h2>Fouls and referees</h2><div class="dp-two"><div><h3>Fouls spent per game: ${f1(avg(F2.map((g) => g.det.fouls.t)))}</h3><div class="dp-q">${fq.map((v, i) => `<div><b>${f1(v)}</b><span>Q${i + 1}</span></div>`).join('')}</div>
<h3>Calls in ${L.length} games</h3><div class="dp-q w"><div><b>${t(0, 0)} | ${t(0, 1)}</b><span>calls, us | them</span></div><div><b>${t(2, 0)} | ${t(2, 1)}</b><span>free throws, us | them</span></div><div><b>${t(3, 0)} | ${t(3, 1)}</b><span>pts from calls</span></div><div><b>${t(4, 0)} | ${t(4, 1)}</b><span>pts from non calls</span></div></div></div>
<div><h3>By referee (2+ games${one ? `; ${one} others had one game` : ''})</h3><div class="dp-tw"><table class="dp-t sm"><thead><tr><th class="l">Referee</th><th>Games</th><th>W–L</th><th>Calls us | them</th><th>Per game, us minus them</th><th>FT us | them</th></tr></thead><tbody>${refs.map((r) => `<tr><td class="l">${esc(r.n)}</td><td>${r.g}</td><td>${r.w}–${r.l}</td><td>${r.c[0]} | ${r.c[1]}</td><td>${sg((r.c[0] - r.c[1]) / r.g)}</td><td>${r.ft[0]} | ${r.ft[1]}</td></tr>`).join('')}</tbody></table></div></div></div></section>`;
  }
  function hustleSeason(G) {
    const L = G.filter((g) => g.det?.hustle && Object.keys(g.det.hustle).length); if (!L.length) return '';
    const C = [...new Set(L.flatMap((g) => g.det.hcats))], T = {};
    for (const g of L) for (const [p, o] of Object.entries(g.det.hustle)) { T[p] ||= {}; for (const c of C) if (o[c] != null) T[p][c] = (T[p][c] || 0) + o[c]; }
    return `<section class="dp-card"><h2>Team spirit, extras and hustle</h2><p class="muted small">Totals from the ${L.length} game${L.length > 1 ? 's' : ''} where the file grades them (${L.map((g) => esc(g.sheet)).join(', ')}).</p><div class="dp-tw"><table class="dp-t sm"><thead><tr><th class="l">Player</th>${C.map((c) => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${Object.entries(T).map(([p, o]) => `<tr><td class="l">${esc(p)}</td>${C.map((c) => `<td class="${o[c] < 0 ? 'neg' : o[c] > 0 ? '' : 'muted'}">${o[c] ?? ''}</td>`).join('')}</tr>`).join('')}</tbody></table></div></section>`;
  }
  function paint() {
    if (!D) return;
    const G = sel();
    app.innerHTML = `<div class="dp">${hero(G)}${controls()}${upcoming()}${trend(G)}${playersTable(G)}${splits()}${matrix(G)}${officiating(G)}${hustleSeason(G)}<footer class="dp-foot">${FOOT}</footer></div>`;
  }
  function lockView(text) {
    app.innerHTML = `<div class="dp"><header class="dp-hero"><div class="dp-crest"><img src="hapoel-crest.png" alt=""></div><div class="dp-ht"><span>Hapoel Tel Aviv · staff</span><h1>Defensive points</h1><p>${text}</p></div></header><div class="dp-card" id="dp-slot"></div><footer class="dp-foot">${FOOT}</footer></div>`;
    return app.querySelector('#dp-slot');
  }
  function uploadBox(slot) {
    slot.innerHTML = `<h2>Upload the defensive points file</h2><p>Choose the season Excel file (the one with the “All games” and “Plus minus” sheets and a sheet per game). It is read on this device and saved encrypted for the staff.</p><label class="btn">Choose the .xlsx file<input type="file" accept=".xlsx" data-file hidden></label><p class="dp-msg">${msg}</p>`;
  }
  async function onFile(file) {
    try { msg = 'Reading…'; paint(); const d = parseBook(await readXlsx(await file.arrayBuffer()), file.name); link(d, SCH); D = d; F.open = null;
      if (S?.unlocked && S.canSave()) { msg = 'Saving for the staff…'; paint(); await S.save((pl) => { pl.dpts ||= {}; pl.dpts.s2627 = { id: 's2627', data: d, updatedAt: new Date().toISOString() }; }, 'Defensive points: ' + file.name); msg = `Saved: ${d.games.length} games from ${esc(file.name)}.`; }
      else msg = 'Shown on this device only. To save it for the staff, connect this device once on the Scouting page and upload again.';
    } catch (e) { msg = 'Could not read the file: ' + esc(e.message); if (!D) { const s = app.querySelector('#dp-slot'); if (s) uploadBox(s); return; } }
    paint();
  }
  if (app) app.addEventListener('click', (e) => {
    const b = e.target.closest('[data-f]'); if (b) { F[b.dataset.f] = b.dataset.v; paint(); return; }
    const s = e.target.closest('[data-sort]'); if (s) { const k = s.dataset.sort; F.dir = F.sort === k ? -F.dir : (k === 'pmt' || k === 'pmg' || k === 'gp' ? -1 : 1); F.sort = k; paint(); return; }
    if (e.target.closest('[data-print]')) { window.print(); return; }
    const r = e.target.closest('tr.dp-gr'); if (r) { const i = +r.dataset.g; F.open = F.open === i ? null : i; paint(); }
  });
  if (app) app.addEventListener('change', (e) => { if (e.target.matches('[data-pre]')) { F.pre = e.target.checked; paint(); } if (e.target.matches('[data-file]') && e.target.files[0]) onFile(e.target.files[0]); });

  async function start() {
    try { const h = await fetch('staff-home.json', { cache: 'no-store' }).then((r) => r.ok ? r.json() : null); SCH = h?.games || []; } catch { SCH = []; }
    try { const s = await fetch('plan-seed.json').then((r) => r.ok ? r.json() : null); GONE = s?.gone || []; } catch {}
    const show = (pl) => { ST = pl; const rec = pl?.dpts?.s2627; if (rec?.data) { D = rec.data; link(D, SCH); paint(); } else uploadBox(lockView('Unlocked. No file saved yet.')); };
    const pl = S ? await S.ready() : null;
    if (pl) return show(pl);
    const slot = lockView('Locked. Enter the team password to see the season file.');
    if (S) slot.append(S.unlockForm(show, 'Defensive points are for the staff only.')); else slot.textContent = 'Staff tools are not available on this page.';
  }
  window.__DP = { readXlsx, parseBook, link };
  if (app) start();
})();
