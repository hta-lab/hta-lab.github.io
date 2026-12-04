// Players in more than one competition (e.g. EuroLeague + Winner League, EuroCup + Serie A): adds a
// "Stats in every competition" table to each of their player pages, in every league section.
// Runs after all league builds; reads each section's player-stats.json and edits the player pages in place.
//
// The same person is found by name (accents, case and first/last order ignored) and, where both leagues
// know it, the same age. A name shared by two players in one league is left out rather than guessed.
//
//   node scripts/build-cross.mjs
import { readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { esc } from '../lib/render.mjs';

const base = JSON.parse(readFileSync(new URL('../config.json', import.meta.url)));
const SITE = 'site';
const LEAGUES = [['el', { shortName: 'EuroLeague', leagueName: 'EuroLeague', leagueLogo: base.leagueLogo }], ...Object.entries(base.leagues || {})];
const dirOf = (k) => (k === 'el' ? SITE : join(SITE, k));
const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ß/g, 'ss').toLowerCase()
  .replace(/[^a-z\s'-]/g, ' ').replace(/['-]/g, '').split(/\s+/).filter(Boolean).sort().join(' ');

// 1) Every player of every league
const all = []; // { lg, key, name, team, teamName, href, age, gp, min, pm, t:{...totals} }
for (const [k, L] of LEAGUES) {
  const f = join(dirOf(k), 'player-stats.json');
  if (!existsSync(f)) continue;
  const d = JSON.parse(readFileSync(f, 'utf8'));
  const teamName = new Map((d.teams || []).map((t) => [t[0], t[1]]));
  for (const p of d.players) {
    const [name, tv, team, href, , , , age, , , gp, gs, min, pm, , totals] = p;
    if (!gp) continue;
    const t = Object.fromEntries(d.tk.map((x, i) => [x, totals[i] || 0]));
    all.push({ lg: k, L, key: norm(name), name, team, teamName: teamName.get(team) || tv || team, href, age, gp, gs, min, pm, t });
  }
}

// 2) Group by name; split into people by age; drop names that are ambiguous within one league
const byName = new Map();
for (const e of all) { if (!byName.has(e.key)) byName.set(e.key, []); byName.get(e.key).push(e); }
const people = [];
for (const list of byName.values()) {
  if (new Set(list.map((e) => e.lg)).size < 2) continue;
  const perLeague = new Map(); for (const e of list) perLeague.set(e.lg, (perLeague.get(e.lg) || 0) + 1);
  if ([...perLeague.values()].some((n) => n > 1)) continue; // two different players with this name in one league
  const groups = [];
  for (const e of list.sort((a, b) => (a.age == null) - (b.age == null))) {
    const g = groups.find((gr) => gr.every((x) => x.age == null || e.age == null || Math.abs(x.age - e.age) <= 1));
    if (g) g.push(e); else groups.push([e]);
  }
  for (const g of groups) if (new Set(g.map((e) => e.lg)).size >= 2) people.push(g);
}

