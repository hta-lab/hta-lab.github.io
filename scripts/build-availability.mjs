// Injury report and opponents' domestic games. Runs after every league section is built (called from build-cross.mjs).
//
// Injury report (EuroLeague and Winner League): built from the official box scores. A regular (3+ games, 10+ minutes)
// who is missing from his team's latest games is listed: "not on the game roster" (usually injured) or "on the roster,
// did not play". For EuroLeague players it also shows whether they played in their domestic league since.
// The EuroLeague's own injury report cannot be read automatically (its site blocks automated visits), so it is linked.
// Staff marks (out / doubtful / available, with a note) are added on the page and kept encrypted (static/staff.js).
//
// Domestic games: the EuroLeague game-day pack gets the next opponent's latest games in its own league.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { esc, page, fmtDate, assetVersion } from '../lib/render.mjs';

const base = JSON.parse(readFileSync(new URL('../config.json', import.meta.url)));
const SITE = 'site';
const dirOf = (k) => (k === 'el' ? SITE : join(SITE, k));
const pkey = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z\s]/g, ' ').split(/\s+/).filter(Boolean).sort().join(' ');
const LOGS = new Map();
for (const k of ['el', ...Object.keys(base.leagues || {})]) { const f = join(dirOf(k), 'gamelog.json'); if (existsSync(f)) { try { LOGS.set(k, JSON.parse(readFileSync(f, 'utf8'))); } catch { /* skip */ } } }
const dayMs = 86400000, D = (s) => Date.parse(String(s).slice(0, 10) + 'T12:00:00Z');
// Media reports (EuroLeague): media/injuries.json, edited by hand from BasketNews and the league's own reports.
let MEDIA = null; try { MEDIA = JSON.parse(readFileSync(new URL('../media/injuries.json', import.meta.url), 'utf8')); } catch { MEDIA = null; }
const MSTATUS = { out: ['Out', 'neg'], doubt: ['Doubtful', 'neg'], uncertain: ['Uncertain', ''], expected: ['Expected to play', 'pos'], ready: ['Available', 'pos'] };
const MKIND = { injury: 'Injury', illness: 'Illness', coach: 'Coach’s decision', roster: 'Not registered', national: 'National team' };
const mediaFor = (code) => (MEDIA?.players || []).filter((p) => p.team === code);
const mediaByKey = new Map((MEDIA?.players || []).map((p) => [pkey(p.name), p]));

/** Per team: games in date order, and each player's appearances. */
function teamsOf(L) {
  const T = new Map();
  const games = [...L.games].sort((a, b) => a[0].localeCompare(b[0]) || a[1] - b[1]);
  const lastTeamOf = new Map(); // pid -> team of his latest game
  for (const [date, code, round, h, hs, a, as, pl] of games) {
    for (const side of [h, a]) { if (!T.has(side)) T.set(side, { code: side, games: [], players: new Map() }); }
    for (const side of [h, a]) {
      const t = T.get(side), idx = t.games.length;
      t.games.push({ date, code, round, opp: side === h ? a : h, home: side === h, pf: side === h ? hs : as, pa: side === h ? as : hs });
      for (const [name, team, min, pts, reb, ast, pir, pid] of pl) {
        if (team !== side) continue;
        const o = t.players.get(pid) || { pid, name, gp: 0, min: 0, pts: 0, apps: new Map() };
        o.apps.set(idx, { min, pts, listed: true }); if (min > 0) { o.gp++; o.min += min; o.pts += pts; } o.name = name;
        t.players.set(pid, o); if (min > 0) lastTeamOf.set(pid, side);
      }
    }
  }
  return { T, lastTeamOf };
}
/** Domestic appearances of one person (by name) after a date, in every league but `skip`. */
function domesticAfter(name, afterDate, skip) {
  const k = pkey(name), out = [];
  for (const [lg, L] of LOGS) { if (lg === skip) continue; for (const [date, code, , h, hs, a, as, pl] of L.games) { if (date <= afterDate) continue; for (const q of pl) if (pkey(q[0]) === k) out.push({ lg, short: L.short, date, min: q[2], pts: q[3], team: q[1], opp: q[1] === h ? a : h, res: q[1] === h ? `${hs}–${as}` : `${as}–${hs}` }); } }
  return out.sort((x, y) => x.date.localeCompare(y.date));
}

function absences(lg) {
  const L = LOGS.get(lg); const { T, lastTeamOf } = teamsOf(L);
  const rows = new Map();
  for (const t of T.values()) {
    const n = t.games.length, list = [];
    for (const o of t.players.values()) {
      if (lastTeamOf.get(o.pid) !== t.code) continue; // moved to another team
      if (o.gp < 3 || o.min / o.gp < 10) continue;
      let miss = 0, notListed = 0; for (let i = n - 1; i >= 0; i--) { const a = o.apps.get(i); if (a && a.min > 0) break; miss++; if (!a) notListed++; }
      if (!miss) continue;
      const lastIdx = [...o.apps].filter(([, a]) => a.min > 0).map(([i]) => i).pop();
      const last = t.games[lastIdx];
      const dom = lg === 'el' ? domesticAfter(o.name, last.date, 'el') : [];
      list.push({ ...o, mpg: o.min / o.gp, ppg: o.pts / o.gp, miss, notListed, last, dom });
    }
    rows.set(t.code, list.sort((a, b) => b.mpg - a.mpg));
  }
  return { L, T, rows };
}

function injuriesPage(lg) {
  const { L, T, rows } = absences(lg);
  const cfgL = lg === 'el' ? { ...base, LEAGUE: 'el', root: '' } : { ...base, ...(base.leagues?.[lg] || {}), LEAGUE: lg };
  const R = lg === 'el' ? '' : '../';
  const tname = (c) => L.teams[c]?.[0] || c;
  const row = (p, code) => `<tr data-pname="${esc(pkey(p.name))}" data-team="${esc(code)}"><td><strong>${esc(p.name)}</strong></td><td class="num">${p.mpg.toFixed(1)}</td><td class="num">${p.ppg.toFixed(1)}</td><td class="num"><strong class="neg">${p.miss}</strong></td><td class="small">${p.notListed === p.miss ? 'Not on the game roster' : p.notListed ? `Not on the roster ${p.notListed}×, on it but did not play ${p.miss - p.notListed}×` : 'On the roster, did not play'}</td><td class="small">${esc(fmtDate(p.last.date))}${p.last.round ? ` (Rd ${p.last.round})` : ''}</td>${lg === 'el' ? `<td class="small">${p.dom.length ? p.dom.slice(-3).map((d) => `${esc(d.short)} ${esc(fmtDate(d.date))}: ${Math.round(d.min)} min, ${d.pts} pts`).join('<br>') : '<span class="muted">–</span>'}</td>` : ''}<td class="small">${(() => { const m = mediaByKey.get(pkey(p.name)); return m && lg === 'el' ? `<span class="${MSTATUS[m.status]?.[1] || ''}"><strong>${MSTATUS[m.status]?.[0] || esc(m.status)}</strong></span> ${esc(m.reason)}` : '<span class="muted">–</span>'; })()}</td><td class="small staff-cell"></td></tr>`;
  const mediaTable = (code) => { if (lg !== 'el') return ''; const auto = new Set((rows.get(code) || []).map((p) => pkey(p.name))); const list = mediaFor(code).filter((m) => !auto.has(pkey(m.name))).sort((a, b) => ['out', 'doubt', 'uncertain', 'expected', 'ready'].indexOf(a.status) - ['out', 'doubt', 'uncertain', 'expected', 'ready'].indexOf(b.status));
    return list.length ? `<table class="rtab inj-t inj-media"><thead><tr><th>Also in the media report</th><th>Status</th><th>Why</th><th>Detail</th><th>Staff mark</th></tr></thead><tbody>${list.map((m) => `<tr data-pname="${esc(pkey(m.name))}" data-team="${esc(code)}"><td><strong>${esc(m.name)}</strong></td><td><span class="${MSTATUS[m.status]?.[1] || ''}"><strong>${MSTATUS[m.status]?.[0] || esc(m.status)}</strong></span></td><td class="small">${esc(MKIND[m.kind] || m.kind || '')}</td><td class="small">${esc(m.reason)}</td><td class="small staff-cell"></td></tr>`).join('')}</tbody></table>` : ''; };
  const table = (code) => { const list = rows.get(code) || []; return (list.length ? `<table class="rtab inj-t"><thead><tr><th>Player</th><th class="num">MIN/g</th><th class="num">PTS/g</th><th class="num">Games missed in a row</th><th>How</th><th>Last played</th>${lg === 'el' ? '<th>Domestic games since</th><th>Media report</th>' : '<th>Media report</th>'}<th>Staff mark</th></tr></thead><tbody>${list.map((p) => row(p, code)).join('')}</tbody></table>` : '<p class="muted small">No regular missing from the latest game.</p>') + mediaTable(code); };
  const next = (L.upcoming || []).filter((x) => x[1] && x[2]);
  const firstRound = next[0]?.[3];
  const nextGames = next.filter((x) => x[3] === firstRound || (!firstRound && next.indexOf(x) < 10));
  const used = new Set();
  const gameSec = nextGames.map(([utc, h, a, r]) => { used.add(h); used.add(a); const hap = h === L.hap || a === L.hap;
    return `<section class="card inj-game${hap ? ' hap-game' : ''}"><h2>${esc(tname(h))} vs ${esc(tname(a))}${utc ? ` <small class="muted">${esc(fmtDate(utc.slice(0, 10)))}</small>` : ''}</h2><h3>${esc(tname(h))}</h3><div class="scroll">${table(h)}</div><h3>${esc(tname(a))}</h3><div class="scroll">${table(a)}</div></section>`; }).join('');
  const others = [...T.keys()].filter((c) => !used.has(c)).sort((x, y) => tname(x).localeCompare(tname(y)));
  const otherSec = others.length ? `<section class="card"><h2>Other teams</h2>${others.map((c) => `<h3>${esc(tname(c))}</h3><div class="scroll">${table(c)}</div>`).join('')}</section>` : '';
  // every player of the league, for marking someone the box scores do not show yet
  const pool = new Map(); for (const t of T.values()) for (const p of t.players.values()) if (p.gp) pool.set(pkey(p.name), [p.name, t.code]);
  const staffCfg = JSON.stringify({ salt: base.internal?.salt, iterations: base.internal?.iterations, repo: process.env.GITHUB_REPOSITORY || 'hta-lab/hta-lab.github.io', branch: process.env.GITHUB_REF_NAME || 'main', path: 'scouting/plan.enc', root: R, comp: lg }).replace(/</g, '\\u003c');
  const body = `<section class="card"><h2>Staff marks</h2><div id="inj-staff"><p class="muted">Loading…</p></div><p class="muted small">Players marked out are crossed out in the game-day pack (closers, free-throw list, late lineups, player cards). Marks are encrypted with the team password and shared with the staff.${lg === 'el' ? ' The EuroLeague publishes an official injury report before every round on <a href="https://www.euroleaguebasketball.net/euroleague/news/" target="_blank" rel="noopener">euroleaguebasketball.net</a> (news); it cannot be read automatically, so check it there and mark players here.' : ''}</p></section>
${lg === 'el' && MEDIA ? `<section class="card"><h2>Media report — Round ${esc(String(MEDIA.round || ''))}</h2><p>Updated <strong>${esc(fmtDate(MEDIA.updated))}</strong> from ${MEDIA.sources.map((x) => `<a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.name)}</a>`).join(' and ')}. ${(MEDIA.players || []).filter((p) => p.status === 'out' && (p.kind === 'injury' || p.kind === 'illness')).length} players out injured, ${(MEDIA.players || []).filter((p) => ['doubt', 'uncertain'].includes(p.status) && (p.kind === 'injury' || p.kind === 'illness')).length} doubtful or uncertain with an injury. Each team below shows them; your own staff marks always come first.</p></section>` : ''}
${gameSec}${otherSec}
<p class="muted small">Built from the official box scores: a regular (3+ games, 10+ min per game) missing from his team's latest games. "Not on the game roster" usually means injured or rested; "did not play" means he was listed but stayed on the bench.</p>
<script type="application/json" id="inj-pool">${JSON.stringify([...pool].map(([k, [n, c]]) => [k, n, c, tname(c)])).replace(/</g, '\\u003c')}</script>`;
  const mediaJs = lg === 'el' && MEDIA ? (() => { const mk = {}; for (const p of MEDIA.players) if (['out', 'doubt', 'uncertain'].includes(p.status)) mk[pkey(p.name)] = { status: p.status === 'uncertain' ? 'doubt' : p.status, label: MSTATUS[p.status][0], name: p.name, note: `${p.reason} (media, ${MEDIA.updated})` }; return `<script>window.HTA_MEDIA = ${JSON.stringify(mk).replace(/</g, '\\u003c')};</script>`; })() : '';
  const html = page({ title: 'Injury report', cfg: cfgL, info: { games: L.games.length, lastDate: L.games[L.games.length - 1]?.[0], lastRound: null }, active: 'injuries.html', sample: false, body,
    hero: `<section class="cover"><div class="wrap"><div><div class="kicker">${esc(L.short)}</div><h1>Injury report</h1><p class="lede">Who is missing from each team's latest games, the next round first${lg === 'el' ? ', and whether missing EuroLeague players have played in their domestic league since' : ''}. Add your own marks (out, doubtful, available) and they show across the site.</p></div></div></section>`,
    scripts: `${mediaJs}<script>window.HTA_STAFF_CFG = ${staffCfg};</script><script src="${R}staff.js?v=${assetVersion()}" defer></script><script src="${R}injuries.js?v=${assetVersion()}" defer></script>` });
  writeFileSync(join(dirOf(lg), 'injuries.html'), html);
  return rows;
}