// 3) The table, then write it into each of the person's pages
const f1 = (v) => (v == null || !Number.isFinite(v) ? '–' : v.toFixed(1));
const pct = (m, a) => (a ? (100 * m / a).toFixed(1) : '–');
const sg = (v) => (v == null || !Number.isFinite(v) ? '–' : (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(1));
const order = new Map(LEAGUES.map(([k], i) => [k, i]));
function rowCells(t, gp, min, pm) {
  const fga = t.fga2 + t.fga3, tsa = fga + 0.44 * t.fta, pg = (k) => t[k] / gp;
  return [gp, f1(min / gp), f1(pg('pts')), f1(pg('reb')), f1(pg('ast')), f1(pg('stl')), f1(pg('blk')), f1(pg('tov')),
    pct(t.fgm2, t.fga2), pct(t.fgm3, t.fga3), pct(t.ftm, t.fta), tsa ? (100 * t.pts / (2 * tsa)).toFixed(1) : '–', f1(pg('pir')), sg(pm / gp)];
}
const HEAD = ['GP', 'MIN', 'PTS', 'REB', 'AST', 'STL', 'BLK', 'TOV', '2P%', '3P%', 'FT%', 'TS%', 'PIR', '+/-'];
function section(group, current) {
  const fromRoot = current.lg === 'el' ? '' : '../';
  const link = (e) => fromRoot + (e.lg === 'el' ? '' : e.lg + '/') + e.href;
  const lgLink = (e) => fromRoot + (e.lg === 'el' ? 'euroleague.html' : e.lg + '/index.html');
  const rows = [...group].sort((a, b) => order.get(a.lg) - order.get(b.lg));
  const tot = { gp: 0, min: 0, pm: 0, t: {} };
  for (const e of rows) { tot.gp += e.gp; tot.min += e.min; tot.pm += e.pm; for (const [k, v] of Object.entries(e.t)) tot.t[k] = (tot.t[k] || 0) + v; }
  const logo = (e) => (e.L.leagueLogo ? `<img src="${esc(e.L.leagueLogo)}" alt="" width="22" height="22" loading="lazy">` : '');
  return `<section class="card cross-comp" id="competitions"><h2>Stats in every competition</h2>
<p class="muted">${esc(current.name)} plays in ${rows.length} competitions this season. Per game in each; the last row combines them all.</p>
<div class="scroll"><table class="cross-table"><thead><tr><th scope="col">Competition</th><th scope="col">Team</th>${HEAD.map((h) => `<th scope="col" class="num">${h}</th>`).join('')}</tr></thead><tbody>
${rows.map((e) => `<tr${e === current ? ' class="here"' : ''}><td><a class="cc-lg" href="${esc(lgLink(e))}">${logo(e)}<span>${esc(e.L.shortName || e.L.leagueName || e.lg)}</span></a></td><td>${e === current ? esc(e.teamName) : `<a href="${esc(link(e))}">${esc(e.teamName)}</a>`}</td>${rowCells(e.t, e.gp, e.min, e.pm).map((c) => `<td class="num">${c}</td>`).join('')}</tr>`).join('')}
</tbody><tfoot><tr><th scope="row" colspan="2">All competitions</th>${rowCells(tot.t, tot.gp, tot.min, tot.pm).map((c) => `<td class="num">${c}</td>`).join('')}</tr></tfoot></table></div>
<p class="muted small">Matched by name${group.some((e) => e.age != null) ? ' and age' : ''} across the leagues' official data. Click a team to open his page in that competition.</p></section>`;
}

let pages = 0;
for (const g of people) for (const e of g) {
  const file = join(dirOf(e.lg), e.href);
  if (!existsSync(file)) continue;
  let html = readFileSync(file, 'utf8');
  html = html.replace(/<section class="card cross-comp" id="competitions">[\s\S]*?<\/section>\n?/, '');
  const sec = section(g, e) + '\n';
  const at = html.indexOf('<section class="card"><h2>Game log</h2>');
  if (at > 0) html = html.slice(0, at) + sec + html.slice(at);
  else { const m = html.lastIndexOf('</main>'); if (m < 0) continue; html = html.slice(0, m) + sec + html.slice(m); }
  writeFileSync(file, html); pages++;
}
const pairs = new Map(); for (const g of people) { const k = [...new Set(g.map((e) => e.lg))].sort((a, b) => order.get(a) - order.get(b)).join(' + '); pairs.set(k, (pairs.get(k) || 0) + 1); }
console.log(`✓ Players in more than one competition: ${people.length} (${pages} player pages updated) — ${[...pairs].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k}: ${n}`).join(', ')}`);

// Injury report and the next EuroLeague opponent's domestic games (needs every league's gamelog.json)
await import('./build-availability.mjs');
// Site search (after every page exists)
await import('./build-search.mjs');

// Every game of every league in one list, for the staff game tracker (each league build writes games-index.json)
{
  const out = [];
  for (const [k, L] of LEAGUES) {
    const f = join(dirOf(k), 'games-index.json'); if (!existsSync(f)) continue;
    const d = JSON.parse(readFileSync(f, 'utf8')), pfx = k === 'el' ? '' : k + '/';
    out.push({ k, name: L.leagueName || L.shortName || k, short: L.shortName || k, g: d.g.map((r) => { const x = r.slice(); if (x[6]) x[6] = pfx + x[6]; return x; }) });
  }
  writeFileSync(join(SITE, 'tracker-games.json'), JSON.stringify(out));
  console.log(`✓ Game tracker index: ${out.length} leagues, ${out.reduce((a, x) => a + x.g.length, 0)} games`);
}

// Israeli market: the media research (media/israeli-market.json) + every player of every league on the site whose
// nationality is Israel, with this season's numbers where we have the player.
{
  const R = existsSync('media/israeli-market.json') ? JSON.parse(readFileSync('media/israeli-market.json', 'utf8')) : { players: [] };
  const rows = []; // every player of every league
  for (const [k, L] of LEAGUES) {
    const f = join(dirOf(k), 'player-stats.json'); if (!existsSync(f)) continue;
    const d = JSON.parse(readFileSync(f, 'utf8')), pfx = k === 'el' ? '' : k + '/', ti = Object.fromEntries(d.tk.map((x, i) => [x, i]));
    const teamName = new Map((d.teams || []).map((t) => [t[0], t[1]]));
    for (const p of d.players) {
      const [name, tv, team, href, pos, ht, , age, country, , gp, , min, , , tot] = p;
      const g = gp || 0, per = (x) => (g && tot ? +(tot[ti[x]] / g).toFixed(1) : null);
      rows.push({ key: norm(name), name, lg: k, lgName: L.shortName || L.leagueName || k, team: teamName.get(team) || tv || team, href: href ? pfx + href : '', pos, ht, age, country: country || '', gp: g, min: g && min ? +(min / g).toFixed(1) : null, pts: per('pts'), reb: per('reb'), ast: per('ast'), pir: per('pir') });
    }
  }
  const ISR_CLUB = /hapoel|maccabi|ironi|bnei|elitzur|kiryat|galil|ness ziona|ra'?anana|holon|eilat|rishon|herzliya|be'?er sheva|ashdod|netanya|jerusalem|tel[ -]?aviv|haifa/i; // Israeli clubs play in the EuroLeague / EuroCup too
  const byKey = new Map(); for (const r of rows) { if (!byKey.has(r.key)) byKey.set(r.key, []); byKey.get(r.key).push(r); }
  const out = [], seen = new Set();
  for (const p of R.players) { const ks = [p.n, ...(p.a || [])].map(norm); ks.forEach((k) => seen.add(k)); out.push({ ...p, site: ks.flatMap((k) => byKey.get(k) || []).filter((r) => r.gp) }); }
  // players the site marks as Israeli that the research does not have yet
  for (const r of rows) {
    if (!/israel/i.test(r.country) || seen.has(r.key)) continue;
    seen.add(r.key);
    out.push({ n: r.name, g: r.lg === 'il' || ISR_CLUB.test(r.team) ? 'il' : 'abroad', st: /,|\//.test(r.country) ? 'DUAL' : 'IL', team: r.team, lg: r.lgName, pos: r.pos, ht: r.ht, auto: 1, note: r.lg === 'il' ? 'Counts as an Israeli player in the Winner League (official league roster).' : 'Nationality from the official league data.', src: [], site: (byKey.get(r.key) || []).filter((x) => x.gp) });
  }
  // Winner League players for the staff to mark (the league's data has no nationality)
  const il = rows.filter((r) => r.lg === 'il' && r.gp).map((r) => [r.name, r.team, r.pos, r.href, r.gp, r.pts]);
  writeFileSync(join(SITE, 'israeli-market.json'), JSON.stringify({ updated: R.updated, note: R.note, players: out, il }));
  console.log(`✓ Israeli market: ${out.length} players (${out.filter((x) => x.auto).length} from league data)`);
}

// Free agency (summer 2027): EuroLeague players on expiring deals (media/free-agents.json) matched to this season's
// EuroLeague numbers on the site, plus the NBA list (names, type and average salary only).
{
  const R = existsSync('media/free-agents.json') ? JSON.parse(readFileSync('media/free-agents.json', 'utf8')) : null;
  const f = join(SITE, 'player-stats.json');
  if (R && existsSync(f)) {
    const d = JSON.parse(readFileSync(f, 'utf8')), ti = Object.fromEntries(d.tk.map((x, i) => [x, i]));
    const teamName = new Map((d.teams || []).map((t) => [t[0], t[1]]));
    const last = (n) => String(n || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\b(jr|sr|ii|iii|iv)\b\.?/g, '').trim().split(/\s+/).pop().replace(/[^a-z]/g, '');
    const word = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z ]/g, ' ').split(/\s+/).filter((w) => w.length > 3 && !/^(basket|basketball|club|munich|istanbul|kaunas|belgrade|piraeus|athens)$/.test(w));
    const sameTeam = (a, b) => { const A = word(a), B = word(b); return A.some((w) => B.some((v) => v.startsWith(w.slice(0, 5)) || w.startsWith(v.slice(0, 5)))); };
    const k2 = (n) => norm(String(n || '').replace(/-/g, ' '));
    const fi = (n) => String(n || '').normalize('NFD').toLowerCase().replace(/[^a-z ]/g, '').trim()[0];
    const ilF = join(SITE, 'il', 'player-stats.json'), ilD = existsSync(ilF) ? JSON.parse(readFileSync(ilF, 'utf8')) : null;
    const ilTi = ilD ? Object.fromEntries(ilD.tk.map((x, i) => [x, i])) : {}, ilTeam = new Map((ilD?.teams || []).map((t) => [t[0], t[1]]));
    const ilRows = ilD ? ilD.players.map((p) => { const g = p[10] || 0, tot = p[15], per = (x) => (g && tot && ilTi[x] != null ? +(tot[ilTi[x]] / g).toFixed(1) : null); return { name: p[0], key: k2(p[0]), team: ilTeam.get(p[2]) || p[2], href: p[3] ? 'il/' + p[3] : '', pos: p[4], age: p[7], gp: g, min: g && p[12] ? +(p[12] / g).toFixed(1) : null, pts: per('pts'), reb: per('reb'), ast: per('ast'), pir: per('pir') }; }) : [];
    const rows = d.players.map((p) => {
      const [name, , team, href, pos, ht, , age, country, , gp, , min, , , tot] = p;
      const g = gp || 0, per = (x) => (g && tot ? +(tot[ti[x]] / g).toFixed(1) : null);
      return { name, key: k2(name), last: last(name), code: team, team: teamName.get(team) || team, href, pos, ht, age, country, gp: g, min: g && min ? +(min / g).toFixed(1) : null, pts: per('pts'), reb: per('reb'), ast: per('ast'), pir: per('pir') };
    });
    const el = R.el.map((x) => {
      let m = rows.find((r) => r.key === k2(x.n));
      if (!m) { const c = rows.filter((r) => r.last === last(x.n)); m = c.find((r) => sameTeam(r.team, x.team)) || c.find((r) => fi(r.name) === fi(x.n) && !/^[A-Z][a-z]+$/.test(x.n)); }
      const o = { ...x };
      if (!m) { const w = ilRows.find((r) => r.key === k2(x.n)); if (w) { o.cur = w.team + ' (Winner League)'; o.href = w.href; if (!sameTeam(w.team, x.team) && !x.chk) o.moved = 1; } else if (!x.chk && x.how !== '1yr') o.gone = 1; }
      if (m) {
        o.n = m.name; o.code = m.code; o.cur = m.team; o.href = m.href; o.ht = m.ht; o.age = m.age; o.country = m.country; o.s = m.gp ? [m.gp, m.min, m.pts, m.reb, m.ast, m.pir] : null;
        if (!sameTeam(m.team, x.team) && !x.chk) { o.moved = 1; }
      }
      return o;
    });
    // every player on the site, for "add from the site": [name, league, team, pos, age, href, gp, min, pts, reb, ast, pir]
    const pool = [...rows.map((r) => [r.name, 'EuroLeague', r.team, r.pos, r.age, r.href, r.gp, r.min, r.pts, r.reb, r.ast, r.pir]), ...ilRows.map((r) => [r.name, 'Winner League', r.team, r.pos, r.age, r.href, r.gp, r.min, r.pts, r.reb, r.ast, r.pir])];
    writeFileSync(join(SITE, 'free-agents.json'), JSON.stringify({ updated: R.updated, el_note: R.el_note, nba_note: R.nba_note, sources: R.sources, el, nba: R.nba, pool }));
    console.log(`✓ Free agency: ${el.length} EuroLeague (${el.filter((x) => x.s).length} with this season's numbers, ${el.filter((x) => x.moved).length} on another team now, ${el.filter((x) => x.gone).length} not found), ${R.nba.length} NBA`);
  }
}

// Pre-game reports: add each opponent player's other lines (EuroLeague report: domestic leagues in our pool;
// Winner League report: EuroLeague / EuroCup) and Hapoel's box score in the other competition.
{
  const TK = ['pts', 'fgm2', 'fga2', 'fgm3', 'fga3', 'ftm', 'fta', 'oreb', 'dreb', 'reb', 'ast', 'stl', 'tov', 'blk', 'pf'];
  const isHap = (d, team) => { const nm = (d.teams || []).find((t) => t[0] === team)?.[1] || ''; return /hapoel/i.test(nm) && /tel aviv/i.test(nm); };
  const collect = (keep) => {
    const lines = new Map(), hap = [];
    for (const [k, L] of LEAGUES) {
      if (!keep(k)) continue;
      const f = join(dirOf(k), 'player-stats.json'); if (!existsSync(f)) continue;
      const d = JSON.parse(readFileSync(f, 'utf8')), ix = Object.fromEntries(d.tk.map((x, i) => [x, i]));
      for (const p of d.players) {
        const [name, , team, , , , , , , no, gp, gs, min, , , tot] = p; if (!gp) continue;
        const x = { lg: L.shortName || k.toUpperCase(), gp, gs: gs || 0, min: min || 0, t: TK.map((q) => (ix[q] != null ? tot[ix[q]] || 0 : 0)) };
        const key = norm(name); if (!lines.has(key)) lines.set(key, []); lines.get(key).push(x);
        if ((k === 'il' || k === 'el') && isHap(d, team)) hap.push({ id: k.toUpperCase() + name, n: name, no: no || '', ...x });
      }
    }
    return { lines, hap };
  };
  for (const [sub, keep, hapKey, label] of [['pregame', (k) => k !== 'el' && k !== 'ec', 'il', 'Winner League'], [join('il', 'pregame'), (k) => k === 'el' || k === 'ec', 'el', 'EuroLeague']]) {
    const dir = join(SITE, sub); if (!existsSync(dir)) continue;
    const { lines, hap } = collect(keep), H = hap.filter((x) => x.lg && (hapKey === 'il' ? /israel|winner|il/i.test(x.lg) : /euroleague|el/i.test(x.lg)));
    let n = 0;
    for (const f of readdirSync(dir)) {
      if (!f.endsWith('.json') || f === 'index.json') continue;
      const P = JSON.parse(readFileSync(join(dir, f), 'utf8'));
      for (const p of P.players) { const L = (lines.get(norm(p.n)) || []).filter((x) => x.gp >= 1).sort((a, b) => b.gp - a.gp); if (L.length) { p.dom = L.slice(0, 2); n++; } }
      if (H.length) P.hap[hapKey] = H;
      writeFileSync(join(dir, f), JSON.stringify(P));
    }
    console.log(`✓ Pre-game reports (${sub}): ${n} other-competition lines added${H.length ? `, Hapoel ${label} box (${H.length} players)` : ''}`);
  }
}