/** EuroLeague opponent's latest domestic games, written into the game-day pack. */
function domesticSection() {
  const EL = LOGS.get('el'); if (!EL) return;
  const f = join(SITE, 'gameday-next.html'); if (!existsSync(f)) return;
  let html = readFileSync(f, 'utf8'); const m = html.match(/<!--DOMESTIC:([^>]*)-->/); if (!m) return;
  const oc = m[1];
  const { T } = teamsOf(EL); const t = T.get(oc);
  const nextG = (EL.upcoming || []).find((x) => (x[1] === oc || x[2] === oc) && (x[1] === EL.hap || x[2] === EL.hap));
  const gameT = nextG?.[0] ? Date.parse(nextG[0]) : Date.now();
  const regulars = t ? [...t.players.values()].filter((p) => p.gp >= 2).sort((a, b) => b.min - a.min).slice(0, 12) : [];
  const keys = new Set(regulars.map((p) => pkey(p.name)));
  // the domestic team: the one in another league with most of these players
  let best = null;
  for (const [lg, L] of LOGS) { if (lg === 'el') continue; const cnt = new Map(); for (const g of L.games) for (const q of g[7]) if (keys.has(pkey(q[0])) && q[2] > 0) { const k = q[1]; if (!cnt.has(k)) cnt.set(k, new Set()); cnt.get(k).add(pkey(q[0])); } for (const [code, s] of cnt) if (s.size >= 3 && (!best || s.size > best.n)) best = { lg, L, code, n: s.size }; }
  let sec = '';
  if (best) {
    const { L, code } = best, tn = (c) => L.teams[c]?.[0] || c;
    const gs = L.games.filter((g) => g[3] === code || g[5] === code).sort((a, b) => b[0].localeCompare(a[0])).slice(0, 5);
    const gRows = gs.map((g) => { const home = g[3] === code, pf = home ? g[4] : g[6], pa = home ? g[6] : g[4]; return `<tr><td>${esc(fmtDate(g[0]))}</td><td>${home ? 'vs' : 'at'} ${esc(tn(home ? g[5] : g[3]))}</td><td class="num"><strong class="${pf > pa ? 'pos' : 'neg'}">${pf > pa ? 'W' : 'L'} ${pf}–${pa}</strong></td></tr>`; }).join('');
    const last = gs[0];
    const pRows = regulars.map((p) => { const k = pkey(p.name); const apps = gs.map((g) => g[7].find((q) => pkey(q[0]) === k)).filter(Boolean); const lastApp = last ? last[7].find((q) => pkey(q[0]) === k) : null; const played = apps.filter((q) => q[2] > 0);
      const days = last ? Math.round((gameT - D(last[0])) / dayMs) : null; const heavy = lastApp && lastApp[2] >= 28 && days != null && days <= 3;
      return `<tr data-pname="${esc(k)}"${heavy ? ' class="hap-row"' : ''}><td>${esc(p.name)}</td><td class="num">${(p.min / p.gp).toFixed(1)}</td><td class="num">${lastApp ? (lastApp[2] > 0 ? `<strong>${Math.round(lastApp[2])}</strong>` : 'DNP') : '<span class="muted">not listed</span>'}</td><td class="num">${lastApp && lastApp[2] > 0 ? lastApp[3] : '–'}</td><td class="num">${played.length ? (played.reduce((a, q) => a + q[2], 0) / played.length).toFixed(1) : '–'}</td><td class="num">${played.length}/${apps.length || gs.length}</td></tr>`; }).join('');
    const days = last ? Math.round((gameT - D(last[0])) / dayMs) : null;
    const heavyL = last ? regulars.map((p) => [p, last[7].find((q) => pkey(q[0]) === pkey(p.name))]).filter(([, q]) => q && q[2] >= 28).map(([p, q]) => `${esc(p.name)} (${Math.round(q[2])} min)`) : [];
    const fatigue = last ? `<p class="lead"><strong>Fatigue watch:</strong> their last domestic game is ${days} day${days === 1 ? '' : 's'} before ours. ${heavyL.length ? `${heavyL.length} EuroLeague regular${heavyL.length === 1 ? '' : 's'} played 28+ minutes in it: ${heavyL.join(', ')}.` : 'No EuroLeague regular played 28+ minutes in it.'}</p>` : '';
    sec = `<section class="card"><h2>${esc(tn(code))} in ${esc(L.name)}</h2><p class="muted">Their domestic games before they play us${last ? ` — the last one ${days} day${days === 1 ? '' : 's'} before our game` : ''}. Highlighted: 28+ minutes in a domestic game 3 days or less before ours.</p>${fatigue}
<div class="r-two"><div><h3>Last ${gs.length} games</h3><table class="rtab"><tbody>${gRows}</tbody></table></div><div><h3>EuroLeague regulars at home</h3><table class="rtab"><thead><tr><th>Player</th><th class="num">EL MIN/g</th><th class="num">Last domestic MIN</th><th class="num">PTS</th><th class="num">Domestic MIN/g (last 5)</th><th class="num">Played</th></tr></thead><tbody>${pRows}</tbody></table></div></div></section>`;
  }
  try {
    const TT = travelPage();
    const opp = TT?.get(oc), me = TT?.get(EL.hap);
    const nxO = opp?.list.find((g) => g.upcoming && !g.domestic && g.opp === EL.hap), nxH = me?.list.find((g) => g.upcoming && !g.domestic && g.opp === oc);
    if (nxO) {
      const tn = (c) => EL.teams[c]?.[0] || c;
      const played = opp.list.filter((g) => g.comp === 'EL' && !g.upcoming);
      const sameRest = played.filter((g) => restB(g.rest) === restB(nxO.rest)), sameKm = played.filter((g) => g.km > 0 && kmB(g.km) === kmB(nxO.km));
      const rec = (arr) => { const w = arr.filter((g) => g.win).length; return arr.length ? `${w}–${arr.length - w}` : 'no games'; };
      const kmS = (g) => (g.km ? g.km.toLocaleString('en-US') + ' km' : 'no travel');
      const line = (g, who) => (g.prev ? `${who}${g.city ? ` (this game in ${esc(g.city)})` : ''}: last game <strong>${esc(fmtDate(g.prev.date))}</strong> (${esc(g.prev.comp)}${g.prev.city ? ', in ' + esc(g.prev.city) : g.prev.home ? ', at home' : ', away'}) — <strong>${g.rest} day${g.rest === 1 ? '' : 's'} of rest</strong>, <strong>${kmS(g)}</strong> to this game${g.viaHome ? ` (back home to ${esc(g.homeName || '')} first, then on to ${esc(g.city || '')})` : ''}.`
        : `${who}: rest unknown (we don’t have their domestic league) — <strong>${kmS(g)}</strong> from ${esc(CITY[g.prev?.opp]?.[2] || 'home')} to this game.`);
      sec += `<section class="card"><h2>Rest and travel before this game</h2><p>${line(nxO, esc(tn(oc)))}</p>${nxH ? `<p>${line(nxH, 'Hapoel')}</p>` : ''}
<div class="r-grid">${nxO.rest != null ? `<div class="rs"><span>${esc(tn(oc))} with ${esc(restB(nxO.rest))} of rest</span><b>${rec(sameRest)}</b></div>` : ''}${nxO.km > 0 ? `<div class="rs"><span>${esc(tn(oc))} after a trip of ${esc(kmB(nxO.km))}</span><b>${rec(sameKm)}</b></div><div class="rs"><span>${esc(tn(oc))} on the road, all trips</span><b>${rec(played.filter((g) => !g.home))}</b></div>` : `<div class="rs"><span>${esc(tn(oc))} at home</span><b>${rec(played.filter((g) => g.home))}</b></div>`}</div><p class="muted small">EuroLeague games this season. <a href="travel.html">Every team</a>.</p></section>`;
    }
  } catch (e) { console.log('travel section skipped:', e.message); }
  if (MEDIA) { const mk = {}; for (const p of MEDIA.players) if (['out', 'doubt', 'uncertain'].includes(p.status)) mk[pkey(p.name)] = { status: p.status === 'uncertain' ? 'doubt' : p.status, label: MSTATUS[p.status][0], name: p.name, note: `${p.reason} (media, ${MEDIA.updated})` }; sec += `<script>window.HTA_MEDIA = ${JSON.stringify(mk).replace(/</g, '\\u003c')};</script>`; }
  html = html.replace(m[0], sec);
  writeFileSync(f, html);
  return best;
}


// ---- Travel and rest: distance from each team's previous game (any competition) and days of rest, and how teams do in each situation ----
const CITY = { ASV: [45.77, 4.88, 'Villeurbanne'], BAR: [41.38, 2.12, 'Barcelona'], BAS: [42.85, -2.67, 'Vitoria'], BES: [41.04, 29.0, 'Istanbul'], DUB: [25.2, 55.27, 'Dubai'], HTA: [32.08, 34.78, 'Tel Aviv'], IST: [41.0, 28.97, 'Istanbul'], MAD: [40.42, -3.7, 'Madrid'], MIL: [45.46, 9.19, 'Milan'], MUN: [48.14, 11.58, 'Munich'], OLY: [37.94, 23.65, 'Piraeus'], PAM: [39.47, -0.38, 'Valencia'], PAN: [37.98, 23.73, 'Athens'], PAR: [44.79, 20.45, 'Belgrade'], PRS: [48.86, 2.35, 'Paris'], RED: [44.79, 20.45, 'Belgrade'], TEL: [32.08, 34.78, 'Tel Aviv'], ULK: [40.99, 29.03, 'Istanbul'], VIR: [44.49, 11.34, 'Bologna'], ZAL: [54.9, 23.9, 'Kaunas'] };
// Where games are really played: the official game data names the arena. Several clubs play their EuroLeague home games away from home
// (Hapoel Tel Aviv in Sofia and Botevgrad, Maccabi Tel Aviv in Belgrade and Limassol), so the arena decides the city, not the club.
const VENUE = { 'ARENA 8888 SOFIA': [42.66, 23.38, 'Sofia'], 'ARENA BOTEVGRAD': [42.91, 23.79, 'Botevgrad'], 'ALEKSANDAR NIKOLIC HALL': [44.81, 20.47, 'Belgrade'], 'BELGRADE ARENA': [44.81, 20.42, 'Belgrade'],
  'SPYROS KYPRIANOU ATHLETIC CENTER': [34.69, 33.04, 'Limassol'], 'COCA-COLA ARENA': [25.21, 55.27, 'Dubai'], 'PALAU BLAUGRANA': [41.38, 2.12, 'Barcelona'], 'BUESA ARENA': [42.86, -2.65, 'Vitoria'],
  'LDLC ARENA': [45.73, 4.98, 'Lyon'], ASTROBALLE: [45.77, 4.88, 'Villeurbanne'], 'TELEKOM CENTER ATHENS': [38.04, 23.79, 'Athens'], 'TURKCELL BASKETBALL DEVELOPMENT CENTER': [41.04, 29.0, 'Istanbul'],
  'ULKER SPORTS AND EVENT HALL': [40.99, 29.11, 'Istanbul'], 'ZALGIRIO ARENA': [54.89, 23.91, 'Kaunas'], 'ROIG ARENA': [39.46, -0.36, 'Valencia'], 'UNIPOL FORUM': [45.41, 9.15, 'Milan'],
  'ADIDAS ARENA': [48.9, 2.36, 'Paris'], 'ACCOR ARENA': [48.84, 2.38, 'Paris'], PALADOZZA: [44.49, 11.33, 'Bologna'], 'SAP GARDEN': [48.18, 11.55, 'Munich'], 'MOVISTAR ARENA': [40.42, -3.67, 'Madrid'], 'SUNEL ARENA': [37.94, 23.66, 'Piraeus'], 'BMW PARK': [48.13, 11.54, 'Munich'], 'VIRTUS ARENA': [44.52, 11.37, 'Bologna'] };
const UNKNOWN_VENUES = new Set();
const venueAt = (name, homeCode) => { const v = name && VENUE[String(name).trim().toUpperCase()]; if (v) return v; if (name) UNKNOWN_VENUES.add(name); return CITY[homeCode]; };
const km = (a, b) => { if (!a || !b) return null; if (Math.abs(a[0] - b[0]) < 0.3 && Math.abs(a[1] - b[1]) < 0.3) return 0; /* same city area: no travel */ const R = 6371, r = Math.PI / 180, dLat = (b[0] - a[0]) * r, dLon = (b[1] - a[1]) * r; const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin(dLon / 2) ** 2; return Math.round(2 * R * Math.asin(Math.sqrt(h))); };
/** The domestic team of a EuroLeague club: the team in another league with most of its players. */
function domesticOf(elCode) {
  const EL = LOGS.get('el'); if (!EL) return null; const { T } = teamsOf(EL); const t = T.get(elCode); if (!t) return null;
  const keys = new Set([...t.players.values()].filter((p) => p.gp >= 2).map((p) => pkey(p.name)));
  let best = null;
  for (const [lg, L] of LOGS) { if (lg === 'el') continue; const cnt = new Map(); for (const g of L.games) for (const q of g[7]) if (keys.has(pkey(q[0])) && q[2] > 0) { if (!cnt.has(q[1])) cnt.set(q[1], new Set()); cnt.get(q[1]).add(pkey(q[0])); } for (const [code, s] of cnt) if (s.size >= 3 && (!best || s.size > best.n)) best = { lg, L, code, n: s.size }; }
  return best;
}
function travelTable() {
  const EL = LOGS.get('el'); if (!EL) return null;
  const out = new Map();
  for (const code of Object.keys(EL.teams)) {
    const home = CITY[code]; if (!home) continue;
    const dom = domesticOf(code);
    const list = [];
    for (const g of EL.games) { if (g[3] !== code && g[5] !== code) continue; const isHome = g[3] === code; list.push({ comp: 'EL', date: g[0], code: g[1], home: isHome, opp: isHome ? g[5] : g[3], at: venueAt(g[8], g[3]), city: venueAt(g[8], g[3])?.[2], win: isHome ? g[4] > g[6] : g[6] > g[4], score: isHome ? `${g[4]}–${g[6]}` : `${g[6]}–${g[4]}` }); }
    if (dom) { for (const g of dom.L.games) { if (g[3] !== dom.code && g[5] !== dom.code) continue; list.push({ comp: dom.L.short, date: g[0], home: g[3] === dom.code, at: home /* away domestic games: their own country, counted at home city */, approx: g[3] !== dom.code }); }
      for (const u of (dom.L.upcoming || [])) if (u[1] === dom.code || u[2] === dom.code) list.push({ comp: dom.L.short, date: (u[0] || '').slice(0, 10), upcoming: true, domestic: true, home: u[1] === dom.code, at: home, approx: u[1] !== dom.code }); }
    for (const u of (EL.upcoming || [])) if (u[1] === code || u[2] === code) list.push({ comp: 'EL', date: (u[0] || '').slice(0, 10), upcoming: true, home: u[1] === code, opp: u[1] === code ? u[2] : u[1], at: venueAt(u[5], u[1]), city: venueAt(u[5], u[1])?.[2], utc: u[0] });
    list.sort((a, b) => a.date.localeCompare(b.date));
    for (let i = 0; i < list.length; i++) {
      const prev = list[i - 1], g = list[i]; if (!prev) continue;
      const gap = Math.round((D(g.date) - D(prev.date)) / dayMs) - 1;
      // 3+ days between games: the team goes home first (for Hapoel: Tel Aviv, also before a home game in Sofia); else straight from the last game
      if (dom) { g.rest = gap; g.viaHome = gap >= 3 && km(prev.at, home) > 50; g.km = g.viaHome ? km(home, g.at) : km(prev.at, g.at); g.prev = prev; g.homeName = home[2]; }
      else {
        // No domestic games for this team: a EuroLeague double week (0–1 days off) is exact; anything longer may hide a domestic game,
        // so rest is unknown, and the trip is counted from the team's own city.
        g.rest = gap <= 1 ? gap : null; g.km = km(home, g.at) || 0; g.fromHome = true; if (gap <= 1) { g.prev = prev; g.km = km(prev.at, g.at); g.fromHome = false; }
      }
    }
    out.set(code, { list, dom: dom ? dom.L.short : null });
  }
  return out;
}
const restB = (r) => (r == null ? null : r <= 1 ? '0–1 days' : r === 2 ? '2 days' : '3+ days');
const kmB = (k) => (k == null ? null : k < 1000 ? 'under 1,000 km' : k < 2500 ? '1,000–2,500 km' : '2,500+ km');
function travelPage() {
  const TT = travelTable(); if (!TT) return null;
  const EL = LOGS.get('el'), tn = (c) => EL.teams[c]?.[0] || c;
  const rec = (arr) => { const w = arr.filter((g) => g.win).length; return arr.length ? `${w}–${arr.length - w}` : '–'; };
  const rows = [...TT.entries()].sort((a, b) => tn(a[0]).localeCompare(tn(b[0]))).map(([code, t]) => {
    const played = t.list.filter((g) => g.comp === 'EL' && !g.upcoming);
    const away = played.filter((g) => g.km > 0); // every game with a trip — home games abroad too (Hapoel in Bulgaria, Maccabi in Serbia/Cyprus)
    const cells = ['0–1 days', '2 days', '3+ days'].map((b) => `<td class="num">${!t.dom && b !== '0–1 days' ? '<span class="muted">n/a</span>' : rec(played.filter((g) => restB(g.rest) === b))}</td>`).join('') + ['under 1,000 km', '1,000–2,500 km', '2,500+ km'].map((b) => `<td class="num">${rec(away.filter((g) => kmB(g.km) === b))}</td>`).join('');
    const nx = t.list.find((g) => g.upcoming && !g.domestic);
    return `<tr${code === EL.hap ? ' class="hap-row"' : ''}><td>${esc(tn(code))}${t.dom ? ` <span class="muted small">+ ${esc(t.dom)}</span>` : ' <span class="muted small">EuroLeague only</span>'}</td>${cells}<td class="small">${nx ? `${nx.home ? 'vs' : 'at'} ${esc(tn(nx.opp))}: ${nx.rest != null ? nx.rest + ' day' + (nx.rest === 1 ? '' : 's') + ' rest' : 'rest unknown'}, ${nx.km ? nx.km.toLocaleString('en-US') + ' km' : 'home game'}` : '–'}</td></tr>`; }).join('');
  const cfgL = { ...base, LEAGUE: 'el', root: '' };
  const html = page({ title: 'Travel and rest', cfg: cfgL, info: { games: EL.games.length, lastDate: EL.games[EL.games.length - 1]?.[0], lastRound: null }, active: 'travel.html', sample: false,
    body: `<section class="card"><h2>EuroLeague record by rest and travel</h2><div class="scroll"><table class="rtab"><thead><tr><th>Team</th><th class="num">0–1 days rest</th><th class="num">2 days</th><th class="num">3+ days</th><th class="num">After a trip under 1,000 km</th><th class="num">1,000–2,500 km</th><th class="num">2,500+ km</th><th>Next game</th></tr></thead><tbody>${rows}</tbody></table></div>
<p class="muted small">Rest = full days off since the previous game in any competition the site covers (the EuroLeague plus the domestic league where we have it). Distance = straight line from the city of the previous game to the city of this one, using the arena the official data names for each EuroLeague game (so Hapoel’s home games count in Sofia or Botevgrad, Maccabi’s in Belgrade or Limassol); domestic games count at the team’s own city. With 3 or more days between games the team is taken to go home first, so the trip starts from its own city. Teams marked “EuroLeague only” play a domestic league the site doesn’t cover: for them only EuroLeague double weeks (0–1 days off) are exact, other rest is shown as n/a, and trips are counted from their own city.</p></section>`,
    hero: `<section class="cover"><div class="wrap"><div><div class="kicker">EuroLeague</div><h1>Travel and rest</h1><p class="lede">Days of rest and distance travelled before every game, and how each team does on short rest and long trips.</p></div></div></section>` });
  writeFileSync(join(SITE, 'travel.html'), html);
  return TT;
}

// ---- Load and risk: acute (7-day) vs chronic (28-day) minutes for every Hapoel player, EuroLeague + Winner League together ----
function loadPage() {
  const EL = LOGS.get('el'); if (!EL) return null;
  const hap = EL.hap, P = new Map(), dates = new Set();
  for (const [lg, L] of LOGS) {
    if (lg !== 'el' && lg !== 'il') continue;
    for (const g of L.games) {
      if (g[3] !== L.hap && g[5] !== L.hap) continue;
      dates.add(g[0]);
      for (const q of g[7]) { if (q[1] !== L.hap) continue; const k = pkey(q[0]); const o = P.get(k) || { name: q[0], apps: [] }; o.apps.push({ date: g[0], lg: L.short, min: q[2] || 0 }); P.set(k, o); }
    }
  }
  if (!P.size) return null;
  const asOf = [...dates].sort().at(-1), T0 = D(asOf);
  const inWin = (d, days) => { const x = (T0 - D(d)) / dayMs; return x >= 0 && x < days; };
  const TT = travelTable(), hl = TT?.get(hap)?.list.filter((g) => !g.upcoming && g.date <= asOf) || [];
  const games7 = [...dates].filter((d) => inWin(d, 7)).length, km7 = hl.filter((g) => inWin(g.date, 7)).reduce((a, g) => a + (g.km || 0), 0);
  const weeks = [0, 1, 2, 3, 4, 5].map((w) => ({ from: T0 - (w * 7 + 6) * dayMs, to: T0 - w * 7 * dayMs })).reverse();
  const rows = [...P.values()].map((p) => {
    const a = p.apps.filter((x) => inWin(x.date, 7)).reduce((s, x) => s + x.min, 0), c28 = p.apps.filter((x) => inWin(x.date, 28)).reduce((s, x) => s + x.min, 0), c = c28 / 4;
    const r = Math.round(c) >= 20 ? a / c : null, pc = r == null ? null : Math.round(100 * (r - 1)), g7 = p.apps.filter((x) => inWin(x.date, 7) && x.min > 0).length;
    const wk = weeks.map((w) => p.apps.filter((x) => D(x.date) >= w.from && D(x.date) <= w.to).reduce((s, x) => s + x.min, 0));
    const flag = r == null ? null : pc >= 50 ? ['Much more than usual', 'neg'] : pc >= 30 ? ['More than usual', 'warn'] : pc <= -40 && c >= 40 ? ['Much less than usual', 'muted'] : ['Normal', 'pos'];
    return { ...p, a, c, r, g7, wk, flag, season: p.apps.reduce((s, x) => s + x.min, 0) };
  }).filter((p) => p.season >= 30).sort((x, y) => (y.r ?? -1) - (x.r ?? -1));
  const mx = Math.max(...rows.flatMap((p) => p.wk), 1);
  const spark = (wk) => `<span class="ld-sp">${wk.map((v) => `<i style="height:${Math.max(2, Math.round(22 * v / mx))}px" title="${Math.round(v)} min"></i>`).join('')}</span>`;
  const pctS = (r) => (r == null ? '–' : Math.round(100 * (r - 1)) === 0 ? 'same' : `${r > 1 ? '+' : '−'}${Math.abs(Math.round(100 * (r - 1)))}%`);
  const ex = rows.find((p) => p.r != null) || null;
  const exHtml = ex ? `<div class="ld-ex"><strong>Example — ${esc(ex.name)}:</strong><ol><li>Minutes in the last 4 weeks: <strong>${Math.round(ex.c * 4)}</strong> → a normal week for him = ${Math.round(ex.c * 4)} ÷ 4 = <strong>${Math.round(ex.c)} minutes</strong>.</li><li>Minutes in the last 7 days: <strong>${Math.round(ex.a)}</strong>.</li><li>${Math.round(ex.a)} compared with ${Math.round(ex.c)} = <strong>${pctS(ex.r)}</strong> ${ex.r >= 1 ? 'more' : 'less'} than his normal week → <strong class="${ex.flag[1]}">${ex.flag[0]}</strong>.</li></ol></div>` : '';
  const body = `<section class="card"><h2>How it works — in 3 steps</h2><ol class="ld-steps">
<li><strong>A normal week</strong> for each player = his minutes in the last 4 weeks ÷ 4.</li>
<li><strong>This week</strong> = his minutes in the last 7 days (EuroLeague + Winner League together).</li>
<li><strong>Compare them.</strong> The bigger the jump over his normal week, the higher the risk.</li></ol>
<div class="ld-legend"><span><b class="pos">Normal</b> from 39% less to 29% more</span><span><b class="warn">More than usual</b> 30–49% more</span><span><b class="neg">Much more than usual</b> 50% more or above — talk to the medical staff</span><span><b class="muted">Much less than usual</b> 40%+ less (back from injury or rested — careful with a sudden big load)</span></div>
${exHtml}
<p class="muted small">Why: sports-science studies find that injuries rise when the load jumps well above what the body is used to (the “acute:chronic workload ratio”). Here “load” is game minutes only — practices, travel and medical information are not in the data. Players averaging under 20 minutes a week are not rated.</p></section>
<section class="card"><h2>This week</h2><div class="r-grid"><div class="rs"><span>Games in the last 7 days</span><b>${games7}</b></div><div class="rs"><span>Travel in the last 7 days</span><b>${km7 ? km7.toLocaleString('en-US') + ' km' : 'none'}</b></div><div class="rs"><span>Much more than usual</span><b>${rows.filter((p) => p.flag?.[1] === 'neg').length} player${rows.filter((p) => p.flag?.[1] === 'neg').length === 1 ? '' : 's'}</b></div></div>
<p class="muted small">Up to Hapoel’s last game, <strong>${esc(fmtDate(asOf))}</strong>.</p></section>
<section class="card"><h2>Every player</h2><div class="scroll"><table class="rtab"><thead><tr><th>Player</th><th>Status</th><th class="num">Minutes, last 7 days</th><th class="num">Normal week</th><th class="num">Difference</th><th class="num">Games, last 7 days</th><th>Minutes per week, last 6 weeks</th></tr></thead><tbody>
${rows.map((p) => `<tr data-pname="${esc(pkey(p.name))}"${p.flag?.[1] === 'neg' ? ' class="hap-row"' : ''}><td><strong>${esc(p.name)}</strong></td><td>${p.flag ? `<strong class="${p.flag[1]}">${p.flag[0]}</strong>` : '<span class="muted small">not rated (few minutes)</span>'}</td><td class="num"><strong>${Math.round(p.a)}</strong></td><td class="num">${Math.round(p.c)}</td><td class="num"><strong>${pctS(p.r)}</strong></td><td class="num">${p.g7}</td><td>${spark(p.wk)}</td></tr>`).join('')}</tbody></table></div>
<p class="muted small">The small bars: minutes in each of the last 6 weeks, oldest on the left — the last bar is this week.</p></section>`;
  const html = page({ title: 'Load and risk', cfg: { ...base, LEAGUE: 'el', root: '' }, info: { games: EL.games.length, lastDate: EL.games.at(-1)?.[0], lastRound: null }, active: 'load.html', sample: false, body,
    hero: `<section class="cover"><div class="wrap"><div><div class="kicker">Hapoel · both competitions</div><h1>Load and risk</h1><p class="lede">Is anyone playing much more than his normal week? This week’s minutes against each player’s normal week, in plain numbers.</p></div></div></section>` });
  writeFileSync(join(SITE, 'load.html'), html);
  return { rows, asOf, games7, km7 };
}
let LOAD = null; try { LOAD = loadPage(); if (LOAD) console.log(`✓ Load and risk (${LOAD.rows.length} players, as of ${LOAD.asOf})`); } catch (e) { console.log('load page skipped:', e.message); }
for (const lg of ['el', 'il']) if (LOGS.has(lg)) { injuriesPage(lg); console.log(`✓ Injury report (${lg})`); }
const d = domesticSection(); if (d) console.log(`✓ Domestic games of the next EuroLeague opponent (${d.L.short})`);
if (!existsSync(join(SITE, 'travel.html'))) travelPage();
if (UNKNOWN_VENUES.size) console.log(`⚠ Arenas without a location (the club's city was used): ${[...UNKNOWN_VENUES].join(', ')}`);
// Weekly summary: "next EuroLeague game at a glance" (rest and travel, who is out, links), so the weekly page works as the coach's one-page brief.
try {
  const wf = join(SITE, 'weekly.html'), EL = LOGS.get('el');
  if (existsSync(wf) && EL) {
    let html = readFileSync(wf, 'utf8');
    const nx = (EL.upcoming || []).find((u) => u[1] === EL.hap || u[2] === EL.hap);
    if (nx && !html.includes('id="glance"')) {
      const oc = nx[1] === EL.hap ? nx[2] : nx[1], tn = (c) => EL.teams[c]?.[0] || c, home = nx[1] === EL.hap;
      const TT = travelTable(), gO = TT?.get(oc)?.list.find((g) => g.upcoming && !g.domestic && g.opp === EL.hap), gH = TT?.get(EL.hap)?.list.find((g) => g.upcoming && !g.domestic && g.opp === oc);
      const rt = (g) => (!g ? '–' : `${g.rest != null ? g.rest + ' day' + (g.rest === 1 ? '' : 's') + ' rest' : 'rest unknown'}, ${g.km ? g.km.toLocaleString('en-US') + ' km' : 'no travel'}`);
      const outs = (code) => (MEDIA?.players || []).filter((p) => p.team === code && (p.status === 'out' || p.status === 'doubt')).map((p) => `${esc(p.name)} <span class="muted small">(${esc(MSTATUS[p.status]?.[0] || p.status)})</span>`).join(', ') || '<span class="muted">none reported</span>';
      const card = `<section class="card" id="glance"><h2>Next EuroLeague game at a glance</h2><p><strong>${esc(fmtDate(String(nx[0]).slice(0, 10)))}</strong> — Hapoel ${home ? 'vs' : 'at'} <strong>${esc(tn(oc))}</strong></p>
<div class="r-grid"><div class="rs"><span>Hapoel before the game</span><b>${rt(gH)}</b></div><div class="rs"><span>${esc(tn(oc))} before the game</span><b>${rt(gO)}</b></div></div>
<p><strong>Out / doubtful — ${esc(tn(oc))}:</strong> ${outs(oc)}</p><p><strong>Out / doubtful — Hapoel:</strong> ${outs(EL.hap)}</p>
<p class="no-print"><a href="gameday-next.html">Game-day pack</a> · <a href="cards.html">Scouting cards</a> · <a href="team-HTA-tempo.html">Transition &amp; tempo</a> · <a href="team-HTA-rotation.html">Rotation, fatigue &amp; fouls</a> · <a href="fastbreak.html">Fast breaks ranking</a></p>
${(() => { const F = ['', 'il/'].map((d) => { try { return JSON.parse(readFileSync(join(SITE, d + 'focus.json'), 'utf8')); } catch { return null; } }).filter(Boolean); return F.map((f) => `${f.focus.length ? `<p><strong>Practice focus (${f.league === 'il' ? 'Winner League' : 'EuroLeague'}, last 3 games):</strong> ${f.focus.map(([k, r, s0]) => `${esc(k)} ${r} <span class="muted small">(season ${s0})</span>`).join(' · ')} · <a href="${f.league === 'il' ? 'il/' : ''}team-HTA-focus.html">more</a></p>` : ''}${f.alerts.length ? `<p><strong>Trend alerts (${f.league === 'il' ? 'WL' : 'EL'}):</strong> ${f.alerts.map(([n, m]) => `${esc(n)} <span class="muted small">(${esc(m[0])})</span>`).join(' · ')}</p>` : ''}`).join(''); })()}
${LOAD ? `<p><strong>Load:</strong> ${LOAD.rows.filter((p) => p.flag && (p.flag[1] === 'neg' || p.flag[1] === 'warn')).map((p) => `${esc(p.name)} <span class="muted small">(+${Math.round(100 * (p.r - 1))}% over his normal week)</span>`).join(', ') || '<span class="muted">no player well above his normal week</span>'} · <a href="load.html">Load and risk</a></p>` : ''}
<p class="muted small">Injuries from the media report${MEDIA?.updated ? ' of ' + esc(fmtDate(MEDIA.updated)) : ''}; staff marks on the injury page override it.</p></section>`;
      html = html.replace('<section class="card"><h2>The week ahead</h2>', card + '\n<section class="card"><h2>The week ahead</h2>');
      writeFileSync(wf, html); console.log('✓ Weekly brief: next game at a glance');
    }
  }
} catch (e) { console.log('weekly glance skipped:', e.message); }

console.log('✓ Travel and rest');
