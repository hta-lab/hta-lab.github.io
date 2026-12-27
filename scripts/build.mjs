// Reads the saved box scores, runs every accuracy check, calculates the stats
// and writes the website to site/.  If any check fails, nothing is written.
//
//   node scripts/build.mjs                          -> real data in data/raw/<season>
//   node scripts/build.mjs --data data/sample --sample

import { readFileSync, readdirSync, mkdirSync, writeFileSync, copyFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { parseGame, formatName } from '../lib/parse.mjs';
import { validateSeason, validateGame } from '../lib/validate.mjs';
import { teamTable, playerTable, qualified, leaders, seasonInfo, teamGames, quarterAverages, playerGameLogs } from '../lib/stats.mjs';
import { esc, f1, signed, scatter, page, fmtDate, assetVersion } from '../lib/render.mjs';
import { indexPeople, findPerson, ageOn } from '../lib/people.mjs';
import { buildStints, checkStints, aggregate, rapm, rapmOD, BOX_KEYS, repairPlusMinus } from '../lib/pbp.mjs';
const APM_LAMBDA = Number(process.env.APM_LAMBDA || 100);
import { GLOSSARY } from '../lib/glossary.mjs';
import { teamNotes, playerNotes, playerGames, teamLine, longestStreak } from '../lib/records.mjs';
import { teamSplits } from '../lib/teamsplits.mjs';
import { poolRows, poolFromDir } from '../lib/pool.mjs';
import { playerRates } from '../lib/advanced.mjs';
import { loadShots, courtSvg, zoneRows, ZONES, groupOf } from '../lib/shots.mjs';
import { clutch as clutchOf, afterTimeouts, rates as situRates, rotation as rotationOf, flowExtras } from '../lib/situ.mjs';
import { playLog, flowStats, flowDetail, connections, offensiveFouls, LABEL as PLAY_LABEL, GROUP as PLAY_GROUP } from '../lib/game.mjs';
import { possessions, START_TYPES } from '../lib/possessions.mjs';
import { runs as runsOf, onCourtAt, foulTrouble, WINDOWS, windowPoints, STATES, scoreStates, possOf, winProb, winProbSvg, assistPairs, passingSvg, shotModel, coachGame } from '../lib/insights.mjs';
import { CLOCK, setQuarterMinutes, setOvertimeUntimed, periodLen, periodStart, regEnd, teamMin } from '../lib/clock.mjs';

const args = process.argv.slice(2);
const LEAGUE = args.includes('--league') ? args[args.indexOf('--league') + 1] : 'el';
const baseCfg = JSON.parse(readFileSync(new URL('../config.json', import.meta.url)));
const cfg = LEAGUE === 'el' ? { ...baseCfg, LEAGUE: 'el', root: '' } : { ...baseCfg, ...(baseCfg.leagues?.[LEAGUE] || {}), LEAGUE };
// Hapoel squad changes set by the staff (config.json → hapoelRoster): players who left are dropped from every
// squad list (plan seed, pre-game roster), new signings are added even before their first game.
const nkey = (n) => String(n || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z ]/g, ' ').split(/\s+/).filter(Boolean).sort().join(' '); // word order free: "German, Eugene" = "Eugene German"
const HAP_GONE = new Set((baseCfg.hapoelRoster?.gone || []).map(nkey));
const HAP_ADD = baseCfg.hapoelRoster?.add || [];
const hapGone = (n) => HAP_GONE.has(nkey(n));
setQuarterMinutes(cfg.quarterMinutes || 10); // 12 for the NBA G League
setOvertimeUntimed(!!cfg.untimedOvertime);
// The site's home page (root index.html) is Hapoel Tel Aviv; the EuroLeague's own home is euroleague.html.
cfg.HOME = LEAGUE === 'el' ? 'euroleague.html' : 'index.html';
cfg.elLogo = baseCfg.leagueLogo;
const HOME = cfg.HOME;
const IS_EL = LEAGUE === 'el';
const dataDir = args.includes('--data') ? args[args.indexOf('--data') + 1] : IS_EL ? join('data', 'raw', cfg.seasonCode) : join('data', 'raw', cfg.dataDir);
const sample = args.includes('--sample');
const OUT = args.includes('--out') ? args[args.indexOf('--out') + 1] : IS_EL ? 'site' : join('site', LEAGUE);

if (!existsSync(dataDir)) { console.error(`No data in ${dataDir}. Run "npm run fetch" first.`); process.exit(1); }
const files = readdirSync(dataDir).filter((f) => f.endsWith('.json') && !f.startsWith('_')).sort();
const rawPbp = new Map();
const rawShots = new Map();
const COACHES = new Map(); // gameCode -> { teamCode: coach name }
const VENUES = new Map(); // gameCode -> arena, as the official game header names it
let games = files.map((f) => { const raw = JSON.parse(readFileSync(join(dataDir, f))); const g = parseGame(raw); if (raw.pbp) rawPbp.set(g.gameCode, raw.pbp); { const h = raw.header || {}; if (h.Stadium) VENUES.set(g.gameCode, String(h.Stadium).trim()); if (h.CoachA || h.CoachB) COACHES.set(g.gameCode, { [String(h.CodeTeamA || '').trim()]: h.CoachA ? formatName(h.CoachA) : '', [String(h.CodeTeamB || '').trim()]: h.CoachB ? formatName(h.CoachB) : '' }); } if (Array.isArray(raw.shots) && raw.shots.length) rawShots.set(g.gameCode, raw.shots); return g; });
if (cfg.dropInvalid) {
  // Secondary leagues: a game that fails the checks is left out (and reported) instead of stopping the build.
  games = games.filter((g) => { const e = validateGame(g); if (e.length) console.warn(`Left out game ${g.gameCode}: ${e[0]}`); return !e.length; });
}

// Official club crests (optional). Only https image links are used.
const crests = new Map();
const safeCode = (c) => String(c).replace(/[^A-Za-z0-9_-]/g, '_');
try {
  for (const c of JSON.parse(readFileSync(join(dataDir, '_clubs.json')))) {
    if (c.code && typeof c.crest === 'string' && /^https:\/\/[^\s"'<>]+$/.test(c.crest)) crests.set(c.code, c.crest);
  }
} catch { /* no crest file: team codes are shown instead */ }
// Our own copies (static/crests/<CODE>.png) for clubs the league publishes no logo for.
for (const f of (() => { try { return readdirSync('static/crests'); } catch { return []; } })()) {
  const code = f.replace(/\.png$/i, '');
  if (!crests.has(code)) crests.set(code, `https://hta-lab.github.io/crests/${f}`);
}
// Other leagues: keep our own copy of each club crest next to the pages. The league's image server sends no
// cross-origin headers, so a crest loaded from there cannot be drawn into a downloaded picture (rankings, cards).
if (!IS_EL) {
  mkdirSync(join(OUT, 'crests'), { recursive: true });
  await Promise.all([...crests].filter(([, u]) => !u.startsWith('https://hta-lab.github.io/')).map(async ([code, u]) => {
    try {
      const r = await fetch(u, { signal: AbortSignal.timeout(15000) });
      const type = r.headers.get('content-type') || '';
      if (!r.ok || !/^image\//.test(type)) return;
      const buf = Buffer.from(await r.arrayBuffer()); if (!buf.length || buf.length > 3e6) return;
      const ext = /png/.test(type) ? 'png' : /jpe?g/.test(type) ? 'jpg' : /webp/.test(type) ? 'webp' : /svg/.test(type) ? 'svg' : 'png';
      const f = `${safeCode(code)}.${ext}`; writeFileSync(join(OUT, 'crests', f), buf);
      crests.set(code, `https://hta-lab.github.io/${LEAGUE}/crests/${f}`);
    } catch { /* keep the league's link */ }
  }));
}
if (IS_EL) { try { mkdirSync(join(OUT, 'crests'), { recursive: true }); for (const f of readdirSync('static/crests')) copyFileSync(join('static/crests', f), join(OUT, 'crests', f)); } catch { /* no own crests */ } }
// Season schedule (optional): upcoming games with date, time and venue.
let schedule = [];
try { schedule = JSON.parse(readFileSync(join(dataDir, '_schedule.json'))); } catch { /* no schedule: only played games are shown */ }
// Player details (optional). Never includes photos.
let peopleIndex = indexPeople([]);
try { peopleIndex = indexPeople(JSON.parse(readFileSync(join(dataDir, '_people.json')))); } catch { /* stats-only player pages */ }
const playerHref = (id) => `player-${String(id).replace(/[^A-Za-z0-9]/g, '')}.html`;
const badge = (code, tv) => crests.has(code)
  ? `<img class="crest" src="${esc(crests.get(code))}" alt="" width="22" height="22" loading="lazy">`
  : `<span class="code">${esc(tv)}</span>`;

// ---- 1. Accuracy checks: stop if anything is wrong ----
const { errors, warnings } = validateSeason(games);
for (const w of warnings) console.warn('Warning: ' + w);
if (errors.length) {
  console.error(`\n${errors.length} accuracy check(s) failed. The site was NOT updated:\n`);
  for (const e of errors.slice(0, 50)) console.error('  ✗ ' + e);
  if (errors.length > 50) console.error(`  …and ${errors.length - 50} more`);
  process.exit(1);
}
console.log(`✓ ${games.length} games passed all accuracy checks`);

// ---- Play-by-play: on/off, lineups, impact (only games that match the box score exactly) ----
const pbpOk = [], pbpBad = [], pbpNear = new Map(), pmRepaired = new Map();
for (const g of games) {
  const raw = rawPbp.get(g.gameCode);
  if (!raw) continue;
  const r = buildStints(g, raw);
  if (r.ok) { const fix = repairPlusMinus(g, r.stints); if (fix) { pmRepaired.set(g.gameCode, fix.fixed); console.log(`  game ${g.gameCode} (${g.home.tv}–${g.away.tv}): official +/- is wrong for ${fix.fixed} players (off by up to ${fix.maxDiff}), recalculated from the play-by-play`); } }
  const why = r.ok ? checkStints(g, r.stints) : r.reason;
  if (why && r.ok && !why.startsWith('play-by-play score')) pbpNear.set(g.gameCode, { stints: r.stints, why });
  if (why) pbpBad.push(`game ${g.gameCode} (${g.home.tv}–${g.away.tv}): ${why}`); else pbpOk.push({ game: g, stints: r.stints, periodStints: r.periodStints, events: r.events });
}
const PBP = pbpOk.length ? aggregate(pbpOk) : null;

// ---- 2. Stats ----
// Offensive fouls (incl. charges) drawn and committed, from the play-by-play
const OFT = new Map(), OFP = new Map(), OFE = [], OFC = new Map();
for (const g of games) {
  const raw = rawPbp.get(g.gameCode); if (!raw) continue;
  const r = offensiveFouls(playLog(g, raw).plays);
  for (const [side, code] of [['H', g.home.code], ['A', g.away.code]]) {
    if (!OFT.has(code)) OFT.set(code, { gp: 0, drawn: 0, committed: 0 });
    const e = OFT.get(code); e.gp++; e.drawn += r.drawn[side]; e.committed += r.committed[side];
  }
  for (const [id, n] of r.drawers) OFP.set(id, (OFP.get(id) || 0) + n);
  for (const e of r.events) { OFE.push({ g, ...e }); if (e.committedBy) OFC.set(e.committedBy, (OFC.get(e.committedBy) || 0) + 1); }
}
const teams = teamTable(games);
const players = playerTable(games);
if (OFT.size) {
  const rows = [...OFT].map(([c, e]) => [teams.find((t) => t.code === c)?.tv || c, e.drawn, e.gp, e.drawn / e.gp, e.committed]).sort((a, b) => b[3] - a[3]);
  console.log('Offensive fouls drawn (charges etc.), per game: ' + rows.map((r, i) => `${i + 1}. ${r[0]} ${r[3].toFixed(2)} (${r[1]} in ${r[2]})`).join(' | '));
}
const qual = qualified(players, teams, cfg);
const info = seasonInfo(games);

const IMPACT = PBP ? rapm(PBP.rows) : null;
// Offensive / defensive RAPM (one model) and adjusted plus-minus (the same regression with almost no shrinkage, regular players only)
const IMPACT_OD = PBP ? rapmOD(PBP.rows) : null;
const APM = PBP ? rapm(PBP.rows, { lambda: APM_LAMBDA, minPoss: 300 }) : null;
if (IMPACT && IMPACT_OD) { const v = [...IMPACT.values.values()], o = [...IMPACT_OD.o.values()], d = [...IMPACT_OD.d.values()], ap = [...APM.values.values()]; const rg = (x) => `${Math.min(...x).toFixed(1)}..${Math.max(...x).toFixed(1)}`; let agree = 0; for (const [id, r] of IMPACT.values) { const s2 = (IMPACT_OD.o.get(id) || 0) + (IMPACT_OD.d.get(id) || 0); if (Math.abs(s2 - r) <= 1.5) agree++; } console.log(`Impact: RAPM ${rg(v)}, O-RAPM ${rg(o)}, D-RAPM ${rg(d)}, APM ${rg(ap)} (${APM.players} players); O+D within 1.5 of RAPM for ${agree}/${v.length}`); }
// Clutch (last 5 min of Q4/OT, within 5) and after-timeout possessions, from the checked play-by-play.
const CLUTCH = pbpOk.length ? clutchOf(pbpOk) : null;
const ATO = pbpOk.some((e) => e.events.some((x) => x.type === 'TOUT')) ? afterTimeouts(pbpOk) : null;
if (CLUTCH) cfg.hasClutch = true;
const FLOW = pbpOk.length ? flowExtras(pbpOk) : null;
// Shot locations (EuroLeague / EuroCup feed), only games whose shots match the box score
// Shot locations saved with the games (Winner League LiveStats): shown only when their scale is confirmed by the shots
// themselves — made threes must be beyond the 3-point line and twos inside it, for at least 95% of shots.
const rawShotCheck = (() => {
  if (!rawShots.size) return null;
  const test = (dy) => {
    let n3 = 0, out3 = 0, n2 = 0, in2 = 0, far = 0;
    for (const rows of rawShots.values()) for (const r of rows) {
      if (!/^[23]FG[AM]$/.test(r[2]) || (r[3] === -1 && r[4] === -1)) continue;
      const y = r[4] + dy, d = Math.hypot(r[3], y); if (y > 1300 || y < -200) far++;
      if (r[2][0] === '3') { n3++; if (d >= 640) out3++; } else { n2++; if (d < 690) in2++; }
    }
    return { dy, n3, n2, p3: n3 ? out3 / n3 : 0, p2: n2 ? in2 / n2 : 0, far, ok: n3 > 100 && n2 > 100 && out3 / n3 >= 0.95 && in2 / n2 >= 0.95 && far / (n2 + n3) < 0.02 };
  };
  const T = [0, 157.5, -157.5, 100, -100].map(test), best = T.find((t) => t.ok) || null;
  console.log('Saved shot locations: ' + T.map((t) => `shift ${t.dy}: threes beyond ${(100 * t.p3).toFixed(1)}% (${t.n3}), twos inside ${(100 * t.p2).toFixed(1)}% (${t.n2}), off court ${t.far}`).join(' | ') + ` -> ${best ? 'scale confirmed with shift ' + best.dy + ', shown' : 'not shown'}`);
  if (best && best.dy) for (const rows of rawShots.values()) for (const r of rows) if (!(r[3] === -1 && r[4] === -1)) r[4] += best.dy;
  return !!best;
})();
const SHOTS = loadShots(dataDir, games, rawShotCheck && !existsSync(join(dataDir, '_shots')) ? rawShots : null);
if (SHOTS) console.log(`Shots: ${SHOTS.shots.length} field-goal attempts from ${SHOTS.ok} games (${SHOTS.bad} games left out: shot feed does not match the box score)`);
const ALLSHOTS = SHOTS?.shots || [];
const shotBlock = (list, { title, note = '', id = '' }) => {
  if (!list.length) return '';
  const rows = zoneRows(list, ALLSHOTS);
  const pc = (v) => (v == null ? '–' : v.toFixed(1));
  return `<div class="shot-wrap"${id ? ` id="${id}"` : ''}><div class="shot-two"><figure>${courtSvg(list, { mode: 'dots', title: title + ' — every shot' })}<figcaption><span class="lg-m"></span> made <span class="lg-x"></span> missed · ${list.length} shots</figcaption></figure>
<figure>${courtSvg(list, { mode: 'zones', league: ALLSHOTS, title: title + ' — zones' })}<figcaption><span class="zn-key zn-hot2"></span> much better than league <span class="zn-key zn-hot"></span> better <span class="zn-key zn-avg"></span> average <span class="zn-key zn-cold"></span> worse <span class="zn-key zn-cold2"></span> much worse</figcaption></figure></div>
<div class="scroll"><table class="shot-zones"><thead><tr><th>Zone</th><th class="num">FG</th><th class="num">FG%</th><th class="num">League FG%</th><th class="num">Diff</th><th class="num">Share of shots</th><th class="num">League share</th></tr></thead><tbody>
${rows.map((r) => `<tr><td>${r.label}</td><td class="num">${r.m}/${r.a}</td><td class="num"><strong>${pc(r.pct)}</strong></td><td class="num muted">${pc(r.lpct)}</td><td class="num ${r.pct != null && r.lpct != null ? (r.pct >= r.lpct ? 'pos' : 'neg') : ''}">${r.pct != null && r.lpct != null ? (r.pct >= r.lpct ? '+' : '−') + Math.abs(r.pct - r.lpct).toFixed(1) : '–'}</td><td class="num">${pc(r.share)}%</td><td class="num muted">${pc(r.lshare)}%</td></tr>`).join('')}
</tbody></table></div>${note ? `<p class="muted small">${note}</p>` : ''}</div>`;
};

if (CLUTCH) console.log(`Clutch: ${CLUTCH.teams.reduce((s, t) => s + t.games, 0) / 2} clutch games; after timeouts: ${ATO ? ATO.reduce((s, t) => s + t.off.n, 0) + ' possessions' : 'no timeouts in this feed'}`);
if (rawPbp.size) {
  console.log(`✓ Play-by-play: ${pbpOk.length} of ${rawPbp.size} games match the box score exactly and are used for on/off, lineups and impact`);
  for (const b of pbpBad.slice(0, 8)) console.log('  left out: ' + b);
}
const onOffOf = (id) => {
  const o = PBP?.onoff.get(id);
  if (!o) return null;
  const off = { secs: o.teamTot.secs - o.on.secs, poss: o.teamTot.poss - o.on.poss, pf: o.teamTot.pf - o.on.pf, pa: o.teamTot.pa - o.on.pa };
  const net = (x) => (x.poss > 0 ? 100 * (x.pf - x.pa) / x.poss : null);
  return { onMin: o.on.secs / 60, offMin: off.secs / 60, onNet: net(o.on), offNet: net(off), swing: net(o.on) != null && net(off) != null && off.poss >= 20 ? net(o.on) - net(off) : null };
};
const avg = (arr, k) => arr.reduce((s, x) => s + x[k], 0) / (arr.length || 1);
const teamName = new Map(teams.map((t) => [t.code, t.name]));
// "FC BARCELONA" -> "FC Barcelona", "LDLC ASVEL VILLEURBANNE" -> "LDLC ASVEL Villeurbanne"
const KEEP_UPPER = new Set(['LDLC', 'ASVEL', 'AKTOR', 'BC', 'FC', 'KK', 'BK', 'AS', 'EA7', 'CSKA', 'PAOK', 'AEK', 'UNICS', 'ALBA', 'TSU']);
const titleCase = (s) => s.split(/\s+/).map((w) => (KEEP_UPPER.has(w) || w.length <= 2 || /\d/.test(w)
  ? w : w.charAt(0) + w.slice(1).toLowerCase())).join(' ');

// ---- 3. Pages ----
const ord = (n) => {
  const teen = n % 100 >= 11 && n % 100 <= 13;
  return n + (teen ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] || 'th'));
};
const N = teams.length;
const lg = (k) => avg(teams, k);
const safe = (code) => String(code).replace(/[^A-Za-z0-9]/g, '');
const teamHref = (code) => `team-${safe(code)}.html`;
const rankTag = (r, total = N) => { const band = Math.max(3, Math.round(total * 0.1)); return `<span class="rank ${r <= band ? 'top' : r > total - band ? 'bottom' : ''}">${ord(r)}</span>`; };
const mmss = (m) => { const t = Math.round(m * 60); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };

const crestImg = (code, size = 'big') => crests.has(code) ? `<img class="crest ${size}" src="${esc(crests.get(code))}" alt="" width="56" height="56">` : '';
const coverCrest = (code) => crests.has(code) ? `<div class="side cover-crest"><img src="${esc(crests.get(code))}" alt=""></div>` : '';
const cover = ({ crumbs = '', kicker = '', title, meta = '', lede = '', strip = [], side = '', actions = '' }) => `<section class="cover"><div class="wrap"><div>
${crumbs ? `<div class="crumbs">${crumbs}</div>` : ''}${kicker ? `<span class="kicker">${kicker}</span>` : ''}
<h1>${title}</h1>${meta ? `<div class="cover-meta">${meta}</div>` : ''}${lede ? `<p class="cover-lede">${lede}</p>` : ''}
${strip.length ? `<div class="strip">${strip.map(([b, t]) => `<span><b>${b}</b> ${t}</span>`).join('')}</div>` : ''}${actions ? `<div class="cover-actions">${actions}</div>` : ''}
</div>${side}</div></section>`;
const roundLine = info.lastDate ? `Through ${info.lastRound ? `Round ${info.lastRound}, ` : ''}${fmtDate(info.lastDate)}` : 'Season';
const qualNote = `Players averaging at least ${cfg.minMinutesForLeaders} minutes and playing ${Math.round(cfg.minGamesShare * 100)}% of their team's games.`;
// ---- Game pages: every game in full (modelled on the EuroLeague Media Game Center) ----
const gameHref = (code) => `game-${safe(code)}.html`;
const stintsOf = new Map(pbpOk.map(({ game, stints }) => [game.gameCode, stints]));
const QB_CHECK = { games: 0, stats: 0, time: 0, why: {} };
const periodStintsOf = new Map(pbpOk.map(({ game, periodStints }) => [game.gameCode, periodStints]));
const nameOf = new Map(players.map((q) => [q.id, q.name]));
const pctTxt = (m, a) => (a ? f1(100 * m / a) : '–');
const sortTh = (label, num = true, title = '') => `<th scope="col"${num ? ' class="num"' : ''}${title ? ` title="${esc(title)}"` : ''}><button type="button">${label}</button></th>`;
const GBOX = [['min', 'MIN'], ['pts', 'PTS'], ['fg2', '2P'], ['fg3', '3P'], ['ft', 'FT'], ['oreb', 'OR'], ['dreb', 'DR'], ['reb', 'REB'], ['ast', 'AST'], ['stl', 'STL'], ['tov', 'TOV'], ['blk', 'BLK'], ['pf', 'PF'], ['fd', 'FD'], ['pm', '+/-'], ['pir', 'PIR']];
const boxCell = (s, k, isTeam) => {
  if (k === 'min') return isTeam ? `<td class="num">${Math.round(s.min || teamMin())}</td>` : `<td class="num" data-v="${s.min}">${mmss(s.min)}</td>`;
  if (k === 'fg2') return `<td class="num" data-v="${s.fgm2 + s.fga2 / 1000}">${s.fgm2}/${s.fga2}</td>`;
  if (k === 'fg3') return `<td class="num" data-v="${s.fgm3 + s.fga3 / 1000}">${s.fgm3}/${s.fga3}</td>`;
  if (k === 'ft') return `<td class="num" data-v="${s.ftm + s.fta / 1000}">${s.ftm}/${s.fta}</td>`;
  if (k === 'pm') return isTeam ? '<td class="num"></td>' : `<td class="num ${s.pm > 0 ? 'pos' : s.pm < 0 ? 'neg' : ''}" data-v="${s.pm}">${s.pm > 0 ? '+' : ''}${s.pm}</td>`;
  return `<td class="num" data-v="${s[k]}">${k === 'pts' ? `<strong>${s[k]}</strong>` : s[k]}</td>`;
};
function gameBox(side) {
  const ps = side.players.filter((p) => p.min > 0).sort((a, b) => b.starter - a.starter || b.min - a.min);
  const dnp = side.players.filter((p) => p.min <= 0);
  const T = side.totals;
  return `<div class="scroll"><table class="sortable gbox"><thead><tr>${sortTh('#')}${sortTh('Player', false)}${GBOX.map(([, l]) => sortTh(l)).join('')}</tr></thead><tbody>
${ps.map((p) => `<tr><td class="num muted" data-v="${Number(p.number) || 0}">${esc(p.number ?? '')}</td><td data-v="${esc(p.name)}"><a href="${playerHref(p.id)}">${esc(p.name)}</a>${p.starter ? '<span class="muted">*</span>' : ''}</td>${GBOX.map(([k]) => boxCell(p, k)).join('')}</tr>`).join('')}
</tbody><tfoot><tr><td></td><th scope="row">Team</th>${GBOX.map(([k]) => boxCell({ ...T, min: side.teamMinutes }, k, true)).join('')}</tr>
<tr class="muted"><td></td><th scope="row">Shooting</th><td></td><td></td><td class="num">${pctTxt(T.fgm2, T.fga2)}%</td><td class="num">${pctTxt(T.fgm3, T.fga3)}%</td><td class="num">${pctTxt(T.ftm, T.fta)}%</td><td colspan="11"></td></tr></tfoot></table></div>
${dnp.length ? `<p class="muted small">Did not play: ${dnp.map((p) => esc(p.name)).join(', ')}. * started.</p>` : '<p class="muted small">* started.</p>'}`;
}
function flowSvg(line, periods, hTv, aTv) {
  const W = 900, H = 240, L = 40, R = 10, T = 14, B = 26;
  const total = periodStart(periods) + periodLen(periods);
  const m = Math.max(10, ...line.map(([, v]) => Math.abs(v)));
  const top = Math.ceil(m / 5) * 5;
  const sx = (t) => L + (Math.min(t, total) / total) * (W - L - R);
  const sy = (v) => T + ((top - v) / (2 * top)) * (H - T - B);
  let d = `M${sx(0)},${sy(0)}`;
  for (const [t, v] of line) d += ` H${sx(t).toFixed(1)} V${sy(v).toFixed(1)}`;
  d += ` H${sx(total)}`;
  const area = `${d} V${sy(0)} H${sx(0)} Z`;
  const marks = [];
  for (let p = 1; p < periods; p++) marks.push(periodStart(p + 1));
  const labels = Array.from({ length: periods }, (_, i) => { const s = periodStart(i + 1), e = s + periodLen(i + 1); return [(s + e) / 2, i < 4 ? `Q${i + 1}` : `OT${i - 3}`]; });
  const ticks = [top, top / 2, 0, -top / 2, -top];
  return `<svg class="flow" viewBox="0 0 ${W} ${H}" role="img" aria-label="Score margin through the game. Above the line ${esc(hTv)} lead, below it ${esc(aTv)} lead.">
<defs><clipPath id="fl-up"><rect x="0" y="0" width="${W}" height="${sy(0)}"/></clipPath><clipPath id="fl-dn"><rect x="0" y="${sy(0)}" width="${W}" height="${H}"/></clipPath></defs>
${ticks.map((v) => `<line x1="${L}" x2="${W - R}" y1="${sy(v)}" y2="${sy(v)}" class="${v === 0 ? 'zero' : 'grid'}"/><text x="${L - 6}" y="${sy(v) + 4}" text-anchor="end">${v > 0 ? '+' + v : v < 0 ? '+' + -v : '0'}</text>`).join('')}
${marks.map((t) => `<line x1="${sx(t)}" x2="${sx(t)}" y1="${T}" y2="${H - B}" class="grid"/>`).join('')}
${labels.map(([t, l]) => `<text x="${sx(t)}" y="${H - 8}" text-anchor="middle">${l}</text>`).join('')}
<path d="${area}" class="fa-h" clip-path="url(#fl-up)"/><path d="${area}" class="fa-a" clip-path="url(#fl-dn)"/><path d="${d}" class="fl"/>
<text x="${L + 6}" y="${T + 12}" class="lbl">${esc(hTv)} ahead</text><text x="${L + 6}" y="${H - B - 6}" class="lbl">${esc(aTv)} ahead</text></svg>`;
}
const per100 = (pts, poss) => (poss ? 100 * pts / poss : 0);
/** Points each side scored off the other side's turnovers, split by the kind of turnover:
 *  live = stolen (the defense can run), dead = the game stopped (out of bounds, charge / offensive foul, travel, shot clock…).
 *  Counted on the one possession that follows the turnover (and-one free throws included). */
function toSplit(plays, g) {
  const o = { H: { live: 0, dead: 0, nLive: 0, nDead: 0, quickLive: 0 }, A: { live: 0, dead: 0, nLive: 0, nDead: 0, quickLive: 0 } };
  if (!plays) return null;
  for (const ps of possessions(plays)) {
    if (ps.cause?.type !== 'TO' || !o[ps.team]) continue;
    const r = o[ps.team];
    if (ps.start === 'steal') { r.live += ps.pts; r.nLive++; r.quickLive += ps.quick; } else { r.dead += ps.pts; r.nDead++; }
  }
  // only when every box-score turnover was found in the play-by-play
  if (g && (o.A.nLive + o.A.nDead !== g.home.totals.tov || o.H.nLive + o.H.nDead !== g.away.totals.tov)) return null;
  return o;
}
/** Fast-break points of one team in one game, from the official shot data (made shots flagged as fast break). null = no shot data. */
function fbPoints(g, code) {
  if (ALLSHOTS.some((x) => x.g === g.gameCode)) return ALLSHOTS.filter((x) => x.g === g.gameCode && x.team === code && x.made && x.fb).reduce((acc, x) => acc + (x.is3 ? 3 : 2), 0);
  const raw = rawShots.get(g.gameCode); if (!raw?.length) return null;
  // the raw feed is used only if its made shots match the box score
  for (const side of [g.home, g.away]) { const m = raw.filter((r) => r[0] === side.code && /M$/.test(r[2])); if (m.filter((r) => r[2].startsWith('2')).length !== side.totals.fgm2 || m.filter((r) => r[2].startsWith('3')).length !== side.totals.fgm3) return null; }
  return raw.filter((r) => r[0] === code && /M$/.test(r[2]) && r[5]).reduce((acc, r) => acc + (r[2].startsWith('3') ? 3 : 2), 0);
}
function compareRows(g, x = {}) {
  const h = g.home.totals, a = g.away.totals;
  const poss = (t) => t.fga2 + t.fga3 - t.oreb + t.tov + 0.44 * t.fta;
  const P = (poss(h) + poss(a)) / 2;
  const efg = (t) => (t.fga2 + t.fga3 ? 100 * (t.fgm2 + t.fgm3 + 0.5 * t.fgm3) / (t.fga2 + t.fga3) : 0);
  const ts = (t) => (t.fga2 + t.fga3 + 0.44 * t.fta ? 100 * t.pts / (2 * (t.fga2 + t.fga3 + 0.44 * t.fta)) : 0);
  const pct = (m, n) => (n ? 100 * m / n : 0);
  const sum = (side, k) => side.players.reduce((acc, p) => acc + (p[k] || 0), 0);
  const fdH = h.fd ?? sum(g.home, 'fd'), fdA = a.fd ?? sum(g.away, 'fd');
  const stB = (side) => { const st = side.players.filter((p) => p.starter).reduce((acc, p) => acc + p.pts, 0); return [st, side.score - st]; };
  const [sH, bH] = stB(g.home), [sA, bA] = stB(g.away);
  const D = x.detail?.pts, fb = x.fastBreak;
  // [label, home, away, decimals, home note, away note, fewer is better, neutral (no "better" side), home text, away text]
  const groups = [
    ['Scoring', [
      ['Points', h.pts, a.pts],
      ['2-pointers', pct(h.fgm2, h.fga2), pct(a.fgm2, a.fga2), 1, `${h.fgm2}/${h.fga2}`, `${a.fgm2}/${a.fga2}`],
      ['3-pointers', pct(h.fgm3, h.fga3), pct(a.fgm3, a.fga3), 1, `${h.fgm3}/${h.fga3}`, `${a.fgm3}/${a.fga3}`],
      ['Free throws', pct(h.ftm, h.fta), pct(a.ftm, a.fta), 1, `${h.ftm}/${h.fta}`, `${a.ftm}/${a.fta}`],
      ['Effective FG %', efg(h), efg(a), 1], ['True shooting %', ts(h), ts(a), 1],
      ['Possessions', poss(h), poss(a), 1, '', '', false, true],
      ['Points per possession', P ? h.pts / P : 0, P ? a.pts / P : 0, 2],
      fb ? ['Fast-break points', fb.H, fb.A] : null,
      x.toSplit ? ['Points off turnovers', x.toSplit.H.live + x.toSplit.H.dead, x.toSplit.A.live + x.toSplit.A.dead, 0, `(${x.toSplit.H.nLive + x.toSplit.H.nDead} opp. TO)`, `(${x.toSplit.A.nLive + x.toSplit.A.nDead} opp. TO)`] : D ? ['Points off turnovers', D.H.offTO, D.A.offTO] : null,
      x.toSplit ? ['· off live-ball turnovers (steals)', x.toSplit.H.live, x.toSplit.A.live, 0, `(${x.toSplit.H.nLive} TO)`, `(${x.toSplit.A.nLive} TO)`] : null,
      x.toSplit ? ['· off dead-ball turnovers', x.toSplit.H.dead, x.toSplit.A.dead, 0, `(${x.toSplit.H.nDead} TO)`, `(${x.toSplit.A.nDead} TO)`] : null
    ]],
    ['Rebounds & ball', [
      ['Rebounds', h.reb, a.reb, 0, `(${h.oreb}+${h.dreb})`, `(${a.oreb}+${a.dreb})`],
      ['Offensive rebound %', pct(h.oreb, h.oreb + a.dreb), pct(a.oreb, a.oreb + h.dreb), 1],
      ['Defensive rebound %', pct(h.dreb, h.dreb + a.oreb), pct(a.dreb, a.dreb + h.oreb), 1],
      ['Assists', h.ast, a.ast], ['Assists / turnovers', h.tov ? h.ast / h.tov : h.ast, a.tov ? a.ast / a.tov : a.ast, 2],
      ['Turnovers', h.tov, a.tov, 0, '', '', true], ['Steals', h.stl, a.stl], ['Blocks', h.blk, a.blk],
      ['Fouls', h.pf, a.pf, 0, '', '', true], ['Fouls drawn', fdH, fdA], ['PIR', h.pir, a.pir]
    ]],
    ['Game flow', [
      ['Starters · bench points', sH + bH, sA + bA, 0, '', '', false, true, `${sH} · ${bH}`, `${sA} · ${bA}`],
      D ? ['Points after steals', D.H.afterSteal, D.A.afterSteal] : null,
      D ? ['Second-chance points', D.H.second, D.A.second] : null,
      x.flow ? ['Biggest lead', x.flow.maxLead.H, x.flow.maxLead.A] : null,
      x.flow ? ['Biggest run', x.flow.bestRun.H, x.flow.bestRun.A, 0, '', '', false, false, `${x.flow.bestRun.H}–0`, `${x.flow.bestRun.A}–0`] : null
    ]]
  ];
  const row = ([label, hv, av, dec, sx, sy, low, neutral, tx, ty]) => {
    const tot = Math.abs(hv) + Math.abs(av) || 1, wx = (100 * Math.abs(hv) / tot).toFixed(1);
    const better = neutral || hv === av ? '' : (low ? hv < av : hv > av) ? 'h' : 'a';
    const fx = tx ?? (dec ? hv.toFixed(dec) : hv), fy = ty ?? (dec ? av.toFixed(dec) : av);
    return `<div class="cmp ${better ? 'b-' + better : ''}"><span class="v h">${fx}${sx ? ` <small>${sx}</small>` : ''}</span><span class="lab">${label}${low ? ' <small>(fewer is better)</small>' : ''}</span><span class="v a">${fy}${sy ? ` <small>${sy}</small>` : ''}</span><div class="split"><i style="width:${wx}%"></i><i style="width:${(100 - wx).toFixed(1)}%"></i></div></div>`;
  };
  // ties and lead changes, in order, with who did it
  const chips = (list) => list.map((r) => `<span class="fl-chip fl-${r.side === 'H' ? 'h' : 'a'}"><b>${esc(r.side === 'H' ? g.home.tv : g.away.tv)}</b> ${r.period <= 4 ? 'Q' + r.period : 'OT' + (r.period - 4)} ${esc(r.clock)} <strong>${r.hs}–${r.as}</strong> ${esc(nameOf.get(r.pid) || '')} ${r.type === 'FTM' ? 'FT' : r.type === '3FGM' ? '3PT' : '2PT'}</span>`).join('');
  const lists = x.detail ? `<div class="fl-list"><h4>Times tied · ${x.detail.ties.length} <small>in order, who tied the game</small></h4>${chips(x.detail.ties) || '<span class="muted small">None</span>'}</div>
<div class="fl-list"><h4>Lead changes · ${x.detail.changes.length} <small>in order, who took the lead</small></h4>${chips(x.detail.changes) || '<span class="muted small">None</span>'}</div>` : '';
  return { P, html: groups.map(([title, rows]) => `<h3 class="cmp-grp">${title}</h3>${rows.filter(Boolean).map(row).join('')}`).join('') + lists };
}
const sideHead = (s) => `<h3 class="side-h">${badge(s.code, s.tv)} ${esc(titleCase(s.name))}</h3>`;
function gameUnits(g, stints, size) {
  const out = { H: new Map(), A: new Map() };
  const A = g.home.code, B = g.away.code;
  const combos = (ids, k) => { const r = []; const rec = (st, acc) => { if (acc.length === k) { r.push(acc); return; } for (let i = st; i < ids.length; i++) rec(i + 1, [...acc, ids[i]]); }; rec(0, []); return r; };
  const zero = () => Object.fromEntries(BOX_KEYS.map((k) => [k, 0]));
  for (const s of stints) for (const [side, ids, me, op, poss, oposs] of [['H', s.home, A, B, s.possH, s.possA], ['A', s.away, B, A, s.possA, s.possH]]) for (const c of combos(ids, size)) {
    const k = c.join(','); if (!out[side].has(k)) out[side].set(k, { ids: c, secs: 0, pf: 0, pa: 0, poss: 0, oposs: 0, me: zero(), op: zero() });
    const e = out[side].get(k); e.secs += s.secs; e.pf += s.pts[me]; e.pa += s.pts[op]; e.poss += poss; e.oposs += oposs;
    for (const x of BOX_KEYS) { e.me[x] += s.box[me][x]; e.op[x] += s.box[op][x]; }
  }
  for (const s of ['H', 'A']) out[s] = [...out[s].values()].filter((e) => e.secs > 0 || e.pf || e.pa).sort((x, y) => y.secs - x.secs);
  return out;
}
const UCOLS = [['MIN', 'Minutes together'], ['PTS', 'Points scored'], ['OPP', 'Points allowed'], ['+/-', 'Plus-minus'], ['POSS', 'Possessions (average of both teams)'], ['ORtg', 'Points scored per 100 possessions'], ['DRtg', 'Points allowed per 100 possessions'], ['Net', 'ORtg minus DRtg'], ['2P', '2-pointers made/attempted'], ['3P', '3-pointers made/attempted'], ['FT', 'Free throws made/attempted'], ['eFG%', 'Effective field goal %'], ['OR', 'Offensive rebounds'], ['DR', 'Defensive rebounds'], ['AST', 'Assists'], ['TOV', 'Turnovers'], ['STL', 'Steals'], ['BLK', 'Blocks'], ['PF', 'Fouls'], ['OPP 3P', 'Opponent 3-pointers'], ['OPP TOV', 'Opponent turnovers'], ['OPP OR', 'Opponent offensive rebounds']];
const unitTable = (list) => {
  const td = (v, txt = v, cls = '') => `<td class="num ${cls}" data-v="${v}">${txt}</td>`;
  const fr = (m, a) => td(m + a / 1000, `${m}/${a}`);
  return `<div class="scroll"><table class="sortable units"><thead><tr>${sortTh('Players', false)}${UCOLS.map(([l, t]) => sortTh(l, true, t)).join('')}</tr></thead><tbody>
${list.map((u) => {
    const P = (u.poss + u.oposs) / 2, o = P ? 100 * u.pf / P : null, d = P ? 100 * u.pa / P : null, m = u.me, x = u.op;
    const fga = m.fga2 + m.fga3, efg = fga ? 100 * (m.fgm2 + 1.5 * m.fgm3) / fga : null, pm = u.pf - u.pa;
    const n = (v, f = f1) => (v == null ? td(-999, '–') : td(v.toFixed(2), f(v)));
    return `<tr><td data-v="${esc(u.ids.map((id) => nameOf.get(id) || id).join(' '))}">${u.ids.map((id) => `<a href="${playerHref(id)}">${esc(nameOf.get(id) || id)}</a>`).join('<span class="muted"> · </span>')}</td>${td(u.secs, mmss(u.secs / 60))}${td(u.pf)}${td(u.pa)}${td(pm, `${pm > 0 ? '+' : ''}${pm}`, pm > 0 ? 'pos' : pm < 0 ? 'neg' : '')}${td(P.toFixed(1), f1(P))}${n(o)}${n(d)}${o == null ? td(-999, '–') : td((o - d).toFixed(2), signed(o - d), o > d ? 'pos' : o < d ? 'neg' : '')}${fr(m.fgm2, m.fga2)}${fr(m.fgm3, m.fga3)}${fr(m.ftm, m.fta)}${n(efg)}${td(m.oreb)}${td(m.dreb)}${td(m.ast)}${td(m.tov)}${td(m.stl)}${td(m.blk)}${td(m.pf)}${fr(x.fgm3, x.fga3)}${td(x.tov)}${td(x.oreb)}</tr>`;
  }).join('')}</tbody></table></div>`;
};
function lineupBlock(g, stints, note) {
  const sizes = [5, 4, 3, 2], U = Object.fromEntries(sizes.map((k) => [k, gameUnits(g, stints, k)]));
  const name = { 5: 'Five-man lineups', 4: '4-man', 3: '3-man', 2: 'Pairs' };
  const mm = (secs) => `${Math.floor(secs / 60)}:${String(Math.round(secs % 60)).padStart(2, '0')}`;
  const nmL = (ids) => ids.map((id) => esc(nameOf.get(id) || id)).join(' · ');
  const sumSide = (side) => {
    const fives = U[5][side], pairs = U[2][side];
    const f2 = fives.filter((u) => u.secs >= 120), p5 = pairs.filter((u) => u.secs >= 300);
    const by = (list, dir) => list.slice().sort((x, y) => dir * ((y.pf - y.pa) - (x.pf - x.pa)) || y.secs - x.secs)[0];
    const rows = [['Most used five', fives[0]], ['Best five +/-', by(f2, 1)], ['Worst five +/-', by(f2, -1)], ['Best pair +/-', by(p5, 1)], ['Worst pair +/-', by(p5, -1)]];
    return rows.filter(([, u]) => u).map(([l, u]) => { const d = u.pf - u.pa; return `<tr><th scope="row">${l}</th><td>${nmL(u.ids)}</td><td class="num ${d > 0 ? 'pos' : d < 0 ? 'neg' : ''}"><strong>${d > 0 ? '+' : ''}${d}</strong></td><td class="num muted">${mm(u.secs)}</td></tr>`; }).join('');
  };
  const summary = `<div class="lu-sum">${[['H', g.home], ['A', g.away]].map(([k, S]) => `<div>${sideHead(S)}<table class="lu-sum-t"><tbody>${sumSide(k)}</tbody></table></div>`).join('')}</div><p class="muted small">Best and worst: fives with at least 2:00 together, pairs with at least 5:00.</p>`;
  return `<section class="card" id="lineups"><h2>Lineups</h2>${summary}<p class="muted">Every unit that played in this game, with the full stats while it was on the court. Click any column to sort.</p>
${note ? `<p class="note-warn">${note}</p>` : ''}
<div class="seg" role="group" aria-label="Lineup size">${sizes.map((k, i) => `<button type="button" data-size="${k}" aria-pressed="${i === 0}">${name[k]}</button>`).join('')}</div>
${sizes.map((k, i) => `<div class="unit-size" data-size="${k}"${i ? ' hidden' : ''}>${sideHead(g.home)}${unitTable(U[k].H)}${sideHead(g.away)}${unitTable(U[k].A)}</div>`).join('')}
</section>`;
}
const gameMvp = (g) => {
  const win = g.home.score > g.away.score ? g.home : g.away;
  const p = win.players.filter((x) => x.min > 0).sort((x, y) => y.pir - x.pir || y.pts - x.pts)[0];
  return p ? { p, s: win } : null;
};
// ---- Hapoel game report: one printable page per Hapoel game (EuroLeague and Winner League) ----
const HAP_GAME_CODE = (LEAGUE === 'el' || LEAGUE === 'il') ? (IS_EL ? (cfg.hapoelCode || 'HTA') : teams.find((t) => /hapoel/i.test(t.name) && /tel[ -]?aviv/i.test(t.name))?.code) : null;
const isHapGame = (g) => !!HAP_GAME_CODE && (g.home.code === HAP_GAME_CODE || g.away.code === HAP_GAME_CODE);
const hapReportHref = (code) => `game-${safe(code)}-hapoel.html`;
// how a team got its points in one game
function scoringBreakdown(g, side, plays) {
  const me = side === 'H' ? g.home : g.away, op = side === 'H' ? g.away : g.home, t = me.totals;
  const det = plays ? flowDetail(plays).pts[side] : null;
  const shotsG = ALLSHOTS.filter((x) => x.g === g.gameCode && x.team === me.code && x.made);
  const raw = rawShots.get(g.gameCode)?.filter((r) => r[0] === me.code && /M$/.test(r[2]));
  const fb = fbPoints(g, me.code);
  const ts = plays ? toSplit(plays, g)?.[side] ?? null : null;
  const paint = ALLSHOTS.some((x) => x.g === g.gameCode) ? shotsG.filter((x) => !x.is3 && (x.z === 'rim' || x.z === 'paint')).length * 2 : null;
  const starters = me.players.filter((p) => p.starter).reduce((s, p) => s + p.pts, 0);
  const fgm = t.fgm2 + t.fgm3;
  return { pts: me.score, two: 2 * t.fgm2, three: 3 * t.fgm3, ft: t.ftm, paint, fb, offTO: ts ? ts.live + ts.dead : det?.offTO ?? null, offLive: ts ? ts.live : null, offDead: ts ? ts.dead : null, afterSteal: det?.afterSteal ?? null, second: det?.second ?? null, bench: me.score - starters, starters, assisted: fgm ? 100 * t.ast / fgm : null, opp: op.code };
}
const teamGameMetrics = (g, side) => {
  const me = side === 'H' ? g.home : g.away, op = side === 'H' ? g.away : g.home, t = me.totals, o = op.totals;
  const poss = (x) => x.fga2 + x.fga3 - x.oreb + x.tov + 0.44 * x.fta, P = (poss(t) + poss(o)) / 2, fga = t.fga2 + t.fga3, ofga = o.fga2 + o.fga3;
  return { pts: me.score, opp: op.score, ppp: P ? me.score / P : 0, oppp: P ? op.score / P : 0, efg: fga ? 100 * (t.fgm2 + 1.5 * t.fgm3) / fga : 0, oefg: ofga ? 100 * (o.fgm2 + 1.5 * o.fgm3) / ofga : 0,
    p2: t.fga2 ? 100 * t.fgm2 / t.fga2 : 0, p3: t.fga3 ? 100 * t.fgm3 / t.fga3 : 0, fg3m: t.fgm3, fta: t.fta, ft: t.fta ? 100 * t.ftm / t.fta : 0, oreb: t.oreb, dreb: t.dreb, orebPct: 100 * t.oreb / ((t.oreb + o.dreb) || 1), drebPct: 100 * t.dreb / ((t.dreb + o.oreb) || 1),
    ast: t.ast, tov: t.tov, stl: t.stl, blk: t.blk, pf: t.pf, fd: t.fd ?? 0, oTov: o.tov, oFta: o.fta, o3m: o.fgm3, oReb: o.oreb + o.dreb };
};
/** Suggested keys to the game against a team: the stats that separate its wins from its losses most, with the line between them.
 *  Each key: { k, label, thr, dir: 'under'|'over' (for Hapoel's game), recA, recB, val(g) }. */
// [metric (from their side), label, decimals, the direction that is good for Hapoel]
const KEYDEF = [['ppp', 'their points per possession', 2, 'under'], ['efg', 'their eFG%', 1, 'under'], ['oefg', 'our eFG%', 1, 'over'], ['tov', 'their turnovers', 1, 'over'], ['oTov', 'our turnovers', 1, 'under'], ['orebPct', 'their offensive rebound %', 1, 'under'], ['drebPct', 'their defensive rebound %', 1, 'under'], ['fta', 'their free-throw attempts', 1, 'under'], ['oFta', 'our free-throw attempts', 1, 'over'], ['fg3m', 'their made threes', 1, 'under'], ['o3m', 'our made threes', 1, 'over'], ['p3', 'their 3P%', 1, 'under'], ['ast', 'their assists', 1, 'under']];
// ---- Rematch report: earlier meetings with Hapoel this season, and what has changed for both teams since ----
function rematchHtml(oc) {
  const me = HAP_GAME_CODE; if (!me || !oc) return '';
  const meet = sortedGames.filter((g) => (g.home.code === me && g.away.code === oc) || (g.away.code === me && g.home.code === oc));
  if (!meet.length) return '';
  const last = meet[meet.length - 1], ON = titleCase((last.home.code === oc ? last.home : last.away).name);
  const sideOf2 = (g, c) => (g.home.code === c ? g.home : g.away), efg = (t) => (t.fga2 + t.fga3 ? 100 * (t.fgm2 + 1.5 * t.fgm3) / (t.fga2 + t.fga3) : 0);
  const mRows = meet.map((g) => { const H = sideOf2(g, me), O = sideOf2(g, oc), top = (s) => s.players.filter((p) => p.min > 0).sort((a, b) => b.pts - a.pts).slice(0, 3).map((p) => `${esc(p.name)} ${p.pts}`).join(', ');
    return `<tr><td><a href="${gameHref(g.gameCode)}">${esc(fmtDate(g.date))}</a></td><td>${g.home.code === me ? 'home' : 'away'}</td><td class="num"><strong class="${H.score > O.score ? 'pos' : 'neg'}">${H.score > O.score ? 'W' : 'L'} ${H.score}–${O.score}</strong></td><td class="num">${efg(H.totals).toFixed(1)} / ${efg(O.totals).toFixed(1)}</td><td class="num">${H.totals.tov} / ${O.totals.tov}</td><td class="num">${H.totals.oreb} / ${O.totals.oreb}</td><td class="small">${top(O)}</td><td class="small">${top(H)}</td></tr>`; }).join('');
  const since = (c) => {
    const gs = sortedGames.filter((g) => (g.home.code === c || g.away.code === c) && g.date > last.date);
    const w = gs.filter((g) => sideOf2(g, c).score > (g.home.code === c ? g.away : g.home).score).length;
    const mg = gs.length ? gs.reduce((a, g) => { const s = sideOf2(g, c), o = g.home.code === c ? g.away : g.home; return a + s.score - o.score; }, 0) / gs.length : null;
    const inMeet = new Map(sideOf2(last, c).players.filter((p) => p.min > 0).map((p) => [p.id, p]));
    const after = new Map(); for (const g of gs) for (const p of sideOf2(g, c).players) if (p.min > 0) { const o = after.get(p.id) || { p, n: 0, min: 0, pts: 0 }; o.n++; o.min += p.min; o.pts += p.pts; after.set(p.id, o); }
    const recent = new Set(gs.slice(-3).flatMap((g) => sideOf2(g, c).players.filter((p) => p.min > 0).map((p) => p.id)));
    const added = [...after.values()].filter((o) => !inMeet.has(o.p.id) && o.min / o.n >= 8).sort((a, b) => b.min - a.min).map((o) => `${esc(o.p.name)} <span class="muted small">(${(o.min / o.n).toFixed(1)} min, ${(o.pts / o.n).toFixed(1)} pts in ${o.n})</span>`);
    const gone = gs.length >= 2 ? [...inMeet.values()].filter((p) => p.min >= 10 && !recent.has(p.id)).map((p) => `${esc(p.name)} <span class="muted small">(${Math.round(p.min)} min, ${p.pts} pts in the meeting)</span>`) : [];
    const up = [...after.values()].filter((o) => inMeet.has(o.p.id) && o.n >= 2).map((o) => ({ o, d: o.pts / o.n - inMeet.get(o.p.id).pts })).sort((a, b) => Math.abs(b.d) - Math.abs(a.d)).slice(0, 3);
    return { gs, w, mg, added, gone, up };
  };
  const block = (c, label) => { const s = since(c); return `<div><h3>${esc(label)} since then</h3><p>${s.gs.length ? `<strong>${s.w}–${s.gs.length - s.w}</strong> in ${s.gs.length} game${s.gs.length === 1 ? '' : 's'}, average margin <strong>${s.mg > 0 ? '+' : s.mg < 0 ? '−' : ''}${Math.abs(s.mg).toFixed(1)}</strong>.` : 'No games since.'}</p>
${s.gs.length ? `<ul class="small"><li><strong>Playing now, not in the meeting:</strong> ${s.added.join(', ') || 'nobody new'}</li><li><strong>Played in the meeting, not in the last 3 games:</strong> ${s.gone.join(', ') || 'nobody'}</li>${s.up.length ? `<li><strong>Scoring since vs in the meeting:</strong> ${s.up.map(({ o, d }) => `${esc(o.p.name)} ${(o.pts / o.n).toFixed(1)} (${d > 0 ? '+' : '−'}${Math.abs(d).toFixed(1)})`).join(', ')}</li>` : ''}</ul>` : ''}</div>`; };
  return `<section class="card" id="rematch"><h2>Rematch — what changed since we last played ${esc(ON)}</h2><div class="scroll"><table class="rtab"><thead><tr><th>Meeting</th><th></th><th class="num">Result</th><th class="num">eFG% us / them</th><th class="num">TOV us / them</th><th class="num">OREB us / them</th><th>Their top scorers</th><th>Ours</th></tr></thead><tbody>${mRows}</tbody></table></div>
<div class="split-2">${block(oc, ON)}${block(me, 'Hapoel')}</div><p class="muted small">From the box scores of this season’s ${esc(LEAGUE === 'il' ? 'Winner League' : 'EuroLeague')} games; injuries and staff marks are on the <a href="injuries.html">injury page</a>.</p></section>`;
}
function keysFor(code, excludeGame) {
  const gl = games.filter((g) => (g.home.code === code || g.away.code === code) && g.gameCode !== excludeGame);
  const rows = gl.map((g) => { const side = g.home.code === code ? 'H' : 'A'; const me = side === 'H' ? g.home : g.away, op = side === 'H' ? g.away : g.home; return { m: teamGameMetrics(g, side), w: me.score > op.score }; });
  const W = rows.filter((r) => r.w), L = rows.filter((r) => !r.w); if (W.length < 2 || L.length < 2) return [];
  const out = [];
  for (const [k, label, dp, good] of KEYDEF) {
    const a = W.map((r) => r.m[k]), b = L.map((r) => r.m[k]), mean = (v) => v.reduce((x, y) => x + y, 0) / v.length;
    const mw = mean(a), ml = mean(b), all = [...a, ...b], mu = mean(all), sd = Math.sqrt(all.reduce((x, y) => x + (y - mu) ** 2, 0) / all.length) || 1;
    const eff = (mw - ml) / sd, thr = (mw + ml) / 2;
    // their wins come with a higher value -> Hapoel wants it under the line, and vice versa
    const dir = mw > ml ? 'under' : 'over';
    if (dir !== good) continue; // the data points the wrong way for basketball sense (noise): not a key
    const above = rows.filter((r) => r.m[k] > thr), below = rows.filter((r) => r.m[k] <= thr), rec = (l) => `${l.filter((r) => r.w).length}–${l.filter((r) => !r.w).length}`;
    out.push({ k, label, dp, thr, dir, eff, recAbove: rec(above), recBelow: rec(below) });
  }
  return out.sort((x, y) => Math.abs(y.eff) - Math.abs(x.eff)).slice(0, 4);
}
const keyText = (x, oppName) => `${x.dir === 'under' ? 'Keep' : /^their/.test(x.label) ? 'Push' : 'Get'} ${x.label} ${x.dir === 'under' ? 'under' : 'over'} <strong>${x.thr.toFixed(x.dp)}</strong> <span class="muted small">(${esc(oppName)} is ${x.recAbove} when it is above, ${x.recBelow} when below)</span>`;
let HAP_SEASON = null;
function hapSeason() {
  if (HAP_SEASON) return HAP_SEASON;
  const list = games.filter(isHapGame).map((g) => { const side = g.home.code === HAP_GAME_CODE ? 'H' : 'A'; const raw = rawPbp.get(g.gameCode); const plays = raw ? playLog(g, raw).plays : null; return { g, side, m: teamGameMetrics(g, side), s: scoringBreakdown(g, side, plays), so: scoringBreakdown(g, side === 'H' ? 'A' : 'H', plays) }; });
  const avg = (f) => { const v = list.map(f).filter((x) => x != null && Number.isFinite(x)); const m = v.reduce((a, b) => a + b, 0) / (v.length || 1); const sd = Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / (v.length || 1)); return v.length ? { m, sd, n: v.length } : null; };
  HAP_SEASON = { list, avg };
  return HAP_SEASON;
}
const per4 = (plays) => Math.max(4, ...plays.map((p) => p[0]));
const zAggG = (L) => { const o = Object.fromEntries(ZONES.map(([k]) => [k, { a: 0, m: 0, pts: 0 }])); for (const s of L) { const k = groupOf(s.z); if (!o[k]) continue; o[k].a++; if (s.made) { o[k].m++; o[k].pts += s.is3 ? 3 : 2; } } return o; };
// Full box score table for one side (every stat), and the per-quarter version from the quarter box-score data.
const BOXH = ['MIN', 'PTS', '2P', '3P', 'FG', 'FG%', 'FT', 'OR', 'DR', 'REB', 'AST', 'STL', 'TOV', 'BLK', 'PF', 'FD', '+/-', 'PIR'];
const rboxCells = (x, mins) => { const fgm = x.fgm2 + x.fgm3, fga = x.fga2 + x.fga3; return [mins, `<strong>${x.pts}</strong>`, `${x.fgm2}/${x.fga2}`, `${x.fgm3}/${x.fga3}`, `${fgm}/${fga}`, fga ? Math.round(100 * fgm / fga) + '%' : '–', `${x.ftm}/${x.fta}`, x.oreb, x.dreb, x.oreb + x.dreb, x.ast, x.stl, x.tov, x.blk, x.pf, x.fd, x.pm == null ? '' : (x.pm > 0 ? '+' : '') + x.pm, x.pir]; };
const mmssB = (m) => { const s = Math.round(m * 60); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
function fullBoxTable(sideObj, title) {
  const P = sideObj.players.filter((p) => p.min > 0).sort((a, b) => (b.starter - a.starter) || b.min - a.min), dnp = sideObj.players.filter((p) => !(p.min > 0));
  const t = { ...sideObj.totals, pm: null };
  return `<h3>${esc(title)}</h3><div class="scroll"><table class="rtab boxfull"><thead><tr><th>Player</th>${BOXH.map((h) => `<th class="num">${h}</th>`).join('')}</tr></thead><tbody>
${P.map((p) => `<tr><td>${p.starter ? '● ' : ''}${esc(p.name)}</td>${rboxCells(p, mmssB(p.min)).map((c) => `<td class="num">${c}</td>`).join('')}</tr>`).join('')}
</tbody><tfoot><tr><th>Team</th>${rboxCells(t, Math.round(sideObj.teamMinutes || 200)).map((c) => `<td class="num">${c}</td>`).join('')}</tr></tfoot></table></div>${dnp.length ? `<p class="muted small">Did not play: ${dnp.map((p) => esc(p.name)).join(', ')}.</p>` : ''}`;
}
function quarterBoxHtml(qbJson, mySide) {
  if (!qbJson) return '';
  const D = JSON.parse(qbJson), X = Object.fromEntries(D.k.map((k, i) => [k, i]));
  const lab = (q) => (q <= 4 ? 'Q' + q : D.periods > 5 ? 'OT' + (q - 4) : 'OT');
  const lineOf = (a) => { const v = (k) => a[X[k]]; const fga = v('fga2') + v('fga3'), fgm = v('fgm2') + v('fgm3'), reb = v('oreb') + v('dreb');
    const pir = v('pts') + reb + v('ast') + v('stl') + v('blk') + v('fd') - (fga - fgm) - (v('fta') - v('ftm')) - v('tov') - v('blka') - v('fl');
    return { pts: v('pts'), fgm2: v('fgm2'), fga2: v('fga2'), fgm3: v('fgm3'), fga3: v('fga3'), ftm: v('ftm'), fta: v('fta'), oreb: v('oreb'), dreb: v('dreb'), ast: v('ast'), stl: v('stl'), tov: v('tov'), blk: v('blk'), pf: v('fl'), fd: v('fd'), pm: v('pm'), pir, secs: v('secs') }; };
  const mm = (s) => `${Math.floor(Math.round(s) / 60)}:${String(Math.round(s) % 60).padStart(2, '0')}`;
  const table = (side, q) => {
    const rows = D.players.filter((p) => p[2] === side).map((p) => ({ p, a: D.box[p[0]]?.[q] })).filter((r) => r.a && (r.a[X.secs] > 0 || r.a.some((v) => v))).map((r) => ({ ...r, l: lineOf(r.a) })).sort((x, y) => y.l.secs - x.l.secs);
    const t = D.team[side]?.[q]; const tl = t ? lineOf(t) : null;
    return `<h4>${esc(D[side][1])} — ${lab(q)}</h4><div class="scroll"><table class="rtab boxfull qbx"><thead><tr><th>Player</th>${BOXH.map((h) => `<th class="num">${h}</th>`).join('')}</tr></thead><tbody>
${rows.map(({ p, l }) => `<tr><td>${esc(p[1])}</td>${rboxCells(l, mm(l.secs)).map((c) => `<td class="num">${c}</td>`).join('')}</tr>`).join('')}</tbody>${tl ? `<tfoot><tr><th>Team</th>${rboxCells({ ...tl, pm: tl.pm }, mm(tl.secs * 5)).map((c) => `<td class="num">${c}</td>`).join('')}</tr></tfoot>` : ''}</table></div>`;
  };
  const o = mySide === 'H' ? 'A' : 'H';
  return Array.from({ length: D.periods }, (_, i) => i + 1).map((q) => `<div class="qbx-q"><h3>${lab(q)}</h3>${table(mySide, q)}${table(o, q)}</div>`).join('') +
    `<p class="muted small">From the official play-by-play; every player's quarters add up to his line in the final box score${D.ok ? '' : ' (small differences remain in this game)'}. Team minutes = the quarter's clock time × 5 players.</p>`;
}
function recordNotesHtml(g, me, op) {
  const tn = teamNotes(g, me.code, games), pn = playerNotes(g, me.code, games), on = playerNotes(g, op.code, games).filter((x) => x.good && x.w >= 3).slice(0, 5);
  const li = (L) => L.map((x) => `<li>${x.name ? `<strong>${esc(x.name)}</strong>: ` : ''}${esc(x.text)}</li>`).join('');
  const gt = tn.filter((x) => x.good), bt = tn.filter((x) => !x.good), gp = pn.filter((x) => x.good), bp = pn.filter((x) => !x.good);
  if (!tn.length && !pn.length && !on.length) return '<p class="muted">Nothing in this game ranked among the top 3 or bottom 3 of the season.</p>';
  return `<div class="r-two"><div><h3 class="pos">Team — among our best this season</h3>${gt.length ? `<ul class="ud">${li(gt)}</ul>` : '<p class="muted">Nothing in our top 3.</p>'}
<h3 class="neg">Team — among our worst this season</h3>${bt.length ? `<ul class="ud">${li(bt)}</ul>` : '<p class="muted">Nothing in our bottom 3.</p>'}</div>
<div><h3 class="pos">Players — highs</h3>${gp.length ? `<ul class="ud">${li(gp)}</ul>` : '<p class="muted">No season highs.</p>'}
${bp.length ? `<h3 class="neg">Players — lows</h3><ul class="ud">${li(bp)}</ul>` : ''}
${on.length ? `<h3>${esc(op.tv)} players — highs against us</h3><ul class="ud">${li(on)}</ul>` : ''}</div></div>
<p class="muted small">Ranked against every game this season in this competition up to and including this one: our games for the team lines, every game of the player for "his season high", every player-game of our team for "team", and every team or player in the league for "in the league". Lows are shown for regulars only (5+ games, 15+ minutes a game).</p>`;
}
function hapoelGameReport(g, { log, stints, qbJson }) {
  const side = g.home.code === HAP_GAME_CODE ? 'H' : 'A', me = side === 'H' ? g.home : g.away, op = side === 'H' ? g.away : g.home;
  const won = me.score > op.score, S = hapSeason(), plays = log?.plays || null;
  const sc = scoringBreakdown(g, side, plays), sco = scoringBreakdown(g, side === 'H' ? 'A' : 'H', plays);
  const M = teamGameMetrics(g, side), opT = titleCase(op.name);
  const f1x = (v) => (v == null || !Number.isFinite(v) ? '–' : v.toFixed(1)), sgn = (v) => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(1);
  // 1. How the points came
  const rowsS = [['2-pointers', 'two'], ['3-pointers', 'three'], ['Free throws', 'ft'], ['In the paint', 'paint'], ['Fast break', 'fb'], ['Off turnovers', 'offTO'], ['· off live-ball turnovers (steals)', 'offLive'], ['· off dead-ball turnovers', 'offDead'], ['Second chance', 'second'], ['Starters', 'starters'], ['Bench', 'bench']];
  const scoreTable = `<table class="rtab"><thead><tr><th>Points</th><th class="num">Hapoel</th><th class="num muted">Hapoel avg</th><th class="num">${esc(op.tv)}</th><th class="num muted">Allowed avg</th></tr></thead><tbody>
${rowsS.filter(([, k]) => sc[k] != null).map(([l, k]) => { const a = S.avg((x) => x.s[k]), b = S.avg((x) => x.so[k]); const cls = (v, av, good) => (av && Math.abs(v - av.m) >= Math.max(3, 0.75 * av.sd) ? ((v > av.m) === good ? 'pos' : 'neg') : ''); return `<tr><td>${l}</td><td class="num ${cls(sc[k], a, true)}"><strong>${sc[k]}</strong></td><td class="num muted">${a ? f1x(a.m) : '–'}</td><td class="num ${cls(sco[k], b, false)}"><strong>${sco[k]}</strong></td><td class="num muted">${b ? f1x(b.m) : '–'}</td></tr>`; }).join('')}
<tr><td>Assisted baskets</td><td class="num">${f1x(sc.assisted)}%</td><td class="num muted">${f1x(S.avg((x) => x.s.assisted)?.m)}%</td><td class="num">${f1x(sco.assisted)}%</td><td class="num muted">${f1x(S.avg((x) => x.so.assisted)?.m)}%</td></tr>
</tbody></table><p class="muted small">Green / red: clearly better / worse than Hapoel's average this season in this competition (${S.list.length} games). Points off turnovers count the one possession after each turnover: live ball = stolen, dead ball = out of bounds, offensive foul, travel, shot clock and other stoppages. Paint and fast-break points come from the official shot data${sc.paint == null ? ' (paint not available in this league)' : ''}.</p>`;
  // 2. Lineups
  let lineups = '<p class="muted">Lineups are not available for this game (the play-by-play does not match the box score).</p>';
  if (stints) {
    const U5 = gameUnits(g, stints, 5)[side], U2 = gameUnits(g, stints, 2)[side];
    const mm = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
    const nmL = (ids) => ids.map((id) => esc(nameOf.get(id) || id)).join(' · ');
    const rt = (u) => { const P = (u.poss + u.oposs) / 2; return P ? [100 * u.pf / P, 100 * u.pa / P] : [null, null]; };
    const unitRows = (list) => list.map((u) => { const d = u.pf - u.pa, [o, dd] = rt(u); return `<tr><td class="small">${nmL(u.ids)}</td><td class="num">${mm(u.secs)}</td><td class="num">${u.pf}–${u.pa}</td><td class="num ${d > 0 ? 'pos' : d < 0 ? 'neg' : ''}"><strong>${d > 0 ? '+' : ''}${d}</strong></td><td class="num">${f1x(o)}</td><td class="num">${f1x(dd)}</td></tr>`; }).join('');
    const pairs = U2.filter((u) => u.secs >= 300).sort((a, b) => (b.pf - b.pa) - (a.pf - a.pa));
    const startIds = me.players.filter((p) => p.starter).map((p) => p.id).sort().join(',');
    const start = U5.find((u) => u.ids.slice().sort().join(',') === startIds);
    lineups = `${start ? `<p><strong>Starting five:</strong> ${nmL(start.ids)} — ${mm(start.secs)} together, ${start.pf}–${start.pa} (${start.pf - start.pa > 0 ? '+' : ''}${start.pf - start.pa}).</p>` : ''}
<table class="rtab"><thead><tr><th>Five-man lineup</th><th class="num">MIN</th><th class="num">Score</th><th class="num">+/-</th><th class="num">ORtg</th><th class="num">DRtg</th></tr></thead><tbody>${unitRows(U5.slice(0, 10))}</tbody></table>
${pairs.length ? `<div class="r-two"><div><h3>Best pairs</h3><table class="rtab"><tbody>${pairs.slice(0, 4).map((u) => `<tr><td class="small">${nmL(u.ids)}</td><td class="num">${mm(u.secs)}</td><td class="num pos">${u.pf - u.pa > 0 ? '+' : ''}${u.pf - u.pa}</td></tr>`).join('')}</tbody></table></div><div><h3>Worst pairs</h3><table class="rtab"><tbody>${pairs.slice(-4).reverse().map((u) => `<tr><td class="small">${nmL(u.ids)}</td><td class="num">${mm(u.secs)}</td><td class="num neg">${u.pf - u.pa > 0 ? '+' : ''}${u.pf - u.pa}</td></tr>`).join('')}</tbody></table></div></div>` : ''}
<p class="muted small">10 most used five-man lineups. ORtg / DRtg = points scored / allowed per 100 possessions while that five was on the court. Pairs: at least 5:00 together.</p>`;
  }
  // 3. Quarter by quarter (from the play-by-play)
  let quarters = '';
  if (plays) {
    const nP = Math.max(4, ...plays.map((p) => p[0]));
    const Z = () => ({ pts: 0, fgm2: 0, fga2: 0, fgm3: 0, fga3: 0, ftm: 0, fta: 0, oreb: 0, dreb: 0, ast: 0, tov: 0, stl: 0, pf: 0 });
    const Q = Array.from({ length: nP }, () => ({ H: Z(), A: Z(), sc: new Map() }));
    const MAP = { '2FGM': ['fgm2', 'fga2'], '2FGA': ['fga2'], '3FGM': ['fgm3', 'fga3'], '3FGA': ['fga3'], FTM: ['ftm', 'fta'], FTA: ['fta'], O: ['oreb'], D: ['dreb'], AS: ['ast'], TO: ['tov'], ST: ['stl'], CM: ['pf'], OF: ['pf'] };
    for (const [per, , s2, pid, type] of plays) { if (s2 !== 'H' && s2 !== 'A') continue; const q = Q[per - 1]; if (!q) continue; for (const k of MAP[type] || []) q[s2][k]++; const p = type === '2FGM' ? 2 : type === '3FGM' ? 3 : type === 'FTM' ? 1 : 0; if (p) { q[s2].pts += p; if (s2 === side && pid) q.sc.set(pid, (q.sc.get(pid) || 0) + p); } }
    const o = side === 'H' ? 'A' : 'H';
    const BP = flowDetail(plays).byPeriod, zz = { offTO: 0, second: 0 };
    const qd = Q.map((q, i) => { const fd = BP[i + 1] || { H: zz, A: zz }; return { ...q, offTO: fd[side].offTO, oOffTO: fd[o].offTO, second: fd[side].second, oSecond: fd[o].second }; });
    const lbl = (i) => (i < 4 ? 'Q' + (i + 1) : 'OT' + (nP > 5 ? i - 3 : ''));
    const r = (label, f, good = 1) => `<tr><td>${label}</td>${qd.map((q) => { const [a, b, txt] = f(q); const c = a === b || good === 0 ? '' : (good * (a - b) > 0 ? 'pos' : 'neg'); return `<td class="num ${c}">${txt ?? `${a}–${b}`}</td>`; }).join('')}</tr>`;
    const pc = (m, a) => (a ? Math.round(100 * m / a) + '%' : '–');
    quarters = `<table class="rtab qtab"><thead><tr><th>Hapoel – ${esc(op.tv)}</th>${qd.map((_, i) => `<th class="num">${lbl(i)}</th>`).join('')}</tr></thead><tbody>
${r('Score', (q) => [q[side].pts, q[o].pts, `<strong>${q[side].pts}–${q[o].pts}</strong>`])}
${r('Margin', (q) => [q[side].pts - q[o].pts, 0, `${q[side].pts - q[o].pts > 0 ? '+' : ''}${q[side].pts - q[o].pts}`])}
${r('2-pointers', (q) => [q[side].fga2 ? q[side].fgm2 / q[side].fga2 : 0, q[o].fga2 ? q[o].fgm2 / q[o].fga2 : 0, `${q[side].fgm2}/${q[side].fga2} · ${q[o].fgm2}/${q[o].fga2}`])}
${r('3-pointers', (q) => [q[side].fga3 ? q[side].fgm3 / q[side].fga3 : 0, q[o].fga3 ? q[o].fgm3 / q[o].fga3 : 0, `${q[side].fgm3}/${q[side].fga3} · ${q[o].fgm3}/${q[o].fga3}`])}
${r('Free throws', (q) => [q[side].ftm, q[o].ftm, `${q[side].ftm}/${q[side].fta} · ${q[o].ftm}/${q[o].fta}`])}
${r('Rebounds (off.)', (q) => [q[side].oreb + q[side].dreb, q[o].oreb + q[o].dreb, `${q[side].oreb + q[side].dreb} (${q[side].oreb}) · ${q[o].oreb + q[o].dreb} (${q[o].oreb})`])}
${r('Assists', (q) => [q[side].ast, q[o].ast])}${r('Turnovers', (q) => [q[side].tov, q[o].tov], -1)}${r('Fouls', (q) => [q[side].pf, q[o].pf], -1)}
${r('Points off turnovers', (q) => [q.offTO, q.oOffTO])}${r('Second-chance points', (q) => [q.second, q.oSecond])}
<tr><td>Hapoel top scorer</td>${qd.map((q) => { const t = [...q.sc.entries()].sort((a, b) => b[1] - a[1])[0]; return `<td class="num small">${t ? `${esc(nameOf.get(t[0]) || '')} ${t[1]}` : '–'}</td>`; }).join('')}</tr>
</tbody></table><p class="muted small">Hapoel first, ${esc(op.tv)} second. Green: Hapoel better in that quarter.</p>
${(() => { const best = qd.map((q, i) => [i, q[side].pts - q[o].pts]).sort((a, b) => b[1] - a[1]); return `<p><strong>Best quarter:</strong> ${lbl(best[0][0])} (${best[0][1] > 0 ? '+' : ''}${best[0][1]}). <strong>Worst quarter:</strong> ${lbl(best[best.length - 1][0])} (${best[best.length - 1][1] > 0 ? '+' : ''}${best[best.length - 1][1]}).</p>`; })()}`;
  }
  // 4. Ups and downs: players against their season, team against its season and the opponent
  const seasonOf = new Map(players.filter((p) => p.team === me.code).map((p) => [p.id, p]));
  const ups = [], downs = [];
  const tsOf = (p) => { const a = p.fga2 + p.fga3 + 0.44 * p.fta; return a ? 100 * p.pts / (2 * a) : null; };
  const lines = me.players.filter((p) => p.min > 0).map((p) => {
    const s = seasonOf.get(p.id), ts = tsOf(p), fga = p.fga2 + p.fga3;
    const out = { p, s, ts, notes: [] };
    if (s && s.gp >= 3) {
      const dPir = p.pir - s.pirpg, dPts = p.pts - s.ppg;
      if (p.min >= 8 && (dPir >= Math.max(6, 0.6 * Math.abs(s.pirpg)) || dPts >= 8)) ups.push([dPir + dPts / 2, `<strong>${esc(p.name)}</strong>: ${p.pts} pts${fga ? ` on ${p.fgm2 + p.fgm3}/${fga}` : ''}${ts != null && fga >= 5 ? ` (TS ${ts.toFixed(0)}%)` : ''}, ${p.reb} reb, ${p.ast} ast, PIR ${p.pir} — <span class="pos">${sgn(dPir)} PIR, ${sgn(dPts)} pts vs his average</span>.`]);
      if (p.min >= 10 && s.pirpg >= 4 && dPir <= -Math.max(6, 0.6 * s.pirpg)) downs.push([-dPir, `<strong>${esc(p.name)}</strong>: PIR ${p.pir} in ${Math.round(p.min)} min — <span class="neg">${sgn(dPir)} vs his average ${s.pirpg.toFixed(1)}</span>${fga ? ` (${p.fgm2 + p.fgm3}/${fga} FG)` : ''}.`]);
    }
    if (fga >= 7 && ts != null && ts < 42) downs.push([8, `<strong>${esc(p.name)}</strong>: inefficient shooting — ${p.fgm2 + p.fgm3}/${fga} FG, ${p.fgm3}/${p.fga3} 3P (TS ${ts.toFixed(0)}%).`]);
    if (p.tov >= 4) downs.push([p.tov + 2, `<strong>${esc(p.name)}</strong>: ${p.tov} turnovers.`]);
    if (p.pf >= 4 && p.min < 22) downs.push([5, `<strong>${esc(p.name)}</strong>: foul trouble — ${p.pf} fouls in ${Math.round(p.min)} min.`]);
    if (p.min >= 10 && p.pm <= -12) downs.push([-p.pm / 2, `<strong>${esc(p.name)}</strong>: ${p.pm} while on the court.`]);
    if (p.min >= 10 && p.pm >= 12) ups.push([p.pm / 2, `<strong>${esc(p.name)}</strong>: +${p.pm} while on the court.`]);
    if (fga >= 6 && ts != null && ts >= 70) ups.push([7, `<strong>${esc(p.name)}</strong>: efficient — ${p.pts} pts on ${fga} shots (TS ${ts.toFixed(0)}%).`]);
    return out;
  });
  // team: this game against Hapoel's season (z-score) and against the opponent
  const TK = [['Points per possession', 'ppp', 1, 2], ['Effective FG%', 'efg', 1, 1], ['3-pointers made', 'fg3m', 1, 0], ['3P%', 'p3', 1, 1], ['2P%', 'p2', 1, 1], ['Free-throw attempts', 'fta', 1, 0], ['Offensive rebound %', 'orebPct', 1, 1], ['Defensive rebound %', 'drebPct', 1, 1], ['Assists', 'ast', 1, 0], ['Turnovers', 'tov', -1, 0], ['Steals', 'stl', 1, 0], ['Opponent points per possession', 'oppp', -1, 2], ['Opponent eFG%', 'oefg', -1, 1], ['Opponent 3-pointers made', 'o3m', -1, 0], ['Opponent free-throw attempts', 'oFta', -1, 0], ['Forced turnovers', 'oTov', 1, 0]];
  for (const [label, k, good, dp] of TK) {
    const a = S.avg((x) => x.m[k]); if (!a || a.n < 3 || !a.sd) continue;
    const z = (M[k] - a.m) / a.sd;
    if (Math.abs(z) < 1) continue;
    const txt = `<strong>${label}</strong>: ${M[k].toFixed(dp)} — season average ${a.m.toFixed(dp)}.`;
    (good * z > 0 ? ups : downs).push([Math.abs(z) * 5, txt]);
  }
  const gaps = [['Rebounds', M.oreb + M.dreb, M.oReb, 8], ['Turnovers', M.tov, M.oTov, 5, true], ['Free-throw attempts', M.fta, M.oFta, 8], ['3-pointers made', M.fg3m, M.o3m, 4]];
  if (sc.offTO != null) gaps.push(['Points off turnovers', sc.offTO, sco.offTO, 8], ['Second-chance points', sc.second, sco.second, 8]);
  if (sc.fb != null) gaps.push(['Fast-break points', sc.fb, sco.fb, 6]);
  if (sc.paint != null) gaps.push(['Points in the paint', sc.paint, sco.paint, 10]);
  for (const [label, a, b, lim, low] of gaps) { const d = low ? b - a : a - b; if (Math.abs(d) < lim) continue; (d > 0 ? ups : downs).push([Math.abs(d) / lim * 6, `<strong>${label}</strong>: Hapoel ${a} – ${b} ${esc(op.tv)}.`]); }
  const li = (arr) => { const seen = new Set(); return arr.sort((a, b) => b[0] - a[0]).filter(([, t]) => { const k = t.match(/<strong>([^<]*)<\/strong>: (?!\d)/)?.[1] + '|' + /season average/.test(t); const lab = t.match(/^<strong>([^<]*)<\/strong>/)?.[1]; if (!/vs his|while on|turnovers\.|foul trouble|inefficient|efficient/.test(t) && seen.has(lab)) return false; seen.add(lab); return true; }).slice(0, 9).map(([, t]) => `<li>${t}</li>`).join('') || '<li class="muted">Nothing stood out.</li>'; };
  // player lines against their averages
  const plTable = `<table class="rtab"><thead><tr><th>Player</th><th class="num">MIN</th><th class="num">PTS</th><th class="num">FG</th><th class="num">3P</th><th class="num">FT</th><th class="num">REB</th><th class="num">AST</th><th class="num">TOV</th><th class="num">PF</th><th class="num">+/-</th><th class="num">PIR</th><th class="num muted">avg PIR</th><th class="num">vs avg</th></tr></thead><tbody>
${lines.sort((a, b) => b.p.min - a.p.min).map(({ p, s }) => { const d = s ? p.pir - s.pirpg : null; return `<tr><td>${p.starter ? '● ' : ''}${esc(p.name)}</td><td class="num">${Math.round(p.min)}</td><td class="num"><strong>${p.pts}</strong></td><td class="num">${p.fgm2 + p.fgm3}/${p.fga2 + p.fga3}</td><td class="num">${p.fgm3}/${p.fga3}</td><td class="num">${p.ftm}/${p.fta}</td><td class="num">${p.reb}</td><td class="num">${p.ast}</td><td class="num">${p.tov}</td><td class="num">${p.pf}</td><td class="num ${p.pm > 0 ? 'pos' : p.pm < 0 ? 'neg' : ''}">${p.pm > 0 ? '+' : ''}${p.pm}</td><td class="num"><strong>${p.pir}</strong></td><td class="num muted">${s ? s.pirpg.toFixed(1) : '–'}</td><td class="num ${d == null ? '' : d >= 3 ? 'pos' : d <= -3 ? 'neg' : ''}">${d == null ? '–' : sgn(d)}</td></tr>`; }).join('')}
</tbody></table>`;
  // ---- extended report sections ----
  const EXT = [];
  {
    const o = side === 'H' ? 'A' : 'H', pst = periodStintsOf.get(g.gameCode), nmX = (id) => esc(nameOf.get(id) || log?.names?.[id] || id || '');
    const clk = (p0, c) => `${p0 <= 4 ? 'Q' + p0 : 'OT' + (p0 > 5 ? p0 - 4 : '')} ${c}`;
    const mg = (hs, as) => (side === 'H' ? hs - as : as - hs), sg0 = (v) => (v > 0 ? '+' + v : v < 0 ? '−' + Math.abs(v) : '0');
    const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
    // A. game flow
    if (plays) {
      const F = flowStats(plays), per = Math.max(4, ...plays.map((p) => p[0])), end = periodStart(per) + periodLen(per);
      let us = 0, them = 0, tie = 0; for (let i = 0; i < F.line.length; i++) { const [t, m] = F.line[i], t2 = i + 1 < F.line.length ? F.line[i + 1][0] : end; const d = Math.max(0, t2 - t), mm = side === 'H' ? m : -m; if (mm > 0) us += d; else if (mm < 0) them += d; else tie += d; }
      const bl = F.maxLead[side], ol = F.maxLead[o];
      EXT.push(['Game flow', `<div class="r-tiles"><div><b>${F.leadChanges}</b><span>lead changes</span></div><div><b>${F.ties}</b><span>ties</span></div><div><b>+${bl}</b><span>our biggest lead</span></div><div><b>+${ol}</b><span>their biggest lead</span></div><div><b>${mmss(us)}</b><span>we led</span></div><div><b>${mmss(them)}</b><span>they led</span></div><div><b>${F.bestRun[side]}–0</b><span>our best run</span></div><div><b>${F.bestRun[o]}–0</b><span>their best run</span></div></div>
${flowSvg(F.line, per, g.home.tv, g.away.tv)}<p class="muted small">Score margin after every basket: red = ${esc(g.home.tv)} ahead, dark = ${esc(g.away.tv)} ahead. Tied for ${mmss(tie)}.</p>`]);
    }
    { const best = me.players.filter((p) => p.min > 0).sort((a, b) => b.pir - a.pir || (b.pm ?? 0) - (a.pm ?? 0) || b.pts - a.pts)[0];
      if (best) EXT.unshift(['Player of the game', `<p class="potg-one"><span>★</span> <strong>${esc(best.name)}</strong> — ${best.pts} pts, ${best.reb} reb, ${best.ast} ast, PIR <strong>${best.pir}</strong>${best.pm != null ? `, ${best.pm > 0 ? '+' : ''}${best.pm} on the court` : ''}. <a href="team-${safe(me.code)}-potg.html">Season race →</a></p>`]); }
    // B. runs
    if (plays && pst) {
      const R = runsOf(plays, pst, 8).sort((a, b) => a.t0 - b.t0);
      if (R.length) EXT.push(['Scoring runs (8–0 or more)', `<table class="rtab"><thead><tr><th>When</th><th>Run</th><th class="num">Score before</th><th>Timeout during the run</th><th>Ended by</th></tr></thead><tbody>${R.map((r) => { const ours = r.side === side; return `<tr><td>${clk(r.period, r.clock0)} → ${(() => { const e = plays.find((q) => q[7] === r.t1); return e && e[0] !== r.period ? clk(e[0], r.clock1) : r.clock1; })()}</td><td class="${ours ? 'pos' : 'neg'}"><strong>${ours ? 'Hapoel' : esc(op.tv)} ${r.pts}–0</strong></td><td class="num">${side === 'H' ? r.scoreBefore[0] + '–' + r.scoreBefore[1] : r.scoreBefore[1] + '–' + r.scoreBefore[0]}</td><td>${r.timeoutBy ? (r.timeoutBy === side ? 'Hapoel' : esc(op.tv)) : '<span class="muted">none</span>'}</td><td class="small">${r.stopper ? `${nmX(r.stopper)} (${esc(PLAY_LABEL[r.stopType] || r.stopType)})` : '<span class="muted">end of game</span>'}</td></tr>`; }).join('')}</tbody></table><p class="muted small">Score before = Hapoel first. Our turnovers and missed shots during their runs: ${R.filter((r) => r.side !== side).map((r) => `${r.pts}–0: ${r.oppTov} turnover${r.oppTov === 1 ? '' : 's'}, ${r.oppMiss} missed shot${r.oppMiss === 1 ? '' : 's'} (${r.oppMiss3} from three)`).join(' · ') || 'no runs against us'}.</p>`]);
    }
    // C. four factors
    const ff = (gg, sd) => { const a = sd === 'H' ? gg.home.totals : gg.away.totals, b = sd === 'H' ? gg.away.totals : gg.home.totals, fga = a.fga2 + a.fga3, poss = (x) => x.fga2 + x.fga3 - x.oreb + x.tov + 0.44 * x.fta, P = (poss(a) + poss(b)) / 2;
      return { efg: fga ? 100 * (a.fgm2 + 1.5 * a.fgm3) / fga : 0, tov: P ? 100 * a.tov / P : 0, oreb: 100 * a.oreb / ((a.oreb + b.dreb) || 1), ftr: fga ? 100 * a.ftm / fga : 0, pace: P }; };
    const A4 = ff(g, side), B4 = ff(g, o), avU = (k) => S.avg((x) => ff(x.g, x.side)[k]), avT = (k) => S.avg((x) => ff(x.g, x.side === 'H' ? 'A' : 'H')[k]);
    const F4 = [['Effective FG%', 'efg', 1], ['Turnovers per 100 possessions', 'tov', -1], ['Offensive rebound %', 'oreb', 1], ['Free throws made per 100 shots', 'ftr', 1]];
    EXT.push(['The four factors', `<table class="rtab"><thead><tr><th>Factor</th><th class="num">Hapoel</th><th class="num muted">Hapoel avg</th><th class="num">${esc(op.tv)}</th><th class="num muted">Allowed avg</th><th>Edge</th></tr></thead><tbody>${F4.map(([l, k, good]) => { const a = A4[k], b = B4[k], ua = avU(k), ta = avT(k), edge = good * (a - b); return `<tr><td>${l}</td><td class="num"><strong>${a.toFixed(1)}</strong></td><td class="num muted">${ua ? ua.m.toFixed(1) : '–'}</td><td class="num"><strong>${b.toFixed(1)}</strong></td><td class="num muted">${ta ? ta.m.toFixed(1) : '–'}</td><td class="${edge > 0 ? 'pos' : edge < 0 ? 'neg' : ''}">${Math.abs(a - b) < 0.05 ? 'even' : edge > 0 ? 'Hapoel' : esc(op.tv)}</td></tr>`; }).join('')}
<tr><td>Possessions</td><td class="num" colspan="2">${A4.pace.toFixed(1)}</td><td class="num muted" colspan="3">Hapoel average ${(avU('pace')?.m ?? 0).toFixed(1)}</td></tr></tbody></table><p class="muted small">The four things that decide most games: shooting, turnovers, offensive rebounds, free throws. Hapoel avg = our average this season in this competition; allowed avg = what our opponents average against us.</p>`]);
    // In 3 lines — the morning-after summary (first section of the report)
    {
      const won = me.score > op.score, perPts = [0, 0, 0, 0, 0, 0, 0, 0].map(() => [0, 0]);
      if (plays) for (const p of plays) { const v = p[4] === '2FGM' ? 2 : p[4] === '3FGM' ? 3 : p[4] === 'FTM' ? 1 : 0; if (!v || p[0] > 8) continue; perPts[p[0] - 1][p[2] === side ? 0 : 1] += v; }
      const qs = perPts.map((x, i) => ({ q: i + 1, d: x[0] - x[1], n: x[0] + x[1] })).filter((x) => x.n);
      const turn = qs.length ? qs.slice().sort((a, b) => (won ? b.d - a.d : a.d - b.d))[0] : null;
      const best = me.players.filter((p) => p.min > 0).sort((a, b) => b.pir - a.pir)[0];
      const UNIT = { efg: '%', tov: ' per 100', oreb: '%', ftr: ' per 100 shots' }, NAME = { efg: 'shooting (effective FG%)', tov: 'turnovers', oreb: 'offensive rebounds', ftr: 'free throws' };
      const edges = F4.map(([, k, good]) => ({ k, e: good * (A4[k] - B4[k]) / (k === 'efg' ? 5 : k === 'tov' ? 4 : k === 'oreb' ? 8 : 6) })).sort((a, b) => (won ? b.e - a.e : a.e - b.e));
      const why = edges[0], vsAvg = F4.map(([, k, good]) => { const ua = avU(k); return { k, d: ua ? good * (A4[k] - ua.m) : 0, avg: ua?.m }; }).sort((a, b) => a.d - b.d)[0];
      const qn = (q) => (q <= 4 ? 'Q' + q : 'OT' + (q - 4));
      const L1 = `<strong>${won ? 'Won' : 'Lost'} ${me.score}–${op.score}</strong> ${side === 'H' ? 'vs' : 'at'} ${esc(op.tv)}${turn ? ` — the game turned in <strong>${qn(turn.q)}</strong> (${turn.d > 0 ? 'we won it' : 'we lost it'} by ${Math.abs(turn.d)})` : ''}${best ? `; best: <strong>${esc(best.name)}</strong> (${best.pts} pts, PIR ${best.pir})` : ''}.`;
      const L2 = why ? `<strong>Why:</strong> ${NAME[why.k]} — ${A4[why.k].toFixed(1)}${UNIT[why.k]} for us, ${B4[why.k].toFixed(1)}${UNIT[why.k]} for them.` : '';
      const L3 = vsAvg && vsAvg.d < 0 && vsAvg.avg != null ? `<strong>Fix:</strong> ${NAME[vsAvg.k]} — ${A4[vsAvg.k].toFixed(1)}${UNIT[vsAvg.k]} against our usual ${vsAvg.avg.toFixed(1)}.` : '<strong>Fix:</strong> nothing fell clearly below our season level.';
      EXT.unshift(['In 3 lines', `<ol class="three-lines"><li>${L1}</li><li>${L2}</li><li>${L3}</li></ol>`]);
    }
    // D. starters vs bench
    const sb = (T) => { const z = (L) => ({ n: L.length, min: L.reduce((a, p) => a + p.min, 0), pts: L.reduce((a, p) => a + p.pts, 0), reb: L.reduce((a, p) => a + p.reb, 0), ast: L.reduce((a, p) => a + p.ast, 0), pir: L.reduce((a, p) => a + p.pir, 0) }); const P = T.players.filter((p) => p.min > 0); return [z(P.filter((p) => p.starter)), z(P.filter((p) => !p.starter))]; };
    const [us5, usB] = sb(me), [op5, opB] = sb(op), sbRow = (l, x, y) => `<tr><td><strong>${l}</strong></td><td class="num">${Math.round(x.min)}</td><td class="num"><strong>${x.pts}</strong></td><td class="num">${x.reb}</td><td class="num">${x.ast}</td><td class="num">${x.pir}</td><td class="num sbb">${Math.round(y.min)}</td><td class="num"><strong>${y.pts}</strong></td><td class="num">${y.reb}</td><td class="num">${y.ast}</td><td class="num">${y.pir}</td></tr>`;
    EXT.push(['Starters and bench', `<table class="rtab sbtab"><thead><tr><th></th><th class="num sbg" colspan="5">STARTING FIVE</th><th class="num sbg sbb" colspan="5">BENCH</th></tr><tr><th>Team</th>${['Minutes', 'Points', 'Rebounds', 'Assists', 'PIR'].map((h) => `<th class="num">${h}</th>`).join('')}${['Minutes', 'Points', 'Rebounds', 'Assists', 'PIR'].map((h, i) => `<th class="num${i ? '' : ' sbb'}">${h}</th>`).join('')}</tr></thead><tbody>${sbRow('Hapoel', us5, usB)}${sbRow(esc(op.tv), op5, opB)}</tbody></table><p>Bench points: <strong>Hapoel ${usB.pts} – ${opB.pts} ${esc(op.tv)}</strong> (${usB.n} and ${opB.n} bench players used). Minutes, points, rebounds, assists and PIR are added up for the five starters and for everyone who came off the bench.</p>`]);
    // E. their players against their own season
    const oSeason = new Map(players.filter((p) => p.team === op.code).map((p) => [p.id, p]));
    const oLines = op.players.filter((p) => p.min > 0).sort((a, b) => b.min - a.min);
    EXT.push([`${esc(opT)} players`, `<div class="scroll"><table class="rtab"><thead><tr><th>Player</th><th class="num">MIN</th><th class="num">PTS</th><th class="num">avg</th><th class="num">FG</th><th class="num">3P</th><th class="num">FT</th><th class="num">REB</th><th class="num">AST</th><th class="num">TOV</th><th class="num">PIR</th><th class="num">vs avg</th></tr></thead><tbody>${oLines.map((p) => { const s = oSeason.get(p.id), d = s ? p.pir - s.pirpg : null; return `<tr><td>${p.starter ? '● ' : ''}<a href="${playerHref(p.id)}">${esc(p.name)}</a></td><td class="num">${Math.round(p.min)}</td><td class="num"><strong>${p.pts}</strong></td><td class="num muted">${s ? s.ppg.toFixed(1) : '–'}</td><td class="num">${p.fgm2 + p.fgm3}/${p.fga2 + p.fga3}</td><td class="num">${p.fgm3}/${p.fga3}</td><td class="num">${p.ftm}/${p.fta}</td><td class="num">${p.reb}</td><td class="num">${p.ast}</td><td class="num">${p.tov}</td><td class="num">${p.pir}</td><td class="num ${d == null ? '' : d >= 5 ? 'neg' : d <= -5 ? 'pos' : ''}">${d == null ? '–' : sgn(d)}</td></tr>`; }).join('')}</tbody></table></div><p class="muted small">vs avg = PIR in this game minus his season average. Red: he played well above his average against us; green: we held him well below it.</p>`]);
    // F. who assisted whom
    if (plays) {
      const C = connections(plays).filter((e) => e.side === side), Co = connections(plays).filter((e) => e.side === o);
      if (C.length) { const cr = new Map(); for (const e of C) { const x = cr.get(e.from) || { n: 0, pts: 0, ft: 0 }; x.n += e.n; x.pts += e.pts; x.ft += e.ft || 0; cr.set(e.from, x); }
        EXT.push(['Who assisted whom', `<div class="r-two"><div><h3>Hapoel passer → scorer</h3><table class="rtab"><tbody>${C.slice(0, 10).map((e) => `<tr><td>${nmX(e.from)} → ${nmX(e.to)}</td><td class="num">${e.n}</td><td class="num muted">${e.pts} pts</td></tr>`).join('')}</tbody></table></div><div><h3>Points created by assists</h3><table class="rtab"><tbody>${[...cr.entries()].sort((a, b) => b[1].pts - a[1].pts).map(([id, x]) => `<tr><td>${nmX(id)}</td><td class="num">${x.n} ast${x.ft ? ` <span class="muted">(${x.ft} on free throws)</span>` : ''}</td><td class="num"><strong>${x.pts} pts</strong></td></tr>`).join('')}</tbody></table>
<p class="muted small">Points created = the points scored from his passes: 2 or 3 for a basket, and the free throws made when the pass led to a foul.</p><p class="muted small">${esc(op.tv)}: ${Co.reduce((a, e) => a + e.n, 0)} assisted baskets${Co[0] ? `, most often ${nmX(Co[0].from)} → ${nmX(Co[0].to)} (${Co[0].n})` : ''}.</p></div></div>`]); }
    }
    // G. fouls, bonus and free throws
    if (plays && pst) {
      const FT = foulTrouble(plays, pst, side), FTo = foulTrouble(plays, pst, o), FOULS = new Set(['CM', 'OF', 'CMU', 'CMD']);
      const per = Math.max(4, ...plays.map((p) => p[0])), bonus = (sd) => Array.from({ length: per }, (_, i) => { const f = plays.filter((p) => p[0] === i + 1 && p[2] === sd && FOULS.has(p[4])); return { n: f.length, at: f[3] ? f[3][1] : null }; });
      const bu = bonus(side), bo = bonus(o), lab = (i) => (i < 4 ? 'Q' + (i + 1) : 'OT');
      const ep = (X) => X.episodes.map((e) => `${nmX(e.pid)} — ${esc(e.kind)} with ${mmss(e.left)} left in the half (played ${mmss(e.played)} of it)`);
      const ftm = (sd) => plays.filter((p) => p[2] === sd && p[4] === 'FTM').length, fta = (sd) => plays.filter((p) => p[2] === sd && (p[4] === 'FTM' || p[4] === 'FTA')).length;
      EXT.push(['Fouls and free throws', `<table class="rtab"><thead><tr><th>Team fouls</th>${bu.map((_, i) => `<th class="num">${lab(i)}</th>`).join('')}</tr></thead><tbody>
<tr><td>Hapoel</td>${bu.map((x) => `<td class="num">${x.n}${x.at ? ` <span class="muted small">(bonus for them from ${x.at})</span>` : ''}</td>`).join('')}</tr>
<tr><td>${esc(op.tv)}</td>${bo.map((x) => `<td class="num">${x.n}${x.at ? ` <span class="muted small">(bonus for us from ${x.at})</span>` : ''}</td>`).join('')}</tr></tbody></table>
<p>Free throws: <strong>Hapoel ${ftm(side)}/${fta(side)}</strong> · ${esc(op.tv)} ${ftm(o)}/${fta(o)}.</p>
<div class="r-two"><div><h3>Our foul trouble</h3>${FT.episodes.length || FT.fouledOut.length ? `<ul class="ud">${ep(FT).map((t) => `<li>${t}</li>`).join('')}${FT.fouledOut.map((id) => `<li><strong>${nmX(id)}</strong> fouled out</li>`).join('')}</ul>` : '<p class="muted">None.</p>'}</div><div><h3>Their foul trouble</h3>${FTo.episodes.length || FTo.fouledOut.length ? `<ul class="ud">${ep(FTo).map((t) => `<li>${t}</li>`).join('')}${FTo.fouledOut.map((id) => `<li><strong>${nmX(id)}</strong> fouled out</li>`).join('')}</ul>` : '<p class="muted">None.</p>'}</div></div>
<p class="muted small">Bonus = from the 5th team foul of a quarter every foul gives free throws; the clock shows when the 4th foul came. Foul trouble = 2nd foul in the 1st half, 3rd before 5:00 of Q2, or 4th before the last 2 minutes.</p>`]);
    }
    // H. timeouts
    if (plays) {
      const T = plays.filter((p) => p[4] === 'TOUT' && (p[2] === 'H' || p[2] === 'A'));
      if (T.length) { const nxt = (t) => { let a = 0, b = 0; for (const q of plays) { if (q[7] <= t || q[7] > t + 180) continue; const v = q[4] === '2FGM' ? 2 : q[4] === '3FGM' ? 3 : q[4] === 'FTM' ? 1 : 0; if (!v) continue; if (q[2] === side) a += v; else b += v; } return [a, b]; };
        EXT.push(['Timeouts — what happened next', `<table class="rtab"><thead><tr><th>When</th><th>Called by</th><th class="num">Score</th><th class="num">Next 3 minutes</th><th class="num">Net</th></tr></thead><tbody>${T.map((p) => { const [a, b] = nxt(p[7]), m = mg(p[5], p[6]); return `<tr><td>${clk(p[0], p[1])}</td><td>${p[2] === side ? '<strong>Hapoel</strong>' : esc(op.tv)}</td><td class="num">${side === 'H' ? p[5] + '–' + p[6] : p[6] + '–' + p[5]} <span class="muted small">(${sg0(m)})</span></td><td class="num">${a}–${b}</td><td class="num ${a > b ? 'pos' : a < b ? 'neg' : ''}"><strong>${sg0(a - b)}</strong></td></tr>`; }).join('')}</tbody></table><p class="muted small">Score and next 3 minutes: Hapoel first. Net = our points minus theirs in the 3 minutes of game time after the timeout.</p>`]); }
    }
    // I. shot zones in this game
    const GS = ALLSHOTS.filter((s) => String(s.g) === String(g.gameCode) && s.z);
    if (GS.length >= 20) {
      const zt = (L) => { const r = zAggG(L); return r; };
      const mine = zt(GS.filter((s) => s.team === me.code)), theirs = zt(GS.filter((s) => s.team === op.code)), seas = zt(ALLSHOTS.filter((s) => s.team === me.code && s.z && String(s.g) !== String(g.gameCode)));
      EXT.push(['Shot zones', `<table class="rtab"><thead><tr><th>Zone</th><th class="num">Hapoel</th><th class="num">pts/shot</th><th class="num muted">season pts/shot</th><th class="num">${esc(op.tv)}</th><th class="num">pts/shot</th></tr></thead><tbody>${ZONES.map(([k, l]) => { const a = mine[k], b = theirs[k], s = seas[k]; return `<tr><td>${esc(l)}</td><td class="num">${a.m}/${a.a}</td><td class="num"><strong>${a.a ? (a.pts / a.a).toFixed(2) : '–'}</strong></td><td class="num muted">${s.a ? (s.pts / s.a).toFixed(2) : '–'}</td><td class="num">${b.m}/${b.a}</td><td class="num"><strong>${b.a ? (b.pts / b.a).toFixed(2) : '–'}</strong></td></tr>`; }).join('')}</tbody></table><p class="muted small">Made/attempted from the official shot locations; pts/shot = points per shot from that zone (free throws not included).</p>`]);
    }
    // J. the finish: every play of the last 3 minutes when the game was close
    if (plays) {
      const late = plays.filter((p) => p[7] >= 2220), at = late[0];
      if (at && Math.abs(at[5] - at[6]) <= 8) {
        const keep = new Set(['2FGM', '2FGA', '3FGM', '3FGA', 'FTM', 'FTA', 'TO', 'ST', 'O', 'TOUT', 'CM', 'OF', 'CMU', 'FV', 'IN']);
        const L = late.filter((p) => keep.has(p[4]) && (p[2] === 'H' || p[2] === 'A'));
        EXT.push([`The finish — last 3 minutes${per4(plays) > 4 ? ' and overtime' : ''}`, `<p>With 3:00 left: <strong>Hapoel ${side === 'H' ? at[5] + '–' + at[6] : at[6] + '–' + at[5]}</strong>.</p><div class="scroll"><table class="rtab"><thead><tr><th>Clock</th><th>Team</th><th>Play</th><th class="num">Score</th></tr></thead><tbody>${L.map((p) => { const ours = p[2] === side, sc0 = p[4] === '2FGM' || p[4] === '3FGM' || p[4] === 'FTM'; return `<tr${sc0 ? ` class="${ours ? 'pos' : 'neg'}"` : ''}><td>${clk(p[0], p[1])}</td><td>${ours ? 'Hapoel' : esc(op.tv)}</td><td>${p[3] ? nmX(p[3]) + ' — ' : ''}${esc(PLAY_LABEL[p[4]] || p[4])}</td><td class="num">${side === 'H' ? p[5] + '–' + p[6] : p[6] + '–' + p[5]}</td></tr>`; }).join('')}</tbody></table></div>`]);
      }
    }
  }
  let n = 0; const sec = (t) => `<h2>${++n}. ${t}</h2>`;
  const body = `<p class="no-print r-actions"><button type="button" class="btn" id="print-btn">Print / save as PDF</button> <a class="btn ghost" href="${gameHref(g.gameCode)}">← Game page</a></p>
<article class="report">
<header class="r-head"><div class="r-id">${crests.has(op.code) ? `<img src="${esc(crests.get(op.code))}" alt="" width="64" height="64">` : ''}<div><div class="r-kicker">Hapoel Tel Aviv · Hapoel game report · ${esc(cfg.shortName || cfg.leagueName || 'EuroLeague')}</div><h1>Hapoel ${me.score}–${op.score} ${esc(opT)}</h1>
<div class="r-meta">${esc(fmtDate(g.date))} · ${side === 'H' ? 'Home' : 'Away'}${g.round ? ` · Round ${g.round}` : ''} · <span class="${won ? 'pos' : 'neg'}"><strong>${won ? 'Win' : 'Loss'}</strong></span> · Quarters ${(me.quarters || []).join('-')} / ${(op.quarters || []).join('-')}</div></div></div>
<div class="r-date">Generated ${esc(fmtDate(new Date().toISOString().slice(0, 10)))}</div></header>
<section class="r-sec">${sec('Ups and downs')}<div class="r-two"><div><h3 class="pos">What went well</h3><ul class="ud">${li(ups)}</ul></div><div><h3 class="neg">What went wrong</h3><ul class="ud">${li(downs)}</ul></div></div>
<p class="muted small">Players compared with their own average this season, the team with Hapoel's average and spread this season (${S.list.length} games), and with ${esc(op.tv)} in this game.</p></section>
${(() => {
  const ks = keysFor(op.code, g.gameCode); if (!ks.length) return '';
  const om = teamGameMetrics(g, side === 'H' ? 'A' : 'H');
  const items = ks.map((x) => { const v = om[x.k], ok = x.dir === 'under' ? v <= x.thr : v > x.thr; return `<li class="${ok ? 'pos' : 'neg'}">${ok ? '✓' : '✗'} ${keyText(x, opT)} — <strong>${v.toFixed(x.dp)}</strong> in this game</li>`; });
  const hit = ks.filter((x) => { const v = om[x.k]; return x.dir === 'under' ? v <= x.thr : v > x.thr; }).length;
  return `<section class="r-sec">${sec('Keys to the game: did we hit them?')}<p>Hapoel hit <strong>${hit} of ${ks.length}</strong> keys. The keys are the numbers that best separate ${esc(opT)}’s wins from its losses in its other games this season.</p><ul class="ud">${items.join('')}</ul></section>`;
})()}
${EXT.filter(([t]) => t === 'In 3 lines').map(([t, h]) => `<section class="r-sec r-three">${sec(t)}${h}</section>`).join('')}<section class="r-sec">${sec('Records and rankings: where this game stands this season')}${recordNotesHtml(g, me, op)}</section>
<section class="r-sec">${sec('How the points came')}${scoreTable}</section>
<section class="r-sec">${sec('Quarter by quarter')}${quarters || '<p class="muted">No play-by-play for this game.</p>'}</section>
<section class="r-sec">${sec('Lineups')}${lineups}</section>
<section class="r-sec">${sec('Hapoel players')}${plTable}<p class="muted small">● = starter. "vs avg" = PIR in this game minus his average PIR this season.</p></section>
<section class="r-sec">${sec('Final box score')}${fullBoxTable(me, 'Hapoel Tel Aviv')}${fullBoxTable(op, opT)}<p class="muted small">● = starter. FD = fouls drawn. Team line = the official team totals (they include team rebounds).</p></section>
${qbJson ? `<section class="r-sec r-qbx">${sec('Box score by quarter')}${quarterBoxHtml(qbJson, side)}</section>` : ''}
${EXT.filter(([t]) => t !== 'In 3 lines').map(([t, h]) => `<section class="r-sec">${sec(t)}${h}</section>`).join('\n')}
<footer class="r-foot">Hapoel Tel Aviv · Official box score and play-by-play (${esc(cfg.leagueName || 'EuroLeague')}), checked before publishing</footer>
</article>`;
  writePage(hapReportHref(g.gameCode), `Hapoel game report — ${me.tv} ${me.score}–${op.score} ${op.tv}`, body, HOME, '', { scripts: `<script>document.getElementById('print-btn').addEventListener('click', () => window.print());</script>` });
}
const WP_HCA = Math.max(0, Math.min(5, games.reduce((a, g) => a + g.home.score - g.away.score, 0) / Math.max(1, games.length)));
const sortedGames = [...games].sort((a, b) => a.date.localeCompare(b.date) || a.gameCode - b.gameCode);
for (const g of sortedGames) {
  const H = g.home, A = g.away, raw = rawPbp.get(g.gameCode);
  const log = raw ? playLog(g, raw) : null;
  const flow = log ? flowStats(log.plays) : null;
  const periods = log ? Math.max(4, ...log.plays.map((p) => p[0])) : 4;
  const near = pbpNear.get(g.gameCode);
  const stints = stintsOf.get(g.gameCode) || near?.stints;
  const hWin = H.score > A.score;
  const qs = (s) => { const q = s.quarters || []; const ot = q.length ? s.score - q.reduce((x, y) => x + y, 0) : 0; return [...q, ...(periods > 4 || ot ? [ot] : [])]; };
  const qH = qs(H), qA = qs(A);
  const mvp = gameMvp(g);
  const fbH = fbPoints(g, H.code), fbA = fbPoints(g, A.code);
  const fastBreak = fbH != null && fbA != null ? { H: fbH, A: fbA } : null;
  const cmp = compareRows(g, { detail: log ? flowDetail(log.plays) : null, flow, fastBreak, toSplit: log ? toSplit(log.plays, g) : null });
  const best = (side, k) => side.players.filter((p) => p.min > 0).sort((x, y) => y[k] - x[k] || y.pir - x.pir)[0];
  const perf = [['pts', 'Points'], ['reb', 'Rebounds'], ['ast', 'Assists'], ['pir', 'PIR']].map(([k, l]) => {
    const x = best(H, k), y = best(A, k);
    const cell = (p) => p ? `<a href="${playerHref(p.id)}">${esc(p.name)}</a><strong>${p[k]}</strong>` : '';
    return `<div class="perf"><span class="ph">${cell(x)}</span><span class="lab">${l}</span><span class="pa">${cell(y)}</span></div>`;
  }).join('');
  const conn = log ? connections(log.plays) : [];
  const connList = (side) => { const l = conn.filter((c) => c.side === side).slice(0, 6); return l.length ? `<ol class="conn">${l.map((c) => `<li><span>${esc(nameOf.get(c.from) || log.names[c.from] || c.from)} <span class="muted">→</span> ${esc(nameOf.get(c.to) || log.names[c.to] || c.to)}</span><strong>${c.pts} pts</strong><span class="muted small">${c.n} assist${c.n > 1 ? 's' : ''}</span></li>`).join('')}</ol>` : '<p class="muted">No assisted baskets recorded.</p>'; };
  const pbpJson = log ? JSON.stringify({
    H: H.tv, A: A.tv, hName: titleCase(H.name), aName: titleCase(A.name),
    names: Object.fromEntries([...H.players, ...A.players].map((p) => [p.id, p.name])),
    plays: log.plays.map((p) => p.slice(0, 7)), labels: PLAY_LABEL, groups: PLAY_GROUP
  }).replace(/</g, '\\u003c') : null;
  // Quarter box score + playing time (games whose play-by-play matches the box score)
  const pst = periodStintsOf.get(g.gameCode);
  let qbJson = null;
  if (pst && log) {
    const QK = ['secs', 'pm', 'pts', 'fgm2', 'fga2', 'fgm3', 'fga3', 'ftm', 'fta', 'oreb', 'dreb', 'ast', 'stl', 'tov', 'blk', 'blka', 'fl', 'fd'];
    const QX = Object.fromEntries(QK.map((k, i) => [k, i]));
    const EVQ = { '2FGM': [['pts', 2], ['fgm2', 1], ['fga2', 1]], '2FGA': [['fga2', 1]], '3FGM': [['pts', 3], ['fgm3', 1], ['fga3', 1]], '3FGA': [['fga3', 1]], FTM: [['pts', 1], ['ftm', 1], ['fta', 1]], FTA: [['fta', 1]], O: [['oreb', 1]], D: [['dreb', 1]], AS: [['ast', 1]], ST: [['stl', 1]], TO: [['tov', 1]], FV: [['blk', 1]], AG: [['blka', 1]], RV: [['fd', 1]], OF: [['fl', 1]] };
    const nP = Math.max(4, ...pst.map((x) => x.period));
    const box = {}, team = { H: {}, A: {} }, iv = {};
    const cellQ = (o, id, q) => { o[id] ||= {}; return (o[id][q] ||= QK.map(() => 0)); };
    let t0 = 0;
    for (const x of pst) {
      for (const [ids, me, op, side] of [[x.home, H.code, A.code, 'H'], [x.away, A.code, H.code, 'A']]) {
        for (const id of ids) {
          const c = cellQ(box, id, x.period); c[QX.secs] += x.secs; c[QX.pm] += x.pts[me] - x.pts[op];
          const list = (iv[id] ||= []); const last = list[list.length - 1];
          if (x.secs > 0) { if (last && Math.abs(last[1] - t0) < 0.5) last[1] = t0 + x.secs; else list.push([t0, t0 + x.secs]); }
        }
        const tc = cellQ(team, side, x.period); tc[QX.secs] += x.secs; tc[QX.pm] += x.pts[me] - x.pts[op];
      }
      t0 += x.secs;
    }
    for (const [per, , side, pid, type] of log.plays) {
      const ev = EVQ[type] || (/^CM/.test(type) ? [['fl', 1]] : null); if (!ev || !side) continue;
      const tc = cellQ(team, side, per); for (const [k, v] of ev) tc[QX[k]] += v;
      if (pid) { const c = cellQ(box, pid, per); for (const [k, v] of ev) c[QX[k]] += v; }
    }
    const r1 = (v) => Math.round(v * 10) / 10;
    // Reliability check: each player's quarters must add up to his official box-score line.
    const CHK = [['pts', 'pts'], ['fgm2', 'fgm2'], ['fga2', 'fga2'], ['fgm3', 'fgm3'], ['fga3', 'fga3'], ['ftm', 'ftm'], ['fta', 'fta'], ['oreb', 'oreb'], ['dreb', 'dreb'], ['ast', 'ast'], ['stl', 'stl'], ['tov', 'tov'], ['blk', 'blk'], ['pf', 'fl']];
    let statsOk = true, timeOk = true, tdiff = 0;
    for (const p of [...H.players, ...A.players]) {
      const tot = QK.map(() => 0); for (const c of Object.values(box[p.id] || {})) c.forEach((v, i) => { tot[i] += v; });
      for (const [bk, qk] of CHK) if ((p[bk] || 0) !== tot[QX[qk]]) { statsOk = false; QB_CHECK.why[bk] = (QB_CHECK.why[bk] || 0) + 1; }
      tdiff = Math.max(tdiff, Math.abs(p.min * 60 - tot[QX.secs]));
      if (Math.abs(p.min * 60 - tot[QX.secs]) > 30) { timeOk = false; QB_CHECK.why.secs = (QB_CHECK.why.secs || 0) + 1; if (!QB_CHECK.ex) QB_CHECK.ex = `${g.gameCode} ${p.name} ${p.min * 60} vs ${tot[QX.secs]}`; }
      if ((p.pm || 0) !== tot[QX.pm]) { timeOk = false; QB_CHECK.why.pm = (QB_CHECK.why.pm || 0) + 1; }
    }
    QB_CHECK.games++; if (statsOk) QB_CHECK.stats++; if (timeOk) QB_CHECK.time++;
    if (timeOk) qbJson = JSON.stringify({ ok: statsOk, tdiff: Math.round(tdiff), k: QK, periods: nP, total: r1(t0), H: [H.tv, titleCase(H.name)], A: [A.tv, titleCase(A.name)],
      players: [...H.players.map((p) => [p.id, p.name, 'H', p.starter ? 1 : 0, playerHref(p.id)]), ...A.players.map((p) => [p.id, p.name, 'A', p.starter ? 1 : 0, playerHref(p.id)])].filter(([id]) => box[id] || iv[id]),
      box, team, iv: Object.fromEntries(Object.entries(iv).map(([id, l]) => [id, l.map(([a, b]) => [r1(a), r1(b)])])) }).replace(/</g, '\\u003c');
  }
  const hero = `<section class="cover game-cover"><div class="wrap gc-wrap">
<div class="crumbs"><a href="${HOME}#games">Games</a> / ${g.round ? `Round ${g.round}` : esc(g.phase || '')}</div>
<span class="kicker">${g.round ? `Round ${g.round} · ` : ''}${esc(fmtDate(g.date))}</span>
<div class="scoreboard">
<a class="sb-team" href="${teamHref(H.code)}">${crests.has(H.code) ? `<span class="sb-crest"><img src="${esc(crests.get(H.code))}" alt=""></span>` : ''}<span class="sb-name">${esc(titleCase(H.name))}</span><span class="muted-w">Home</span></a>
<div class="sb-score"><span class="${hWin ? 'win' : ''}">${H.score}</span><span class="dash">–</span><span class="${hWin ? '' : 'win'}">${A.score}</span><small>Final${periods > 4 ? ` · ${periods > 5 ? (periods - 4) + ' OT' : 'OT'}` : ''}</small></div>
<a class="sb-team" href="${teamHref(A.code)}">${crests.has(A.code) ? `<span class="sb-crest"><img src="${esc(crests.get(A.code))}" alt=""></span>` : ''}<span class="sb-name">${esc(titleCase(A.name))}</span><span class="muted-w">Away</span></a>
</div>
${qH.length ? `<table class="qtable"><thead><tr><th scope="col"></th>${qH.map((_, i) => `<th scope="col">${i < 4 ? 'Q' + (i + 1) : 'OT'}</th>`).join('')}<th scope="col">Final</th></tr></thead><tbody>
<tr><th scope="row">${esc(H.tv)}</th>${qH.map((v, i) => `<td class="${v > (qA[i] ?? 0) ? 'w' : ''}">${v}</td>`).join('')}<td class="w">${H.score}</td></tr>
<tr><th scope="row">${esc(A.tv)}</th>${qA.map((v, i) => `<td class="${v > (qH[i] ?? 0) ? 'w' : ''}">${v}</td>`).join('')}<td class="w">${A.score}</td></tr></tbody></table>` : ''}
${g.refs?.length ? `<p class="gc-refs"><a href="referees.html">Referees</a>: ${g.refs.map((r) => esc(/[A-Za-z]/.test(r) ? formatName(r) : r)).join(' · ')}</p>` : ''}
${isHapGame(g) ? `<p class="gc-actions"><a class="btn white" href="${hapReportHref(g.gameCode)}">Hapoel game report →</a></p>` : ''}
</div></section>`;
  writePage(gameHref(g.gameCode), `${H.tv} ${H.score}–${A.score} ${A.tv}`, `
<div class="tiles">
${mvp ? `<a class="tile mvp-tile" href="${playerHref(mvp.p.id)}"><span class="label">Game MVP</span><span class="big">${mvp.p.pir}</span><span class="sub">PIR · ${mvp.p.pts} pts, ${mvp.p.reb} reb, ${mvp.p.ast} ast</span><span class="chip hot">${esc(mvp.p.name)} · ${esc(mvp.s.tv)}</span></a>` : ''}
${flow ? `<div class="tile"><span class="label">Lead changes</span><span class="big">${flow.leadChanges}</span><span class="sub">and ${flow.ties} tie${flow.ties === 1 ? '' : 's'}</span></div>
<div class="tile"><span class="label">Biggest lead</span><span class="big">${Math.max(flow.maxLead.H, flow.maxLead.A)}</span><span class="sub">${esc(H.tv)} +${flow.maxLead.H} · ${esc(A.tv)} +${flow.maxLead.A}</span></div>
<div class="tile"><span class="label">Biggest run</span><span class="big">${Math.max(flow.bestRun.H, flow.bestRun.A)}–0</span><span class="sub">${esc(H.tv)} ${flow.bestRun.H}–0 · ${esc(A.tv)} ${flow.bestRun.A}–0</span></div>` : `<div class="tile"><span class="label">Possessions</span><span class="big">${f1(cmp.P)}</span><span class="sub">per team</span></div>`}
</div>
${log && flow ? (() => { const W = winProb(log.plays, { hca: WP_HCA, sigma: 12 }); const nm = (id) => nameOf.get(id) || log.names[id] || ''; const lbl = { '3FGM': 'three', '2FGM': 'two', FTM: 'free throw' };
  return `<section class="card"><h2>Win probability</h2><p class="muted">${esc(H.tv)}'s chance to win after every basket, from the score and the time left (home court counted). The numbered dots are the 5 baskets that swung it most.</p>${winProbSvg(W.line, W.end, { home: esc(H.tv), away: esc(A.tv), marks: W.swings.map((x) => ({ t: x.row[7], v: x.after })) })}
<ol class="wp-swings">${W.swings.map((x) => `<li><strong>Q${x.row[0] > 4 ? 'OT' : x.row[0]} ${esc(x.row[1])}</strong> — ${esc(nm(x.row[3]))} ${lbl[x.row[4]] || ''} (${esc(x.row[2] === 'H' ? H.tv : A.tv)}), ${x.row[5]}–${x.row[6]}: ${esc(H.tv)} ${Math.round(100 * x.before)}% → <strong>${Math.round(100 * x.after)}%</strong></li>`).join('')}</ol></section>`; })() : ''}
${flow ? `<section class="card"><h2>Game flow</h2><p class="muted">The score margin after every basket. Red: ${esc(H.tv)} ahead. Dark: ${esc(A.tv)} ahead.</p>${flowSvg(flow.line, periods, H.tv, A.tv)}</section>` : ''}
<div class="row">
<section class="card"><h2>Top performers</h2><div class="perf-head"><span>${badge(H.code, H.tv)} ${esc(H.tv)}</span><span></span><span>${esc(A.tv)} ${badge(A.code, A.tv)}</span></div>${perf}</section>
<section class="card"><h2>Team comparison</h2><div class="perf-head"><span>${badge(H.code, H.tv)} ${esc(H.tv)}</span><span>${f1(cmp.P)} possessions</span><span>${esc(A.tv)} ${badge(A.code, A.tv)}</span></div>${cmp.html}</section>
</div>
<section class="card"><h2>Box score</h2>${pmRepaired.has(g.gameCode) ? `<p class="note-warn">The league's published +/- for this game is wrong (${pmRepaired.get(g.gameCode)} players). The +/- shown here is recalculated from the official play-by-play, which reproduces the final score and every player's minutes.</p>` : ''}${sideHead(H)}${gameBox(H)}${sideHead(A)}${gameBox(A)}<p class="muted small">Click any column to sort. PIR = Performance Index Rating.</p></section>
${(() => { const gs = ALLSHOTS.filter((x) => x.g === g.gameCode); if (!gs.length) return ''; const side = (S) => { const l = gs.filter((x) => x.team === S.code); const m = l.filter((x) => x.made).length; return `<figure><figcaption><strong>${esc(titleCase(S.name))}</strong> <span class="muted small">${m}/${l.length} FG</span></figcaption>${courtSvg(l, { mode: 'dots', title: S.name + ' shots' })}</figure>`; }; return `<section class="card" id="game-shots"><h2>Shot chart</h2><p class="muted">Every field-goal attempt of the game. ${qbJson ? 'The quarter buttons in the quarter box score below also filter these shots.' : ''}</p><div class="shot-two">${side(H)}${side(A)}</div><p class="small muted"><span class="lg-m"></span> made <span class="lg-x"></span> missed</p></section>`; })()}
${qbJson ? `<section class="card" id="quarters"><h2>Quarter box score &amp; playing time</h2><p class="muted">Pick one or more quarters: every player's line in just those quarters, from the official play-by-play. Below, when each player was on the court.</p><div id="qb-app"><p class="muted">Loading…</p></div></section>
<script type="application/json" id="qb-data">${qbJson}</script>` : ''}
${stints ? lineupBlock(g, stints, near ? `Small difference with the official box score in this game (${esc(near.why)}). These lineups are shown for this game only and are not used in the season lineup, on/off or impact numbers.` : '') : raw ? '<p class="muted small">Lineups are not available for this game: the official play-by-play does not say who was on the court at every moment.</p>' : ''}
${log ? `<section class="card"><h2>Best connections</h2><p class="muted">Who assisted whom, by points created.</p><div class="row two">${['H', 'A'].map((s) => `<div>${sideHead(s === 'H' ? H : A)}${connList(s)}</div>`).join('')}</div></section>
<section class="card"><h2>Play-by-play</h2><div id="pbp-app"><p class="muted">Loading…</p></div></section>
<script type="application/json" id="pbp-data">${pbpJson}</script>` : ''}`, HOME, hero, { scripts: `<script src="game.js?v=${assetVersion()}" defer></script>${qbJson ? `<script src="gamequarters.js?v=${assetVersion()}" defer></script>` : ''}` });
  if (isHapGame(g)) hapoelGameReport(g, { log, stints, qbJson });
}
console.log(`✓ Game pages: ${sortedGames.length}`);
// ---- Home: MVP race (several factors) and MVP of each round ----
const MVP_F = [
  ['pirpg', 'PIR', 0.30, (p) => p.pirpg, f1],
  ['imp', 'Impact', 0.20, (p) => IMPACT?.values.get(p.id) ?? null, signed],
  ['win', 'Team win %', 0.15, (p) => { const t = teams.find((x) => x.code === p.team); return t && t.gp ? 100 * t.w / t.gp : null; }, (v) => f1(v)],
  ['ppg', 'Points', 0.15, (p) => p.ppg, f1],
  ['ts', 'TS%', 0.10, (p) => p.ts, f1],
  ['swing', 'On/off', 0.10, (p) => onOffOf(p.id)?.swing ?? null, signed]
];
const mvpRows = (() => {
  const vals = MVP_F.map(([, , , get]) => qual.map(get));
  const stat = vals.map((arr) => { const v = arr.filter((x) => x != null && Number.isFinite(x)); const m = v.reduce((s, x) => s + x, 0) / (v.length || 1); const sd = Math.sqrt(v.reduce((s, x) => s + (x - m) ** 2, 0) / (v.length || 1)) || 1; return { m, sd }; });
  return qual.map((p, i) => {
    const f = MVP_F.map((F, j) => { const v = vals[j][i]; return { v, z: v == null || !Number.isFinite(v) ? 0 : (v - stat[j].m) / stat[j].sd }; });
    return { p, f, score: f.reduce((s, x, j) => s + x.z * MVP_F[j][2], 0) };
  }).sort((a, b) => b.score - a.score);
})();
const roundMvps = (() => {
  const by = new Map();
  for (const g of games) { if (!g.round) continue; if (!by.has(g.round)) by.set(g.round, []); by.get(g.round).push(g); }
  return [...by].sort((a, b) => b[0] - a[0]).map(([r, gs]) => {
    const best = gs.map((g) => ({ g, ...gameMvp(g) })).filter((x) => x.p).sort((x, y) => y.p.pir - x.p.pir || y.p.pts - x.p.pts)[0];
    return { r, ...best };
  }).filter((x) => x.p);
})();
const mvpCount = new Map();
for (const x of roundMvps) mvpCount.set(x.p.id, (mvpCount.get(x.p.id) || 0) + 1);
const mvpTop = mvpRows.slice(0, 10), mvpMax = Math.max(0.01, mvpTop[0]?.score || 0);
const mvpSection = mvpTop.length ? `<section class="card mvp-race"><h2>MVP race</h2>
<p class="muted">HTA LAB MVP index: each factor is compared with every qualified player (z-score) and weighted — PIR 30%, impact rating (RAPM) 20%, team win % 15%, points 15%, true shooting 10%, on/off 10%.</p>
<div id="mvp-app"><div class="scroll"><table class="mvp"><thead><tr><th scope="col">#</th><th scope="col">Player</th><th scope="col" class="num">Index</th>${MVP_F.map(([, l, w]) => `<th scope="col" class="num">${l} <small class="muted">${Math.round(w * 100)}%</small></th>`).join('')}<th scope="col" class="num" title="Times MVP of a round">Rd MVP</th></tr></thead><tbody>
${mvpTop.map((x, i) => `<tr${i < 3 ? ` class="rk-row-${i + 1}"` : ''}><td class="num"><span class="mvp-rank r${i + 1}">${i + 1}</span></td><td><a href="${playerHref(x.p.id)}">${esc(x.p.name)}</a> <span class="muted">${badge(x.p.team, x.p.tv)}${esc(x.p.tv)}</span><div class="bar"><span style="width:${Math.max(4, 100 * x.score / mvpMax).toFixed(1)}%"></span></div></td><td class="num"><strong>${x.score.toFixed(2)}</strong></td>${x.f.map((f, j) => `<td class="num ${f.z >= 1 ? 'hi' : f.z <= -0.5 ? 'lo' : ''}">${f.v == null ? '–' : MVP_F[j][4](f.v)}</td>`).join('')}<td class="num">${mvpCount.get(x.p.id) || ''}</td></tr>`).join('')}
</tbody></table></div></div><p class="muted small">${qualNote} Green = well above average for that factor. Impact and on/off come from the play-by-play and are still noisy this early in the season.</p>
<script type="application/json" id="mvp-data">${JSON.stringify({
  factors: MVP_F.map(([k, l, w]) => [k, l, Math.round(w * 100), k === 'imp' || k === 'swing' ? 's' : '']),
  players: mvpRows.map((x) => [x.p.name, x.p.tv, crests.get(x.p.team) || null, playerHref(x.p.id), x.f.map((f) => (f.v == null || !Number.isFinite(f.v) ? null : +f.v.toFixed(2))), mvpCount.get(x.p.id) || 0])
}).replace(/</g, '\\u003c')}</script></section>` : '';
const roundMvpSection = roundMvps.length ? `<section class="card"><h2>MVP of each round</h2><p class="muted">Highest PIR of the round among players on the winning team.</p>
<div class="scroll"><table><thead><tr><th scope="col">Rd</th><th scope="col">Player</th><th scope="col" class="num">PTS</th><th scope="col" class="num">REB</th><th scope="col" class="num">AST</th><th scope="col" class="num">PIR</th><th scope="col">Game</th></tr></thead><tbody>
${roundMvps.map((x) => `<tr><td class="num">${x.r}</td><td><a href="${playerHref(x.p.id)}">${esc(x.p.name)}</a> <span class="muted">${badge(x.s.code, x.s.tv)}${esc(x.s.tv)}</span></td><td class="num">${x.p.pts}</td><td class="num">${x.p.reb}</td><td class="num">${x.p.ast}</td><td class="num"><strong>${x.p.pir}</strong></td><td><a href="${gameHref(x.g.gameCode)}">${esc(x.g.home.tv)} ${x.g.home.score}–${x.g.away.score} ${esc(x.g.away.tv)}</a></td></tr>`).join('')}
</tbody></table></div></section>` : '';
// ---- Home: every game of the season ----
const playedCodes = new Set(games.map((g) => Number(g.gameCode)));
const upcoming = schedule.filter((x) => !playedCodes.has(Number(x.c)) && x.h?.code && x.a?.code).sort((a, b) => String(a.utc).localeCompare(String(b.utc)) || a.c - b.c);
const roundsList = [...new Set([...games.map((g) => g.round), ...upcoming.map((x) => x.r)].filter(Boolean))].sort((a, b) => a - b);
const currentRound = upcoming.length ? upcoming[0].r : roundsList[roundsList.length - 1];
const timeTag = (x) => `<time data-utc="${esc(x.utc || '')}" datetime="${esc(x.utc || '')}">${esc(x.utc ? x.utc.slice(0, 16).replace('T', ' ') + ' UTC' : 'Date to be confirmed')}</time>`;
const upcomingCard = (x) => {
  const line = (s) => `<span class="gl">${crests.has(s.code) ? `<img src="${esc(crests.get(s.code))}" alt="" width="22" height="22">` : '<i></i>'}<span class="gn">${esc(titleCase(s.name || s.code))}</span><b></b></span>`;
  return `<a class="gcard upcoming" href="${IS_EL ? `live.html?game=${Number(x.c)}` : `#games`}" data-r="${x.r || 0}" data-t="${esc(x.h.code)} ${esc(x.a.code)}"><span class="gd">Rd ${x.r} · ${timeTag(x)}</span>${line(x.h)}${line(x.a)}<span class="gm">${x.venue ? esc(titleCase(x.venue)) : ''}${x.ok ? '' : ' · time to be confirmed'}</span></a>`;
};

const gameCard = (g) => {
  const hw = g.home.score > g.away.score, m = gameMvp(g);
  const line = (s, w) => `<span class="gl ${w ? 'w' : ''}">${crests.has(s.code) ? `<img src="${esc(crests.get(s.code))}" alt="" width="22" height="22">` : '<i></i>'}<span class="gn">${esc(titleCase(s.name))}</span><b>${s.score}</b></span>`;
  return `<a class="gcard" href="${gameHref(g.gameCode)}" data-r="${g.round || 0}" data-t="${esc(g.home.code)} ${esc(g.away.code)}"><span class="gd">${g.round ? `Rd ${g.round} · ` : ''}${esc(fmtDate(g.date))}</span>${line(g.home, hw)}${line(g.away, !hw)}${m ? `<span class="gm">MVP ${esc(m.p.name)} · ${m.p.pir} PIR</span>` : ''}</a>`;
};
const gamesSection = `<section class="card" id="games"><h2>All games</h2><p class="muted">Every game of the season, played and still to come (times in your time zone). Click a played game for the full picture${IS_EL ? '; click an upcoming game to follow it live' : ''}.</p>
<div class="filters" id="games-filter"><label>Team <select data-g="team"><option value="">All teams</option>${teams.slice().sort((a, b) => a.name.localeCompare(b.name)).map((t) => `<option value="${esc(t.code)}">${esc(titleCase(t.name))}</option>`).join('')}</select></label>
<label>Round <select data-g="round"><option value="">All rounds</option>${roundsList.map((r) => `<option value="${r}"${r === currentRound ? ' selected' : ''}>Round ${r}</option>`).join('')}</select></label>
<span class="muted small" data-g="count"></span></div>
<div class="gcards">${upcoming.map(upcomingCard).join('')}${[...sortedGames].reverse().map(gameCard).join('')}</div></section>`;

// Every game of the season (played and to come) for the staff's game tracker (combined in build-cross.mjs).
writeFileSync(join(OUT, 'games-index.json'), JSON.stringify({ league: LEAGUE, g: [
  ...sortedGames.map((g) => [String(g.gameCode), String(g.date || '').slice(0, 10), titleCase(g.home.name), titleCase(g.away.name), g.home.score, g.away.score, gameHref(g.gameCode), g.round || null]),
  ...upcoming.map((x) => [String(x.c), String(x.utc || '').slice(0, 10), titleCase(x.h.name || x.h.code), titleCase(x.a.name || x.a.code), null, null, null, x.r || null])
] }));

const standingsRows = teams.map((t) => `<tr>
<td class="num muted">${t.rank}</td>
<td class="team"><a href="team-${esc(String(t.code).replace(/[^A-Za-z0-9]/g, ''))}.html">${badge(t.code, t.tv)} ${esc(titleCase(t.name))}</a></td>
<td class="num">${t.w}–${t.l}</td>
<td class="num">${f1(t.ortg)}</td>
<td class="num">${f1(t.drtg)}</td>
<td class="num ${t.net >= 0 ? 'pos' : 'neg'}">${signed(t.net)}</td>
</tr>`).join('');

const teamChart = scatter(teams.map((t) => ({
  x: t.ortg, y: t.drtg, label: t.tv, img: crests.get(t.code),
  title: `${titleCase(t.name)}: ${t.w}–${t.l}, offensive rating ${f1(t.ortg)}, defensive rating ${f1(t.drtg)}, net ${signed(t.net)}`
})), { xLabel: 'Points scored per 100 possessions', yLabel: 'Points allowed per 100', invertY: true, big: true, avgX: avg(teams, 'ortg'), avgY: avg(teams, 'drtg'), cornerGood: 'Good at both ends', cornerBad: 'Struggling at both ends' });

const moreBtn = (n) => (n > 10 ? `<button type="button" class="btn-ghost board-more" data-n="${n}" aria-expanded="false">Show all ${n} players</button>` : '');
// Every home leaderboard is registered here so the browser can re-rank it with filters.
const BOARD_REG = [];
const regBoard = (def) => { const id = 'b' + BOARD_REG.length; BOARD_REG.push({ id, ...def }); return id; };
// Per-40 and defensive boards
const RATES = playerRates(games);
const defOf = (id) => {
  const o = PBP?.onoff.get(id);
  if (!o || o.on.poss < 300) return null;
  const off = { poss: o.teamTot.poss - o.on.poss, pa: o.teamTot.pa - o.on.pa };
  const on = 100 * o.on.pa / o.on.poss;
  return { onDrtg: on, defSwing: off.poss >= 50 ? 100 * off.pa / off.poss - on : null };
};
function rateBoard(title, sub, val, { fmt = f1, asc = false, pool = qual } = {}) {
  const bid = regBoard({ val, fmt: fmt === signed ? 's' : '1', asc, all: pool !== qual });
  const list = pool.map((p) => ({ p, v: val(p) })).filter((x) => x.v != null && Number.isFinite(x.v))
    .sort((a, b) => (asc ? a.v - b.v : b.v - a.v) || a.p.name.localeCompare(b.p.name));
  if (!list.length) return '';
  const vals = list.map((x) => x.v), hi = Math.max(...vals), lo = Math.min(...vals);
  const width = (v) => (asc ? (hi === lo ? 100 : 5 + 95 * (hi - v) / (hi - lo)) : 100 * v / (hi || 1));
  return `<section class="card board" data-board="${bid}"><h2>${title}</h2><p class="muted">${sub}</p><ol>
${list.map(({ p, v }, i) => `<li${i >= 10 ? ' class="more"' : ''}><span class="muted num">${i + 1}</span><div><a href="${playerHref(p.id)}">${esc(p.name)}</a> <span class="muted">${esc(p.tv)}</span><div class="bar"><span style="width:${Math.max(3, width(v)).toFixed(1)}%"></span></div></div><strong class="num">${fmt(v)}</strong></li>`).join('')}
</ol>${moreBtn(list.length)}</section>`;
}
const R = (k) => (p) => RATES.get(p.id)?.[k] ?? null;
const per40Section = `<h2 class="sec-title" id="per40">Per 40 minutes</h2>
<p class="muted sec-sub">What each player produces for every 40 minutes on the court, so bench players and starters can be compared. ${qualNote}</p>
<div class="row">${rateBoard('PIR per 40', 'Performance Index Rating per 40 minutes', R('pir40'))}${rateBoard('Points per 40', 'Points per 40 minutes', R('pts40'))}</div>
<div class="row">${rateBoard('Rebounds per 40', 'Rebounds per 40 minutes', R('reb40'))}${rateBoard('Assists per 40', 'Assists per 40 minutes', R('ast40'))}</div>`;
const defenseSection = `<h2 class="sec-title" id="defense">Defense</h2>
<p class="muted sec-sub">Advanced defensive stats. Steal, block and defensive rebound % estimate how many of the chances available while the player was on the court he converted.</p>
<div class="row">${rateBoard('Steal %', 'Share of opponent possessions ending in his steal while he plays', R('stlPct'))}${rateBoard('Block %', "Share of opponent 2-point shots he blocked while he plays", R('blkPct'))}</div>
<div class="row">${rateBoard('Defensive rebound %', 'Share of available defensive rebounds he grabbed while he plays', R('drebPct'))}${rateBoard('Stocks per 40', 'Steals + blocks per 40 minutes', R('stocks40'))}</div>
${OFT.size ? `<div class="row">${teamOfBoard()}${rateBoard('Offensive fouls drawn', 'Charges and other offensive fouls drawn, season total. <a href="charges.html"><strong>Full list →</strong></a>', (p) => OFP.get(p.id) || null, { fmt: (v) => String(Math.round(v)), pool: players })}</div>` : ''}
${PBP ? `<div class="row">${rateBoard('On-court defense', 'Points allowed per 100 possessions by his team with him on the court. Lower is better. At least 300 possessions on the court.', (p) => defOf(p.id)?.onDrtg ?? null, { asc: true, pool: players })}${rateBoard('Defensive on/off', 'How many fewer points per 100 possessions his team allows with him on the court than off it. At least 300 possessions on the court.', (p) => defOf(p.id)?.defSwing ?? null, { fmt: signed, pool: players })}</div>` : ''}`;
function teamOfBoard() {
  const rows = teams.map((t) => ({ t, e: OFT.get(t.code) })).filter((x) => x.e && x.e.gp).map((x) => ({ ...x, v: x.e.drawn / x.e.gp })).sort((a, b) => b.v - a.v);
  const top = rows[0]?.v || 1;
  return `<section class="card board open"><h2>Charges drawn — teams</h2><p class="muted">Offensive fouls drawn per game (charges, illegal screens, push-offs), from the play-by-play. Grey: offensive fouls the team commits per game. <a href="charges.html"><strong>Full list of every charge →</strong></a></p><ol>
${rows.map(({ t, e, v }, i) => `<li><span class="muted num">${i + 1}</span><div><a href="${teamHref(t.code)}">${badge(t.code, t.tv)} ${esc(titleCase(t.name))}</a> <span class="muted small">${e.drawn} in ${e.gp} games · commits ${f1(e.committed / e.gp)}</span><div class="bar"><span style="width:${(100 * v / top).toFixed(1)}%"></span></div></div><strong class="num">${v.toFixed(2)}</strong></li>`).join('')}
</ol></section>`;
}
// Composite boards (PRA, Stocks): each part gets its own colour.
const PARTS = { pra: [['ppg', 'Points', 'c1'], ['rpg', 'Rebounds', 'c2'], ['apg', 'Assists', 'c3']], stocks: [['spg', 'Steals', 'c1'], ['bpg', 'Blocks', 'c2']] };
function board(title, sub, key, fmt = f1) {
  const bid = regBoard({ val: (p) => p[key], fmt: '1', asc: false, all: false, parts: PARTS[key]?.map(([k, l, c]) => [k, l, c]) });
  const list = leaders(qual, key, Infinity);
  const top = list[0]?.[key] || 1;
  const parts = PARTS[key];
  const legend = parts ? `<div class="legend">${parts.map(([, l, c]) => `<span><i class="${c}"></i>${l}</span>`).join('')}</div>` : '';
  const bar = (p) => parts
    ? `<div class="bar stack" title="${esc(parts.map(([k, l]) => `${l} ${f1(p[k])}`).join(' · '))}">${parts.map(([k, , c]) => `<span class="${c}" style="width:${(100 * p[k] / top).toFixed(1)}%"></span>`).join('')}</div><div class="parts">${parts.map(([k, l, c]) => `<span class="${c}" title="${l}">${f1(p[k])}</span>`).join('')}</div>`
    : `<div class="bar"><span style="width:${(100 * p[key] / top).toFixed(1)}%"></span></div>`;
  return `<section class="card board" data-board="${bid}"><h2>${title}</h2><p class="muted">${sub}</p>${legend}<ol>
${list.map((p, i) => `<li${i >= 10 ? ' class="more"' : ''}><span class="muted num">${i + 1}</span><div><a href="${playerHref(p.id)}">${esc(p.name)}</a> <span class="muted">${esc(p.tv)}</span>${bar(p)}</div><strong class="num">${fmt(p[key])}</strong></li>`).join('')}
</ol>${moreBtn(list.length)}</section>`;
}


const lead = teams[0];
const topBy = (k) => leaders(qual, k, 1)[0];
const bestO = [...teams].sort((x, y) => y.ortg - x.ortg)[0], bestD = [...teams].sort((x, y) => x.drtg - y.drtg)[0];
const leaderTile = (k, label, sub) => {
  const p = topBy(k);
  if (!p) return '';
  return `<a class="tile" href="${playerHref(p.id)}"><span class="label">${label}</span><span class="big">${f1(p[k])}</span><span class="sub">${sub}</span>
<span class="chip hot">${esc(p.name)} · ${esc(p.tv)}</span></a>`;
};
const homeHero = cover({
  kicker: esc(roundLine),
  title: esc(cfg.seasonLabel),
  lede: lead ? `<strong>${esc(titleCase(lead.name))}</strong> lead the league at ${lead.w}–${lead.l}. ` +
    (topBy('pirpg') ? `<strong>${esc(topBy('pirpg').name)}</strong> tops the PIR chart at ${f1(topBy('pirpg').pirpg)} a game.` : '') : '',
  strip: [[info.games, 'games played'], [esc(bestO?.tv || ''), `best offense, ${f1(bestO?.ortg)}`], [esc(bestD?.tv || ''), `best defense, ${f1(bestD?.drtg)}`]],
  side: cfg.leagueLogo ? `<div class="side league-badge"><img src="${esc(cfg.leagueLogo)}" alt="${esc(cfg.leagueName)}" width="190" height="43"></div>` : ''
});
writePage(HOME, cfg.seasonLabel, `
<div class="tiles">
${leaderTile('ppg', 'Scoring', 'points per game, 1st in the league')}
${leaderTile('pirpg', 'All-round', 'PIR per game, 1st in the league')}
${leaderTile('rpg', 'Rebounding', 'rebounds per game, 1st in the league')}
${leaderTile('apg', 'Playmaking', 'assists per game, 1st in the league')}
</div>
${gamesSection}
${mvpSection}
${roundMvpSection}
<div class="row">
<section class="card"><h2>Standings</h2><p class="muted">Top 6 go to the playoffs, 7–10 to the play-in.</p>
<div class="scroll"><table class="standings"><thead><tr><th scope="col">#</th><th scope="col">Team</th><th scope="col" class="num">W–L</th><th scope="col" class="num" title="Points scored per 100 possessions">ORtg</th><th scope="col" class="num" title="Points allowed per 100 possessions">DRtg</th><th scope="col" class="num">Net</th></tr></thead>
<tbody>${standingsRows}</tbody></table></div>
<p class="muted small">Ranked by wins, then point difference. Official tiebreakers use head-to-head results.</p>
</section>
<section class="card wide"><h2>Who scores, who defends</h2><p class="muted">Right = better offense. Up = better defense. Dashed lines are the league average.</p>
${teamChart}<p class="hover-info" aria-live="polite"></p></section>
</div>
<div id="board-filter" class="card board-filter"></div>
<div class="row">
${board('Points', 'Per game', 'ppg')}
${board('PIR', 'Performance Index Rating per game', 'pirpg')}
</div>
<div class="row">
${board('PRA', 'Points + rebounds + assists per game', 'pra')}
${board('Stocks', 'Steals + blocks per game', 'stocks')}
</div>
<p class="muted small">${qualNote}</p>
${per40Section}
${defenseSection}
<script type="application/json" id="boards-data">${boardsJson()}</script>`, HOME, homeHero, { scripts: `<script src="mvp.js?v=${assetVersion()}" defer></script><script src="boards.js?v=${assetVersion()}" defer></script>` });


// Players page
const VIEWS = [
  { id: 'usage', label: 'Usage vs efficiency', x: 'usg', y: 'ts', xl: 'Usage rate %', yl: 'True shooting %' },
  { id: 'threes', label: '3-point volume vs accuracy', x: 'threeApg', y: 'threePct', xl: '3-point attempts per game', yl: '3P%', filter: (p) => p.totals.fga3 >= 15 },
  { id: 'scoring', label: 'Scoring vs playmaking', x: 'ppg', y: 'apg', xl: 'Points per game', yl: 'Assists per game' },
  { id: 'minutes', label: 'Minutes vs PIR', x: 'mpg', y: 'pirpg', xl: 'Minutes per game', yl: 'PIR per game' }
];
const playerCharts = VIEWS.map((v, i) => scatter(qual.filter(v.filter || (() => true)).map((p) => ({
  x: p[v.x], y: p[v.y],
  title: `${p.name} (${p.tv}): ${v.xl} ${f1(p[v.x])}, ${v.yl} ${f1(p[v.y])}`,
  attrs: { 'data-id': p.id, 'data-team': p.team }
})), { xLabel: v.xl, yLabel: v.yl, view: v.id, hidden: i > 0 })).join('');

const cols = [['name', 'Player', 's'], ['tv', 'Team', 's'], ['gp', 'GP'], ['mpg', 'MIN'], ['ppg', 'PTS'], ['rpg', 'REB'], ['apg', 'AST'], ['spg', 'STL'], ['bpg', 'BLK'], ['tpg', 'TOV'], ['pirpg', 'PIR'], ['pra', 'PRA'], ['fgPct', 'FG%'], ['threePct', '3P%'], ['ftPct', 'FT%'], ['ts', 'TS%'], ['usg', 'USG%']];
const sortedPlayers = [...players].sort((a, b) => b.ppg - a.ppg);
const playerRows = sortedPlayers.map((p) => `<tr id="${esc(p.id)}" data-team="${esc(p.team)}">${cols.map(([k, , t]) => t === 's'
  ? `<td data-v="${esc(p[k])}">${k === 'name' ? `<a href="${playerHref(p.id)}">${esc(p[k])}</a>` : esc(p[k])}</td>`
  : `<td class="num" data-v="${p[k].toFixed(3)}">${k === 'gp' ? p.gp : f1(p[k])}</td>`).join('')}</tr>`).join('');
const teamOptions = teams.slice().sort((a, b) => a.name.localeCompare(b.name)).map((t) => `<option value="${esc(t.code)}">${esc(titleCase(t.name))}</option>`).join('');

writePage('players.html', 'Players', `
<section class="card">
<div class="controls">
<div role="group" aria-label="Chart" class="tabs">${VIEWS.map((v, i) => `<button type="button" data-show="${v.id}" aria-pressed="${i === 0}">${v.label}</button>`).join('')}</div>
<label>Team <select id="team-filter"><option value="">All teams</option>${teamOptions}</select></label>
</div>
<div class="chart-row"><div class="charts">${playerCharts}</div>
<aside class="detail" aria-live="polite"><p class="muted">Hover or tab to a dot to see the player.</p></aside></div>
<p class="muted small">Chart: ${qualNote} 3-point chart: at least 15 attempts.</p>
</section>
<h2 class="sec-title" id="all-stats">All player stats</h2>
<div id="players-app"><noscript><div class="scroll"><table id="players"><thead><tr>${cols.map(([k, l, t]) => `<th scope="col"${t === 's' ? '' : ' class="num"'}>${l}</th>`).join('')}</tr></thead>
<tbody>${playerRows}</tbody></table></div></noscript><p class="muted">Loading player stats…</p></div>`, 'players.html', cover({ kicker: esc(roundLine), title: 'Players', lede: `${players.length} players have stepped on the court this season. Every stat we have — traditional, shooting, advanced, defense, on/off and impact, highs and profile — per game, totals or per 40 minutes. Filter by team, position, minutes or games, and click any column to sort.`, strip: [[qual.length, 'qualified for leaderboards'], [players.length, 'players used']], actions: `<a class="btn white" href="${cfg.root || ''}compare.html">Compare players →</a> <a class="btn white" href="${cfg.root || ''}recruit.html">Recruiting search →</a>` }), { scripts: `<script src="players.js?v=${assetVersion()}" defer></script>` });

// ---- Quarter splits (EuroLeague): every player's and team's season, quarter by quarter ----
// From the games whose play-by-play matches the box score: minutes and on-court points/possessions from the
// lineups, counting stats from the plays. Quarter 5 = all overtimes.
if (IS_EL && pbpOk.length) {
  const QF = ['g', 'secs', 'pf', 'pa', 'poss', 'pts', 'fgm2', 'fga2', 'fgm3', 'fga3', 'ftm', 'fta', 'oreb', 'dreb', 'ast', 'stl', 'tov', 'blk', 'blka', 'fl', 'fd'];
  const QI = Object.fromEntries(QF.map((k, i) => [k, i]));
  const EV = { '2FGM': [['pts', 2], ['fgm2', 1], ['fga2', 1]], '2FGA': [['fga2', 1]], '3FGM': [['pts', 3], ['fgm3', 1], ['fga3', 1]], '3FGA': [['fga3', 1]], FTM: [['pts', 1], ['ftm', 1], ['fta', 1]], FTA: [['fta', 1]],
    O: [['oreb', 1]], D: [['dreb', 1]], AS: [['ast', 1]], ST: [['stl', 1]], TO: [['tov', 1]], FV: [['blk', 1]], AG: [['blka', 1]], RV: [['fd', 1]], OF: [['fl', 1]] };
  const evOf = (type) => EV[type] || (/^CM/.test(type) ? [['fl', 1]] : null);
  const P = new Map(), T = new Map(), O = new Map(), teamOf = new Map();
  const cell = (map, id, q) => { if (!map.has(id)) map.set(id, {}); const m = map.get(id); return (m[q] ||= QF.map(() => 0)); };
  const qOf = (per) => Math.min(5, per);
  for (const { game, periodStints } of pbpOk) {
    const H = game.home.code, A = game.away.code;
    for (const side of [game.home, game.away]) for (const pl of side.players) teamOf.set(pl.id, side.code);
    const seen = new Set();
    for (const s of periodStints) {
      const q = qOf(s.period);
      for (const [ids, me, op, possMe, possOp] of [[s.home, H, A, s.possH, s.possA], [s.away, A, H, s.possA, s.possH]]) {
        const poss = (possMe + possOp) / 2;
        for (const id of ids) { const c = cell(P, id, q); c[QI.secs] += s.secs; c[QI.pf] += s.pts[me]; c[QI.pa] += s.pts[op]; c[QI.poss] += poss; if (!seen.has(id + '|' + q) && s.secs > 0) { seen.add(id + '|' + q); c[QI.g]++; } }
        const t = cell(T, me, q); t[QI.secs] += s.secs; t[QI.pf] += s.pts[me]; t[QI.pa] += s.pts[op]; t[QI.poss] += poss;
        if (!seen.has('T' + me + '|' + q)) { seen.add('T' + me + '|' + q); t[QI.g]++; }
      }
    }
    for (const [per, , side, pid, type] of playLog(game, rawPbp.get(game.gameCode)).plays) {
      const ev = evOf(type); if (!ev || !side) continue;
      const q = qOf(per), me = side === 'H' ? H : A, op = side === 'H' ? A : H;
      const t = cell(T, me, q), o = cell(O, op, q);
      for (const [k, v] of ev) { t[QI[k]] += v; o[QI[k]] += v; }
      if (pid) { const c = cell(P, pid, q); for (const [k, v] of ev) c[QI[k]] += v; }
    }
  }
  const nameOf = new Map(players.map((p) => [p.id, p]));
  const qData = {
    f: QF, games: pbpOk.length, total: games.length, hapoel: cfg.hapoelCode || 'HTA',
    players: [...P].filter(([id]) => nameOf.has(id)).map(([id, q]) => { const p = nameOf.get(id); return [p.name, p.tv, teamOf.get(id) || p.team, playerHref(id), q]; }),
    teams: [...T].map(([code, q]) => { const t = teams.find((x) => x.code === code); return [t ? titleCase(t.name) : code, code, crests.get(code) || null, `team-${safe(code)}.html`, q, O.get(code) || {}]; })
  };
  const tOpts = teams.slice().sort((a, b) => a.name.localeCompare(b.name)).map((t) => `<option value="${esc(t.code)}">${esc(titleCase(t.name))}</option>`).join('');
  writePage('quarter-split.html', 'Quarter splits', `<section class="card"><h2>Quarter splits</h2>
<p class="muted">Every player's and every team's EuroLeague season, quarter by quarter: pick one or more quarters and see the stats accumulated over the season. From the ${pbpOk.length} of ${games.length} games whose official play-by-play matches the box score (minutes, +/- and on-court ratings from the lineups; counting stats from the plays).</p>
<div class="filters qs-filters">
<div class="seg" role="group" aria-label="View"><button type="button" data-view="players" aria-pressed="true">Players</button><button type="button" data-view="teams" aria-pressed="false">Teams</button></div>
<div class="seg" role="group" aria-label="Quarters">${['Q1', 'Q2', 'Q3', 'Q4', 'OT'].map((l, i) => `<button type="button" data-q="${i + 1}" aria-pressed="${i === 0}">${l}</button>`).join('')}</div>
<div class="seg" role="group" aria-label="Show"><button type="button" data-mode="tot" aria-pressed="true">Totals</button><button type="button" data-mode="pg" aria-pressed="false">Per game</button><button type="button" data-mode="40" aria-pressed="false">Per 40</button></div>
<label>Team <select data-f="team"><option value="">All teams</option>${tOpts}</select></label>
<label>Min. minutes <input data-f="min" type="number" min="0" step="5" value="30" style="width:70px"></label>
<label>Min. games <input data-f="gp" type="number" min="0" value="3" style="width:60px"></label>
<label><input data-f="q" type="search" placeholder="Search player…"></label>
</div>
<p class="muted small" id="qs-note"></p>
<div class="scroll"><table class="qs-table"><thead></thead><tbody></tbody></table></div>
</section>
<script type="application/json" id="qs-data">${JSON.stringify(qData).replace(/</g, '\\u003c')}</script>`, 'quarter-split.html', null, { scripts: `<script src="quarter-split.js?v=${assetVersion()}" defer></script>` });
}

// ---- Clutch and after-timeout page ----
if (CLUTCH) {
  const sgn = (v) => (v == null || !Number.isFinite(v) ? '–' : (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(1));
  const pc = (m, a) => (a ? (100 * m / a).toFixed(1) : '–');
  const cell = (v, txt, cls = '') => `<td class="num ${cls}" data-v="${v == null || !Number.isFinite(v) ? -1e9 : v}">${txt}</td>`;
  const tcell = (txt, v = txt) => `<td data-v="${esc(String(v))}">${txt}</td>`;
  const head = (cols) => `<thead><tr>${cols.map(([l, num, tip]) => `<th scope="col"${num ? ' class="num"' : ''}${tip ? ` title="${esc(tip)}"` : ''}><button type="button">${l}</button></th>`).join('')}</tr></thead>`;
  const tname = (code) => { const t = teams.find((x) => x.code === code); return t ? titleCase(t.name) : code; };
  const crest = (code) => (crests.has(code) ? `<img class="crest small" src="${esc(crests.get(code))}" alt="" width="20" height="20"> ` : '');
  const CT = CLUTCH.teams.map((t) => ({ t, r: situRates({ secs: t.secs, poss: t.poss, possD: t.possD, pf: t.pf, pa: t.pa, box: t.box, opp: t.opp }) })).sort((a, b) => (b.t.w - b.t.l) - (a.t.w - a.t.l) || (b.r.net ?? -99) - (a.r.net ?? -99));
  const teamRows = CT.map(({ t, r }) => `<tr${t.code === (cfg.hapoelCode || 'HTA') ? ' class="hap-row"' : ''}>${tcell(`${crest(t.code)}<a href="${teamHref(t.code)}">${esc(tname(t.code))}</a>`, tname(t.code))}${cell(t.games, t.games)}${cell(t.w - t.l, `${t.w}–${t.l}`)}${cell(r.min, f1(r.min))}${cell(t.pf - t.pa, `${t.pf}–${t.pa}`)}${cell(r.ortg, f1(r.ortg))}${cell(r.drtg, f1(r.drtg))}${cell(r.net, sgn(r.net), r.net >= 0 ? 'pos' : 'neg')}${cell(r.efg, f1(r.efg))}${cell(r.efgD, f1(r.efgD))}${cell(r.tovPct, f1(r.tovPct))}${cell(r.ftr, f1(r.ftr))}${cell(t.box.ftm / (t.box.fta || 1), pc(t.box.ftm, t.box.fta))}</tr>`).join('');
  const CP = CLUTCH.players.filter((p) => nameOf.has(p.id)).map((p) => ({ p, b: p.box, reb: p.box.oreb + p.box.dreb })).sort((a, b) => b.b.pts - a.b.pts || b.p.secs - a.p.secs);
  const plRows = CP.map(({ p, b, reb }) => `<tr data-team="${esc(p.team)}"${p.team === (cfg.hapoelCode || 'HTA') ? ' class="hap-row"' : ''}>${tcell(`<a href="${playerHref(p.id)}">${esc(nameOf.get(p.id))}</a>`, nameOf.get(p.id))}${tcell(esc(teams.find((x) => x.code === p.team)?.tv || p.team), p.team)}${cell(p.games, p.games)}${cell(p.secs, f1(p.secs / 60))}${cell(b.pts, `<strong>${b.pts}</strong>`)}${cell(b.fgm2 + b.fgm3, `${b.fgm2 + b.fgm3}/${b.fga2 + b.fga3}`)}${cell((b.fgm2 + b.fgm3) / (b.fga2 + b.fga3 || 1), pc(b.fgm2 + b.fgm3, b.fga2 + b.fga3))}${cell(b.fgm3, `${b.fgm3}/${b.fga3}`)}${cell(b.ftm, `${b.ftm}/${b.fta}`)}${cell(reb, reb)}${cell(b.ast, b.ast)}${cell(b.tov, b.tov)}${cell(b.stl, b.stl)}${cell(b.blk, b.blk)}${cell(p.pm, sgn(p.pm).replace('.0', ''), p.pm >= 0 ? 'pos' : 'neg')}</tr>`).join('');
  let atoHtml = '';
  if (ATO) {
    const A = ATO.map((t) => ({ t, ppp: t.off.n ? t.off.pts / t.off.n : null, dppp: t.def.n ? t.def.pts / t.def.n : null, base: (teams.find((x) => x.code === t.code)?.ortg ?? 0) / 100 })).sort((a, b) => (b.ppp ?? 0) - (a.ppp ?? 0));
    atoHtml = `<section class="card" id="ato"><h2>After timeouts</h2>
<p class="muted">The first possession after a team's own timeout, when it has the ball: points per possession (PPP), how often it scores, turns it over, and how that compares with its normal offense (season points per possession). "Allowed" = opponents' first possession after <em>their</em> timeouts against this team.</p>
<div class="scroll"><table class="sortable">${head([['Team'], ['ATO poss', 1], ['Pts', 1], ['PPP', 1, 'Points per possession after own timeout'], ['Normal PPP', 1, 'Season points per possession'], ['Diff', 1], ['Score %', 1, 'Possessions with at least 1 point'], ['TO %', 1], ['FG', 1], ['3P', 1], ['Last 2 min', 1, 'ATO possessions in the last 2 minutes of Q4/OT: points / possessions'], ['Allowed PPP', 1, "Opponents' PPP after their own timeouts"]])}
<tbody>${A.map(({ t, ppp, dppp, base }) => `<tr${t.code === (cfg.hapoelCode || 'HTA') ? ' class="hap-row"' : ''}>${tcell(`${crest(t.code)}<a href="${teamHref(t.code)}">${esc(tname(t.code))}</a>`, tname(t.code))}${cell(t.off.n, t.off.n)}${cell(t.off.pts, t.off.pts)}${cell(ppp, ppp == null ? '–' : ppp.toFixed(2))}${cell(base, base.toFixed(2))}${cell(ppp == null ? null : ppp - base, ppp == null ? '–' : (ppp - base >= 0 ? '+' : '−') + Math.abs(ppp - base).toFixed(2), ppp != null && ppp >= base ? 'pos' : 'neg')}${cell(t.off.scored / (t.off.n || 1), pc(t.off.scored, t.off.n))}${cell(t.off.tov / (t.off.n || 1), pc(t.off.tov, t.off.n))}${cell(t.off.fgm / (t.off.fga || 1), `${t.off.fgm}/${t.off.fga}`)}${cell(t.off.fgm3 / (t.off.fga3 || 1), `${t.off.fgm3}/${t.off.fga3}`)}${cell(t.off.late.n ? t.off.late.pts / t.off.late.n : null, t.off.late.n ? `${t.off.late.pts}/${t.off.late.n}` : '–')}${cell(dppp, dppp == null ? '–' : dppp.toFixed(2), dppp != null && dppp <= 1 ? 'pos' : '')}</tr>`).join('')}</tbody></table></div>
</section>`;
  }
  writePage('clutch.html', 'Clutch & after timeouts', `<section class="card" id="clutch-teams"><h2>Clutch — teams</h2>
<p class="muted">Clutch = the last 5 minutes of the 4th quarter or overtime with the score within 5 points. From the ${pbpOk.length} of ${games.length} games whose official play-by-play matches the box score. Record = results of games that had clutch time. Ratings per 100 possessions in clutch time only. Click a column to sort.</p>
<div class="scroll"><table class="sortable">${head([['Team'], ['Games', 1], ['W–L', 1], ['MIN', 1], ['Score', 1, 'Points for–against in clutch time'], ['ORtg', 1], ['DRtg', 1], ['Net', 1], ['eFG%', 1], ['Opp eFG%', 1], ['TO%', 1], ['FT rate', 1], ['FT%', 1]])}<tbody>${teamRows}</tbody></table></div></section>
<section class="card" id="clutch-players"><h2>Clutch — players</h2>
<p class="muted">Every player's totals in clutch time. +/- = points scored minus allowed by his team while he was on the court in clutch time.</p>
<div class="scroll"><table class="sortable">${head([['Player'], ['Team'], ['GP', 1], ['MIN', 1], ['PTS', 1], ['FG', 1], ['FG%', 1], ['3P', 1], ['FT', 1], ['REB', 1], ['AST', 1], ['TOV', 1], ['STL', 1], ['BLK', 1], ['+/-', 1]])}<tbody>${plRows}</tbody></table></div></section>
${atoHtml}`, 'clutch.html', cover({ kicker: esc(roundLine), title: 'Clutch & after timeouts', lede: 'Who wins the close ones, who delivers in the last five minutes, and who draws up the best plays out of a timeout.' }));
}

// ---- Leaderboards (leaders.html + leaders.json): every game line, so any filter (rounds, home/away, wins/losses, last N, opponent, starters/bench) recomputes every stat ----
{
  const LK = ['pts', 'fgm2', 'fga2', 'fgm3', 'fga3', 'ftm', 'fta', 'oreb', 'dreb', 'ast', 'stl', 'tov', 'blk', 'blka', 'pf', 'fd', 'pir'];
  const todayISO = new Date().toISOString().slice(0, 10);
  const tIdx = new Map(teams.map((t, i) => [t.code, i]));
  const gl = games.slice().sort((a, b) => a.date.localeCompare(b.date) || a.gameCode - b.gameCode);
  const pIdx = new Map(), P = [];
  const r2 = (v) => Math.round(v * 100) / 100;
  const tg = [], pg = [], gtg = {}, gpg = {};
  // garbage time: from the first moment in the 4th quarter when the game is decided (20+ with ≤5:00 left, or 25+ with ≤8:00) and the lead never drops under 12 again
  const GT = { games: 0, neg: 0 };
  const garbage = (g) => {
    const raw = rawPbp.get(g.gameCode), pst = periodStintsOf.get(g.gameCode); if (!raw || !pst) return null;
    const plays = playLog(g, raw).plays; let start = null;
    for (let i = 0; i < plays.length; i++) {
      const p = plays[i], t = p[7]; if (t < 3 * CLOCK.q || t >= regEnd()) continue; const m = Math.abs(p[5] - p[6]), left = regEnd() - t;
      if (!((left <= 300 && m >= 20) || (left <= 480 && m >= 25))) continue;
      if (plays.slice(i).every((q) => Math.abs(q[5] - q[6]) >= 12)) { start = t; break; }
    }
    if (start == null) return null;
    const Z = () => Object.fromEntries(LK.map((k) => [k, 0])), P = new Map(), T = { H: Z(), A: Z() }, MIN = new Map(), PM = new Map();
    const add = (o, k, v = 1) => { o[k] += v; };
    for (const p of plays) {
      if (p[7] <= start) continue; const sd = p[2], id = p[3], ty = p[4]; if (sd !== 'H' && sd !== 'A') continue;
      const ks = { '2FGM': [['pts', 2], ['fgm2'], ['fga2']], '2FGA': [['fga2']], '3FGM': [['pts', 3], ['fgm3'], ['fga3']], '3FGA': [['fga3']], FTM: [['pts', 1], ['ftm'], ['fta']], FTA: [['fta']], O: [['oreb']], D: [['dreb']], AS: [['ast']], ST: [['stl']], TO: [['tov']], FV: [['blk']], AG: [['blka']], RV: [['fd']] }[ty]
        || (/^(CM|OF|CMU|CMD|CMT)/.test(ty) && ty !== 'CMTI' ? [['pf']] : null);
      if (!ks) continue;
      for (const [k, v = 1] of ks) { add(T[sd], k, v); if (id) { if (!P.has(id)) P.set(id, Z()); add(P.get(id), k, v); } }
      const pts = ty === '2FGM' ? 2 : ty === '3FGM' ? 3 : ty === 'FTM' ? 1 : 0;
      if (pts) { const oc = onCourtAt(pst, p[7] - 0.01); for (const x of oc.home || []) PM.set(x, (PM.get(x) || 0) + (sd === 'H' ? pts : -pts)); for (const x of oc.away || []) PM.set(x, (PM.get(x) || 0) + (sd === 'A' ? pts : -pts)); }
    }
    for (const sgm of pst) { if (sgm.start == null) continue; const a = Math.max(sgm.start, start), b = Math.min(sgm.start + sgm.secs, regEnd()); if (b <= a) continue; for (const x of [...sgm.home, ...sgm.away]) MIN.set(x, (MIN.get(x) || 0) + (b - a) / 60); }
    const pir = (o) => o.pts + o.oreb + o.dreb + o.ast + o.stl + o.blk + o.fd - ((o.fga2 - o.fgm2) + (o.fga3 - o.fgm3) + (o.fta - o.ftm) + o.tov + o.blka + o.pf);
    for (const o of [...P.values(), T.H, T.A]) o.pir = pir(o);
    return { P, T, MIN, PM, start };
  };
  gl.forEach((g, gi) => {
    const G = garbage(g); if (G) GT.games++;
    [[g.home, 0], [g.away, 1]].forEach(([s, side]) => {
      const tmin = s.players.reduce((a, p) => a + (p.min || 0), 0);
      if (G) { const sd = side ? 'A' : 'H', ids = new Set(s.players.map((p) => p.id)); const gm = [...G.MIN.entries()].filter(([id]) => ids.has(id)).reduce((a, [, v]) => a + v, 0); gtg[tg.length] = [r2(gm), ...LK.map((k) => G.T[sd][k])]; if (LK.some((k) => (s.totals[k] || 0) - G.T[sd][k] < 0 && k !== 'pir')) GT.neg++; }
      tg.push([gi, side, ...LK.map((k) => s.totals[k] || 0), r2(tmin)]);
      for (const p of s.players) {
        if (!(p.min > 0)) continue;
        if (!pIdx.has(p.id)) { const pr = players.find((q) => q.id === p.id); const pe = pr ? findPerson(peopleIndex, pr) : null; pIdx.set(p.id, P.length); P.push([p.id, p.name, playerHref(p.id), pe?.position || '', pe?.birthDate ? ageOn(pe.birthDate, todayISO) : null, pe?.height || null, pe?.country || '', String(p.number || pe?.dorsal || '')]); }
        if (G && (G.MIN.get(p.id) || G.P.has(p.id))) { const o = G.P.get(p.id) || Object.fromEntries(LK.map((k) => [k, 0])); gpg[pg.length] = [r2(Math.min(p.min, G.MIN.get(p.id) || 0)), G.PM.get(p.id) || 0, ...LK.map((k) => o[k] || 0)]; if (LK.some((k) => (p[k] || 0) - (o[k] || 0) < 0 && k !== 'pir' && k !== 'pf')) GT.neg++; }
        pg.push([pIdx.get(p.id), gi, side, p.starter ? 1 : 0, r2(p.min), p.pm || 0, ...LK.map((k) => p[k] || 0)]);
      }
    });
  });
  writeFileSync(join(OUT, 'leaders.json'), JSON.stringify({
    league: cfg.shortName || (IS_EL ? 'EuroLeague' : cfg.LEAGUE), keys: LK, hap: HAP_GAME_CODE || cfg.hapoelCode || 'HTA',
    teams: teams.map((t) => [t.code, titleCase(t.name), t.tv, crests.get(t.code) || '', teamHref(t.code)]),
    games: gl.map((g) => [g.gameCode, g.date, g.round || null, tIdx.get(g.home.code), tIdx.get(g.away.code), g.home.score, g.away.score, gameHref(g.gameCode)]),
    tg, p: P, pg, ...(GT.games ? { gtg, gpg, gtNote: `${GT.games} games had garbage time.` } : {})
  }));
  if (GT.games) console.log(`Garbage time: ${GT.games} games; lines that would go below zero: ${GT.neg}`);
  writePage('leaders.html', 'Leaderboards', `<div id="leaders-app"><p class="muted">Loading the leaderboards…</p></div>`, 'leaders.html',
    cover({ kicker: esc(roundLine), title: 'Leaderboards', lede: 'Players and teams, every stat — traditional, shooting, advanced, defense, opponents and four factors. Filter by rounds, home or away, wins or losses, the last N games, opponent, starters or bench, team, position, age, height and nationality: every number is recalculated. Per game, totals, per 40 minutes or per 100 possessions; table or top-10 boards; download as CSV.' }),
    { scripts: `<script src="leaders.js?v=${assetVersion()}" defer></script>` });
  copyFileSync('static/leaders.js', join(OUT, 'leaders.js'));
  writePage('monthly.html', 'Monthly development', '<section class="card"><div id="monthly-app"><p class="muted">Loading…</p></div></section>', 'monthly.html',
    cover({ kicker: esc(roundLine), title: 'Monthly development', lede: 'Every player’s numbers month by month — who is improving and who is fading.' }), { scripts: `<script src="monthly.js?v=${assetVersion()}" defer></script>` });
  copyFileSync('static/monthly.js', join(OUT, 'monthly.js'));
  console.log(`✓ Leaderboards: ${P.length} players, ${pg.length} player-games, ${tg.length} team-games`);
}
// ---- Player stats tool data (player-stats.json): everything we have for every player ----
{
  const logsAll = playerGameLogs(games);
  const isQ = new Set(qual.map((q) => q.id));
  const todayISO = new Date().toISOString().slice(0, 10);
  const r2 = (v) => (v == null || !Number.isFinite(v) ? null : Math.round(v * 100) / 100);
  const TK = ['pts', 'fgm2', 'fga2', 'fgm3', 'fga3', 'ftm', 'fta', 'oreb', 'dreb', 'reb', 'ast', 'stl', 'tov', 'blk', 'blka', 'pf', 'fd', 'pir'];
  const out = players.map((p) => {
    const person = findPerson(peopleIndex, p), rt = RATES.get(p.id), o = PBP?.onoff.get(p.id), lg = logsAll.get(p.id) || [];
    let pb = null;
    if (o && o.on.poss > 0) {
      const off = { poss: o.teamTot.poss - o.on.poss, pf: o.teamTot.pf - o.on.pf, pa: o.teamTot.pa - o.on.pa };
      const onO = 100 * o.on.pf / o.on.poss, onD = 100 * o.on.pa / o.on.poss;
      const offO = off.poss > 0 ? 100 * off.pf / off.poss : null, offD = off.poss > 0 ? 100 * off.pa / off.poss : null;
      pb = [r2(o.on.secs / 60), r2(o.on.poss), r2(onO), r2(onD), r2(offO), r2(offD), r2(IMPACT?.values.get(p.id) ?? null), r2(APM?.values.get(p.id) ?? null), r2(IMPACT_OD?.o.get(p.id) ?? null), r2(IMPACT_OD?.d.get(p.id) ?? null)];
    }
    const dd = lg.filter((g) => [g.line.pts, g.line.reb, g.line.ast, g.line.stl, g.line.blk].filter((v) => v >= 10).length >= 2).length;
    const td = lg.filter((g) => [g.line.pts, g.line.reb, g.line.ast, g.line.stl, g.line.blk].filter((v) => v >= 10).length >= 3).length;
    const hi = (k) => (lg.length ? Math.max(...lg.map((g) => g.line[k])) : null);
    return [p.name, p.tv, p.team, playerHref(p.id), person?.position || '', person?.height || null, person?.weight || null, person ? ageOn(person.birthDate, todayISO) : null, person?.country || '', p.number || person?.dorsal || '',
      p.gp, p.gs, r2(p.totalMin), p.totalPm, isQ.has(p.id) ? 1 : 0, TK.map((k) => p.totals[k]), r2(p.usg),
      rt ? [r2(rt.ctx.oppPoss), r2(rt.ctx.opp2a), r2(rt.ctx.drebCh), r2(rt.ctx.orebCh), r2(rt.ctx.rebCh), r2(rt.ctx.teamFgm)] : null,
      pb, [OFP.get(p.id) || 0, OFC.get(p.id) || 0], [dd, td, lg.filter((g) => g.line.pts >= 20).length, hi('pts'), hi('reb'), hi('ast'), hi('pir')], p.teams.length > 1 ? 1 : 0];
  });
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, 'player-stats.json'), JSON.stringify({
    note: `${info.games} games, ${roundLine.toLowerCase()}.`, tk: TK, pbpGames: pbpOk.length, games: info.games,
    teams: teams.slice().sort((a, b) => a.name.localeCompare(b.name)).map((t) => [t.code, titleCase(t.name), crests.get(t.code) || null]),
    players: out
  }));
}


// ---- Pre-game scouting report data (pregame/<team>.json): everything the printed report needs, per opponent ----
if ((IS_EL || LEAGUE === 'il') && HAP_GAME_CODE) {
  const todayISO = new Date().toISOString().slice(0, 10);
  const r1 = (v) => (v == null || !Number.isFinite(v) ? null : Math.round(v * 10) / 10);
  const TK = ['pts', 'fgm2', 'fga2', 'fgm3', 'fga3', 'ftm', 'fta', 'oreb', 'dreb', 'reb', 'ast', 'stl', 'tov', 'blk', 'pf'];
  const side = (g, c) => (g.home.code === c ? g.home : g.away), other = (g, c) => (g.home.code === c ? g.away : g.home);
  const splitOf = (c) => {
    const G = games.filter((g) => g.home.code === c || g.away.code === c);
    const agg = (L, me) => { const t = Object.fromEntries(TK.map((k) => [k, 0])); for (const g of L) { const x = me ? side(g, c) : other(g, c); for (const k of TK) t[k] += x.totals[k] || 0; } return { n: L.length, t }; };
    const W = G.filter((g) => side(g, c).score > other(g, c).score), Lo = G.filter((g) => side(g, c).score < other(g, c).score), H = G.filter((g) => g.home.code === c), A = G.filter((g) => g.away.code === c);
    const out = {}; for (const [k, L] of [['all', G], ['w', W], ['l', Lo], ['h', H], ['a', A]]) out[k] = { off: agg(L, true), def: agg(L, false) };
    return out;
  };
  const lineOf = (p) => { const person = findPerson(peopleIndex, p); return { id: p.id, n: p.name, no: p.number || person?.dorsal || '', pos: person?.position || '', ht: person?.height || null, age: person ? ageOn(person.birthDate, todayISO) : null, gp: p.gp, gs: p.gs, min: r1(p.totalMin), t: TK.map((k) => p.totals[k] || 0) }; };
  // Automatic scouting points, written like the staff's report ("Label - text"), from every number we have:
  // role and starts, availability, form, shooting by zone against the league, playmaking, rebounding, defense, on/off.
  const LOGS = playerGameLogs(games);
  const ZG = ['rim', 'paint', 'mid', 'c3', 'ab3'], ZL = { rim: 'at the rim', paint: 'in the paint (floaters, short shots)', mid: 'from mid-range', c3: 'from the corners', ab3: 'from above-the-break threes' };
  const lgZ = Object.fromEntries(ZG.map((z) => { const L = ALLSHOTS.filter((x) => x.xy && x.z && groupOf(x.z) === z); return [z, L.length ? L.filter((x) => x.made).length / L.length : null]; }));
  const bullets = (p, team) => {
    const s = p.totals, g = p.gp || 1, out = [], f = (v) => (v).toFixed(1), pc = (m, a) => (a ? (100 * m / a).toFixed(1) : '0.0');
    const mates = players.filter((q) => q.team === team && q.gp >= 3);
    const lead = (k, per) => mates.length && mates.every((q) => q.id === p.id || (q.totals[k] / q.gp) <= s[k] / g) && s[k] / g >= per;
    const tpa = s.fga3 / g, tpm = s.fgm3 / g, tp = s.fga3 ? 100 * s.fgm3 / s.fga3 : 0, twa = s.fga2 / g, tw = s.fga2 ? 100 * s.fgm2 / s.fga2 : 0, fta = s.fta / g;
    // role, starts and availability
    const TG = games.filter((x) => x.home.code === team || x.away.code === team).sort((a, b) => b.date.localeCompare(a.date));
    const lineIn = (x) => (x.home.code === team ? x.home : x.away).players.find((q) => q.id === p.id);
    let miss = 0; for (const x of TG) { const l = lineIn(x); if (l && l.min > 0) break; miss++; }
    const last = TG.length ? lineIn(TG[0]) : null;
    if (p.gs >= Math.max(3, 0.7 * p.gp)) out.push(`Starter - ${p.gs} starts in ${p.gp} games, ${f(p.mpg)} MIN a game${last && last.min > 0 && !last.starter ? ' — came off the bench last game' : ''}`);
    else if (p.gs === 0 && p.mpg >= 15 && p.ppg >= 8) out.push(`Sixth Man - instant offense off the bench: ${f(p.ppg)} PTS in ${f(p.mpg)} MIN`);
    else if (p.gs > 0 && last?.starter) out.push(`Rotation Starter - started last game (${p.gs} starts in ${p.gp} games)`);
    if (miss >= 1 && p.gp >= 2) out.push(`Availability - did not play in the last ${miss === 1 ? 'game' : miss + ' games'} — check the injury report`);
    // form: last 3 games against the season
    const lg = (LOGS.get(p.id) || []).filter((x) => x.line.min > 0).slice(0, 3);
    if (lg.length >= 3 && p.gp >= 6) { const l3 = lg.reduce((a, x) => a + x.line.pts, 0) / 3; if (l3 - p.ppg >= 4) out.push(`In Form - ${f(l3)} PTS in his last 3 games (season ${f(p.ppg)})`); else if (p.ppg - l3 >= 4) out.push(`Cold Lately - ${f(l3)} PTS in his last 3 games (season ${f(p.ppg)})`); }
    if (lead('pts', 8)) out.push(`Main Scorer - Team leader in points (${f(s.pts / g)} PPG)`);
    // shooting
    if (tpa >= 4 && tp < 32) out.push(`Shoots A Lot, Misses A Lot - ${f(tpa)} 3PA a game at only ${pc(s.fgm3, s.fga3)}% — go under screens, live with his three`);
    else if (tpa >= 4) out.push(`Volume Shooter - ${f(tpa)} 3PA a game at ${pc(s.fgm3, s.fga3)}% (${f(tpm)} 3PM/G) — run him off the line`);
    else if (tpa >= 1.5 && s.fga3 >= 12 && tp >= 37) out.push(`Good Shooter - ${pc(s.fgm3, s.fga3)} 3PT% on ${f(tpm)} 3PM/G — respect his shot`);
    else if (tpa >= 1.5 && s.fga3 >= 12 && tp < 30) out.push(`Streaky Shooter - ${pc(s.fgm3, s.fga3)} 3PT% on ${f(tpa)} 3PA/G — can go under screens`);
    else if (p.mpg >= 12 && tpa < 0.7) out.push(`Not A Shooter - ${s.fga3} 3PA all season — help off him, stay between him and the basket`);
    if (twa >= 3 && tw >= 58) out.push(`Efficient Finisher - ${pc(s.fgm2, s.fga2)} 2PT% on ${f(s.fgm2 / g)} 2PM/G`);
    else if (twa >= 3 && tw < 45) out.push(`Struggles Inside - ${pc(s.fgm2, s.fga2)} 2PT% on ${f(twa)} 2PA/G — make him finish in traffic`);
    const sh = ALLSHOTS.filter((x) => x.pid === p.id && x.xy && x.z);
    if (sh.length >= 25) {
      const zs = ZG.map((z) => { const L = sh.filter((x) => groupOf(x.z) === z), m = L.filter((x) => x.made).length; return { z, a: L.length, m, d: L.length && lgZ[z] != null ? 100 * (m / L.length - lgZ[z]) : 0 }; });
      const best = zs.filter((x) => x.a >= 8 && x.d >= 8).sort((a, b) => b.d - a.d)[0], worst = zs.filter((x) => x.a >= 8 && x.d <= -10).sort((a, b) => a.d - b.d)[0];
      const fav = zs.slice().sort((a, b) => b.a - a.a)[0];
      out.push(`Shot Diet - ${Math.round(100 * fav.a / sh.length)}% of his shots ${ZL[fav.z]}; ${Math.round(100 * sh.filter((x) => x.is3).length / sh.length)}% threes (${sh.length} shots)`);
      if (best) out.push(`Hot Zone - ${best.m}/${best.a} ${ZL[best.z]} (${Math.round(100 * best.m / best.a)}%, league ${Math.round(100 * lgZ[best.z])}%) — take it away`);
      if (worst) out.push(`Cold Zone - ${worst.m}/${worst.a} ${ZL[worst.z]} (${Math.round(100 * worst.m / worst.a)}%) — give him this shot`);
    }
    if (fta >= 3) out.push(`Gets To The Line - ${f(fta)} FTA/G (${pc(s.ftm, s.fta)}% FT) — no cheap fouls`);
    if (s.fta >= 12 && 100 * s.ftm / s.fta < 65) out.push(`Weak FT Shooter - ${pc(s.ftm, s.fta)}% — foul candidate late`);
    // playmaking, rebounding, defense
    if (s.ast / g >= 3) out.push(`Playmaker - ${f(s.ast / g)} AST / ${f(s.tov / g)} TO a game — make him a scorer`);
    else if (s.tov / g >= 2) out.push(`TO Alert - ${f(s.tov / g)} turnovers a game — pressure his dribble`);
    if (s.oreb / g >= 1.5) out.push(`OREB Threat - ${f(s.oreb / g)} OR/G in ${f(p.mpg)} MIN — box him out every shot`);
    if (lead('stl', 0.7)) out.push(`STL Alert - Team leader in steals (${f(s.stl / g)} in ${f(p.mpg)} MIN) — strong with the ball`);
    else if (s.stl / g >= 1.2) out.push(`Active Hands - ${f(s.stl / g)} steals a game`);
    if (s.blk / g >= 0.7) out.push(`Rim Protector - ${f(s.blk / g)} blocks a game — pull him away from the basket`);
    if (s.pf / g >= 3) out.push(`Foul Trouble - ${f(s.pf / g)} fouls a game — attack him early`);
    const o = PBP?.onoff?.get(p.id);
    if (o && o.on.poss >= 150 && o.teamTot.poss - o.on.poss >= 100) { const net = (x) => 100 * (x.pf - x.pa) / x.poss; const sw = net(o.on) - net({ poss: o.teamTot.poss - o.on.poss, pf: o.teamTot.pf - o.on.pf, pa: o.teamTot.pa - o.on.pa }); if (Math.abs(sw) >= 12) out.push(`${sw > 0 ? 'Key Player' : 'Weak Link'} - team is ${sw > 0 ? 'much better' : 'much worse'} with him on the court (${sw > 0 ? '+' : ''}${f(sw)} per 100)`); }
    return out.slice(0, 8);
  };
  const boxOf = (g, c) => { const me = side(g, c), op = other(g, c); return { c: g.gameCode, date: g.date, home: g.home.code === c, opp: titleCase(op.name), oppCode: op.code, oppCrest: crests.get(op.code) || null, us: me.score, them: op.score, q: [me.quarters, op.quarters],
    pl: me.players.filter((x) => x.min > 0 || x.starter).sort((a, b) => b.pts - a.pts || b.min - a.min).map((x) => [x.number || '', x.name, r1(x.min), x.pts, x.fgm2, x.fga2, x.fgm3, x.fga3, x.ftm, x.fta, x.ast, x.tov, x.oreb, x.reb, x.stl, x.blk, x.pf, x.pm, x.starter ? 1 : 0, x.id, x.pir ?? null, x.dreb ?? null]),
    tot: [me.totals.pts, me.totals.fgm2, me.totals.fga2, me.totals.fgm3, me.totals.fga3, me.totals.ftm, me.totals.fta, me.totals.ast, me.totals.tov, me.totals.oreb, me.totals.reb, me.totals.stl, me.totals.blk, me.totals.pf],
    otot: [op.totals.pts, op.totals.fgm2, op.totals.fga2, op.totals.fgm3, op.totals.fga3, op.totals.ftm, op.totals.fta, op.totals.ast, op.totals.tov, op.totals.oreb, op.totals.reb, op.totals.stl, op.totals.blk, op.totals.pf] }; };
  const hapSplit = splitOf(HAP_GAME_CODE), hapRoster = players.filter((q) => q.team === HAP_GAME_CODE && !hapGone(q.name)).sort((a, b) => b.totalMin - a.totalMin).map(lineOf);
  const hapGames = games.filter((g) => g.home.code === HAP_GAME_CODE || g.away.code === HAP_GAME_CODE).sort((a, b) => b.date.localeCompare(a.date)).map((g) => boxOf(g, HAP_GAME_CODE));
  mkdirSync(join(OUT, 'pregame'), { recursive: true });
  const index = [];
  for (const t of teams) {
    if (t.code === HAP_GAME_CODE) continue;
    const G = games.filter((g) => g.home.code === t.code || g.away.code === t.code).sort((a, b) => b.date.localeCompare(a.date));
    const nx = upcoming.find((u) => (u.h.code === t.code || u.a.code === t.code) && (u.h.code === HAP_GAME_CODE || u.a.code === HAP_GAME_CODE));
    const roster = players.filter((q) => q.team === t.code).sort((a, b) => b.totalMin - a.totalMin);
    const pl = roster.map((p) => ({ ...lineOf(p), b: bullets(p, t.code), shots: (() => { const sh = ALLSHOTS.filter((x) => x.pid === p.id && x.xy); return sh.length >= 8 ? { m: sh.filter((x) => x.made).length, a: sh.length, svg: courtSvg(sh, { mode: 'zones', league: ALLSHOTS, title: p.name }) } : null; })() }));
    let pf5 = null; try { const P = probableFive(t.code); if (P) pf5 = { ids: P.five.map((c) => c.id), conf: P.conf }; } catch { /* optional */ }
    const D = { lg: LEAGUE, comp: IS_EL ? 'EuroLeague' : 'Winner League', code: t.code, name: titleCase(t.name), tv: t.tv || t.code, crest: crests.get(t.code) || null, hapCrest: crests.get(HAP_GAME_CODE) || null, w: t.w, l: t.l, updated: todayISO,
      next: nx ? { utc: nx.utc, r: nx.r, home: nx.h.code === HAP_GAME_CODE, venue: nx.venue ? titleCase(nx.venue) : '' } : null,
      tk: TK, players: pl, split: splitOf(t.code), hap: { split: hapSplit, roster: hapRoster, games: hapGames },
      recent: G.slice(0, 8).map((g) => { const me = side(g, t.code), op = other(g, t.code); return { date: g.date, opp: titleCase(op.name), home: g.home.code === t.code, us: me.score, them: op.score, q: [me.quarters, op.quarters] }; }),
      games: G.map((g) => boxOf(g, t.code)), pf5 };
    writeFileSync(join(OUT, 'pregame', `${safe(t.code)}.json`), JSON.stringify(D));
    index.push([t.code, titleCase(t.name), crests.get(t.code) || null, nx?.utc || null]);
  }
  writeFileSync(join(OUT, 'pregame', 'index.json'), JSON.stringify({ teams: index.sort((a, b) => String(a[3] || '9').localeCompare(String(b[3] || '9'))) }));
  console.log(`✓ Pre-game report data: ${index.length} opponents`);
}

// Teams page
const TEAM_SPLITS = teamSplits(games, teams);
// Hapoel Tel Aviv as the reference team in every team report (same league; otherwise its EuroLeague numbers).
const CMP = [['Points', 'ppg', true], ['Points allowed', 'oppg', false], ['Offensive rating', 'ortg', true], ['Defensive rating', 'drtg', false], ['Net rating', 'net', true], ['Pace', 'pace', null],
  ['eFG%', 'efg', true], ['True shooting %', 'ts', true], ['Turnovers / 100', 'tov100', false], ['Offensive rebound %', 'orebPct', true], ['Free-throw rate', 'ftr', true],
  ['Opp eFG%', 'efgD', false], ['Forced turnovers / 100', 'tov100D', true], ['Defensive rebound %', 'drebPct', true], ['Opp free-throw rate', 'ftrD', false],
  ['2P%', 'twoPct', true], ['3P%', 'threePct', true], ['3-point rate', 'threeRate', null], ['FT%', 'ftPct', true], ['Assist rate', 'astRate', true],
  ['Opp 2P%', 'twoPctD', false], ['Opp 3P%', 'threePctD', false], ['Opp 3-point rate', 'threeRateD', null], ['Rebounds', 'rpg', true], ['Assists', 'apg', true], ['Steals', 'spg', true], ['Blocks', 'bpg', true]];
const HAP_CODE = IS_EL ? (cfg.hapoelCode || 'HTA') : teams.find((t) => /hapoel/i.test(t.name) && /tel[ -]?aviv/i.test(t.name))?.code;
let HAP = HAP_CODE && teams.some((t) => t.code === HAP_CODE) ? { t: teams.find((t) => t.code === HAP_CODE), label: `Hapoel Tel Aviv (${IS_EL ? 'EuroLeague' : cfg.shortName || cfg.leagueName})`, same: true } : null;
if (IS_EL && HAP) { mkdirSync(OUT, { recursive: true }); writeFileSync(join(OUT, 'hapoel-ref.json'), JSON.stringify({ team: Object.fromEntries(['w', 'l', 'gp', ...CMP.map((c) => c[1])].map((k) => [k, HAP.t[k]])) })); }
if (!HAP) { try { const j = JSON.parse(readFileSync(join('site', 'hapoel-ref.json'))); HAP = { t: j.team, label: 'Hapoel Tel Aviv (EuroLeague)', same: false }; } catch { /* no reference yet */ } }
const splitOf = (code, gs) => (gs.length ? teamTable(gs).find((x) => x.code === code) || null : null);
// ---- Before / after splits (e.g. a coach change): config.splits = [{ team, from, title, before, after }] ----
const SPLITS = (cfg.splits || []).filter((s) => teams.some((t) => t.code === s.team));
const splitHref = (s) => `team-${safe(s.team)}-split-${s.from}.html`;
// Hapoel: wins against losses (EuroLeague and Winner League), on the same comparison page.
const WL_SPECS = HAP_GAME_CODE ? [{ team: HAP_GAME_CODE, wl: true, title: 'Wins vs losses', href: `team-${safe(HAP_GAME_CODE)}-wins-losses.html` }] : [];
for (const S of [...SPLITS.map((x) => ({ ...x, href: splitHref(x) })), ...WL_SPECS]) {
  const t = teams.find((x) => x.code === S.team); if (!t) continue; const TN = titleCase(t.name);
  const all = games.filter((g) => g.home.code === S.team || g.away.code === S.team).sort((a, b) => a.date.localeCompare(b.date) || a.gameCode - b.gameCode);
  const isWin = (g) => (g.home.code === S.team ? g.home.score > g.away.score : g.away.score > g.home.score);
  const A = S.wl ? all.filter(isWin) : all.slice(0, S.from - 1), B = S.wl ? all.filter((g) => !isWin(g)) : all.slice(S.from - 1);
  if (!A.length || !B.length) continue;
  const lA = S.wl ? `Wins (${A.length})` : S.before || `Games 1–${A.length}`, lB = S.wl ? `Losses (${B.length})` : S.after || `Games ${S.from}–${all.length}`;
  const cA = S.wl ? 'Wins' : 'Before', cB = S.wl ? 'Losses' : 'After', cD = S.wl ? 'Diff' : 'Change', flip = !!S.wl; // in wins vs losses the difference is wins minus losses
  const tA = splitOf(S.team, A), tB = splitOf(S.team, B);
  const setA = new Set(A.map((g) => g.gameCode)), setB = new Set(B.map((g) => g.gameCode));
  const pA = pbpOk.filter((e) => setA.has(e.game.gameCode)), pB = pbpOk.filter((e) => setB.has(e.game.gameCode));
  const fA = pA.length ? flowExtras(pA).find((x) => x.code === S.team) : null, fB = pB.length ? flowExtras(pB).find((x) => x.code === S.team) : null;
  const shA = ALLSHOTS.filter((x) => setA.has(x.g)), shB = ALLSHOTS.filter((x) => setB.has(x.g));
  const fbPg = (list, n) => list.filter((x) => x.team === S.team && x.made && x.fb).reduce((s, x) => s + (x.is3 ? 3 : 2), 0) / n;
  const paintPg = (list, n, side = 'team') => list.filter((x) => x[side] === S.team && x.made && !x.is3 && (x.z === 'rim' || x.z === 'paint')).length * 2 / n;
  const wl = (gs) => gs.reduce((s, g) => s + ((g.home.code === S.team ? g.home.score > g.away.score : g.away.score > g.home.score) ? 1 : 0), 0);
  const wA = wl(A), wB = wl(B);
  // rows: [label, a, b, decimals, higher is better (true/false/null), a text, b text]
  const row = ([label, a, b, dp = 1, good = true, ta, tb]) => {
    if (a == null || b == null || !Number.isFinite(a) || !Number.isFinite(b)) return '';
    const tot = Math.abs(a) + Math.abs(b) || 1, wa = (100 * Math.abs(a) / tot).toFixed(1);
    const bt = good == null || Math.abs(a - b) < 0.05 ? '' : (good ? a > b : a < b) ? 'h' : 'a';
    const d = flip ? a - b : b - a;
    return `<div class="cmp ${bt ? 'b-' + bt : ''}"><span class="v h">${ta ?? a.toFixed(dp)}</span><span class="lab">${label}${good == null ? '' : ` <small class="${(good ? d > 0 : d < 0) ? 'pos' : 'neg'}">${d > 0 ? '+' : d < 0 ? '−' : ''}${Math.abs(d).toFixed(dp)}</small>`}</span><span class="v a">${tb ?? b.toFixed(dp)}</span><div class="split"><i style="width:${wa}%"></i><i style="width:${(100 - wa).toFixed(1)}%"></i></div></div>`;
  };
  const K = (k) => [tA[k], tB[k]];
  const groups = [
    ['Results', [S.wl ? null : ['Win %', 100 * wA / A.length, 100 * wB / B.length, 0, true, `${wA}–${A.length - wA}`, `${wB}–${B.length - wB}`], ['Points', ...K('ppg')], ['Points allowed', ...K('oppg'), 1, false], ['Point differential', tA.ppg - tA.oppg, tB.ppg - tB.oppg]]],
    ['Efficiency', [['Offensive rating', ...K('ortg')], ['Defensive rating', ...K('drtg'), 1, false], ['Net rating', ...K('net')], ['Pace', ...K('pace'), 1, null]]],
    ['Offense', [['eFG%', ...K('efg')], ['True shooting %', ...K('ts')], ['2P%', ...K('twoPct')], ['3P%', ...K('threePct')], ['3-point rate', ...K('threeRate'), 1, null], ['Free-throw rate', ...K('ftr')], ['Turnovers / 100', ...K('tov100'), 1, false], ['Offensive rebound %', ...K('orebPct')], ['Assist rate', ...K('astRate')]]],
    ['Defense', [['Opp eFG%', ...K('efgD'), 1, false], ['Opp 2P%', ...K('twoPctD'), 1, false], ['Opp 3P%', ...K('threePctD'), 1, false], ['Opp 3-point rate', ...K('threeRateD'), 1, null], ['Forced turnovers / 100', ...K('tov100D')], ['Defensive rebound %', ...K('drebPct')], ['Opp free-throw rate', ...K('ftrD'), 1, false]]],
    ['How the points came (per game)', [
      fA && fB ? ['Points off turnovers', fA.offTO / fA.games, fB.offTO / fB.games] : null, fA && fB ? ['Second-chance points', fA.second / fA.games, fB.second / fB.games] : null,
      shA.length && shB.length ? ['Fast-break points', fbPg(shA, A.length), fbPg(shB, B.length)] : null, shA.length && shB.length ? ['Points in the paint', paintPg(shA, A.length), paintPg(shB, B.length)] : null,
      fA && fB ? ['Opp points off turnovers', fA.offTOA / fA.games, fB.offTOA / fB.games, 1, false] : null, fA && fB ? ['Opp second-chance points', fA.secondA / fA.games, fB.secondA / fB.games, 1, false] : null,
      shA.length && shB.length ? ['Opp points in the paint', paintPg(shA, A.length, 'opp'), paintPg(shB, B.length, 'opp'), 1, false] : null,
      fA && fB ? ['Runs of 8+ (for – against)', fA.runs / fA.games - fA.runsA / fA.games, fB.runs / fB.games - fB.runsA / fB.games, 1, true, `${(fA.runs / fA.games).toFixed(1)} – ${(fA.runsA / fA.games).toFixed(1)}`, `${(fB.runs / fB.games).toFixed(1)} – ${(fB.runsA / fB.games).toFixed(1)}`] : null
    ].filter(Boolean)]
  ];
  // average margin per quarter in each set of games
  const qMargin = (gs, qi) => { let m = 0, k = 0; for (const g of gs) { const me = g.home.code === S.team ? g.home : g.away, op = g.home.code === S.team ? g.away : g.home; if (me.quarters?.length > qi && op.quarters?.length > qi) { m += me.quarters[qi] - op.quarters[qi]; k++; } } return k ? m / k : null; };
  groups.push(['Quarter by quarter (average margin)', [0, 1, 2, 3].map((qi) => { const a = qMargin(A, qi), b = qMargin(B, qi); return a == null || b == null ? null : [`Q${qi + 1}`, a, b, 1, true, (a > 0 ? '+' : '') + a.toFixed(1), (b > 0 ? '+' : '') + b.toFixed(1)]; }).filter(Boolean)]);
  // home / away and close games inside each set
  const where = (gs) => { const h = gs.filter((g) => g.home.code === S.team).length; const close = gs.filter((g) => Math.abs(g.home.score - g.away.score) <= 5).length; return `${h} home · ${gs.length - h} away · ${close} decided by 5 or less`; };
  // the opponents' best individual games (wins vs losses: who hurt us)
  const oppBest = (gs) => gs.flatMap((g) => { const op = g.home.code === S.team ? g.away : g.home; return op.players.filter((p) => p.min > 0).map((p) => ({ p, g, op })); }).sort((x, y) => y.p.pir - x.p.pir || y.p.pts - x.p.pts).slice(0, 8)
    .map(({ p, g, op }) => `<tr><td><a href="${playerHref(p.id)}">${esc(p.name)}</a> <span class="muted small">${esc(op.tv)}</span></td><td class="num"><a href="${gameHref(g.gameCode)}">${esc(fmtDate(g.date))}</a></td><td class="num"><strong>${p.pts}</strong></td><td class="num">${p.fgm2 + p.fgm3}/${p.fga2 + p.fga3}</td><td class="num">${p.reb}</td><td class="num">${p.ast}</td><td class="num"><strong>${p.pir}</strong></td></tr>`).join('');
  const oppSec = S.wl ? `<section class="card"><h2>Opponents who hurt Hapoel</h2><p class="muted">The best individual games against Hapoel (by PIR), in its losses and in its wins.</p><div class="r-two">${[[lB, B], [lA, A]].map(([l, gs]) => `<div><h3>In ${esc(l.toLowerCase())}</h3><table class="rtab"><thead><tr><th>Player</th><th class="num">Date</th><th class="num">PTS</th><th class="num">FG</th><th class="num">REB</th><th class="num">AST</th><th class="num">PIR</th></tr></thead><tbody>${oppBest(gs)}</tbody></table></div>`).join('')}</div></section>` : '';
  // lineups in each set of games (5, 4, 3 and 2 players), filtered on the page by splitlineups.js
  const luData = (() => {
    const side = (list) => { const out = { 5: {}, 4: {}, 3: {}, 2: {} }; for (const e of list) { const sd = e.game.home.code === S.team ? 'H' : 'A'; for (const k of [5, 4, 3, 2]) for (const u of gameUnits(e.game, e.stints, k)[sd]) { const key = u.ids.slice().sort().join(','); const o = out[k][key] ||= [0, 0, 0, 0, 0, 0]; o[0] += u.secs; o[1] += u.pf; o[2] += u.pa; o[3] += u.poss; o[4] += u.oposs; o[5]++; } } for (const k of [5, 4, 3, 2]) for (const key of Object.keys(out[k])) out[k][key] = out[k][key].map((v, i) => (i === 5 ? v : Math.round(v * 10) / 10)); return out; };
    const ids = new Set(); for (const e of [...pA, ...pB]) { const sd = e.game.home.code === S.team ? e.game.home : e.game.away; for (const p of sd.players) ids.add(p.id); }
    return { a: cA, b: cB, gA: pA.length, gB: pB.length, names: Object.fromEntries([...ids].map((id) => [id, nameOf.get(id) || id])), A: side(pA), B: side(pB) };
  })();
  // players: role before and after
  const plA = new Map(playerTable(A).filter((p) => p.team === S.team).map((p) => [p.id, p])), plB = new Map(playerTable(B).filter((p) => p.team === S.team).map((p) => [p.id, p]));
  const ids = [...new Set([...plA.keys(), ...plB.keys()])].sort((x, y) => (plB.get(y)?.mpg || 0) - (plB.get(x)?.mpg || 0) || (plA.get(y)?.mpg || 0) - (plA.get(x)?.mpg || 0));
  const cellPair = (a, b, k, dp = 1, flag = 3) => { const x = a?.[k], y = b?.[k]; const d = x != null && y != null ? (flip ? x - y : y - x) : null; return `<td class="num muted">${x == null ? '–' : x.toFixed(dp)}</td><td class="num"><strong>${y == null ? '–' : y.toFixed(dp)}</strong></td><td class="num ${d == null ? '' : d >= flag ? 'pos' : d <= -flag ? 'neg' : ''}">${d == null ? (S.wl ? '–' : x == null ? 'new' : 'out') : (d > 0 ? '+' : d < 0 ? '−' : '') + Math.abs(d).toFixed(dp)}</td>`; };
  const plRows = ids.map((id) => { const a = plA.get(id), b = plB.get(id); return `<tr><td><a href="${playerHref(id)}">${esc(nameOf.get(id) || id)}</a></td><td class="num muted">${a ? `${a.gp} (${a.gs})` : '–'}</td><td class="num">${b ? `${b.gp} (${b.gs})` : '–'}</td>${cellPair(a, b, 'mpg', 1, 4)}${cellPair(a, b, 'ppg', 1, 3)}${cellPair(a, b, 'pirpg', 1, 3)}${cellPair(a, b, 'pmpg', 1, 4)}</tr>`; }).join('');
  // rotation heat maps and starting fives
  const rotTable = (list, n) => { const R = rotationOf(list, S.team); const pl = R.players.filter((x) => x.mpg >= 3).sort((a, b) => (b.share[0] - a.share[0]) || (b.mpg - a.mpg)); return pl.length ? `<div class="scroll"><table class="rot"><thead><tr><th>Player</th><th class="num">MIN</th>${Array.from({ length: regEnd() / 60 }, (_, m) => `<th class="rot-m${m % (CLOCK.q / 60) === 0 ? ' rot-q' : ''}">${m % (CLOCK.q / 60) === 0 ? 'Q' + (m / (CLOCK.q / 60) + 1) : ''}</th>`).join('')}</tr></thead><tbody>${pl.map((x) => `<tr><td>${esc(nameOf.get(x.id) || x.id)}</td><td class="num">${f1(x.mpg)}</td>${x.share.map((v, m) => `<td class="rot-c${m % (CLOCK.q / 60) === 0 ? ' rot-q' : ''}" style="--a:${Math.min(1, v).toFixed(2)}" title="minute ${m + 1}: ${Math.round(100 * v)}% of games"></td>`).join('')}</tr>`).join('')}</tbody></table></div><p class="muted small">${R.games} of ${n} games with lineups from the play-by-play.</p>` : '<p class="muted">No lineup data.</p>'; };
  const starters = (gs) => { const m = new Map(); for (const g of gs) { const me = g.home.code === S.team ? g.home : g.away; const k = me.players.filter((p) => p.starter).map((p) => p.id).sort().join(','); m.set(k, (m.get(k) || 0) + 1); } return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, n]) => `<li>${k.split(',').map((id) => esc(nameOf.get(id) || id)).join(' · ')} <span class="muted">× ${n}</span></li>`).join(''); };
  const gameList = (gs, off) => gs.map((g, i) => { const home = g.home.code === S.team, me = home ? g.home : g.away, op = home ? g.away : g.home, w = me.score > op.score; return `<tr><td class="muted">${i + 1 + off}</td><td>${esc(fmtDate(g.date))}</td><td>${home ? 'vs' : 'at'} ${esc(titleCase(op.name))}</td><td class="${w ? 'pos' : 'neg'}"><a href="${gameHref(g.gameCode)}">${w ? 'W' : 'L'} ${me.score}–${op.score}</a></td></tr>`; }).join('');
  const zone = (sh) => zoneRows(sh.filter((x) => x.team === S.team), ALLSHOTS);
  const zA = shA.length ? zone(shA) : null, zB = shB.length ? zone(shB) : null;
  const body = `<div class="split-page"><p class="no-print" style="margin:0 0 12px"><button type="button" class="btn" id="print-btn">Download as PDF</button> <span class="muted small">Opens the print window: choose “Save as PDF”.</span></p>
<header class="print-only split-ph"><div class="r-kicker">Hapoel Tel Aviv · ${esc(TN)}</div><h1>${esc(S.title || 'Before and after')}</h1><div class="r-meta">${esc(lA)}: ${wA}–${A.length - wA} · ${esc(lB)}: ${wB}–${B.length - wB} · Data through ${esc(fmtDate(info.lastDate))}</div></header>
<section class="card"><h2>${esc(TN)}: ${esc(lA)} vs ${esc(lB)}</h2>
<div class="perf-head split-head"><span>${esc(lA)}<small>${S.wl ? where(A) : `${A.length} games · ${wA}–${A.length - wA}`}</small></span><span>${esc(S.title || 'Before and after')}</span><span>${esc(lB)}<small>${S.wl ? where(B) : `${B.length} games · ${wB}–${B.length - wB}`}</small></span></div>
${groups.map(([g, rows]) => `<h3 class="cmp-grp">${g}</h3>${rows.filter(Boolean).map(row).join('')}`).join('')}
<p class="muted small">Per game and per 100 possessions. The small number under each label is the change (${S.wl ? 'wins minus losses; green = better in wins' : `green = better since game ${S.from}`}). Bars: share of the two periods; red marks the better one. ${B.length} games is a small sample.</p></section>
${zA && zB ? `<section class="card"><h2>Shot profile</h2><div class="shot-two"><figure><figcaption><strong>${esc(lA)}</strong></figcaption>${courtSvg(shA.filter((x) => x.team === S.team), { mode: 'zones', league: ALLSHOTS, title: lA })}</figure><figure><figcaption><strong>${esc(lB)}</strong></figcaption>${courtSvg(shB.filter((x) => x.team === S.team), { mode: 'zones', league: ALLSHOTS, title: lB })}</figure></div>
<div class="scroll"><table><thead><tr><th>Zone</th><th class="num">FG% ${cA.toLowerCase()}</th><th class="num">FG% ${cB.toLowerCase()}</th><th class="num">Share ${cA.toLowerCase()}</th><th class="num">Share ${cB.toLowerCase()}</th><th class="num">${S.wl ? 'Share: wins − losses' : 'Change in share'}</th></tr></thead><tbody>${zA.map((r, i) => { const b = zB[i], d = flip ? r.share - b.share : b.share - r.share; return `<tr><td>${r.label}</td><td class="num muted">${r.pct == null ? '–' : r.pct.toFixed(1)} <small>${r.m}/${r.a}</small></td><td class="num"><strong>${b.pct == null ? '–' : b.pct.toFixed(1)}</strong> <small>${b.m}/${b.a}</small></td><td class="num muted">${r.share.toFixed(1)}%</td><td class="num"><strong>${b.share.toFixed(1)}%</strong></td><td class="num">${d > 0 ? '+' : d < 0 ? '−' : ''}${Math.abs(d).toFixed(1)}</td></tr>`; }).join('')}</tbody></table></div><p class="muted small">Zone colours compare with the league average in each zone. Share = part of all field-goal attempts.</p></section>` : ''}
<section class="card"><h2>${S.wl ? 'Players — in wins and in losses' : 'Players — role before and after'}</h2><div class="scroll"><table class="split-pl"><thead><tr><th rowspan="2">Player</th><th colspan="2" class="grp">GP (starts)</th><th colspan="3" class="grp">Minutes</th><th colspan="3" class="grp">Points</th><th colspan="3" class="grp">PIR</th><th colspan="3" class="grp">+/-</th></tr><tr><th class="num">${cA}</th><th class="num">${cB}</th>${`<th class="num">${cA}</th><th class="num">${cB}</th><th class="num">${cD}</th>`.repeat(4)}</tr></thead><tbody>${plRows}</tbody></table></div><p class="muted small">${S.wl ? `Per game, in Hapoel's wins and in its losses. Diff = wins minus losses (green: he does more in wins). Sorted by minutes in losses.` : `Per game. "new" = did not play in the first period; "out" = has not played since game ${S.from}. Sorted by minutes in the second period.`}</p></section>
${oppSec}
<section class="card" id="split-lineups"><h2>Lineups — ${esc(cA.toLowerCase())} and ${esc(cB.toLowerCase())}</h2><div id="sl-app"><p class="muted">Loading…</p></div><script type="application/json" id="sl-data">${JSON.stringify(luData).replace(/</g, '\\u003c')}</script></section>
<section class="card"><h2>Starting fives</h2><div class="r-two"><div><h3>${esc(lA)}</h3><ol>${starters(A)}</ol></div><div><h3>${esc(lB)}</h3><ol>${starters(B)}</ol></div></div></section>
<section class="card"><h2>Rotation pattern</h2><h3>${esc(lA)}</h3>${rotTable(pA, A.length)}<h3>${esc(lB)}</h3>${rotTable(pB, B.length)}<p class="muted small">Each square is one minute of the game; the darker, the more often the player was on the court in that minute.</p></section>
<section class="card"><h2>Games</h2><div class="r-two"><div><h3>${esc(lA)}</h3><table class="rtab"><tbody>${gameList(A, 0)}</tbody></table></div><div><h3>${esc(lB)}</h3><table class="rtab"><tbody>${gameList(B, A.length)}</tbody></table></div></div></section>
<p class="print-only muted small">Hapoel Tel Aviv · official EuroLeague box scores, play-by-play and shot locations</p></div>`;
  writePage(S.href, `${TN} — ${S.title || 'before and after'}`, body, 'teams.html', cover({ kicker: esc(TN), title: S.title || 'Before and after', lede: `${esc(lA)} against ${esc(lB)}: results, efficiency, how the points came, shot profile, roles, starting fives and rotation.`, strip: [[`${wA}–${A.length - wA}`, lA], [`${wB}–${B.length - wB}`, lB]], actions: `<a class="btn white" href="#" onclick="window.print();return false">Download as PDF</a> <a class="btn white" href="${teamHref(S.team)}">${esc(TN)} team page</a> <a class="btn white" href="team-${safe(S.team)}-report.html">Team report</a>` }), { scripts: `<script>document.getElementById('print-btn').addEventListener('click', () => window.print());</script><script src="splitlineups.js?v=${assetVersion()}" defer></script>` });
}
const tcols = [['name', 'Team', 's'], ['gp', 'GP'], ['w', 'W'], ['l', 'L'], ['ppg', 'PTS'], ['oppg', 'OPP'], ['ortg', 'ORtg'], ['drtg', 'DRtg'], ['net', 'Net'], ['pace', 'Pace'], ['ts', 'TS%'], ['efg', 'eFG%'], ['tov100', 'TOV/100'], ['orebPct', 'OREB%']];
{
  const splits = teamSplits(games, teams);
  writeFileSync(join(OUT, 'teams.json'), JSON.stringify({
    note: `${info.games} games, ${roundLine.toLowerCase()}. Calculated from ${cfg.sourceText}.`,
    teams: teams.map((t) => ({ code: t.code, tv: t.tv, name: titleCase(t.name), crest: crests.get(t.code) || null, href: teamHref(t.code), gp: t.gp, w: t.w, l: t.l, raw: t.raw, split: splits[t.code] }))
  }));
  // A simple table stays in the page for browsers without JavaScript.
  const tcols = [['name', 'Team', 's'], ['gp', 'GP'], ['w', 'W'], ['l', 'L'], ['ppg', 'PTS'], ['oppg', 'OPP'], ['ortg', 'ORtg'], ['drtg', 'DRtg'], ['net', 'Net'], ['pace', 'Pace']];
  writePage('teams.html', 'Teams', `<div id="teams-app"><p class="muted">Loading team stats…</p></div>
<noscript><section class="card"><div class="scroll"><table><thead><tr>${tcols.map(([, l]) => `<th scope="col">${l}</th>`).join('')}</tr></thead><tbody>${teams.map((t) => `<tr>${tcols.map(([k, , ty]) => ty === 's' ? `<td><a href="${teamHref(t.code)}">${esc(titleCase(t.name))}</a></td>` : `<td class="num">${['gp', 'w', 'l'].includes(k) ? t[k] : f1(t[k])}</td>`).join('')}</tr>`).join('')}</tbody></table></div></section></noscript>`,
    'teams.html', cover({ kicker: esc(roundLine), title: 'Teams', lede: 'Every team stat: traditional, opponents, advanced, four factors, shooting profile and splits. Per game, totals or per 100 possessions, coloured by league rank. Click a team for its scouting report.', strip: [[teams.length, 'clubs'], [f1(avg(teams, 'ortg')), 'league ORtg'], [f1(avg(teams, 'pace')), 'possessions per 40 min']] }),
    { scripts: `<script src="teams.js?v=${assetVersion()}" defer></script>` });
}
// Team rankings: every box-score stat per game with the league rank as a coloured badge.
writePage('rankings.html', 'Team rankings', `<div id="rank-app" data-hap="${esc(HAP_GAME_CODE || '')}" data-league="${IS_EL ? 'EuroLeague' : 'Winner League'}" data-round="${esc(roundLine)}"><p class="muted">Loading team rankings…</p></div>`,
  'rankings.html', cover({ kicker: esc(roundLine), title: 'Team rankings', lede: 'Every team, every box-score stat per game with its league rank. Green = top of the league, red = bottom. Switch to opponent stats to see what each team allows. Click a column to sort.', strip: [[teams.length, 'clubs'], [info.games, 'games']] }),
  { scripts: `<script src="rankings.js?v=${assetVersion()}" defer></script>` });

// Scouting page for every team
function scoutNotes(t, roster, qa) {
  const notes = [];
  const top = (k) => t.ranks[k] <= 3, bottom = (k) => t.ranks[k] > N - 3;
  const say = (cond, text) => { if (cond) notes.push(text); };
  say(top('threeRate'), `Shoots a lot of threes: ${f1(t.threeRate)}% of their shots are threes (${ord(t.ranks.threeRate)} in the league).`);
  say(bottom('threeRate'), `Rarely shoots threes: only ${f1(t.threeRate)}% of their shots (${ord(t.ranks.threeRate)}). They attack inside.`);
  say(top('threePct'), `Dangerous from outside: ${f1(t.threePct)}% from three (${ord(t.ranks.threePct)}).`);
  say(bottom('threePct'), `Struggles from outside: ${f1(t.threePct)}% from three (${ord(t.ranks.threePct)}).`);
  say(top('orebPct'), `Crashes the offensive glass: grabs ${f1(t.orebPct)}% of their own misses (${ord(t.ranks.orebPct)}). Box out.`);
  say(bottom('orebPct'), `Doesn't chase offensive rebounds: ${f1(t.orebPct)}% (${ord(t.ranks.orebPct)}).`);
  say(top('tov100'), `Takes care of the ball: ${f1(t.tov100)} turnovers per 100 possessions (${ord(t.ranks.tov100)}).`);
  say(bottom('tov100'), `Turnover-prone: ${f1(t.tov100)} turnovers per 100 possessions (${ord(t.ranks.tov100)}). Pressure the ball.`);
  say(top('tov100D'), `Forces turnovers: opponents give it away ${f1(t.tov100D)} times per 100 possessions (${ord(t.ranks.tov100D)}).`);
  say(top('ftr'), `Gets to the line: ${f1(t.ftr)} free throws per 100 shots (${ord(t.ranks.ftr)}). Avoid cheap fouls.`);
  say(top('ftrD'), `Rarely fouls: opponents get only ${f1(t.ftrD)} free throws per 100 shots (${ord(t.ranks.ftrD)}).`);
  say(top('pace'), `Plays fast: ${f1(t.pace)} possessions per 40 minutes (${ord(t.ranks.pace)}).`);
  say(bottom('pace'), `Plays slow: ${f1(t.pace)} possessions per 40 minutes (${ord(t.ranks.pace)}).`);
  say(top('drtg'), `Elite defense: allows ${f1(t.drtg)} points per 100 possessions (${ord(t.ranks.drtg)}).`);
  say(bottom('drtg'), `Weak defense: allows ${f1(t.drtg)} points per 100 possessions (${ord(t.ranks.drtg)}).`);
  say(top('ortg'), `Elite offense: scores ${f1(t.ortg)} points per 100 possessions (${ord(t.ranks.ortg)}).`);
  say(top('threePctD'), `Defends the three-point line well: opponents shoot ${f1(t.threePctD)}% (${ord(t.ranks.threePctD)}).`);
  say(bottom('threePctD'), `Gives up threes: opponents shoot ${f1(t.threePctD)}% from three against them (${ord(t.ranks.threePctD)}).`);
  if (qa) {
    const best = [...qa].sort((a, b) => b.margin - a.margin)[0];
    const worst = [...qa].sort((a, b) => a.margin - b.margin)[0];
    notes.push(`Best quarter: Q${best.q} (${signed(best.margin)} per game on average). Worst quarter: Q${worst.q} (${signed(worst.margin)}).`);
  }
  const reg = roster.filter((p) => p.mpg >= 10);
  const byUsg = [...reg].sort((a, b) => b.usg - a.usg)[0];
  if (byUsg) notes.push(`Main option: ${byUsg.name}, who uses ${f1(byUsg.usg)}% of possessions when on court (${f1(byUsg.ppg)} points, ${f1(byUsg.ts)} TS%).`);
  const shooter = reg.filter((p) => p.threeApg >= 2).sort((a, b) => b.threePct - a.threePct)[0];
  if (shooter) notes.push(`Best volume shooter: ${shooter.name}, ${f1(shooter.threePct)}% on ${f1(shooter.threeApg)} threes per game.`);
  const glass = [...reg].sort((a, b) => b.rpg - a.rpg)[0];
  if (glass) notes.push(`Top rebounder: ${glass.name}, ${f1(glass.rpg)} per game.`);
  const creator = [...reg].sort((a, b) => b.apg - a.apg)[0];
  if (creator) notes.push(`Main playmaker: ${creator.name}, ${f1(creator.apg)} assists per game.`);
  return notes;
}

const factorRow = (label, k, kd, hint) => `<tr><th scope="row">${label}${hint ? ` <span class="muted">${hint}</span>` : ''}</th>
<td class="num">${f1(curTeam[k])} ${rankTag(curTeam.ranks[k])}</td><td class="num muted">${f1(lg(k))}</td>
<td class="num">${kd ? `${f1(curTeam[kd])} ${rankTag(curTeam.ranks[kd])}` : '–'}</td><td class="num muted">${kd ? f1(lg(kd)) : '–'}</td></tr>`;
let curTeam;

for (const t of teams) {
  curTeam = t;
  const list = teamGames(games, t.code);
  const qa = quarterAverages(list);
  const roster = players.filter((p) => p.team === t.code).sort((a, b) => b.totalMin - a.totalMin);
  const notes = scoutNotes(t, roster, qa);
  const last5 = list.slice(0, 5).map((g) => (g.win ? 'W' : 'L')).join(' ');
  const form = list.slice(0, 5).reverse().map((g) => `<span class="form ${g.win ? 'w' : 'l'}" title="${g.win ? 'Win' : 'Loss'} ${g.isHome ? 'vs' : 'at'} ${esc(g.opp.tv)} ${g.for}–${g.against}">${g.win ? 'W' : 'L'}</span>`).join('');
  const best = Object.entries(t.ranks).filter(([k]) => ['ortg', 'drtg', 'net', 'efg', 'efgD', 'tov100D', 'orebPct', 'drebPct', 'threePct', 'twoPct'].includes(k)).sort((a, b) => a[1] - b[1])[0];
  const LBL = { ortg: 'offense', drtg: 'defense', net: 'net rating', efg: 'shooting (eFG%)', efgD: 'shooting defense', tov100D: 'forcing turnovers', orebPct: 'offensive rebounding', drebPct: 'defensive rebounding', threePct: '3-point shooting', twoPct: '2-point shooting' };
  const nameOf = new Map(players.map((q) => [q.id, q.name]));
  const short = (id) => { const n = nameOf.get(id) || id; const parts = n.split(' '); return parts.length > 1 ? parts.slice(1).join(' ') : n; };
  const sg = (v) => (v == null ? '–' : (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(1));
  let lineupCard = '', onoffTeamCard = '';
  if (PBP) {
    const L = PBP.lineups.filter((l) => l.team === t.code && l.secs >= 300).sort((a, b) => b.secs - a.secs).slice(0, 12);
    if (L.length) lineupCard = `<section class="card"><h2>Lineups</h2><p class="muted">Five-man groups with at least 5 minutes together, most used first. Ratings are points per 100 possessions.</p>
<div class="scroll"><table><thead><tr><th scope="col">Lineup</th><th scope="col" class="num">MIN</th><th scope="col" class="num">Poss</th><th scope="col" class="num">ORtg</th><th scope="col" class="num">DRtg</th><th scope="col" class="num">Net</th></tr></thead><tbody>
${L.map((l) => { const o = l.poss ? 100 * l.pf / l.poss : 0, d = l.poss ? 100 * l.pa / l.poss : 0; return `<tr><td class="team">${l.ids.map((id) => `<a href="${playerHref(id)}">${esc(short(id))}</a>`).join('<span class="muted"> · </span>')}</td><td class="num">${f1(l.secs / 60)}</td><td class="num">${Math.round(l.poss)}</td><td class="num">${f1(o)}</td><td class="num">${f1(d)}</td><td class="num ${o - d >= 0 ? 'pos' : 'neg'}">${sg(o - d)}</td></tr>`; }).join('')}
</tbody></table></div><p class="muted small">Lineups with few minutes swing a lot from game to game. Treat them as clues, not verdicts. <a href="lineups.html?team=${encodeURIComponent(t.code)}"><strong>Open the full lineups tool →</strong></a></p></section>`;
    const R = roster.map((q) => ({ q, oo: onOffOf(q.id), imp: IMPACT?.values.get(q.id) })).filter((x) => x.oo);
    if (R.length) onoffTeamCard = `<section class="card"><h2>With and without</h2><p class="muted">Team margin per 100 possessions with each player on the court and on the bench (games he played), and his impact rating.</p>
<div class="scroll"><table><thead><tr><th scope="col">Player</th><th scope="col" class="num">MIN on</th><th scope="col" class="num">On</th><th scope="col" class="num">Off</th><th scope="col" class="num">Swing</th><th scope="col" class="num">Impact</th></tr></thead><tbody>
${R.map(({ q, oo, imp }) => `<tr><td><a href="${playerHref(q.id)}">${esc(q.name)}</a></td><td class="num">${Math.round(oo.onMin)}</td><td class="num">${sg(oo.onNet)}</td><td class="num">${sg(oo.offNet)}</td><td class="num ${oo.swing == null ? '' : oo.swing >= 0 ? 'pos' : 'neg'}">${sg(oo.swing)}</td><td class="num">${imp == null ? '–' : sg(imp)}</td></tr>`).join('')}
</tbody></table></div></section>`;
  }
  const BOXK = ['pts', 'fgm2', 'fga2', 'fgm3', 'fga3', 'ftm', 'fta', 'oreb', 'dreb', 'reb', 'ast', 'stl', 'tov', 'blk', 'blka', 'pf', 'fd', 'pir'];
  const boxJson = JSON.stringify({
    keys: BOXK,
    players: Object.fromEntries(players.filter((q) => list.some((g) => (g.isHome ? games.find((x) => x.gameCode === g.gameCode).home : games.find((x) => x.gameCode === g.gameCode).away).players.some((pl) => pl.id === q.id))).map((q) => [q.id, [q.name, playerHref(q.id)]])),
    games: list.map((g) => {
      const gm = games.find((x) => x.gameCode === g.gameCode), me = g.isHome ? gm.home : gm.away;
      return { h: g.isHome ? 1 : 0, w: g.win ? 1 : 0, d: g.date, o: g.opp.tv, on: titleCase(g.opp.name || '') || g.opp.tv, f: g.for, a: g.against,
        team: BOXK.map((k) => me.totals[k]), min: me.teamMinutes || 200, pm: g.for - g.against,
        p: me.players.filter((pl) => pl.min > 0).map((pl) => [pl.id, pl.starter ? 1 : 0, +pl.min.toFixed(2), pl.pm, ...BOXK.map((k) => pl[k])]) };
    })
  }).replace(/</g, '\\u003c');
  const teamHero = cover({
    crumbs: `<a href="teams.html">Teams</a> / Scouting report`,
    kicker: best && best[1] <= 3 ? `${ord(best[1])} in the league in ${LBL[best[0]]}` : `${ord(t.rank)} in the standings`,
    title: esc(titleCase(t.name)),
    meta: `<span>${t.w}–${t.l}</span><span class="sep">/</span><span>${ord(t.rank)} in the standings</span><span class="sep">/</span><span>Home ${t.home} · Away ${t.away}</span><span class="sep">/</span><span class="formrow">${form}</span>`,
    strip: [[f1(t.ortg), `ORtg · ${ord(t.ranks.ortg)}`], [f1(t.drtg), `DRtg · ${ord(t.ranks.drtg)}`], [signed(t.net), `Net · ${ord(t.ranks.net)}`], [f1(t.pace), `Pace · ${ord(t.ranks.pace)}`]],
    side: coverCrest(t.code),
    actions: `<a class="btn white" href="team-${safe(t.code)}-report.html">Generate team report</a>${SPLITS.filter((x) => x.team === t.code).map((x) => ` <a class="btn white" href="${splitHref(x)}">${esc(x.title || 'Before and after')}</a>`).join('')}${WL_SPECS.filter((x) => x.team === t.code).map((x) => ` <a class="btn white" href="${x.href}">Wins vs losses</a>`).join('')}${t.code === HAP_GAME_CODE ? ` <a class="btn white" href="team-${safe(t.code)}-benchmark.html">Against the top 10</a>` : ''}`
  });
  // ---- Printable team report ----
  {
    const sp = TEAM_SPLITS[t.code] || {};
    const todayISO = new Date().toISOString().slice(0, 10);
    const pctS = (m, a) => (a ? f1(100 * m / a) : '–');
    const rk = (k) => (t.ranks?.[k] ? `<span class="rk ${t.ranks[k] <= 3 ? 'rk-top' : t.ranks[k] > N - 3 ? 'rk-bot' : ''}">${ord(t.ranks[k])}</span>` : '');
    const stat = (label, v, k) => `<div class="rs"><span>${label}</span><b>${v}</b>${k ? rk(k) : ''}</div>`;
    const gameOf = (code) => games.find((x) => x.gameCode === code);
    // Last 5 games for "form" stats and starting fives
    const last5 = list.slice(0, 5);
    const last5Lines = new Map();
    for (const g of last5) { const gm = gameOf(g.gameCode), me = g.isHome ? gm.home : gm.away; for (const p of me.players) { if (!(p.min > 0)) continue; if (!last5Lines.has(p.id)) last5Lines.set(p.id, { gp: 0, min: 0, pts: 0, pir: 0 }); const a = last5Lines.get(p.id); a.gp++; a.min += p.min; a.pts += p.pts; a.pir += p.pir; } }
    const starters = last5.map((g) => { const gm = gameOf(g.gameCode), me = g.isHome ? gm.home : gm.away; return { g, ids: me.players.filter((p) => p.starter).map((p) => p.id) }; });
    const startCount = new Map(); for (const s of starters) for (const id of s.ids) startCount.set(id, (startCount.get(id) || 0) + 1);
    const startKey = (ids) => [...ids].sort().join(',');
    const sameFive = starters.length ? starters.filter((s) => startKey(s.ids) === startKey(starters[0].ids)).length : 0;
    const nm = (id) => nameOf.get(id) || id;
    // Personnel
    const R = roster.filter((p) => p.gp > 0).map((p) => {
      const person = findPerson(peopleIndex, p), s = p.totals, oo = onOffOf(p.id), imp = IMPACT?.values.get(p.id), l5 = last5Lines.get(p.id), rt = RATES.get(p.id);
      return { p, person, s, oo, imp, l5, rt, age: person ? ageOn(person.birthDate, todayISO) : null };
    });
    const per = (v, gp) => (gp ? f1(v / gp) : '–');
    const keyPoints = (x) => {
      const { p, s, rt } = x, out = [];
      const tpa = s.fga3 / p.gp, fta = s.fta / p.gp, astTo = s.tov ? s.ast / s.tov : s.ast;
      if (tpa >= 4) out.push(`Volume 3-pt shooter: ${f1(tpa)} attempts a game at ${pctS(s.fgm3, s.fga3)}%`);
      else if (tpa >= 2 && s.fga3 >= 15 && 100 * s.fgm3 / s.fga3 >= 40) out.push(`Efficient from three: ${pctS(s.fgm3, s.fga3)}% on ${f1(tpa)} a game`);
      else if (p.mpg >= 15 && tpa < 0.7) out.push('Rarely shoots threes — plays inside the arc');
      if (fta >= 4) out.push(`Gets to the line: ${f1(fta)} FTA a game (${pctS(s.ftm, s.fta)}%)`);
      if (s.fta >= 15 && 100 * s.ftm / s.fta < 65) out.push(`Weak free-throw shooter: ${pctS(s.ftm, s.fta)}% — foul candidate`);
      if (p.apg >= 4 && astTo >= 2) out.push(`Playmaker: ${f1(p.apg)} assists, ${f1(astTo)} AST/TO`);
      else if (p.tpg >= 2.5) out.push(`Turnover-prone: ${f1(p.tpg)} a game`);
      if (rt && rt.drebPct >= 20 && p.mpg >= 12) out.push(`Strong defensive rebounder: ${f1(rt.drebPct)}% DREB`);
      if (rt && rt.blkPct >= 4 && p.mpg >= 10) out.push(`Rim protector: ${f1(rt.blkPct)}% block rate`);
      if (rt && rt.stlPct >= 2.5 && p.mpg >= 10) out.push(`Active hands: ${f1(rt.stlPct)}% steal rate`);
      if (p.usg >= 26) out.push(`High usage: ${f1(p.usg)}% of possessions when on the court`);
      if (x.l5 && x.l5.gp >= 3 && p.gp >= 6) { const d = x.l5.pts / x.l5.gp - p.ppg; if (d >= 4) out.push(`Hot: ${f1(x.l5.pts / x.l5.gp)} pts a game in the last 5 (season ${f1(p.ppg)})`); if (d <= -4) out.push(`Cold: ${f1(x.l5.pts / x.l5.gp)} pts a game in the last 5 (season ${f1(p.ppg)})`); }
      if (x.oo?.swing != null && x.oo.onMin >= 80 && Math.abs(x.oo.swing) >= 12) out.push(`Team is ${x.oo.swing > 0 ? 'much better' : 'much worse'} with him on the court (${sg(x.oo.swing)} per 100)`);
      return out.slice(0, 4);
    };
    // Lineups and pairs from the play-by-play
    const teamStints = pbpOk.flatMap(({ game, stints }) => (game.home.code === t.code || game.away.code === t.code) ? stints.map((s) => ({ game, s })) : []);
    const units = (k) => {
      const m = new Map();
      const combos = (ids) => { const r = []; const rec = (st, acc) => { if (acc.length === k) { r.push(acc); return; } for (let i = st; i < ids.length; i++) rec(i + 1, [...acc, ids[i]]); }; rec(0, []); return r; };
      for (const { game, s } of teamStints) {
        const home = game.home.code === t.code, ids = home ? s.home : s.away, me = t.code, op = home ? game.away.code : game.home.code, poss = (s.possH + s.possA) / 2;
        for (const c of combos(ids)) { const key = c.join(','); if (!m.has(key)) m.set(key, { ids: c, secs: 0, poss: 0, pf: 0, pa: 0, g: new Set() }); const e = m.get(key); e.secs += s.secs; e.poss += poss; e.pf += s.pts[me]; e.pa += s.pts[op]; e.g.add(game.gameCode); }
      }
      return [...m.values()].map((e) => ({ ...e, ortg: e.poss ? 100 * e.pf / e.poss : 0, drtg: e.poss ? 100 * e.pa / e.poss : 0 })).map((e) => ({ ...e, net: e.ortg - e.drtg }));
    };
    const L5 = units(5), L2 = units(2), L3 = units(3);
    const uRow = (u, i) => `<tr><td class="num muted">${i + 1}</td><td>${u.ids.map((id) => esc(nm(id))).join('<span class="muted"> · </span>')}</td><td class="num">${u.g.size}</td><td class="num">${f1(u.secs / 60)}</td><td class="num">${Math.round(u.poss)}</td><td class="num">${u.pf}–${u.pa}</td><td class="num">${f1(u.ortg)}</td><td class="num">${f1(u.drtg)}</td><td class="num ${u.net >= 0 ? 'pos' : 'neg'}">${sg(u.net)}</td></tr>`;
    const uTable = (arr) => arr.length ? `<table class="rtab"><thead><tr><th>#</th><th>Players</th><th class="num">GP</th><th class="num">MIN</th><th class="num">Poss</th><th class="num">Score</th><th class="num">ORtg</th><th class="num">DRtg</th><th class="num">Net</th></tr></thead><tbody>${arr.map(uRow).join('')}</tbody></table>` : '<p class="muted">Not enough data.</p>';
    const byMin = (arr, n) => [...arr].sort((a, b) => b.secs - a.secs).slice(0, n);
    const byNet = (arr, n, minPoss, dir) => arr.filter((u) => u.poss >= minPoss).sort((a, b) => dir * (b.net - a.net)).slice(0, n);
    const upcomingT = upcoming.filter((x) => x.h.code === t.code || x.a.code === t.code).slice(0, 5);
    // Wins vs losses, league comparison, Hapoel comparison
    const myGames = games.filter((g) => g.home.code === t.code || g.away.code === t.code);
    const won = (g) => (g.home.code === t.code ? g.home.score > g.away.score : g.away.score > g.home.score);
    const wG = myGames.filter(won), lG = myGames.filter((g) => !won(g));
    const tWin = splitOf(t.code, wG), tLoss = splitOf(t.code, lG);
    const dv = (k, v) => (v == null || !Number.isFinite(v) ? '–' : k === 'net' ? sg(v) : f1(v));
    const better = (good, a, b) => (good == null || a == null || b == null || Math.abs(a - b) < 0.05 ? '' : (good ? a > b : a < b) ? 'pos' : 'neg');
    const wlTable = `<table class="rtab"><thead><tr><th>Stat</th><th class="num">In wins (${wG.length})</th><th class="num">In losses (${lG.length})</th><th class="num">Difference</th></tr></thead><tbody>
${CMP.map(([label, k, good]) => { const a = tWin?.[k], b = tLoss?.[k]; const d = a != null && b != null ? a - b : null; return `<tr><td>${label}</td><td class="num ${better(good, a, b)}">${dv(k, a)}</td><td class="num">${dv(k, b)}</td><td class="num">${d == null ? '–' : sg(d)}</td></tr>`; }).join('')}
</tbody></table>`;
    const pW = new Map(playerTable(wG).filter((p) => p.team === t.code).map((p) => [p.id, p])), pL = new Map(playerTable(lG).filter((p) => p.team === t.code).map((p) => [p.id, p]));
    const wlPlayers = roster.filter((p) => p.gp > 0 && (pW.has(p.id) || pL.has(p.id))).map((p) => ({ p, w: pW.get(p.id), l: pL.get(p.id) }));
    const wlPlayerTable = `<table class="rtab tight"><thead><tr><th>Player</th><th class="num">GP W/L</th><th class="num">MIN W</th><th class="num">MIN L</th><th class="num">PTS W</th><th class="num">PTS L</th><th class="num">TS% W</th><th class="num">TS% L</th><th class="num">REB W</th><th class="num">REB L</th><th class="num">AST W</th><th class="num">AST L</th><th class="num">TOV W</th><th class="num">TOV L</th><th class="num">PIR W</th><th class="num">PIR L</th><th class="num">+/- W</th><th class="num">+/- L</th></tr></thead><tbody>
${wlPlayers.map(({ p, w, l }) => `<tr><td><strong>${esc(p.name)}</strong></td><td class="num">${w?.gp || 0}/${l?.gp || 0}</td>${[['mpg'], ['ppg'], ['ts'], ['rpg'], ['apg'], ['tpg'], ['pirpg'], ['pmpg', true]].map(([k, sgn]) => `<td class="num">${w ? (sgn ? sg(w[k]) : f1(w[k])) : '–'}</td><td class="num">${l ? (sgn ? sg(l[k]) : f1(l[k])) : '–'}</td>`).join('')}</tr>`).join('')}
</tbody></table>`;
    const lgTable = `<table class="rtab"><thead><tr><th>Stat</th><th class="num">${esc(titleCase(t.name))}</th><th class="num">League avg</th><th class="num">Difference</th><th class="num">Rank</th></tr></thead><tbody>
${CMP.map(([label, k, good]) => { const a = t[k], b = lg(k), d = a - b; return `<tr><td>${label}</td><td class="num ${better(good, a, b)}">${dv(k, a)}</td><td class="num muted">${dv(k, b)}</td><td class="num">${sg(d)}</td><td class="num">${t.ranks?.[k] ? rk(k) : '–'}</td></tr>`; }).join('')}
</tbody></table>`;
    const isHap = HAP?.same && t.code === HAP_CODE;
    const hapTable = HAP && !isHap ? `<table class="rtab"><thead><tr><th>Stat</th><th class="num">${esc(titleCase(t.name))}</th><th class="num">${esc(HAP.label)}</th><th class="num">Difference</th><th>Edge</th></tr></thead><tbody>
<tr><td>Record</td><td class="num">${t.w}–${t.l}</td><td class="num">${HAP.t.w}–${HAP.t.l}</td><td></td><td></td></tr>
${CMP.map(([label, k, good]) => { const a = t[k], b = HAP.t[k]; if (b == null) return ''; const d = a - b, cls = better(good, a, b); return `<tr><td>${label}</td><td class="num ${cls}">${dv(k, a)}</td><td class="num">${dv(k, b)}</td><td class="num">${sg(d)}</td><td class="small">${good == null ? '' : cls === 'pos' ? esc(titleCase(t.name)) : cls === 'neg' ? 'Hapoel' : 'Even'}</td></tr>`; }).join('')}
</tbody></table>${HAP.same ? '' : '<p class="muted small">Hapoel does not play in this league, so its EuroLeague numbers are used. Different leagues: compare styles, not levels.</p>'}` : '';
    const lineupsWL = (() => {
      if (!PBP) return '';
      const sub = (set) => { const m = new Map(); for (const { game, s } of teamStints) { if (!set.has(game.gameCode)) continue; const home = game.home.code === t.code, ids = home ? s.home : s.away, op = home ? game.away.code : game.home.code, poss = (s.possH + s.possA) / 2; const key = ids.join(','); if (!m.has(key)) m.set(key, { ids, secs: 0, poss: 0, pf: 0, pa: 0, g: new Set() }); const e = m.get(key); e.secs += s.secs; e.poss += poss; e.pf += s.pts[t.code]; e.pa += s.pts[op]; e.g.add(game.gameCode); } return [...m.values()].map((e) => ({ ...e, ortg: e.poss ? 100 * e.pf / e.poss : 0, drtg: e.poss ? 100 * e.pa / e.poss : 0 })).map((e) => ({ ...e, net: e.ortg - e.drtg })); };
      const W = sub(new Set(wG.map((g) => g.gameCode))), Ls = sub(new Set(lG.map((g) => g.gameCode)));
      return `<div class="r-two"><div><h3>Most used lineups in wins</h3>${uTable(byMin(W, 6))}</div><div><h3>Most used lineups in losses</h3>${uTable(byMin(Ls, 6))}</div></div>`;
    })();
    // Form: last 5 games against the season
    const l5Games = last5.map((x) => gameOf(x.gameCode)).filter(Boolean);
    const tL5 = l5Games.length ? splitOf(t.code, l5Games) : null;
    const formTable = tL5 ? `<table class="rtab"><thead><tr><th>Stat</th><th class="num">Last ${l5Games.length}</th><th class="num">Season</th><th class="num">Difference</th></tr></thead><tbody>
${CMP.map(([label, k, good]) => { const a = tL5?.[k], b = t[k]; if (a == null || b == null) return ''; return `<tr><td>${label}</td><td class="num ${better(good, a, b)}">${dv(k, a)}</td><td class="num muted">${dv(k, b)}</td><td class="num">${sg(a - b)}</td></tr>`; }).join('')}
</tbody></table>` : '';
    const l5Rows = last5.map((g) => { const gm = gameOf(g.gameCode); if (!gm) return ''; const me = g.isHome ? gm.home : gm.away, op = g.isHome ? gm.away : gm.home; const top = me.players.slice().sort((a, b) => b.pts - a.pts).slice(0, 3); const q = (side) => (side.quarters || []).join('-'); return `<tr><td>${esc(fmtDate(g.date))}</td><td>${g.isHome ? 'vs' : 'at'} ${esc(titleCase(g.opp.name))}</td><td class="${g.win ? 'pos' : 'neg'}"><a href="${gameHref(g.gameCode)}">${g.win ? 'W' : 'L'} ${g.for}–${g.against}</a></td><td class="small">${q(me)}${me.quarters ? ' <span class="muted">/</span> ' + q(op) : ''}</td><td class="small">${top.map((x) => `${esc(x.name)} ${x.pts}`).join(' · ')}</td></tr>`; }).join('');
    // Clutch and after timeouts for this team
    const ct = CLUTCH?.teams.find((x) => x.code === t.code);
    const ctR = ct ? situRates({ secs: ct.secs, poss: ct.poss, possD: ct.possD, pf: ct.pf, pa: ct.pa, box: ct.box, opp: ct.opp }) : null;
    const ctRank = ct ? 1 + (CLUTCH.teams.map((x) => situRates({ secs: x.secs, poss: x.poss, possD: x.possD, pf: x.pf, pa: x.pa, box: x.box, opp: x.opp }).net ?? -999).filter((v) => v > (ctR.net ?? -999)).length) : null;
    const ctPlayers = CLUTCH ? CLUTCH.players.filter((x) => x.team === t.code && x.secs >= 60).sort((a, b) => b.box.pts - a.box.pts || b.secs - a.secs).slice(0, 8) : [];
    const at = ATO?.find((x) => x.code === t.code);
    const atRank = at && at.off.n ? 1 + ATO.filter((x) => x.off.n && x.off.pts / x.off.n > at.off.pts / at.off.n).length : null;
    const situHtml = (ct || at) ? `${ct ? `<h3>Clutch <small class="muted">(last 5 min of Q4/OT, score within 5)</small></h3>
<div class="r-grid">${stat('Clutch games', `${ct.games} <small>(${ct.w}–${ct.l})</small>`)}${stat('Clutch minutes', f1(ctR.min))}${stat('Score in clutch', `${ct.pf}–${ct.pa}`)}${stat('Net rating', `${sg(ctR.net)} <span class="rk ${ctRank <= 3 ? 'rk-top' : ctRank > CLUTCH.teams.length - 3 ? 'rk-bot' : ''}">${ord(ctRank)}</span>`)}${stat('eFG% / Opp eFG%', `${f1(ctR.efg)} / ${f1(ctR.efgD)}`)}${stat('FT', `${ct.box.ftm}/${ct.box.fta}`)}</div>
${ctPlayers.length ? `<table class="rtab"><thead><tr><th>Player</th><th class="num">MIN</th><th class="num">PTS</th><th class="num">FG</th><th class="num">3P</th><th class="num">FT</th><th class="num">AST</th><th class="num">TOV</th><th class="num">+/-</th></tr></thead><tbody>${ctPlayers.map((x) => `<tr><td>${esc(nm(x.id))}</td><td class="num">${f1(x.secs / 60)}</td><td class="num"><strong>${x.box.pts}</strong></td><td class="num">${x.box.fgm2 + x.box.fgm3}/${x.box.fga2 + x.box.fga3}</td><td class="num">${x.box.fgm3}/${x.box.fga3}</td><td class="num">${x.box.ftm}/${x.box.fta}</td><td class="num">${x.box.ast}</td><td class="num">${x.box.tov}</td><td class="num ${x.pm >= 0 ? 'pos' : 'neg'}">${x.pm > 0 ? '+' : ''}${x.pm}</td></tr>`).join('')}</tbody></table>` : ''}` : ''}
${at && at.off.n ? `<h3>After timeouts</h3><div class="r-grid">${stat('Possessions after own timeout', at.off.n)}${stat('Points per possession', `${(at.off.pts / at.off.n).toFixed(2)} <span class="rk ${atRank <= 3 ? 'rk-top' : atRank > ATO.length - 3 ? 'rk-bot' : ''}">${ord(atRank)}</span>`)}${stat('Normal offense (PPP)', (t.ortg / 100).toFixed(2))}${stat('Scored on', `${(100 * at.off.scored / at.off.n).toFixed(0)}%`)}${stat('Turnovers', `${(100 * at.off.tov / at.off.n).toFixed(0)}%`)}${stat('3P after timeouts', `${at.off.fgm3}/${at.off.fga3}`)}${at.off.late.n ? stat('Last 2 minutes', `${at.off.late.pts} pts on ${at.off.late.n}`) : ''}${at.def.n ? stat('Allowed after opp. timeouts', (at.def.pts / at.def.n).toFixed(2) + ' PPP') : ''}</div>` : ''}` : '';
    // Rotation pattern: share of each minute on the court
    const rot = PBP ? rotationOf(pbpOk, t.code) : null;
    const rotPlayers = rot ? rot.players.filter((x) => x.mpg >= 3 && x.gp >= Math.min(3, rot.games)).sort((a, b) => (b.share[0] - a.share[0]) || (b.mpg - a.mpg)) : [];
    const rotHtml = rotPlayers.length ? `<div class="scroll"><table class="rot"><thead><tr><th>Player</th><th class="num">MIN</th>${Array.from({ length: regEnd() / 60 }, (_, m) => `<th class="rot-m${m % (CLOCK.q / 60) === 0 ? ' rot-q' : ''}">${m % (CLOCK.q / 60) === 0 ? 'Q' + (m / (CLOCK.q / 60) + 1) : ''}</th>`).join('')}</tr></thead><tbody>
${rotPlayers.map((x) => `<tr><td>${esc(nm(x.id))}</td><td class="num">${f1(x.mpg)}</td>${x.share.map((v, m) => `<td class="rot-c${m % (CLOCK.q / 60) === 0 ? ' rot-q' : ''}" style="--a:${Math.min(1, v).toFixed(2)}" title="${esc(nm(x.id))}, minute ${m + 1}: on the court in ${Math.round(100 * v)}% of games"></td>`).join('')}</tr>`).join('')}
</tbody></table></div><p class="muted small">Each square is one minute of a 40-minute game; the darker, the more often the player was on the court in that minute (${rot.games} games from the play-by-play). Starters first.</p>` : '';
    // Game flow: runs, points off turnovers, second chance, last minute of quarters
    const fl = FLOW?.find((x) => x.code === t.code);
    const flRank = (k, dir = 1) => { const arr = FLOW.map((x) => x[k] / (x.games || 1)).sort((a, b) => dir * (b - a)); return 1 + arr.indexOf(fl[k] / (fl.games || 1)); };
    const flAvg = (k) => FLOW.reduce((a, x) => a + x[k] / (x.games || 1), 0) / FLOW.length;
    const flRow = (label, k, kA, dir = 1) => { const v = fl[k] / fl.games, va = fl[kA] / fl.games, r = flRank(k, dir), ra = flRank(kA, -dir); const cls = (x, n) => (x <= 3 ? 'rk-top' : x > n - 3 ? 'rk-bot' : ''); return `<tr><td>${label}</td><td class="num">${f1(v)} <span class="rk ${cls(r, FLOW.length)}">${ord(r)}</span></td><td class="num">${f1(va)} <span class="rk ${cls(ra, FLOW.length)}">${ord(ra)}</span></td><td class="num muted">${f1(flAvg(k))}</td></tr>`; };
    const flowHtml = fl && fl.games ? `<table class="rtab"><thead><tr><th>Per game</th><th class="num">${esc(titleCase(t.name))}</th><th class="num">Opponents</th><th class="num">League avg</th></tr></thead><tbody>
${flRow('Points off turnovers', 'offTO', 'offTOA')}${flRow('Second-chance points', 'second', 'secondA')}${flRow('Points in the last minute of quarters', 'lastMin', 'lastMinA')}${flRow('Scoring runs of 8+ (unanswered)', 'runs', 'runsA')}
<tr><td>Biggest run</td><td class="num">${fl.best}–0</td><td class="num">${fl.bestA}–0</td><td></td></tr>
<tr><td>When its runs start</td><td colspan="3" class="small">${['Q1', 'Q2', 'Q3', 'Q4', 'OT'].map((q, i) => `${q}: <strong>${fl.runQ[i]}</strong>`).join(' · ')}</td></tr>
</tbody></table><p class="muted small">From the play-by-play (${fl.games} games). Ranks: 1st = most for the team's own column, fewest allowed for the opponents' column.</p>` : '';
    // Head-to-head with Hapoel (same league)
    const h2hGames = HAP?.same && t.code !== HAP_CODE ? myGames.filter((g) => g.home.code === HAP_CODE || g.away.code === HAP_CODE).sort((a, b) => a.date.localeCompare(b.date)) : [];
    const h2hNext = HAP?.same && t.code !== HAP_CODE ? upcoming.filter((x) => (x.h.code === t.code && x.a.code === HAP_CODE) || (x.a.code === t.code && x.h.code === HAP_CODE)) : [];
    let h2hHtml = '';
    if (h2hGames.length || h2hNext.length) {
      const rowsH = h2hGames.map((g) => { const me = g.home.code === t.code ? g.home : g.away, hp = g.home.code === t.code ? g.away : g.home; const top = (side) => side.players.slice().sort((a, b) => b.pts - a.pts).slice(0, 3).map((x) => `${esc(x.name)} ${x.pts}`).join(' · '); return `<tr><td>${esc(fmtDate(g.date))}</td><td>${g.home.code === t.code ? `${esc(t.tv)} vs Hapoel` : `Hapoel vs ${esc(t.tv)}`}</td><td class="${hp.score > me.score ? 'pos' : 'neg'}"><a href="${gameHref(g.gameCode)}">${hp.score > me.score ? 'Hapoel won' : 'Hapoel lost'} ${hp.score}–${me.score}</a></td><td class="small">${top(me)}</td><td class="small">${top(hp)}</td></tr>`; }).join('');
      const tH = h2hGames.length ? splitOf(t.code, h2hGames) : null, hH = h2hGames.length ? splitOf(HAP_CODE, h2hGames) : null;
      h2hHtml = `${rowsH ? `<table class="rtab"><thead><tr><th>Date</th><th>Game</th><th>Result</th><th>${esc(t.tv)} top scorers</th><th>Hapoel top scorers</th></tr></thead><tbody>${rowsH}</tbody></table>` : '<p>No meeting yet this season.</p>'}
${tH && hH ? `<h3>Team stats in these games</h3><table class="rtab"><thead><tr><th>Stat</th><th class="num">${esc(titleCase(t.name))}</th><th class="num">Hapoel</th></tr></thead><tbody>${CMP.map(([label, k, good]) => { const a = tH[k], b = hH[k]; if (a == null || b == null) return ''; return `<tr><td>${label}</td><td class="num ${better(good, a, b)}">${dv(k, a)}</td><td class="num ${better(good, b, a)}">${dv(k, b)}</td></tr>`; }).join('')}</tbody></table>` : ''}
${h2hNext.length ? `<p><strong>Next meeting:</strong> ${h2hNext.map((x) => `${timeTag(x)} · Rd ${x.r} · ${x.h.code === HAP_CODE ? 'Hapoel at home' : 'Hapoel away'}`).join(' / ')}</p>` : ''}`;
    }
    let secN = 0; const sec = (title) => `<h2>${++secN}. ${title}</h2>`;
    const body = `
<div class="report-bar no-print"><a href="${teamHref(t.code)}">← Back to team page</a><button type="button" class="btn" id="print-btn">Print / Save as PDF</button><span class="muted small">Tip: in the print window choose “Save as PDF”. Landscape fits the wide tables best.</span></div>
<article class="report">
<header class="r-head"><div class="r-id">${crests.has(t.code) ? `<img src="${esc(crests.get(t.code))}" alt="" width="64" height="64">` : ''}<div><div class="r-kicker">Hapoel Tel Aviv · Team report</div><h1>${esc(titleCase(t.name))}</h1>
<div class="r-meta">${esc(cfg.seasonLabel)} · ${t.w}–${t.l} · ${ord(t.rank)} in the standings · Home ${t.home} · Away ${t.away} · Last 5: ${list.slice(0, 5).map((g) => (g.win ? 'W' : 'L')).join(' ')}${sp.streak ? ` · Streak ${sp.streak}` : ''}</div></div></div>
<div class="r-date">Data through ${esc(fmtDate(info.lastDate))}<br>Generated ${esc(fmtDate(todayISO))}</div></header>

<section class="r-sec">${sec('Team profile')}
<div class="r-grid">
<div><h3>Ratings</h3>${stat('Offensive rating', f1(t.ortg), 'ortg')}${stat('Defensive rating', f1(t.drtg), 'drtg')}${stat('Net rating', sg(t.net), 'net')}${stat('Pace', f1(t.pace), 'pace')}${stat('Points', f1(t.ppg), 'ppg')}${stat('Points allowed', f1(t.oppg), 'oppg')}</div>
<div><h3>Four factors — offense</h3>${stat('eFG%', f1(t.efg), 'efg')}${stat('Turnovers / 100', f1(t.tov100), 'tov100')}${stat('Offensive reb %', f1(t.orebPct), 'orebPct')}${stat('Free-throw rate', f1(t.ftr), 'ftr')}<h3>Four factors — defense</h3>${stat('Opp eFG%', f1(t.efgD), 'efgD')}${stat('Forced TO / 100', f1(t.tov100D), 'tov100D')}${stat('Defensive reb %', f1(t.drebPct), 'drebPct')}${stat('Opp FT rate', f1(t.ftrD), 'ftrD')}${OFT.get(t.code)?.gp ? (() => { const arr = [...OFT.values()].filter((e) => e.gp).map((e) => e.drawn / e.gp).sort((a, b) => b - a); const v = OFT.get(t.code).drawn / OFT.get(t.code).gp; const r = arr.indexOf(v) + 1; return `<div class="rs"><span>Charges drawn / game</span><b>${v.toFixed(2)}</b><span class="rk ${r <= 3 ? 'rk-top' : r > arr.length - 3 ? 'rk-bot' : ''}">${ord(r)}</span></div>`; })() : ''}</div>
<div><h3>Shooting</h3>${stat('3-pt rate', f1(t.threeRate) + '%', 'threeRate')}${stat('3P%', f1(t.threePct), 'threePct')}${stat('2P%', f1(t.twoPct), 'twoPct')}${stat('FT%', f1(t.ftPct), 'ftPct')}${stat('True shooting', f1(t.ts), 'ts')}${stat('Assist rate', f1(t.astRate) + '%', 'astRate')}<h3>Opponent shooting</h3>${stat('Opp 3-pt rate', f1(t.threeRateD) + '%', 'threeRateD')}${stat('Opp 3P%', f1(t.threePctD), 'threePctD')}${stat('Opp 2P%', f1(t.twoPctD), 'twoPctD')}</div>
<div><h3>Splits</h3>${stat('Home', t.home)}${stat('Away', t.away)}${sp.close ? stat('Close games (≤5)', `${sp.close[0]}–${sp.close[1]}`) : ''}${sp.big ? stat('Decided by 10+', `${sp.big[0]}–${sp.big[1]}`) : ''}${sp.ot ? stat('Overtime', `${sp.ot[0]}–${sp.ot[1]}`) : ''}
${qa ? `<h3>By quarter (avg)</h3>${qa.map((q) => stat(`Q${q.q}`, `${f1(q.for)}–${f1(q.against)} <small class="${q.margin >= 0 ? 'pos' : 'neg'}">${sg(q.margin)}</small>`)).join('')}` : ''}</div>
</div>
<h3>Scouting notes</h3><ul class="r-notes">${notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>
</section>

<section class="r-sec">${sec('Wins vs losses')}
<p class="muted small">How the team plays when it wins and when it loses (per game; ratings per 100 possessions). Green = better in that split.</p>
${wlTable}
<h3>Players in wins and losses</h3><div class="scroll">${wlPlayerTable}</div>
${lineupsWL}
</section>

<section class="r-sec">${sec('Compared with the league')}
<p class="muted small">Every key stat against the league average (${N} teams). Rank 1st = best in the league.</p>
${lgTable}
</section>

${hapTable ? `<section class="r-sec">${sec('Compared with Hapoel Tel Aviv')}
<p class="muted small">Side by side with Hapoel. Edge = which team is better in that stat.</p>
${hapTable}
</section>` : ''}

${h2hHtml ? `<section class="r-sec">${sec('Head-to-head with Hapoel')}
${h2hHtml}
</section>` : ''}

${t.code !== HAP_GAME_CODE ? probableFiveHtml(t.code, true) : ''}
<section class="r-sec">${sec(`Starting five — last ${starters.length} games`)}
${sameFive === starters.length && starters.length > 1 ? `<p><strong>Same starting five in all ${starters.length} games.</strong></p>` : `<p>${sameFive} of the last ${starters.length} games with the most recent starting five.</p>`}
<table class="rtab"><thead><tr><th>Date</th><th>Opponent</th><th>Result</th><th>Starters</th></tr></thead><tbody>
${starters.map(({ g, ids }) => `<tr><td>${esc(fmtDate(g.date))}</td><td>${g.isHome ? 'vs' : 'at'} ${esc(g.opp.tv)}</td><td class="${g.win ? 'pos' : 'neg'}">${g.win ? 'W' : 'L'} ${g.for}–${g.against}</td><td>${ids.map((id) => esc(nm(id))).join('<span class="muted"> · </span>')}</td></tr>`).join('')}
</tbody></table>
<p class="small"><strong>Starts in the last ${starters.length}:</strong> ${[...startCount].sort((a, b) => b[1] - a[1]).map(([id, n]) => `${esc(nm(id))} ${n}`).join(' · ')}<br><strong>Season starts:</strong> ${R.filter((x) => x.p.gs > 0).sort((a, b) => b.p.gs - a.p.gs).map((x) => `${esc(x.p.name)} ${x.p.gs}/${x.p.gp}`).join(' · ')}</p>
</section>

${(() => { const off = ALLSHOTS.filter((x) => x.team === t.code), def = ALLSHOTS.filter((x) => x.opp === t.code); return off.length ? `<section class="r-sec">${sec('Shot zones')}
<div class="r-two"><div><h3>Offense</h3>${courtSvg(off, { mode: 'zones', league: ALLSHOTS, title: 'Offense zones' })}</div><div><h3>Defense — opponents' shots</h3>${courtSvg(def, { mode: 'zones', league: ALLSHOTS, title: 'Defense zones' })}</div></div>
<table class="rtab"><thead><tr><th>Zone</th><th class="num">FG% (share)</th><th class="num">League FG% (share)</th><th class="num">Opp FG% (share)</th></tr></thead><tbody>${zoneRows(off, ALLSHOTS).map((r, i) => { const d = zoneRows(def, ALLSHOTS)[i]; const f = (x, sh) => (x == null ? '–' : `${x.toFixed(1)} <span class="muted">(${sh.toFixed(0)}%)</span>`); return `<tr><td>${r.label}</td><td class="num">${f(r.pct, r.share)}</td><td class="num muted">${f(r.lpct, r.lshare || 0)}</td><td class="num">${f(d.pct, d.share)}</td></tr>`; }).join('')}</tbody></table>
<p class="muted small">Red = better than the league average in that zone, blue = worse (for the defense chart: red = opponents shoot well there). ${off.length} shots for, ${def.length} against.</p>
</section>` : ''; })()}

${rotHtml ? `<section class="r-sec">${sec('Rotation pattern')}
${rotHtml}
</section>` : ''}

<section class="r-sec">${sec('Personnel')}
<div class="scroll"><table class="rtab tight"><thead><tr><th>#</th><th>Player</th><th>Pos</th><th class="num">Ht</th><th class="num">Age</th><th class="num">GP/GS</th><th class="num">MIN</th><th class="num">PTS</th><th class="num">REB</th><th class="num">AST</th><th class="num">STL</th><th class="num">BLK</th><th class="num">TOV</th><th class="num">2P</th><th class="num">3P</th><th class="num">3PA</th><th class="num">FT%</th><th class="num">FTA</th><th class="num">TS%</th><th class="num">USG%</th><th class="num">PIR</th><th class="num">+/-</th><th class="num" title="Team net per 100 with him on minus off">On/off</th><th class="num">Impact</th><th class="num" title="Last 5 games: minutes / points">Last 5</th></tr></thead><tbody>
${R.map((x) => { const { p, s, person, oo, imp, l5 } = x; return `<tr><td class="num muted">${esc(p.number || person?.dorsal || '')}</td><td><strong>${esc(p.name)}</strong>${p.teams.length > 1 ? ' <span class="muted small">(traded)</span>' : ''}</td><td>${esc((person?.position || '').slice(0, 1))}</td><td class="num">${person?.height || '–'}</td><td class="num">${x.age ?? '–'}</td><td class="num">${p.gp}/${p.gs}</td><td class="num">${f1(p.mpg)}</td><td class="num"><strong>${f1(p.ppg)}</strong></td><td class="num">${f1(p.rpg)}</td><td class="num">${f1(p.apg)}</td><td class="num">${f1(p.spg)}</td><td class="num">${f1(p.bpg)}</td><td class="num">${f1(p.tpg)}</td><td class="num">${pctS(s.fgm2, s.fga2)}</td><td class="num">${pctS(s.fgm3, s.fga3)}</td><td class="num">${per(s.fga3, p.gp)}</td><td class="num">${pctS(s.ftm, s.fta)}</td><td class="num">${per(s.fta, p.gp)}</td><td class="num">${f1(p.ts)}</td><td class="num">${f1(p.usg)}</td><td class="num">${f1(p.pirpg)}</td><td class="num">${sg(p.pmpg)}</td><td class="num">${oo?.swing == null ? '–' : sg(oo.swing)}</td><td class="num">${imp == null ? '–' : sg(imp)}</td><td class="num">${l5 ? `${f1(l5.min / l5.gp)} / ${f1(l5.pts / l5.gp)}` : '–'}</td></tr>`; }).join('')}
</tbody></table></div>
<p class="muted small">Per game. 2P/3P/FT are percentages; 3PA and FTA are attempts per game. On/off and impact (RAPM) are points per 100 possessions from the play-by-play.</p>
<h3>Player keys</h3>
<div class="r-keys">${R.filter((x) => x.p.mpg >= 8).map((x) => { const k = keyPoints(x); return `<div class="r-key"><strong>${esc(x.p.name)}</strong> <span class="muted">${esc(x.person?.position || '')}${x.p.number ? ` · #${esc(x.p.number)}` : ''} · ${f1(x.p.mpg)} min</span><ul>${(k.length ? k : ['No standout tendency in the numbers']).map((s) => `<li>${esc(s)}</li>`).join('')}</ul></div>`; }).join('')}</div>
</section>

${PBP ? `<section class="r-sec">${sec('Lineups')}
<h3>Most used five-man lineups</h3>${uTable(byMin(L5, 10))}
<div class="r-two"><div><h3>Best lineups <small class="muted">(30+ possessions)</small></h3>${uTable(byNet(L5, 5, 30, 1))}</div><div><h3>Worst lineups <small class="muted">(30+ possessions)</small></h3>${uTable(byNet(L5, 5, 30, -1))}</div></div>
<div class="r-two"><div><h3>Most used pairs</h3>${uTable(byMin(L2, 10))}</div><div><h3>Most used trios</h3>${uTable(byMin(L3, 10))}</div></div>
<div class="r-two"><div><h3>Best pairs <small class="muted">(100+ possessions)</small></h3>${uTable(byNet(L2, 5, 100, 1))}</div><div><h3>Worst pairs <small class="muted">(100+ possessions)</small></h3>${uTable(byNet(L2, 5, 100, -1))}</div></div>
<p class="muted small">From ${new Set(teamStints.map((x) => x.game.gameCode)).size} of ${list.length} games where the official play-by-play matches the box score exactly. ORtg/DRtg = points scored/allowed per 100 possessions.</p>
</section>` : ''}

${l5Rows ? `<section class="r-sec">${sec(`Form — last ${l5Games.length} games`)}
<table class="rtab"><thead><tr><th>Date</th><th>Opponent</th><th>Result</th><th>Quarters (team / opp)</th><th>Top scorers</th></tr></thead><tbody>${l5Rows}</tbody></table>
${formTable ? `<h3>Last ${l5Games.length} games against the season</h3>${formTable}` : ''}
</section>` : ''}

${situHtml || flowHtml ? `<section class="r-sec">${sec('Game flow, clutch and after timeouts')}
${flowHtml ? `<h3>Game flow</h3>${flowHtml}` : ''}
${situHtml}
<p class="muted small">From the games whose official play-by-play matches the box score. Ratings per 100 possessions.</p>
</section>` : ''}

<section class="r-sec">${sec(`Results${upcomingT.length ? ' and schedule' : ''}`)}
<table class="rtab"><thead><tr><th>Date</th><th>Rd</th><th>Opponent</th><th>Result</th><th>Top scorer</th></tr></thead><tbody>
${list.map((g) => { const gm = gameOf(g.gameCode), me = g.isHome ? gm.home : gm.away, top = me.players.slice().sort((a, b) => b.pts - a.pts)[0]; return `<tr><td>${esc(fmtDate(g.date))}</td><td class="num">${g.round}</td><td>${g.isHome ? 'vs' : 'at'} ${esc(titleCase(g.opp.name))}</td><td class="${g.win ? 'pos' : 'neg'}">${g.win ? 'W' : 'L'} ${g.for}–${g.against}</td><td>${top ? `${esc(top.name)} ${top.pts}` : ''}</td></tr>`; }).join('')}
</tbody></table>
${upcomingT.length ? `<h3>Next games</h3><table class="rtab"><tbody>${upcomingT.map((x) => { const home = x.h.code === t.code, o = home ? x.a : x.h; return `<tr><td>${timeTag(x)}</td><td>Rd ${x.r}</td><td>${home ? 'vs' : 'at'} ${esc(titleCase(o.name || o.code))}</td><td class="muted">${esc(titleCase(x.venue || ''))}</td></tr>`; }).join('')}</tbody></table>` : ''}
</section>
<footer class="r-foot">Hapoel Tel Aviv · Official box scores and play-by-play (${esc(cfg.leagueName)}), checked before publishing</footer>
</article>`;
    writePage(`team-${safe(t.code)}-report.html`, `${titleCase(t.name)} — team report`, body, 'teams.html', '', { scripts: `<script>document.getElementById('print-btn').addEventListener('click', () => window.print());</script>` });
  }
  writePage(teamHref(t.code), titleCase(t.name), `
<div class="row">
<section class="card"><h2>Scouting notes</h2><p class="muted">Generated from this season's box scores. Ranks are out of ${N} teams.</p>
<ul class="notes">${notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul></section>
<section class="card"><h2>Ratings</h2>
<div class="kpis">
<div><span class="muted">Offense</span><strong>${f1(t.ortg)}</strong>${rankTag(t.ranks.ortg)}</div>
<div><span class="muted">Defense</span><strong>${f1(t.drtg)}</strong>${rankTag(t.ranks.drtg)}</div>
<div><span class="muted">Net</span><strong class="${t.net >= 0 ? 'pos' : 'neg'}">${signed(t.net)}</strong>${rankTag(t.ranks.net)}</div>
<div><span class="muted">Pace</span><strong>${f1(t.pace)}</strong>${rankTag(t.ranks.pace)}</div>
</div>
${qa ? `<h3>Scoring by quarter <span class="muted">(per game)</span></h3>
<div class="scroll"><table><thead><tr><th scope="col"></th>${qa.map((x) => `<th scope="col" class="num">Q${x.q}</th>`).join('')}</tr></thead><tbody>
<tr><th scope="row">Scored</th>${qa.map((x) => `<td class="num">${f1(x.for)}</td>`).join('')}</tr>
<tr><th scope="row">Allowed</th>${qa.map((x) => `<td class="num">${f1(x.against)}</td>`).join('')}</tr>
<tr><th scope="row">Margin</th>${qa.map((x) => `<td class="num ${x.margin >= 0 ? 'pos' : 'neg'}">${signed(x.margin)}</td>`).join('')}</tr>
</tbody></table></div>` : ''}
</section></div>
<section class="card"><h2>Four factors and shooting</h2><p class="muted">Ranks: 1st = best in the league. On defense, "best" means the lowest value for opponents.</p>
<div class="scroll"><table class="factors"><thead><tr><th scope="col"></th><th scope="col" class="num">Offense</th><th scope="col" class="num">League avg</th><th scope="col" class="num">Defense (opponents)</th><th scope="col" class="num">League avg</th></tr></thead><tbody>
${factorRow('Effective FG%', 'efg', 'efgD')}
${factorRow('Turnovers per 100', 'tov100', 'tov100D', '(defense: forced)')}
${factorRow('Offensive rebound %', 'orebPct', null)}
${factorRow('Defensive rebound %', 'drebPct', null)}
${factorRow('Free throws per 100 shots', 'ftr', 'ftrD')}
${factorRow('Share of shots that are threes', 'threeRate', 'threeRateD')}
${factorRow('3P%', 'threePct', 'threePctD')}
${factorRow('2P%', 'twoPct', 'twoPctD')}
${factorRow('FT%', 'ftPct', null)}
${factorRow('Assisted baskets %', 'astRate', null)}
</tbody></table></div></section>
<section class="card"><h2>Season box score</h2><p class="muted">Every player's cumulative stats for this team. Filter by home, away, wins or losses, switch totals and per game, and click any column to sort from highest to lowest.</p>
<div id="teambox-app"><noscript><div><p class="muted">Sorted by total minutes played. Season stats for players whose most recent game was for this team.</p>
<div class="scroll"><table><thead><tr>${['Player', 'GP', 'GS', 'MIN', 'PTS', 'REB', 'AST', 'STL', 'TOV', 'PIR', 'USG%', 'TS%', '3PA', '3P%', 'FT%'].map((h, i) => `<th scope="col"${i ? ' class="num"' : ''}>${h}</th>`).join('')}</tr></thead><tbody>
${roster.map((p) => `<tr><td><a href="${playerHref(p.id)}">${esc(p.name)}</a></td><td class="num">${p.gp}</td><td class="num">${p.gs}</td><td class="num">${f1(p.mpg)}</td><td class="num">${f1(p.ppg)}</td><td class="num">${f1(p.rpg)}</td><td class="num">${f1(p.apg)}</td><td class="num">${f1(p.spg)}</td><td class="num">${f1(p.tpg)}</td><td class="num">${f1(p.pirpg)}</td><td class="num">${f1(p.usg)}</td><td class="num">${f1(p.ts)}</td><td class="num">${f1(p.threeApg)}</td><td class="num">${f1(p.threePct)}</td><td class="num">${f1(p.ftPct)}</td></tr>`).join('')}
</tbody></table></div></div>
</noscript><p class="muted">Loading…</p></div></section>
<script type="application/json" id="teambox-data">${boxJson}</script>
${onoffTeamCard}${PBP ? `<section class="lu-embed"><h2 class="sec-title">All lineups</h2><p class="muted">Every five-man unit and 2-, 3- and 4-man combination this team has used. Filter by home/away, wins/losses and dates.</p><div id="lineups-app" data-team="${esc(t.code)}" data-lock="1" data-min-poss="0"><p class="muted">Loading lineups…</p></div></section>` : ""}
${(() => { const up = upcoming.filter((x) => x.h.code === t.code || x.a.code === t.code); return up.length ? `<section class="card"><h2>Upcoming games</h2>
<div class="scroll"><table><thead><tr><th scope="col">Date</th><th scope="col">Rd</th><th scope="col"></th><th scope="col">Opponent</th><th scope="col">Venue</th><th scope="col"></th></tr></thead><tbody>
${up.map((x) => { const home = x.h.code === t.code, o = home ? x.a : x.h; return `<tr><td>${timeTag(x)}</td><td class="num">${x.r}</td><td class="muted">${home ? 'vs' : 'at'}</td><td><a href="${teamHref(o.code)}">${badge(o.code, o.tv)} ${esc(titleCase(o.name || o.code))}</a></td><td class="muted">${esc(titleCase(x.venue || ''))}</td><td>${IS_EL ? `<a href="live.html?game=${Number(x.c)}">Follow live ›</a>` : ''}</td></tr>`; }).join('')}
</tbody></table></div></section>` : ''; })()}
${(() => { const off = ALLSHOTS.filter((x) => x.team === t.code), def = ALLSHOTS.filter((x) => x.opp === t.code); return off.length ? `<section class="card" id="shots"><h2>Shot chart</h2><div class="seg" role="group" aria-label="Side"><button type="button" data-shots="off" aria-pressed="true">Offense</button><button type="button" data-shots="def" aria-pressed="false">Defense (opponents' shots)</button></div><div data-shots-pane="off">${shotBlock(off, { title: t.name + ' offense' })}</div><div data-shots-pane="def" hidden>${shotBlock(def, { title: t.name + ' defense', note: 'Where opponents shoot against this team, and how well, compared with the league.' })}</div></section>` : ''; })()}
<section class="card staff-notes"><h2>Staff notes</h2><p class="muted">Private notes on ${esc(titleCase(t.name))}, kept encrypted in Hapoel Internal.</p><p><a class="btn" href="${cfg.root || ''}internal-upload.html?cat=${encodeURIComponent('Team note')}&title=${encodeURIComponent(titleCase(t.name))}&opp=${encodeURIComponent(titleCase(t.name))}">Add a note</a> <a class="btn ghost" href="${cfg.root || ''}internal.html?q=${encodeURIComponent(titleCase(t.name))}">Read notes</a></p></section>
<section class="card"><h2>Results</h2>
<div class="scroll"><table><thead><tr><th scope="col">Date</th><th scope="col">Rd</th><th scope="col"></th><th scope="col">Opponent</th><th scope="col">Result</th></tr></thead><tbody>
${list.map((g) => `<tr><td>${esc(g.date)}</td><td class="num">${g.round}</td><td class="muted">${g.isHome ? 'vs' : 'at'}</td><td><a href="${teamHref(g.opp.code)}">${badge(g.opp.code, g.opp.tv)} ${esc(titleCase(g.opp.name))}</a></td><td><a class="${g.win ? 'pos' : 'neg'}" href="${gameHref(g.gameCode)}">${g.win ? 'W' : 'L'} ${g.for}–${g.against} ›</a></td></tr>`).join('')}
</tbody></table></div></section>`, 'teams.html', teamHero, { scripts: `<script src="teambox.js?v=${assetVersion()}" defer></script>${PBP ? `<script src="lineups.js?v=${assetVersion()}" defer></script>` : ''}` });
}

// ---- Player pages ----
{
  const matched = players.filter((p) => findPerson(peopleIndex, p)).length;
  console.log(`Player details matched for ${matched} of ${players.length} players`);
  const missing = players.filter((p) => !findPerson(peopleIndex, p)).slice(0, 10).map((p) => `${p.name} (${p.id})`);
  if (missing.length && peopleIndex.byId.size) console.log('  No details for: ' + missing.join(', ') + (players.length - matched > 10 ? ', …' : ''));
}
const logs = playerGameLogs(games);
// Season trend: per game bars and a 3-game rolling average, for points, minutes, PIR and true shooting.
function trendSvg(log) {
  const L = [...log].sort((a, b) => String(a.date).localeCompare(String(b.date))).filter((g) => g.line.min > 0);
  if (L.length < 4) return '';
  const series = [['Points', (l) => l.pts], ['Minutes', (l) => l.min], ['PIR', (l) => l.pir], ['True shooting %', (l) => { const a = l.fga2 + l.fga3 + 0.44 * l.fta; return a ? 100 * l.pts / (2 * a) : null; }]];
  const W = 520, H = 130, P = 26;
  const chart = ([label, f]) => {
    const v = L.map((g) => f(g.line));
    const nums = v.filter((x) => x != null), max = Math.max(...nums, 1), min = Math.min(0, ...nums);
    const xs = (i) => P + (i + 0.5) * (W - P - 6) / L.length, ys = (x) => H - 18 - (H - 30) * (x - min) / (max - min || 1);
    const roll = v.map((_, i) => { const w = v.slice(Math.max(0, i - 2), i + 1).filter((x) => x != null); return w.length ? w.reduce((a, b) => a + b, 0) / w.length : null; });
    const bw = Math.max(3, (W - P - 6) / L.length - 3);
    const avg = nums.reduce((a, b) => a + b, 0) / (nums.length || 1);
    const first = nums.slice(0, Math.ceil(nums.length / 2)), last = nums.slice(Math.ceil(nums.length / 2));
    const mean = (a) => a.reduce((x, y) => x + y, 0) / (a.length || 1), dir = mean(last) - mean(first);
    return `<figure class="trend"><figcaption><strong>${label}</strong> <span class="muted small">season ${avg.toFixed(1)} · 2nd half of games ${dir >= 0 ? '▲' : '▼'} ${Math.abs(dir).toFixed(1)}</span></figcaption><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${label} game by game">
<line x1="${P}" x2="${W - 4}" y1="${ys(avg).toFixed(1)}" y2="${ys(avg).toFixed(1)}" class="tr-avg"/>
${v.map((x, i) => (x == null ? '' : `<rect x="${(xs(i) - bw / 2).toFixed(1)}" y="${ys(Math.max(x, min)).toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(0, ys(min) - ys(x)).toFixed(1)}" class="tr-bar${L[i].win ? '' : ' tr-l'}"><title>${esc(L[i].date)} ${L[i].isHome ? 'vs' : 'at'} ${esc(L[i].opp.tv)}: ${x.toFixed(label === 'Minutes' || label.startsWith('True') ? 1 : 0)}</title></rect>`)).join('')}
<polyline class="tr-roll" points="${roll.map((x, i) => (x == null ? '' : `${xs(i).toFixed(1)},${ys(x).toFixed(1)}`)).filter(Boolean).join(' ')}"/>
<text x="2" y="${ys(max) + 4}" class="tr-ax">${max.toFixed(0)}</text><text x="2" y="${H - 14}" class="tr-ax">${min.toFixed(0)}</text>
</svg></figure>`;
  };
  return `<section class="card" id="trend"><h2>Season trend</h2><p class="muted">Game by game (red = win, grey = loss), with the 3-game rolling average (line) and the season average (dashed). Hover a bar for the game.</p><div class="trend-grid">${series.map(chart).join('')}</div></section>`;
}
const today = new Date().toISOString().slice(0, 10);
const pct = (m, a) => (a > 0 ? f1(100 * m / a) : '–');
const per = (v, gp) => f1(gp ? v / gp : 0);
const RANK_KEYS = [['ppg', 'Points'], ['rpg', 'Rebounds'], ['apg', 'Assists'], ['spg', 'Steals'], ['bpg', 'Blocks'], ['pirpg', 'PIR'], ['pra', 'PRA'], ['ts', 'TS%'], ['usg', 'Usage']];
const qualRank = {};
for (const [k] of RANK_KEYS) {
  const sorted = [...qual].sort((a, b) => b[k] - a[k]);
  sorted.forEach((p, i) => { (qualRank[p.id] ||= {})[k] = i + 1; });
}

function boxCells(s, gp, perGame) {
  const v = (x) => (perGame ? per(x, gp) : String(x));
  return [v(s.pts), v(s.fgm2), v(s.fga2), pct(s.fgm2, s.fga2), v(s.fgm3), v(s.fga3), pct(s.fgm3, s.fga3), v(s.ftm), v(s.fta), pct(s.ftm, s.fta),
    v(s.oreb), v(s.dreb), v(s.reb), v(s.ast), v(s.stl), v(s.tov), v(s.blk), v(s.blka), v(s.pf), v(s.fd), v(s.pir)];
}
const BOX_HEAD = ['PTS', '2PM', '2PA', '2P%', '3PM', '3PA', '3P%', 'FTM', 'FTA', 'FT%', 'OREB', 'DREB', 'REB', 'AST', 'STL', 'TOV', 'BLK', 'BLKA', 'PF', 'FD', 'PIR'];
const th = (h) => `<th scope="col" class="num">${h}</th>`;

const posOf = new Map(players.map((q) => [q.id, findPerson(peopleIndex, q)?.position || null]));
for (const p of players) {
  const person = findPerson(peopleIndex, p);
  const log = logs.get(p.id) || [];
  const s = p.totals, gp = p.gp;
  const age = person ? ageOn(person.birthDate, today) : null;
  const teamT = teams.find((t) => t.code === p.team);
  const fga = s.fga2 + s.fga3, fgm = s.fgm2 + s.fgm3;
  const per40 = (x) => f1(p.totalMin ? 40 * x / p.totalMin : 0);
  const high = (key, label) => {
    const best = [...log].sort((a, b) => b.line[key] - a.line[key])[0];
    return best ? `<div><dt>${label}</dt><dd>${best.line[key]}</dd><span class="muted small">${best.isHome ? 'vs' : 'at'} ${esc(best.opp.tv)}, ${esc(best.date)}</span></div>` : '';
  };
  const bio = [
    ['Team', teamT ? `<a href="${teamHref(p.team)}">${badge(p.team, p.tv)}${esc(titleCase(teamT.name))}</a>` : esc(p.tv)],
    ['Number', esc(person?.dorsal || p.number || '–')],
    ['Position', esc(person?.position || '–')],
    ['Age', age != null ? `${age} <span class="muted">(born ${esc(fmtDate(person.birthDate))})</span>` : '–'],
    ['Height', person?.height ? `${person.height} cm` : '–'],
    ['Weight', person?.weight ? `${person.weight} kg` : '–'],
    ['Nationality', esc(person?.country || '–') + (person?.birthCountry && person.birthCountry !== person.country ? ` <span class="muted">(born in ${esc(person.birthCountry)})</span>` : '')]
  ];
  const ranks = qualRank[p.id];

  // ---- infographic sections ----
  const position = person?.position || null;
  const peersAll = position ? qual.filter((q) => (posOf.get(q.id) || null) === position) : [];
  const peers = peersAll.length >= 10 ? peersAll : qual;
  const peerLabel = peersAll.length >= 10 ? `${position.toLowerCase()}s` : 'players';
  const isQual = qual.some((q) => q.id === p.id);
  const r = qualRank[p.id] || {};
  const LBLS = { ppg: 'points', rpg: 'rebounds', apg: 'assists', spg: 'steals', bpg: 'blocks', pirpg: 'PIR', pra: 'PRA', ts: 'true shooting' };
  const tops = Object.entries(r).filter(([k, v]) => LBLS[k] && v <= 10).sort((a, b) => a[1] - b[1]);
  const firsts = tops.filter(([, v]) => v === 1).map(([k]) => LBLS[k]);
  const kicker = firsts.length ? `1st in the league in ${firsts.slice(0, 2).join(' and ')}`
    : tops.length ? `${ord(tops[0][1])} in the league in ${LBLS[tops[0][0]]}`
    : esc([position, p.tv].filter(Boolean).join(' · '));
  const wonWith = log.filter((g) => g.win).length;
  const ledeParts = [`Averages <strong>${f1(p.ppg)} points</strong>, ${f1(p.rpg)} rebounds and ${f1(p.apg)} assists in ${f1(p.mpg)} minutes, at ${f1(p.ts)}% true shooting.`,
    `His team is ${wonWith}–${log.length - wonWith} in the games he played.`];
  if (tops.length > 1) ledeParts.push(`Top 10 in the league in ${tops.slice(0, 3).map(([k, v]) => `${LBLS[k]} (${ord(v)})`).join(', ')}.`);
  const num = person?.dorsal || p.number;
  const hero = cover({
    crumbs: `<a href="players.html">Players</a> / <a href="${teamHref(p.team)}">${esc(p.tv)}</a>`,
    kicker, title: esc(p.name),
    meta: `${crests.has(p.team) ? `<img class="crest" src="${esc(crests.get(p.team))}" alt="">` : ''}<span>${esc(teamT ? titleCase(teamT.name) : p.tv)}</span>${position ? `<span class="sep">/</span><span>${esc(position)}</span>` : ''}${age != null ? `<span class="sep">/</span><span>${age} years</span>` : ''}${person?.height ? `<span class="sep">/</span><span>${person.height} cm</span>` : ''}${person?.country ? `<span class="sep">/</span><span>${esc(person.country)}</span>` : ''}`,
    lede: ledeParts.join(' '),
    actions: `<button type="button" id="share-btn" class="btn white">Download as image</button> <a class="btn white" href="${cfg.root || ''}compare.html#${LEAGUE}:${playerHref(p.id)}">Compare with…</a>`,
    side: num ? `<div class="side jersey" aria-hidden="true">${esc(String(num).replace(/^0+(?=\d)/, ''))}</div>` : coverCrest(p.team)
  });

  const chip = (k) => !isQual ? '<span class="chip">Not enough minutes yet</span>'
    : `<span class="chip ${r[k] <= 3 ? 'hot' : r[k] <= 20 ? 'warm' : ''}">${ord(r[k])} in the league</span>`;
  const fourth = [['rpg', 'Rebounding', 'rebounds per game'], ['apg', 'Playmaking', 'assists per game'], ['stocks', 'Defense', 'steals + blocks per game']]
    .map((x) => ({ x, rank: isQual ? (qualRank[p.id]?.[x[0]] ?? [...qual].sort((a, b) => b[x[0]] - a[x[0]]).findIndex((q) => q.id === p.id) + 1) : 0 }))
    .sort((a, b) => a.rank - b.rank)[0].x;
  if (isQual && r[fourth[0]] == null) r[fourth[0]] = [...qual].sort((a, b) => b[fourth[0]] - a[fourth[0]]).findIndex((q) => q.id === p.id) + 1;
  const oo = onOffOf(p.id), imp = IMPACT?.values.get(p.id);
  const rankIn = (map) => { if (!isQual || map == null) return null; const list = qual.map((q) => [q.id, map(q)]).filter(([, v]) => v != null).sort((x, y) => y[1] - x[1]); const i = list.findIndex(([id]) => id === p.id); return i < 0 ? null : { r: i + 1, n: list.length }; };
  const chipR = (rk) => !rk ? '<span class="chip">Not enough minutes yet</span>' : `<span class="chip ${rk.r <= 3 ? 'hot' : rk.r <= 20 ? 'warm' : ''}">${ord(rk.r)} in the league</span>`;
  const sgn = (v) => (v == null ? '–' : (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(1));
  const tiles = (oo && imp != null) ? `<div class="tiles">
<div class="tile"><span class="label">Scoring</span><span class="big">${f1(p.ppg)}</span><span class="sub">points per game</span>${chip('ppg')}</div>
<div class="tile"><span class="label">Impact rating</span><span class="big">${sgn(imp)}</span><span class="sub">RAPM, points per 100 possessions</span>${chipR(rankIn((q) => IMPACT.values.get(q.id) ?? null))}</div>
<div class="tile"><span class="label">On / off swing</span><span class="big">${sgn(oo.swing)}</span><span class="sub">team margin per 100, on v off</span>${chipR(oo.swing == null ? null : rankIn((q) => onOffOf(q.id)?.swing ?? null))}</div>
<div class="tile"><span class="label">All-round</span><span class="big">${f1(p.pirpg)}</span><span class="sub">PIR per game</span>${chip('pirpg')}</div>
</div>` : `<div class="tiles">
<div class="tile"><span class="label">Scoring</span><span class="big">${f1(p.ppg)}</span><span class="sub">points per game</span>${chip('ppg')}</div>
<div class="tile"><span class="label">All-round</span><span class="big">${f1(p.pirpg)}</span><span class="sub">PIR per game</span>${chip('pirpg')}</div>
<div class="tile"><span class="label">Efficiency</span><span class="big">${f1(p.ts)}</span><span class="sub">true shooting %</span>${chip('ts')}</div>
<div class="tile"><span class="label">${fourth[1]}</span><span class="big">${f1(p[fourth[0]])}</span><span class="sub">${fourth[2]}</span>${chip(fourth[0])}</div>
</div>`;
  const teamShort = esc(teamT ? titleCase(teamT.name) : p.tv);
  const onoffCard = (oo && oo.onNet != null && oo.offNet != null) ? (() => {
    const max = Math.max(10, Math.abs(oo.onNet), Math.abs(oo.offNet));
    const bar = (v) => `<div class="oo-track"><span class="oo-mid"></span><span class="oo-fill ${v >= 0 ? 'up' : 'down'}" style="${v >= 0 ? 'left:50%' : `right:50%`};width:${(50 * Math.abs(v) / max).toFixed(1)}%"></span></div>`;
    return `<section class="card oo"><h2>${teamShort} with him, and without him</h2><p class="muted">Points the team wins or loses by per 100 possessions, in the games he played.</p>
<div class="oo-row"><div><strong>On the floor</strong><span class="muted small">${Math.round(oo.onMin)} minutes</span></div>${bar(oo.onNet)}<span class="oo-val ${oo.onNet >= 0 ? 'pos' : 'neg'}">${sgn(oo.onNet)}</span></div>
<div class="oo-row"><div><strong>On the bench</strong><span class="muted small">${Math.round(oo.offMin)} minutes</span></div>${bar(oo.offNet)}<span class="oo-val ${oo.offNet >= 0 ? 'pos' : 'neg'}">${sgn(oo.offNet)}</span></div>
${oo.offMin < 30 ? '<p class="muted small">Few bench minutes so far, so the "without him" number is a small sample.</p>' : ''}</section>`;
  })() : '';

  // Game by game: last 10 games, oldest left
  const recent = log.slice(0, 10).reverse();
  let gbg = '';
  if (recent.length) {
    const W = 640, H = 250, top = 34, base = 180, max = Math.max(10, ...recent.map((g) => g.line.pts));
    const slot = W / recent.length, bw = Math.min(56, slot * 0.62);
    const bars = recent.map((g, i) => {
      const l = g.line, h = Math.max(3, (l.pts / max) * (base - top)), x = i * slot + (slot - bw) / 2;
      const fgm = l.fgm2 + l.fgm3, fga = l.fga2 + l.fga3;
      return `<g><title>${esc(g.date)} ${g.isHome ? 'vs' : 'at'} ${esc(g.opp.tv)}: ${l.pts} points, ${fgm}/${fga} FG, ${g.win ? 'win' : 'loss'} ${g.for}–${g.against}</title>
<rect class="${g.win ? 'b-win' : 'b-loss'}" x="${x.toFixed(1)}" y="${(base - h).toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}" rx="4"/>
<text class="v" x="${(x + bw / 2).toFixed(1)}" y="${(base - h - 8).toFixed(1)}" text-anchor="middle">${l.pts}</text>
<text class="o" x="${(x + bw / 2).toFixed(1)}" y="${base + 20}" text-anchor="middle">${esc(g.opp.tv)}</text>
<text class="f" x="${(x + bw / 2).toFixed(1)}" y="${base + 35}" text-anchor="middle">${fgm}/${fga} FG</text>
<text class="f" x="${(x + bw / 2).toFixed(1)}" y="${base + 49}" text-anchor="middle">${g.win ? 'Win' : 'Loss'}</text></g>`;
    }).join('');
    const last3 = log.slice(0, 3);
    const l3pts = last3.reduce((a, g) => a + g.line.pts, 0) / (last3.length || 1);
    const l3m = last3.reduce((a, g) => a + g.line.fgm2 + g.line.fgm3, 0), l3a = last3.reduce((a, g) => a + g.line.fga2 + g.line.fga3, 0);
    const l3w = last3.filter((g) => g.win).length;
    gbg = `<section class="card gbg"><h2>Game by game</h2><p class="muted">Points in his last ${recent.length} games. Last ${last3.length}: ${f1(l3pts)} a night on ${l3a ? f1(100 * l3m / l3a) : '–'}% shooting, ${l3w} win${l3w === 1 ? '' : 's'}. Red = win.</p>
<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Points per game, last ${recent.length} games">${bars}<line class="base" x1="0" x2="${W}" y1="${base}" y2="${base}"/></svg></section>`;
  }

  // Percentiles against players at the same position
  const PCT = [['ppg', 'Points'], ['rpg', 'Rebounds'], ['apg', 'Assists'], ['stocks', 'Stocks'], ['pirpg', 'PIR'], ['ts', 'TS%'], ['threePct', '3P%', (q) => q.totals.fga3 >= 15], ['usg', 'Usage'], ['tpg', 'Ball security', null, true]];
  const pctl = PCT.map(([k, label, filt, low]) => {
    const pool = peers.filter(filt || (() => true));
    if (!pool.some((q) => q.id === p.id) && !(isQual === false && (!filt || filt(p)))) return '';
    const vals = [...pool.filter((q) => q.id !== p.id).map((q) => q[k])];
    if (!vals.length) return '';
    const below = vals.filter((v) => (low ? v > p[k] : v < p[k])).length;
    const pc = Math.round(100 * below / vals.length);
    return `<div class="p"><span>${label}</span><span class="track" role="img" aria-label="${label}: better than ${pc}% of ${peerLabel}"><span class="fill" style="width:${Math.max(3, pc)}%"></span></span><span>${pc}<small>${f1(p[k])}</small></span></div>`;
  }).join('');
  const pctlCard = pctl ? `<section class="card"><h2>Profile vs ${esc(peerLabel)}</h2><p class="muted">Percentile: better than this share of ${peers.length} qualified ${esc(peerLabel)}. The line marks the middle.${isQual ? '' : ' He has not played enough minutes to qualify yet.'}</p><div class="pctl">${pctl}</div></section>` : '';

  // How he stacks up against the best at his position
  const SC = [['ppg', 'PPG'], ['rpg', 'RPG'], ['apg', 'APG'], ['pirpg', 'PIR'], ['ts', 'TS%'], ['usg', 'USG%']];
  const stackList = [...peers].sort((a, b) => b.pirpg - a.pirpg).slice(0, 5);
  if (!stackList.some((q) => q.id === p.id)) stackList.push(p);
  const bestIn = Object.fromEntries(SC.map(([k]) => [k, Math.max(...stackList.map((q) => q[k]))]));
  const stack = `<section class="card"><h2>How he stacks up</h2><p class="muted">The top 5 ${esc(peerLabel)} by PIR${stackList.length > 5 ? `, plus ${esc(p.name)}` : ''}. Red marks the best in each column.</p>
<div class="scroll"><table><thead><tr><th scope="col">Player</th>${SC.map(([, l]) => `<th scope="col" class="num">${l}</th>`).join('')}</tr></thead><tbody>
${stackList.map((q) => `<tr${q.id === p.id ? ' class="me"' : ''}><td><a href="${playerHref(q.id)}">${badge(q.team, q.tv)}${esc(q.name)}</a></td>${SC.map(([k]) => `<td class="num">${q[k] === bestIn[k] ? `<span class="best">${f1(q[k])}</span>` : f1(q[k])}</td>`).join('')}</tr>`).join('')}
</tbody></table></div></section>`;

  const tileData = (oo && imp != null)
    ? [['Scoring', f1(p.ppg), 'points per game', isQual ? r.ppg : null], ['Impact', sgn(imp), 'RAPM per 100 poss', rankIn((q) => IMPACT.values.get(q.id) ?? null)?.r], ['On / off', sgn(oo.swing), 'margin per 100, on v off', oo.swing == null ? null : rankIn((q) => onOffOf(q.id)?.swing ?? null)?.r], ['All-round', f1(p.pirpg), 'PIR per game', isQual ? r.pirpg : null]]
    : [['Scoring', f1(p.ppg), 'points per game', isQual ? r.ppg : null], ['All-round', f1(p.pirpg), 'PIR per game', isQual ? r.pirpg : null], ['Efficiency', f1(p.ts), 'true shooting %', isQual ? r.ts : null], [fourth[1], f1(p[fourth[0]]), fourth[2], isQual ? r[fourth[0]] : null]];
  const shareJson = JSON.stringify({
    site: cfg.siteName, season: `${cfg.seasonLabel}, ${roundLine.toLowerCase()}`, kicker: kicker.replace(/<[^>]*>/g, '').replace(/&amp;/g, '&'), name: p.name, number: num ? String(num).replace(/^0+(?=\d)/, '') : '',
    crest: crests.get(p.team) || null,
    meta: [teamT ? titleCase(teamT.name) : p.tv, position, age != null ? `${age} years` : null].filter(Boolean).join('  ·  '),
    lede: `Averages ${f1(p.ppg)} points, ${f1(p.rpg)} rebounds and ${f1(p.apg)} assists in ${f1(p.mpg)} minutes, at ${f1(p.ts)}% true shooting. His team is ${wonWith}–${log.length - wonWith} when he plays.`,
    tiles: tileData.map(([label, value, sub, rk]) => ({ label, value, sub, rank: rk ? `${ord(rk)} in the league` : '', hot: rk != null && rk <= 3 })),
    games: log.slice(0, 8).reverse().map((g) => ({ pts: g.line.pts, opp: g.opp.tv, win: g.win })),
    gbgNote: `Points in his last ${Math.min(8, log.length)} games. Red = win.`,
    footer: `Calculated from ${cfg.sourceText} and play-by-play.`,
    file: `${p.name.replace(/[^A-Za-z0-9]+/g, '-')}-HTA-LAB.png`
  }).replace(/</g, '\\u003c');
  writePage(`player-${safe(p.id)}.html`, p.name, `
${tiles}
<div class="row">${onoffCard}${gbg}</div>
<div class="row">${pctlCard}</div>
${stack}
<div class="row">
<section class="card"><h2>Profile</h2><dl class="bio">${bio.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>
${person ? '' : '<p class="muted small">Personal details are not available for this player in the official roster feed.</p>'}</section>
<section class="card"><h2>League ranks</h2>${ranks ? `<p class="muted">Among ${qual.length} players with enough minutes.</p><div class="kpis">${RANK_KEYS.map(([k, l]) => `<div><span class="muted">${l}</span><strong>${k === 'ts' || k === 'usg' ? f1(p[k]) + '%' : f1(p[k])}</strong>${rankTag(ranks[k], qual.length)}</div>`).join('')}</div>` : `<p class="muted">${esc(qualNote)} This player doesn't qualify yet.</p>`}</section>
</div>
<section class="card"><h2>Season stats</h2>
<div class="scroll"><table><thead><tr><th scope="col"></th>${th('GP')}${th('GS')}${th('MIN')}${BOX_HEAD.map(th).join('')}${th('+/-')}</tr></thead><tbody>
<tr><th scope="row">Per game</th><td class="num">${gp}</td><td class="num">${p.gs}</td><td class="num">${f1(p.mpg)}</td>${boxCells(s, gp, true).map((c) => `<td class="num">${c}</td>`).join('')}<td class="num">${signed(p.pmpg)}</td></tr>
<tr><th scope="row">Totals</th><td class="num">${gp}</td><td class="num">${p.gs}</td><td class="num">${f1(p.totalMin)}</td>${boxCells(s, gp, false).map((c) => `<td class="num">${c}</td>`).join('')}<td class="num">${p.totalPm > 0 ? '+' : ''}${p.totalPm}</td></tr>
<tr><th scope="row">Per 40 min</th><td class="num">–</td><td class="num">–</td><td class="num">40.0</td>${[s.pts, s.fgm2, s.fga2, null, s.fgm3, s.fga3, null, s.ftm, s.fta, null, s.oreb, s.dreb, s.reb, s.ast, s.stl, s.tov, s.blk, s.blka, s.pf, s.fd, s.pir].map((x, i) => `<td class="num">${x === null ? boxCells(s, gp, true)[i] : per40(x)}</td>`).join('')}<td class="num">${per40(p.totalPm)}</td></tr>
</tbody></table></div></section>
<div class="row">
<section class="card"><h2>Shooting and efficiency</h2><dl class="bio">
${[['FG%', pct(fgm, fga) + ` <span class="muted">(${fgm}/${fga})</span>`], ['2P%', pct(s.fgm2, s.fga2) + ` <span class="muted">(${s.fgm2}/${s.fga2})</span>`], ['3P%', pct(s.fgm3, s.fga3) + ` <span class="muted">(${s.fgm3}/${s.fga3})</span>`], ['FT%', pct(s.ftm, s.fta) + ` <span class="muted">(${s.ftm}/${s.fta})</span>`],
    ['True shooting %', f1(p.ts)], ['Effective FG%', f1(p.efg)], ['Usage rate %', f1(p.usg)], ['Share of shots that are threes', pct(s.fga3, fga)], ['Free throws per 100 shots', fga ? f1(100 * s.fta / fga) : '–'],
    ['Assists per turnover', s.tov ? (s.ast / s.tov).toFixed(2) : '–'], ['PRA per game', f1(p.pra)], ['Stocks per game', f1(p.stocks)]]
    .map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}
</dl></section>
<section class="card"><h2>Season highs</h2><dl class="bio highs">${high('pts', 'Points')}${high('reb', 'Rebounds')}${high('ast', 'Assists')}${high('fgm3', 'Threes made')}${high('stl', 'Steals')}${high('blk', 'Blocks')}${high('pir', 'PIR')}</dl></section>
</div>
${trendSvg(log)}<section class="card staff-notes"><h2>Staff notes</h2><p class="muted">Private notes on ${esc(p.name)} (team password needed). A note is saved on his scouting card and also in Hapoel Internal, under Player notes.</p><p><a class="btn" href="${cfg.root || ''}scouting.html?player=${encodeURIComponent((LEAGUE === 'el' ? 'EL' : cfg.poolCode) + ':' + p.id)}&note=1">Add a note</a> <a class="btn ghost" href="${cfg.root || ''}scouting.html?player=${encodeURIComponent((LEAGUE === 'el' ? 'EL' : cfg.poolCode) + ':' + p.id)}">Scouting card and notes</a> <a class="btn ghost" href="${cfg.root || ''}internal.html?q=${encodeURIComponent(p.name)}">Notes in Hapoel Internal</a></p></section>${(() => { const mine = ALLSHOTS.filter((x) => x.pid === p.id); return mine.length >= 10 ? `<section class="card" id="shots"><h2>Shot chart</h2><p class="muted">Every field-goal attempt this season from the official shot locations, and his shooting by zone against the league.</p>${shotBlock(mine, { title: p.name })}</section>` : ''; })()}
<section class="card"><h2>Game log</h2>
<div class="scroll"><table><thead><tr><th scope="col">Date</th><th scope="col">Rd</th><th scope="col">Opponent</th><th scope="col">Result</th>${['MIN', 'PTS', '2P', '3P', 'FT', 'REB', 'AST', 'STL', 'TOV', 'BLK', 'PF', '+/-', 'PIR'].map(th).join('')}</tr></thead><tbody>
${log.map((g) => { const l = g.line; return `<tr><td>${esc(g.date)}</td><td class="num">${g.round}</td><td><a href="${teamHref(g.opp.code)}"><span class="muted">${g.isHome ? 'vs' : 'at'}&nbsp;</span>${badge(g.opp.code, g.opp.tv)}${esc(g.opp.tv)}</a></td><td><a class="${g.win ? 'pos' : 'neg'}" href="${gameHref(g.gameCode)}">${g.win ? 'W' : 'L'} ${g.for}–${g.against} ›</a></td>
<td class="num">${mmss(l.min)}${l.starter ? '<span class="muted">*</span>' : ''}</td><td class="num"><strong>${l.pts}</strong></td><td class="num">${l.fgm2}/${l.fga2}</td><td class="num">${l.fgm3}/${l.fga3}</td><td class="num">${l.ftm}/${l.fta}</td><td class="num">${l.reb}</td><td class="num">${l.ast}</td><td class="num">${l.stl}</td><td class="num">${l.tov}</td><td class="num">${l.blk}</td><td class="num">${l.pf}</td><td class="num">${l.pm > 0 ? '+' : ''}${l.pm}</td><td class="num">${l.pir}</td></tr>`; }).join('')}
</tbody></table></div><p class="muted small">* started the game.</p></section>
<script type="application/json" id="share-data">${shareJson}</script>`, 'players.html', hero, { scripts: `<script src="share.js?v=${assetVersion()}" defer></script>` });
}

// Method page
writePage('method.html', 'How we calculate', `

<section class="card prose">
<h2>Where the data comes from</h2>
<p>${IS_EL ? "Each night the site downloads the box score of every finished game from the EuroLeague's live data feed, the same feed behind euroleaguebasketball.net." : 'Each night the site downloads the box score and play-by-play of every finished game from the league\'s official LiveStats files on basket.co.il, the same data behind the league\'s own game pages.'} All games are downloaded again every night, so any correction the league makes after a game is picked up.</p>
<h2>Accuracy checks</h2>
<p>Before the site is updated, every game must pass all of these checks. If one fails, the site keeps showing the previous day's numbers.</p>
<ul>
<li>The final score in the box score equals the official result.</li>
<li>Each player's points equal 2 × two-pointers + 3 × three-pointers + free throws.</li>
<li>Players' points, shots, rebounds, assists, steals, blocks, turnovers and fouls add up to the team total.</li>
<li>Players' minutes add up to 200 (plus 25 for each overtime).</li>
<li>No player made more shots than he attempted, and offensive + defensive rebounds equal total rebounds.</li>
<li>No game is counted twice, and no team is missing games.</li>
</ul>
<h2>Formulas</h2>
<dl>
<dt>Possessions</dt><dd>FGA − offensive rebounds + turnovers + 0.44 × FTA, averaged over both teams in the game.</dd>
<dt>Offensive rating (ORtg)</dt><dd>Points scored per 100 possessions.</dd>
<dt>Defensive rating (DRtg)</dt><dd>Points allowed per 100 possessions. Lower is better.</dd>
<dt>Net rating</dt><dd>ORtg − DRtg.</dd>
<dt>Pace</dt><dd>Possessions per 40 minutes.</dd>
<dt>True shooting % (TS%)</dt><dd>Points ÷ (2 × (FGA + 0.44 × FTA)). Counts threes and free throws fairly.</dd>
<dt>Effective FG% (eFG%)</dt><dd>(FGM + 0.5 × 3PM) ÷ FGA.</dd>
<dt>Usage rate (USG%)</dt><dd>Share of the team's plays a player finished while on the court: 100 × (FGA + 0.44 × FTA + TOV) × (team minutes ÷ 5) ÷ (player minutes × (team FGA + 0.44 × team FTA + team TOV)).</dd>
<dt>PIR</dt><dd>The official Performance Index Rating (VAL), taken directly from the box score.</dd>
<dt>PRA</dt><dd>Points + rebounds + assists per game.</dd>
<dt>Stocks</dt><dd>Steals + blocks per game.</dd>
</dl>
<h2>On/off, lineups and impact</h2>
<p>From the official play-by-play we track exactly which ten players are on the court at every moment. A game is only used if this reproduces the official final score and every player's official +/- and minutes; otherwise it is left out of these numbers.</p>
<dl>
<dt>On / off</dt><dd>The team's points scored minus points allowed per 100 possessions with the player on the court, and with him on the bench, in the games he played. The swing is the difference.</dd>
<dt>Lineups</dt><dd>The same, for each five-man group that played together.</dd>
<dt>Impact rating (RAPM)</dt><dd>Regularised adjusted plus-minus: a ridge regression over every stint of the season that estimates how many points per 100 possessions each player adds, after accounting for his teammates and opponents. It is pulled towards zero on purpose, so early in the season most values are small. Players with fewer than 150 possessions are not rated.</dd>
</dl>
<h2>Leaderboards</h2>
<p>${qualNote}</p>
</section>`, 'method.html', cover({ kicker: 'Methodology', title: 'How we calculate', lede: `Every number on this site comes from ${cfg.sourceText}. Nothing is typed in by hand, and every game is checked before it is published.` }));


// ---- Lineups tool data: one row per team, game and lineup (stints merged) ----
if (PBP) {
  const K = BOX_KEYS.filter((k) => k !== 'pts');
  const rows = new Map();
  for (const { game, stints } of pbpOk) {
    const A = game.home.code, B = game.away.code;
    for (const st of stints) {
      for (const [code, opp, ids, isHome, won] of [[A, B, st.home, 1, game.home.score > game.away.score ? 1 : 0], [B, A, st.away, 0, game.away.score > game.home.score ? 1 : 0]]) {
        const key = `${game.gameCode}|${code}|${ids.join(',')}`;
        if (!rows.has(key)) rows.set(key, { code, ids, g: game.gameCode, isHome, won, secs: 0, me: Object.fromEntries(K.map((k) => [k, 0])), op: Object.fromEntries(K.map((k) => [k, 0])) });
        const r = rows.get(key); r.secs += st.secs;
        for (const k of K) { r.me[k] += st.box[code][k]; r.op[k] += st.box[opp][k]; }
      }
    }
  }
  const usedIds = new Set([...rows.values()].flatMap((r) => r.ids));
  const out = {
    keys: K,
    players: Object.fromEntries(players.filter((q) => usedIds.has(q.id)).map((q) => [q.id, [q.name, q.tv, playerHref(q.id)]])),
    teams: Object.fromEntries(teams.map((t) => [t.code, [t.tv, titleCase(t.name), crests.get(t.code) || null, teamHref(t.code)]])),
    games: Object.fromEntries(pbpOk.map(({ game }) => [game.gameCode, [game.date, game.round, game.home.code, game.away.code, game.home.score, game.away.score]])),
    rows: [...rows.values()].map((r) => [r.code, r.ids.join(','), r.g, r.isHome, r.won, r.secs, ...K.map((k) => r.me[k]), ...K.map((k) => r.op[k])]),
    note: `${pbpOk.length} of ${rawPbp.size} games`
  };
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, 'lineups.json'), JSON.stringify(out));
}
// ---- Records: single-game highs, special numbers and streaks for players and teams (filter by team / player) ----
{
  const RG = [...games].sort((a, b) => a.date.localeCompare(b.date) || a.gameCode - b.gameCode);
  const PK = ['min', 'pts', 'reb', 'oreb', 'dreb', 'ast', 'stl', 'blk', 'tov', 'pf', 'fd', 'fgm2', 'fga2', 'fgm3', 'fga3', 'ftm', 'fta', 'pir', 'pm'];
  const TK = ['fgm2', 'fga2', 'fgm3', 'fga3', 'ftm', 'fta', 'oreb', 'dreb', 'ast', 'stl', 'blk', 'tov', 'pf', 'pir'];
  const pl = {}, tm = {};
  const pg = [], tg = [];
  RG.forEach((g, gi) => {
    for (const [me, op, home] of [[g.home, g.away, 1], [g.away, g.home, 0]]) {
      tm[me.code] ||= [me.tv, titleCase(me.name)];
      tg.push([gi, me.code, op.code, home, me.score, op.score, ...TK.map((k) => me.totals[k] ?? 0), me.quarters || null, Math.round(me.teamMinutes || 200)]);
      for (const p of me.players) {
        if (!(p.min > 0)) continue;
        pl[p.id] ||= [p.name, playerHref(p.id)];
        pg.push([gi, p.id, me.code, p.starter ? 1 : 0, ...PK.map((k) => (k === 'min' ? Math.round(p.min * 10) / 10 : p[k] ?? 0))]);
      }
    }
  });
  writeFileSync(join(OUT, 'records.json'), JSON.stringify({ pk: PK, tk: TK, players: pl, teams: tm,
    games: RG.map((g) => [g.gameCode, g.date, g.round || null, gameHref(g.gameCode)]), pg, tg, league: cfg.shortName || cfg.leagueName || 'EuroLeague' }));
  writePage('records.html', 'Records', `<div id="records-app"><p class="muted">Loading the records…</p></div>`, 'records.html',
    cover({ kicker: esc(roundLine), title: 'Season records', lede: 'The biggest single-game numbers of the season, special games (30-point nights, triple-doubles, perfect shooting…) and streaks — for every player and team. Pick a team or a player (or type a name) to see only their records, and pick an opponent to see records against that team; filter home or away, wins or losses.' }),
    { scripts: `<script src="records.js?v=${assetVersion()}" defer></script>` });
  copyFileSync('static/records.js', join(OUT, 'records.js'));
}
writePage('lineups.html', 'Lineups', `<div id="lineups-app"><p class="muted">Loading…</p></div>`, 'lineups.html',
  cover({ kicker: esc(roundLine), title: 'Lineups', lede: 'Every five-man unit, and every 2-, 3- and 4-man combination, built from the official play-by-play. Pick a team, then choose the players (a pair, three, four or five) and the games you want. Sort any column, and switch between totals, per game, per 40 minutes and per 100 possessions.' }),
  { scripts: `<script src="lineups.js?v=${assetVersion()}" defer></script>` });

// Hapoel's next game in the other competition, so "Live — our game" always opens the right one.
const otherNext = (dir) => { try { const now = Date.now() - 4 * 3600000; return JSON.parse(readFileSync(join('data', 'raw', dir, '_schedule.json'), 'utf8')).filter((x) => (x.h?.code === 'HTA' || x.a?.code === 'HTA') && !x.played && x.utc && new Date(x.utc).getTime() > now).sort((a, b) => String(a.utc).localeCompare(String(b.utc))).map((x) => ({ utc: x.utc }))[0] || null; } catch { return null; } };
// ---- Live games (read from the official live feed in the browser) ----
const LIVE_CFG = IS_EL ? {
  season: cfg.seasonCode,
  firstCode: Math.max(0, ...games.map((g) => Number(g.gameCode) || 0)) + 1,
  schedule: upcoming.slice(0, 40).map((x) => ({ c: Number(x.c), r: x.r, utc: x.utc, ok: x.ok, venue: x.venue ? titleCase(x.venue) : '', h: x.h, a: x.a })),
  crests: Object.fromEntries([...crests]),
  players: Object.fromEntries(players.map((q) => [q.id, playerHref(q.id)]))
} : null;
if (IS_EL) writePage('hapoel-live.html', 'Live — our game', `<div id="live-app"><p class="muted">Connecting to the EuroLeague live feed…</p></div>
<script type="application/json" id="live-config">${JSON.stringify({ ...LIVE_CFG, us: 'HTA', other: otherNext(baseCfg.leagues?.il?.dataDir || 'ISR2027'), schedule: upcoming.filter((x) => x.h.code === 'HTA' || x.a.code === 'HTA').slice(0, 6).map((x) => ({ c: Number(x.c), r: x.r, utc: x.utc, ok: x.ok, venue: x.venue ? titleCase(x.venue) : '', h: x.h, a: x.a })) }).replace(/</g, '\\u003c')}</script>`, 'index.html',
  '', { head: '<meta name="robots" content="noindex, nofollow">', scripts: `<script>window.HTA_STAFF_CFG = ${JSON.stringify({ salt: cfg.internal?.salt, iterations: cfg.internal?.iterations, repo: process.env.GITHUB_REPOSITORY || cfg.internal?.repo || 'hta-lab/hta-lab.github.io', branch: process.env.GITHUB_REF_NAME || 'main', path: 'scouting/plan.enc', root: '', comp: LEAGUE }).replace(/</g, '\\u003c')};</script><script src="staff.js?v=${assetVersion()}" defer></script><script type="module" src="live.js?v=${assetVersion()}"></script>` });
// Winner League: the same bench page, fed in the browser from the league's own LiveStats file (basket.co.il).
if (LEAGUE === 'il') {
  const mine = upcoming.filter((x) => x.h.code === 'HTA' || x.a.code === 'HTA').slice(0, 6);
  const ilCfg = { lg: 'il', us: 'HTA', other: otherNext(baseCfg.seasonCode), season: String(cfg.dataDir || 'ISR'), year: Number(String(cfg.dataDir || '').replace(/\D/g, '')) || 2027, firstCode: 0,
    schedule: mine.map((x) => ({ c: Number(x.c), r: x.r, utc: x.utc, ok: x.ok, ext: x.ext || null, venue: x.venue ? titleCase(x.venue) : '', h: x.h, a: x.a })),
    crests: Object.fromEntries([...crests]), players: Object.fromEntries(players.map((q) => [q.id, playerHref(q.id)])) };
  writePage('hapoel-live.html', 'Live — our game (Winner League)', `<div id="live-app"><p class="muted">Connecting to the Winner League live stats…</p></div>
<script type="application/json" id="live-config">${JSON.stringify(ilCfg).replace(/</g, '\\u003c')}</script>`, 'index.html',
    '', { head: '<meta name="robots" content="noindex, nofollow">', scripts: `<script>window.HTA_STAFF_CFG = ${JSON.stringify({ salt: cfg.internal?.salt, iterations: cfg.internal?.iterations, repo: process.env.GITHUB_REPOSITORY || cfg.internal?.repo || 'hta-lab/hta-lab.github.io', branch: process.env.GITHUB_REF_NAME || 'main', path: 'scouting/plan.enc', root: '../', comp: LEAGUE }).replace(/</g, '\\u003c')};</script><script src="staff.js?v=${assetVersion()}" defer></script><script type="module" src="live.js?v=${assetVersion()}"></script>` });
}
if (IS_EL) writePage('live.html', 'Live', `<div id="live-app"><p class="muted">Connecting to the EuroLeague live feed…</p></div>
<script type="application/json" id="live-config">${JSON.stringify({
  season: cfg.seasonCode,
  firstCode: Math.max(0, ...games.map((g) => Number(g.gameCode) || 0)) + 1,
  schedule: upcoming.slice(0, 40).map((x) => ({ c: Number(x.c), r: x.r, utc: x.utc, ok: x.ok, venue: x.venue ? titleCase(x.venue) : '', h: x.h, a: x.a })),
  crests: Object.fromEntries([...crests]),
  players: Object.fromEntries(players.map((q) => [q.id, playerHref(q.id)]))
}).replace(/</g, '\\u003c')}</script>`, 'live.html',
  cover({ kicker: 'Live', title: 'Live games', lede: 'Follow any EuroLeague game as it happens: score, box scores, who is on the court, game flow and every play, straight from the official live feed.' }),
  { scripts: `<script type="module" src="live.js?v=${assetVersion()}"></script>` });

// ---- Charges drawn: every offensive foul of the season ----
if (OFE.length) {
  const used = new Set(OFE.flatMap((e) => [e.drawnBy, e.committedBy]).filter(Boolean));
  const data = {
    teams: Object.fromEntries(teams.map((t) => [t.code, [t.tv, titleCase(t.name), crests.get(t.code) || null, teamHref(t.code)]])),
    teamGp: Object.fromEntries([...OFT].map(([c, e]) => [c, e.gp])),
    players: Object.fromEntries(players.filter((q) => used.has(q.id)).map((q) => [q.id, [q.name, q.tv, playerHref(q.id), q.gp, Math.round(q.totalMin)]])),
    games: Object.fromEntries([...new Set(OFE.map((e) => e.g))].map((g) => [g.gameCode, [g.date, g.round, gameHref(g.gameCode), g.home.code, g.away.code, g.home.score, g.away.score]])),
    ev: OFE.map((e) => { const draw = e.side === 'H' ? e.g.home.code : e.g.away.code, com = e.side === 'H' ? e.g.away.code : e.g.home.code; return [e.g.gameCode, e.period, e.clock, draw, e.drawnBy, com, e.committedBy, e.hs, e.as]; })
  };
  writePage('charges.html', 'Charges drawn', `<div id="charges-app"><p class="muted">Loading…</p></div>
<script type="application/json" id="charges-data">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`, HOME,
    cover({ kicker: esc(roundLine), title: 'Charges drawn', lede: `Every offensive foul of the season — ${OFE.length} in ${new Set(OFE.map((e) => e.g.gameCode)).size} games — with who drew it, who committed it, when and the score. The league's play-by-play records charges, illegal screens and push-offs all as "offensive foul", so all three are included.` }),
    { scripts: `<script src="charges.js?v=${assetVersion()}" defer></script>` });
}

// ---- Referees: every referee of the season, and Hapoel's record with each ----
const refName = (r) => (/[A-Za-z]/.test(r) ? formatName(r) : r);
const REFS = (() => {
  const m = new Map();
  for (const g of games) for (const r0 of g.refs || []) {
    const r = refName(r0); if (!m.has(r)) m.set(r, { name: r, games: [], hapW: 0, hapL: 0 });
    const e = m.get(r); e.games.push(g);
    if (HAP_GAME_CODE && (g.home.code === HAP_GAME_CODE || g.away.code === HAP_GAME_CODE)) { const me = g.home.code === HAP_GAME_CODE ? g.home : g.away, op = me === g.home ? g.away : g.home; if (me.score > op.score) e.hapW++; else e.hapL++; }
  }
  return [...m.values()].sort((a, b) => b.games.length - a.games.length || a.name.localeCompare(b.name));
})();
if (!REFS.length) writePage('referees.html', 'Referees', '<section class="card"><p class="muted">This league\'s data does not list the referees.</p></section>', HOME, cover({ kicker: esc(roundLine), title: 'Referees', lede: 'Referee data is not available for this league.' }));
if (REFS.length) {
  const avg = (list, f) => list.reduce((s, g) => s + f(g), 0) / (list.length || 1);
  const fouls = (g) => g.home.totals.pf + g.away.totals.pf, fta = (g) => g.home.totals.fta + g.away.totals.fta, pts = (g) => g.home.score + g.away.score;
  const lg = { f: avg(games, fouls), t: avg(games, fta), p: avg(games, pts), h: 100 * games.filter((g) => g.home.score > g.away.score).length / (games.length || 1) };
  const cell = (v, txt, base, hiIsMore = true) => `<td class="num ${base != null && Math.abs(v - base) >= 0.1 * base ? (v > base ? 'ref-hi' : 'ref-lo') : ''}" data-v="${v}">${txt}</td>`;
  const rows = REFS.map((r) => { const n = r.games.length, F = avg(r.games, fouls), T = avg(r.games, fta), P = avg(r.games, pts), H = 100 * r.games.filter((g) => g.home.score > g.away.score).length / n; const hg = r.hapW + r.hapL;
    return `<tr><td data-v="${esc(r.name)}"><strong>${esc(r.name)}</strong></td><td class="num" data-v="${n}">${n}</td>${cell(F, F.toFixed(1), lg.f)}${cell(T, T.toFixed(1), lg.t)}${cell(P, P.toFixed(1), lg.p)}${cell(H, H.toFixed(0) + '%', lg.h)}<td class="num" data-v="${hg ? r.hapW / hg + hg / 1000 : -1}">${hg ? `<span class="${r.hapW >= r.hapL ? 'pos' : 'neg'}"><strong>${r.hapW}–${r.hapL}</strong></span>` : '–'}</td></tr>`; }).join('');
  // Hapoel games, one line per game, with the crew
  const hapGames = HAP_GAME_CODE ? games.filter((g) => g.home.code === HAP_GAME_CODE || g.away.code === HAP_GAME_CODE).sort((a, b) => b.date.localeCompare(a.date)) : [];
  const hapRows = hapGames.map((g) => { const me = g.home.code === HAP_GAME_CODE ? g.home : g.away, op = me === g.home ? g.away : g.home, w = me.score > op.score;
    return `<tr><td>${esc(fmtDate(g.date))}</td><td>${me === g.home ? 'vs' : 'at'} ${esc(titleCase(op.name))}</td><td class="${w ? 'pos' : 'neg'}"><a href="${gameHref(g.gameCode)}">${w ? 'W' : 'L'} ${me.score}–${op.score}</a></td><td class="small">${(g.refs || []).map((r) => esc(refName(r))).join(' · ') || '–'}</td><td class="num">${me.totals.pf}–${op.totals.pf}</td><td class="num">${me.totals.fta}–${op.totals.fta}</td></tr>`; }).join('');
  const hapByRef = REFS.filter((r) => r.hapW + r.hapL > 0).map((r) => { const hg = r.games.filter((g) => g.home.code === HAP_GAME_CODE || g.away.code === HAP_GAME_CODE); const side = (g) => (g.home.code === HAP_GAME_CODE ? [g.home, g.away] : [g.away, g.home]);
    const pf = avg(hg, (g) => side(g)[0].totals.pf), opf = avg(hg, (g) => side(g)[1].totals.pf), ft = avg(hg, (g) => side(g)[0].totals.fta), oft = avg(hg, (g) => side(g)[1].totals.fta);
    return `<tr><td><strong>${esc(r.name)}</strong></td><td class="num">${hg.length}</td><td class="num"><span class="${r.hapW >= r.hapL ? 'pos' : 'neg'}"><strong>${r.hapW}–${r.hapL}</strong></span></td><td class="num">${pf.toFixed(1)} – ${opf.toFixed(1)}</td><td class="num ${ft - oft >= 0 ? 'pos' : 'neg'}">${ft.toFixed(1)} – ${oft.toFixed(1)}</td></tr>`; }).join('');
  writePage('referees.html', 'Referees', `${hapByRef ? `<section class="card"><h2>Hapoel with each referee</h2><div class="scroll"><table class="rtab"><thead><tr><th>Referee</th><th class="num">Games</th><th class="num">Hapoel W–L</th><th class="num">Fouls (Hapoel – opp)</th><th class="num">Free throws (Hapoel – opp)</th></tr></thead><tbody>${hapByRef}</tbody></table></div><p class="muted small">Per game, in Hapoel's games refereed by him. Records with a few games are a small sample.</p></section>` : ''}
<section class="card"><h2>All referees this season</h2><p class="muted">Per game in the games each referee worked. League average: ${lg.f.toFixed(1)} fouls, ${lg.t.toFixed(1)} free-throw attempts, ${lg.p.toFixed(1)} points, home teams win ${lg.h.toFixed(0)}%. Red = at least 10% above the league average, blue = at least 10% below. Click a column to sort.</p>
<div class="scroll"><table class="sortable ref-t"><thead><tr><th scope="col"><button type="button">Referee</button></th><th scope="col" class="num"><button type="button">Games</button></th><th scope="col" class="num"><button type="button">Fouls</button></th><th scope="col" class="num"><button type="button">FTA</button></th><th scope="col" class="num"><button type="button">Points</button></th><th scope="col" class="num"><button type="button">Home wins</button></th><th scope="col" class="num"><button type="button">Hapoel W–L</button></th></tr></thead><tbody>${rows}</tbody></table></div></section>
${hapRows ? `<section class="card"><h2>Hapoel games and their crews</h2><div class="scroll"><table class="rtab"><thead><tr><th>Date</th><th>Game</th><th>Result</th><th>Referees</th><th class="num">Fouls</th><th class="num">FTA</th></tr></thead><tbody>${hapRows}</tbody></table></div></section>` : ''}`, HOME,
    cover({ kicker: esc(roundLine), title: 'Referees', lede: `Every referee of the season (${REFS.length}), how their games are called, and Hapoel's record with each of them.` }));
}

// ---- Game predictions and standings forecast (team ratings from this season, simulated to the end) ----
const FORECAST = (() => {
  if (games.length < 10 || teams.length < 4) return null;
  const P = teams.reduce((s, t) => s + t.pace, 0) / teams.length;
  const lgRtg = teams.reduce((s, t) => s + t.ortg, 0) / teams.length;
  const hm = games.reduce((s, g) => s + (g.home.score - g.away.score), 0) / games.length;
  const HCA = Math.max(0, Math.min(5, hm));
  const T = new Map(teams.map((t) => { const k = t.gp / (t.gp + 4); return [t.code, { t, o: lgRtg + (t.ortg - lgRtg) * k, d: lgRtg + (t.drtg - lgRtg) * k, pace: P + (t.pace - P) * k }]; }));
  const predict = (h, a) => { const H = T.get(h), A = T.get(a); if (!H || !A) return null; const pace = (H.pace + A.pace) / 2; const ph = pace * (H.o + A.d - lgRtg) / 100 + HCA / 2, pa = pace * (A.o + H.d - lgRtg) / 100 - HCA / 2; return { ph, pa, m: ph - pa }; };
  // spread of real results around the prediction (for win probabilities)
  const res = games.map((g) => { const p = predict(g.home.code, g.away.code); return p ? (g.home.score - g.away.score) - p.m : 0; });
  const sigma = Math.max(9, Math.min(14, Math.sqrt(res.reduce((s, x) => s + x * x, 0) / (res.length || 1))));
  const Phi = (z) => { const t = 1 / (1 + 0.2316419 * Math.abs(z)), d = 0.3989423 * Math.exp(-z * z / 2); const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))); return z > 0 ? 1 - p : p; };
  const prob = (h, a) => { const p = predict(h, a); return p ? { ...p, win: Phi(p.m / sigma) } : null; };
  const left = upcoming.filter((x) => T.has(x.h.code) && T.has(x.a.code) && !/play.?off|final/i.test(x.rn || ''));
  const N = 5000, cut = [1, 4, 6, 8, 10], count = new Map(teams.map((t) => [t.code, { wins: 0, pos: cut.map(() => 0) }]));
  const pr = left.map((x) => [x.h.code, x.a.code, prob(x.h.code, x.a.code).win]);
  let seed = 12345; const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  for (let i = 0; i < N; i++) {
    const w = new Map(teams.map((t) => [t.code, t.w]));
    for (const [h, a, p] of pr) { if (rnd() < p) w.set(h, w.get(h) + 1); else w.set(a, w.get(a) + 1); }
    const order = teams.map((t) => [t.code, w.get(t.code) + rnd() * 0.5 + (T.get(t.code).o - T.get(t.code).d) * 0.001]).sort((x, y) => y[1] - x[1]);
    order.forEach(([c], k) => { const e = count.get(c); e.wins += w.get(c); cut.forEach((n, j) => { if (k < n) e.pos[j]++; }); });
  }
  const table = teams.map((t) => { const e = count.get(t.code); return { code: t.code, name: t.name, tv: t.tv, w: t.w, l: t.l, rating: T.get(t.code).o - T.get(t.code).d, expW: e.wins / N, games: t.gp + left.filter((x) => x.h.code === t.code || x.a.code === t.code).length, p: e.pos.map((v) => v / N) }; }).sort((a, b) => b.expW - a.expW);
  // what one game is worth: the chances with that game won and lost (same simulations otherwise)
  const whatIf = (code, gc, n = 3000) => {
    const out = {};
    for (const force of [1, 0]) {
      let s2 = 777, top6 = 0, top10 = 0; const rnd2 = () => ((s2 = (s2 * 1103515245 + 12345) % 2147483648) / 2147483648);
      for (let i = 0; i < n; i++) {
        const w = new Map(teams.map((t) => [t.code, t.w]));
        for (let k = 0; k < pr.length; k++) { const [h, a, p] = pr[k]; const x = left[k]; let hw; if (String(x.c) === String(gc)) hw = (h === code) === !!force; else hw = rnd2() < p; if (hw) w.set(h, w.get(h) + 1); else w.set(a, w.get(a) + 1); }
        const order = teams.map((t) => [t.code, w.get(t.code) + rnd2() * 0.5 + (T.get(t.code).o - T.get(t.code).d) * 0.001]).sort((x, y) => y[1] - x[1]);
        const k = order.findIndex(([c]) => c === code); if (k < 6) top6++; if (k < 10) top10++;
      }
      out[force ? 'win' : 'loss'] = { top6: top6 / n, top10: top10 / n };
    }
    return out;
  };
  // chance that `code` finishes in the top `topN` if one game (gc) goes to the home team or the away team
  const raceIf = (code, gc, homeWins, topN, n = 2000) => {
    let s2 = 4242, hit = 0; const rnd2 = () => ((s2 = (s2 * 1103515245 + 12345) % 2147483648) / 2147483648);
    for (let i = 0; i < n; i++) {
      const w = new Map(teams.map((t) => [t.code, t.w]));
      for (let k = 0; k < pr.length; k++) { const [h, a, p] = pr[k]; const hw = String(left[k].c) === String(gc) ? homeWins : rnd2() < p; if (hw) w.set(h, w.get(h) + 1); else w.set(a, w.get(a) + 1); }
      const order = teams.map((t) => [t.code, w.get(t.code) + rnd2() * 0.5 + (T.get(t.code).o - T.get(t.code).d) * 0.001]).sort((x, y) => y[1] - x[1]);
      if (order.findIndex(([c]) => c === code) < topN) hit++;
    }
    return hit / n;
  };
  const sosLeft = (code) => { const o = left.filter((x) => x.h.code === code || x.a.code === code).map((x) => { const oc = x.h.code === code ? x.a.code : x.h.code; return T.get(oc).o - T.get(oc).d; }); return o.length ? { n: o.length, r: o.reduce((a, b) => a + b, 0) / o.length } : null; };
  return { prob, table, cut, sigma, HCA, left: left.length, N, whatIf, leftGames: left, raceIf, sosLeft };
})();
if (!FORECAST) writePage('forecast.html', 'Forecast', '<section class="card"><p class="muted">The forecast starts once enough games have been played.</p></section>', HOME, cover({ kicker: esc(roundLine), title: 'Forecast', lede: 'Not enough games yet.' }));
if (FORECAST) {
  const pc = (v) => (v >= 0.995 ? '>99%' : v <= 0.005 ? (v > 0 ? '<1%' : '–') : Math.round(100 * v) + '%');
  const heat = (v) => `style="background:rgba(200,16,46,${(0.08 + 0.6 * v).toFixed(2)})"`;
  const nextRound = upcoming.length ? upcoming.filter((x) => x.r === upcoming[0].r) : [];
  const predRow = (x) => { const p = FORECAST.prob(x.h.code, x.a.code); if (!p) return ''; const hap = x.h.code === HAP_GAME_CODE || x.a.code === HAP_GAME_CODE; return `<tr${hap ? ' class="hap-row"' : ''}><td>${timeTag(x)}</td><td>${esc(titleCase(x.h.name))} <span class="muted">vs</span> ${esc(titleCase(x.a.name))}</td><td class="num"><strong>${Math.round(p.ph)}–${Math.round(p.pa)}</strong></td><td class="num">${pc(p.win)} – ${pc(1 - p.win)}</td></tr>`; };
  const hapNext = HAP_GAME_CODE ? upcoming.filter((x) => x.h.code === HAP_GAME_CODE || x.a.code === HAP_GAME_CODE).slice(0, 8) : [];
  writePage('forecast.html', 'Forecast', `${hapNext.length ? `<section class="card"><h2>Hapoel's next games</h2><div class="scroll"><table class="rtab"><thead><tr><th>Date</th><th>Game</th><th class="num">Expected score</th><th class="num">Win chance (home – away)</th></tr></thead><tbody>${hapNext.map(predRow).join('')}</tbody></table></div></section>` : ''}
<section class="card"><h2>Standings forecast</h2><p class="muted">${FORECAST.N.toLocaleString('en')} simulations of the ${FORECAST.left} games left, from each team's ratings this season (offense, defense and pace, pulled towards the league average early in the season) and home court (+${FORECAST.HCA.toFixed(1)}).${IS_EL ? ' EuroLeague: 1–6 go to the playoffs, 7–10 to the play-in.' : ''}</p>
<div class="scroll"><table class="rtab fc-t"><thead><tr><th>Team</th><th class="num">Now</th><th class="num">Rating</th><th class="num">Projected</th>${FORECAST.cut.map((n) => `<th class="num">${n === 1 ? '1st' : 'Top ' + n}</th>`).join('')}</tr></thead><tbody>
${FORECAST.table.map((r) => `<tr${r.code === HAP_GAME_CODE ? ' class="hap-row"' : ''}><td>${crests.has(r.code) ? `<img class="crest small" src="${esc(crests.get(r.code))}" alt="" width="20" height="20"> ` : ''}<a href="${teamHref(r.code)}">${esc(titleCase(r.name))}</a></td><td class="num">${r.w}–${r.l}</td><td class="num">${r.rating > 0 ? '+' : ''}${r.rating.toFixed(1)}</td><td class="num"><strong>${r.expW.toFixed(1)}–${(r.games - r.expW).toFixed(1)}</strong></td>${r.p.map((v) => `<td class="num" ${heat(v)}>${pc(v)}</td>`).join('')}</tr>`).join('')}
</tbody></table></div><p class="muted small">Rating = expected points per 100 possessions against an average team. A forecast, not a certainty: injuries, trades and coaching changes are not in the numbers.</p></section>
${hapNext.length && IS_EL ? (() => { const rows = hapNext.slice(0, 5).filter((x) => FORECAST.leftGames.some((l) => String(l.c) === String(x.c))).map((x) => { const w = FORECAST.whatIf(HAP_GAME_CODE, x.c), p = FORECAST.prob(x.h.code, x.a.code), hw = x.h.code === HAP_GAME_CODE ? p.win : 1 - p.win, o = x.h.code === HAP_GAME_CODE ? x.a : x.h; return `<tr><td>${timeTag(x)}</td><td>${x.h.code === HAP_GAME_CODE ? 'vs' : 'at'} ${esc(titleCase(o.name))}</td><td class="num">${pc(hw)}</td><td class="num"><strong>${pc(w.win.top6)}</strong> / ${pc(w.loss.top6)}</td><td class="num"><strong>${Math.round(100 * (w.win.top6 - w.loss.top6))}</strong> pts</td><td class="num"><strong>${pc(w.win.top10)}</strong> / ${pc(w.loss.top10)}</td><td class="num"><strong>${Math.round(100 * (w.win.top10 - w.loss.top10))}</strong> pts</td></tr>`; }).join(''); return rows ? `<section class="card"><h2>What each Hapoel game is worth</h2><p class="muted">Hapoel’s chances of finishing in the top 6 (playoffs) and top 10 (play-in) if we win the game / if we lose it, from the same simulations as below.</p><div class="scroll"><table class="rtab"><thead><tr><th>Date</th><th>Game</th><th class="num">Win chance</th><th class="num">Top 6: win / loss</th><th class="num">Swing</th><th class="num">Top 10: win / loss</th><th class="num">Swing</th></tr></thead><tbody>${rows}</tbody></table></div></section>` : ''; })() : ''}
${HAP_GAME_CODE && FORECAST.table.some((r) => r.code === HAP_GAME_CODE) ? (() => {
  const topN = IS_EL ? 6 : 4, j = FORECAST.cut.indexOf(topN), me = FORECAST.table.find((r) => r.code === HAP_GAME_CODE), base = me.p[j];
  const rivals = FORECAST.table.filter((r) => r.code !== HAP_GAME_CODE && Math.abs(r.w - me.w) <= 3).slice(0, 8);
  const rRows = [me, ...rivals].sort((a, b) => b.expW - a.expW).map((r) => { const s = FORECAST.sosLeft(r.code); return `<tr${r.code === HAP_GAME_CODE ? ' class="hap-row"' : ''}><td>${esc(titleCase(r.name))}</td><td class="num">${r.w}–${r.l}</td><td class="num">${r.w - me.w > 0 ? '+' : r.w - me.w < 0 ? '−' : ''}${Math.abs(r.w - me.w)}</td><td class="num">${s ? s.n : 0}</td><td class="num">${s ? (s.r > 0 ? '+' : '') + s.r.toFixed(1) : '–'}</td><td class="num"><strong>${pc(r.p[j])}</strong></td></tr>`; }).join('');
  const r1 = upcoming.length ? upcoming[0].r : null, soon = FORECAST.leftGames.filter((x) => x.h.code !== HAP_GAME_CODE && x.a.code !== HAP_GAME_CODE).slice(0, IS_EL ? 18 : 12);
  const watch = soon.map((x) => { const ph = FORECAST.raceIf(HAP_GAME_CODE, x.c, true, topN, 4000), pa = FORECAST.raceIf(HAP_GAME_CODE, x.c, false, topN, 4000); return { x, ph, pa, d: Math.abs(ph - pa) }; }).filter((w) => w.d >= 0.005).sort((a, b) => b.d - a.d).slice(0, 8);
  const wRows = watch.map(({ x, ph, pa }) => { const root = ph >= pa ? x.h : x.a; return `<tr><td>${timeTag(x)}</td><td>${esc(titleCase(x.h.name))} <span class="muted">vs</span> ${esc(titleCase(x.a.name))}</td><td class="num">${pc(ph)}</td><td class="num">${pc(pa)}</td><td><strong>${esc(titleCase(root.name))}</strong> <span class="muted small">(+${Math.round(100 * Math.abs(ph - pa))} pts)</span></td></tr>`; }).join('');
  // magic numbers: our extra wins that guarantee finishing ahead of enough teams (ties ignored)
  const LG = FORECAST.leftGames, leftOf = (c) => LG.filter((x) => x.h.code === c || x.a.code === c).length, myLeft = leftOf(HAP_GAME_CODE);
  const others = FORECAST.table.filter((r) => r.code !== HAP_GAME_CODE), need = others.map((r) => Math.max(0, r.w + leftOf(r.code) - me.w + 1)).sort((a, b) => a - b);
  const magic = (n) => need[others.length - (n - 1) - 1] ?? null;
  const likely = (n) => { const e = others.map((r) => r.expW).sort((a, b) => b - a)[n - 1]; return e == null ? null : Math.round(e); };
  const mRow = (n) => { const m = magic(n); return `<tr><td>Top ${n}</td><td class="num"><strong>${m == null ? '–' : m > myLeft ? 'not yet possible' : m === 0 ? 'clinched' : m}</strong></td><td class="num">${likely(n) ?? '–'}</td><td class="num">${pc(me.p[FORECAST.cut.indexOf(n)] ?? null)}</td></tr>`; };
  const magicHtml = `<h3>Magic numbers</h3><table class="rtab"><thead><tr><th></th><th class="num">More wins that guarantee it</th><th class="num">Projected wins of the team in that place</th><th class="num">Our chance</th></tr></thead><tbody>${FORECAST.cut.filter((n) => n > 1 && n <= (IS_EL ? 10 : 8)).map(mRow).join('')}</tbody></table><p class="muted small">We have ${me.w} wins and ${myLeft} games left; projected final: <strong>${Math.round(me.expW)}</strong> wins. “Not yet possible” = too early to be sure with our wins alone, whatever happens. “Guarantee” = even if every other team wins all its remaining games against the rest; head-to-head tiebreaks are ignored, so the real number can be one lower.</p>`;
  // remaining schedule difficulty
  const ML = LG.filter((x) => x.h.code === HAP_GAME_CODE || x.a.code === HAP_GAME_CODE).map((x) => { const home = x.h.code === HAP_GAME_CODE, oc = home ? x.a.code : x.h.code, R = FORECAST.table.find((r) => r.code === oc); const d = (R?.rating ?? 0) + (home ? -FORECAST.HCA : FORECAST.HCA); return { x, home, oc, R, d }; });
  const dmax = Math.max(1, ...ML.map((m) => Math.abs(m.d)));
  let worst = -1, wi = -1; for (let i = 0; i + 2 < ML.length; i++) { const s3 = ML[i].d + ML[i + 1].d + ML[i + 2].d; if (s3 > worst) { worst = s3; wi = i; } }
  const sched = ML.length ? `<h3>Remaining schedule — hardest to easiest stretches</h3><div class="sd-list">${ML.map((m, i) => `<div class="sd-r${i >= wi && i < wi + 3 ? ' hard' : ''}"><span>${timeTag(m.x)}</span><span>${m.home ? 'vs' : '@'} ${esc(titleCase(m.R?.name || m.oc))}</span><span class="sd-b"><i style="width:${(50 + 50 * m.d / dmax).toFixed(0)}%;background:${m.d > 2 ? '#d7182a' : m.d < -2 ? '#1a7f4b' : '#e8a317'}"></i></span><b>${m.d > 0 ? '+' : ''}${m.d.toFixed(1)}</b></div>`).join('')}</div><p class="muted small">Difficulty = opponent’s rating (points per 100 better than average) plus home court for them when we are away (${FORECAST.HCA.toFixed(1)}). Highlighted: the hardest three-game stretch.</p>` : '';
  return `<section class="card" id="race"><h2>The race for the top ${topN}</h2><p>Hapoel’s chance today: <strong>${pc(base)}</strong>. The teams within three wins of us, the strength of the opponents each has left, and the other games that move our chances most.</p>
<div><h3>Teams around us</h3><div class="scroll"><table class="rtab"><thead><tr><th>Team</th><th class="num">Now</th><th class="num">Wins ahead of us</th><th class="num">Games left</th><th class="num">Opponents left (rating)</th><th class="num">Top ${topN}</th></tr></thead><tbody>${rRows}</tbody></table><p class="muted small">Opponents left = average rating of the teams each still has to play; higher is a harder schedule.</p></div>
<h3>Games to watch — who to root for</h3>${wRows ? `<div class="scroll"><table class="rtab"><thead><tr><th>Date</th><th>Game</th><th class="num">Our chance if home team wins</th><th class="num">… if away team wins</th><th>Root for</th></tr></thead><tbody>${wRows}</tbody></table></div>` : '<p class="muted">No upcoming game moves our chances by a point or more.</p>'}<p class="muted small">The next ${soon.length} games not involving Hapoel, each simulated both ways (4,000 runs each, same random draws both ways).</p></div>${magicHtml}${sched}</section>`;
})() : ''}
${nextRound.length ? `<section class="card"><h2>Next round: predictions</h2><div class="scroll"><table class="rtab"><thead><tr><th>Date</th><th>Game</th><th class="num">Expected score</th><th class="num">Win chance (home – away)</th></tr></thead><tbody>${nextRound.map(predRow).join('')}</tbody></table></div><p class="muted small">Typical miss: about ±${FORECAST.sigma.toFixed(0)} points on the margin.</p></section>` : ''}`, HOME,
    cover({ kicker: esc(roundLine), title: 'Forecast', lede: 'Expected scores and win chances for the next games, and how the final standings are likely to look — simulated from this season’s numbers.' }));
  writeFileSync(join(OUT, 'forecast-hapoel.json'), JSON.stringify(hapNext.map((x) => { const p = FORECAST.prob(x.h.code, x.a.code); return { c: x.c, h: x.h.code, a: x.a.code, ph: Math.round(p.ph), pa: Math.round(p.pa), win: x.h.code === HAP_GAME_CODE ? p.win : 1 - p.win }; })));
}

// ---- Hapoel against the top 10 of the league ----
if (HAP_GAME_CODE && teams.some((t) => t.code === HAP_GAME_CODE)) {
  const H = teams.find((t) => t.code === HAP_GAME_CODE);
  const top = teams.filter((t) => t.code !== HAP_GAME_CODE).sort((a, b) => a.rank - b.rank).slice(0, 10);
  const situ = (t) => { const fl = FLOW?.find((x) => x.code === t.code), sh = ALLSHOTS.filter((x) => x.team === t.code), shD = ALLSHOTS.filter((x) => x.opp === t.code), n = t.gp || 1; const ct = CLUTCH?.teams.find((x) => x.code === t.code), at = ATO?.find((x) => x.code === t.code);
    return { offTO: fl ? fl.offTO / fl.games : null, offTOA: fl ? fl.offTOA / fl.games : null, second: fl ? fl.second / fl.games : null, secondA: fl ? fl.secondA / fl.games : null, runs: fl ? fl.runs / fl.games : null, runsA: fl ? fl.runsA / fl.games : null,
      fb: sh.length ? sh.filter((x) => x.made && x.fb).reduce((a, x) => a + (x.is3 ? 3 : 2), 0) / n : null, paint: sh.length ? 2 * sh.filter((x) => x.made && !x.is3 && (x.z === 'rim' || x.z === 'paint')).length / n : null, paintA: shD.length ? 2 * shD.filter((x) => x.made && !x.is3 && (x.z === 'rim' || x.z === 'paint')).length / n : null,
      clutch: ct ? situRates({ secs: ct.secs, poss: ct.poss, possD: ct.possD, pf: ct.pf, pa: ct.pa, box: ct.box, opp: ct.opp }).net : null, ato: at && at.off.n ? at.off.pts / at.off.n : null }; };
  const S = new Map(teams.map((t) => [t.code, situ(t)]));
  const val = (t, k) => (k in t ? t[k] : S.get(t.code)[k]);
  const ROWS = [
    ['Efficiency', [['Net rating', 'net', true], ['Offensive rating', 'ortg', true], ['Defensive rating', 'drtg', false], ['Pace', 'pace', null], ['Points', 'ppg', true], ['Points allowed', 'oppg', false]]],
    ['Offense', [['eFG%', 'efg', true], ['True shooting %', 'ts', true], ['2P%', 'twoPct', true], ['3P%', 'threePct', true], ['3-point rate', 'threeRate', null], ['Free-throw rate', 'ftr', true], ['FT%', 'ftPct', true], ['Turnovers / 100', 'tov100', false], ['Offensive rebound %', 'orebPct', true], ['Assist rate', 'astRate', true]]],
    ['Defense', [['Opp eFG%', 'efgD', false], ['Opp 2P%', 'twoPctD', false], ['Opp 3P%', 'threePctD', false], ['Opp 3-point rate', 'threeRateD', false], ['Forced turnovers / 100', 'tov100D', true], ['Defensive rebound %', 'drebPct', true], ['Opp free-throw rate', 'ftrD', false], ['Steals', 'spg', true], ['Blocks', 'bpg', true]]],
    ['How the points come (per game)', [['Points off turnovers', 'offTO', true], ['Opp points off turnovers', 'offTOA', false], ['Second-chance points', 'second', true], ['Opp second-chance points', 'secondA', false], ['Fast-break points', 'fb', true], ['Points in the paint', 'paint', true], ['Opp points in the paint', 'paintA', false], ['Runs of 8+', 'runs', true], ['Opp runs of 8+', 'runsA', false]]],
    ['Close games', [['Clutch net rating', 'clutch', true], ['Points per possession after timeouts', 'ato', true]]]
  ];
  const gaps = [], okList = [];
  const body = ROWS.map(([grp, rows]) => {
    const r = rows.map(([label, k, good]) => {
      const hv = val(H, k); const tv = top.map((t) => val(t, k)).filter((v) => v != null && Number.isFinite(v)); if (hv == null || !tv.length) return '';
      const avg = tv.reduce((a, b) => a + b, 0) / tv.length, sd = Math.sqrt(tv.reduce((a, b) => a + (b - avg) ** 2, 0) / tv.length) || 1;
      const all = teams.map((t) => val(t, k)).filter((v) => v != null && Number.isFinite(v)).sort((a, b) => (good === false ? a - b : b - a));
      const rank = good == null ? null : 1 + all.indexOf(hv), best = good == null ? null : all[0];
      const d = hv - avg, z = good == null ? 0 : (good ? d : -d) / sd;
      if (good != null) (z < -0.5 ? gaps : z > 0.3 ? okList : []).push([z, label, hv, avg, rank]);
      const dp = k === 'ato' ? 2 : 1, f = (v) => (v == null ? '–' : v.toFixed(dp));
      const lo = Math.min(hv, ...tv), hi = Math.max(hv, ...tv), pos = (v) => (hi === lo ? 50 : 100 * (v - lo) / (hi - lo));
      return `<tr><td>${label}</td><td class="num"><strong class="${good == null ? '' : z >= 0 ? 'pos' : 'neg'}">${f(hv)}</strong>${rank ? ` <small class="muted">${ord(rank)}</small>` : ''}</td><td class="num">${f(avg)}</td><td class="num ${good == null ? '' : z >= 0 ? 'pos' : 'neg'}">${d > 0 ? '+' : d < 0 ? '−' : ''}${Math.abs(d).toFixed(dp)}</td><td class="bm-strip"><span class="bm-rng"></span>${tv.map((v) => `<i style="left:${pos(v).toFixed(1)}%"></i>`).join('')}<b style="left:${pos(hv).toFixed(1)}%" title="Hapoel"></b><em style="left:${pos(avg).toFixed(1)}%" title="Top-10 average"></em></td><td class="num muted">${best == null ? '–' : f(best)}</td></tr>`;
    }).join('');
    return r ? `<tr class="bm-grp"><th colspan="6">${grp}</th></tr>${r}` : '';
  }).join('');
  const li = (arr, cls) => arr.sort((a, b) => (cls === 'neg' ? a[0] - b[0] : b[0] - a[0])).slice(0, 8).map(([z, l, hv, avg, rank]) => `<li><strong>${l}</strong>: Hapoel ${hv.toFixed(l.includes('timeouts') ? 2 : 1)}${rank ? ` (${ord(rank)})` : ''}, top 10 average ${avg.toFixed(l.includes('timeouts') ? 2 : 1)}</li>`).join('') || '<li class="muted">None</li>';
  writePage(`team-${safe(HAP_GAME_CODE)}-benchmark.html`, 'Hapoel against the top 10', `<p class="no-print" style="margin:0"><button type="button" class="btn" id="print-btn">Download as PDF</button></p>
<section class="card"><h2>Where Hapoel stands</h2><div class="r-two"><div><h3 class="neg">Biggest gaps to the top 10</h3><ol class="ud">${li(gaps, 'neg')}</ol></div><div><h3 class="pos">Already at top-10 level or better</h3><ol class="ud">${li(okList, 'pos')}</ol></div></div>
<p class="muted small">Top 10 = the ten best teams in the standings apart from Hapoel: ${top.map((t) => esc(t.tv)).join(', ')}. A gap counts when Hapoel is more than half a spread (standard deviation) of those teams below their average.</p></section>
<section class="card"><h2>Every category</h2><div class="scroll"><table class="rtab bm-t"><thead><tr><th>Stat</th><th class="num">Hapoel (rank)</th><th class="num">Top-10 avg</th><th class="num">Gap</th><th>Hapoel among the top 10</th><th class="num">Best in league</th></tr></thead><tbody>${body}</tbody></table></div>
<p class="muted small">In the strip: grey dots = the top-10 teams, black line = their average, red dot = Hapoel (left = lowest value, right = highest). Green / red = better / worse than the top-10 average.</p></section>`, 'teams.html',
    cover({ kicker: esc(cfg.shortName || cfg.leagueName || 'EuroLeague'), title: 'Hapoel against the top 10', lede: 'Every category next to the average of the ten best teams in the standings: what is already at that level, and the biggest gaps to close.', actions: `<a class="btn white" href="${teamHref(HAP_GAME_CODE)}">Hapoel team page</a>` }),
    { scripts: `<script>document.getElementById('print-btn').addEventListener('click', () => window.print());</script>` });
}

// ---- Lineup builder: pick any Hapoel players and see how they have done together ----
if (HAP_GAME_CODE && pbpOk.some((e) => e.game.home.code === HAP_GAME_CODE || e.game.away.code === HAP_GAME_CODE)) {
  const mine = pbpOk.filter((e) => e.game.home.code === HAP_GAME_CODE || e.game.away.code === HAP_GAME_CODE);
  const U = { 5: {}, 4: {}, 3: {}, 2: {}, 1: {} };
  for (const e of mine) { const sd = e.game.home.code === HAP_GAME_CODE ? 'H' : 'A'; for (const k of [5, 4, 3, 2, 1]) for (const u of gameUnits(e.game, e.stints, k)[sd]) { const key = u.ids.slice().sort().join(','); const o = U[k][key] ||= [0, 0, 0, 0, 0, 0]; o[0] += u.secs; o[1] += u.pf; o[2] += u.pa; o[3] += u.poss; o[4] += u.oposs; o[5]++; } }
  for (const k of Object.keys(U)) for (const key of Object.keys(U[k])) U[k][key] = U[k][key].map((v, i) => (i === 5 ? v : Math.round(v * 10) / 10));
  // team totals (to show each player's "off the court" numbers)
  const tot = [0, 0, 0, 0, 0]; for (const e of mine) for (const s2 of e.stints) { const h = e.game.home.code === HAP_GAME_CODE; tot[0] += s2.secs; tot[1] += h ? s2.pts[e.game.home.code] : s2.pts[e.game.away.code]; tot[2] += h ? s2.pts[e.game.away.code] : s2.pts[e.game.home.code]; tot[3] += h ? s2.possH : s2.possA; tot[4] += h ? s2.possA : s2.possH; }
  const ids = Object.keys(U[1]).sort((a, b) => U[1][b][0] - U[1][a][0]);
  const data = { games: mine.length, tot: tot.map((v) => Math.round(v * 10) / 10), players: ids.map((id) => [id, nameOf.get(id) || id, Math.round(U[1][id][0] / 60)]), U: { 5: U[5], 4: U[4], 3: U[3], 2: U[2] } };
  copyFileSync('static/lineupbuilder.js', join(OUT, 'lineupbuilder.js'));
  writePage(`team-${safe(HAP_GAME_CODE)}-lineup-builder.html`, 'Lineup builder', `<section class="card"><div id="lb-app"><p class="muted">Loading…</p></div></section>
<script type="application/json" id="lb-data">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`, 'lineups.html',
    cover({ kicker: esc(cfg.shortName || cfg.leagueName || 'EuroLeague'), title: 'Lineup builder', lede: `Pick up to five Hapoel players: how they have played together (${mine.length} games of lineups from the play-by-play), every pair and trio inside the group, and an estimate when the five have never shared the court.` }),
    { scripts: `<script src="lineupbuilder.js?v=${assetVersion()}" defer></script>` });
}

/** Same person key as static/staff.js: accents, case, punctuation and word order ignored. */
const pkey = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z\s]/g, ' ').split(/\s+/).filter(Boolean).sort().join(' ');
// Compact game log for the cross-league pages (injury report, opponents' domestic games): scripts/build-availability.mjs
writeFileSync(join(OUT, 'gamelog.json'), JSON.stringify({ league: LEAGUE, name: cfg.leagueName || cfg.shortName || LEAGUE, short: cfg.shortName || LEAGUE, hap: HAP_GAME_CODE || null,
  teams: Object.fromEntries(teams.map((t) => [t.code, [titleCase(t.name), t.tv]])),
  upcoming: upcoming.slice(0, 60).map((x) => [x.utc || null, x.h.code, x.a.code, x.r || null, Number(x.c) || null, x.venue || null]),
  games: sortedGames.map((g) => [g.date, g.gameCode, g.round ?? null, g.home.code, g.home.score, g.away.code, g.away.score, [...g.home.players.map((q) => [q.name, g.home.code, +(q.min || 0).toFixed(1), q.pts, q.reb, q.ast, q.pir, q.id]), ...g.away.players.map((q) => [q.name, g.away.code, +(q.min || 0).toFixed(1), q.pts, q.reb, q.ast, q.pir, q.id])], VENUES.get(g.gameCode) || null]) }));
// Staff store (availability marks, keys to the game, season goals): encrypted with the team password, see static/staff.js
const STAFF_CFG = JSON.stringify({ salt: cfg.internal?.salt, iterations: cfg.internal?.iterations, repo: process.env.GITHUB_REPOSITORY || cfg.internal?.repo || 'hta-lab/hta-lab.github.io', branch: process.env.GITHUB_REF_NAME || 'main', path: 'scouting/plan.enc', root: IS_EL ? '' : '../', comp: LEAGUE }).replace(/</g, '\\u003c');
if (IS_EL) { mkdirSync(OUT, { recursive: true }); writeFileSync(join(OUT, 'staff-cfg.json'), JSON.stringify({ ...JSON.parse(STAFF_CFG), root: '' })); }
const STAFF_TAG = `<script>window.HTA_STAFF_CFG = ${STAFF_CFG};</script><script src="${IS_EL ? '' : '../'}staff.js?v=${assetVersion()}" defer></script>`;
// ---- Insights: inside our games (runs, foul trouble, quarter edges, score situations), coach habits, passing, shot quality, clip list ----
/** When each player of a team usually plays: a 40-minute strip per player (darker = on the court more often, in the games he played) and the stretches he usually sits. */
function restStrip(rot) {
  if (!rot?.players?.length) return '';
  const top = rot.players.filter((p) => p.gp >= 2).sort((a, b) => b.mpg - a.mpg).slice(0, 10);
  const sits = (sh) => { const out = []; let a = null; for (let m = 0; m <= 40; m++) { const off = m < 40 && sh[m] < 0.35; if (off && a == null) a = m; if (!off && a != null) { if (m - a >= 2) out.push([a, m]); a = null; } } return out; };
  const lab = (a, b) => { const q = Math.floor(a / 10) + 1, qb = Math.floor((b - 1) / 10) + 1; return q === qb ? `Q${q} ${a - (q - 1) * 10}–${b - (q - 1) * 10}′` : `Q${q} ${a - (q - 1) * 10}′ – Q${qb} ${b - (qb - 1) * 10}′`; };
  const rows = top.map((p) => { const sh = p.share.map((v) => Math.min(1, rot.games ? v * rot.games / p.gp : 0)); const s = sits(sh);
    return `<tr><td>${esc(nameOf.get(p.id) || p.id)}</td><td class="num">${p.mpg.toFixed(1)}</td><td><div class="rest-strip">${sh.map((v, m) => `<span style="opacity:${(0.08 + 0.92 * v).toFixed(2)}" title="Minute ${m + 1}: on the court ${Math.round(100 * v)}% of his games"${m % 10 === 9 && m < 39 ? ' class="q-end"' : ''}></span>`).join('')}</div></td><td class="small">${s.length ? s.map(([a, b]) => lab(a, b)).join(', ') : '<span class="muted">rarely sits</span>'}</td></tr>`; }).join('');
  return `<div class="scroll"><table class="rtab"><thead><tr><th>Player</th><th class="num">Min</th><th>Minutes 1–40 (darker = on the court more often)</th><th>Usually sits</th></tr></thead><tbody>${rows}</tbody></table></div><p class="muted small">From the play-by-play of their ${rot.games} games, counting only the games each player played. “Usually sits” = 2+ minutes in a row in which he is on the court less than 35% of the time.</p>`;
}
const INS = (() => {
  if (!HAP_GAME_CODE || !pbpOk.length) return null;
  const sgn = (v) => (v == null || !Number.isFinite(v) ? '–' : (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(1));
  const per = pbpOk.map((e) => { const raw = rawPbp.get(e.game.gameCode); return raw ? { e, g: e.game, plays: playLog(e.game, raw).plays, ps: e.periodStints } : null; }).filter(Boolean);
  const sideOf = (g, code) => (g.home.code === code ? 'H' : g.away.code === code ? 'A' : null);
  const T = new Map(teams.map((t) => [t.code, { code: t.code, tv: t.tv, name: titleCase(t.name), g: 0, runsF: 0, runsA: 0, win: Object.fromEntries(WINDOWS.map(([k]) => [k, { pf: 0, pa: 0 }])), st: Object.fromEntries(STATES.map(([k]) => [k, { pf: 0, pa: 0, fga: 0, oreb: 0, tov: 0, fta: 0, ofga: 0, ooreb: 0, otov: 0, ofta: 0, secs: 0 }])), coach: [], pairs: [], drawn: new Map() }]));
  const runList = [];
  for (const x of per) {
    const rr = runsOf(x.plays, x.ps, 8);
    for (const side of ['H', 'A']) {
      const code = side === 'H' ? x.g.home.code : x.g.away.code, o = T.get(code); if (!o) continue;
      o.g++;
      o.runsF += rr.filter((r) => r.side === side).length; o.runsA += rr.filter((r) => r.side !== side).length;
      const w = windowPoints(x.plays, side); for (const k in w) { o.win[k].pf += w[k].pf; o.win[k].pa += w[k].pa; }
      const st = scoreStates(x.plays, side); for (const k in st) for (const f in st[k]) o.st[k][f] += st[k][f];
      const sideObj = side === 'H' ? x.g.home : x.g.away;
      o.coach.push({ g: x.g, ...coachGame(x.plays, x.ps, side, sideObj.players.filter((p) => p.starter).map((p) => p.id)) });
      o.pairs.push({ pairs: connections(x.plays), side });
      for (const p of x.plays) if (p[4] === 'RV' && p[2] === side && p[3]) o.drawn.set(p[3], (o.drawn.get(p[3]) || 0) + 1);
    }
    for (const r of rr) runList.push({ ...r, g: x.g });
  }
  const TL = [...T.values()].filter((o) => o.g);
  const rankBy = (f, hi = true) => { const v = TL.map(f).sort((a, b) => (hi ? b - a : a - b)); return (o) => 1 + v.indexOf(f(o)); };
  const H0 = T.get(HAP_GAME_CODE);
  const hapGames = per.filter((x) => sideOf(x.g, HAP_GAME_CODE));
  const nm = (id) => nameOf.get(id) || id;
  const qc = (per0, clock) => `Q${per0 > 4 ? 'OT' : per0} ${clock}`;
  const gameLbl = (g) => { const s = sideOf(g, HAP_GAME_CODE), op = s === 'H' ? g.away : g.home; return `${s === 'H' ? 'vs' : 'at'} ${op.tv}`; };
  // ---- Inside our games ----
  let insideHtml = '';
  if (H0 && hapGames.length) {
    const myRuns = runList.filter((r) => sideOf(r.g, HAP_GAME_CODE)).map((r) => ({ ...r, mine: (r.side === 'H') === (r.g.home.code === HAP_GAME_CODE) })).sort((a, b) => b.g.date.localeCompare(a.g.date) || a.t0 - b.t0);
    const against = myRuns.filter((r) => !r.mine), forUs = myRuns.filter((r) => r.mine);
    const onCount = (list, mineSide) => { const m = new Map(); for (const r of list) { const s = r.g.home.code === HAP_GAME_CODE ? 'H' : 'A'; for (const id of r.onStart[s] || []) m.set(id, (m.get(id) || 0) + 1); } return m; };
    const onA = onCount(against), onF = onCount(forUs);
    const ids = [...new Set([...onA.keys(), ...onF.keys()])].sort((a, b) => ((onF.get(b) || 0) - (onA.get(b) || 0)) - ((onF.get(a) || 0) - (onA.get(a) || 0)));
    const toStop = against.filter((r) => r.timeoutBy && r.timeoutBy !== r.side);
    const runRow = (r) => { const s = r.g.home.code === HAP_GAME_CODE ? 'H' : 'A'; const sc = s === 'H' ? r.scoreBefore : [r.scoreBefore[1], r.scoreBefore[0]];
      return `<tr><td><a href="${gameHref(r.g.gameCode)}">${esc(fmtDate(r.g.date))} ${esc(gameLbl(r.g))}</a></td><td class="num">${qc(r.period, r.clock0)}</td><td class="num"><strong class="${r.mine ? 'pos' : 'neg'}">${r.pts}–0</strong></td><td class="num">${sc[0]}–${sc[1]}</td><td class="small">${r.oppTov ? `${r.oppTov} TO` : ''}${r.oppTov && r.oppMiss ? ' · ' : ''}${r.oppMiss ? `${r.oppMiss} missed (${r.oppMiss3} threes)` : ''}</td><td class="small">${r.timeoutBy && r.timeoutBy !== r.side ? '<span class="chip">Timeout</span> ' : ''}${r.stopper ? esc(nm(r.stopper)) : 'end of game'}</td><td class="small">${(r.onStart[s] || []).map((id) => esc(nm(id))).join(' · ')}</td></tr>`; };
    const runTable = (list) => `<div class="scroll"><table class="rtab"><thead><tr><th>Game</th><th class="num">Started</th><th class="num">Run</th><th class="num">Score before (us–them)</th><th>During the run, the other team had</th><th>Stopped by</th><th>Hapoel five at the start</th></tr></thead><tbody>${list.slice(0, 25).map(runRow).join('')}</tbody></table></div>`;
    // foul trouble: each time a player picks up his 2nd foul in the 1st half (3rd before the last 5 min) or his 4th in the 2nd half
    const ft = new Map(), fo = new Map(), eps = [];
    // what he normally plays in those minutes: his share of games on the court in each minute (Q1 to Q4), all our games
    const ROT = new Map((rotationOf(pbpOk, HAP_GAME_CODE)?.players || []).map((r) => [r.id, r.share]));
    const usual = (pid, a, b) => { const sh = ROT.get(pid); if (!sh) return 0; let v = 0; for (let m = Math.floor(a / 60); m < Math.ceil(b / 60) && m < 40; m++) { const lo = Math.max(a, m * 60), hi = Math.min(b, m * 60 + 60); if (hi > lo) v += (sh[m] || 0) * (hi - lo); } return v; };
    const clockOf = (t) => { const q = Math.floor(t / CLOCK.q) + 1, rem = Math.round(CLOCK.q - (t % CLOCK.q)); return `Q${q} ${Math.floor(rem / 60)}:${String(rem % 60).padStart(2, '0')}`; };
    for (const x of hapGames) {
      const s = sideOf(x.g, HAP_GAME_CODE), sk = s === 'H' ? 'home' : 'away', me = HAP_GAME_CODE, op = s === 'H' ? x.g.away.code : x.g.home.code;
      const r = foulTrouble(x.plays, x.ps, s);
      for (const e of r.episodes) {
        // score from the foul to the end of the half, only while he was on the bench
        let pf = 0, pa = 0, bench = 0;
        for (const st of x.ps) { if (st.start == null) continue; const lo = Math.max(e.t, st.start), hi = Math.min(e.t + e.left, st.start + st.secs); if (hi <= lo || st[sk].includes(e.pid)) continue; const f = st.secs ? (hi - lo) / st.secs : 0; pf += (st.pts?.[me] || 0) * f; pa += (st.pts?.[op] || 0) * f; bench += hi - lo; }
        const exp = usual(e.pid, e.t, e.t + e.left), lost = Math.max(0, exp - e.played);
        eps.push({ ...e, g: x.g, exp, lost, pf, pa, bench });
        const o = ft.get(e.pid) || { n: 0, played: 0, exp: 0, lost: 0, pf: 0, pa: 0, kinds: {} };
        o.n++; o.played += e.played; o.exp += exp; o.lost += lost; o.pf += pf; o.pa += pa; o.kinds[e.kind] = (o.kinds[e.kind] || 0) + 1; ft.set(e.pid, o);
      }
      for (const id of r.fouledOut) fo.set(id, (fo.get(id) || 0) + 1);
    }
    const totalLost = eps.reduce((a, e) => a + e.lost, 0) / 60;
    const sitPf = eps.reduce((a, e) => a + e.pf, 0), sitPa = eps.reduce((a, e) => a + e.pa, 0);
    const maxLost = Math.max(1, ...[...ft.values()].map((o) => o.lost));
    const ftRows = [...ft].sort((a, b) => b[1].lost - a[1].lost).map(([id, o]) => { const net = Math.round(o.pf - o.pa); return `<tr><td><a href="${playerHref(id)}"><strong>${esc(nm(id))}</strong></a><br><span class="muted small">${Object.entries(o.kinds).map(([k, v]) => `${v}× ${k}`).join(' · ')}</span></td><td class="num"><strong>${o.n}</strong></td><td class="num">${(o.played / 60 / o.n).toFixed(1)} <span class="muted">of</span> ${(o.exp / 60 / o.n).toFixed(1)}</td><td><div class="ft-bar"><span style="width:${(100 * o.lost / maxLost).toFixed(0)}%"></span><b>${(o.lost / 60).toFixed(1)} min</b></div></td><td class="num"><strong class="${net >= 0 ? 'pos' : 'neg'}">${net > 0 ? '+' : ''}${net}</strong></td><td class="num">${fo.get(id) || '–'}</td></tr>`; }).join('');
    const worst = [...eps].sort((a, b) => b.lost - a.lost).slice(0, 5).map((e) => { const net = Math.round(e.pf - e.pa); return `<li><strong>${esc(nm(e.pid))}</strong> — <a href="${gameHref(e.g.gameCode)}">${esc(fmtDate(e.g.date))} ${esc(gameLbl(e.g))}</a>: ${esc(e.kind.split(',')[0])} at <strong>${clockOf(e.t)}</strong>. From there to ${e.left + e.t > 1200 ? 'the end of the game' : 'halftime'} he usually plays about ${Math.round(e.exp / 60)} minutes; this time he played ${Math.round(e.played / 60)}. While he sat we were <strong class="${net >= 0 ? 'pos' : 'neg'}">${net > 0 ? '+' : ''}${net}</strong>.</li>`; }).join('');
    // windows
    const winRank = (k) => rankBy((o) => (o.win[k].pf - o.win[k].pa) / o.g);
    const winRows = WINDOWS.map(([k, l]) => { const w = H0.win[k], n = (w.pf - w.pa) / H0.g; const lg = TL.reduce((a, o) => a + o.win[k].pf, 0) / TL.reduce((a, o) => a + o.g, 0); return `<tr><td>${l}</td><td class="num">${(w.pf / H0.g).toFixed(1)}</td><td class="num">${(w.pa / H0.g).toFixed(1)}</td><td class="num"><strong class="${n >= 0 ? 'pos' : 'neg'}">${sgn(n)}</strong></td><td class="num">${ord(winRank(k)(H0))}</td><td class="num muted">${lg.toFixed(1)}</td></tr>`; }).join('');
    // score states
    const stRate = (o, k) => { const s = o.st[k], p = possOf(s); return { ortg: p.off ? 100 * s.pf / p.off : null, drtg: p.def ? 100 * s.pa / p.def : null, min: s.secs / 60 }; };
    const lgSt = (k) => { const s = TL.reduce((a, o) => { for (const f in o.st[k]) a[f] = (a[f] || 0) + o.st[k][f]; return a; }, {}); const p = possOf(s); return p.off ? 100 * s.pf / p.off : null; };
    const stRows = STATES.map(([k, l]) => { const r = stRate(H0, k); return `<tr${k === 'garbage' ? ' class="muted"' : ''}><td>${l}</td><td class="num">${(r.min / H0.g).toFixed(1)}</td><td class="num">${f1(r.ortg)}</td><td class="num">${f1(r.drtg)}</td><td class="num"><strong class="${(r.ortg ?? 0) - (r.drtg ?? 0) >= 0 ? 'pos' : 'neg'}">${r.ortg == null || r.drtg == null ? '–' : sgn(r.ortg - r.drtg)}</strong></td><td class="num muted">${f1(lgSt(k))}</td></tr>`; }).join('');
    insideHtml = `<nav class="hap-toc"><a href="#runs">Runs</a><a href="#fouls">Foul trouble</a><a href="#quarters">Start and end of quarters</a><a href="#states">Score situations</a></nav>
<section class="card" id="runs"><h2>Scoring runs (8–0 or more)</h2><div class="r-grid"><div class="rs"><span>Our runs per game</span><b>${(H0.runsF / H0.g).toFixed(2)} <small>${ord(rankBy((o) => o.runsF / o.g)(H0))}</small></b></div><div class="rs"><span>Runs against per game</span><b>${(H0.runsA / H0.g).toFixed(2)} <small>${ord(rankBy((o) => o.runsA / o.g, false)(H0))}</small></b></div><div class="rs"><span>Runs against stopped with a timeout</span><b>${toStop.length} of ${against.length}</b></div><div class="rs"><span>Turnovers during runs against</span><b>${against.reduce((a, r) => a + r.oppTov, 0)}</b></div></div>
<h3>Runs against us</h3>${against.length ? runTable(against) : '<p class="muted">None.</p>'}
<h3>Our runs</h3>${forUs.length ? runTable(forUs) : '<p class="muted">None.</p>'}
<h3>Who is on the court when runs start</h3><div class="scroll"><table class="rtab"><thead><tr><th>Player</th><th class="num">Our runs</th><th class="num">Runs against</th><th class="num">Difference</th></tr></thead><tbody>${ids.slice(0, 14).map((id) => { const f = onF.get(id) || 0, a = onA.get(id) || 0; return `<tr><td>${esc(nm(id))}</td><td class="num">${f}</td><td class="num">${a}</td><td class="num"><strong class="${f - a >= 0 ? 'pos' : 'neg'}">${f - a > 0 ? '+' : ''}${f - a}</strong></td></tr>`; }).join('')}</tbody></table></div><p class="muted small">A run is unanswered points by one team. "During the run" counts the other team's turnovers and missed shots from their last basket to the end of the run.</p></section>
<section class="card" id="fouls"><h2>Foul trouble</h2>
<p class="ft-explain"><strong>How to read this:</strong> a player is in foul trouble when he picks up his <strong>2nd foul in the first half</strong> or his <strong>4th foul in the second half</strong>. Coaches usually sit him so he doesn’t foul out. Below: how many minutes that cost us, and how we played without him.</p>
<div class="r-grid"><div class="rs"><span>Times a player got into foul trouble</span><b>${eps.length} <small>in ${H0.g} games</small></b></div><div class="rs"><span>Minutes lost</span><b>${totalLost.toFixed(0)} <small>about ${(totalLost / H0.g).toFixed(1)} a game</small></b></div><div class="rs"><span>Our score while they sat</span><b class="${sitPf - sitPa >= 0 ? 'pos' : 'neg'}">${sitPf - sitPa >= 0 ? '+' : ''}${Math.round(sitPf - sitPa)}</b></div><div class="rs"><span>Fouled out</span><b>${[...fo.values()].reduce((a, b) => a + b, 0)} <small>times</small></b></div></div>
${ftRows ? `<h3>By player</h3><div class="scroll"><table class="rtab ft-t"><thead><tr><th>Player</th><th class="num">Times</th><th class="num">Played after the foul <span class="muted small">of usual min, each time</span></th><th>Minutes lost</th><th class="num">Score while he sat</th><th class="num">Fouled out</th></tr></thead><tbody>${ftRows}</tbody></table></div>
<h3>The 5 most costly cases</h3><ol class="ft-cases">${worst}</ol>` : '<p class="muted">No foul trouble yet.</p>'}
<p class="muted small">“He’d normally play” = how much he usually plays in those same minutes, from all our games this season. “Minutes lost” is the difference, up to halftime (1st-half fouls) or the end of the game (2nd-half fouls). Also counted: a 3rd foul before the last 5 minutes of the first half.</p></section>
<section class="card" id="quarters"><h2>Start and end of quarters</h2><div class="scroll"><table class="rtab"><thead><tr><th>Stretch</th><th class="num">Our pts/g</th><th class="num">Their pts/g</th><th class="num">Margin</th><th class="num">League rank</th><th class="num">League avg pts</th></tr></thead><tbody>${winRows}</tbody></table></div></section>
<section class="card" id="states"><h2>Score situations</h2><div class="scroll"><table class="rtab"><thead><tr><th>Score</th><th class="num">Min/g</th><th class="num">Off. rating</th><th class="num">Def. rating</th><th class="num">Net</th><th class="num">League off. rating</th></tr></thead><tbody>${stRows}</tbody></table></div><p class="muted small">The margin before each possession. Garbage time (4th quarter, 20+ points apart, or 15+ in the last 4 minutes) is shown separately and left out of the other rows. Close games in the last 5 minutes: see the clutch page.</p></section>`;
    writePage(`team-${safe(HAP_GAME_CODE)}-inside.html`, 'Inside our games', `<div class="split-page">${insideHtml}</div>`, HOME,
      cover({ kicker: 'Hapoel', title: 'Inside our games', lede: `Runs for and against, foul trouble, the start and end of quarters, and how we play by score — from the play-by-play of ${H0.g} ${cfg.shortName || ''} games.` }));
  }
  // ---- Weak spots: turnovers (live vs dead ball), how our possessions start, offensive rebounds allowed, defensive shot chart ----
  if (H0 && hapGames.length) {
    const PP = new Map(per.map((x) => [x.g.gameCode, possessions(x.plays)]));
    const pct = (a, b) => (b ? 100 * a / b : null);
    const sgn0 = (v) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)}`;
    // turnovers for every team (league ranks) — the opponent's possession right after each of our turnovers
    const TOV = new Map(TL.map((o) => [o.code, { g: 0, live: 0, off: 0, dead: 0, ptsLive: 0, quickLive: 0, ptsOff: 0, ptsDead: 0, quickDead: 0, byP: new Map() }]));
    for (const x of per) for (const side of ['H', 'A']) {
      const code = side === 'H' ? x.g.home.code : x.g.away.code, r = TOV.get(code); if (!r) continue; r.g++;
      for (const ps of PP.get(x.g.gameCode)) {
        if (ps.team === side || !['steal', 'offfoul', 'dead'].includes(ps.start) || ps.cause?.type !== 'TO') continue;
        const k = ps.start === 'steal' ? 'live' : ps.start === 'offfoul' ? 'off' : 'dead';
        r[k]++; if (k === 'live') { r.ptsLive += ps.pts; r.quickLive += ps.quick; } else if (k === 'off') r.ptsOff += ps.pts; else { r.ptsDead += ps.pts; r.quickDead += ps.quick; }
        const pid = ps.cause.pid || 'team'; const b = r.byP.get(pid) || { live: 0, off: 0, dead: 0, ptsLive: 0, quickLive: 0, ptsDead: 0 }; b[k]++; if (k === 'live') { b.ptsLive += ps.pts; b.quickLive += ps.quick; } else b.ptsDead += ps.pts; r.byP.set(pid, b);
      }
    }
    const TV = [...TOV.entries()].filter(([, r]) => r.g).map(([code, r]) => ({ code, ...r }));
    const rk = (f, hi = false) => { const v = TV.map(f).sort((a, b) => (hi ? b - a : a - b)); return (r) => 1 + v.indexOf(f(r)); };
    const me = TOV.get(HAP_GAME_CODE), g0 = me.g;
    const lgAvg = (f) => TV.reduce((a, r) => a + f(r), 0) / TV.length;
    const tile = (label, v, sub, rank) => `<div class="rs"><span>${label}</span><b>${v} <small>${sub || ''}${rank ? ` · ${ord(rank)}` : ''}</small></b></div>`;
    const perG = (r, k) => r[k] / r.g;
    const toRows = [...me.byP.entries()].map(([pid, b]) => ({ pid, ...b, n: b.live + b.off + b.dead })).sort((a, b) => b.ptsLive + b.ptsDead - (a.ptsLive + a.ptsDead)).filter((b) => b.n >= 2);
    const tovHtml = `<section class="card" id="turnovers"><h2>Turnovers: live ball vs dead ball</h2>
<p class="ft-explain"><strong>Live-ball turnover</strong> = the opponent steals it and can run: it usually costs a basket right away. <strong>Dead-ball turnover</strong> = out of bounds, travel, shot clock, offensive foul: the opponent inbounds and plays against our set defense. Points = what the opponent scored on that possession; “right away” = in its first 8 seconds.</p>
<div class="r-grid">${tile('Live-ball turnovers / game', perG(me, 'live').toFixed(1), `league ${lgAvg((r) => perG(r, 'live')).toFixed(1)}`, rk((r) => perG(r, 'live'))(me))}${tile('Their points off them / game', perG(me, 'ptsLive').toFixed(1), `${(me.ptsLive / Math.max(1, me.live)).toFixed(2)} per turnover`, rk((r) => perG(r, 'ptsLive'))(me))}${tile('Right away (8 sec)', perG(me, 'quickLive').toFixed(1), 'in the first 8 seconds')}${tile('Dead-ball turnovers / game', ((me.dead + me.off) / g0).toFixed(1), `${(me.off / g0).toFixed(1)} offensive fouls`, rk((r) => (r.dead + r.off) / r.g)(me))}${tile('Their points off them / game', ((me.ptsDead + me.ptsOff) / g0).toFixed(1), `${((me.ptsDead + me.ptsOff) / Math.max(1, me.dead + me.off)).toFixed(2)} per turnover`)}</div>
<div class="scroll"><table class="rtab"><thead><tr><th>Player</th><th class="num">Live-ball (stolen)</th><th class="num">Points off them</th><th class="num">…right away</th><th class="num">Offensive fouls</th><th class="num">Other dead-ball</th><th class="num">Points off dead-ball</th><th class="num">Points cost per game</th></tr></thead><tbody>${toRows.map((b) => `<tr><td>${b.pid === 'team' ? '<span class="muted">Team</span>' : `<a href="${playerHref(b.pid)}">${esc(nm(b.pid))}</a>`}</td><td class="num"><strong>${b.live}</strong></td><td class="num neg">${b.ptsLive}</td><td class="num">${b.quickLive}</td><td class="num">${b.off}</td><td class="num">${b.dead}</td><td class="num">${b.ptsDead}</td><td class="num"><strong>${((b.ptsLive + b.ptsDead) / g0).toFixed(1)}</strong></td></tr>`).join('')}</tbody></table></div>
<p class="muted small">League rank: 1st = fewest. A steal is matched to the turnover when it comes within 3 seconds; offensive fouls are counted on their own. From the ${g0} Hapoel games whose play-by-play matches the box score minute by minute (the Fast breaks &amp; turnovers ranking uses every game whose turnovers match, so its numbers can differ slightly).</p></section>`;
    // our offense by how the possession started, and who finishes it
    const ST = Object.fromEntries(START_TYPES.map(([k]) => [k, { n: 0, pts: 0, scored: 0, fin: new Map() }]));
    const LG = Object.fromEntries(START_TYPES.map(([k]) => [k, { n: 0, pts: 0 }]));
    for (const x of per) { const s = sideOf(x.g, HAP_GAME_CODE); for (const ps of PP.get(x.g.gameCode)) { if (LG[ps.start]) { LG[ps.start].n++; LG[ps.start].pts += ps.pts; } if (s && ps.team === s && ST[ps.start]) { const r = ST[ps.start]; r.n++; r.pts += ps.pts; if (ps.pts > 0) r.scored++; if (ps.first) { const f = r.fin.get(ps.first) || { n: 0, pts: 0 }; f.n++; f.pts += ps.pts; r.fin.set(ps.first, f); } } } }
    const startRows = START_TYPES.filter(([k]) => k !== 'period').map(([k, l]) => { const r = ST[k], lg = LG[k]; const ppp = r.n ? r.pts / r.n : null, lpp = lg.n ? lg.pts / lg.n : null; const top = [...r.fin.entries()].sort((a, b) => b[1].n - a[1].n).slice(0, 3).map(([id, f]) => `${esc(nm(id))} <span class="muted">${f.n} · ${(f.pts / f.n).toFixed(2)}</span>`).join('<br>');
      return `<tr><td><strong>${l.replace('their ', 'the opponent’s ')}</strong></td><td class="num">${(r.n / H0.g).toFixed(1)}</td><td class="num"><strong>${ppp == null ? '–' : ppp.toFixed(2)}</strong></td><td class="num muted">${lpp == null ? '–' : lpp.toFixed(2)}</td><td class="num"><strong class="${ppp != null && lpp != null && ppp >= lpp ? 'pos' : 'neg'}">${ppp != null && lpp != null ? sgn0(100 * (ppp - lpp)) : '–'}</strong></td><td class="num">${r.n ? Math.round(100 * r.scored / r.n) + '%' : '–'}</td><td class="small">${top}</td></tr>`; }).join('');
    const startHtml = `<section class="card" id="starts"><h2>How our possessions start</h2>
<p class="ft-explain">The same possession is very different after the opponent scores (we bring the ball up against a set defense) and after a defensive rebound or a steal (we can run). Points per possession, compared with the league.</p>
<div class="scroll"><table class="rtab"><thead><tr><th>Possession starts…</th><th class="num">Per game</th><th class="num">Our points per possession</th><th class="num">League</th><th class="num">Difference per 100</th><th class="num">Scored on</th><th>Who takes the first shot (times · points per possession)</th></tr></thead><tbody>${startRows}</tbody></table></div></section>`;
    // offensive rebounds allowed: who is on the court when the opponent misses
    const reb = new Map(), fives = new Map(); let tO = 0, tD = 0;
    for (const x of hapGames) {
      const s = sideOf(x.g, HAP_GAME_CODE), sk = s === 'H' ? 'home' : 'away';
      for (const p of x.plays) {
        const oppO = p[4] === 'O' && p[2] && p[2] !== s, ourD = p[4] === 'D' && p[2] === s; if (!oppO && !ourD) continue;
        const five = onCourtAt(x.ps, p[7])[sk] || []; if (five.length !== 5) continue;
        if (oppO) tO++; else tD++;
        for (const id of five) { const r = reb.get(id) || { o: 0, d: 0 }; r[oppO ? 'o' : 'd']++; reb.set(id, r); }
        const k = five.slice().sort().join(','); const f = fives.get(k) || { ids: five, o: 0, d: 0 }; f[oppO ? 'o' : 'd']++; fives.set(k, f);
        // who grabbed the defensive rebound: credited separately
        if (ourD && p[3]) { const r = reb.get(p[3]); r.mine = (r.mine || 0) + 1; }
      }
    }
    // our own offensive rebounding: who is on the court when we miss, and who goes and gets it
    const oreb = new Map(), ofives = new Map(); let oO = 0, oD = 0;
    for (const x of hapGames) {
      const s = sideOf(x.g, HAP_GAME_CODE), sk = s === 'H' ? 'home' : 'away';
      for (const p of x.plays) {
        const ourO = p[4] === 'O' && p[2] === s, oppD = p[4] === 'D' && p[2] && p[2] !== s; if (!ourO && !oppD) continue;
        const five = onCourtAt(x.ps, p[7])[sk] || []; if (five.length !== 5) continue;
        if (ourO) oO++; else oD++;
        for (const id of five) { const r = oreb.get(id) || { o: 0, d: 0, mine: 0 }; r[ourO ? 'o' : 'd']++; oreb.set(id, r); }
        const k = five.slice().sort().join(','); const f = ofives.get(k) || { ids: five, o: 0, d: 0 }; f[ourO ? 'o' : 'd']++; ofives.set(k, f);
        if (ourO && p[3] && oreb.get(p[3])) oreb.get(p[3]).mine++;
      }
    }
    const ourPct = pct(oO, oO + oD);
    const lgTeams = TL.map((o) => { let a = 0, b = 0; for (const x of per) { const s = sideOf(x.g, o.code); if (!s) continue; for (const p of x.plays) { if (p[4] === 'O' && p[2] === s) a++; else if (p[4] === 'D' && p[2] && p[2] !== s) b++; } } return { code: o.code, v: pct(a, a + b) }; }).filter((r) => r.v != null).sort((a, b) => b.v - a.v);
    const ourRank = 1 + lgTeams.findIndex((r) => r.code === HAP_GAME_CODE);
    const orebRows = [...oreb.entries()].filter(([, r]) => r.o + r.d >= 40).map(([id, r]) => { const on = pct(r.o, r.o + r.d), offO = oO - r.o, offD = oD - r.d, off = pct(offO, offO + offD); return { id, on, off, diff: on - off, chances: r.o + r.d, mine: r.mine }; }).sort((a, b) => b.diff - a.diff);
    const ofRows = [...ofives.values()].filter((f) => f.o + f.d >= 15).map((f) => ({ ...f, p: pct(f.o, f.o + f.d) })).sort((a, b) => b.p - a.p);
    const teamPct = pct(tO, tO + tD);
    const rebRows = [...reb.entries()].filter(([, r]) => r.o + r.d >= 40).map(([id, r]) => { const on = pct(r.o, r.o + r.d), offO = tO - r.o, offD = tD - r.d, off = pct(offO, offO + offD); return { id, on, off, diff: on - off, chances: r.o + r.d, mine: r.mine || 0 }; }).sort((a, b) => b.diff - a.diff);
    const fiveRows = [...fives.values()].filter((f) => f.o + f.d >= 15).map((f) => ({ ...f, p: pct(f.o, f.o + f.d) })).sort((a, b) => b.p - a.p);
    const lgO = (() => { let o = 0, d = 0; for (const x of per) for (const p of x.plays) { if (p[4] === 'O') o++; else if (p[4] === 'D') d++; } return pct(o, o + d); })();
    const rebHtml = `<section class="card" id="oreb"><h2>Offensive rebounds: allowed and ours</h2>
<p class="ft-explain">Of the opponent’s missed shots, how many they get back. Ours: <strong>${teamPct.toFixed(1)}%</strong> (league average ${lgO.toFixed(1)}%). Below: the same number with each player on the court and off it, and for each five. <span class="neg">Red</span> = more offensive rebounds allowed with him on the court.</p>
<div class="r-two"><div><h3>By player</h3><table class="rtab"><thead><tr><th>Player</th><th class="num">On court</th><th class="num">Off court</th><th class="num">Difference</th><th class="num">His def. rebounds</th></tr></thead><tbody>${rebRows.map((r) => `<tr><td><a href="${playerHref(r.id)}">${esc(nm(r.id))}</a></td><td class="num"><strong>${r.on.toFixed(1)}%</strong></td><td class="num">${r.off.toFixed(1)}%</td><td class="num"><strong class="${r.diff > 0 ? 'neg' : 'pos'}">${sgn0(r.diff)}</strong></td><td class="num">${r.mine}</td></tr>`).join('')}</tbody></table></div>
<div><h3>Worst and best fives</h3><table class="rtab"><thead><tr><th>Five</th><th class="num">Their misses</th><th class="num">They got back</th></tr></thead><tbody>${[...fiveRows.slice(0, 4), ...(fiveRows.length > 7 ? fiveRows.slice(-3) : fiveRows.slice(4))].map((f, i) => `<tr${i === 4 ? ' style="border-top:3px solid #ccc"' : ''}><td class="small">${f.ids.map((id) => esc(nm(id).split(' ').slice(-1)[0])).join(' · ')}</td><td class="num">${f.o + f.d}</td><td class="num"><strong class="${f.p > teamPct ? 'neg' : 'pos'}">${f.p.toFixed(1)}%</strong></td></tr>`).join('')}</tbody></table><p class="muted small">Fives with 15+ opponent misses. Above the line: most allowed; below it: the best 3.</p></div></div>
<h3 style="margin-top:28px">And our own offensive rebounding — ${ourRank ? ord(ourRank) : ''} in the league</h3>
<p class="ft-explain">Of <strong>our</strong> missed shots, we get back <strong>${ourPct.toFixed(1)}%</strong> (league ${lgO.toFixed(1)}%). This is the real gap: here is who is on the court when we miss, and who goes and gets it. <span class="pos">Green</span> = we get more of our misses back with him on the court.</p>
<div class="r-two"><div><table class="rtab"><thead><tr><th>Player</th><th class="num">On court</th><th class="num">Off court</th><th class="num">Difference</th><th class="num">His off. rebounds</th></tr></thead><tbody>${orebRows.map((r) => `<tr><td><a href="${playerHref(r.id)}">${esc(nm(r.id))}</a></td><td class="num"><strong>${r.on.toFixed(1)}%</strong></td><td class="num">${r.off.toFixed(1)}%</td><td class="num"><strong class="${r.diff >= 0 ? 'pos' : 'neg'}">${sgn0(r.diff)}</strong></td><td class="num">${r.mine}</td></tr>`).join('')}</tbody></table></div>
<div><table class="rtab"><thead><tr><th>Five</th><th class="num">Our misses</th><th class="num">We got back</th></tr></thead><tbody>${[...ofRows.slice(0, 4), ...(ofRows.length > 7 ? ofRows.slice(-3) : ofRows.slice(4))].map((f, i) => `<tr${i === 4 ? ' style="border-top:3px solid #ccc"' : ''}><td class="small">${f.ids.map((id) => esc(nm(id).split(' ').slice(-1)[0])).join(' · ')}</td><td class="num">${f.o + f.d}</td><td class="num"><strong class="${f.p >= ourPct ? 'pos' : 'neg'}">${f.p.toFixed(1)}%</strong></td></tr>`).join('')}</tbody></table><p class="muted small">Fives with 15+ of our misses. Above the line: the best; below it: the worst 3.</p></div></div></section>`;
    // defensive shot chart (shot locations: EuroLeague)
    const against = ALLSHOTS.filter((s2) => s2.opp === HAP_GAME_CODE && s2.z);
    const defHtml = against.length >= 200 ? (() => { const rows = zoneRows(against, ALLSHOTS.filter((s2) => s2.z)); return `<section class="card" id="defshots"><h2>Where opponents score against us</h2>
<div class="r-two"><div>${courtSvg(against, { mode: 'zones', league: ALLSHOTS, title: 'Opponents vs Hapoel' })}</div><div><table class="rtab"><thead><tr><th>Zone</th><th class="num">Share of their shots</th><th class="num">League</th><th class="num">They shoot</th><th class="num">League</th></tr></thead><tbody>${rows.map((r) => `<tr><td>${esc(r.label)}</td><td class="num">${r.share.toFixed(1)}%</td><td class="num muted">${r.lshare == null ? '–' : r.lshare.toFixed(1) + '%'}</td><td class="num"><strong class="${r.pct != null && r.lpct != null && r.pct > r.lpct ? 'neg' : 'pos'}">${r.pct == null ? '–' : r.pct.toFixed(1) + '%'}</strong></td><td class="num muted">${r.lpct == null ? '–' : r.lpct.toFixed(1) + '%'}</td></tr>`).join('')}</tbody></table><p class="muted small">Red on the chart and in the table = opponents shoot better than the league average from there. ${against.length} opponent shots with a location.</p></div></div></section>`; })() : '';
    writePage(`team-${safe(HAP_GAME_CODE)}-weakspots.html`, 'Weak spots', `<div class="split-page"><nav class="hap-toc"><a href="#turnovers">Turnovers</a><a href="#starts">How possessions start</a><a href="#oreb">Offensive rebounds</a>${defHtml ? '<a href="#defshots">Defensive shot chart</a>' : ''}</nav>${tovHtml}${startHtml}${rebHtml}${defHtml}</div>`, HOME,
      cover({ kicker: 'Hapoel', title: 'Weak spots', lede: `Turnovers split into live and dead balls, how our possessions start, who is on the court when we give up offensive rebounds${defHtml ? ', and where opponents score against us' : ''}.` }));
  }
  // ======== Transition & tempo  +  Rotation, fatigue & fouls  (Hapoel) ========
  if (H0 && hapGames.length) {
    const PPX = new Map(per.map((x) => [x.g.gameCode, possessions(x.plays)]));
    const nm = (id) => nameOf.get(id) || id;
    const pl = (id) => `<a href="${playerHref(id)}">${esc(nm(id))}</a>`;
    const p40 = (pts, secs) => (secs > 0 ? 2400 * pts / secs : null);
    const fx = (v, d = 1) => (v == null || !Number.isFinite(v) ? '–' : v.toFixed(d));
    const sg = (v) => (v == null || !Number.isFinite(v) ? '–' : (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(1));
    const pc = (a, b) => (b ? 100 * a / b : null);
    const ptsOf = (type) => (type === '2FGM' ? 2 : type === '3FGM' ? 3 : type === 'FTM' ? 1 : 0);
    const segs = (x) => x.ps.filter((s) => s.start != null && s.secs > 0);
    const gameSecs = (x) => segs(x).reduce((a, s) => a + s.secs, 0);
    const sk = (x) => (sideOf(x.g, HAP_GAME_CODE) === 'H' ? 'home' : 'away');
    const okSk = (x) => (sideOf(x.g, HAP_GAME_CODE) === 'H' ? 'away' : 'home');
    // official shot rows with their time; only games whose shot data matches the box score
    const shotRows = (g) => {
      let rows = null;
      if (ALLSHOTS.some((s) => s.g === g.gameCode)) { try { rows = JSON.parse(readFileSync(join(dataDir, '_shots', String(g.gameCode).padStart(3, '0') + '.json'), 'utf8')).rows; } catch { rows = null; } }
      if (!rows && fbPoints(g, g.home.code) != null) rows = rawShots.get(g.gameCode) || null;
      return rows;
    };
    const tOfShot = (r) => { const m = Number(r[8]), per = m <= 40 ? Math.max(1, Math.ceil(m / 10)) : 4 + Math.ceil((m - 40) / 5); const [mm, ss] = String(r[9] || '0:0').split(':').map(Number); const st = per <= 4 ? (per - 1) * 600 : 2400 + (per - 5) * 300, len = per <= 4 ? 600 : 300; return st + len - (mm * 60 + ss); };
    const CAUSE = { steal: 'Our turnover (stolen)', dreb: 'Our missed shot', made: 'After we scored', offfoul: 'After a dead ball', dead: 'After a dead ball', other: 'Other', period: 'Other' };
    // ---------- 1. Transition defense / offense: official fast-break points, who was on the floor, what started it ----------
    const fbD = { pts: 0, secs: 0, cause: {}, on: new Map(), fives: new Map(), games: 0 }, fbO = { pts: 0, on: new Map(), fives: new Map() };
    const secOn = new Map(), fiveSecs = new Map();
    for (const x of hapGames) {
      const rows = shotRows(x.g); if (!rows) continue;
      fbD.games++; const s = sideOf(x.g, HAP_GAME_CODE), me = s === 'H' ? x.g.home.code : x.g.away.code, osd = s === 'H' ? 'A' : 'H';
      for (const sgm of segs(x)) { const f = sgm[sk(x)]; if (f.length !== 5) continue; fbD.secs += sgm.secs; for (const id of f) secOn.set(id, (secOn.get(id) || 0) + sgm.secs); const k = f.slice().sort().join(','); fiveSecs.set(k, (fiveSecs.get(k) || 0) + sgm.secs); }
      const pos = PPX.get(x.g.gameCode);
      for (const r of rows) {
        if (!/^[23]FGM$/.test(r[2]) || !r[5]) continue;
        const pts = r[2][0] === '3' ? 3 : 2, t = tOfShot(r), five = onCourtAt(x.ps, t - 0.5)[sk(x)] || []; if (five.length !== 5) continue;
        const k = five.slice().sort().join(',');
        if (r[0] === me) { fbO.pts += pts; for (const id of five) fbO.on.set(id, (fbO.on.get(id) || 0) + pts); fbO.fives.set(k, (fbO.fives.get(k) || 0) + pts); continue; }
        fbD.pts += pts;
        const ps = pos.find((q) => q.team === osd && q.t0 <= t + 1 && q.t1 >= t - 1); const c = CAUSE[ps?.start] || 'Other';
        fbD.cause[c] = (fbD.cause[c] || 0) + pts;
        for (const id of five) fbD.on.set(id, (fbD.on.get(id) || 0) + pts); fbD.fives.set(k, (fbD.fives.get(k) || 0) + pts);
      }
    }
    let transHtml = '';
    if (fbD.games) {
      const rowsP = [...secOn.entries()].filter(([, v]) => v >= 3000).map(([id, son]) => { const soff = fbD.secs - son; const dOn = p40(fbD.on.get(id) || 0, son), dOff = p40(fbD.pts - (fbD.on.get(id) || 0), soff), oOn = p40(fbO.on.get(id) || 0, son), oOff = p40(fbO.pts - (fbO.on.get(id) || 0), soff); return { id, son, dOn, dOff, oOn, oOff }; }).sort((a, b) => b.dOn - b.dOff - (a.dOn - a.dOff));
      const fivesL = [...fiveSecs.entries()].filter(([, v]) => v >= 1800).map(([k, secs]) => ({ ids: k.split(','), secs, d: p40(fbD.fives.get(k) || 0, secs), o: p40(fbO.fives.get(k) || 0, secs) })).sort((a, b) => b.d - a.d);
      const allD = p40(fbD.pts, fbD.secs), allO = p40(fbO.pts, fbD.secs);
      const cl = (v, base, good) => (v == null || base == null || Math.abs(v - base) < 1.5 ? '' : (v < base) === good ? 'pos' : 'neg');
      const causes = Object.entries(fbD.cause).sort((a, b) => b[1] - a[1]);
      transHtml = `<section class="card" id="transition"><h2>Transition: who is on the floor</h2>
<p class="ft-explain">Fast-break points from the league’s official shot data (made shots flagged as fast break), matched to the five players we had on the court at that moment. Per 40 minutes, so players with different minutes compare fairly. <strong>Allowed</strong>: lower is better. <strong>Scored</strong>: higher is better.</p>
<div class="r-grid"><div class="rs"><span>Fast-break points allowed / 40</span><b>${fx(allD)}</b></div><div class="rs"><span>Fast-break points scored / 40</span><b>${fx(allO)}</b></div>${causes.map(([c, v]) => `<div class="rs"><span>Allowed after: ${esc(c)}</span><b>${(v / fbD.games).toFixed(1)} <small>/ game · ${Math.round(100 * v / (fbD.pts || 1))}%</small></b></div>`).join('')}</div>
<div class="scroll"><table class="rtab"><thead><tr><th>Player</th><th class="num">Minutes</th><th class="num">Allowed / 40 with him</th><th class="num">without him</th><th class="num">Difference</th><th class="num">Scored / 40 with him</th><th class="num">without him</th><th class="num">Difference</th></tr></thead><tbody>
${rowsP.map((r) => `<tr><td>${pl(r.id)}</td><td class="num">${Math.round(r.son / 60)}</td><td class="num ${cl(r.dOn, r.dOff, true)}"><strong>${fx(r.dOn)}</strong></td><td class="num muted">${fx(r.dOff)}</td><td class="num ${cl(r.dOn, r.dOff, true)}">${sg(r.dOn - r.dOff)}</td><td class="num ${cl(r.oOn, r.oOff, false)}"><strong>${fx(r.oOn)}</strong></td><td class="num muted">${fx(r.oOff)}</td><td class="num ${cl(r.oOn, r.oOff, false)}">${sg(r.oOn - r.oOff)}</td></tr>`).join('')}</tbody></table></div>
${fivesL.length ? `<h3>Fives (30+ minutes together)</h3><div class="scroll"><table class="rtab"><thead><tr><th>Five</th><th class="num">Minutes</th><th class="num">Allowed / 40</th><th class="num">Scored / 40</th><th class="num">Net</th></tr></thead><tbody>${fivesL.map((f) => `<tr><td class="small">${f.ids.map((id) => esc(nm(id))).join(' · ')}</td><td class="num">${Math.round(f.secs / 60)}</td><td class="num ${cl(f.d, allD, true)}"><strong>${fx(f.d)}</strong></td><td class="num ${cl(f.o, allO, false)}">${fx(f.o)}</td><td class="num">${sg(f.o - f.d)}</td></tr>`).join('')}</tbody></table></div>` : ''}
<p class="muted small">Green / red: clearly better / worse than with him off the court (or than the team average for fives). Players with 50+ minutes. ${fbD.games} games with shot data. “After a dead ball” = out of bounds, offensive foul and other stoppages.</p></section>`;
    }
    // ---------- 2. Who pushes: early offense (first shot, free throw or turnover within 8 seconds) ----------
    const EARLY = 8, KINDS = [['dreb', 'After a defensive rebound'], ['steal', 'After a steal'], ['made', 'After their made basket'], ['dead', 'After a dead ball']];
    const kOf = (st) => (st === 'offfoul' ? 'dead' : st);
    const blankK = () => Object.fromEntries(KINDS.map(([k]) => [k, { n: 0, e: 0, pe: 0, ps: 0 }]));
    const ME = blankK(), LGK = blankK(), onP = new Map(), fin = new Map(), fiveE = new Map();
    const TEAMK = new Map();
    for (const x of per) {
      const s = sideOf(x.g, HAP_GAME_CODE);
      for (const ps of PPX.get(x.g.gameCode)) {
        const k = kOf(ps.start); if (!ME[k]) continue;
        const early = ps.firstT != null && ps.firstT - ps.t0 <= EARLY;
        const code = ps.team === 'H' ? x.g.home.code : x.g.away.code; if (!TEAMK.has(code)) TEAMK.set(code, { n: 0, e: 0 });
        if (k === 'dreb' || k === 'steal') { const tk = TEAMK.get(code); tk.n++; if (early) tk.e++; }
        const L = LGK[k]; L.n++; if (early) { L.e++; L.pe += ps.pts; } else L.ps += ps.pts;
        if (ps.team !== s) continue;
        const r = ME[k]; r.n++; if (early) { r.e++; r.pe += ps.pts; } else r.ps += ps.pts;
        if (k === 'dreb' || k === 'steal') {
          const five = onCourtAt(x.ps, ps.t0 + 0.5)[s === 'H' ? 'home' : 'away'] || [];
          for (const id of five) { const o = onP.get(id) || { n: 0, e: 0, pe: 0 }; o.n++; if (early) { o.e++; o.pe += ps.pts; } onP.set(id, o); }
          if (five.length === 5) { const fk = five.slice().sort().join(','); const o = fiveE.get(fk) || { ids: five, n: 0, e: 0, pe: 0, pts: 0 }; o.n++; o.pts += ps.pts; if (early) { o.e++; o.pe += ps.pts; } fiveE.set(fk, o); }
          if (early && ps.first) { const o = fin.get(ps.first) || { n: 0, pts: 0 }; o.n++; o.pts += ps.pts; fin.set(ps.first, o); }
        }
      }
    }
    const TK = [...TEAMK.entries()].filter(([, r]) => r.n).map(([c, r]) => [c, r.e / r.n]).sort((a, b) => b[1] - a[1]);
    const myRate = TEAMK.get(HAP_GAME_CODE), myRank = 1 + TK.findIndex(([c]) => c === HAP_GAME_CODE);
    const pushHtml = `<section class="card" id="push"><h2>Who pushes the ball</h2>
<p class="ft-explain">An <strong>early</strong> possession is one where the first shot, free throw or turnover comes within ${EARLY} seconds of getting the ball. After a defensive rebound or a steal that means we ran; after their basket, that we attacked before the defense set. The play-by-play doesn’t say who dribbled the ball up, so we show who was on the court and who finished the early possessions.</p>
<div class="r-grid"><div class="rs"><span>We go early after a rebound or steal</span><b>${fx(pc(myRate?.e || 0, myRate?.n || 0))}% <small>${myRank ? ord(myRank) + ' of ' + TK.length : ''} · league ${fx(pc(LGK.dreb.e + LGK.steal.e, LGK.dreb.n + LGK.steal.n))}%</small></b></div></div>
<div class="scroll"><table class="rtab"><thead><tr><th>Possession starts</th><th class="num">Early</th><th class="num">League</th><th class="num">Points / poss. early</th><th class="num">…not early</th><th class="num">League early</th><th class="num">League not early</th></tr></thead><tbody>
${KINDS.map(([k, l]) => { const r = ME[k], L = LGK[k]; return `<tr><td>${l}</td><td class="num"><strong>${fx(pc(r.e, r.n), 0)}%</strong></td><td class="num muted">${fx(pc(L.e, L.n), 0)}%</td><td class="num"><strong>${fx(r.e ? r.pe / r.e : null, 2)}</strong></td><td class="num">${fx(r.n - r.e ? r.ps / (r.n - r.e) : null, 2)}</td><td class="num muted">${fx(L.e ? L.pe / L.e : null, 2)}</td><td class="num muted">${fx(L.n - L.e ? L.ps / (L.n - L.e) : null, 2)}</td></tr>`; }).join('')}</tbody></table></div>
<div class="split-2"><div><h3>On the court after a rebound or steal</h3><div class="scroll"><table class="rtab"><thead><tr><th>Player</th><th class="num">Chances</th><th class="num">We went early</th><th class="num">Pts / early poss.</th></tr></thead><tbody>
${[...onP.entries()].filter(([, o]) => o.n >= 40).sort((a, b) => b[1].e / b[1].n - a[1].e / a[1].n).map(([id, o]) => `<tr><td>${pl(id)}</td><td class="num">${o.n}</td><td class="num"><strong>${fx(pc(o.e, o.n), 0)}%</strong></td><td class="num">${fx(o.e ? o.pe / o.e : null, 2)}</td></tr>`).join('')}</tbody></table></div></div>
<div><h3>Who finishes early possessions</h3><div class="scroll"><table class="rtab"><thead><tr><th>Player</th><th class="num">Early possessions he ended</th><th class="num">Points</th><th class="num">Per possession</th></tr></thead><tbody>
${[...fin.entries()].sort((a, b) => b[1].n - a[1].n).slice(0, 10).map(([id, o]) => `<tr><td>${pl(id)}</td><td class="num">${o.n}</td><td class="num">${o.pts}</td><td class="num"><strong>${fx(o.pts / o.n, 2)}</strong></td></tr>`).join('')}</tbody></table></div></div></div>
${fiveE.size ? `<h3>Fives that run (25+ chances)</h3><div class="scroll"><table class="rtab"><thead><tr><th>Five</th><th class="num">Chances</th><th class="num">Early</th><th class="num">Pts / poss. (all)</th></tr></thead><tbody>${[...fiveE.values()].filter((f) => f.n >= 25).sort((a, b) => b.e / b.n - a.e / a.n).map((f) => `<tr><td class="small">${f.ids.map((id) => esc(nm(id))).join(' · ')}</td><td class="num">${f.n}</td><td class="num"><strong>${fx(pc(f.e, f.n), 0)}%</strong></td><td class="num">${fx(f.pts / f.n, 2)}</td></tr>`).join('')}</tbody></table></div>` : ''}
<p class="muted small">Players with 40+ chances. “Chances” = our possessions that started with a defensive rebound or a steal while he was on the court.</p></section>`;
    // ---------- 3. Shot clock: when in the possession we shoot ----------
    const BK = [['early', '0–7 seconds'], ['mid', '8–15 seconds'], ['late', '16+ seconds']];
    const bOf = (sec) => (sec < 8 ? 'early' : sec < 16 ? 'mid' : 'late');
    const blankB = () => Object.fromEntries(BK.map(([k]) => [k, { a: 0, m: 0, m3: 0, pts: 0 }]));
    const SC = { us: blankB(), them: blankB(), lg: blankB() };
    for (const x of per) {
      const s = sideOf(x.g, HAP_GAME_CODE), pos = PPX.get(x.g.gameCode); let lastO = { H: -1, A: -1 }, j = 0;
      for (const p of x.plays) {
        const side = p[2], type = p[4], t = p[7]; if (side !== 'H' && side !== 'A') continue;
        if (type === 'O') { lastO[side] = t; continue; }
        if (!/^[23]FG[AM]$/.test(type)) continue;
        const ps = pos.find((q) => q.team === side && q.t0 <= t + 0.01 && q.t1 >= t - 0.01); if (!ps) continue;
        const from = Math.max(ps.t0, lastO[side] >= ps.t0 ? lastO[side] : ps.t0), sec = t - from; if (sec > 24.5) continue;
        const b = bOf(sec), made = type.endsWith('M'), is3 = type[0] === '3';
        const add = (o) => { o[b].a++; if (made) { o[b].m++; if (is3) o[b].m3++; o[b].pts += is3 ? 3 : 2; } };
        add(SC.lg); if (s) add(side === s ? SC.us : SC.them);
      }
    }
    const scRow = (o, label) => { const tot = BK.reduce((a, [k]) => a + o[k].a, 0); return `<tr><td><strong>${label}</strong></td>${BK.map(([k]) => { const r = o[k]; return `<td class="num">${fx(pc(r.a, tot), 0)}%</td><td class="num"><strong>${fx(r.a ? 100 * (r.m + 0.5 * r.m3) / r.a : null)}%</strong></td>`; }).join('')}</tr>`; };
    const clockHtml = `<section class="card" id="clock"><h2>Use of the shot clock</h2>
<p class="ft-explain">Every shot, by how long into the possession it came (the clock restarts after an offensive rebound). For each part of the clock: the share of shots taken then, and eFG% (accuracy that counts a three as 1.5 makes). It shows if we settle for late shots or rush early ones.</p>
<div class="scroll"><table class="rtab"><thead><tr><th></th>${BK.map(([, l]) => `<th class="num">${l}<br><small>share</small></th><th class="num"><br><small>eFG%</small></th>`).join('')}</tr></thead><tbody>${scRow(SC.us, 'Hapoel')}${scRow(SC.them, 'Opponents vs Hapoel')}${scRow(SC.lg, 'League')}</tbody></table></div>
<p class="muted small">Seconds are counted from the moment the team gets the ball (the play-by-play has no shot clock), so “16+” is close to a late-clock shot.</p></section>`;
    // ---------- 4. Steals that turn into points ----------
    const STL = new Map(), LGS = { n: 0, pts: 0, quick: 0 }, TS = new Map();
    for (const x of per) { const s = sideOf(x.g, HAP_GAME_CODE); for (const ps of PPX.get(x.g.gameCode)) { if (ps.start !== 'steal') continue; LGS.n++; LGS.pts += ps.pts; LGS.quick += ps.quick; const code = ps.team === 'H' ? x.g.home.code : x.g.away.code; const tr = TS.get(code) || { n: 0, pts: 0 }; tr.n++; tr.pts += ps.pts; TS.set(code, tr); if (ps.team !== s) continue; const id = ps.cause?.by || 'team'; const o = STL.get(id) || { n: 0, pts: 0, quick: 0, scored: 0 }; o.n++; o.pts += ps.pts; o.quick += ps.quick; if (ps.pts > 0) o.scored++; STL.set(id, o); } }
    const TSL = [...TS.entries()].map(([c, r]) => [c, r.pts / r.n]).sort((a, b) => b[1] - a[1]), myS = TS.get(HAP_GAME_CODE);
    const stealHtml = `<section class="card" id="steals"><h2>Steals that turn into points</h2>
<div class="r-grid"><div class="rs"><span>Our points per steal</span><b>${fx(myS ? myS.pts / myS.n : null, 2)} <small>${ord(1 + TSL.findIndex(([c]) => c === HAP_GAME_CODE))} of ${TSL.length} · league ${fx(LGS.pts / (LGS.n || 1), 2)}</small></b></div></div>
<div class="scroll"><table class="rtab"><thead><tr><th>Player</th><th class="num">Steals</th><th class="num">Scored on the next possession</th><th class="num">Points</th><th class="num">Per steal</th><th class="num">…within 8 seconds</th></tr></thead><tbody>
${[...STL.entries()].filter(([id]) => id !== 'team').sort((a, b) => b[1].n - a[1].n).map(([id, o]) => `<tr><td>${pl(id)}</td><td class="num">${o.n}</td><td class="num">${fx(pc(o.scored, o.n), 0)}%</td><td class="num">${o.pts}</td><td class="num"><strong>${fx(o.pts / o.n, 2)}</strong></td><td class="num">${o.quick}</td></tr>`).join('')}</tbody></table></div>
<p class="muted small">The possession right after each steal. League: ${fx(LGS.quick / (LGS.n || 1), 2)} of the ${fx(LGS.pts / (LGS.n || 1), 2)} points per steal come within 8 seconds.</p></section>`;
    writePage(`team-${safe(HAP_GAME_CODE)}-tempo.html`, 'Transition & tempo', `<div class="split-page"><nav class="hap-toc">${transHtml ? '<a href="#transition">Transition on/off</a>' : ''}<a href="#push">Who pushes</a><a href="#clock">Shot clock</a><a href="#steals">Steals to points</a><a href="fastbreak.html">League ranking</a></nav>${transHtml}${pushHtml}${clockHtml}${stealHtml}</div>`, HOME,
      cover({ kicker: 'Hapoel', title: 'Transition & tempo', lede: 'Who is on the floor when we give up and score fast-break points, who pushes the ball, how we use the shot clock, and which steals turn into points.' }));
    console.log('✓ Transition & tempo');

    // ---------- 5. Fatigue: how a player and the team do by minutes into his stint ----------
    const FB = [['0–2 min', 0, 120], ['2–4 min', 120, 240], ['4–6 min', 240, 360], ['6+ min', 360, 1e9]];
    const FAT = new Map();
    for (const x of hapGames) {
      const s = sideOf(x.g, HAP_GAME_CODE), key = sk(x), iv = new Map();
      const sgL = segs(x).slice().sort((a, b) => a.start - b.start);
      for (const sgm of sgL) {
        const qs = sgm.start < 2400 ? Math.floor(sgm.start / 600) * 600 : 2400 + Math.floor((sgm.start - 2400) / 300) * 300;
        for (const id of sgm[key]) { const l = iv.get(id) || []; const last = l[l.length - 1]; if (last && Math.abs(last.b - sgm.start) < 0.6 && sgm.start !== qs) last.b = sgm.start + sgm.secs; else l.push({ a: sgm.start, b: sgm.start + sgm.secs }); iv.set(id, l); }
      }
      const at = (id, t) => (iv.get(id) || []).find((v) => t > v.a && t <= v.b + 0.01);
      for (const [id, l] of iv) { const o = FAT.get(id) || { stints: 0, len: 0, b: FB.map(() => ({ secs: 0, pf: 0, pa: 0, a: 0, m: 0, m3: 0, pts: 0 })) }; for (const v of l) { o.stints++; o.len += v.b - v.a; FB.forEach(([, lo, hi], i) => { o.b[i].secs += Math.max(0, Math.min(v.b - v.a, hi) - lo); }); } FAT.set(id, o); }
      for (const p of x.plays) {
        const pts = ptsOf(p[4]); const shot = /^[23]FG[AM]$/.test(p[4]); if (!pts && !shot) continue;
        const five = onCourtAt(x.ps, p[7] - 0.01)[key] || [];
        for (const id of five) { const v = at(id, p[7]); if (!v) continue; const i = FB.findIndex(([, lo, hi]) => p[7] - v.a >= lo && p[7] - v.a < hi); if (i < 0) continue; const c = FAT.get(id).b[i]; if (pts) c[p[2] === s ? 'pf' : 'pa'] += pts; if (p[3] === id && p[2] === s) { if (shot) { c.a++; if (p[4].endsWith('M')) { c.m++; if (p[4][0] === '3') c.m3++; } } if (pts) c.pts += pts; } }
      }
    }
    const fatRows = [...FAT.entries()].filter(([, o]) => o.b.reduce((a, c) => a + c.secs, 0) >= 9000).sort((a, b) => b[1].len - a[1].len).map(([id, o]) => {
      const net = o.b.map((c) => (c.secs >= 1200 ? 2400 * (c.pf - c.pa) / c.secs : null));
      const drop = net.findIndex((v, i) => i > 0 && v != null && net[0] != null && v <= net[0] - 10);
      return `<tr><td>${pl(id)}</td><td class="num">${(o.len / o.stints / 60).toFixed(1)}</td>${o.b.map((c, i) => `<td class="num small muted">${Math.round(c.secs / 60)}</td><td class="num ${net[i] == null ? '' : net[i] >= 5 ? 'pos' : net[i] <= -5 ? 'neg' : ''}"><strong>${net[i] == null ? '–' : sg(net[i])}</strong></td><td class="num small">${c.a >= 8 ? fx(100 * (c.m + 0.5 * c.m3) / c.a, 0) + '%' : '–'}</td>`).join('')}<td class="small">${drop > 0 ? `drops after ${FB[drop][1] / 60} min` : ''}</td></tr>`; }).join('');
    const fatHtml = `<section class="card" id="fatigue"><h2>Fatigue curve</h2>
<p class="ft-explain">Each stretch a player stays on the court, split by how long he has been out there. For each part: minutes, the team’s <strong>+/- per 40</strong> in those minutes, and <strong>his own eFG%</strong>. If the numbers fall after 4 or 6 minutes, that is the point to sub him. A new quarter starts a new stretch.</p>
<div class="scroll"><table class="rtab"><thead><tr><th rowspan="2">Player</th><th class="num" rowspan="2">Avg stretch (min)</th>${FB.map(([l]) => `<th class="num" colspan="3" style="text-align:center">${l}</th>`).join('')}<th rowspan="2"></th></tr><tr>${FB.map(() => '<th class="num">Min</th><th class="num">+/- / 40</th><th class="num">His eFG%</th>').join('')}</tr></thead><tbody>${fatRows}</tbody></table></div>
<p class="muted small">Players with 150+ minutes. +/- shown with 20+ minutes in that part; eFG% with 8+ shots. “Drops after” = team +/- per 40 at least 10 lower than in his first 2 minutes. Small samples swing a lot: read it together with the minutes.</p></section>`;
    // ---------- 6. Opponent rest times (next opponent) ----------
    const nxO = upcoming.find((u) => u.h.code === HAP_GAME_CODE || u.a.code === HAP_GAME_CODE), ocN = nxO ? (nxO.h.code === HAP_GAME_CODE ? nxO.a.code : nxO.h.code) : null;
    const restHtml = ocN ? `<section class="card" id="rest"><h2>When ${esc(titleCase(teams.find((t) => t.code === ocN)?.name || ocN))} rest their players</h2>${restStrip(rotationOf(pbpOk, ocN))}</section>` : '';
    // ---------- 7. Team fouls and the bonus ----------
    const TF = /^(CM|OF|CMU|CMD)/;
    const BON = new Map(); let foulChk = 0, foulN = 0;
    for (const x of per) {
      const cnt = { H: 0, A: 0 }; for (const p of x.plays) if ((p[2] === 'H' || p[2] === 'A') && (TF.test(p[4]) || /^CMT/.test(p[4])) && p[3]) cnt[p[2]]++; // box-score fouls include technicals; the bonus doesn't
      foulN += 2; if (cnt.H === x.g.home.totals.pf) foulChk++; if (cnt.A === x.g.away.totals.pf) foulChk++;
      for (const side of ['H', 'A']) {
        const code = side === 'H' ? x.g.home.code : x.g.away.code, o = BON.get(code) || { g: 0, q: 0, reached: 0, at: 0, early: 0, ftA: 0, ftF: 0 }; o.g++;
        const os = side === 'H' ? 'A' : 'H';
        for (let q = 1; q <= 4; q++) {
          o.q++; const qs = (q - 1) * 600, qe = q === 4 ? 1e9 : q * 600;
          const fl = x.plays.filter((p) => p[2] === side && p[7] >= qs && p[7] < qe && TF.test(p[4]) && !/^CMT/.test(p[4]));
          const ofl = x.plays.filter((p) => p[2] === os && p[7] >= qs && p[7] < qe && TF.test(p[4]) && !/^CMT/.test(p[4]));
          if (fl.length >= 4) { const t4 = fl[3][7]; o.reached++; o.at += Math.min(600, t4 - qs); if (t4 - qs < 420) o.early++; o.ftA += x.plays.filter((p) => p[2] === os && p[4] === 'FTM' && p[7] > t4 && p[7] < qe).length; }
          if (ofl.length >= 4) { const t4 = ofl[3][7]; o.ftF += x.plays.filter((p) => p[2] === side && p[4] === 'FTM' && p[7] > t4 && p[7] < qe).length; }
        }
        BON.set(code, o);
      }
    }
    const BL = [...BON.entries()].filter(([, o]) => o.g);
    const rkB = (f, hi) => { const v = BL.map(([c, o]) => [c, f(o)]).sort((a, b) => (hi ? b[1] - a[1] : a[1] - b[1])); return 1 + v.findIndex(([c]) => c === HAP_GAME_CODE); };
    const mb = BON.get(HAP_GAME_CODE), lgB = (f) => BL.reduce((a, [, o]) => a + f(o), 0) / BL.length;
    const bonusRows = [
      ['Quarters we reach 4 team fouls', (o) => 100 * o.reached / o.q, '%', 0, false],
      ['…with 3+ minutes still to play', (o) => 100 * o.early / o.q, '%', 0, false],
      ['Minute of the quarter we reach 4', (o) => (o.reached ? o.at / o.reached / 60 : null), '', 1, true],
      ['Their free-throw points after our 4th foul / game', (o) => o.ftA / o.g, '', 1, false],
      ['Our free-throw points after their 4th foul / game', (o) => o.ftF / o.g, '', 1, true]];
    const bonusHtml = mb ? `<section class="card" id="bonus"><h2>Team fouls and the bonus</h2>
<p class="ft-explain">From a team’s 5th foul in a quarter, every foul gives the other team free throws (overtime counts as part of the 4th quarter). How early we get there, and how many free-throw points it costs us — and the same for our opponents.</p>
<div class="scroll"><table class="rtab"><thead><tr><th></th><th class="num">Hapoel</th><th class="num">Rank</th><th class="num">League</th></tr></thead><tbody>${bonusRows.map(([l, f, u, d, hi]) => { const v = f(mb); return `<tr><td>${l}</td><td class="num"><strong>${fx(v, d)}${u}</strong></td><td class="num">${ord(rkB((o) => f(o) ?? 0, hi))}</td><td class="num muted">${fx(lgB((o) => f(o) ?? 0), d)}${u}</td></tr>`; }).join('')}</tbody></table></div>
<p class="muted small">Rank 1 = best for us (fewer / later fouls, fewer points allowed, more points drawn). Technical fouls are not team fouls and are left out. Check: fouls in the play-by-play match the box score in ${foulChk} of ${foulN} team-games.</p></section>` : '';
    // ---------- 8. The minutes around halftime ----------
    const HT = TL.map((o) => ({ code: o.code, net: (o.win.q2e.pf - o.win.q2e.pa + o.win.q3s.pf - o.win.q3s.pa) / o.g, a: (o.win.q2e.pf - o.win.q2e.pa) / o.g, b: (o.win.q3s.pf - o.win.q3s.pa) / o.g })).sort((x, y) => y.net - x.net);
    const myHT = HT.find((r) => r.code === HAP_GAME_CODE);
    const htGames = hapGames.slice().sort((a, b) => b.g.date.localeCompare(a.g.date)).map((x) => {
      const s = sideOf(x.g, HAP_GAME_CODE), w = windowPoints(x.plays, s), op = s === 'H' ? x.g.away : x.g.home;
      const st = onCourtAt(x.ps, 1200.5)[sk(x)] || [];
      const half = x.plays.filter((p) => p[7] <= 1200 && p[2]).pop(); const hm = half ? (s === 'H' ? half[5] - half[6] : half[6] - half[5]) : 0;
      return `<tr><td>${esc(fmtDate(x.g.date))}</td><td>${s === 'H' ? 'vs' : 'at'} ${esc(op.tv)}</td><td class="num">${sg(hm).replace('.0', '')}</td><td class="num ${w.q2e.pf > w.q2e.pa ? 'pos' : w.q2e.pf < w.q2e.pa ? 'neg' : ''}">${w.q2e.pf}–${w.q2e.pa}</td><td class="num ${w.q3s.pf > w.q3s.pa ? 'pos' : w.q3s.pf < w.q3s.pa ? 'neg' : ''}">${w.q3s.pf}–${w.q3s.pa}</td><td class="small">${st.map((id) => esc(nm(id).split(' ').pop())).join(', ')}</td></tr>`; }).join('');
    const htHtml = myHT ? `<section class="card" id="halftime"><h2>The minutes around halftime</h2>
<p class="ft-explain">The last 2 minutes before the break and the first 3 after it — how we close a half and how we come out of the locker room.</p>
<div class="r-grid"><div class="rs"><span>Last 2 min before halftime</span><b>${sg(myHT.a)} <small>per game · ${ord(1 + HT.slice().sort((x, y) => y.a - x.a).findIndex((r) => r.code === HAP_GAME_CODE))} of ${HT.length}</small></b></div><div class="rs"><span>First 3 min after</span><b>${sg(myHT.b)} <small>per game · ${ord(1 + HT.slice().sort((x, y) => y.b - x.b).findIndex((r) => r.code === HAP_GAME_CODE))} of ${HT.length}</small></b></div><div class="rs"><span>Both together</span><b>${sg(myHT.net)} <small>per game · ${ord(1 + HT.findIndex((r) => r.code === HAP_GAME_CODE))} of ${HT.length}</small></b></div></div>
<div class="scroll"><table class="rtab"><thead><tr><th>Date</th><th>Game</th><th class="num">Margin at half</th><th class="num">Last 2 min of Q2</th><th class="num">First 3 min of Q3</th><th>Our five to start Q3</th></tr></thead><tbody>${htGames}</tbody></table></div></section>` : '';
    // ---------- 9. Who guards their star: the opponent's top scorer, with each of our players on / off the court ----------
    const SD = new Map(); let starList = [];
    for (const x of hapGames) {
      const s = sideOf(x.g, HAP_GAME_CODE), op = s === 'H' ? x.g.away : x.g.home, os = s === 'H' ? 'A' : 'H';
      const star = players.filter((p) => p.team === op.code && p.gp >= 3).sort((a, b) => b.ppg - a.ppg)[0]; if (!star) continue;
      const sl = op.players.find((q) => q.id === star.id); starList.push({ x, star, pts: sl ? sl.pts : 0, min: sl ? sl.min : 0, op });
      for (const sgm of segs(x)) { if (!sgm[okSk(x)].includes(star.id)) continue; for (const id of sgm[sk(x)]) { const o = SD.get(id) || { secs: 0, pts: 0, a: 0, m: 0, m3: 0 }; o.secs += sgm.secs; SD.set(id, o); } }
      for (const p of x.plays) { if (p[2] !== os || p[3] !== star.id) continue; const pts = ptsOf(p[4]); const shot = /^[23]FG[AM]$/.test(p[4]); if (!pts && !shot) continue; for (const id of onCourtAt(x.ps, p[7] - 0.01)[sk(x)] || []) { const o = SD.get(id); if (!o) continue; o.pts += pts; if (shot) { o.a++; if (p[4].endsWith('M')) { o.m++; if (p[4][0] === '3') o.m3++; } } } }
    }
    const starSecs = starList.reduce((a, r) => a + r.min * 60, 0), starPts = starList.reduce((a, r) => a + r.pts, 0);
    const starRows = [...SD.entries()].filter(([, o]) => o.secs >= 3600).map(([id, o]) => { const on = p40(o.pts, o.secs), off = p40(starPts - o.pts, starSecs - o.secs); return { id, o, on, off }; }).sort((a, b) => a.on - a.off - (b.on - b.off));
    const starHtml = starList.length ? `<section class="card" id="stars"><h2>Their best scorer: with and without each of our players</h2>
<p class="ft-explain">In every game, the opponent’s leading scorer of the season. His points per 40 minutes <strong>while he was on the court</strong>, split by whether each of our players was out there with him. The play-by-play doesn’t say who guarded whom, but a big gap points to the players who slow stars down — or who get attacked.</p>
<div class="scroll"><table class="rtab"><thead><tr><th>Player</th><th class="num">Minutes vs their star</th><th class="num">Star’s pts / 40 with him on</th><th class="num">…with him off</th><th class="num">Difference</th><th class="num">Star’s eFG% with him on</th></tr></thead><tbody>
${starRows.map((r) => `<tr><td>${pl(r.id)}</td><td class="num">${Math.round(r.o.secs / 60)}</td><td class="num"><strong>${fx(r.on)}</strong></td><td class="num muted">${fx(r.off)}</td><td class="num ${r.on - r.off <= -3 ? 'pos' : r.on - r.off >= 3 ? 'neg' : ''}">${sg(r.on - r.off)}</td><td class="num">${r.o.a >= 10 ? fx(100 * (r.o.m + 0.5 * r.o.m3) / r.o.a, 0) + '%' : '–'}</td></tr>`).join('')}</tbody></table></div>
<details><summary>The stars, game by game</summary><div class="scroll"><table class="rtab"><thead><tr><th>Date</th><th>Opponent</th><th>Their top scorer</th><th class="num">Points</th><th class="num">His season avg</th><th class="num">Minutes</th></tr></thead><tbody>${starList.slice().sort((a, b) => b.x.g.date.localeCompare(a.x.g.date)).map((r) => `<tr><td>${esc(fmtDate(r.x.g.date))}</td><td>${esc(r.op.tv)}</td><td>${pl(r.star.id)}</td><td class="num ${r.pts < r.star.ppg - 3 ? 'pos' : r.pts > r.star.ppg + 3 ? 'neg' : ''}"><strong>${r.pts}</strong></td><td class="num muted">${fx(r.star.ppg)}</td><td class="num">${fx(r.min)}</td></tr>`).join('')}</tbody></table></div></details>
<p class="muted small">Players with 60+ minutes on the court with the opponent’s star. Green = the star scores clearly less with him on the court.</p></section>` : '';
    // ---------- lineup alerts ----------
    const LU = (PBP?.lineups || []).filter((l) => l.team === HAP_GAME_CODE && l.poss > 0), nt = (l) => 100 * (l.pf - l.pa) / l.poss;
    const tm = LU.reduce((a, l) => ({ pf: a.pf + l.pf, pa: a.pa + l.pa, poss: a.poss + l.poss }), { pf: 0, pa: 0, poss: 0 }), teamNet = tm.poss ? 100 * (tm.pf - tm.pa) / tm.poss : 0;
    const bad = LU.filter((l) => l.poss >= 60 && nt(l) <= teamNet - 15).sort((a, b) => nt(a) - nt(b)), good = LU.filter((l) => l.poss >= 15 && l.poss < 60 && nt(l) >= teamNet + 15).sort((a, b) => nt(b) - nt(a));
    const luRow = (l) => `<tr><td class="small">${l.ids.map((id) => esc(nm(id))).join(' · ')}</td><td class="num">${Math.round(l.secs / 60)}</td><td class="num">${Math.round(l.poss)}</td><td class="num">${l.pf}–${l.pa}</td><td class="num ${nt(l) >= 0 ? 'pos' : 'neg'}"><strong>${sg(nt(l))}</strong></td></tr>`;
    const luHead = '<thead><tr><th>Five</th><th class="num">Min</th><th class="num">Poss</th><th class="num">Score</th><th class="num">Net / 100</th></tr></thead>';
    const luHtml = `<section class="card" id="lineup-alerts"><h2>Lineup alerts</h2><p class="ft-explain">Team net rating overall: <strong>${sg(teamNet)}</strong> per 100 possessions. <strong>Watch</strong> = fives with 60+ possessions that are 15+ points per 100 worse than the team: they keep getting minutes but lose them. <strong>Worth more minutes?</strong> = fives with 15–60 possessions that are 15+ better than the team — small samples, but worth a look.</p>
<div class="split-2"><div><h3 class="neg">Watch</h3>${bad.length ? `<div class="scroll"><table class="rtab">${luHead}<tbody>${bad.slice(0, 6).map(luRow).join('')}</tbody></table></div>` : '<p class="muted">No five with a lot of minutes is clearly losing.</p>'}</div><div><h3 class="pos">Worth more minutes?</h3>${good.length ? `<div class="scroll"><table class="rtab">${luHead}<tbody>${good.slice(0, 6).map(luRow).join('')}</tbody></table></div>` : '<p class="muted">None stands out yet.</p>'}</div></div><p class="muted small">From the play-by-play games. All fives: <a href="lineups.html">Lineups</a>.</p></section>`;
    writePage(`team-${safe(HAP_GAME_CODE)}-rotation.html`, 'Rotation, fatigue & fouls', `<div class="split-page"><nav class="hap-toc"><a href="#lineup-alerts">Lineup alerts</a><a href="#fatigue">Fatigue curve</a>${restHtml ? '<a href="#rest">Opponent rest times</a>' : ''}${bonusHtml ? '<a href="#bonus">Team fouls &amp; bonus</a>' : ''}${htHtml ? '<a href="#halftime">Around halftime</a>' : ''}${starHtml ? '<a href="#stars">Their best scorer</a>' : ''}<a href="team-${safe(HAP_GAME_CODE)}-inside.html#fouls">Foul trouble →</a></nav>${luHtml}${fatHtml}${restHtml}${bonusHtml}${htHtml}${starHtml}</div>`, HOME,
      cover({ kicker: 'Hapoel', title: 'Rotation, fatigue & fouls', lede: 'When our players fade, when the next opponent rests its players, how early we reach the bonus, the minutes around halftime, and how their best scorer does against each of our players.' }));
    console.log(`✓ Rotation, fatigue & fouls (team fouls match the box score in ${foulChk}/${foulN})`);
  }
  // ---- Player profiles: percentiles against the league at his position + free throws under pressure ----
  if (H0 && hapGames.length) {
    const grp = (id) => { const p = String(posOf.get(id) || '').toLowerCase(); return p.startsWith('g') ? 'Guards' : p.startsWith('f') ? 'Forwards' : p.startsWith('c') ? 'Centers' : null; };
    const p40 = (v, p) => (p.totalMin ? 40 * v / p.totalMin : null);
    const M = [
      ['Scoring', 'Points per 40', (p) => p40(p.totals.pts, p), true, 1],
      ['Scoring', 'True shooting %', (p) => (p.totals.fga2 + p.totals.fga3 + p.totals.fta >= 40 ? p.ts : null), true, 1],
      ['Scoring', '3P%', (p) => (p.totals.fga3 >= 20 ? 100 * p.totals.fgm3 / p.totals.fga3 : null), true, 1],
      ['Scoring', 'FT%', (p) => (p.totals.fta >= 15 ? 100 * p.totals.ftm / p.totals.fta : null), true, 1],
      ['Playmaking', 'Assists per 40', (p) => p40(p.totals.ast, p), true, 1],
      ['Playmaking', 'Assists per turnover', (p) => (p.totals.ast + p.totals.tov >= 10 ? p.totals.ast / Math.max(1, p.totals.tov) : null), true, 2],
      ['Playmaking', 'Turnovers per 40', (p) => p40(p.totals.tov, p), false, 1],
      ['Rebounding', 'Off. rebounds per 40', (p) => p40(p.totals.oreb, p), true, 1],
      ['Rebounding', 'Def. rebounds per 40', (p) => p40(p.totals.dreb, p), true, 1],
      ['Defense', 'Steals per 40', (p) => p40(p.totals.stl, p), true, 1],
      ['Defense', 'Blocks per 40', (p) => p40(p.totals.blk, p), true, 1],
      ['Defense', 'Fouls per 40', (p) => p40(p.totals.pf, p), false, 1],
      ['Impact', 'Fouls drawn per 40', (p) => p40(p.totals.fd, p), true, 1],
      ['Impact', 'PIR per 40', (p) => p40(p.totals.pir, p), true, 1],
      ['Impact', 'On/off (net rating)', (p) => onOffOf(p.id)?.swing ?? null, true, 1]
    ];
    const pool = players.filter((p) => p.gp >= 5 && p.mpg >= 10);
    const pctl = (vals, v, hi) => { const n = vals.length; if (!n || v == null) return null; let below = 0, eq = 0; for (const x of vals) { if (x === v) eq++; else if (hi ? x < v : x > v) below++; } return Math.round(100 * (below + eq / 2) / n); };
    const cards = players.filter((p) => p.team === HAP_GAME_CODE && p.gp >= 3 && p.mpg >= 5).sort((a, b) => b.totalMin - a.totalMin).map((p) => {
      const g = grp(p.id); const peers = g ? pool.filter((q) => grp(q.id) === g) : pool; const ref = peers.length >= 25 ? peers : pool;
      let lastGroup = '';
      const rows = M.map(([group, label, f, hi, dp]) => { const v = f(p); const vals = ref.map(f).filter((x) => x != null); const pc = pctl(vals, v, hi); const head = group !== lastGroup ? `<div class="pp-g">${group}</div>` : ''; lastGroup = group;
        return `${head}<div class="pp-row"><span class="pp-l">${label}</span><span class="pp-v">${v == null ? '–' : v.toFixed(dp)}</span><span class="pp-bar"><i class="${pc == null ? '' : pc >= 80 ? 'hi' : pc <= 20 ? 'lo' : ''}" style="width:${pc ?? 0}%"></i></span><span class="pp-p">${pc == null ? '–' : pc >= 50 ? `Top ${Math.max(1, 100 - pc)}%` : `Bottom ${Math.max(1, pc)}%`}</span></div>`; }).join('');
      return `<article class="pcard pp-card"><header><strong><a href="${playerHref(p.id)}">${esc(p.name)}</a></strong><span class="muted small">${g ? g.slice(0, -1) : 'All positions'} · ${p.gp} games · ${f1(p.mpg)} min</span></header>${rows}<p class="muted small">Compared with ${ref === peers && g ? `${ref.length} ${g.toLowerCase()}` : `${ref.length} players`} with 5+ games and 10+ minutes.</p></article>`; }).join('');
    // free throws under pressure: last 5 minutes of the 4th quarter or overtime, within 5 points
    const FT = new Map();
    for (const x of per) for (const p of x.plays) {
      if ((p[4] !== 'FTM' && p[4] !== 'FTA') || !p[3]) continue;
      const before = p[4] === 'FTM' ? (p[2] === 'H' ? p[5] - 1 - p[6] : p[5] - (p[6] - 1)) : p[5] - p[6];
      const clutch = p[7] >= 2100 && Math.abs(before) <= 5;
      const o = FT.get(p[3]) || { cm: 0, ca: 0, m: 0, a: 0, team: p[2] === 'H' ? x.g.home.code : x.g.away.code }; o.team = p[2] === 'H' ? x.g.home.code : x.g.away.code;
      if (clutch) { o.ca++; if (p[4] === 'FTM') o.cm++; } else { o.a++; if (p[4] === 'FTM') o.m++; } FT.set(p[3], o);
    }
    const ftp = (m, a) => (a ? (100 * m / a).toFixed(0) + '%' : '–');
    const hapFt = [...FT.entries()].filter(([, o]) => o.team === HAP_GAME_CODE && o.a + o.ca >= 6).sort((a, b) => b[1].ca - a[1].ca || b[1].a - a[1].a);
    const lgFt = [...FT.entries()].filter(([, o]) => o.ca >= 8).map(([id, o]) => ({ id, ...o, p: o.cm / o.ca })).sort((a, b) => b.p - a.p);
    const lgC = [...FT.values()].reduce((a, o) => [a[0] + o.cm, a[1] + o.ca, a[2] + o.m, a[3] + o.a], [0, 0, 0, 0]);
    const ftHtml = `<section class="card" id="clutchft"><h2>Free throws under pressure</h2>
<p class="ft-explain">Free throws in the last 5 minutes of the 4th quarter (or overtime) with the score within 5, against all his other free throws. League: ${ftp(lgC[0], lgC[1])} under pressure, ${ftp(lgC[2], lgC[3])} otherwise.</p>
<div class="r-two"><div><h3>Hapoel</h3><table class="rtab"><thead><tr><th>Player</th><th class="num">Under pressure</th><th class="num">Rest of the game</th><th class="num">Difference</th></tr></thead><tbody>${hapFt.map(([id, o]) => { const d = o.ca && o.a ? 100 * (o.cm / o.ca - o.m / o.a) : null; return `<tr><td><a href="${playerHref(id)}">${esc(nm(id))}</a></td><td class="num"><strong>${o.cm}/${o.ca}</strong> <span class="muted">${ftp(o.cm, o.ca)}</span></td><td class="num">${o.m}/${o.a} <span class="muted">${ftp(o.m, o.a)}</span></td><td class="num">${d == null || o.ca < 4 ? '<span class="muted">few</span>' : `<strong class="${d >= 0 ? 'pos' : 'neg'}">${d > 0 ? '+' : ''}${d.toFixed(0)}</strong>`}</td></tr>`; }).join('')}</tbody></table><p class="muted small">"few" = fewer than 4 free throws under pressure: too few to judge.</p></div>
<div><h3>League: best and worst under pressure</h3><table class="rtab"><thead><tr><th>Player</th><th class="num">Under pressure</th><th class="num">Rest</th></tr></thead><tbody>${(lgFt.length > 10 ? [...lgFt.slice(0, 6), ...lgFt.slice(-4)] : lgFt).map((o, i) => `<tr${i === 6 && lgFt.length > 10 ? ' style="border-top:3px solid #ccc"' : ''}${o.team === HAP_GAME_CODE ? ' class="hap-row"' : ''}><td>${esc(nm(o.id))} <span class="muted small">${esc(T.get(o.team)?.tv || '')}</span></td><td class="num"><strong>${o.cm}/${o.ca}</strong> <span class="muted">${ftp(o.cm, o.ca)}</span></td><td class="num">${ftp(o.m, o.a)}</td></tr>`).join('')}</tbody></table><p class="muted small">Players with 8+ free throws under pressure.</p></div></div></section>`;
    writePage(`team-${safe(HAP_GAME_CODE)}-profiles.html`, 'Player profiles', `<div class="split-page"><nav class="hap-toc"><a href="#profiles">Percentile profiles</a><a href="#clutchft">Free throws under pressure</a></nav>
<section class="card" id="profiles"><h2>Where each player ranks</h2><p class="ft-explain">Each bar shows where he stands among players at his position in the league: “Top 10%” = better than 90% of them, “Bottom 10%” = worse than 90%. <span class="pos">Green</span> = top 20%, <span class="neg">red</span> = bottom 20%. For turnovers and fouls, fewer is better, so a high percentile there is good too.</p><div class="pcards pp-grid">${cards}</div></section>${ftHtml}</div>`, HOME,
      cover({ kicker: 'Hapoel', title: 'Player profiles', lede: 'Every Hapoel player against the league at his position (scoring, playmaking, rebounding, defense, impact), and who to trust at the free-throw line at the end of close games.' }));
  }
  // ---- Coach habits (every team) ----
  const habit = (o) => { const c = o.coach, tos = c.flatMap((x) => x.tos), n = c.length; const fs = c.map((x) => x.firstSub).filter((v) => v != null).sort((a, b) => a - b); const sq = c.map((x) => x.startersQ1).filter((v) => v != null); const close = c.filter((x) => x.close35);
    return { n, toG: tos.length / n, run6: tos.length ? tos.filter((t) => t.oppRun >= 6).length / tos.length : null, avgRun: tos.length ? tos.reduce((a, t) => a + t.oppRun, 0) / tos.length : null, byQ: [1, 2, 3, 4].map((q) => tos.filter((t) => t.period === q).length / n), late: tos.filter((t) => t.t >= 2280 && t.period === 4).length / n, firstSub: fs.length ? fs[Math.floor(fs.length / 2)] : null, sq: sq.length ? sq.reduce((a, b) => a + b, 0) / sq.length : null, lateUsed: close.length ? close.reduce((a, x) => a + x.lateUsed, 0) / close.length : null, used: c.reduce((a, x) => a + x.used, 0) / n, closeN: close.length }; };
  const HB = new Map(TL.map((o) => [o.code, habit(o)]));
  const clk = (s) => { if (s == null) return '–'; const rem = Math.round(600 - (s % 600)); return `${Math.floor(rem / 60)}:${String(rem % 60).padStart(2, '0')}`; };
  const tRow = (o, cells) => `<tr${o.code === HAP_GAME_CODE ? ' class="hap-row"' : ''}><td><a href="${teamHref(o.code)}">${badge(o.code, o.tv)} ${esc(o.name)}</a></td>${cells.map((c) => `<td class="num">${c}</td>`).join('')}</tr>`;
  const TS = TL.sort((a, b) => a.tv.localeCompare(b.tv));
  const toRows = TS.map((o) => { const h = HB.get(o.code); return tRow(o, [h.toG.toFixed(1), h.avgRun == null ? '–' : h.avgRun.toFixed(1), h.run6 == null ? '–' : Math.round(100 * h.run6) + '%', ...h.byQ.map((v) => v.toFixed(1)), h.late.toFixed(1)]); }).join('');
  const rotRows = TS.map((o) => { const h = HB.get(o.code); return tRow(o, [clk(h.firstSub), h.sq == null ? '–' : (h.sq / 60).toFixed(1), h.used.toFixed(1), h.lateUsed == null ? '–' : `${h.lateUsed.toFixed(1)} <small class="muted">(${h.closeN} g)</small>`]); }).join('');
  writePage('coach-habits.html', 'Coach habits', `<section class="card"><h2>Timeouts</h2><div class="scroll"><table class="rtab"><thead><tr><th>Team</th><th class="num">Per game</th><th class="num">Opp. run before it (pts)</th><th class="num">After a 6+ run</th><th class="num">Q1</th><th class="num">Q2</th><th class="num">Q3</th><th class="num">Q4</th><th class="num">Last 2 min Q4</th></tr></thead><tbody>${toRows}</tbody></table></div>
<p class="muted small">Timeouts per game in each quarter. "Opp. run before it" = opponent points since the team's own last basket when it called the timeout. TV timeouts are not counted.</p></section>
<section class="card"><h2>Rotation</h2><div class="scroll"><table class="rtab"><thead><tr><th>Team</th><th class="num">First sub (Q1 clock)</th><th class="num">Starters' Q1 min</th><th class="num">Players used / game</th><th class="num">Used in last 5 min of close games</th></tr></thead><tbody>${rotRows}</tbody></table></div>
<p class="muted small">First sub = the median game clock of the team's first substitution. Close game = within 8 points with 5 minutes left. From the play-by-play of every checked game.</p></section>`, HOME,
    cover({ kicker: 'Opponents', title: 'Coach habits', lede: 'When each coach calls timeouts, how fast he goes to the bench, how long his starters play in the first quarter, and how short his rotation gets late.' }));
  // ---- Passing networks (every team) ----
  for (const o of TL) {
    const pairs = assistPairs(o.pairs);
    const pl = players.filter((p) => p.team === o.code && p.gp >= 2);
    const madeBy = new Map(pl.map((p) => [p.id, { m2: p.totals.fgm2, m3: p.totals.fgm3 }]));
    const recv = new Map(); for (const e of pairs) { const r = recv.get(e.to) || { a2: 0, a3: 0 }; if (e.pts === 2 * e.n) r.a2 += e.n; else { const n3 = e.pts - 2 * e.n; r.a3 += n3; r.a2 += e.n - n3; } recv.set(e.to, r); }
    const nodes = pl.filter((p) => p.mpg >= 8).slice(0, 12).map((p) => ({ id: p.id, label: esc(p.name.split(' ').slice(-1)[0]), ast: pairs.filter((e) => e.from === p.id).reduce((a, e) => a + e.n, 0), made: pairs.filter((e) => e.to === p.id).reduce((a, e) => a + e.n, 0) }));
    const edges = pairs.map((e) => ({ ...e, fromLabel: esc(nm(e.from)), toLabel: esc(nm(e.to)) }));
    const selfRows = pl.filter((p) => p.totals.fgm2 + p.totals.fgm3 >= 10).map((p) => { const r = recv.get(p.id) || { a2: 0, a3: 0 }, m = madeBy.get(p.id); return { p, u2: m.m2 ? 1 - r.a2 / m.m2 : null, u3: m.m3 ? 1 - r.a3 / m.m3 : null, u: 1 - (r.a2 + r.a3) / (m.m2 + m.m3), made: m.m2 + m.m3 }; }).sort((a, b) => b.u * b.made - a.u * a.made);
    const pct0 = (v) => (v == null ? '–' : Math.round(100 * Math.max(0, v)) + '%');
    writePage(`team-${safe(o.code)}-passing.html`, `${o.tv} passing network`, `<section class="card"><h2>Who assists whom</h2>${passingSvg(nodes, edges)}<p class="muted small">Arrows go from the passer to the scorer; thicker = more assists (2 or more shown). The number in each circle is assists given.</p></section>
<div class="r-two"><section class="card"><h2>Top connections</h2><table class="rtab"><thead><tr><th>Passer → scorer</th><th class="num">Assists</th><th class="num">Points</th></tr></thead><tbody>${pairs.slice(0, 15).map((e) => `<tr><td>${esc(nm(e.from))} → ${esc(nm(e.to))}</td><td class="num">${e.n}</td><td class="num">${e.pts}</td></tr>`).join('')}</tbody></table></section>
<section class="card"><h2>Creates his own shot</h2><table class="rtab"><thead><tr><th>Player</th><th class="num">Made FG</th><th class="num">Unassisted</th><th class="num">Unassisted 2s</th><th class="num">Unassisted 3s</th></tr></thead><tbody>${selfRows.slice(0, 12).map((x) => `<tr><td>${esc(x.p.name)}</td><td class="num">${x.made}</td><td class="num"><strong>${pct0(x.u)}</strong></td><td class="num">${pct0(x.u2)}</td><td class="num">${pct0(x.u3)}</td></tr>`).join('')}</tbody></table><p class="muted small">Unassisted = made shots with no assist credited. Free throws not counted.</p></section></div>`, HOME,
      cover({ kicker: `<a href="${teamHref(o.code)}">${esc(o.name)}</a>`, title: 'Passing network', lede: `Assists between ${esc(o.name)} players in ${o.g} checked games, and who scores without help.` }));
  }
  // ---- Shot quality (leagues with shot locations) ----
  if (ALLSHOTS.some((s) => s.z)) {
    const M = shotModel(ALLSHOTS);
    const byP = new Map(); for (const s of ALLSHOTS) { if (!s.z) continue; if (!byP.has(s.pid)) byP.set(s.pid, []); byP.get(s.pid).push(s); }
    const pRows = [...byP].map(([id, sh]) => ({ id, p: players.find((q) => q.id === id), r: M.sum(sh) })).filter((x) => x.p && x.r.a >= 60).sort((a, b) => b.r.diff - a.r.diff);
    const tRows = TL.map((o) => ({ o, off: M.sum(ALLSHOTS.filter((s) => s.team === o.code)), def: M.sum(ALLSHOTS.filter((s) => s.opp === o.code)) })).sort((a, b) => (b.off.diff - b.def.diff) - (a.off.diff - a.def.diff));
    const pr = (x) => `<tr${x.p.team === HAP_GAME_CODE ? ' class="hap-row"' : ''}><td><a href="${playerHref(x.id)}">${esc(x.p.name)}</a> <span class="muted small">${esc(x.p.tv)}</span></td><td class="num">${x.r.a}</td><td class="num">${x.r.xpps.toFixed(2)}</td><td class="num">${x.r.pps.toFixed(2)}</td><td class="num"><strong class="${x.r.diff >= 0 ? 'pos' : 'neg'}">${sgn(x.r.diff)}</strong></td></tr>`;
    const zl = Object.entries(M.pps).map(([k, v]) => `${{ rim: 'At the rim', paint: 'Paint', mid: 'Mid-range', c3: 'Corner 3', ab3: 'Above-the-break 3' }[k] || k} ${v.toFixed(2)}`).join(' · ');
    writePage('shot-quality.html', 'Shot quality', `<section class="card"><h2>Teams</h2><div class="scroll"><table class="rtab"><thead><tr><th>Team</th><th class="num">Expected pts/shot</th><th class="num">Actual</th><th class="num">Shot-making (pts per 100 shots over expected)</th><th class="num">Opponents expected</th><th class="num">Opponents actual</th><th class="num">Opp shot-making</th></tr></thead><tbody>${tRows.map((x) => `<tr${x.o.code === HAP_GAME_CODE ? ' class="hap-row"' : ''}><td>${badge(x.o.code, x.o.tv)} ${esc(x.o.name)}</td><td class="num">${x.off.xpps.toFixed(2)}</td><td class="num">${x.off.pps.toFixed(2)}</td><td class="num"><strong class="${x.off.diff >= 0 ? 'pos' : 'neg'}">${sgn(x.off.diff)}</strong></td><td class="num">${x.def.xpps.toFixed(2)}</td><td class="num">${x.def.pps.toFixed(2)}</td><td class="num"><strong class="${x.def.diff <= 0 ? 'pos' : 'neg'}">${sgn(x.def.diff)}</strong></td></tr>`).join('')}</tbody></table></div>
<p class="muted small">Expected = what an average shooter scores from the same zones (league points per shot: ${zl}). A team far above expected on offense, or opponents far above on defense, usually comes back toward the middle. Free throws not counted.</p></section>
<div class="r-two"><section class="card"><h2>Shooting above expected</h2><table class="rtab"><thead><tr><th>Player</th><th class="num">Shots</th><th class="num">Expected pts/shot</th><th class="num">Actual</th><th class="num">Per 100 shots</th></tr></thead><tbody>${pRows.slice(0, 25).map(pr).join('')}</tbody></table></section>
<section class="card"><h2>Shooting below expected</h2><table class="rtab"><thead><tr><th>Player</th><th class="num">Shots</th><th class="num">Expected pts/shot</th><th class="num">Actual</th><th class="num">Per 100 shots</th></tr></thead><tbody>${pRows.slice(-25).reverse().map(pr).join('')}</tbody></table></section></div>
${pRows.some((x) => x.p.team === HAP_GAME_CODE) ? `<section class="card"><h2>Hapoel</h2><table class="rtab"><thead><tr><th>Player</th><th class="num">Shots</th><th class="num">Expected pts/shot</th><th class="num">Actual</th><th class="num">Per 100 shots</th></tr></thead><tbody>${pRows.filter((x) => x.p.team === HAP_GAME_CODE).map(pr).join('')}</tbody></table><p class="muted small">Players with 60+ shots with a location.</p></section>` : ''}`, HOME,
      cover({ kicker: 'Shots', title: 'Shot quality', lede: 'How good the shots are (expected points from where they are taken) and how well they are made. Shows who is shooting above his level and which teams are likely to cool off.' }));
  }
  // ---- Clip list: every play of Hapoel's games and of the next opponent's games ----
  const nxt = upcoming.find((x) => x.h.code === HAP_GAME_CODE || x.a.code === HAP_GAME_CODE), nOpp = nxt ? (nxt.h.code === HAP_GAME_CODE ? nxt.a.code : nxt.h.code) : null;
  const clipGames = per.filter((x) => sideOf(x.g, HAP_GAME_CODE) || (nOpp && sideOf(x.g, nOpp))).sort((a, b) => b.g.date.localeCompare(a.g.date));
  const clipData = { teams: Object.fromEntries(TL.map((o) => [o.code, o.tv])), hap: HAP_GAME_CODE, opp: nOpp, names: {}, games: [] };
  for (const x of clipGames) {
    for (const p of [...x.g.home.players, ...x.g.away.players]) clipData.names[p.id] = p.name;
    let lastTO = { H: -99, A: -99 };
    const rows = [];
    x.plays.forEach((p, i) => {
      if (p[4] === 'TOUT' && p[2]) { lastTO[p[2]] = i; return; }
      if (!p[2] || p[4] === 'IN' || p[4] === 'OUT') return;
      const ato = i - lastTO[p[2]] <= 4 ? 1 : 0;
      const m = Math.abs(p[5] - p[6]), clutch = p[7] >= 2100 && m <= 5 ? 1 : 0;
      rows.push([p[0], p[1], p[2] === 'H' ? x.g.home.code : x.g.away.code, p[3], p[4], p[5], p[6], ato, clutch]);
    });
    clipData.games.push({ code: x.g.gameCode, date: x.g.date, h: x.g.home.code, a: x.g.away.code, hs: x.g.home.score, as: x.g.away.score, rows });
  }
  writeFileSync(join(OUT, 'clips.json'), JSON.stringify(clipData));
  writePage('clips.html', 'Clip list', `<div id="clips-app"><p class="muted">Loading…</p></div>`, HOME,
    cover({ kicker: 'Video', title: 'Clip list', lede: `Pick games and a filter (our turnovers, plays after timeouts, clutch possessions, threes…) and get a list with quarter and game clock, ready for the video coordinator. Covers Hapoel's games${nOpp ? ` and ${esc(T.get(nOpp)?.name || nOpp)}'s games` : ''}. Download as CSV.` }),
    { scripts: `<script src="clips.js?v=${assetVersion()}" defer></script>` });
  // ======== Game management: end of quarters (2-for-1), up 3 in the last 10 seconds, after-timeout offense and defense, coaches' adjustments ========
  const GM = (() => {
    const PPX = new Map(per.map((x) => [x.g.gameCode, possessions(x.plays)]));
    const qEnd = (p) => (p <= 4 ? 600 * p : 2400 + 300 * (p - 4)), perOf = (t) => (t < 2400 ? Math.floor(t / 600) + 1 : 5 + Math.floor((t - 2400) / 300));
    const scoreAt = (plays, t) => { let h = 0, a = 0; for (const p of plays) { if (p[7] > t) break; h = p[5]; a = p[6]; } return [h, a]; };
    const codeOf = (g, sd) => (sd === 'H' ? g.home.code : g.away.code);
    const TM = (code) => teams.find((t) => t.code === code);
    const nm = (id) => nameOf.get(id) || id;
    const sg = (v) => (v == null || !Number.isFinite(v) ? '–' : Math.abs(v) < 0.05 ? '0.0' : (v > 0 ? '+' : '−') + Math.abs(v).toFixed(1));
    const f2 = (v) => (v == null || !Number.isFinite(v) ? '–' : v.toFixed(2));
    const pc = (a, b) => (b ? Math.round(100 * a / b) + '%' : '–');
    const coach = (g, code) => COACHES.get(g.gameCode)?.[code] || '';
    // ---------- (a) end of quarters ----------
    const EQ = new Map(TL.map((o) => [o.code, { g: 0, pf30: 0, pa30: 0, ch: 0, got2: 0, net2: 0, och: 0, ogot2: 0 }]));
    for (const x of per) {
      const pos = PPX.get(x.g.gameCode);
      for (const sd of ['H', 'A']) { const r = EQ.get(codeOf(x.g, sd)); if (r) r.g++; }
      for (const p of x.plays) { const pts = p[4] === '2FGM' ? 2 : p[4] === '3FGM' ? 3 : p[4] === 'FTM' ? 1 : 0; if (!pts || (p[2] !== 'H' && p[2] !== 'A')) continue; const q = perOf(p[7] - 0.001); if (q > 3) continue; if (qEnd(q) - p[7] <= 30) { const me = EQ.get(codeOf(x.g, p[2])), op = EQ.get(codeOf(x.g, p[2] === 'H' ? 'A' : 'H')); if (me) me.pf30 += pts; if (op) op.pa30 += pts; } }
      for (let i = 0; i < pos.length; i++) {
        const ps = pos[i], q = perOf(ps.t0 + 0.001); if (q > 3) continue; const left = qEnd(q) - ps.t0; if (left < 28 || left > 40) continue;
        const rest = pos.slice(i + 1).filter((z) => z.t0 < qEnd(q)); const again = rest.some((z) => z.team === ps.team);
        const ptsMe = ps.pts + rest.filter((z) => z.team === ps.team).reduce((a, z) => a + z.pts, 0), ptsOp = rest.filter((z) => z.team !== ps.team).reduce((a, z) => a + z.pts, 0);
        const me = EQ.get(codeOf(x.g, ps.team)), op = EQ.get(codeOf(x.g, ps.team === 'H' ? 'A' : 'H'));
        if (me) { me.ch++; if (again) me.got2++; me.net2 += ptsMe - ptsOp; } if (op) { op.och++; if (again) op.ogot2++; }
      }
    }
    // ---------- (b) up 3, last 10 seconds ----------
    const UP3 = [];
    for (const x of per) {
      const pos = PPX.get(x.g.gameCode), last = x.plays[x.plays.length - 1]; if (!last) continue;
      for (const ps of pos) {
        const q = perOf(Math.max(ps.t0, 0) + 0.001); if (q < 4) continue; const end = qEnd(q), from = Math.max(ps.t0, end - 10);
        if (ps.t1 < end - 10 || ps.t0 >= end) continue;
        const [h, a] = scoreAt(x.plays, from), trail = ps.team, m = trail === 'H' ? a - h : h - a; if (m !== 3) continue;
        const lead = trail === 'H' ? 'A' : 'H';
        const ev = x.plays.filter((p) => p[7] >= from - 0.01 && p[7] <= ps.t1 + 0.01);
        const foul = ev.find((p) => p[2] === lead && /^(CM|CMU)/.test(p[4])), shot = ev.find((p) => p[2] === trail && /^[23]FG[AM]$/.test(p[4]));
        const fouled = !!foul && (!shot || foul[7] < shot[7] || (foul[7] === shot[7] && x.plays.indexOf(foul) < x.plays.indexOf(shot)));
        const leadScore = lead === 'H' ? last[5] : last[6], trailScore = lead === 'H' ? last[6] : last[5];
        const [h2, a2] = scoreAt(x.plays, end); const tiedReg = h2 === a2;
        const res = leadScore > trailScore ? (tiedReg ? 'won in overtime' : 'won') : 'lost';
        UP3.push({ g: x.g, lead: codeOf(x.g, lead), trail: codeOf(x.g, trail), q, left: Math.round(end - from), fouled, res, tied: tiedReg, coach: coach(x.g, codeOf(x.g, lead)) });
        break;
      }
    }
    // ---------- (c) after timeouts ----------
    const AT = new Map(TL.map((o) => [o.code, { n: 0, pts: 0, sc: 0, tov: 0, a3: 0, late: 0, lpts: 0, dn: 0, dpts: 0, dsc: 0, base: 0, bn: 0, dbase: 0, dbn: 0, fin: new Map() }]));
    const ATL = [];
    for (const x of per) {
      const pos = PPX.get(x.g.gameCode);
      for (const ps of pos) { const me = AT.get(codeOf(x.g, ps.team)), op = AT.get(codeOf(x.g, ps.team === 'H' ? 'A' : 'H')); if (me) { me.base += ps.pts; me.bn++; } if (op) { op.dbase += ps.pts; op.dbn++; } }
      for (const p of x.plays) {
        if (p[4] !== 'TOUT' || (p[2] !== 'H' && p[2] !== 'A')) continue;
        const ps = pos.find((z) => z.team === p[2] && z.t1 >= p[7] - 0.01); if (!ps || perOf(ps.t0 + 0.001) !== perOf(p[7] + 0.001) && ps.t0 > p[7] + 30) continue;
        const me = AT.get(codeOf(x.g, p[2])), op = AT.get(codeOf(x.g, p[2] === 'H' ? 'A' : 'H')); if (!me) continue;
        const q = perOf(p[7] + 0.001), late = q >= 4 && qEnd(q) - p[7] <= 120;
        me.n++; me.pts += ps.pts; if (ps.pts > 0) me.sc++; if (ps.firstType === 'TO') me.tov++; if (/^3FG/.test(ps.firstType || '')) me.a3++; if (late) { me.late++; me.lpts += ps.pts; }
        if (ps.first) { const f = me.fin.get(ps.first) || { n: 0, pts: 0 }; f.n++; f.pts += ps.pts; me.fin.set(ps.first, f); }
        if (op) { op.dn++; op.dpts += ps.pts; if (ps.pts > 0) op.dsc++; }
        const [h, a] = scoreAt(x.plays, p[7]); ATL.push({ g: x.g, team: codeOf(x.g, p[2]), q, clock: p[1], margin: p[2] === 'H' ? h - a : a - h, first: ps.first, firstType: ps.firstType, pts: ps.pts, late });
      }
    }
    // ---------- (c2) late in close games: the last 2 minutes of the 4th quarter / overtime within 5 points ----------
    const LATE = new Map(TL.map((o) => [o.code, { n: 0, pts: 0, fin: new Map(), how: {}, dn: 0, dpts: 0 }]));
    for (const x of per) {
      const pos = PPX.get(x.g.gameCode);
      for (const ps of pos) {
        const q = perOf(ps.t0 + 0.001); if (q < 4 || qEnd(q) - ps.t0 > 120) continue;
        const [h, a] = scoreAt(x.plays, ps.t0); if (Math.abs(h - a) > 5) continue;
        const me = LATE.get(codeOf(x.g, ps.team)), op = LATE.get(codeOf(x.g, ps.team === 'H' ? 'A' : 'H')); if (!me) continue;
        me.n++; me.pts += ps.pts; if (op) { op.dn++; op.dpts += ps.pts; }
        const how = ps.firstType === 'TO' ? 'Turnover' : /^3FG/.test(ps.firstType || '') ? 'Three' : /^2FG/.test(ps.firstType || '') ? 'Two' : /^FT/.test(ps.firstType || '') ? 'Free throws' : 'Other';
        me.how[how] = (me.how[how] || 0) + 1;
        if (ps.first) { const f = me.fin.get(ps.first) || { n: 0, pts: 0, how: {} }; f.n++; f.pts += ps.pts; f.how[how] = (f.how[how] || 0) + 1; me.fin.set(ps.first, f); }
      }
    }
    const lateTable = (code) => { const r = LATE.get(code); if (!r || !r.n) return '<p class="muted">No close-game possessions yet.</p>'; const H = ['Two', 'Three', 'Free throws', 'Turnover']; return `<p><strong>${r.n}</strong> possessions in the last 2 minutes of close games: <strong>${(r.pts / r.n).toFixed(2)}</strong> points per possession. How they ended: ${H.filter((h) => r.how[h]).map((h) => `${h.toLowerCase()} ${Math.round(100 * r.how[h] / r.n)}%`).join(', ')}.</p><div class="scroll"><table class="rtab"><thead><tr><th>Who takes it</th><th class="num">Possessions</th><th class="num">Share</th><th class="num">Points</th><th class="num">PPP</th><th>How</th></tr></thead><tbody>${[...r.fin.entries()].sort((a, b) => b[1].n - a[1].n).slice(0, 8).map(([id, f]) => `<tr><td><a href="${playerHref(id)}">${esc(nm(id))}</a></td><td class="num">${f.n}</td><td class="num">${Math.round(100 * f.n / r.n)}%</td><td class="num">${f.pts}</td><td class="num"><strong>${(f.pts / f.n).toFixed(2)}</strong></td><td class="small">${H.filter((h) => f.how[h]).map((h) => `${h.toLowerCase()} ${f.how[h]}`).join(', ')}</td></tr>`).join('')}</tbody></table></div>`; };
    // ---------- (d) adjustments ----------
    const ADJ = new Map(TL.map((o) => [o.code, { tr: 0, trQ3: 0, ld: 0, ldQ3: 0, aL: 0, aLm: 0, aW: 0, aWm: 0, chL: 0, nL: 0, chW: 0, nW: 0 }]));
    for (const x of per) for (const sd of ['H', 'A']) {
      const r = ADJ.get(codeOf(x.g, sd)); if (!r) continue;
      const [h, a] = scoreAt(x.plays, 1200), half = sd === 'H' ? h - a : a - h, [h3, a3] = scoreAt(x.plays, 1800), q3 = (sd === 'H' ? h3 - a3 : a3 - h3) - half;
      if (half < 0) { r.tr++; r.trQ3 += q3; } else if (half > 0) { r.ld++; r.ldQ3 += q3; }
    }
    for (const t of teams) {
      const r = ADJ.get(t.code); if (!r) continue;
      const gl = games.filter((g) => g.home.code === t.code || g.away.code === t.code).sort((a, b) => a.date.localeCompare(b.date));
      for (let i = 1; i < gl.length; i++) {
        const side = (g) => (g.home.code === t.code ? g.home : g.away), opp = (g) => (g.home.code === t.code ? g.away : g.home);
        const prevWon = side(gl[i - 1]).score > opp(gl[i - 1]).score, m = side(gl[i]).score - opp(gl[i]).score;
        const st = (g) => side(g).players.filter((p) => p.starter).map((p) => p.id).sort().join(','), changed = st(gl[i]) !== st(gl[i - 1]);
        if (prevWon) { r.aW++; r.aWm += m; r.nW++; if (changed) r.chW++; } else { r.aL++; r.aLm += m; r.nL++; if (changed) r.chL++; }
      }
    }
    // ---------- page ----------
    const hl = (code) => (code === HAP_GAME_CODE ? ' class="hap-row"' : '');
    const tn = (code) => `${badge(code, TM(code)?.tv || code)} ${esc(titleCase(TM(code)?.name || code))}`;
    const td = (v, txt) => `<td class="num" data-v="${v == null || !Number.isFinite(v) ? -999 : Number(v).toFixed(3)}">${txt}</td>`;
    const eqRows = [...EQ.entries()].filter(([, r]) => r.g).map(([c, r]) => `<tr${hl(c)}><td data-v="${esc(TM(c)?.name || c)}">${tn(c)}</td>${td(r.pf30 / r.g, r.pf30 ? (r.pf30 / r.g).toFixed(1) : '0.0')}${td(r.pa30 / r.g, (r.pa30 / r.g).toFixed(1))}${td((r.pf30 - r.pa30) / r.g, sg((r.pf30 - r.pa30) / r.g))}${td(r.ch, r.ch)}${td(r.ch ? r.got2 / r.ch : null, pc(r.got2, r.ch))}${td(r.ch ? r.net2 / r.ch : null, r.ch ? sg(r.net2 / r.ch) : '–')}${td(r.och ? r.ogot2 / r.och : null, pc(r.ogot2, r.och))}</tr>`).join('');
    const up3F = UP3.filter((u) => u.fouled), up3D = UP3.filter((u) => !u.fouled), wr = (l) => (l.length ? `${l.filter((u) => u.res !== 'lost').length}–${l.filter((u) => u.res === 'lost').length}` : '–');
    const up3Rows = UP3.slice().sort((a, b) => b.g.date.localeCompare(a.g.date)).map((u) => `<tr${u.lead === HAP_GAME_CODE || u.trail === HAP_GAME_CODE ? ' class="hap-row"' : ''}><td><a href="${gameHref(u.g.gameCode)}">${esc(fmtDate(u.g.date))} ${esc(u.g.home.tv)}–${esc(u.g.away.tv)}</a></td><td>${esc(TM(u.lead)?.tv || u.lead)}</td><td>${esc(u.coach)}</td><td>${u.q <= 4 ? 'Q4' : 'OT'}, ${u.left} s</td><td><strong>${u.fouled ? 'Fouled' : 'Defended'}</strong></td><td>${u.tied ? 'Trailing team tied it · ' : ''}${esc(u.res)}</td></tr>`).join('');
    const atRows = [...AT.entries()].filter(([, r]) => r.n).map(([c, r]) => `<tr${hl(c)}><td data-v="${esc(TM(c)?.name || c)}">${tn(c)}</td>${td(r.n, r.n)}${td(r.pts / r.n, `<strong>${f2(r.pts / r.n)}</strong>`)}${td(r.bn ? r.base / r.bn : null, f2(r.base / r.bn))}${td(r.pts / r.n - r.base / r.bn, sg(100 * (r.pts / r.n - r.base / r.bn)))}${td(r.sc / r.n, pc(r.sc, r.n))}${td(r.tov / r.n, pc(r.tov, r.n))}${td(r.a3 / r.n, pc(r.a3, r.n))}${td(r.late ? r.lpts / r.late : null, r.late ? `${f2(r.lpts / r.late)} <small class="muted">(${r.late})</small>` : '–')}${td(r.dn ? r.dpts / r.dn : null, r.dn ? `<strong>${f2(r.dpts / r.dn)}</strong>` : '–')}${td(r.dbn ? r.dbase / r.dbn : null, f2(r.dbase / r.dbn))}${td(r.dn ? r.dsc / r.dn : null, pc(r.dsc, r.dn))}</tr>`).join('');
    const finTable = (code) => { const r = AT.get(code); if (!r) return ''; return `<div class="scroll"><table class="rtab"><thead><tr><th>Player</th><th class="num">ATO possessions he finished</th><th class="num">Points</th><th class="num">Per possession</th></tr></thead><tbody>${[...r.fin.entries()].sort((a, b) => b[1].n - a[1].n).slice(0, 10).map(([id, f]) => `<tr><td><a href="${playerHref(id)}">${esc(nm(id))}</a></td><td class="num">${f.n}</td><td class="num">${f.pts}</td><td class="num"><strong>${f2(f.pts / f.n)}</strong></td></tr>`).join('')}</tbody></table></div>`; };
    const hapATO = ATL.filter((a) => a.team === HAP_GAME_CODE).sort((a, b) => b.g.date.localeCompare(a.g.date) || b.q - a.q);
    const FT = { '2FGM': 'Made 2', '2FGA': 'Missed 2', '3FGM': 'Made 3', '3FGA': 'Missed 3', FTM: 'Free throws', FTA: 'Free throws', TO: 'Turnover' };
    const adjRows = [...ADJ.entries()].filter(([, r]) => r.nL + r.nW).map(([c, r]) => `<tr${hl(c)}><td data-v="${esc(TM(c)?.name || c)}">${tn(c)}</td>${td(r.tr, r.tr)}${td(r.tr ? r.trQ3 / r.tr : null, r.tr ? sg(r.trQ3 / r.tr) : '–')}${td(r.ld ? r.ldQ3 / r.ld : null, r.ld ? sg(r.ldQ3 / r.ld) : '–')}${td(r.aL ? r.aLm / r.aL : null, r.aL ? `${sg(r.aLm / r.aL)} <small class="muted">(${r.aL})</small>` : '–')}${td(r.aW ? r.aWm / r.aW : null, r.aW ? `${sg(r.aWm / r.aW)} <small class="muted">(${r.aW})</small>` : '–')}${td(r.nL ? r.chL / r.nL : null, pc(r.chL, r.nL))}${td(r.nW ? r.chW / r.nW : null, pc(r.chW, r.nW))}</tr>`).join('');
    const nx = upcoming.find((u) => u.h.code === HAP_GAME_CODE || u.a.code === HAP_GAME_CODE), nOpp = nx ? (nx.h.code === HAP_GAME_CODE ? nx.a.code : nx.h.code) : null;
    // ---------- (e) timeout effect: when the opponent is on a 6-0 run, does a timeout stop it? (next 3 minutes, timeout vs no timeout) ----------
    const TE = new Map(TL.map((o) => [o.code, { to: 0, toNet: 0, toStop: 0, no: 0, noNet: 0, noStop: 0 }]));
    const ptsOf = (p) => (p[4] === '2FGM' ? 2 : p[4] === '3FGM' ? 3 : p[4] === 'FTM' ? 1 : 0);
    const TEL = [];
    for (const x of per) {
      const P = x.plays, endT = P.length ? P[P.length - 1][7] : 0;
      for (const sd of ['H', 'A']) {
        const os = sd === 'H' ? 'A' : 'H', me = TE.get(codeOf(x.g, sd)); if (!me) continue;
        let run = 0, open = false;
        for (let i = 0; i < P.length; i++) {
          const p = P[i], pts = ptsOf(p); if (!pts) continue;
          if (p[2] === sd) { run = 0; open = false; continue; }
          if (p[2] !== os) continue;
          run += pts; if (run < 6 || open) continue; open = true;
          const tau = p[7]; if (endT - tau < 60) continue;
          // the team's reaction: a timeout of its own before it scores again (within 60 s of game time)
          let d = null; for (let j = i + 1; j < P.length; j++) { const q = P[j]; if (q[7] - tau > 60) break; if (q[2] === sd && ptsOf(q)) break; if (q[2] === sd && q[4] === 'TOUT') { d = q[7]; break; } }
          const from = d ?? tau, win = P.filter((q) => q[7] > from && q[7] <= from + 180);
          const f = win.filter((q) => q[2] === sd).reduce((a, q) => a + ptsOf(q), 0), a = win.filter((q) => q[2] === os).reduce((a2, q) => a2 + ptsOf(q), 0);
          const firstScore = win.find((q) => ptsOf(q)), stopped = firstScore ? firstScore[2] === sd : true;
          if (d != null) { me.to++; me.toNet += f - a; if (stopped) me.toStop++; } else { me.no++; me.noNet += f - a; if (stopped) me.noStop++; }
          if (codeOf(x.g, sd) === HAP_GAME_CODE) TEL.push({ g: x.g, q: p[0], clock: p[1], run, to: d != null, f, a, stopped });
        }
      }
    }
    // ---------- (f) substitution impact: the 3 minutes after each one-for-one change ----------
    const SUB = new Map(), SUBP = new Map(), baseNet = { pts: 0, secs: 0 };
    for (const x of per) {
      const sd = sideOf(x.g, HAP_GAME_CODE); if (!sd) continue; const os = sd === 'H' ? 'A' : 'H', P = x.plays;
      const byT = new Map(); for (const p of P) { if (p[2] !== sd || (p[4] !== 'IN' && p[4] !== 'OUT') || !p[3]) continue; const k = p[7]; if (!byT.has(k)) byT.set(k, { inn: [], out: [] }); byT.get(k)[p[4] === 'IN' ? 'inn' : 'out'].push(p[3]); }
      for (const [t, c] of byT) {
        if (c.inn.length !== 1 || c.out.length !== 1) continue; if (t >= 2400 - 30) continue;
        const win = P.filter((q) => q[7] > t && q[7] <= t + 180), f = win.filter((q) => q[2] === sd).reduce((a, q) => a + ptsOf(q), 0), a = win.filter((q) => q[2] === os).reduce((a2, q) => a2 + ptsOf(q), 0);
        const k = c.inn[0] + '>' + c.out[0], o = SUB.get(k) || { inn: c.inn[0], out: c.out[0], n: 0, net: 0 }; o.n++; o.net += f - a; SUB.set(k, o);
        for (const [id, role] of [[c.inn[0], 'in'], [c.out[0], 'out']]) { const z = SUBP.get(id) || { in: 0, inNet: 0, out: 0, outNet: 0 }; z[role]++; z[role + 'Net'] += f - a; SUBP.set(id, z); }
      }
      const last = P[P.length - 1]; if (last) { baseNet.pts += sd === 'H' ? last[5] - last[6] : last[6] - last[5]; baseNet.secs += Math.max(2400, last[7]); }
    }
    const base3 = baseNet.secs ? 180 * baseNet.pts / baseNet.secs : 0;
    // ---------- (g) closing fives: the five each team uses most in the last 5 minutes of the 4th quarter ----------
    const CLOSE = new Map();
    for (const x of per) for (const sgm of x.ps) {
      if (sgm.start == null || sgm.start < 2100 || sgm.start >= 2400) continue;
      for (const [sd, key] of [['H', 'home'], ['A', 'away']]) { const f = sgm[key]; if (!f || f.length !== 5) continue; const code = codeOf(x.g, sd); if (!CLOSE.has(code)) CLOSE.set(code, new Map()); const m = CLOSE.get(code), k = f.slice().sort().join(','); m.set(k, (m.get(k) || 0) + sgm.secs); }
    }
    const closingFive = (code) => { const m = CLOSE.get(code); if (!m) return null; const b = [...m.entries()].sort((a, b2) => b2[1] - a[1])[0]; return b ? { ids: b[0].split(','), secs: b[1] } : null; };
    // ---------- (h) clips for video: Hapoel ATO possessions, live-ball turnovers that became points, close-game late possessions, opponent runs ----------
    const CLIPS = [];
    const clockAt = (P, t) => { const p = P.find((q) => q[7] >= t - 0.01) || P[P.length - 1]; return p ? [p[0], p[1]] : [0, '']; };
    for (const a of hapATO) CLIPS.push(['After our timeout', a.g, a.q, a.clock, a.margin, a.first ? nm(a.first) : '', `${FT[a.firstType] || '–'}, ${a.pts} pts`]);
    for (const x of per) {
      const sd = sideOf(x.g, HAP_GAME_CODE); if (!sd) continue; const os = sd === 'H' ? 'A' : 'H', pos = PPX.get(x.g.gameCode);
      for (const ps of pos) {
        const [q, clock] = clockAt(x.plays, ps.t0), [h, a] = scoreAt(x.plays, ps.t0), m = sd === 'H' ? h - a : a - h;
        if (ps.team === os && ps.start === 'steal' && ps.pts > 0) CLIPS.push(['Live-ball turnover → their points', x.g, q, clock, m, nm(ps.cause?.pid) || '', `${ps.pts} pts against`]);
        if (ps.team === sd && perOf(ps.t0 + 0.001) >= 4 && qEnd(perOf(ps.t0 + 0.001)) - ps.t0 <= 120 && Math.abs(m) <= 5) CLIPS.push(['Our late possession (close game)', x.g, q, clock, m, ps.first ? nm(ps.first) : '', `${FT[ps.firstType] || '–'}, ${ps.pts} pts`]);
      }
    }
    for (const e of TEL) CLIPS.push([`Their ${e.run}–0 run: ${e.to ? 'we called a timeout' : 'no timeout'}`, e.g, e.q, e.clock, null, '', `next 3 min ${e.f}–${e.a}`]);
    const clipJson = JSON.stringify(CLIPS.sort((a, b) => b[1].date.localeCompare(a[1].date) || a[2] - b[2]).map(([cat, g, q, clock, m, who, res]) => [cat, fmtDate(g.date), `${g.home.tv}–${g.away.tv}`, q <= 4 ? 'Q' + q : 'OT' + (q - 4), clock, m == null ? '' : m, who, res])).replace(/</g, '\\u003c');
    const lateRows = [...LATE.entries()].filter(([, r]) => r.n).map(([c, r]) => `<tr${hl(c)}><td data-v="${esc(TM(c)?.name || c)}">${tn(c)}</td>${td(r.n, r.n)}${td(r.pts / r.n, `<strong>${f2(r.pts / r.n)}</strong>`)}${td(r.dn ? r.dpts / r.dn : null, r.dn ? f2(r.dpts / r.dn) : '–')}${td(r.n ? (r.how.Three || 0) / r.n : null, pc(r.how.Three || 0, r.n))}${td(r.n ? (r.how['Free throws'] || 0) / r.n : null, pc(r.how['Free throws'] || 0, r.n))}${td(r.n ? (r.how.Turnover || 0) / r.n : null, pc(r.how.Turnover || 0, r.n))}${td(r.n ? [...r.fin.values()].reduce((a, f) => Math.max(a, f.n), 0) / r.n : null, (() => { const top = [...r.fin.entries()].sort((a, b) => b[1].n - a[1].n)[0]; return top ? `${esc(nm(top[0]))} <small class="muted">${Math.round(100 * top[1].n / r.n)}%</small>` : '–'; })())}</tr>`).join('');
    writePage('game-management.html', 'Game management', `<div class="split-page"><nav class="hap-toc"><a href="#ato">After timeouts</a><a href="#timeouts">Timeout effect</a><a href="#subs">Substitutions</a><a href="#clips-export">Clips CSV</a><a href="#late">Late in close games</a><a href="#eoq">End of quarters</a><a href="#up3">Up 3, last 10 seconds</a><a href="#adjust">Adjustments</a></nav>
<section class="card" id="ato"><h2>After timeouts (ATO): offense and defense</h2>
<p class="ft-explain"><strong>Offense</strong> = our first possession after our own timeout (time-outs called by the coach; TV time-outs left out). <strong>Defense</strong> = the opponent’s first possession after <em>their</em> timeout — how well we defend the play they just drew up. Compared with each team’s normal points per possession. Last 2 min = 4th quarter or overtime.</p>
<div class="scroll"><table class="rtab sortable"><thead><tr>${sortTh('Team', false)}${sortTh('ATO poss')}${sortTh('PPP')}${sortTh('Normal PPP')}${sortTh('Diff / 100')}${sortTh('Scored on')}${sortTh('TO %')}${sortTh('3PT first', true, 'Share of ATO possessions where the first shot was a three')}${sortTh('Last 2 min PPP')}${sortTh('Defense: opp ATO PPP', true, 'What opponents score after their own timeouts against this team')}${sortTh('Opp normal PPP')}${sortTh('Opp scored on')}</tr></thead><tbody>${atRows}</tbody></table></div>
<div class="split-2"><div><h3>Hapoel: who finishes our ATO possessions</h3>${finTable(HAP_GAME_CODE)}</div>${nOpp ? `<div><h3>${esc(titleCase(TM(nOpp)?.name || nOpp))} (next opponent): who finishes their ATO possessions</h3>${finTable(nOpp)}</div>` : ''}</div>
<details><summary>Every Hapoel ATO possession (${hapATO.length}) — for video</summary><div class="scroll"><table class="rtab"><thead><tr><th>Game</th><th>When</th><th class="num">Margin</th><th>Finished by</th><th>How</th><th class="num">Points</th></tr></thead><tbody>${hapATO.map((a) => `<tr><td><a href="${gameHref(a.g.gameCode)}">${esc(fmtDate(a.g.date))} ${esc(a.g.home.tv)}–${esc(a.g.away.tv)}</a></td><td>${a.q <= 4 ? 'Q' + a.q : 'OT'} ${esc(a.clock)}${a.late ? ' <span class="chip">last 2 min</span>' : ''}</td><td class="num">${a.margin > 0 ? '+' + a.margin : a.margin < 0 ? '−' + Math.abs(a.margin) : '0'}</td><td>${a.first ? esc(nm(a.first)) : '–'}</td><td>${esc(FT[a.firstType] || '–')}</td><td class="num"><strong>${a.pts}</strong></td></tr>`).join('')}</tbody></table></div></details></section>
<section class="card" id="timeouts"><h2>Timeout effect: does a timeout stop their run?</h2>
<p class="ft-explain">Every time the opponent reached a 6–0 run (or more) — did the team call a timeout before it scored again (within 60 seconds), or let play go on? Then the next 3 minutes: points for and against, and how often the team scored first (the run stopped).</p>
<div class="scroll"><table class="rtab sortable"><thead><tr>${sortTh('Team', false)}${sortTh('Runs: timeout')}${sortTh('Next 3 min')}${sortTh('Scored first')}${sortTh('Runs: no timeout')}${sortTh('Next 3 min ')}${sortTh('Scored first ')}${sortTh('Timeout gain', true, 'Next-3-minute margin after a timeout minus without one')}</tr></thead><tbody>${[...TE.entries()].filter(([, r]) => r.to + r.no).map(([c, r]) => { const a = r.to ? r.toNet / r.to : null, b = r.no ? r.noNet / r.no : null; return `<tr${hl(c)}><td data-v="${esc(TM(c)?.name || c)}">${tn(c)}</td>${td(r.to, r.to)}${td(a, a == null ? '–' : sg(a))}${td(r.to ? r.toStop / r.to : null, pc(r.toStop, r.to))}${td(r.no, r.no)}${td(b, b == null ? '–' : sg(b))}${td(r.no ? r.noStop / r.no : null, pc(r.noStop, r.no))}${td(a != null && b != null ? a - b : null, a != null && b != null ? `<strong>${sg(a - b)}</strong>` : '–')}</tr>`; }).join('')}</tbody></table></div>
<p class="muted small">League: after a timeout the next 3 minutes average ${(() => { let n = 0, v = 0, m = 0, w = 0; for (const r of TE.values()) { n += r.to; v += r.toNet; m += r.no; w += r.noNet; } return `${n ? sg(v / n) : '–'} (${n} runs); without one ${m ? sg(w / m) : '–'} (${m} runs)`; })()}. Small numbers per team: read the league line first.</p></section>
<section class="card" id="subs"><h2>Substitution impact (Hapoel)</h2>
<p class="ft-explain">Every one-for-one Hapoel change, and the margin in the 3 minutes after it, against our normal margin over 3 minutes (${sg(base3)}). By player: when he comes in, and when he goes out.</p>
<div class="split-2"><div><h3>Changes used 3+ times</h3><div class="scroll"><table class="rtab sortable"><thead><tr>${sortTh('In', false)}${sortTh('Out', false)}${sortTh('Times')}${sortTh('Next 3 min')}${sortTh('vs normal')}</tr></thead><tbody>${[...SUB.values()].filter((o) => o.n >= 3).sort((a, b) => b.net / b.n - a.net / a.n).map((o) => `<tr><td data-v="${esc(nm(o.inn))}">${esc(nm(o.inn))}</td><td data-v="${esc(nm(o.out))}">${esc(nm(o.out))}</td>${td(o.n, o.n)}${td(o.net / o.n, sg(o.net / o.n))}${td(o.net / o.n - base3, `<strong>${sg(o.net / o.n - base3)}</strong>`)}</tr>`).join('') || '<tr><td colspan="5" class="muted">Not enough repeated changes yet.</td></tr>'}</tbody></table></div></div>
<div><h3>By player</h3><div class="scroll"><table class="rtab sortable"><thead><tr>${sortTh('Player', false)}${sortTh('Comes in')}${sortTh('Next 3 min')}${sortTh('Goes out')}${sortTh('Next 3 min ')}</tr></thead><tbody>${[...SUBP.entries()].filter(([, z]) => z.in + z.out >= 6).sort((a, b) => (b[1].in ? b[1].inNet / b[1].in : -99) - (a[1].in ? a[1].inNet / a[1].in : -99)).map(([id, z]) => `<tr><td data-v="${esc(nm(id))}"><a href="${playerHref(id)}">${esc(nm(id))}</a></td>${td(z.in, z.in)}${td(z.in ? z.inNet / z.in : null, z.in ? sg(z.inNet / z.in) : '–')}${td(z.out, z.out)}${td(z.out ? z.outNet / z.out : null, z.out ? sg(z.outNet / z.out) : '–')}</tr>`).join('')}</tbody></table></div></div></div>
<p class="muted small">The 3 minutes after a change include whatever happens next (other changes, timeouts): a guide, not a verdict. Changes in the last 30 seconds of a game are left out.</p></section>
<section class="card" id="clips-export"><h2>Clips for video — download</h2><p>${CLIPS.length} Hapoel moments with game, quarter and clock: our after-timeout possessions, live-ball turnovers that became points for them, our late possessions in close games, and their runs (with or without our timeout). <button type="button" class="btn" id="clip-dl">Download CSV</button></p>
<script type="application/json" id="clip-data">${clipJson}</script>
<script>(() => { const b = document.getElementById('clip-dl'); b.onclick = () => { const rows = JSON.parse(document.getElementById('clip-data').textContent); const q = (v) => { const s = String(v ?? ''); return /[",\\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }; const csv = '\ufeff' + [['Category', 'Date', 'Game', 'Quarter', 'Clock', 'Our margin', 'Player', 'Result'], ...rows].map((r) => r.map(q).join(',')).join('\\n'); const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' })); a.download = 'hapoel-clips.csv'; document.body.appendChild(a); a.click(); a.remove(); }; })();</script></section>
<section class="card" id="late"><h2>Late in close games: who gets the ball and how it ends</h2>
<p class="ft-explain">Every possession that starts in the last 2 minutes of the 4th quarter or overtime with the score within 5 points: points per possession, how it ended (the first shot, free-throw trip or turnover) and who finished it — each team’s go-to players when it matters.</p>
<div class="scroll"><table class="rtab sortable"><thead><tr>${sortTh('Team', false)}${sortTh('Possessions')}${sortTh('PPP')}${sortTh('Allowed PPP')}${sortTh('Threes')}${sortTh('Free throws')}${sortTh('Turnovers')}${sortTh('Main option', false)}</tr></thead><tbody>${lateRows}</tbody></table></div>
<div class="split-2"><div><h3>Hapoel</h3>${lateTable(HAP_GAME_CODE)}</div>${nOpp ? `<div><h3>${esc(titleCase(TM(nOpp)?.name || nOpp))} (next opponent)</h3>${lateTable(nOpp)}</div>` : ''}</div></section>
<section class="card" id="eoq"><h2>End of quarters: the last 30 seconds and 2-for-1</h2>
<p class="ft-explain">Quarters 1–3. <strong>Last 30 s</strong> = points scored and allowed in the last 30 seconds of a quarter, per game. <strong>2-for-1 chances</strong> = possessions that start with 28–40 seconds left: a quick shot gives the team the last possession too. <strong>Got it</strong> = how often they did get the ball back before the buzzer; <strong>net</strong> = points for minus against from that moment to the end of the quarter.</p>
<div class="scroll"><table class="rtab sortable"><thead><tr>${sortTh('Team', false)}${sortTh('Last 30 s: scored / g')}${sortTh('Allowed / g')}${sortTh('Net / g')}${sortTh('2-for-1 chances')}${sortTh('Got it')}${sortTh('Net per chance')}${sortTh('Opponents got it', true, 'How often opponents got two possessions in the same situation against this team')}</tr></thead><tbody>${eqRows}</tbody></table></div></section>
<section class="card" id="up3"><h2>Up 3 in the last 10 seconds: foul or defend?</h2>
<p class="ft-explain">Every time a team led by 3 with the opponent holding the ball in the last 10 seconds of the 4th quarter or overtime. <strong>Fouled</strong> = it fouled before the opponent got a shot up. League this season: when fouling, the leading team went <strong>${wr(up3F)}</strong> (won–lost); when defending, <strong>${wr(up3D)}</strong>.</p>
<div class="scroll"><table class="rtab"><thead><tr><th>Game</th><th>Leading team</th><th>Its coach</th><th>Time left</th><th>Choice</th><th>Result for the leading team</th></tr></thead><tbody>${up3Rows || '<tr><td colspan="6" class="muted">No such situation yet.</td></tr>'}</tbody></table></div></section>
<section class="card" id="adjust"><h2>How coaches adjust</h2>
<p class="ft-explain"><strong>Trailing at halftime</strong>: how many times, and the 3rd-quarter margin that followed (what the halftime talk produced); compared with the 3rd quarter when leading. <strong>After a loss / after a win</strong>: average margin in the next game. <strong>New starting five</strong>: how often the coach changed the starters after a loss and after a win.</p>
<div class="scroll"><table class="rtab sortable"><thead><tr>${sortTh('Team', false)}${sortTh('Trailing at half')}${sortTh('Q3 when trailing')}${sortTh('Q3 when leading')}${sortTh('Next game after a loss')}${sortTh('After a win')}${sortTh('New starters after a loss')}${sortTh('After a win')}</tr></thead><tbody>${adjRows}</tbody></table></div></section></div>`, HOME,
      cover({ kicker: 'Coaching', title: 'Game management', lede: 'After-timeout offense and defense, who gets the ball late in close games, the end of quarters and 2-for-1, fouling up 3 at the end, and how every coach adjusts at halftime and after losses.' }));
    console.log(`✓ Game management: ${ATL.length} ATO possessions, ${UP3.length} up-3 situations`);
    return { ato: (c) => AT.get(c), adj: (c) => ADJ.get(c), eq: (c) => EQ.get(c), finTable, lateTable, late: (c) => LATE.get(c), closingFive, te: (c) => TE.get(c) };
  })();
  return { HB, T, habitFor: (code) => HB.get(code), clk, GM };
})();

// ---- League trends: how the league is changing round by round, with Hapoel on top ----
{
  const byR = new Map();
  for (const g of games) { const r = g.round; if (r == null) continue; if (!byR.has(r)) byR.set(r, []); byR.get(r).push(g); }
  const rounds = [...byR.keys()].sort((a, b) => a - b);
  if (rounds.length >= 4) {
    const poss = (t, o) => t.fga2 + t.fga3 - t.oreb + t.tov + 0.44 * t.fta;
    const MET = [
      ['pace', 'Pace', 'possessions per team per 40 min', (t, o, g) => poss(t, o)],
      ['ortg', 'Offensive rating', 'points per 100 possessions', (t, o, g, pts) => 100 * pts / Math.max(1, poss(t, o))],
      ['r3', '3-point rate', '% of shots that are threes', (t) => 100 * t.fga3 / Math.max(1, t.fga2 + t.fga3)],
      ['p3', '3P%', 'three-point accuracy', (t) => 100 * t.fgm3 / Math.max(1, t.fga3)],
      ['ftr', 'Free-throw rate', 'free throws per 100 shots', (t) => 100 * t.fta / Math.max(1, t.fga2 + t.fga3)],
      ['pf', 'Fouls', 'per team per game', (t) => t.pf],
      ['tov', 'Turnovers', 'per 100 possessions', (t, o) => 100 * t.tov / Math.max(1, poss(t, o))],
      ['oreb', 'Offensive rebound %', 'misses rebounded by the offense', (t, o) => 100 * t.oreb / Math.max(1, t.oreb + o.dreb)]
    ];
    const series = MET.map(([k, label, sub, f]) => {
      const lg = [], hap = [];
      for (const r of rounds) {
        let sum = 0, n = 0, h = null;
        for (const g of byR.get(r)) for (const [a, b] of [[g.home, g.away], [g.away, g.home]]) { const v = f(a.totals, b.totals, g, a.score); if (Number.isFinite(v)) { sum += v; n++; } if (a.code === HAP_GAME_CODE && Number.isFinite(v)) h = v; }
        lg.push(n ? sum / n : null); hap.push(h);
      }
      const third = Math.max(2, Math.floor(rounds.length / 3));
      const avg = (a) => { const v = a.filter((x) => x != null); return v.length ? v.reduce((x, y) => x + y, 0) / v.length : null; };
      return { k, label, sub, lg, hap, first: avg(lg.slice(0, third)), last: avg(lg.slice(-third)), hapAvg: avg(hap), lgAvg: avg(lg), third };
    });
    const chart = (s) => {
      const W = 520, H = 200, P = 30, vals = [...s.lg, ...s.hap].filter((v) => v != null); const lo = Math.min(...vals), hi = Math.max(...vals), pad = (hi - lo) * 0.1 || 1;
      const X = (i) => P + (W - P - 10) * i / Math.max(1, rounds.length - 1), Y = (v) => 10 + (H - 40) * (1 - (v - lo + pad) / (hi - lo + 2 * pad));
      const line = s.lg.map((v, i) => (v == null ? null : `${X(i).toFixed(1)},${Y(v).toFixed(1)}`)).filter(Boolean).join(' ');
      return `<svg viewBox="0 0 ${W} ${H}" class="lt-svg" role="img" aria-label="${esc(s.label)} by round"><polyline points="${line}" fill="none" stroke="#1f4e8c" stroke-width="2.5"/>${s.hap.map((v, i) => (v == null ? '' : `<circle cx="${X(i).toFixed(1)}" cy="${Y(v).toFixed(1)}" r="4.5" fill="#c8102e"/>`)).join('')}
${rounds.map((r, i) => (i % Math.ceil(rounds.length / 8) === 0 || i === rounds.length - 1 ? `<text x="${X(i).toFixed(1)}" y="${H - 8}" text-anchor="middle" font-size="12" fill="#888">R${r}</text>` : '')).join('')}<text x="4" y="${(Y(hi) + 4).toFixed(1)}" font-size="11" fill="#888">${hi.toFixed(1)}</text><text x="4" y="${(Y(lo) + 4).toFixed(1)}" font-size="11" fill="#888">${lo.toFixed(1)}</text></svg>`;
    };
    const cards = series.map((s) => { const d = s.last - s.first; return `<article class="pcard lt-card"><header><strong>${esc(s.label)}</strong><span class="muted small">${esc(s.sub)}</span></header>${chart(s)}<p class="small">League: <strong>${s.first.toFixed(1)}</strong> in the first ${s.third} rounds → <strong>${s.last.toFixed(1)}</strong> in the last ${s.third} <span class="${Math.abs(d) < 0.05 * Math.abs(s.first) ? 'muted' : ''}">(${d > 0 ? '+' : ''}${d.toFixed(1)})</span>${HAP_GAME_CODE && s.hapAvg != null ? ` · Hapoel ${s.hapAvg.toFixed(1)} (league ${s.lgAvg.toFixed(1)})` : ''}</p></article>`; }).join('');
    writePage('league-trends.html', 'League trends', `<p class="muted"><span style="color:#1f4e8c;font-weight:700">Blue line</span> = league average in each round. ${HAP_GAME_CODE ? '<span style="color:#c8102e;font-weight:700">Red dots</span> = Hapoel in that round.' : ''}</p><div class="pcards lt-grid">${cards}</div>`, HOME,
      cover({ kicker: 'League', title: 'League trends', lede: 'How the league is changing during the season — pace, scoring, threes, free throws, fouls, turnovers and rebounding — round by round, and where Hapoel stands.' }));
  }
}
// ---- Fast breaks and points off turnovers: league rankings (every league with shot data / play-by-play) ----
{
  const TOCHK = { n: 0, games: 0 };
  const R = new Map(teams.map((t) => [t.code, { code: t.code, name: titleCase(t.name), tv: t.tv, gFb: 0, fb: 0, fbA: 0, gTo: 0, live: 0, liveA: 0, dead: 0, deadA: 0 }]));
  for (const g of games) {
    const H = g.home, A = g.away, h = R.get(H.code), a = R.get(A.code); if (!h || !a) continue;
    const fh = fbPoints(g, H.code), fa = fbPoints(g, A.code);
    if (fh != null && fa != null) { h.gFb++; a.gFb++; h.fb += fh; h.fbA += fa; a.fb += fa; a.fbA += fh; }
    const raw = rawPbp.get(g.gameCode); const ts = raw ? toSplit(playLog(g, raw).plays) : null; const tsOk = ts && toSplit(playLog(g, raw).plays, g);
    if (ts) { TOCHK.games += 2; if (ts.A.nLive + ts.A.nDead === H.totals.tov) TOCHK.n++; if (ts.H.nLive + ts.H.nDead === A.totals.tov) TOCHK.n++; }
    if (tsOk) { h.gTo++; a.gTo++; h.live += ts.H.live; h.liveA += ts.A.live; h.dead += ts.H.dead; h.deadA += ts.A.dead; a.live += ts.A.live; a.liveA += ts.H.live; a.dead += ts.A.dead; a.deadA += ts.H.dead; }
  }
  console.log(`Turnover split check: ${TOCHK.n} of ${TOCHK.games} team-games have every box-score turnover matched`);
  const list = [...R.values()].filter((r) => r.gFb || r.gTo);
  if (list.some((r) => r.gFb)) {
    const pg = (r, k, gk) => (r[gk] ? r[k] / r[gk] : null);
    const COLS = [['fb', 'gFb', true], ['fbA', 'gFb', false], ['live', 'gTo', true], ['liveA', 'gTo', false], ['dead', 'gTo', true], ['deadA', 'gTo', false]];
    const rank = {}; for (const [k, gk, hi] of COLS) { const v = list.filter((r) => r[gk]).map((r) => [r.code, pg(r, k, gk)]).sort((x, y) => (hi ? y[1] - x[1] : x[1] - y[1])); rank[k] = new Map(v.map(([c], i) => [c, i + 1])); }
    const N = list.length;
    const cell = (r, k, gk) => { const v = pg(r, k, gk); if (v == null) return `<td class="num" data-v="-999">–</td><td></td>`; const rk = rank[k].get(r.code); return `<td class="num" data-v="${v.toFixed(2)}"><strong>${v.toFixed(1)}</strong></td><td class="num small ${rk <= 3 ? 'pos' : rk > N - 3 ? 'neg' : 'muted'}" data-v="${rk}">${rk}</td>`; };
    const sorted = list.slice().sort((x, y) => (pg(y, 'fb', 'gFb') ?? -1) - (pg(x, 'fb', 'gFb') ?? -1));
    const hap = HAP_GAME_CODE && R.get(HAP_GAME_CODE);
    const tile = (l, k, gk) => { const v = pg(hap, k, gk); return v == null ? '' : `<div class="tile"><span class="label">${l}</span><span class="big">${v.toFixed(1)}</span><span class="sub">${ord(rank[k].get(hap.code))} of ${N} · league avg ${(list.filter((r) => r[gk]).reduce((a, r) => a + pg(r, k, gk), 0) / list.filter((r) => r[gk]).length).toFixed(1)}</span></div>`; };
    writePage('fastbreak.html', 'Fast breaks & turnovers', `${hap ? `<div class="tiles">${tile('Hapoel fast-break points', 'fb', 'gFb')}${tile('Fast-break points allowed', 'fbA', 'gFb')}${tile('Points off live-ball turnovers', 'live', 'gTo')}${tile('Allowed off our live-ball turnovers', 'liveA', 'gTo')}</div>` : ''}
<section class="card"><h2>Rankings, per game</h2><div class="scroll"><table class="rtab sortable"><thead><tr>${sortTh('Team', false)}${sortTh('Fast-break pts', true)}${sortTh('Rank', true)}${sortTh('Allowed', true)}${sortTh('Rank', true)}${sortTh('Off live-ball TO', true)}${sortTh('Rank', true)}${sortTh('Allowed', true)}${sortTh('Rank', true)}${sortTh('Off dead-ball TO', true)}${sortTh('Rank', true)}${sortTh('Allowed', true)}${sortTh('Rank', true)}</tr></thead><tbody>
${sorted.map((r) => `<tr${r.code === HAP_GAME_CODE ? ' class="hap-row"' : ''}><td data-v="${esc(r.name)}"><a href="${teamHref(r.code)}">${badge(r.code, r.tv)} ${esc(r.name)}</a></td>${COLS.map(([k, gk]) => cell(r, k, gk)).join('')}</tr>`).join('')}
</tbody></table></div>
<p class="muted small">Rank 1 = most points scored / fewest allowed (green = top 3, red = bottom 3). Fast-break points: made shots flagged as fast break in the league’s official shot data (${list.reduce((a, r) => Math.max(a, r.gFb), 0)} games per team at most; games whose shot data doesn’t match the box score are left out). Points off turnovers: points on the one possession after the other team’s turnover, from the play-by-play of the ${list.reduce((a, r) => Math.max(a, r.gTo), 0)} games per team (at most) whose turnovers all match the box score — live ball = stolen; dead ball = out of bounds, offensive foul / charge, travel, shot clock and other stoppages. “Allowed” = what opponents scored.</p></section>`, HOME,
      `<section class="cover"><div class="wrap"><div><div class="kicker">${esc(cfg.LEAGUE === 'il' ? 'Winner League' : 'EuroLeague')}</div><h1>Fast breaks &amp; turnovers</h1><p class="lede">Fast-break points scored and allowed, and points off live-ball and dead-ball turnovers, with every team’s rank.</p></div></div></section>`);
    console.log(`✓ Fast breaks & turnovers ranking: ${list.length} teams`);
  }
}
// ---- Impact ratings: adjusted plus-minus, RAPM, offensive / defensive RAPM, points per possession (players and teams) ----
if (IMPACT && IMPACT_OD && (LEAGUE === 'el' || LEAGUE === 'il')) {
  const sgn = (v) => (v == null || !Number.isFinite(v) ? '–' : Math.abs(v) < 0.05 ? '0.0' : (v > 0 ? '+' : '−') + Math.abs(v).toFixed(1));
  const f2 = (v) => (v == null || !Number.isFinite(v) ? '–' : v.toFixed(2));
  const dv = (v) => (v == null || !Number.isFinite(v) ? -999 : v.toFixed(3));
  // win probability added: the change in the team's chance of winning on every scoring play (same model as the game pages)
  const WPA = new Map(), wB = (id, k, v) => { const o = WPA.get(id) || { on: 0, own: 0, ast: 0 }; o[k] += v; WPA.set(id, o); };
  const Phi = (z) => { const t = 1 / (1 + 0.2316419 * Math.abs(z)), d = 0.3989423 * Math.exp(-z * z / 2); const pr = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))); return z > 0 ? 1 - pr : pr; };
  for (const e of pbpOk) {
    const raw = rawPbp.get(e.game.gameCode); if (!raw) continue;
    const plays = playLog(e.game, raw).plays, end = Math.max(2400, ...plays.map((p) => p[7]));
    const wp = (m, t) => { const left = Math.max(0, Math.min(2400, 2400 - t) + (t > 2400 ? Math.max(0, end - t) : 0)), f = left / 2400; if (f <= 0.0005) return m > 0 ? 1 : m < 0 ? 0 : 0.5; return Phi((m + 2.5 * f) / (12 * Math.sqrt(f))); };
    let prev = wp(0, 0);
    plays.forEach((p, i) => {
      const pts = p[4] === '2FGM' ? 2 : p[4] === '3FGM' ? 3 : p[4] === 'FTM' ? 1 : 0; if (!pts) return;
      const v = wp(p[5] - p[6], p[7]), dH = v - prev; prev = v;
      const oc = onCourtAt(e.periodStints, p[7] - 0.01);
      for (const id of oc.home || []) wB(id, 'on', dH); for (const id of oc.away || []) wB(id, 'on', -dH);
      const mine = p[2] === 'H' ? dH : -dH; if (p[3]) wB(p[3], 'own', mine);
      if (pts > 1) for (let j = i + 1; j < Math.min(plays.length, i + 4); j++) { const q = plays[j]; if (q[4] === 'AS' && q[2] === p[2] && Math.abs(q[7] - p[7]) <= 2) { if (q[3]) wB(q[3], 'ast', mine); break; } }
    });
  }
  const rows = players.filter((p) => PBP.onoff.get(p.id)?.on.poss >= 50).map((p) => {
    const o = PBP.onoff.get(p.id), offP = o.teamTot.poss - o.on.poss;
    const onO = o.on.pf / o.on.poss, onD = o.on.pa / o.on.poss, offO = offP > 0 ? (o.teamTot.pf - o.on.pf) / offP : null, offD = offP > 0 ? (o.teamTot.pa - o.on.pa) / offP : null;
    const t = p.totals, plays = t.fga2 + t.fga3 + 0.44 * t.fta + t.tov;
    return { p, poss: o.on.poss, min: o.on.secs / 60, onO, onD, onoff: offO == null ? null : 100 * ((onO - onD) - (offO - offD)), apm: APM.values.get(p.id) ?? null, rapm: IMPACT.values.get(p.id) ?? null, o: IMPACT_OD.o.get(p.id) ?? null, d: IMPACT_OD.d.get(p.id) ?? null, ppp: plays ? t.pts / plays : null, plays, wpa: WPA.get(p.id) || { on: 0, own: 0, ast: 0 } };
  });
  const tOpts = teams.slice().sort((a, b) => titleCase(a.name).localeCompare(titleCase(b.name))).map((t) => `<option value="${esc(t.code)}"${t.code === HAP_GAME_CODE ? ' selected' : ''}>${esc(titleCase(t.name))}</option>`).join('');
  const pRows = rows.sort((a, b) => (b.rapm ?? -99) - (a.rapm ?? -99)).map((r) => `<tr data-team="${esc(r.p.team)}" data-poss="${Math.round(r.poss)}"${r.p.team === HAP_GAME_CODE ? ' class="hap-row"' : ''}><td data-v="${esc(r.p.name)}"><a href="${playerHref(r.p.id)}">${esc(r.p.name)}</a></td><td data-v="${esc(r.p.tv)}">${esc(r.p.tv)}</td><td class="num" data-v="${r.p.gp}">${r.p.gp}</td><td class="num" data-v="${Math.round(r.poss)}">${Math.round(r.poss)}</td>
<td class="num" data-v="${dv(r.ppp)}" title="${Math.round(r.plays)} plays">${f2(r.ppp)}</td><td class="num" data-v="${dv(r.onO)}">${f2(r.onO)}</td><td class="num" data-v="${dv(r.onD)}">${f2(r.onD)}</td><td class="num" data-v="${dv(r.onoff)}">${sgn(r.onoff)}</td>
<td class="num" data-v="${dv(r.apm)}">${sgn(r.apm)}</td><td class="num" data-v="${dv(r.rapm)}"><strong>${sgn(r.rapm)}</strong></td><td class="num ${r.o > 0.5 ? 'pos' : r.o < -0.5 ? 'neg' : ''}" data-v="${dv(r.o)}">${sgn(r.o)}</td><td class="num ${r.d > 0.5 ? 'pos' : r.d < -0.5 ? 'neg' : ''}" data-v="${dv(r.d)}">${sgn(r.d)}</td><td class="num" data-v="${dv(r.wpa.on)}"><strong>${(r.wpa.on >= 0 ? '+' : '−') + Math.abs(r.wpa.on).toFixed(2)}</strong></td></tr>`).join('');
  // teams: points per possession, overall and by how the possession started
  const TP = new Map(teams.map((t) => [t.code, { t, o: {}, d: {}, P: 0, pts: 0, oP: 0, opts: 0 }]));
  const KS = [['made', 'After their made basket'], ['dreb', 'After a defensive rebound'], ['steal', 'After a steal'], ['dead', 'After a dead ball']];
  for (const e of pbpOk) {
    const raw = rawPbp.get(e.game.gameCode); if (!raw) continue;
    for (const ps of possessions(playLog(e.game, raw).plays)) {
      const k = ps.start === 'offfoul' ? 'dead' : ps.start; const me = ps.team === 'H' ? e.game.home.code : e.game.away.code, op = ps.team === 'H' ? e.game.away.code : e.game.home.code;
      const a = TP.get(me), b = TP.get(op); if (!a || !b) continue;
      a.P++; a.pts += ps.pts; b.oP++; b.opts += ps.pts;
      if (KS.some(([x]) => x === k)) { (a.o[k] ||= { n: 0, pts: 0 }); a.o[k].n++; a.o[k].pts += ps.pts; (b.d[k] ||= { n: 0, pts: 0 }); b.d[k].n++; b.d[k].pts += ps.pts; }
    }
  }
  const TL = [...TP.values()].filter((x) => x.P);
  const rk = (f, hi) => { const v = TL.map((x) => [x.t.code, f(x)]).sort((a, b) => (hi ? b[1] - a[1] : a[1] - b[1])); return (c) => 1 + v.findIndex(([x]) => x === c); };
  const ppp = (x) => x.pts / x.P, oppp = (x) => x.opts / x.oP, rP = rk(ppp, true), rO = rk(oppp, false), rN = rk((x) => ppp(x) - oppp(x), true);
  const cellK = (o, k) => (o[k]?.n ? `<td class="num" data-v="${(o[k].pts / o[k].n).toFixed(3)}">${(o[k].pts / o[k].n).toFixed(2)}</td>` : '<td class="num">–</td>');
  const tRows = TL.sort((a, b) => ppp(b) - oppp(b) - (ppp(a) - oppp(a))).map((x) => `<tr${x.t.code === HAP_GAME_CODE ? ' class="hap-row"' : ''}><td data-v="${esc(titleCase(x.t.name))}"><a href="${teamHref(x.t.code)}">${badge(x.t.code, x.t.tv)} ${esc(titleCase(x.t.name))}</a></td>
<td class="num" data-v="${ppp(x).toFixed(3)}"><strong>${ppp(x).toFixed(2)}</strong> <small class="muted">${ord(rP(x.t.code))}</small></td><td class="num" data-v="${oppp(x).toFixed(3)}"><strong>${oppp(x).toFixed(2)}</strong> <small class="muted">${ord(rO(x.t.code))}</small></td><td class="num" data-v="${(ppp(x) - oppp(x)).toFixed(3)}">${sgn(100 * (ppp(x) - oppp(x)))} <small class="muted">${ord(rN(x.t.code))}</small></td>
${KS.map(([k]) => cellK(x.o, k)).join('')}${KS.map(([k]) => cellK(x.d, k)).join('')}</tr>`).join('');
  writePage('impact.html', 'Impact ratings', `<section class="card" id="players-impact"><h2>Players: adjusted plus-minus, RAPM, offensive and defensive impact</h2>
<p class="ft-explain"><strong>On/off</strong> = the team’s net points per 100 possessions with him on the court minus with him on the bench. <strong>APM</strong> (adjusted plus-minus) = the same idea, adjusted for every teammate and opponent on the court with him — a regression over every stint, with almost no shrinkage, so after a few games it swings a lot. <strong>RAPM</strong> = regularised APM: the same regression pulled towards zero until there is enough evidence — the most reliable single impact number. <strong>Offensive / defensive impact</strong> (O-RAPM / D-RAPM) = RAPM split into points per 100 he adds to his team’s offense and takes away from the opponent’s (positive = good on both). <strong>PPP</strong> = points per possession: his own (points per play he finishes: shot, free-throw trip or turnover), and his team’s offense and defense while he is on the court. <strong>Clutch value — WPA</strong> (win probability added) = how much the team’s chance of winning went up or down on every basket while he was on the court, summed over the season and counted in wins (+1.00 = one whole win); a basket in a tied game in the last minute is worth far more than one in a blowout.</p>
<div class="filters"><label>Team <select id="imp-team"><option value="">All teams</option>${tOpts}</select></label> <label>Possessions on court <select id="imp-poss"><option value="50">50+</option><option value="300" selected>300+</option><option value="600">600+</option></select></label></div>
<div class="scroll"><table class="rtab sortable" id="imp-table"><thead><tr>${sortTh('Player', false)}${sortTh('Team', false)}${sortTh('GP')}${sortTh('Poss', true, 'Possessions on the court')}${sortTh('Own PPP', true, 'Points per play he finishes (FGA + 0.44×FTA + TOV)')}${sortTh('Team PPP on', true, 'Team points per possession with him on the court')}${sortTh('Opp PPP on', true, 'Opponent points per possession with him on the court')}${sortTh('On/off', true, 'Net per 100 on minus off')}${sortTh('APM', true, 'Adjusted plus-minus per 100 possessions')}${sortTh('RAPM', true, 'Regularised adjusted plus-minus per 100 possessions')}${sortTh('Off. impact', true, 'O-RAPM: points per 100 added on offense')}${sortTh('Def. impact', true, 'D-RAPM: points per 100 taken away on defense')}${sortTh('WPA on court', true, 'Win probability added while he was on the court, in wins')}</tr></thead><tbody>${pRows}</tbody></table></div>
<p class="muted small">From the ${pbpOk.length} games whose play-by-play matches the box score exactly. Offensive + defensive impact add up to RAPM (within 1.5 for every player). Players with fewer than ${150} possessions share one “low minutes” slot in the models. Home court is worth ${sgn(IMPACT.homeEdge)} per 100 possessions in this season’s data.</p></section>
<section class="card" id="teams-ppp"><h2>Teams: points per possession</h2>
<div class="scroll"><table class="rtab sortable"><thead><tr>${sortTh('Team', false)}${sortTh('PPP')}${sortTh('Opp PPP')}${sortTh('Net / 100')}${KS.map(([k, l]) => sortTh('Off · ' + { made: 'made', dreb: 'reb', steal: 'steal', dead: 'dead' }[k], true, 'Our PPP: ' + l)).join('')}${KS.map(([k, l]) => sortTh('Def · ' + { made: 'made', dreb: 'reb', steal: 'steal', dead: 'dead' }[k], true, 'Opponent PPP: ' + l)).join('')}</tr></thead><tbody>${tRows}</tbody></table></div>
<p class="muted small">Every possession counted one by one from the play-by-play (they add up to the final score in every game). Small numbers = league rank. Off · made / reb / steal / dead = the team’s PPP after the opponent scored (attacking a set defense), after a defensive rebound, after a steal, after a dead ball; Def · = what opponents score in the same situations.</p></section>
<script>(() => { const t = document.getElementById('imp-team'), p = document.getElementById('imp-poss'); const f = () => document.querySelectorAll('#imp-table tbody tr').forEach((r) => { r.hidden = (t.value && r.dataset.team !== t.value) || Number(r.dataset.poss) < Number(p.value); }); t.onchange = f; p.onchange = f; f(); })();</script>`, HOME,
    cover({ kicker: esc(roundLine), title: 'Impact ratings', lede: 'Adjusted plus-minus, RAPM, offensive and defensive impact for every player, and points per possession for players and teams.' }));
  console.log(`✓ Impact ratings: ${rows.length} players, ${TL.length} teams`);
}
// ---- Advanced metrics: PER, win shares, box plus-minus, VORP, net points, kills, shooting fouls, strength of schedule, shot zones ----
{
  const sgn = (v) => (v == null || !Number.isFinite(v) ? '–' : Math.abs(v) < 0.05 ? '0.0' : (v > 0 ? '+' : '−') + Math.abs(v).toFixed(1));
  const fx = (v, d = 1) => (v == null || !Number.isFinite(v) ? '–' : v.toFixed(d));
  const dv = (v) => (v == null || !Number.isFinite(v) ? -999 : Number(v).toFixed(3));
  const TM = new Map(teams.map((t) => [t.code, t]));
  // league totals
  const LG = { tot: {}, poss: 0, min: 0, gp: 0 };
  for (const t of teams) { for (const [k, v] of Object.entries(t.raw.tot)) LG.tot[k] = (LG.tot[k] || 0) + v; LG.poss += t.raw.poss; LG.min += t.raw.min; LG.gp += t.gp; }
  const L = LG.tot, lgFG = L.fgm2 + L.fgm3, lgFGA = L.fga2 + L.fga3, lgTRB = L.oreb + L.dreb;
  const lgPace = 40 * LG.poss / (LG.min / 5), lgPPP = L.pts / LG.poss, lgPPG = L.pts / LG.gp;
  const tPace = (t) => 40 * t.raw.poss / (t.raw.min / 5);
  // ---------- PER (Hollinger), adjusted to league average 15 ----------
  const factor = 2 / 3 - (0.5 * (L.ast / lgFG)) / (2 * (lgFG / L.ftm)), VOP = L.pts / (lgFGA - L.oreb + L.tov + 0.44 * L.fta), DRBp = (lgTRB - L.oreb) / lgTRB;
  const M = new Map();
  for (const p of players) {
    const t = TM.get(p.team); if (!t || !(p.totalMin > 0)) continue;
    const s = p.totals, T = t.raw.tot, O = t.raw.opp, MP = p.totalMin, TmMP = t.raw.min;
    const FG = s.fgm2 + s.fgm3, FGA = s.fga2 + s.fga3, TRB = s.oreb + s.dreb, tFG = T.fgm2 + T.fgm3, tFGA = T.fga2 + T.fga3;
    const uPER = (1 / MP) * (s.fgm3 + (2 / 3) * s.ast + (2 - factor * (T.ast / tFG)) * FG + s.ftm * 0.5 * (1 + (1 - T.ast / tFG) + (2 / 3) * (T.ast / tFG)) - VOP * s.tov - VOP * DRBp * (FGA - FG)
      - VOP * 0.44 * (0.44 + 0.56 * DRBp) * (s.fta - s.ftm) + VOP * (1 - DRBp) * (TRB - s.oreb) + VOP * DRBp * s.oreb + VOP * s.stl + VOP * DRBp * s.blk - s.pf * ((L.ftm / L.pf) - 0.44 * (L.fta / L.pf) * VOP));
    const aPER = (lgPace / tPace(t)) * uPER;
    // ---------- win shares (Dean Oliver points produced / individual defensive rating, as Basketball-Reference) ----------
    const r = { p, t, MP, aPER };
    const PTS = s.pts, FTM = s.ftm, FTA = s.fta, AST = s.ast, ORB = s.oreb;
    const TmFTM = T.ftm, TmFTA = T.fta, TmPTS = t.raw.pf, TmORB = T.oreb, TmAST = T.ast, Tm3 = T.fgm3;
    const qAST = (MP / (TmMP / 5)) * (1.14 * ((TmAST - AST) / tFG)) + ((((TmAST / TmMP) * MP * 5 - AST) / ((tFG / TmMP) * MP * 5 - FG)) * (1 - MP / (TmMP / 5)));
    const FG_Part = FGA ? FG * (1 - 0.5 * ((PTS - FTM) / (2 * FGA)) * qAST) : 0;
    const AST_Part = 0.5 * (((TmPTS - TmFTM) - (PTS - FTM)) / (2 * (tFGA - FGA))) * AST;
    const FT_Part = FTA ? (1 - (1 - FTM / FTA) ** 2) * 0.4 * FTA : 0;
    const TmScPoss = tFG + (1 - (1 - TmFTM / TmFTA) ** 2) * TmFTA * 0.4;
    const TmORBp = TmORB / (TmORB + O.dreb), TmPlayp = TmScPoss / (tFGA + TmFTA * 0.4 + T.tov);
    const TmORBWgt = ((1 - TmORBp) * TmPlayp) / ((1 - TmORBp) * TmPlayp + TmORBp * (1 - TmPlayp));
    const ORB_Part = ORB * TmORBWgt * TmPlayp;
    const ScPoss = (FG_Part + AST_Part + FT_Part) * (1 - (TmORB / TmScPoss) * TmORBWgt * TmPlayp) + ORB_Part;
    const FGxPoss = (FGA - FG) * (1 - 1.07 * TmORBp), FTxPoss = FTA ? ((1 - FTM / FTA) ** 2) * 0.4 * FTA : 0;
    const TotPoss = ScPoss + FGxPoss + FTxPoss + s.tov;
    const PProdFG = FGA ? 2 * (FG + 0.5 * s.fgm3) * (1 - 0.5 * ((PTS - FTM) / (2 * FGA)) * qAST) : 0;
    const PProdAST = 2 * ((tFG - FG + 0.5 * (Tm3 - s.fgm3)) / (tFG - FG)) * 0.5 * (((TmPTS - TmFTM) - (PTS - FTM)) / (2 * (tFGA - FGA))) * AST;
    const PProdORB = ORB * TmORBWgt * TmPlayp * (TmPTS / (tFG + (1 - (1 - TmFTM / TmFTA) ** 2) * 0.4 * TmFTA));
    const PProd = (PProdFG + PProdAST + FTM) * (1 - (TmORB / TmScPoss) * TmORBWgt * TmPlayp) + PProdORB;
    const mppw = 0.32 * lgPPG * (tPace(t) / lgPace);
    r.ows = (PProd - 0.92 * lgPPP * TotPoss) / mppw;
    const oFG = O.fgm2 + O.fgm3, oFGA = O.fga2 + O.fga3;
    const DORp = O.oreb / (O.oreb + T.dreb), DFGp = oFG / oFGA, FMwt = (DFGp * (1 - DORp)) / (DFGp * (1 - DORp) + (1 - DFGp) * DORp);
    const Stops1 = s.stl + s.blk * FMwt * (1 - 1.07 * DORp) + s.dreb * (1 - FMwt);
    const Stops2 = (((oFGA - oFG - T.blk) / TmMP) * FMwt * (1 - 1.07 * DORp) + ((O.tov - T.stl) / TmMP)) * MP + (s.pf / T.pf) * 0.4 * O.fta * (1 - O.ftm / O.fta) ** 2;
    const StopP = ((Stops1 + Stops2) * TmMP) / (t.raw.poss * MP);
    const TmDRtg = 100 * t.raw.pa / t.raw.poss, DPtsSc = t.raw.pa / (oFG + (1 - (1 - O.ftm / O.fta) ** 2) * O.fta * 0.4);
    r.drtgI = TmDRtg + 0.2 * (100 * DPtsSc * (1 - StopP) - TmDRtg);
    r.dws = ((MP / TmMP) * t.raw.poss * (1.08 * lgPPP - r.drtgI / 100)) / mppw;
    r.ws = r.ows + r.dws; r.ws40 = 40 * r.ws / MP; r.ortgI = TotPoss ? 100 * PProd / TotPoss : null; r.pprod = PProd; r.totPoss = TotPoss;
    r.possEst = (MP / (TmMP / 5)) * t.raw.poss;
    M.set(p.id, r);
  }
  const lgA = [...M.values()].reduce((a, r) => a + r.aPER * r.MP, 0) / [...M.values()].reduce((a, r) => a + r.MP, 0);
  for (const r of M.values()) r.per = r.aPER * 15 / lgA;
  const wsCheck = teams.map((t) => { const s = [...M.values()].filter((r) => r.t === t).reduce((a, r) => a + r.ws, 0); return Math.abs(s - t.w); });
  console.log(`Win shares: team totals within ${Math.max(...wsCheck).toFixed(1)} wins of the real record (mean ${(wsCheck.reduce((a, b) => a + b, 0) / wsCheck.length).toFixed(1)})`);

  // ---------- box plus-minus: offense = points produced above average (Oliver) per 100 team possessions on the court;
  //            defense = individual defensive rating vs average, shared among the five; then the team adjustment ----------
  const lgO = 100 * lgPPP;
  for (const r of M.values()) { r.obpmRaw = r.possEst > 0 ? 100 * (r.pprod - lgPPP * r.totPoss) / r.possEst : 0; r.dbpmRaw = (lgO - r.drtgI) / 5; }
  for (const t of teams) {
    const R = [...M.values()].filter((r) => r.t === t); if (!R.length) continue;
    const sh = (r) => r.MP / (t.raw.min / 5), tO = 100 * t.raw.pf / t.raw.poss - lgO, tD = lgO - 100 * t.raw.pa / t.raw.poss;
    const cO = (tO - R.reduce((a, r) => a + sh(r) * r.obpmRaw, 0)) / 5, cD = (tD - R.reduce((a, r) => a + sh(r) * r.dbpmRaw, 0)) / 5;
    const seasonG = Math.max(t.gp, t.gp + upcoming.filter((x) => x.h.code === t.code || x.a.code === t.code).length);
    for (const r of R) { r.obpm = r.obpmRaw + cO; r.dbpm = r.dbpmRaw + cD; r.bpm = r.obpm + r.dbpm; r.vorp = (r.bpm + 2) * sh(r) * (t.gp / seasonG); }
  }
  const bpmNote = 'Box plus-minus on HTA LAB: offense = points he produces above what an average player would on the same possessions (Dean Oliver’s points produced), per 100 team possessions on the court; defense = his individual defensive rating against the league average, shared among the five on the court; both then adjusted so every team’s players add up to its real offensive and defensive rating. VORP = (BPM + 2.0) × his share of the team’s minutes × the share of the season played.';
  // ---------- from the play-by-play: net points, kills, shooting fouls ----------
  const NP = new Map(), KILL = new Map(), SF = new Map(), PSF = new Map();
  const bump = (m, k, f, v = 1) => { const o = m.get(k) || {}; o[f] = (o[f] || 0) + v; m.set(k, o); };
  let pbpGames = 0;
  if (pbpOk.length) for (const e of pbpOk) {
    const raw = rawPbp.get(e.game.gameCode); if (!raw) continue; pbpGames++;
    const g = e.game, plays = playLog(g, raw).plays, codeOf = (sd) => (sd === 'H' ? g.home.code : g.away.code);
    for (const sd of ['H', 'A']) bump(NP, codeOf(sd) + ':games', 'n');
    // net points: + own points + points of baskets he assisted − opponent points right after his turnovers − opponent free-throw points from his fouls
    for (let i = 0; i < plays.length; i++) {
      const p = plays[i], [, , sd, pid, type, , , t] = p; if (!pid || (sd !== 'H' && sd !== 'A')) continue;
      if (type === '2FGM' || type === '3FGM' || type === 'FTM') bump(NP, pid, 'own', type === 'FTM' ? 1 : type === '3FGM' ? 3 : 2);
      if (type === 'AS') for (let j = i - 1; j >= Math.max(0, i - 3); j--) { const q = plays[j]; if (q[2] === sd && (q[4] === '2FGM' || q[4] === '3FGM') && Math.abs(q[7] - t) <= 2) { bump(NP, pid, 'ast', q[4] === '3FGM' ? 3 : 2); break; } }
      if (/^(CM|CMU|CMD)/.test(type) && !/^CMT/.test(type)) {
        let ftp = 0, fta = 0, shooter = null; for (let j = i + 1; j < plays.length && j <= i + 8; j++) { const q = plays[j]; if (Math.abs(q[7] - t) > 1.5) break; if (q[2] === sd && /^(CM|OF)/.test(q[4])) break; if (q[2] !== sd && (q[4] === 'FTM' || q[4] === 'FTA')) { shooter ||= q[3]; fta++; if (q[4] === 'FTM') ftp++; } }
        bump(NP, pid, 'foul', ftp);
        // shooting foul? 3 free throws, or an and-one (made basket at the same moment), or free throws while the team was not yet in the penalty
        const per = p[0], qs = per <= 4 ? (per - 1) * 600 : 2400 + (per - 5) * 300;
        const before = plays.slice(0, i).filter((q) => q[2] === sd && /^(CM|OF|CMU|CMD)/.test(q[4]) && !/^CMT/.test(q[4]) && q[7] >= (per >= 4 ? 1800 : qs)).length;
        const andShot = fta === 1 ? plays.slice(Math.max(0, i - 4), i + 4).find((q) => q[2] !== sd && (q[4] === '2FGM' || q[4] === '3FGM') && Math.abs(q[7] - t) <= 1) : null, andOne = !!andShot;
        const drawn = plays.slice(Math.max(0, i - 2), i + 3).find((q) => q[2] !== sd && q[4] === 'RV');
        let kind = null; // 'S' shooting, 'N' not, null unknown
        if (/^CMU|^CMD/.test(type)) kind = 'N';
        else if (fta === 3 || andOne) kind = 'S';
        else if (before < 4) kind = fta >= 2 ? 'S' : 'N';
        else if (fta === 0) kind = 'N';
        // fouls on three-point shots (3 free throws, or a made three + 1) and and-ones (made basket + 1 free throw)
        if (/^CM(?![UTD])/.test(type)) {
          const od = codeOf(sd === 'H' ? 'A' : 'H'), dr = andShot ? andShot[3] : shooter;
          const f3 = fta === 3 || (andShot && andShot[4] === '3FGM');
          if (f3) { bump(PSF, pid, 'c3'); bump(SF, codeOf(sd), 'c3'); bump(SF, od, 'd3'); if (dr) bump(PSF, dr, 'd3'); if (fta === 3) { bump(PSF, dr || '_', 'd3pts', ftp); bump(SF, od, 'd3pts', ftp); } }
          if (andOne) { bump(PSF, pid, 'cA'); bump(SF, codeOf(sd), 'cA'); bump(SF, od, 'dA'); if (dr) { bump(PSF, dr, 'dA'); bump(PSF, dr, 'dAm', ftp); } bump(SF, od, 'dAm', ftp); if (andShot[4] === '3FGM') { bump(PSF, pid, 'c4'); bump(SF, od, 'd4'); if (dr) bump(PSF, dr, 'd4'); if (ftp) { bump(SF, od, 'd4m'); if (dr) bump(PSF, dr, 'd4m'); } } }
        }
        if (kind) { bump(PSF, pid, 'c' + kind); bump(SF, codeOf(sd), 'c' + kind); if (drawn?.[3]) bump(PSF, drawn[3], 'd' + kind); bump(SF, codeOf(sd === 'H' ? 'A' : 'H'), 'd' + kind); }
      }
    }
    const pos = possessions(plays);
    for (const ps of pos) if (ps.cause?.type === 'TO' && ps.cause.pid) bump(NP, ps.cause.pid, 'tov', ps.pts);
    // kills: three stops in a row on defense (every 3 in a row = 1)
    for (const sd of ['H', 'A']) { let run = 0, k = 0; for (const ps of pos) { if (ps.team === sd) continue; if (ps.pts === 0) { run++; if (run % 3 === 0) k++; } else run = 0; } bump(KILL, codeOf(sd), 'k', k); bump(KILL, codeOf(sd === 'H' ? 'A' : 'H'), 'a', k); bump(KILL, codeOf(sd), 'g'); }
  }
  // ---------- strength of schedule ----------
  const netOf = new Map(teams.map((t) => [t.code, t.net]));
  const sos = new Map(teams.map((t) => { const opp = games.filter((g) => g.home.code === t.code || g.away.code === t.code).map((g) => netOf.get(g.home.code === t.code ? g.away.code : g.home.code)); const rem = upcoming.filter((x) => x.h.code === t.code || x.a.code === t.code).map((x) => netOf.get(x.h.code === t.code ? x.a.code : x.h.code)).filter((v) => v != null); return [t.code, { played: opp.reduce((a, b) => a + b, 0) / (opp.length || 1), rem: rem.length ? rem.reduce((a, b) => a + b, 0) / rem.length : null, nRem: rem.length }]; }));
  // ---------- shot zones ----------
  const ZK = ZONES.map(([k]) => k);
  const zAgg = (list) => { const o = Object.fromEntries(ZK.map((k) => [k, { a: 0, pts: 0 }])); let n = 0; for (const s of list) { if (!s.z) continue; const k = groupOf(s.z); if (!o[k]) continue; o[k].a++; n++; if (s.made) o[k].pts += s.is3 ? 3 : 2; } return { o, n }; };
  const hasZones = ALLSHOTS.some((s) => s.z);

  // ---------- page ----------
  const tOpts = teams.slice().sort((a, b) => titleCase(a.name).localeCompare(titleCase(b.name))).map((t) => `<option value="${esc(t.code)}"${t.code === HAP_GAME_CODE ? ' selected' : ''}>${esc(titleCase(t.name))}</option>`).join('');
  const filt = (id) => `<div class="filters"><label>Team <select data-f="${id}" data-k="team"><option value="">All teams</option>${tOpts}</select></label> <label>Minutes <select data-f="${id}" data-k="min"><option value="0">Everyone</option><option value="100" selected>100+ total</option><option value="250">250+ total</option></select></label></div>`;
  const tr = (p, cells, extra = '') => `<tr data-team="${esc(p.team)}" data-min="${Math.round(p.totalMin)}"${p.team === HAP_GAME_CODE ? ' class="hap-row"' : ''}${extra}><td data-v="${esc(p.name)}"><a href="${playerHref(p.id)}">${esc(p.name)}</a></td><td data-v="${esc(p.tv)}">${esc(p.tv)}</td><td class="num" data-v="${p.gp}">${p.gp}</td><td class="num" data-v="${Math.round(p.totalMin)}">${Math.round(p.totalMin)}</td>${cells}</tr>`;
  const c = (v, txt, cls = '') => `<td class="num ${cls}" data-v="${dv(v)}">${txt}</td>`;
  const head = (cols) => `<thead><tr>${sortTh('Player', false)}${sortTh('Team', false)}${sortTh('GP')}${sortTh('MIN')}${cols.map(([l, t]) => sortTh(l, true, t)).join('')}</tr></thead>`;
  const R = [...M.values()].sort((a, b) => (b.bpm ?? b.per) - (a.bpm ?? a.per));
  const allHtml = `<section class="card" id="allinone"><h2>All-in-one ratings</h2>
<p class="ft-explain"><strong>PER</strong> — Player Efficiency Rating: every box-score stat per minute, adjusted for pace; league average = 15. <strong>Win shares</strong> — wins a player produced: offense (OWS) from the points he produces per possession (Dean Oliver’s method), defense (DWS) from his individual defensive rating; WS/40 per 40 minutes. <strong>Box plus-minus</strong> (BPM, OBPM, DBPM) — points per 100 possessions above an average player, estimated from the box score. <strong>VORP</strong> — BPM turned into value over a replacement-level player (−2.0), scaled by his share of the team’s minutes and the season played so far.</p>
${filt('allinone')}<div class="scroll"><table class="rtab sortable" data-t="allinone">${head([['PER', 'Player Efficiency Rating (league avg 15)'], ['OWS', 'Offensive win shares'], ['DWS', 'Defensive win shares'], ['WS', 'Win shares'], ['WS/40', 'Win shares per 40 minutes'], ['ORtg', 'Points produced per 100 possessions he uses (Oliver)'], ['DRtg', 'Individual defensive rating (Oliver)'], ['OBPM', 'Offensive box plus-minus'], ['DBPM', 'Defensive box plus-minus'], ['BPM', 'Box plus-minus'], ['VORP', 'Value over replacement player']])}
<tbody>${R.map((r) => tr(r.p, c(r.per, fx(r.per)) + c(r.ows, fx(r.ows)) + c(r.dws, fx(r.dws)) + c(r.ws, `<strong>${fx(r.ws)}</strong>`) + c(r.ws40, fx(r.ws40, 3)) + c(r.ortgI, fx(r.ortgI)) + c(r.drtgI, fx(r.drtgI)) + c(r.obpm, sgn(r.obpm)) + c(r.dbpm, sgn(r.dbpm)) + c(r.bpm, `<strong>${sgn(r.bpm)}</strong>`) + c(r.vorp, fx(r.vorp, 2)))).join('')}</tbody></table></div>
<p class="muted small">${bpmNote} Check: each team’s win shares add up to within ${Math.max(...wsCheck).toFixed(1)} wins of its real record. PER and win shares use each player’s current team’s totals.</p></section>`;
  const npRows = players.filter((p) => NP.has(p.id)).map((p) => { const o = NP.get(p.id), net = (o.own || 0) + (o.ast || 0) - (o.tov || 0) - (o.foul || 0); return { p, o, net }; }).sort((a, b) => b.net / b.p.gp - a.net / a.p.gp);
  const npHtml = pbpGames ? `<section class="card" id="netpoints"><h2>Net points</h2>
<p class="ft-explain">Points a player creates minus points he gives up, counted play by play: <strong>+</strong> his own points and the points of the baskets he assisted; <strong>−</strong> what the opponent scored on the possession right after his turnovers and the free-throw points from his fouls. Per game and per 40 minutes.</p>
${filt('netpoints')}<div class="scroll"><table class="rtab sortable" data-t="netpoints">${head([['Own pts', 'His points'], ['Assist pts', 'Points of the baskets he assisted'], ['Off his TO', 'Opponent points after his turnovers'], ['Off his fouls', 'Opponent free-throw points from his fouls'], ['Net / game', ''], ['Net / 40', '']])}
<tbody>${npRows.map(({ p, o, net }) => tr(p, c(o.own || 0, o.own || 0) + c(o.ast || 0, o.ast || 0) + c(-(o.tov || 0), o.tov || 0) + c(-(o.foul || 0), o.foul || 0) + c(net / p.gp, `<strong>${sgn(net / p.gp)}</strong>`) + c(40 * net / p.totalMin, sgn(40 * net / p.totalMin)))).join('')}</tbody></table></div>
<p class="muted small">Season totals from the ${pbpGames} games whose play-by-play matches the box score; per game uses all his games, so players with games missing from the play-by-play read a little low.</p></section>` : '';
  const pf = (o, k) => { const s = (o?.[k + 'S'] || 0), n = (o?.[k + 'N'] || 0); return s + n ? 100 * s / (s + n) : null; };
  const sfRows = players.filter((p) => PSF.has(p.id)).map((p) => ({ p, o: PSF.get(p.id) }));
  const lgSum = (k) => tSFa.reduce((a, x) => a + (x.o?.[k] || 0), 0);
  const tSFa = teams.map((t) => ({ o: SF.get(t.code) }));
  const tSF = teams.map((t) => ({ t, o: SF.get(t.code), k: KILL.get(t.code) }));
  const lgSF = (k) => { let s = 0, n = 0; for (const x of tSF) { s += x.o?.[k + 'S'] || 0; n += (x.o?.[k + 'S'] || 0) + (x.o?.[k + 'N'] || 0); } return n ? 100 * s / n : null; };
  const foulHtml = pbpGames ? `<section class="card" id="fouls"><h2>Shooting fouls: PSF and DSF frequency</h2>
<p class="ft-explain"><strong>PSF freq</strong> = share of a player’s fouls that are shooting fouls (fouls committed); <strong>DSF freq</strong> = share of the fouls he draws that are shooting fouls. League average: ${fx(lgSF('c'))}%. <strong>Fouls on 3PT shots</strong> = fouls on a three-point shooter (3 free throws, or a made three + 1). <strong>And-one</strong> = a made basket plus a foul and one free throw; a <strong>4-point play</strong> = a made three, a foul and the free throw made. League: ${fx(lgSum('d3') / (pbpGames * 2 || 1), 2)} fouls on 3PT shots and ${fx(lgSum('dA') / (pbpGames * 2 || 1), 2)} and-ones per team per game (play-by-play games only: ${pbpGames}). A foul counts as a shooting foul when it gives 3 free throws, an and-one, or free throws before the team is in the penalty; in the penalty a two-shot foul can’t be told apart, so those fouls are left out.</p>
${(() => { const tn = (p) => esc(titleCase(teams.find((t) => t.code === p.team)?.name || p.team)); const B = [['Fouled on 3PT shots', (o) => o.d3 || 0], ['And-ones', (o) => o.dA || 0], ['Shooting fouls drawn', (o) => o.dS || 0], ['4-point plays', (o) => o.d4m || 0], ['Fouls on 3PT shooters (committed)', (o) => o.c3 || 0], ['And-ones allowed', (o) => o.cA || 0]];
  return `<h3>League rankings</h3><p class="muted small">Top 10 shown; tap “Show all” under a list for every player with at least one.</p><div class="sf-boards">${B.map(([l, f]) => { const all = sfRows.map((x) => ({ ...x, v: f(x.o) })).filter((x) => x.v > 0).sort((a, b) => b.v - a.v || a.p.gp - b.p.gp); let rk = 0, prev = null; const li = all.map((x, i) => { if (x.v !== prev) { rk = i + 1; prev = x.v; } return `<li class="${x.p.team === HAP_GAME_CODE ? 'hap-row' : ''}"><span class="num muted">${rk}</span> <a href="${playerHref(x.p.id)}">${esc(x.p.name)}</a> <span class="muted small">${tn(x.p)}</span> <strong class="num">${x.v}</strong></li>`; });
    return `<div class="sf-b"><h4>${esc(l)}</h4><ol>${li.slice(0, 10).join('')}</ol>${li.length > 10 ? `<details class="sf-more"><summary>Show all ${li.length} players</summary><ol>${li.slice(10).join('')}</ol></details>` : ''}</div>`; }).join('')}</div>
<h3>Every player</h3><p class="muted small">Tap any column title to sort by it (tap again to reverse). Choose a team or “All teams”.</p>`; })()}
${filt('fouls')}<div class="scroll"><table class="rtab sortable" data-t="fouls">${head([['Fouls (known type)', ''], ['Shooting fouls', ''], ['PSF freq %', 'Share of his fouls that are shooting fouls'], ['Fouls on 3PT shots', 'Fouls he committed on three-point shooters (3 free throws or a made three + 1)'], ['And-ones allowed', 'Made basket + foul by him'], ['Fouls drawn (known type)', ''], ['Shooting fouls drawn', ''], ['DSF freq %', 'Share of fouls he draws that are shooting fouls'], ['Fouled on 3PT shots', 'Times he was fouled shooting a three'], ['And-ones', 'Made basket + foul drawn'], ['And-one FT%', 'Free throws made on his and-ones'], ['4-point plays', 'Made three + foul + free throw made (chances in brackets)']])}
<tbody>${sfRows.map(({ p, o }) => tr(p, c((o.cS || 0) + (o.cN || 0), (o.cS || 0) + (o.cN || 0)) + c(o.cS || 0, o.cS || 0) + c(pf(o, 'c'), fx(pf(o, 'c'))) + c(o.c3 || 0, o.c3 || 0) + c(o.cA || 0, o.cA || 0) + c((o.dS || 0) + (o.dN || 0), (o.dS || 0) + (o.dN || 0)) + c(o.dS || 0, o.dS || 0) + c(pf(o, 'd'), fx(pf(o, 'd'))) + c(o.d3 || 0, o.d3 || 0) + c(o.dA || 0, `<strong>${o.dA || 0}</strong>`) + c(o.dA ? (o.dAm || 0) / o.dA : null, o.dA ? fx(100 * (o.dAm || 0) / o.dA, 0) + '%' : '–') + c(o.d4m || 0, o.d4 ? `${o.d4m || 0} <small class="muted">(${o.d4})</small>` : '0'))).join('')}</tbody></table></div></section>` : '';
  const zHtml = hasZones ? (() => {
    const zp = players.map((p) => ({ p, z: zAgg(ALLSHOTS.filter((s) => s.pid === p.id)) })).filter((x) => x.z.n >= 20);
    const zc = (z) => ZK.map((k) => c(z.n ? 100 * z.o[k].a / z.n : null, z.n ? fx(100 * z.o[k].a / z.n, 0) + '%' : '–') + c(z.o[k].a ? z.o[k].pts / z.o[k].a : null, z.o[k].a >= 5 ? fx(z.o[k].pts / z.o[k].a, 2) : '–')).join('');
    const zh = ZONES.flatMap(([k, l]) => [[`${l.split(' (')[0]} freq`, 'Share of his shots from ' + l], [`PPS`, 'Points per shot from ' + l]]);
    const tz = teams.map((t) => ({ t, f: zAgg(ALLSHOTS.filter((s) => s.team === t.code)), a: zAgg(ALLSHOTS.filter((s) => s.opp === t.code)) }));
    return `<section class="card" id="zones"><h2>Shooting frequency and points per shot by zone</h2>
<p class="ft-explain">Where the shots come from — at the rim, the rest of the paint, mid-range, the corner three and above-the-break three — and the points per shot from each zone (PPS: 2 or 3 for a make, free throws not included). From the official shot locations.</p>
${filt('zones')}<div class="scroll"><table class="rtab sortable" data-t="zones">${head(zh)}<tbody>${zp.map(({ p, z }) => tr(p, zc(z))).join('')}</tbody></table></div>
<h3>Teams — their shots and the shots they allow</h3><div class="scroll"><table class="rtab sortable"><thead><tr>${sortTh('Team', false)}${ZONES.map(([, l]) => sortTh(l.split(' (')[0] + ' freq', true) + sortTh('PPS', true)).join('')}${ZONES.map(([, l]) => sortTh('Allowed: ' + l.split(' (')[0], true) + sortTh('PPS', true)).join('')}</tr></thead>
<tbody>${tz.map(({ t, f, a }) => `<tr${t.code === HAP_GAME_CODE ? ' class="hap-row"' : ''}><td data-v="${esc(titleCase(t.name))}">${badge(t.code, t.tv)} ${esc(titleCase(t.name))}</td>${zc(f)}${zc(a)}</tr>`).join('')}</tbody></table></div>
<p class="muted small">Players with 20+ located shots; PPS shown with 5+ shots in that zone.</p></section>`;
  })() : '';
  const teamHtml = `<section class="card" id="teams-adv"><h2>Teams: strength of schedule${pbpGames ? ', kills and shooting fouls' : ''}</h2>
<p class="ft-explain"><strong>SoS</strong> = the average net rating (points per 100 possessions) of the opponents played; <strong>adjusted net</strong> = net rating + SoS, so a team that faced stronger opponents gets credit. <strong>Remaining SoS</strong> = the same for the games still to play.${pbpGames ? ' <strong>Kills</strong> = three defensive stops in a row (every three in a row counts once): per game made, and per game suffered.' : ''}</p>
<div class="scroll"><table class="rtab sortable"><thead><tr>${sortTh('Team', false)}${sortTh('Net')}${sortTh('SoS', true, 'Average net rating of opponents played')}${sortTh('Adj. net', true, 'Net + SoS')}${sortTh('Remaining SoS', true)}${pbpGames ? sortTh('Kills / game') + sortTh('Kills against / game') + sortTh('PSF freq %', true, 'Share of their fouls that are shooting fouls') + sortTh('DSF freq %', true, 'Share of fouls drawn that are shooting fouls') + sortTh('3PT fouls / g', true, 'Fouls on three-point shooters per game') + sortTh('Fouled on 3s / g', true, 'Times fouled shooting a three per game') + sortTh('And-ones / g', true, 'Made basket + foul, per game') + sortTh('And-ones allowed / g', true) + sortTh('4-pt plays', true, 'Made three + foul + free throw made (season)') : ''}</tr></thead>
<tbody>${teams.map((t) => { const s = sos.get(t.code), k = KILL.get(t.code), o = SF.get(t.code); return `<tr${t.code === HAP_GAME_CODE ? ' class="hap-row"' : ''}><td data-v="${esc(titleCase(t.name))}"><a href="${teamHref(t.code)}">${badge(t.code, t.tv)} ${esc(titleCase(t.name))}</a></td>${c(t.net, sgn(t.net))}${c(s.played, sgn(s.played))}${c(t.net + s.played, `<strong>${sgn(t.net + s.played)}</strong>`)}${c(s.rem, s.rem == null ? '–' : sgn(s.rem) + ` <small class="muted">${s.nRem} g</small>`)}${pbpGames ? c(k?.g ? k.k / k.g : null, k?.g ? fx(k.k / k.g) : '–') + c(k?.g ? k.a / k.g : null, k?.g ? fx(k.a / k.g) : '–') + c(pf(o, 'c'), fx(pf(o, 'c'))) + c(pf(o, 'd'), fx(pf(o, 'd'))) + c(k?.g ? (o?.c3 || 0) / k.g : null, k?.g ? fx((o?.c3 || 0) / k.g, 2) : '–') + c(k?.g ? (o?.d3 || 0) / k.g : null, k?.g ? fx((o?.d3 || 0) / k.g, 2) : '–') + c(k?.g ? (o?.dA || 0) / k.g : null, k?.g ? fx((o?.dA || 0) / k.g, 2) : '–') + c(k?.g ? (o?.cA || 0) / k.g : null, k?.g ? fx((o?.cA || 0) / k.g, 2) : '–') + c(o?.d4m || 0, `${o?.d4m || 0}`) : ''}</tr>`; }).join('')}</tbody></table></div></section>`;
  const toc = `<nav class="hap-toc"><a href="#allinone">PER · WS · BPM · VORP</a>${npHtml ? '<a href="#netpoints">Net points</a>' : ''}${zHtml ? '<a href="#zones">Shot zones</a>' : ''}${foulHtml ? '<a href="#fouls">Shooting fouls</a>' : ''}<a href="#teams-adv">Teams: SoS${pbpGames ? ' · kills' : ''}</a>${IMPACT_OD && (LEAGUE === 'el' || LEAGUE === 'il') ? '<a href="impact.html">APM · RAPM</a>' : ''}</nav>`;
  writePage('advanced.html', 'Advanced metrics', `<div class="split-page">${toc}${allHtml}${npHtml}${zHtml}${foulHtml}${teamHtml}</div>
<script>(() => { const sel = [...document.querySelectorAll('select[data-f]')]; const f = (id) => { const t = document.querySelector('select[data-f="' + id + '"][data-k="team"]').value, m = Number(document.querySelector('select[data-f="' + id + '"][data-k="min"]').value); document.querySelectorAll('table[data-t="' + id + '"] tbody tr').forEach((r) => { r.hidden = (t && r.dataset.team !== t) || Number(r.dataset.min) < m; }); }; sel.forEach((s) => { s.onchange = () => f(s.dataset.f); }); [...new Set(sel.map((s) => s.dataset.f))].forEach(f); })();</script>`, HOME,
    cover({ kicker: esc(roundLine), title: 'Advanced metrics', lede: `PER, win shares, box plus-minus, VORP${pbpGames ? ', net points' : ''}${zHtml ? ', shooting by zone' : ''}${pbpGames ? ', shooting fouls, kills' : ''} and strength of schedule — every player and team.` }));
  // ---------- Player characteristics: every player of the league — role tags, strengths and weaknesses, shot diet, how to guard him ----------
  {
    const today0 = new Date().toISOString().slice(0, 10);
    const grpOf = (id) => { const p = String(posOf.get(id) || '').toLowerCase(); return p.startsWith('g') ? 'Guard' : p.startsWith('f') ? 'Forward' : p.startsWith('c') ? 'Center' : ''; };
    const p40 = (v, p) => (p.totalMin >= 1 ? 40 * v / p.totalMin : null);
    const fga = (p) => p.totals.fga2 + p.totals.fga3;
    const SH = new Map(); for (const s of ALLSHOTS) { const o = SH.get(s.pid) || []; o.push(s); SH.set(s.pid, o); }
    const zOf = (id) => { const z = zAgg(SH.get(id) || []); return z.n >= 25 ? z : null; };
    const rimFg = (id) => { const l = (SH.get(id) || []).filter((s) => s.z && groupOf(s.z) === 'rim'); return l.length >= 15 ? 100 * l.filter((s) => s.made).length / l.length : null; };
    const fbShare = (p) => { const l = (SH.get(p.id) || []).filter((s) => s.made); if (p.totals.pts < 40 || !l.length) return null; return 100 * l.filter((s) => s.fb).reduce((a, s) => a + (s.is3 ? 3 : 2), 0) / p.totals.pts; };
    // [key, label, group, value fn, higher is better (null = style, no good/bad), decimals]
    const MET = [
      ['pts40', 'Points per 40', 'Scoring', (p) => p40(p.totals.pts, p), true, 1],
      ['ts', 'True shooting %', 'Scoring', (p) => (fga(p) + p.totals.fta >= 40 ? p.ts : null), true, 1],
      ['p3', '3P%', 'Scoring', (p) => (p.totals.fga3 >= 20 ? 100 * p.totals.fgm3 / p.totals.fga3 : null), true, 1],
      ['ft', 'FT%', 'Scoring', (p) => (p.totals.fta >= 15 ? 100 * p.totals.ftm / p.totals.fta : null), true, 1],
      ['r3', 'Share of shots from three', 'Scoring', (p) => (fga(p) >= 25 ? 100 * p.totals.fga3 / fga(p) : null), null, 0],
      ['ftr', 'Free throws per shot (FT rate)', 'Scoring', (p) => (fga(p) >= 25 ? 100 * p.totals.fta / fga(p) : null), true, 0],
      ['rimFg', 'FG% at the rim', 'Scoring', (p) => rimFg(p.id), true, 0],
      ['fb', 'Share of his points on fast breaks', 'Scoring', (p) => fbShare(p), null, 0],
      ['ast40', 'Assists per 40', 'Playmaking', (p) => p40(p.totals.ast, p), true, 1],
      ['ato', 'Assists per turnover', 'Playmaking', (p) => (p.totals.ast + p.totals.tov >= 10 ? p.totals.ast / Math.max(1, p.totals.tov) : null), true, 2],
      ['tov40', 'Turnovers per 40', 'Playmaking', (p) => p40(p.totals.tov, p), false, 1],
      ['usg', 'Usage %', 'Playmaking', (p) => p.usg ?? null, null, 1],
      ['oreb40', 'Offensive rebounds per 40', 'Rebounding', (p) => p40(p.totals.oreb, p), true, 1],
      ['dreb', 'Defensive rebound %', 'Rebounding', (p) => RATES.get(p.id)?.drebPct ?? null, true, 1],
      ['stl', 'Steal %', 'Defense', (p) => RATES.get(p.id)?.stlPct ?? null, true, 1],
      ['blk', 'Block %', 'Defense', (p) => RATES.get(p.id)?.blkPct ?? null, true, 1],
      ['pf40', 'Fouls per 40', 'Defense', (p) => p40(p.totals.pf, p), false, 1],
      ['fd40', 'Fouls drawn per 40', 'Defense', (p) => p40(p.totals.fd ?? 0, p), true, 1],
      ['bpm', 'Box plus-minus', 'Impact', (p) => M.get(p.id)?.bpm ?? null, true, 1],
      ['dbpm', 'Defensive box plus-minus', 'Impact', (p) => M.get(p.id)?.dbpm ?? null, true, 1],
      ['io', 'Offensive impact (O-RAPM)', 'Impact', (p) => (IMPACT_OD?.o.has(p.id) ? IMPACT_OD.o.get(p.id) : null), true, 1],
      ['id', 'Defensive impact (D-RAPM)', 'Impact', (p) => (IMPACT_OD?.d.has(p.id) ? IMPACT_OD.d.get(p.id) : null), true, 1]
    ];
    const rated = players.filter((p) => p.gp >= 3 && p.totalMin >= 60);
    const vals = new Map(rated.map((p) => [p.id, Object.fromEntries(MET.map(([k, , , f]) => { const v = f(p); return [k, v == null || !Number.isFinite(v) ? null : v]; }))]));
    // raw percentile (0 = lowest, 100 = highest) within his position (25+ players), else the whole league
    const byG = new Map(); for (const p of rated) { const g = grpOf(p.id) || '_'; if (!byG.has(g)) byG.set(g, []); byG.get(g).push(p); }
    const rawP = (p, k) => { const v = vals.get(p.id)[k]; if (v == null) return null; const g = grpOf(p.id); const ref = (g && byG.get(g)?.length >= 25 ? byG.get(g) : rated).map((q) => vals.get(q.id)[k]).filter((x) => x != null); let lo = 0, eq = 0; for (const x of ref) { if (x < v) lo++; else if (x === v) eq++; } return Math.round(100 * (lo + eq / 2) / ref.length); };
    const NOTES = (() => { try { return IS_EL ? JSON.parse(readFileSync('media/player-notes-el.json', 'utf8')) : {}; } catch { return {}; } })();
    const out = [];
    for (const p of players.filter((q) => q.gp >= 1)) {
      const person = findPerson(peopleIndex, p), team = teams.find((t) => t.code === p.team);
      const nt = NOTES[p.id];
      const base = { nt: nt?.bullets?.length ? nt.bullets : null, md: nt?.media ? 1 : 0, src: nt?.sources?.slice(0, 4) || null, id: p.id, n: p.name, t: p.team, tn: team ? titleCase(team.name) : p.team, h: playerHref(p.id), pos: person?.position || '', g: grpOf(p.id), ht: person?.height || null, age: person?.birthDate ? ageOn(person.birthDate, today0) : null, nat: person?.country || '', gp: p.gp, mpg: +p.mpg.toFixed(1), ppg: +p.ppg.toFixed(1), rpg: +p.rpg.toFixed(1), apg: +p.apg.toFixed(1), hap: p.team === HAP_GAME_CODE ? 1 : 0 };
      if (!vals.has(p.id)) { out.push({ ...base, rated: 0 }); continue; }
      const v = vals.get(p.id), R = Object.fromEntries(MET.map(([k]) => [k, rawP(p, k)])), good = (k) => { const m = MET.find((x) => x[0] === k); return R[k] == null || m[4] == null ? null : m[4] ? R[k] : 100 - R[k]; };
      const z = zOf(p.id), zs = z ? Object.fromEntries(ZK.map((k) => [k, 100 * z.o[k].a / z.n])) : null;
      const t = p.totals, sd = PSF.get(p.id) || {};
      const tags = [], notes = [];
      const top = (k) => Math.max(1, 100 - R[k]);
      if (R.pts40 >= 80) tags.push('Scorer');
      if (v.p3 != null && v.p3 >= 38 && t.fga3 >= 30) tags.push('Sharpshooter');
      if (R.r3 != null && R.r3 >= 80 && t.fga3 >= 30) tags.push('Lives behind the arc');
      if (zs && zs.c3 >= 20 && t.fga3 >= 20) tags.push('Corner-3 shooter');
      if (zs && R.r3 != null && zs.rim >= 45) tags.push('Rim attacker');
      if (zs && zs.mid >= 25) tags.push('Mid-range shooter');
      if (R.ftr != null && R.ftr >= 80 && t.fta >= 20) tags.push('Gets to the line');
      if (v.ft != null && v.ft < 65 && t.fta >= 20) tags.push('Poor free-throw shooter');
      if (R.ast40 >= 80) tags.push('Playmaker');
      if (R.ato != null && R.ato >= 80 && R.ast40 >= 50) tags.push('Takes care of the ball');
      if (R.tov40 >= 85) tags.push('Turnover-prone');
      if (R.usg != null && R.usg >= 85) tags.push('High usage');
      if (R.usg != null && R.usg <= 15) tags.push('Low-usage role player');
      if (R.oreb40 >= 80) tags.push('Offensive rebounder');
      if (R.dreb != null && R.dreb >= 80) tags.push('Defensive rebounder');
      if (R.blk != null && R.blk >= 85) tags.push('Shot blocker');
      if (R.stl != null && R.stl >= 85) tags.push('Active hands (steals)');
      if (R.pf40 >= 85) tags.push('Foul-prone');
      if (R.fd40 >= 85) tags.push('Draws fouls');
      if (R.fb != null && R.fb >= 80 && t.pts >= 60) tags.push('Transition scorer');
      if ((sd.dA || 0) >= 5) tags.push('And-one finisher');
      if (v.bpm != null && v.bpm >= 3 && p.totalMin >= 150) tags.push('High impact');
      if (R.dbpm != null && R.dbpm >= 85 && p.totalMin >= 150) tags.push('Defensive anchor');
      // how to guard him (rules on his numbers)
      if (v.p3 != null && t.fga3 >= 30 && v.p3 >= 38) notes.push(`Shooter: ${v.p3.toFixed(0)}% from three on ${t.fga3} attempts — close out hard, don’t help off him.`);
      else if (v.p3 != null && t.fga3 >= 30 && v.p3 < 30) notes.push(`Weak from three: ${v.p3.toFixed(0)}% on ${t.fga3} attempts — go under screens, give him that shot.`);
      if (zs && zs.rim >= 45) notes.push(`${zs.rim.toFixed(0)}% of his shots are at the rim${v.rimFg != null ? ` (${v.rimFg.toFixed(0)}% there)` : ''} — keep him out of the paint, build a wall.`);
      if (R.fd40 >= 85) notes.push(`Draws ${v.fd40.toFixed(1)} fouls per 40 (top ${top('fd40')}% at his position) — no reach-ins, stay vertical.`);
      if (v.ft != null && v.ft < 65 && t.fta >= 20) notes.push(`${v.ft.toFixed(0)}% from the line (${t.ftm}/${t.fta}) — a foul target late in close games.`);
      if (R.tov40 >= 85) notes.push(`${v.tov40.toFixed(1)} turnovers per 40 — pressure the ball, trap him.`);
      if (R.ast40 >= 85) notes.push(`Creates for others: ${v.ast40.toFixed(1)} assists per 40 — take away his passing lanes, make him score.`);
      if (R.oreb40 >= 85) notes.push(`${v.oreb40.toFixed(1)} offensive rebounds per 40 — box him out on every shot.`);
      if (R.pf40 >= 85) notes.push(`${v.pf40.toFixed(1)} fouls per 40 — attack him early to get him in foul trouble.`);
      if (R.blk != null && R.blk >= 85) notes.push(`Shot blocker (block % top ${top('blk')}%) — pump fakes, pull him away from the rim.`);
      if (R.fb != null && R.fb >= 80 && t.pts >= 60) notes.push(`${v.fb.toFixed(0)}% of his points on fast breaks — get back in transition.`);
      const pts = MET.map(([k, l, grp, , hi, dp]) => [k, l, grp, v[k] == null ? null : +v[k].toFixed(dp), hi == null ? null : good(k), R[k], hi == null ? 1 : 0]);
      const graded = pts.filter((x) => x[4] != null && x[3] != null);
      const strengths = graded.filter((x) => x[4] >= 75).sort((a, b) => b[4] - a[4]).slice(0, 3).map((x) => [x[1], x[3], x[4]]);
      const weak = graded.filter((x) => x[4] <= 25).sort((a, b) => a[4] - b[4]).slice(0, 3).map((x) => [x[1], x[3], x[4]]);
      out.push({ ...base, rated: 1, tags, notes, s: strengths, w: weak, m: pts, z: zs ? ZK.map((k) => +zs[k].toFixed(0)) : null, zn: z ? z.n : 0, pps: z ? ZK.map((k) => (z.o[k].a >= 5 ? +(z.o[k].pts / z.o[k].a).toFixed(2) : null)) : null });
    }
    out.sort((a, b) => b.mpg * b.gp - a.mpg * a.gp);
    const TAGS = [...new Set(out.flatMap((x) => x.tags || []))].sort();
    const nxU = upcoming.find((u) => u.h.code === HAP_GAME_CODE || u.a.code === HAP_GAME_CODE), nOpp = nxU ? (nxU.h.code === HAP_GAME_CODE ? nxU.a.code : nxU.h.code) : '';
    const CJ = { players: out, tags: TAGS, zones: ZONES.map(([, l]) => l), teams: teams.map((t) => [t.code, titleCase(t.name)]).sort((a, b) => a[1].localeCompare(b[1])), next: nOpp, hap: HAP_GAME_CODE };
    writeFileSync(join(OUT, 'characteristics.json'), JSON.stringify({ players: out.map(({ id, tags, s, w, nt, notes }) => ({ id, tags: tags || [], s: s || [], w: w || [], nt: nt || null, notes: notes || [] })) }));
    writePage('characteristics.html', 'Player characteristics', `<section class="card"><div id="ch-app"><p class="muted">Loading…</p></div></section>
<section class="card"><h2>How the characteristics are made</h2><p class="muted">Every number is compared with the other players <strong>at his position</strong> (guards with guards, forwards with forwards, centers with centers; 3+ games and 60+ minutes). The bar shows where he stands: <strong>top 10%</strong> means only one in ten players at his position is better. <strong>Tags</strong> are given automatically from those comparisons (for example “Playmaker” = top 20% in assists per 40; “Foul-prone” = top 15% in fouls per 40; “Sharpshooter” = 38%+ from three on 30+ attempts). <strong>How to guard him</strong> is written from his numbers with fixed rules — a starting point for the video, not a replacement for it.${hasZones ? ' Shot diet = where his shots come from (from the official shot locations).' : ''} Updated after every round.</p></section>
<script type="application/json" id="ch-data">${JSON.stringify(CJ).replace(/</g, '\\u003c')}</script>`, HOME,
      cover({ kicker: esc(roundLine), title: 'Player characteristics', lede: `Every ${LEAGUE === 'il' ? 'Winner League' : 'EuroLeague'} player: role tags, strengths and weaknesses at his position, shot diet and how to guard him.` }),
      { scripts: `<script src="characteristics.js?v=${assetVersion()}" defer></script>` });
    copyFileSync('static/characteristics.js', join(OUT, 'characteristics.js'));
    console.log(`✓ Player characteristics: ${out.length} players (${out.filter((x) => x.rated).length} rated), ${TAGS.length} tags`);
  }
  console.log(`✓ Advanced metrics: ${M.size} players${pbpGames ? `, ${pbpGames} play-by-play games` : ''}${zHtml ? ', shot zones' : ''}`);
}
// ---- Discipline & challenges (EuroLeague): coach's challenges, technical fouls (players, coaches, bench), disruptive and unsportsmanlike fouls ----
if (IS_EL) {
  const Q = ['FirstQuarter', 'SecondQuarter', 'ThirdQuarter', 'ForthQuarter', 'ExtraTime'];
  const T = new Map(teams.map((t) => [t.code, { t, g: 0, cch: 0, cchLate: 0, what: {}, tPl: 0, tCo: 0, tBe: 0, dis: 0, unsp: 0, ej: 0 }]));
  const P = new Map(), CO = new Map(), LIST = [];
  const pk = (id) => String(id || '').trim();
  const pidMap = new Map(players.map((p) => [pk(p.id), p]));
  const bumpP = (id, k) => { const p = pidMap.get(pk(id)); if (!p) return; const o = P.get(p.id) || { p, tech: 0, dis: 0, unsp: 0, ej: 0 }; o[k]++; P.set(p.id, o); };
  const coachOf = (g, code) => COACHES.get(g.gameCode)?.[code] || '';
  const bumpC = (g, code, k) => { const n = coachOf(g, code); if (!n) return; const o = CO.get(n + '|' + code) || { name: n, code, g: new Set(), cch: 0, tech: 0 }; o[k]++; CO.set(n + '|' + code, o); };
  const WHAT = [['foul', 'Foul on us'], ['ours', 'Foul on them'], ['to', 'Our turnover / out of bounds'], ['basket', 'Their basket'], ['block', 'Block / goaltending'], ['other', 'Other']];
  for (const g of games) {
    const raw = rawPbp.get(g.gameCode); if (!raw) continue;
    for (const code of [g.home.code, g.away.code]) { const o = T.get(code); if (o) o.g++; const n = coachOf(g, code); if (n) { const c = CO.get(n + '|' + code) || { name: n, code, g: new Set(), cch: 0, tech: 0 }; c.g.add(g.gameCode); CO.set(n + '|' + code, c); } }
    Q.forEach((q, qi) => {
      const rows = raw[q] || [];
      rows.forEach((r, i) => {
        const type = String(r.PLAYTYPE || '').trim(), code = String(r.CODETEAM || '').trim(), o = T.get(code);
        if (!o) return;
        if (/^CMT/.test(type) && type !== 'CMTI') { o.tPl++; bumpP(r.PLAYER_ID, 'tech'); }
        else if (type === 'C') { o.tCo++; bumpC(g, code, 'tech'); }
        else if (type === 'B') o.tBe++;
        else if (type === 'CMU_DI') { o.dis++; bumpP(r.PLAYER_ID, 'dis'); }
        else if (/^CMU/.test(type)) { o.unsp++; bumpP(r.PLAYER_ID, 'unsp'); }
        else if (/^CMD/.test(type)) { o.ej++; bumpP(r.PLAYER_ID, 'ej'); }
        else if (type === 'CCH') {
          o.cch++; bumpC(g, code, 'cch');
          const [mm, ss] = String(r.MARKERTIME || '0:0').split(':').map(Number), left = mm * 60 + ss, late = qi >= 3 && left <= 120;
          if (late) o.cchLate++;
          // what was challenged: the last call at the same moment before the challenge
          const same = rows.slice(Math.max(0, i - 8), i).filter((x) => x.MARKERTIME === r.MARKERTIME).reverse();
          const f = (pred) => same.find(pred), tp = (x) => String(x.PLAYTYPE || '').trim(), tc = (x) => String(x.CODETEAM || '').trim();
          let w = 'other';
          if (f((x) => tc(x) === code && /^(CM|OF|CMU|CMT|B|C)$|^CM|^OF/.test(tp(x)))) w = 'foul';
          else if (f((x) => tc(x) === code && tp(x) === 'TO')) w = 'to';
          else if (f((x) => tc(x) !== code && /^(2FGM|3FGM)$/.test(tp(x)))) w = 'basket';
          else if (f((x) => /^(FV|AG)$/.test(tp(x)))) w = 'block';
          else if (f((x) => tc(x) !== code && /^(CM|OF)/.test(tp(x)))) w = 'ours';
          o.what[w] = (o.what[w] || 0) + 1;
          const prior = [...Q.slice(0, qi).flatMap((qq) => raw[qq] || []), ...rows.slice(0, i + 1)]; const sc = prior.reverse().find((x) => x.POINTS_A != null);
          const isA = code === String(raw.CodeTeamA || '').trim();
          const margin = sc ? (isA ? sc.POINTS_A - sc.POINTS_B : sc.POINTS_B - sc.POINTS_A) : 0;
          LIST.push({ g, code, coach: coachOf(g, code), q: qi + 1, clock: r.MARKERTIME, margin, w, late });
        }
      });
    });
  }
  const sg = (v) => (v == null ? '–' : v > 0 ? '+' + v : v < 0 ? '−' + Math.abs(v) : '0');
  const cell = (v, txt = v) => `<td class="num" data-v="${v}">${txt}</td>`;
  const pg = (v, g) => cell(g ? (v / g).toFixed(3) : 0, g ? (v / g).toFixed(2) : '–');
  const TL = [...T.values()].filter((o) => o.g);
  const lgCh = TL.reduce((a, o) => a + o.cch, 0);
  const teamRows = TL.sort((a, b) => b.cch - a.cch).map((o) => `<tr${o.t.code === HAP_GAME_CODE ? ' class="hap-row"' : ''}><td data-v="${esc(titleCase(o.t.name))}"><a href="${teamHref(o.t.code)}">${badge(o.t.code, o.t.tv)} ${esc(titleCase(o.t.name))}</a></td>${cell(o.g)}${cell(o.cch)}${pg(o.cch, o.g)}${cell(o.cchLate)}${WHAT.map(([k]) => cell(o.what[k] || 0)).join('')}${cell(o.tPl)}${cell(o.tCo)}${cell(o.tBe)}${cell(o.tPl + o.tCo + o.tBe, `<strong>${o.tPl + o.tCo + o.tBe}</strong>`)}${cell(o.dis)}${cell(o.unsp)}${cell(o.ej)}</tr>`).join('');
  const plRows = [...P.values()].sort((a, b) => b.tech + b.dis + b.unsp + b.ej - (a.tech + a.dis + a.unsp + a.ej)).map((o) => `<tr data-team="${esc(o.p.team)}"${o.p.team === HAP_GAME_CODE ? ' class="hap-row"' : ''}><td data-v="${esc(o.p.name)}"><a href="${playerHref(o.p.id)}">${esc(o.p.name)}</a></td><td data-v="${esc(o.p.tv)}">${esc(o.p.tv)}</td>${cell(o.p.gp)}${cell(o.tech)}${cell(o.dis)}${cell(o.unsp)}${cell(o.ej)}${cell(o.tech + o.dis + o.unsp + o.ej, `<strong>${o.tech + o.dis + o.unsp + o.ej}</strong>`)}</tr>`).join('');
  const coRows = [...CO.values()].sort((a, b) => b.cch / b.g.size - a.cch / a.g.size).map((c) => { const tm = teams.find((x) => x.code === c.code); return `<tr${c.code === HAP_GAME_CODE ? ' class="hap-row"' : ''}><td data-v="${esc(c.name)}">${esc(c.name)}</td><td data-v="${esc(tm?.tv || c.code)}">${esc(tm?.tv || c.code)}</td>${cell(c.g.size)}${cell(c.cch)}${pg(c.cch, c.g.size)}${cell(c.tech)}</tr>`; }).join('');
  const WL = Object.fromEntries(WHAT);
  const listRows = LIST.filter((x) => x.code === HAP_GAME_CODE || x.g.home.code === HAP_GAME_CODE || x.g.away.code === HAP_GAME_CODE).sort((a, b) => b.g.date.localeCompare(a.g.date)).map((x) => `<tr${x.code === HAP_GAME_CODE ? ' class="hap-row"' : ''}><td><a href="${gameHref(x.g.gameCode)}">${esc(fmtDate(x.g.date))} ${esc(x.g.home.tv)}–${esc(x.g.away.tv)}</a></td><td>${esc(teams.find((t) => t.code === x.code)?.tv || x.code)}</td><td>${esc(x.coach)}</td><td>${x.q <= 4 ? 'Q' + x.q : 'OT'} ${esc(x.clock)}${x.late ? ' <span class="chip">last 2 min</span>' : ''}</td><td class="num">${sg(x.margin)}</td><td>${esc(WL[x.w])}</td></tr>`).join('');
  const tOpts = teams.slice().sort((a, b) => titleCase(a.name).localeCompare(titleCase(b.name))).map((t) => `<option value="${esc(t.code)}">${esc(titleCase(t.name))}</option>`).join('');
  writePage('discipline.html', 'Challenges & discipline', `<div class="split-page"><nav class="hap-toc"><a href="#teams">Teams</a><a href="#coaches">Coaches</a><a href="#players">Players</a><a href="#hapoel">Hapoel games: every challenge</a></nav>
<section class="card" id="teams"><h2>Teams: coach’s challenges, technical, disruptive and unsportsmanlike fouls</h2>
<p class="ft-explain"><strong>Challenges</strong>: every coach’s challenge in the official play-by-play (each team has two per game, one of them to be used before the last 2 minutes), and the call recorded at that moment — usually the call being challenged (“foul on them” is typically a request to upgrade it, e.g. to unsportsmanlike). <strong>Successful or not:</strong> the league’s feed records that a challenge was made but not its result, so it can’t be counted reliably (we tested reading it from changes in the play-by-play: too noisy to trust). <strong>Technical fouls</strong> are split into players, the head coach and the bench. <strong>Disruptive foul</strong> = the EuroLeague’s foul for stopping a fast break or an advantage illegally; <strong>unsportsmanlike</strong> includes flagrant fouls; <strong>ejections</strong> = disqualifying fouls.</p>
<div class="scroll"><table class="rtab sortable"><thead><tr>${sortTh('Team', false)}${sortTh('GP')}${sortTh('Challenges')}${sortTh('Per game')}${sortTh('In last 2 min')}${WHAT.map(([, l]) => sortTh('Call: ' + l, true, 'The call recorded at the moment of the challenge')).join('')}${sortTh('Tech: players')}${sortTh('Tech: coach')}${sortTh('Tech: bench')}${sortTh('Tech: total')}${sortTh('Disruptive')}${sortTh('Unsportsmanlike')}${sortTh('Ejections')}</tr></thead><tbody>${teamRows}</tbody></table></div>
<p class="muted small">${lgCh} challenges in ${games.length} games (${(lgCh / Math.max(1, games.length * 2)).toFixed(2)} per team per game).</p></section>
<section class="card" id="coaches"><h2>Coaches</h2><div class="scroll"><table class="rtab sortable"><thead><tr>${sortTh('Coach', false)}${sortTh('Team', false)}${sortTh('Games')}${sortTh('Challenges')}${sortTh('Per game')}${sortTh('Technical fouls')}</tr></thead><tbody>${coRows}</tbody></table></div><p class="muted small">Head coach as listed in the official game header.</p></section>
<section class="card" id="players"><h2>Players: technical, disruptive and unsportsmanlike fouls</h2>
<div class="filters"><label>Team <select id="dc-team"><option value="">All teams</option>${tOpts}</select></label></div>
<div class="scroll"><table class="rtab sortable" id="dc-pl"><thead><tr>${sortTh('Player', false)}${sortTh('Team', false)}${sortTh('GP')}${sortTh('Technical')}${sortTh('Disruptive')}${sortTh('Unsportsmanlike')}${sortTh('Ejections')}${sortTh('Total')}</tr></thead><tbody>${plRows}</tbody></table></div><p class="muted small">Only players with at least one of these fouls.</p></section>
<section class="card" id="results"><h2>Challenge results (marked by the staff)</h2>
<p class="ft-explain">The league’s data doesn’t say whether a challenge succeeded, so the staff mark it here after watching: ✓ = the call was changed, ✗ = the call stood. Marks are saved encrypted with the team password, like the injury marks, and the success rates below update straight away.</p>
<div id="chal-app"><p class="muted">Loading…</p></div></section>
<section class="card" id="hapoel"><h2>Hapoel games: every challenge</h2><div class="scroll"><table class="rtab"><thead><tr><th>Game</th><th>Team</th><th>Coach</th><th>When</th><th class="num">Score margin</th><th>Call at that moment</th></tr></thead><tbody>${listRows || '<tr><td colspan="6" class="muted">No challenges yet.</td></tr>'}</tbody></table></div></section></div>
<script type="application/json" id="chal-data">${JSON.stringify({ hap: HAP_GAME_CODE, teams: Object.fromEntries(teams.map((t) => [t.code, t.tv])), list: LIST.map((x) => [`${x.g.gameCode}-${x.code}-${x.q}-${x.clock}`, x.g.gameCode, fmtDate(x.g.date), x.g.home.tv + '–' + x.g.away.tv, x.code, x.coach, (x.q <= 4 ? 'Q' + x.q : 'OT') + ' ' + x.clock, x.margin, WL[x.w], gameHref(x.g.gameCode), x.g.date]) }).replace(/</g, '\\u003c')}</script>
<script>(() => { const s = document.getElementById('dc-team'); s.onchange = () => document.querySelectorAll('#dc-pl tbody tr').forEach((r) => { r.hidden = s.value && r.dataset.team !== s.value; }); })();</script>`, HOME,
    cover({ kicker: esc(roundLine), title: 'Challenges & discipline', lede: 'Coach’s challenges, technical fouls for players, coaches and benches, disruptive and unsportsmanlike fouls — every team, coach and player.' }), { scripts: `${STAFF_TAG}<script src="challenges.js?v=${assetVersion()}" defer></script>` });
  copyFileSync('static/challenges.js', join(OUT, 'challenges.js'));
  console.log(`✓ Challenges & discipline: ${lgCh} challenges, ${TL.reduce((a, o) => a + o.tPl + o.tCo + o.tBe, 0)} technical fouls, ${TL.reduce((a, o) => a + o.dis, 0)} disruptive`);
}
// ---- Luck & absences: expected wins from points (Pythagorean), close games, opponents' shooting luck; team results with and without each key player ----
{
  const E = 13.91, sg = (v) => (v == null || !Number.isFinite(v) ? '–' : Math.abs(v) < 0.05 ? '0.0' : (v > 0 ? '+' : '−') + Math.abs(v).toFixed(1));
  const td = (v, txt) => `<td class="num" data-v="${v == null || !Number.isFinite(v) ? -999 : Number(v).toFixed(3)}">${txt}</td>`;
  let lg3m = 0, lg3a = 0, lgFtm = 0, lgFta = 0; for (const t of teams) { lg3m += t.raw.tot.fgm3; lg3a += t.raw.tot.fga3; lgFtm += t.raw.tot.ftm; lgFta += t.raw.tot.fta; }
  const lg3 = lg3m / lg3a, lgFt = lgFtm / lgFta;
  const L = teams.map((t) => {
    const pf = t.raw.pf, pa = t.raw.pa, exp = t.gp * pf ** E / (pf ** E + pa ** E);
    const gl = games.filter((g) => g.home.code === t.code || g.away.code === t.code), close = gl.filter((g) => Math.abs(g.home.score - g.away.score) <= 5);
    const cw = close.filter((g) => (g.home.code === t.code ? g.home.score > g.away.score : g.away.score > g.home.score)).length;
    const o = t.raw.opp, me = t.raw.tot;
    const opp3 = (o.fgm3 - lg3 * o.fga3) * 3 / t.gp, own3 = (me.fgm3 - lg3 * me.fga3) * 3 / t.gp, oppFt = (o.ftm - lgFt * o.fta) / t.gp;
    return { t, exp, luck: t.w - exp, close: close.length, cw, opp3p: 100 * o.fgm3 / o.fga3, opp3, own3p: 100 * me.fgm3 / me.fga3, own3, oppFt };
  }).sort((a, b) => b.luck - a.luck);
  const lRows = L.map((r) => `<tr${r.t.code === HAP_GAME_CODE ? ' class="hap-row"' : ''}><td data-v="${esc(titleCase(r.t.name))}"><a href="${teamHref(r.t.code)}">${badge(r.t.code, r.t.tv)} ${esc(titleCase(r.t.name))}</a></td>${td(r.t.w, `${r.t.w}–${r.t.l}`)}${td(r.exp, r.exp.toFixed(1))}${td(r.luck, `<strong class="${r.luck >= 1 ? 'pos' : r.luck <= -1 ? 'neg' : ''}">${sg(r.luck)}</strong>`)}${td(r.close ? r.cw / r.close : null, r.close ? `${r.cw}–${r.close - r.cw}` : '–')}${td(r.own3p, r.own3p.toFixed(1) + '%')}${td(r.own3, sg(r.own3))}${td(r.opp3p, r.opp3p.toFixed(1) + '%')}${td(-r.opp3, sg(-r.opp3))}${td(-r.oppFt, sg(-r.oppFt))}</tr>`).join('');
  // with and without each key player (games after his first appearance)
  const absRows = [];
  for (const t of teams) {
    const gl = games.filter((g) => g.home.code === t.code || g.away.code === t.code).sort((a, b) => a.date.localeCompare(b.date));
    const side = (g) => (g.home.code === t.code ? g.home : g.away), opp = (g) => (g.home.code === t.code ? g.away : g.home);
    const key = players.filter((p) => p.team === t.code && p.gp >= 3).sort((a, b) => b.totalMin - a.totalMin).slice(0, 9);
    for (const p of key) {
      const first = gl.findIndex((g) => side(g).players.some((q) => q.id === p.id && q.min > 0)); if (first < 0) continue;
      const after = gl.slice(first), inG = after.filter((g) => side(g).players.some((q) => q.id === p.id && q.min > 0)), outG = after.filter((g) => !inG.includes(g));
      if (!outG.length) continue;
      const rec = (l) => { const w = l.filter((g) => side(g).score > opp(g).score).length; return { w, l: l.length - w, m: l.reduce((a, g) => a + side(g).score - opp(g).score, 0) / (l.length || 1) }; };
      absRows.push({ t, p, a: rec(inG), b: rec(outG), nOut: outG.length, joined: first > 0 ? gl[first].round : null });
    }
  }
  const tOpts = teams.slice().sort((a, b) => titleCase(a.name).localeCompare(titleCase(b.name))).map((t) => `<option value="${esc(t.code)}"${t.code === HAP_GAME_CODE ? ' selected' : ''}>${esc(titleCase(t.name))}</option>`).join('');
  writePage('luck.html', 'Luck & absences', `<div class="split-page"><nav class="hap-toc"><a href="#luck">Luck check</a><a href="#absences">With and without key players</a></nav>
<section class="card" id="luck"><h2>Luck check</h2>
<p class="ft-explain"><strong>Expected wins</strong> = the wins a team’s points scored and allowed usually produce (the “Pythagorean” formula, exponent ${E}). More real wins than expected (green) often means close games went its way, and that tends not to last; fewer (red) means it has been unlucky. <strong>Shooting luck</strong> = points per game above or below what the league-average 3P% would give on the same attempts — for its own threes, for opponents’ threes (positive = opponents shot worse than average, good for the team) and for opponents’ free throws (which a defense can’t control).</p>
<div class="scroll"><table class="rtab sortable"><thead><tr>${sortTh('Team', false)}${sortTh('Record')}${sortTh('Expected wins')}${sortTh('Luck (wins)')}${sortTh('Games within 5')}${sortTh('Own 3P%')}${sortTh('Own 3P luck / g')}${sortTh('Opp 3P%')}${sortTh('Opp 3P luck / g', true, 'Positive = opponents shot worse from three than the league average: good for this team')}${sortTh('Opp FT luck / g', true, 'Positive = opponents missed more free throws than usual')}</tr></thead><tbody>${lRows}</tbody></table></div>
<p class="muted small">League 3P% ${(100 * lg3).toFixed(1)}%, FT% ${(100 * lgFt).toFixed(1)}%.</p></section>
<section class="card" id="absences"><h2>With and without key players</h2>
<p class="ft-explain">Each team’s nine players with the most minutes: the team’s record and average margin in the games he played and in the games he missed (only games after his first appearance, so a late signing isn’t counted as “missing” the games before he arrived).</p>
<div class="filters"><label>Team <select id="abs-team"><option value="">All teams</option>${tOpts}</select></label></div>
<div class="scroll"><table class="rtab sortable" id="abs-t"><thead><tr>${sortTh('Player', false)}${sortTh('Team', false)}${sortTh('With him')}${sortTh('Margin with')}${sortTh('Without him')}${sortTh('Margin without')}${sortTh('Difference')}</tr></thead><tbody>${absRows.sort((a, b) => (b.a.m - b.b.m) - (a.a.m - a.b.m)).map((r) => `<tr data-team="${esc(r.t.code)}"${r.t.code === HAP_GAME_CODE ? ' class="hap-row"' : ''}><td data-v="${esc(r.p.name)}"><a href="${playerHref(r.p.id)}">${esc(r.p.name)}</a>${r.joined ? ` <span class="muted small">from round ${r.joined}</span>` : ''}</td><td data-v="${esc(r.t.tv)}">${esc(r.t.tv)}</td>${td(r.a.w / (r.a.w + r.a.l), `${r.a.w}–${r.a.l}`)}${td(r.a.m, sg(r.a.m))}${td(r.b.w / (r.b.w + r.b.l), `${r.b.w}–${r.b.l}`)}${td(r.b.m, sg(r.b.m))}${td(r.a.m - r.b.m, `<strong>${sg(r.a.m - r.b.m)}</strong>`)}</tr>`).join('')}</tbody></table></div>
<p class="muted small">Only players who missed at least one game. A few games without a player are a small sample — read it together with the opponents of those games.</p></section></div>
<script>(() => { const s = document.getElementById('abs-team'); const f = () => document.querySelectorAll('#abs-t tbody tr').forEach((r) => { r.hidden = s.value && r.dataset.team !== s.value; }); s.onchange = f; f(); })();</script>`, HOME,
    cover({ kicker: esc(roundLine), title: 'Luck & absences', lede: 'Who is winning more (or less) than their points say, who is getting lucky shooting, and how every team does with and without its key players.' }));
  console.log(`✓ Luck & absences: ${absRows.length} player absences`);
}
const sgn2 = (v) => (v == null || !Number.isFinite(v) ? '–' : Math.abs(v) < 0.05 ? '0.0' : (v > 0 ? '+' : '−') + Math.abs(v).toFixed(1));
// ---- Matchup planner (impact-based) and the automatic written scouting report, for every team (EuroLeague & Winner League) ----
if (IMPACT && IMPACT_OD && (LEAGUE === 'el' || LEAGUE === 'il')) {
  const GMX = INS?.GM;
  const top5 = (code) => { const l = (PBP?.lineups || []).filter((x) => x.team === code).sort((a, b) => b.secs - a.secs)[0]; return l ? l.ids : null; };
  const PJ = { home: +IMPACT_OD.homeEdge.toFixed(2), hap: HAP_GAME_CODE, teams: {} };
  for (const t of teams) {
    const R = players.filter((p) => p.team === t.code && p.gp >= 1).sort((a, b) => b.totalMin - a.totalMin);
    PJ.teams[t.code] = { name: titleCase(t.name), players: R.map((p) => [p.id, p.name, +(IMPACT_OD.o.get(p.id) ?? 0).toFixed(2), +(IMPACT_OD.d.get(p.id) ?? 0).toFixed(2), +p.mpg.toFixed(1), IMPACT_OD.o.has(p.id) ? 1 : 0]), top: top5(t.code), close: GMX?.closingFive(t.code)?.ids || null };
  }
  const nx = upcoming.find((u) => u.h.code === HAP_GAME_CODE || u.a.code === HAP_GAME_CODE), nOpp = nx ? (nx.h.code === HAP_GAME_CODE ? nx.a.code : nx.h.code) : null;
  PJ.next = nOpp; PJ.nextHome = nx ? nx.h.code === HAP_GAME_CODE : null;
  writePage('matchup-planner.html', 'Matchup planner', `<section class="card"><div id="mp-app"><p class="muted">Loading…</p></div></section>
<section class="card"><h2>How it works</h2><p class="muted">Each player’s offensive and defensive impact (O-RAPM and D-RAPM, points per 100 possessions against an average player, adjusted for teammates and opponents) from the <a href="impact.html">Impact ratings</a>. A five’s offense = the sum of its players’ offensive impact; the predicted margin = our offense − their defense, minus (their offense − our defense), plus home court (${sgn2(IMPACT_OD.homeEdge)} per 100 in this season’s data). Players with too few possessions count as 0 (average) and are marked *. A guide to compare options, not a promise: impact numbers after one season are still noisy.</p></section>
<script type="application/json" id="mp-data">${JSON.stringify(PJ).replace(/</g, '\\u003c')}</script>`, HOME,
    cover({ kicker: esc(roundLine), title: 'Matchup planner', lede: 'Pick our five and theirs: the predicted margin per 100 possessions, where it comes from, and the best five we have against their closing five.' }),
    { scripts: `<script src="planner.js?v=${assetVersion()}" defer></script>` });
  copyFileSync('static/planner.js', join(OUT, 'planner.js'));

  // ---------- automatic written scouting report ----------
  const M = [['Pace', 'pace', null, 1], ['Offensive rating', 'ortg', 1, 1], ['Defensive rating', 'drtg', 0, 1], ['eFG%', 'efg', 1, 1], ['Opponents’ eFG%', 'efgD', 0, 1], ['Turnovers / 100', 'tov100', 0, 1], ['Forced turnovers / 100', 'tov100D', 1, 1], ['Offensive rebound %', 'orebPct', 1, 1], ['Defensive rebound %', 'drebPct', 1, 1], ['Free-throw rate', 'ftr', 1, 1], ['Opponents’ free-throw rate', 'ftrD', 0, 1], ['Three-point rate', 'threeRate', null, 1], ['3P%', 'threePct', 1, 1], ['Opponents’ 3P%', 'threePctD', 0, 1]];
  const rankOf = (k, hi, code) => { const v = teams.map((t) => [t.code, t[k]]).sort((a, b) => (hi === 0 ? a[1] - b[1] : b[1] - a[1])); return 1 + v.findIndex(([c]) => c === code); };
  const N = teams.length;
  const nmP = (id) => nameOf.get(id) || players.find((p) => p.id === id)?.name || id;
  for (const t of teams) {
    if (t.code === HAP_GAME_CODE) continue;
    const ON = titleCase(t.name), rk = (k, hi) => rankOf(k, hi, t.code);
    const ranked = M.filter(([, , hi]) => hi != null).map(([l, k, hi, dp]) => ({ l, k, v: t[k], r: rk(k, hi), dp }));
    const strong = ranked.slice().sort((a, b) => a.r - b.r).slice(0, 3), weak = ranked.slice().sort((a, b) => b.r - a.r).slice(0, 3);
    const style = [`plays at the ${ord(rk('pace', 1))}-fastest pace (${t.pace.toFixed(1)} possessions per 40)`, `takes ${t.threeRate.toFixed(0)}% of its shots from three (${ord(rk('threeRate', 1))} most)`, `scores ${t.ortg.toFixed(1)} and allows ${t.drtg.toFixed(1)} per 100 possessions (${ord(rk('ortg', 1))} offense, ${ord(rk('drtg', 0))} defense)`];
    const R = players.filter((p) => p.team === t.code && p.gp >= 2).sort((a, b) => b.totalMin - a.totalMin).slice(0, 8);
    const lt = GMX?.late(t.code), at = GMX?.ato(t.code), cf = GMX?.closingFive(t.code), tf = top5(t.code), ks = keysFor(t.code);
    const lateTop = lt && lt.n ? [...lt.fin.entries()].sort((a, b) => b[1].n - a[1].n).slice(0, 2).map(([id, f]) => `${esc(nmP(id))} (${Math.round(100 * f.n / lt.n)}%)`).join(' and ') : null;
    const rot = PBP ? rotationOf(pbpOk, t.code) : null;
    const body = `<section class="card"><h2>Who they are</h2><p class="lead">${esc(ON)} (${t.w}–${t.l}) ${style.join(', ')}.</p>
<div class="split-2"><div><h3 class="pos">Best at (league rank)</h3><ul>${strong.map((x) => `<li><strong>${esc(x.l)}</strong>: ${x.v.toFixed(x.dp)} — ${ord(x.r)} of ${N}</li>`).join('')}</ul></div><div><h3 class="neg">Worst at (league rank)</h3><ul>${weak.map((x) => `<li><strong>${esc(x.l)}</strong>: ${x.v.toFixed(x.dp)} — ${ord(x.r)} of ${N}</li>`).join('')}</ul></div></div></section>
<p class="no-print"><button type="button" class="btn" onclick="window.print()">Download the PDF pack</button> <a class="btn ghost" href="pregame-report.html?team=${safe(t.code)}">📋 Pre-game scouting report (printed report)</a></p>
${rematchHtml(t.code)}
${ks.length ? `<section class="card"><h2>Keys to beat them</h2><ol class="ud">${ks.map((x) => `<li>${keyText(x, ON)}</li>`).join('')}</ol></section>` : ''}
<section class="card"><h2>Their players</h2><div class="scroll"><table class="rtab"><thead><tr><th>Player</th><th class="num">MIN</th><th class="num">PTS</th><th class="num">3P%</th><th class="num">3PA</th><th class="num">FT%</th><th class="num">AST</th><th class="num">TOV</th><th class="num">Off. impact</th><th class="num">Def. impact</th></tr></thead><tbody>${R.map((p) => { const s = p.totals, o = IMPACT_OD.o.get(p.id), d = IMPACT_OD.d.get(p.id); return `<tr data-pname="${esc(pkey(p.name))}"><td><a href="${playerHref(p.id)}">${esc(p.name)}</a></td><td class="num">${p.mpg.toFixed(1)}</td><td class="num"><strong>${p.ppg.toFixed(1)}</strong></td><td class="num">${s.fga3 >= 10 ? (100 * s.fgm3 / s.fga3).toFixed(0) + '%' : '–'}</td><td class="num">${(s.fga3 / p.gp).toFixed(1)}</td><td class="num">${s.fta >= 8 ? (100 * s.ftm / s.fta).toFixed(0) + '%' : '–'}</td><td class="num">${(s.ast / p.gp).toFixed(1)}</td><td class="num">${(s.tov / p.gp).toFixed(1)}</td><td class="num">${o == null ? '–' : sgn2(o)}</td><td class="num">${d == null ? '–' : sgn2(d)}</td></tr>`; }).join('')}</tbody></table></div></section>
<section class="card"><h2>Late in games and after timeouts</h2><ul>
${lateTop ? `<li>In the last 2 minutes of close games the ball goes to ${lateTop}; they score <strong>${(lt.pts / lt.n).toFixed(2)}</strong> per possession there (${lt.n} possessions, ${Math.round(100 * (lt.how.Three || 0) / lt.n)}% end in a three).</li>` : ''}
${at && at.n ? `<li>After their own timeouts: <strong>${(at.pts / at.n).toFixed(2)}</strong> points per possession (normally ${(at.base / at.bn).toFixed(2)}), ${at.n} times.</li>` : ''}
${cf ? `<li>Closing five (most minutes in the last 5 minutes of 4th quarters): <strong>${cf.ids.map((id) => esc(nmP(id))).join(', ')}</strong>.</li>` : ''}
${tf ? `<li>Most-used five: ${tf.map((id) => esc(nmP(id))).join(', ')}.</li>` : ''}</ul>
<p class="muted small"><a href="coach-habits.html">Their coach’s habits</a> · <a href="game-management.html">Game management</a> · <a href="matchup-planner.html">Matchup planner</a></p></section>
${rot ? `<section class="card"><h2>When they rest their players</h2>${restStrip(rot)}</section>` : ''}
${probableFiveHtml(t.code)}${oppScheduleHtml(t.code, upcoming.find((u) => (u.h.code === t.code || u.a.code === t.code) && (u.h.code === HAP_GAME_CODE || u.a.code === HAP_GAME_CODE))?.utc?.slice(0, 10))}${oppAlertsHtml(t.code)}${oppChangedHtml(t.code)}${oppFirst5Html(t.code)}${oppBestFivesHtml(t.code)}${oppLateHtml(t.code)}${oppRotationGridHtml(t.code)}${oppHistoryHtml(t.code)}${coachVsHtml(t.code)}${oppFtHtml(t.code)}${oppDefenseHtml(t.code)}${(() => { let N = {}; try { N = IS_EL ? JSON.parse(readFileSync('media/player-notes-el.json', 'utf8')) : {}; } catch { N = {}; } const L = R.filter((p) => N[p.id]?.bullets?.length); return L.length ? `<section class="card pdf-break" id="their-notes"><h2>Their players — scouting notes</h2><div class="notes-grid">${L.map((p) => `<div><h3>${esc(p.name)} <span class="muted small">${p.mpg.toFixed(1)} min · ${p.ppg.toFixed(1)} pts</span></h3><ul>${N[p.id].bullets.map((b) => `<li>${esc(b)}</li>`).join('')}</ul></div>`).join('')}</div><p class="muted small">From media research and this season’s numbers — see <a href="characteristics.html?team=${esc(t.code)}">Player characteristics</a>.</p></section>` : ''; })()}
<p class="muted small">Written automatically from this season’s ${esc(LEAGUE === 'il' ? 'Winner League' : 'EuroLeague')} data after every round; the video staff add the clips.</p>`;
    writePage(`scouting-report-${safe(t.code)}.html`, `Scouting report — ${ON}`, body, HOME,
      cover({ kicker: 'Automatic scouting report', title: ON, lede: `${t.w}–${t.l} · ${ord(rk('ortg', 1))} offense, ${ord(rk('drtg', 0))} defense — identity, strengths and weaknesses, keys, players, late-game options and closing five.` }));
  }
  const list = teams.filter((t) => t.code !== HAP_GAME_CODE).sort((a, b) => (a.code === nOpp ? -1 : b.code === nOpp ? 1 : titleCase(a.name).localeCompare(titleCase(b.name))));
  writePage('scouting-reports.html', 'Scouting reports', `<section class="card"><h2>Automatic scouting report for every team</h2><ul class="ud">${list.map((t) => `<li><a href="scouting-report-${safe(t.code)}.html">${badge(t.code, t.tv)} ${esc(titleCase(t.name))}</a>${t.code === nOpp ? ' <span class="chip">next opponent</span>' : ''}</li>`).join('')}</ul></section>`, HOME,
    cover({ kicker: esc(roundLine), title: 'Scouting reports', lede: 'A written report on every opponent, rebuilt after every round.' }));
  console.log(`✓ Matchup planner and ${list.length} scouting reports`);
}
// =====================================================================================================
// Night batch (Dec 2026): on/off & combinations, game swings, shot-making, defense, player of the game,
// practice focus & trend alerts, compare two games. EuroLeague and Winner League (each in its own build).
// =====================================================================================================
const NB = (() => {
  if (!HAP_GAME_CODE || !PBP) return null;
  const HC = HAP_GAME_CODE, NM = new Map(players.map((p) => [p.id, p.name]));
  const nm = (id) => esc(NM.get(id) || id || '');
  const last = (id) => esc(String(NM.get(id) || id || '').split(' ').slice(-1)[0]);
  const sd = (g, c) => (g.home.code === c ? 'H' : g.away.code === c ? 'A' : null);
  const PER = pbpOk.map((e) => { const raw = rawPbp.get(e.game.gameCode); return raw ? { g: e.game, plays: playLog(e.game, raw).plays, st: e.stints } : null; }).filter(Boolean);
  const HG = PER.filter((x) => sd(x.g, HC)).sort((a, b) => a.g.date.localeCompare(b.g.date));
  const pv = (t) => (t === '2FGM' ? 2 : t === '3FGM' ? 3 : t === 'FTM' ? 1 : 0);
  const sg = (v, dp = 1) => (v == null || !Number.isFinite(v) ? '–' : Math.abs(v) < 0.05 ? '0.0' : (v > 0 ? '+' : '−') + Math.abs(v).toFixed(dp));
  const per100 = (pf, pa, poss) => (poss > 0 ? 100 * (pf - pa) / poss : null);
  const cls = (v) => (v == null ? '' : v > 0.05 ? 'pos' : v < -0.05 ? 'neg' : '');
  const oppOf = (g) => (g.home.code === HC ? g.away : g.home), meOf = (g) => (g.home.code === HC ? g.home : g.away);
  const clkS = (p, c) => `${p <= 4 ? 'Q' + p : 'OT' + (p > 5 ? p - 4 : '')} ${c}`;
  const gLink = (g) => `<a href="${gameHref(g.gameCode)}">${esc(fmtDate(g.date))} ${g.home.code === HC ? 'vs' : '@'} ${esc(oppOf(g).tv)}</a>`;
  const res = (g) => { const a = meOf(g).score, b = oppOf(g).score; return `<span class="${a > b ? 'pos' : 'neg'}"><strong>${a > b ? 'W' : 'L'} ${a}–${b}</strong></span>`; };
  const isC = (id) => /^c/i.test(String(posOf.get(id) || ''));
  const HP = players.filter((p) => p.team === HC);
  const printBtn = `<p class="no-print"><button type="button" class="btn" onclick="window.print()">Download PDF / print</button></p>`;
  const out = {};

  // ---------- 1+3+B5. On/off, pairs, trios, big/small, bench units ----------
  {
    const OO = HP.map((p) => ({ p, o: onOffOf(p.id), imp: IMPACT_OD ? { o: IMPACT_OD.o.get(p.id), d: IMPACT_OD.d.get(p.id) } : null, raw: PBP.onoff.get(p.id) })).filter((x) => x.o && x.raw);
    const r1 = (x, k) => (x.poss > 0 ? 100 * x[k] / x.poss : null);
    const rows = OO.sort((a, b) => b.o.onMin - a.o.onMin).map(({ p, o, imp, raw }) => { const off = { poss: raw.teamTot.poss - raw.on.poss, pf: raw.teamTot.pf - raw.on.pf, pa: raw.teamTot.pa - raw.on.pa }, small = raw.on.poss < 200;
      return `<tr${small ? ' class="muted"' : ''}><td><a href="${playerHref(p.id)}">${esc(p.name)}</a>${small ? ' *' : ''}</td><td class="num">${Math.round(o.onMin)}</td><td class="num">${r1(raw.on, 'pf')?.toFixed(1) ?? '–'}</td><td class="num">${r1(raw.on, 'pa')?.toFixed(1) ?? '–'}</td><td class="num ${cls(o.onNet)}">${sg(o.onNet)}</td><td class="num">${r1(off, 'pf')?.toFixed(1) ?? '–'}</td><td class="num">${r1(off, 'pa')?.toFixed(1) ?? '–'}</td><td class="num ${cls(o.offNet)}">${sg(o.offNet)}</td><td class="num ${cls(o.swing)}"><strong>${sg(o.swing)}</strong></td><td class="num ${cls(imp?.o)}">${sg(imp?.o)}</td><td class="num ${cls(imp?.d)}">${sg(imp?.d)}</td></tr>`; }).join('');
    const mx = Math.max(1, ...OO.filter((x) => x.o.swing != null).map((x) => Math.abs(x.o.swing)));
    const bars = OO.filter((x) => x.o.swing != null).sort((a, b) => b.o.swing - a.o.swing).map(({ p, o, raw }) => `<div class="ob-r${raw.on.poss < 200 ? ' light' : ''}"><span>${esc(p.name)}</span><div class="ob-t"><i class="${o.swing >= 0 ? 'p' : 'n'}" style="${o.swing >= 0 ? 'left:50%' : `right:50%`};width:${(50 * Math.abs(o.swing) / mx).toFixed(1)}%"></i></div><b class="${cls(o.swing)}">${sg(o.swing)}</b></div>`).join('');
    // combinations from stints
    const combo = new Map(), units = new Map(), bigs = new Map(), benchStar = new Map();
    for (const x of HG) {
      const s0 = sd(x.g, HC), code = HC, oc = oppOf(x.g).code, starters = new Set(meOf(x.g).players.filter((p) => p.starter).map((p) => p.id));
      for (const s of x.st) {
        const ids = s0 === 'H' ? s.home : s.away, poss = ((s.possH || 0) + (s.possA || 0)) / 2, pf = s.pts[code], pa = s.pts[oc];
        const add = (M, k, extra) => { const o = M.get(k) || { secs: 0, poss: 0, pf: 0, pa: 0, or: 0, dr: 0, oor: 0, odr: 0 }; o.secs += s.secs; o.poss += poss; o.pf += pf; o.pa += pa; const b = s.box?.[code], ob = s.box?.[oc]; if (b && ob) { o.or += b.oreb; o.dr += b.dreb; o.oor += ob.oreb; o.odr += ob.dreb; } M.set(k, o); if (extra) extra(o); };
        const sid = [...ids].sort();
        for (let i = 0; i < sid.length; i++) for (let j = i + 1; j < sid.length; j++) { add(combo, sid[i] + '|' + sid[j]); for (let k = j + 1; k < sid.length; k++) add(combo, sid[i] + '|' + sid[j] + '|' + sid[k]); }
        const nS = sid.filter((id) => starters.has(id)).length; add(units, nS >= 5 ? '5' : nS === 4 ? '4' : nS === 3 ? '3' : '≤2');
        add(bigs, String(Math.min(2, sid.filter(isC).length)));
        if (nS <= 2) for (const id of sid.filter((i) => starters.has(i))) add(benchStar, id);
      }
    }
    const tbl = (list, n, min, label) => { const L = [...combo.entries()].filter(([k]) => k.split('|').length === n).map(([k, o]) => ({ k, o, net: per100(o.pf, o.pa, o.poss) })).filter((x) => x.o.secs / 60 >= min && x.net != null).sort((a, b) => b.net - a.net);
      const tr = (x) => `<tr><td>${x.k.split('|').map(nm).join(' + ')}</td><td class="num">${Math.round(x.o.secs / 60)}</td><td class="num ${cls(x.net)}"><strong>${sg(x.net)}</strong></td></tr>`;
      return { best: L.slice(0, list).map(tr).join(''), worst: L.slice(-list).reverse().filter((x) => !L.slice(0, list).includes(x)).map(tr).join(''), n: L.length }; };
    const P2 = tbl(8, 2, 100), P3 = tbl(8, 3, 50);
    const rebs = (o) => [o.or + o.odr ? 100 * o.or / (o.or + o.odr) : null, o.dr + o.oor ? 100 * o.dr / (o.dr + o.oor) : null];
    const uRow = (label, o) => { if (!o) return ''; const [orp, drp] = rebs(o), ppp = o.poss ? 100 * o.pf / o.poss : null, dpp = o.poss ? 100 * o.pa / o.poss : null; return `<tr><td>${label}</td><td class="num">${Math.round(o.secs / 60)}</td><td class="num">${ppp?.toFixed(1) ?? '–'}</td><td class="num">${dpp?.toFixed(1) ?? '–'}</td><td class="num ${cls(ppp - dpp)}"><strong>${sg(ppp - dpp)}</strong></td><td class="num">${orp?.toFixed(1) ?? '–'}%</td><td class="num">${drp?.toFixed(1) ?? '–'}%</td></tr>`; };
    const uHead = `<thead><tr><th></th><th class="num">Min</th><th class="num">Off. rating</th><th class="num">Def. rating</th><th class="num">Net</th><th class="num">OREB%</th><th class="num">DREB%</th></tr></thead>`;
    const bs = [...benchStar.entries()].filter(([, o]) => o.secs / 60 >= 15).map(([id, o]) => ({ id, o, net: per100(o.pf, o.pa, o.poss) })).sort((a, b) => b.net - a.net);
    const body = `<nav class="hap-toc no-print"><a href="#oo">On/off</a><a href="#pairs">Pairs</a><a href="#trios">Trios</a><a href="#bigs">Big or small</a><a href="#bench">Bench units</a></nav>${printBtn}
<section class="card" id="oo"><h2>On/off — every player</h2><div class="scroll"><table class="rtab"><thead><tr><th>Player</th><th class="num">Min on</th><th class="num">Off. rtg on</th><th class="num">Def. rtg on</th><th class="num">Net on</th><th class="num">Off. rtg off</th><th class="num">Def. rtg off</th><th class="num">Net off</th><th class="num">Swing</th><th class="num">O-RAPM</th><th class="num">D-RAPM</th></tr></thead><tbody>${rows}</tbody></table></div>
<div class="ob">${bars}</div><p class="muted small">Ratings = points per 100 possessions. Swing = net with him on the court minus net with him on the bench (in the games he played). O-/D-RAPM = his own impact after adjusting for teammates and opponents. * = under 200 possessions on court: small sample.</p></section>
<section class="card" id="pairs"><h2>Pairs (100+ minutes together)</h2><div class="split-2"><div><h3 class="pos">Best</h3><table class="rtab"><tbody>${P2.best}</tbody></table></div><div><h3 class="neg">Lowest</h3><table class="rtab"><tbody>${P2.worst}</tbody></table></div></div></section>
<section class="card" id="trios"><h2>Trios (50+ minutes together)</h2>${P3.n ? `<div class="split-2"><div><h3 class="pos">Best</h3><table class="rtab"><tbody>${P3.best}</tbody></table></div><div><h3 class="neg">Lowest</h3><table class="rtab"><tbody>${P3.worst}</tbody></table></div></div>` : '<p class="muted">No trio has 50 minutes together yet.</p>'}<p class="muted small">Net per 100 possessions with all of them on the court together.</p></section>
<section class="card" id="bigs"><h2>Big or small</h2><table class="rtab">${uHead}<tbody>${uRow('No center', bigs.get('0'))}${uRow('One center', bigs.get('1'))}${uRow('Two centers', bigs.get('2'))}</tbody></table><p class="muted small">Center = listed as center in the official roster.</p></section>
<section class="card" id="bench"><h2>Bench units</h2><table class="rtab">${uHead}<tbody>${uRow('All five starters', units.get('5'))}${uRow('Four starters', units.get('4'))}${uRow('Three starters', units.get('3'))}${uRow('Two or fewer starters (second unit)', units.get('≤2'))}</tbody></table>
${bs.length ? `<h3>Which starter works best with the second unit</h3><table class="rtab"><tbody>${bs.map((x) => `<tr><td>${nm(x.id)}</td><td class="num">${Math.round(x.o.secs / 60)} min</td><td class="num ${cls(x.net)}"><strong>${sg(x.net)}</strong></td></tr>`).join('')}</tbody></table><p class="muted small">Minutes with at most two starters on the court, 15+ minutes.</p>` : ''}</section>`;
    writePage(`team-${safe(HC)}-onoff.html`, 'On/off and combinations', body, HOME, cover({ kicker: esc(roundLine), title: 'On/off and combinations', lede: 'Every player on and off the court, the best and worst pairs and trios, big against small lineups, and how the second unit plays.' }));
  }

  // ---------- 4+5+6+B4+B6: game swings ----------
  {
    // comebacks and lost leads (Hapoel) + league table
    const swingsOf = (x, code) => { const s0 = sd(x.g, code); let maxUs = 0, maxThem = 0, tUs = null, tThem = null, lostAfter = null, backAfter = null; let mUsAt = null;
      for (const p of x.plays) { const m = s0 === 'H' ? p[5] - p[6] : p[6] - p[5]; if (m > maxUs) { maxUs = m; tUs = p; } if (-m > maxThem) { maxThem = -m; tThem = p; } }
      return { maxUs, maxThem, tUs, tThem }; };
    const LG = new Map(teams.map((t) => [t.code, { blown: 0, comeback: 0 }]));
    for (const x of PER) for (const code of [x.g.home.code, x.g.away.code]) { const w = swingsOf(x, code), me = code === x.g.home.code ? x.g.home : x.g.away, op = code === x.g.home.code ? x.g.away : x.g.home; const o = LG.get(code); if (!o) continue; if (w.maxUs >= 10 && me.score < op.score) o.blown++; if (w.maxThem >= 10 && me.score > op.score) o.comeback++; }
    const hRows = HG.map((x) => { const w = swingsOf(x, HC), won = meOf(x.g).score > oppOf(x.g).score; return { x, w, won }; });
    const lost = hRows.filter((r) => r.w.maxUs >= 8 && !r.won), back = hRows.filter((r) => r.w.maxThem >= 8 && r.won), close = hRows.filter((r) => r.w.maxUs >= 8 && r.won && r.w.maxThem >= 1);
    const stretch = (x, from, sign) => { // points from the moment of the max lead until the end
      const s0 = sd(x.g, HC); let a = 0, b = 0, to = 0, ms = 0; for (const p of x.plays) { if (p[7] <= from[7]) continue; const v = pv(p[4]); if (p[2] === s0) { a += v; if (p[4] === 'TO') to++; if (p[4] === '2FGA' || p[4] === '3FGA') ms++; } else b += v; } return { a, b, to, ms }; };
    const lostRows = lost.map(({ x, w }) => { const s = stretch(x, w.tUs); return `<tr><td>${gLink(x.g)}</td><td class="num">+${w.maxUs}</td><td>${clkS(w.tUs[0], w.tUs[1])}</td><td class="num">${s.a}–${s.b}</td><td class="num">${s.to}</td><td class="num">${s.ms}</td><td>${res(x.g)}</td></tr>`; }).join('');
    const backRows = back.map(({ x, w }) => { const s = stretch(x, w.tThem); return `<tr><td>${gLink(x.g)}</td><td class="num">−${w.maxThem}</td><td>${clkS(w.tThem[0], w.tThem[1])}</td><td class="num">${s.a}–${s.b}</td><td>${res(x.g)}</td></tr>`; }).join('');
    const lgRows = [...LG.entries()].map(([c, o]) => ({ c, ...o, t: teams.find((t) => t.code === c) })).filter((r) => r.t).sort((a, b) => b.comeback - b.blown - (a.comeback - a.blown)).map((r) => `<tr${r.c === HC ? ' class="hap-row"' : ''}><td>${esc(titleCase(r.t.name))}</td><td class="num">${r.comeback}</td><td class="num">${r.blown}</td></tr>`).join('');
    // reaction after runs (6+ unanswered by the opponent) — the next 3 Hapoel possessions
    let rn = 0, rp = 0, rposs = 0; const stop = new Map(), runList = [];
    let allP = 0, allN = 0;
    for (const x of HG) {
      const s0 = sd(x.g, HC), PO = possessions(x.plays).filter((q) => q.team === s0); allP += PO.reduce((a, q) => a + q.pts, 0); allN += PO.length;
      let run = 0, start = null, counted = false;
      for (let i = 0; i < x.plays.length; i++) { const p = x.plays[i], v = pv(p[4]); if (!v) continue;
        if (p[2] !== s0) { if (!run) { start = p; counted = false; } run += v;
          if (run >= 6 && !counted) { counted = true; const nx = PO.filter((q) => q.t0 >= p[7]).slice(0, 3); rn++; rposs += nx.length; rp += nx.reduce((a, q) => a + q.pts, 0); }
          continue; }
        if (run >= 6) { stop.set(p[3], (stop.get(p[3]) || 0) + 1); runList.push({ g: x.g, run, start, end: p }); }
        run = 0; }
    }
    const stopRows = [...stop.entries()].filter(([id]) => id).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([id, n]) => `<tr><td>${nm(id)}</td><td class="num">${n}</td></tr>`).join('');
    // costly turnovers: opponent possessions that start from our turnover
    const TOP = new Map(), byQ = [0, 0, 0, 0, 0], worst = [];
    let liveN = 0, liveP = 0, deadN = 0, deadP = 0, quickP = 0;
    for (const x of HG) {
      const s0 = sd(x.g, HC), PO = possessions(x.plays);
      for (const q of PO) { if (q.team === s0 || !(q.start === 'steal' || q.start === 'dead' || q.start === 'offfoul')) continue;
        const to = [...x.plays].reverse().find((p) => p[7] <= q.t0 + 0.01 && p[2] === s0 && p[4] === 'TO'); const id = to?.[3];
        const live = q.start === 'steal'; if (live) { liveN++; liveP += q.pts; } else { deadN++; deadP += q.pts; } quickP += q.quick || 0;
        const o = TOP.get(id) || { n: 0, live: 0, pts: 0, quick: 0 }; o.n++; if (live) o.live++; o.pts += q.pts; o.quick += q.quick || 0; TOP.set(id, o);
        const per0 = to ? to[0] : 1; byQ[Math.min(4, per0) - 1] += q.pts;
        if (q.pts >= 2) worst.push({ g: x.g, to, pts: q.pts, quick: q.quick, live }); }
    }
    const topRows = [...TOP.entries()].filter(([id]) => id).sort((a, b) => b[1].pts - a[1].pts).map(([id, o]) => `<tr><td>${nm(id)}</td><td class="num">${o.n}</td><td class="num">${o.live}</td><td class="num"><strong>${o.pts}</strong></td><td class="num">${o.quick}</td><td class="num">${(o.pts / o.n).toFixed(2)}</td></tr>`).join('');
    const worstRows = worst.filter((w) => w.quick >= 2).slice(-12).reverse().map((w) => `<tr><td>${gLink(w.g)}</td><td>${w.to ? clkS(w.to[0], w.to[1]) : '–'}</td><td>${w.to ? nm(w.to[3]) : '–'}</td><td>${w.live ? 'live ball' : 'dead ball'}</td><td class="num"><strong>${w.pts}</strong></td></tr>`).join('');
    // quarters: won/lost, starts of halves, last 2 minutes before halftime
    const Q = [1, 2, 3, 4].map(() => ({ w: 0, l: 0, t: 0, m: 0 })); let st1 = 0, st3 = 0, ht2 = 0, end4 = 0; const nG = HG.length;
    const mAt = (x, t) => { const s0 = sd(x.g, HC); let a = 0, b = 0; for (const p of x.plays) { if (p[7] > t) break; const v = pv(p[4]); if (p[2] === s0) a += v; else if (p[2]) b += v; } return a - b; };
    for (const x of HG) { for (let q = 0; q < 4; q++) { const m = mAt(x, 600 * (q + 1)) - mAt(x, 600 * q); Q[q].m += m; if (m > 0) Q[q].w++; else if (m < 0) Q[q].l++; else Q[q].t++; } st1 += mAt(x, 180); st3 += mAt(x, 1380) - mAt(x, 1200); ht2 += mAt(x, 1200) - mAt(x, 1080); end4 += mAt(x, 2400) - mAt(x, 2280); }
    const qRows = Q.map((o, i) => `<tr><td>Q${i + 1}</td><td class="num">${o.w}–${o.l}${o.t ? ` (${o.t} even)` : ''}</td><td class="num ${cls(o.m)}"><strong>${sg(o.m / nG)}</strong></td></tr>`).join('');
    // shot selection by game state
    const SS = { ahead: { a: 0, a3: 0, m2: 0, m3: 0, fta: 0 }, close: { a: 0, a3: 0, m2: 0, m3: 0, fta: 0 }, behind: { a: 0, a3: 0, m2: 0, m3: 0, fta: 0 } };
    for (const x of HG) { const s0 = sd(x.g, HC); for (const p of x.plays) { if (p[2] !== s0) continue; const m = s0 === 'H' ? p[5] - p[6] : p[6] - p[5], v = pv(p[4]); const pre = m - (v || 0); const k = pre >= 6 ? 'ahead' : pre <= -6 ? 'behind' : 'close'; const o = SS[k];
      if (p[4] === '2FGA' || p[4] === '2FGM') { o.a++; if (p[4] === '2FGM') o.m2++; } else if (p[4] === '3FGA' || p[4] === '3FGM') { o.a++; o.a3++; if (p[4] === '3FGM') o.m3++; } else if (p[4] === 'FTA' || p[4] === 'FTM') o.fta++; } }
    const ssRow = (l, o) => `<tr><td>${l}</td><td class="num">${o.a}</td><td class="num">${o.a ? (100 * o.a3 / o.a).toFixed(0) : '–'}%</td><td class="num">${o.a ? (100 * (o.m2 + 1.5 * o.m3) / o.a).toFixed(1) : '–'}</td><td class="num">${o.a ? (100 * o.fta / o.a).toFixed(0) : '–'}</td></tr>`;
    const body = `<nav class="hap-toc no-print"><a href="#leads">Lost leads & comebacks</a><a href="#runs">After their runs</a><a href="#tov">Costly turnovers</a><a href="#quarters">Quarters</a><a href="#shots">Shot selection</a></nav>${printBtn}
<section class="card" id="leads"><h2>Lost leads and comebacks</h2><h3 class="neg">Lost after leading by 8+</h3>${lostRows ? `<table class="rtab"><thead><tr><th>Game</th><th class="num">Our biggest lead</th><th>When</th><th class="num">From there</th><th class="num">Our TOV</th><th class="num">Our misses</th><th>Result</th></tr></thead><tbody>${lostRows}</tbody></table>` : '<p class="muted">None.</p>'}
<h3 class="pos">Won after trailing by 8+</h3>${backRows ? `<table class="rtab"><thead><tr><th>Game</th><th class="num">Biggest deficit</th><th>When</th><th class="num">From there</th><th>Result</th></tr></thead><tbody>${backRows}</tbody></table>` : '<p class="muted">None.</p>'}
<h3>The league: comebacks from 10+ down and losses after leading by 10+</h3><div class="scroll"><table class="rtab"><thead><tr><th>Team</th><th class="num">Comeback wins</th><th class="num">Lost 10+ leads</th></tr></thead><tbody>${lgRows}</tbody></table></div></section>
<section class="card" id="runs"><h2>After their runs (6–0 or more)</h2><div class="r-tiles"><div><b>${rn}</b><span>runs of 6+ against us</span></div><div><b>${rposs ? (rp / rposs).toFixed(2) : '–'}</b><span>our points per possession in the next 3 possessions once a run reaches 6–0</span></div><div><b>${allN ? (allP / allN).toFixed(2) : '–'}</b><span>our points per possession normally</span></div></div>
${stopRows ? `<h3>Who stops the runs (our first basket after their run)</h3><table class="rtab"><tbody>${stopRows}</tbody></table>` : ''}</section>
<section class="card" id="tov"><h2>Turnovers that cost the most</h2><div class="r-tiles"><div><b>${liveN ? (liveP / liveN).toFixed(2) : '–'}</b><span>their points per live-ball turnover of ours (${liveN})</span></div><div><b>${deadN ? (deadP / deadN).toFixed(2) : '–'}</b><span>per dead-ball turnover (${deadN})</span></div><div><b>${quickP}</b><span>points in the first 8 seconds after our turnovers</span></div></div>
<h3>By player</h3><table class="rtab"><thead><tr><th>Player</th><th class="num">TOV</th><th class="num">Live ball</th><th class="num">Their points</th><th class="num">Fast (8 s)</th><th class="num">Per TOV</th></tr></thead><tbody>${topRows}</tbody></table>
<p>Their points after our turnovers by quarter: ${byQ.slice(0, 4).map((v, i) => `Q${i + 1} <strong>${v}</strong>`).join(' · ')}${byQ[4] ? ` · OT <strong>${byQ[4]}</strong>` : ''}.</p>
${worstRows ? `<h3>Most recent turnovers that became fast points</h3><table class="rtab"><tbody>${worstRows}</tbody></table>` : ''}</section>
<section class="card" id="quarters"><h2>Quarter by quarter</h2><table class="rtab"><thead><tr><th></th><th class="num">Won–lost</th><th class="num">Average margin</th></tr></thead><tbody>${qRows}</tbody></table>
<div class="r-tiles"><div><b class="${cls(st1)}">${sg(st1 / nG)}</b><span>first 3 minutes of the game</span></div><div><b class="${cls(st3)}">${sg(st3 / nG)}</b><span>first 3 minutes after halftime</span></div><div><b class="${cls(ht2)}">${sg(ht2 / nG)}</b><span>last 2 minutes before halftime</span></div><div><b class="${cls(end4)}">${sg(end4 / nG)}</b><span>last 2 minutes of the 4th</span></div></div><p class="muted small">Average points margin per game in each stretch (${nG} games).</p></section>
<section class="card" id="shots"><h2>Shot selection by the score</h2><table class="rtab"><thead><tr><th>When we are</th><th class="num">Shots</th><th class="num">From three</th><th class="num">eFG%</th><th class="num">FT att. per 100 shots</th></tr></thead><tbody>${ssRow('Ahead by 6+', SS.ahead)}${ssRow('Within 5', SS.close)}${ssRow('Behind by 6+', SS.behind)}</tbody></table><p class="muted small">The score just before each shot.</p></section>`;
    writePage(`team-${safe(HC)}-swings.html`, 'Game swings', body, HOME, cover({ kicker: esc(roundLine), title: 'Game swings', lede: 'Leads we lost and comebacks, how we answer their runs, the turnovers that hurt most, quarter by quarter and our shot selection by the score.' }));
  }

  // ---------- 7. Shot-making per player (EuroLeague: needs shot locations) ----------
  if (ALLSHOTS.some((s) => s.z)) {
    const lg = zAggG(ALLSHOTS.filter((s) => s.z)), exp = Object.fromEntries(Object.entries(lg).map(([k, o]) => [k, o.a ? o.pts / o.a : 0]));
    const by = new Map(); for (const s of ALLSHOTS) { if (!s.z) continue; const o = by.get(s.pid) || { n: 0, x: 0, pts: 0, team: s.team }; o.n++; o.x += exp[groupOf(s.z)] || 0; if (s.made) o.pts += s.is3 ? 3 : 2; by.set(s.pid, o); }
    const L = [...by.entries()].filter(([, o]) => o.n >= 60).map(([id, o]) => ({ id, ...o, d: 100 * (o.pts - o.x) / o.n })).sort((a, b) => b.d - a.d);
    const tr = (x, i) => `<tr${x.team === HC ? ' class="hap-row"' : ''} data-team="${esc(x.team)}"><td class="num muted">${i + 1}</td><td><a href="${playerHref(x.id)}">${nm(x.id)}</a></td><td>${esc(x.team)}</td><td class="num">${x.n}</td><td class="num">${(100 * x.x / x.n).toFixed(1)}</td><td class="num">${(100 * x.pts / x.n).toFixed(1)}</td><td class="num ${cls(x.d)}"><strong>${sg(x.d)}</strong></td></tr>`;
    writePage('shot-making.html', 'Shot-making', `<section class="card"><h2>Who makes more (or less) than his shots are worth</h2><p>For every shot, the league’s average points from that zone is the <strong>expected</strong> value. Above zero = he scores more than an average player would from the same spots (great shot-maker, or hot — may cool down). Below zero = the shots are fine but they don’t go in (cold — may improve).</p>
<label class="no-print">Team <select onchange="document.querySelectorAll('#sm tbody tr').forEach(r=>r.hidden=this.value&&r.dataset.team!==this.value)"><option value="">All</option>${teams.map((t) => `<option value="${esc(t.code)}"${t.code === HC ? '' : ''}>${esc(titleCase(t.name))}</option>`).join('')}</select></label>
<div class="scroll"><table class="rtab" id="sm"><thead><tr><th></th><th>Player</th><th>Team</th><th class="num">Shots</th><th class="num">Expected pts / 100 shots</th><th class="num">Actual</th><th class="num">Difference</th></tr></thead><tbody>${L.map(tr).join('')}</tbody></table></div><p class="muted small">Field goals only (no free throws), players with 60+ located shots.</p></section>`, HOME,
      cover({ kicker: esc(roundLine), title: 'Shot-making', lede: 'Expected points from where each player shoots against what he actually scores.' }));
  }

  // ---------- B8. Defensive impact ----------
  {
    const L = players.filter((p) => p.totalMin >= 100).map((p) => { const t = p.totals, m = p.totalMin, df = defOf(p.id); return { p, stl: 40 * t.stl / m, blk: 40 * t.blk / m, pf: 40 * t.pf / m, dreb: 40 * t.dreb / m, drtg: df?.onDrtg ?? null, dsw: df?.defSwing ?? null, d: IMPACT_OD?.d.get(p.id) ?? null }; });
    const rank = (k, hi = true) => { const v = L.map((x) => x[k]).filter((x) => x != null).sort((a, b) => a - b); return (x) => (x == null ? null : Math.round(100 * v.filter((y) => (hi ? y < x : y > x)).length / v.length)); };
    const R = { stl: rank('stl'), blk: rank('blk'), dreb: rank('dreb'), dsw: rank('dsw'), d: rank('d') };
    for (const x of L) { const parts = ['stl', 'blk', 'dreb', 'dsw', 'd'].map((k) => R[k](x[k])).filter((v) => v != null); x.score = parts.length ? parts.reduce((a, b) => a + b, 0) / parts.length : null; }
    L.sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
    writePage('defense.html', 'Defensive impact', `<section class="card"><h2>Defensive impact — every player (100+ minutes)</h2>
<label class="no-print">Team <select onchange="document.querySelectorAll('#df tbody tr').forEach(r=>r.hidden=this.value&&r.dataset.team!==this.value)"><option value="">All</option>${teams.map((t) => `<option value="${esc(t.code)}">${esc(titleCase(t.name))}</option>`).join('')}</select></label>
<div class="scroll"><table class="rtab sortable" id="df"><thead><tr>${['Player', 'Team'].map((h) => `<th><button type="button">${h}</button></th>`).join('')}${['Score', 'STL/40', 'BLK/40', 'DREB/40', 'Fouls/40', 'Def. rtg on court', 'Def. on/off', 'D-RAPM'].map((h) => `<th class="num"><button type="button">${h}</button></th>`).join('')}</tr></thead><tbody>${L.map((x) => `<tr data-team="${esc(x.p.team)}"${x.p.team === HC ? ' class="hap-row"' : ''}><td data-v="${esc(x.p.name)}"><a href="${playerHref(x.p.id)}">${esc(x.p.name)}</a></td><td data-v="${esc(x.p.team)}">${esc(x.p.team)}</td><td class="num" data-v="${x.score ?? -999}"><strong>${x.score == null ? '–' : Math.round(x.score)}</strong></td><td class="num" data-v="${x.stl ?? -999}">${x.stl.toFixed(1)}</td><td class="num" data-v="${x.blk ?? -999}">${x.blk.toFixed(1)}</td><td class="num" data-v="${x.dreb ?? -999}">${x.dreb.toFixed(1)}</td><td class="num" data-v="${x.pf ?? -999}">${x.pf.toFixed(1)}</td><td class="num" data-v="${x.drtg ?? -999}">${x.drtg == null ? '–' : x.drtg.toFixed(1)}</td><td class="num ${cls(x.dsw)}" data-v="${x.dsw ?? -999}">${sg(x.dsw)}</td><td class="num ${cls(x.d)}" data-v="${x.d ?? -999}">${sg(x.d)}</td></tr>`).join('')}</tbody></table></div>
<p class="muted small">Score (0–100) = the average league percentile of steals, blocks, defensive rebounds per 40, defensive on/off (points allowed per 100 with him on the bench minus on the court) and D-RAPM. Tap a column title to sort. Box numbers miss a lot of defense (help, communication, screens) — use with the video.</p></section>`, HOME,
      cover({ kicker: esc(roundLine), title: 'Defensive impact', lede: 'Steals, blocks, rebounds, fouls and what happens to the opponent with each player on the court — in one table.' }));
  }

  // ---------- 9. Player of the game & season race ----------
  {
    const PG = hapGamesAll().map((g) => { const me = meOf(g); const best = me.players.filter((p) => p.min > 0).sort((a, b) => b.pir - a.pir || (b.pm ?? 0) - (a.pm ?? 0) || b.pts - a.pts)[0]; return { g, best }; }).filter((x) => x.best);
    const race = new Map(); for (const { best } of PG) { const o = race.get(best.id) || { n: 0, name: best.name, pir: 0 }; o.n++; o.pir += best.pir; race.set(best.id, o); }
    const R = HP.map((p) => ({ p, n: race.get(p.id)?.n || 0 })).sort((a, b) => b.n - a.n || b.p.pirpg - a.p.pirpg);
    out.potg = new Map(PG.map((x) => [x.g.gameCode, x.best]));
    writePage(`team-${safe(HC)}-potg.html`, 'Player of the game', `<section class="card"><h2>Season race</h2><div class="potg">${R.filter((x) => x.p.gp).map((x, i) => `<div class="potg-r${i === 0 && x.n ? ' lead' : ''}"><span class="num">${i + 1}</span><a href="${playerHref(x.p.id)}">${esc(x.p.name)}</a><span class="potg-b" style="width:${x.n * 26}px"></span><b>${x.n}</b><span class="muted small">PIR ${x.p.pirpg.toFixed(1)}</span></div>`).join('')}</div></section>
<section class="card"><h2>Game by game</h2><table class="rtab"><thead><tr><th>Game</th><th>Result</th><th>Player of the game</th><th class="num">PTS</th><th class="num">REB</th><th class="num">AST</th><th class="num">PIR</th></tr></thead><tbody>${PG.slice().reverse().map(({ g, best }) => `<tr><td>${gLink(g)}</td><td>${res(g)}</td><td><strong>${esc(best.name)}</strong></td><td class="num">${best.pts}</td><td class="num">${best.reb}</td><td class="num">${best.ast}</td><td class="num"><strong>${best.pir}</strong></td></tr>`).join('')}</tbody></table><p class="muted small">Player of the game = highest PIR (ties: plus-minus, then points).</p></section>`, HOME,
      cover({ kicker: esc(roundLine), title: 'Player of the game', lede: 'Hapoel’s best player in every game and the season race.' }));
  }

  // ---------- 8+B7. Practice focus & trend alerts ----------
  {
    const G = hapGamesAll(), ff = (g) => { const me = meOf(g).totals, op = oppOf(g).totals, fga = me.fga2 + me.fga3, ofga = op.fga2 + op.fga3, poss = (t) => t.fga2 + t.fga3 - t.oreb + t.tov + 0.44 * t.fta, P = (poss(me) + poss(op)) / 2;
      return { 'Our shooting (eFG%)': [fga ? 100 * (me.fgm2 + 1.5 * me.fgm3) / fga : 0, 1], 'Opponents’ shooting (eFG%)': [ofga ? 100 * (op.fgm2 + 1.5 * op.fgm3) / ofga : 0, -1], 'Our turnovers per 100': [P ? 100 * me.tov / P : 0, -1], 'Turnovers we force per 100': [P ? 100 * op.tov / P : 0, 1], 'Offensive rebound %': [100 * me.oreb / ((me.oreb + op.dreb) || 1), 1], 'Defensive rebound %': [100 * me.dreb / ((me.dreb + op.oreb) || 1), 1], 'Free throws per 100 shots': [fga ? 100 * me.fta / fga : 0, 1], 'Opponents’ free throws per 100 shots': [ofga ? 100 * op.fta / ofga : 0, -1], 'Our 3P%': [me.fga3 ? 100 * me.fgm3 / me.fga3 : 0, 1], 'Opponents’ 3P%': [op.fga3 ? 100 * op.fgm3 / op.fga3 : 0, -1] }; };
    let focus = [], alerts = [];
    if (G.length >= 5) {
      const L3 = G.slice(0, 3), all = G.map(ff), l3 = L3.map(ff);
      focus = Object.keys(all[0]).map((k) => { const s = all.reduce((a, x) => a + x[k][0], 0) / all.length, r = l3.reduce((a, x) => a + x[k][0], 0) / l3.length, dir = all[0][k][1]; return { k, s, r, bad: (s - r) * dir }; }).sort((a, b) => b.bad - a.bad).filter((x) => x.bad > 0).slice(0, 3);
      for (const p of HP.filter((q) => q.gp >= 5)) {
        const lines = G.map((g) => meOf(g).players.find((q) => q.id === p.id)).filter((q) => q && q.min > 0), l3 = lines.slice(0, 3); if (l3.length < 3) continue;
        const a = (L, f) => L.reduce((s, q) => s + f(q), 0) / L.length, s = p.totals, gp = p.gp;
        const dPts = a(l3, (q) => q.pts) - s.pts / gp, dMin = a(l3, (q) => q.min) - p.mpg, dTov = a(l3, (q) => q.tov) - s.tov / gp;
        const a3 = l3.reduce((x, q) => x + q.fga3, 0), m3 = l3.reduce((x, q) => x + q.fgm3, 0), d3 = a3 >= 6 && s.fga3 >= 15 ? 100 * m3 / a3 - 100 * s.fgm3 / s.fga3 : null;
        const msg = [];
        if (Math.abs(dPts) >= 5) msg.push(`${dPts > 0 ? 'scoring up' : 'scoring down'}: ${a(l3, (q) => q.pts).toFixed(1)} pts in the last 3 (season ${(s.pts / gp).toFixed(1)})`);
        if (d3 != null && Math.abs(d3) >= 15) msg.push(`3P% ${d3 > 0 ? 'hot' : 'cold'}: ${m3}/${a3} in the last 3 (season ${(100 * s.fgm3 / s.fga3).toFixed(0)}%)`);
        if (dTov >= 1.5) msg.push(`turnovers up: ${a(l3, (q) => q.tov).toFixed(1)} per game (season ${(s.tov / gp).toFixed(1)})`);
        if (Math.abs(dMin) >= 6) msg.push(`minutes ${dMin > 0 ? 'up' : 'down'}: ${a(l3, (q) => q.min).toFixed(1)} (season ${p.mpg.toFixed(1)})`);
        if (msg.length) alerts.push({ p, msg, up: dPts > 0 || (d3 ?? 0) > 0 });
      }
    }
    out.focus = { focus, alerts, n: G.length };
    const body = `<section class="card"><h2>Practice focus — the last 3 games against the season</h2>${focus.length ? `<ol class="focus">${focus.map((x) => `<li><strong>${esc(x.k)}</strong>: ${x.r.toFixed(1)} in the last 3 games — season ${x.s.toFixed(1)}</li>`).join('')}</ol>` : '<p class="muted">Nothing is clearly worse in the last 3 games than in the season (or fewer than 5 games played).</p>'}<p class="muted small">The three team numbers that dropped most in the last 3 games compared with the season average.</p></section>
<section class="card"><h2>Player trend alerts</h2>${alerts.length ? `<ul class="ud">${alerts.map((x) => `<li><strong>${esc(x.p.name)}</strong> — ${x.msg.map(esc).join('; ')}</li>`).join('')}</ul>` : '<p class="muted">No big change in the last 3 games.</p>'}<p class="muted small">Rules: points ±5 against his season average, 3P% ±15 points (6+ attempts), turnovers +1.5, minutes ±6.</p></section>`;
    writePage(`team-${safe(HC)}-focus.html`, 'Practice focus and trends', body, HOME, cover({ kicker: esc(roundLine), title: 'Practice focus and trend alerts', lede: 'What dropped in the last three games, and which players are rising or falling.' }));
    writeFileSync(join(OUT, 'focus.json'), JSON.stringify({ league: LEAGUE, focus: focus.map((x) => [x.k, +x.r.toFixed(1), +x.s.toFixed(1)]), alerts: alerts.map((x) => [x.p.name, x.msg]) }));
  }

  // ---------- B10. Compare two games ----------
  {
    const G = hapGamesAll().slice().reverse().map((g) => { const me = meOf(g), op = oppOf(g), t = me.totals, o = op.totals, q = (side) => (side.quarters || []);
      return { c: g.gameCode, d: g.date, h: g.home.code === HC, opp: op.tv, on: titleCase(op.name), s: [me.score, op.score], q: [q(me), q(op)], t: [t, o].map((x) => ({ fgm2: x.fgm2, fga2: x.fga2, fgm3: x.fgm3, fga3: x.fga3, ftm: x.ftm, fta: x.fta, oreb: x.oreb, dreb: x.dreb, ast: x.ast, stl: x.stl, blk: x.blk, tov: x.tov, pf: x.pf })), top: me.players.filter((p) => p.min > 0).sort((a, b) => b.pir - a.pir).slice(0, 3).map((p) => [p.name, p.pts, p.pir]) }; });
    writePage('compare-games.html', 'Compare two games', `<section class="card"><div id="cg-app"></div></section><script type="application/json" id="cg-data">${JSON.stringify(G).replace(/</g, '\\u003c')}</script>`, HOME,
      cover({ kicker: esc(roundLine), title: 'Compare two games', lede: 'Pick any two Hapoel games and see every number side by side.' }), { scripts: `<script src="compare-games.js?v=${assetVersion()}" defer></script>` });
    copyFileSync('static/compare-games.js', join(OUT, 'compare-games.js'));
  }
  console.log('✓ Night batch pages (on/off, swings, shot-making, defense, player of the game, focus, compare games)');
  return out;
})();
// ---------- Analytics lab: lead map, starters vs bench by quarter, passer → scorer, pace, second chances ----------
(() => {
  const HC = HAP_GAME_CODE; if (!HC) return;
  const PG = perGames().filter((x) => x.g.home.code === HC || x.g.away.code === HC).sort((a, b) => a.g.date.localeCompare(b.g.date));
  const G0 = hapGamesAll().slice().reverse();
  if (!G0.length) return;
  const ptsOf = (t) => (t === '2FGM' ? 2 : t === '3FGM' ? 3 : t === 'FTM' ? 1 : 0);
  const sideOf = (g) => (g.home.code === HC ? 'H' : 'A');
  const meS = (g) => (g.home.code === HC ? g.home : g.away), opS = (g) => (g.home.code === HC ? g.away : g.home);
  const sg = (x, d = 1) => (x > 0 ? '+' : x < 0 ? '−' : '') + Math.abs(x).toFixed(d);
  const parts = [];

  // 1. lead map — the margin through every game
  if (PG.length) {
    const cell = (x) => { const sd = sideOf(x.g), op = opS(x.g), me = meS(x.g), T = 2400 + Math.max(0, ...x.plays.map((p) => p[0] - 4)) * 300;
      const tm = (p) => { const m = String(p[1] || '').match(/(\d+):(\d+)/), left = m ? +m[1] * 60 + +m[2] : 0; return p[0] <= 4 ? (p[0] - 1) * 600 + (600 - left) : 2400 + (p[0] - 5) * 300 + (300 - left); };
      const pts = [[0, 0]]; for (const p of x.plays) if (ptsOf(p[4])) pts.push([tm(p), sd === 'H' ? p[5] - p[6] : p[6] - p[5]]); pts.sort((a, b) => a[0] - b[0]);
      const mx = Math.max(10, ...pts.map((p) => Math.abs(p[1]))), W = 220, H = 70, X = (t) => (t / T) * W, Y = (m) => H / 2 - (m / mx) * (H / 2 - 4);
      const d = pts.map((p, i) => `${i ? 'L' : 'M'}${X(p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`).join('');
      // biggest drop inside one quarter
      let drop = null; for (let q = 0; q < 4; q++) { const Q = pts.filter((p) => p[0] >= q * 600 && p[0] <= (q + 1) * 600); if (Q.length < 2) continue; let hi = -99, worst = 0; for (const p of Q) { hi = Math.max(hi, p[1]); worst = Math.min(worst, p[1] - hi); } if (worst <= -8 && (!drop || worst < drop[1])) drop = [q + 1, worst]; }
      const won = me.score > op.score;
      return `<a class="lm ${won ? 'w' : 'l'}" href="${gameHref(x.g.gameCode)}"><span class="lm-h"><b>${won ? 'W' : 'L'} ${me.score}–${op.score}</b> ${sd === 'H' ? 'vs' : '@'} ${esc(op.tv)} <small>${esc(fmtDate(x.g.date))}</small></span>
<svg viewBox="0 0 ${W} ${H}" width="100%" height="${H}" preserveAspectRatio="none"><rect width="${W}" height="${H / 2}" fill="rgba(26,127,55,.06)"/><rect y="${H / 2}" width="${W}" height="${H / 2}" fill="rgba(200,16,46,.06)"/>${[1, 2, 3].map((q) => `<line x1="${X(q * 600)}" x2="${X(q * 600)}" y1="0" y2="${H}" stroke="#ddd"/>`).join('')}<line x1="0" x2="${W}" y1="${H / 2}" y2="${H / 2}" stroke="#bbb"/><path d="${d}" fill="none" stroke="${won ? '#1a7f37' : '#c8102e'}" stroke-width="1.8"/></svg>
${drop ? `<span class="lm-d">Q${drop[0]}: a ${-drop[1]}-point swing against us</span>` : '<span class="lm-d ok">No big swing against us</span>'}</a>`; };
    const fades = [0, 0, 0, 0]; for (const x of PG) { const sd = sideOf(x.g); for (let q = 0; q < 4; q++) { let a = 0, b = 0; for (const p of x.plays) { if (p[0] !== q + 1) continue; const v = ptsOf(p[4]); if (!v) continue; if (p[2] === sd) a += v; else b += v; } if (b - a >= 6) fades[q]++; } }
    parts.push(`<section class="card" id="leadmap"><h2>Lead and deficit, game by game</h2><p class="muted">Green above the line = we lead. Each box is one game; click for the game page. Below each: the biggest run against us inside one quarter.</p>
<p>Quarters we lost by 6 or more: ${fades.map((n, q) => `<strong>Q${q + 1}</strong> ${n}`).join(' · ')} (of ${PG.length} games).</p><div class="lm-grid">${PG.slice().reverse().map(cell).join('')}</div></section>`);
  }

  // 2. starters vs bench, quarter by quarter (points), us and them
  if (PG.length) {
    const acc = { us: [[0, 0], [0, 0], [0, 0], [0, 0]], them: [[0, 0], [0, 0], [0, 0], [0, 0]] };
    for (const x of PG) { const sd = sideOf(x.g), st = new Set([...meS(x.g).players, ...opS(x.g).players].filter((p) => p.starter).map((p) => p.id));
      for (const p of x.plays) { const v = ptsOf(p[4]); if (!v || p[0] > 4) continue; const who = p[2] === sd ? 'us' : 'them'; acc[who][p[0] - 1][st.has(p[3]) ? 0 : 1] += v; } }
    const n = PG.length, f = (v) => (v / n).toFixed(1);
    parts.push(`<section class="card" id="bench-q"><h2>Starters and bench, quarter by quarter</h2><p class="muted">Points per game scored by the starters and by the bench in each quarter — ours and the opponent’s.</p>
<div class="scroll"><table class="rtab"><thead><tr><th></th>${[1, 2, 3, 4].map((q) => `<th class="num">Q${q}</th>`).join('')}<th class="num">Total</th></tr></thead><tbody>
${[['Our starters', 'us', 0], ['Their starters', 'them', 0], ['Our bench', 'us', 1], ['Their bench', 'them', 1]].map(([l, w, i]) => `<tr><td>${l}</td>${acc[w].map((q) => `<td class="num">${f(q[i])}</td>`).join('')}<td class="num"><strong>${f(acc[w].reduce((a, q) => a + q[i], 0))}</strong></td></tr>`).join('')}
<tr><td><strong>Bench difference</strong></td>${[0, 1, 2, 3].map((q) => { const d = (acc.us[q][1] - acc.them[q][1]) / n; return `<td class="num ${d >= 0 ? 'pos' : 'neg'}">${sg(d)}</td>`; }).join('')}<td class="num"><strong>${sg((acc.us.reduce((a, q) => a + q[1], 0) - acc.them.reduce((a, q) => a + q[1], 0)) / n)}</strong></td></tr></tbody></table></div></section>`);
  }

  // 3. passer → scorer pairs
  if (PG.length) {
    const M = new Map(), nm = (id) => nameOf.get(id) || id;
    for (const x of PG) { const sd = sideOf(x.g), L = x.plays;
      for (let i = 0; i < L.length; i++) { const p = L[i]; if (p[2] !== sd || p[4] !== 'AS' || !p[3]) continue;
        for (let j = i - 1; j >= Math.max(0, i - 3); j--) { const q = L[j]; if (q[2] === sd && (q[4] === '2FGM' || q[4] === '3FGM') && Math.abs(q[7] - p[7]) <= 2 && q[3]) { const k = p[3] + '>' + q[3], o = M.get(k) || { a: p[3], s: q[3], n: 0, pts: 0, t3: 0 }; o.n++; o.pts += q[4] === '3FGM' ? 3 : 2; if (q[4] === '3FGM') o.t3++; M.set(k, o); break; } } } }
    const L = [...M.values()].sort((a, b) => b.pts - a.pts).slice(0, 20);
    const byP = new Map(); for (const o of M.values()) { const e = byP.get(o.a) || { n: 0, pts: 0, t: new Set() }; e.n += o.n; e.pts += o.pts; e.t.add(o.s); byP.set(o.a, e); }
    if (L.length) parts.push(`<section class="card" id="pairs"><h2>Who creates for whom</h2><p class="muted">Assisted baskets by passer and scorer, all season.</p><div class="pair-wrap"><div class="scroll"><table class="rtab"><thead><tr><th>Passer → scorer</th><th class="num">Baskets</th><th class="num">Points</th><th class="num">Threes</th></tr></thead><tbody>${L.map((o) => `<tr><td><a href="${playerHref(o.a)}">${esc(nm(o.a))}</a> → <a href="${playerHref(o.s)}">${esc(nm(o.s))}</a></td><td class="num">${o.n}</td><td class="num"><strong>${o.pts}</strong></td><td class="num">${o.t3}</td></tr>`).join('')}</tbody></table></div>
<div class="scroll"><table class="rtab"><thead><tr><th>Creator</th><th class="num">Points created</th><th class="num">Different scorers</th></tr></thead><tbody>${[...byP.entries()].sort((a, b) => b[1].pts - a[1].pts).slice(0, 10).map(([id, e]) => `<tr><td><a href="${playerHref(id)}">${esc(nm(id))}</a></td><td class="num"><strong>${e.pts}</strong></td><td class="num">${e.t.size}</td></tr>`).join('')}</tbody></table></div></div></section>`);
  }

  // 4. pace control — who set the tempo
  {
    const poss = (t) => t.fga2 + t.fga3 - t.oreb + t.tov + 0.44 * t.fta;
    const gp = (g) => (poss(g.home.totals) + poss(g.away.totals)) / 2;
    const teamPace = new Map(); for (const g of games) for (const s of [g.home, g.away]) { const e = teamPace.get(s.code) || [0, 0]; e[0] += gp(g); e[1]++; teamPace.set(s.code, e); }
    const avgP = (c) => { const e = teamPace.get(c); return e ? e[0] / e[1] : null; }, ourAvg = avgP(HC);
    const R = G0.map((g) => { const op = opS(g), me = meS(g), p = gp(g), their = avgP(op.code); const ctrl = Math.abs(p - ourAvg) <= Math.abs(p - their) ? 'us' : 'them'; return { g, p, their, ctrl, won: me.score > op.score, op }; });
    const rec = (f) => { const L = R.filter(f); return `${L.filter((x) => x.won).length}–${L.filter((x) => !x.won).length}`; };
    parts.push(`<section class="card" id="pace"><h2>Pace control — whose tempo?</h2><p>Our average: <strong>${ourAvg.toFixed(1)}</strong> possessions a game. A game is “ours” when its pace was closer to our average than to the opponent’s.</p>
<p>Record when the game was played at <strong>our</strong> pace: <strong>${rec((x) => x.ctrl === 'us')}</strong> · at <strong>their</strong> pace: <strong>${rec((x) => x.ctrl === 'them')}</strong> · faster than our average: ${rec((x) => x.p > ourAvg)} · slower: ${rec((x) => x.p <= ourAvg)}</p>
<div class="scroll"><table class="rtab"><thead><tr><th>Game</th><th class="num">Pace</th><th class="num">Their usual</th><th>Tempo</th><th>Result</th></tr></thead><tbody>${R.slice().reverse().map((x) => `<tr><td><a href="${gameHref(x.g.gameCode)}">${esc(fmtDate(x.g.date))} ${x.g.home.code === HC ? 'vs' : '@'} ${esc(x.op.tv)}</a></td><td class="num">${x.p.toFixed(1)}</td><td class="num">${x.their ? x.their.toFixed(1) : '–'}</td><td>${x.ctrl === 'us' ? 'Ours' : 'Theirs'}</td><td class="${x.won ? 'pos' : 'neg'}">${x.won ? 'W' : 'L'} ${meS(x.g).score}–${x.op.score}</td></tr>`).join('')}</tbody></table></div></section>`);
  }

  // 5. second chances and loose balls
  if (PG.length) {
    const R = PG.map((x) => { const sd = sideOf(x.g), L = x.plays, sc = { us: 0, them: 0 }, ob = { us: 0, them: 0 };
      for (let i = 0; i < L.length; i++) { const p = L[i]; if (p[4] !== 'O' || (p[2] !== 'H' && p[2] !== 'A')) continue; const w = p[2] === sd ? 'us' : 'them'; ob[w]++;
        for (let j = i + 1; j < L.length && j < i + 12; j++) { const q = L[j]; if (q[2] !== p[2] && ['D', '2FGM', '3FGM', 'FTM', 'ST', 'O'].includes(q[4])) break; if (q[2] === p[2] && ['TO'].includes(q[4])) break; if (q[2] === p[2]) { sc[w] += ptsOf(q[4]); if (q[4] === '2FGM' || q[4] === '3FGM') break; } } }
      return { x, sc, ob, won: meS(x.g).score > opS(x.g).score }; });
    const n = R.length, s = (k, w) => R.reduce((a, r) => a + r[k][w], 0) / n, wonSc = R.filter((r) => r.sc.us >= r.sc.them);
    parts.push(`<section class="card" id="second"><h2>Second chances</h2><p>Per game: offensive rebounds <strong>${s('ob', 'us').toFixed(1)}</strong> (them ${s('ob', 'them').toFixed(1)}) · second-chance points <strong>${s('sc', 'us').toFixed(1)}</strong> (them ${s('sc', 'them').toFixed(1)}). When we won the second-chance battle we are <strong>${wonSc.filter((r) => r.won).length}–${wonSc.filter((r) => !r.won).length}</strong>; when we lost it, <strong>${R.filter((r) => r.sc.us < r.sc.them && r.won).length}–${R.filter((r) => r.sc.us < r.sc.them && !r.won).length}</strong>.</p>
<div class="scroll"><table class="rtab"><thead><tr><th>Game</th><th class="num">Our OREB</th><th class="num">Their OREB</th><th class="num">Our 2nd-chance pts</th><th class="num">Theirs</th><th>Result</th></tr></thead><tbody>${R.slice().reverse().map((r) => `<tr><td><a href="${gameHref(r.x.g.gameCode)}">${esc(fmtDate(r.x.g.date))} ${r.x.g.home.code === HC ? 'vs' : '@'} ${esc(opS(r.x.g).tv)}</a></td><td class="num">${r.ob.us}</td><td class="num">${r.ob.them}</td><td class="num ${r.sc.us >= r.sc.them ? 'pos' : 'neg'}">${r.sc.us}</td><td class="num">${r.sc.them}</td><td class="${r.won ? 'pos' : 'neg'}">${r.won ? 'W' : 'L'}</td></tr>`).join('')}</tbody></table></div><p class="muted small">Second-chance points: what we scored after an offensive rebound until the other team touched the ball. From the play-by-play.</p></section>`);
  }

  // 6. fatigue — how we do the longer a player stays on without a rest
  {
    const E = pbpOk.filter((e) => e.game.home.code === HC || e.game.away.code === HC), B = [[0, 240, '0–4 min'], [240, 480, '4–8 min'], [480, 1e9, '8+ min']];
    const P = new Map(), team = B.map(() => ({ secs: 0, net: 0 }));
    for (const e of E) { const H = e.game.home.code === HC, us = H ? e.game.home.code : e.game.away.code, them = H ? e.game.away.code : e.game.home.code;
      const run = new Map(); let lastPer = null, lastEnd = null;
      for (const st of (e.periodStints || [])) { if (st.period !== lastPer || (lastEnd != null && Math.abs(st.start - lastEnd) > 1)) run.clear(); lastPer = st.period; lastEnd = st.start + st.secs;
        const ids = H ? st.home : st.away, net = (st.pts?.[us] || 0) - (st.pts?.[them] || 0);
        for (const k of [...run.keys()]) if (!ids.includes(k)) run.delete(k);
        for (const id of ids) { const t0 = run.get(id) || 0, b = B.findIndex(([a, z]) => t0 >= a && t0 < z); const o = P.get(id) || B.map(() => ({ secs: 0, net: 0 })); o[b].secs += st.secs; o[b].net += net; P.set(id, o); team[b].secs += st.secs / 5; team[b].net += net / 5; run.set(id, t0 + st.secs); } } }
    const per10 = (x) => (x.secs >= 120 ? (600 * x.net) / x.secs : null), cell = (x) => { const v = per10(x); return v == null ? '<td class="num muted">–</td>' : `<td class="num ${v >= 0 ? 'pos' : 'neg'}">${sg(v)}<br><span class="muted small">${(x.secs / 60).toFixed(0)} min</span></td>`; };
    const L = [...P.entries()].filter(([, o]) => o.reduce((a, x) => a + x.secs, 0) >= 1200).sort((a, b) => b[1].reduce((x, y) => x + y.secs, 0) - a[1].reduce((x, y) => x + y.secs, 0));
    if (L.length) parts.push(`<section class="card" id="fatigue"><h2>Fatigue — the longer he stays on</h2><p class="muted">Team margin per 10 minutes, split by how long the player had already been on the floor without a break (a quarter break counts as a rest). A drop in the last column = time for the sub.</p>
<div class="scroll"><table class="rtab"><thead><tr><th>Player</th>${B.map((b) => `<th class="num">${b[2]} on</th>`).join('')}</tr></thead><tbody><tr><td><strong>Team (5 on the floor)</strong></td>${team.map(cell).join('')}</tr>${L.map(([id, o]) => `<tr><td><a href="${playerHref(id)}">${esc(nameOf.get(id) || id)}</a></td>${o.map(cell).join('')}</tr>`).join('')}</tbody></table></div><p class="muted small">From the play-by-play lineups; needs 2 minutes in a column to show a number.</p></section>`);
  }
  if (!parts.length) return;
  writePage(`team-${safe(HC)}-lab.html`, 'Analytics lab', `<nav class="hap-toc"><a href="#leadmap">Lead map</a><a href="#bench-q">Starters & bench by quarter</a><a href="#pairs">Who creates for whom</a><a href="#pace">Pace control</a><a href="#second">Second chances</a><a href="#fatigue">Fatigue</a></nav>${parts.join('')}`, HOME,
    cover({ kicker: esc(roundLine), title: 'Analytics lab', lede: 'Where games turn, which unit wins each quarter, who creates for whom, whose tempo and the battle for second chances — every Hapoel game this season.' }));
  console.log('✓ Analytics lab');
})();
function hapGamesAll() { return games.filter((g) => g.home.code === HAP_GAME_CODE || g.away.code === HAP_GAME_CODE).sort((a, b) => b.date.localeCompare(a.date)); }

// ---------- opponent helpers for the scouting reports and the game-day pack (B1, B2, B3, A10) ----------
function oppHistoryHtml(oc) {
  const HC = HAP_GAME_CODE; if (!HC) return '';
  const G = games.filter((g) => (g.home.code === HC && g.away.code === oc) || (g.away.code === HC && g.home.code === oc));
  if (!G.length) return `<section class="card" id="vs-us"><h2>Their players against Hapoel</h2><p class="muted">We have not played them yet this season. Earlier seasons are not in our data.</p></section>`;
  const M = new Map(); for (const g of G) { const s = g.home.code === oc ? g.home : g.away; for (const p of s.players) { if (!(p.min > 0)) continue; const o = M.get(p.id) || { name: p.name, n: 0, min: 0, pts: 0, reb: 0, ast: 0, pir: 0, m3: 0, a3: 0 }; o.n++; o.min += p.min; o.pts += p.pts; o.reb += p.reb; o.ast += p.ast; o.pir += p.pir; o.m3 += p.fgm3; o.a3 += p.fga3; M.set(p.id, o); } }
  const sea = new Map(players.map((p) => [p.id, p]));
  const rows = [...M.entries()].sort((a, b) => b[1].pts - a[1].pts).map(([id, o]) => { const s = sea.get(id), d = s ? o.pts / o.n - s.ppg : null; return `<tr><td><a href="${playerHref(id)}">${esc(o.name)}</a></td><td class="num">${o.n}</td><td class="num">${(o.min / o.n).toFixed(1)}</td><td class="num"><strong>${(o.pts / o.n).toFixed(1)}</strong></td><td class="num muted">${s ? s.ppg.toFixed(1) : '–'}</td><td class="num ${d == null ? '' : d >= 4 ? 'neg' : d <= -4 ? 'pos' : ''}">${d == null ? '–' : (d > 0 ? '+' : '−') + Math.abs(d).toFixed(1)}</td><td class="num">${o.m3}/${o.a3}</td><td class="num">${(o.reb / o.n).toFixed(1)}</td><td class="num">${(o.ast / o.n).toFixed(1)}</td><td class="num">${(o.pir / o.n).toFixed(1)}</td></tr>`; }).join('');
  return `<section class="card" id="vs-us"><h2>Their players against Hapoel this season</h2><div class="scroll"><table class="rtab"><thead><tr><th>Player</th><th class="num">G</th><th class="num">MIN</th><th class="num">PTS vs us</th><th class="num">season</th><th class="num">diff</th><th class="num">3P</th><th class="num">REB</th><th class="num">AST</th><th class="num">PIR</th></tr></thead><tbody>${rows}</tbody></table></div><p class="muted small">Red = he scores clearly more against us than usual. Earlier seasons are not in our data.</p></section>`;
}
function perGames() { if (!perGames.v) perGames.v = pbpOk.map((e) => { const raw = rawPbp.get(e.game.gameCode); return raw ? { g: e.game, plays: playLog(e.game, raw).plays } : null; }).filter(Boolean); return perGames.v; }
function oppFtHtml(oc) {
  const M = new Map();
  for (const x of perGames()) { const sdx = x.g.home.code === oc ? 'H' : x.g.away.code === oc ? 'A' : null; if (!sdx) continue;
    for (const p of x.plays) { if (p[2] !== sdx || !(p[4] === 'FTM' || p[4] === 'FTA')) continue; const late = p[0] >= 4 && p[7] >= 2280 && Math.abs(p[5] - p[6]) <= 6; const o = M.get(p[3]) || { m: 0, a: 0, lm: 0, la: 0 }; o.a++; if (p[4] === 'FTM') o.m++; if (late) { o.la++; if (p[4] === 'FTM') o.lm++; } M.set(p[3], o); } }
  const pl = new Map(players.map((p) => [p.id, p]));
  const L = [...M.entries()].filter(([id, o]) => pl.get(id)?.team === oc && o.a >= 6).map(([id, o]) => ({ id, ...o, pc: 100 * o.m / o.a })).sort((a, b) => a.pc - b.pc);
  if (!L.length) return '';
  return `<section class="card" id="late-ft"><h2>Late-game free throws — who to foul, who to avoid</h2><div class="scroll"><table class="rtab"><thead><tr><th>Player</th><th class="num">FT</th><th class="num">FT%</th><th class="num">Last 2 min, within 6</th><th>Verdict</th></tr></thead><tbody>${L.map((x) => `<tr><td>${esc(pl.get(x.id).name)}</td><td class="num">${x.m}/${x.a}</td><td class="num"><strong>${x.pc.toFixed(0)}%</strong></td><td class="num">${x.la ? `${x.lm}/${x.la}` : '–'}</td><td>${x.pc < 65 ? '<span class="pos"><strong>Foul him</strong></span>' : x.pc < 72 ? '<span class="pos">Can foul</span>' : x.pc >= 85 ? '<span class="neg"><strong>Avoid fouling</strong></span>' : ''}</td></tr>`).join('')}</tbody></table></div><p class="muted small">Players with 6+ free throws this season, from the play-by-play.</p></section>`;
}
function oppDefenseHtml(oc) {
  const parts = [];
  if (ALLSHOTS.some((s) => s.z)) {
    const lg = zAggG(ALLSHOTS.filter((s) => s.z)), th = zAggG(ALLSHOTS.filter((s) => s.z && s.opp === oc)), N = ALLSHOTS.filter((s) => s.z && s.opp === oc).length || 1, LN = ALLSHOTS.filter((s) => s.z).length || 1;
    parts.push(`<h3>Where teams score against them</h3><table class="rtab"><thead><tr><th>Zone</th><th class="num">Share of shots against them</th><th class="num">league</th><th class="num">Pts/shot allowed</th><th class="num">league</th></tr></thead><tbody>${ZONES.map(([k, l]) => { const a = th[k], b = lg[k], pa = a.a ? a.pts / a.a : null, pb = b.a ? b.pts / b.a : null; return `<tr><td>${esc(l)}</td><td class="num">${(100 * a.a / N).toFixed(0)}%</td><td class="num muted">${(100 * b.a / LN).toFixed(0)}%</td><td class="num ${pa != null && pb != null ? (pa - pb > 0.06 ? 'pos' : pa - pb < -0.06 ? 'neg' : '') : ''}"><strong>${pa == null ? '–' : pa.toFixed(2)}</strong></td><td class="num muted">${pb == null ? '–' : pb.toFixed(2)}</td></tr>`; }).join('')}</tbody></table><p class="muted small">Green = they allow clearly more there than the league: a zone to attack.</p>`);
    const fb = ALLSHOTS.filter((s) => s.opp === oc), sc2 = (L, f) => L.filter((s) => s.made && f(s)).reduce((a, s) => a + (s.is3 ? 3 : 2), 0), nG = Math.max(1, (() => { const t = teams.find((x) => x.code === oc); return t ? t.w + t.l : 1; })());
    parts.push(`<p>They allow <strong>${(sc2(fb, (s) => s.fb) / nG).toFixed(1)}</strong> fast-break points and <strong>${(sc2(fb, (s) => s.sc) / nG).toFixed(1)}</strong> second-chance points per game (field goals).</p>`);
  }
  // points allowed by position of the scorer
  const pos = { G: 0, F: 0, C: 0 }, lgPos = { G: 0, F: 0, C: 0 }; let n = 0, ln = 0;
  for (const g of games) for (const [me, op] of [[g.home, g.away], [g.away, g.home]]) { ln++; for (const p of op.players) { const k = String(posOf.get(p.id) || '').toUpperCase()[0]; if (lgPos[k] != null) lgPos[k] += p.pts; } if (me.code === oc) { n++; for (const p of op.players) { const k = String(posOf.get(p.id) || '').toUpperCase()[0]; if (pos[k] != null) pos[k] += p.pts; } } }
  if (n) parts.push(`<h3>Points allowed by position</h3><table class="rtab"><thead><tr><th></th><th class="num">Against them per game</th><th class="num">League average</th></tr></thead><tbody>${[['G', 'Guards'], ['F', 'Forwards'], ['C', 'Centers']].map(([k, l]) => { const a = pos[k] / n, b = lgPos[k] / ln; return `<tr><td>${l}</td><td class="num ${a - b > 2 ? 'pos' : a - b < -2 ? 'neg' : ''}"><strong>${a.toFixed(1)}</strong></td><td class="num muted">${b.toFixed(1)}</td></tr>`; }).join('')}</tbody></table>`);
  return parts.length ? `<section class="card" id="their-d"><h2>How they defend</h2>${parts.join('')}</section>` : '';
}
// Probable starting five: who an opponent is most likely to start next, from the latest starting five, recent starts,
// season starts and who has missed recent games. A rule of thumb, not a certainty: injuries are confirmed only by the club.
function probableFive(oc) {
  const G = games.filter((g) => g.home.code === oc || g.away.code === oc).sort((a, b) => b.date.localeCompare(a.date));
  if (G.length < 2) return null;
  const me = (g) => (g.home.code === oc ? g.home : g.away);
  const last = G.slice(0, 5), L = me(G[0]);
  const played = (g, id) => me(g).players.some((p) => p.id === id && p.min > 0);
  const started = (g, id) => me(g).players.some((p) => p.id === id && p.starter);
  const ids = new Set(); for (const g of G.slice(0, 8)) for (const p of me(g).players) if (p.min > 0) ids.add(p.id);
  const cands = [...ids].map((id) => {
    const sAll = G.filter((g) => started(g, id)).length, gpAll = G.filter((g) => played(g, id)).length;
    const s5 = last.filter((g) => started(g, id)).length, gp5 = last.filter((g) => played(g, id)).length;
    let miss = 0; for (const g of G) { if (played(g, id)) break; miss++; }
    // staff rule: a player is counted as available unless he is known to be out (no confirmed injury data here),
    // so a missed game is neutral: his own last game decides 'started last time'.
    const avail = 1, lastPlayed = G.find((g) => played(g, id));
    const base = 0.3 * (lastPlayed && started(lastPlayed, id) ? 1 : 0) + 0.35 * (gp5 ? s5 / gp5 : 0) + 0.35 * (gpAll ? sAll / gpAll : 0);
    const pl = players.find((q) => q.id === id);
    return { id, name: nameOf.get(id) || pl?.name || id, pos: String((() => { try { return posOf.get(id); } catch { return null; } })() || pl?.pos || ''), sAll, gpAll, s5, gp5, miss, lastStart: !!(lastPlayed && started(lastPlayed, id)), score: base * avail };
  }).filter((c) => c.score > 0.02).sort((a, b) => b.score - a.score);
  let five = cands.slice(0, 5), rest = cands.slice(5, 8);
  // staff changes (scouting/starters.json): take players out / put players in, by name or id
  try {
    const O = JSON.parse(readFileSync('scouting/starters.json', 'utf8'))?.[LEAGUE === 'il' ? 'il' : 'el']?.[oc];
    if (O) {
      const hit = (c, k) => c.id === k || String(c.name).toLowerCase() === String(k).toLowerCase();
      const outs = O.out || [], ins = O.in || [];
      five = five.filter((c) => !outs.some((k) => hit(c, k)));
      for (const k of ins) {
        if (five.some((c) => hit(c, k))) { five.find((c) => hit(c, k)).staff = true; continue; }
        let c = cands.find((x) => hit(x, k));
        if (!c) { const pl = players.find((q) => q.team === oc && (q.id === k || String(q.name).toLowerCase() === String(k).toLowerCase())); if (pl) c = { id: pl.id, name: pl.name, pos: String(pl.pos || ''), sAll: 0, gpAll: 0, s5: 0, gp5: 0, miss: 0, lastStart: false, score: 0.5 }; }
        if (c) five.push({ ...c, staff: true });
      }
      const inFive = new Set(five.map((c) => c.id));
      const pool = cands.filter((c) => !inFive.has(c.id) && !outs.some((k) => hit(c, k)));
      while (five.length < 5 && pool.length) five.push(pool.shift());
      five = five.slice(0, 5);
      const used = new Set(five.map((c) => c.id));
      rest = [...cands.filter((c) => !used.has(c.id))].slice(0, 3);
    }
  } catch { /* no staff changes */ }
  const lastFive = L.players.filter((p) => p.starter).map((p) => p.id).sort().join(',');
  const same = five.map((c) => c.id).sort().join(',') === lastFive;
  const conf = five.every((c) => c.score >= 0.75) ? 'High' : five.filter((c) => c.score < 0.45).length >= 2 ? 'Low' : 'Medium';
  const absent = cands.filter((c) => c.miss >= 1 && c.sAll >= 3);
  return { five, rest, conf, same, absent, lastDate: G[0].date, n: G.length };
}
function probableFiveHtml(oc, compact = false) {
  const P = probableFive(oc); if (!P) return '';
  const why = (c) => [c.miss ? (c.lastStart ? 'started his last game' : 'came off the bench in his last game') : c.lastStart ? 'started last game' : 'came off the bench last game', `${c.s5}/${c.gp5} starts in the last 5`, `${c.sAll}/${c.gpAll} this season`, c.miss ? `did not play the last ${c.miss === 1 ? 'game' : c.miss + ' games'} — counted as available (no confirmed injury)` : ''].filter(Boolean).join(' · ');
  const tg = (c) => (c.score >= 0.75 ? ['sure', 'Very likely'] : c.score >= 0.45 ? ['likely', 'Likely'] : ['toss', 'Toss-up']);
  return `<section class="card pf5" id="probable-five"><h2>Probable starting five <span class="pf5-conf c-${P.conf.toLowerCase()}">Confidence: ${P.conf}</span></h2>
<p class="muted small">From their ${P.n} ${LEAGUE === 'il' ? 'Winner League' : 'EuroLeague'} games up to ${esc(fmtDate(P.lastDate))}: the latest starting five, starts in the last 5 games and this season, and who has missed recent games. ${P.same ? 'It is the same five they started last time.' : 'It is <strong>not</strong> the five they started last time — see the reasons.'} Check the league’s injury report before the game.</p>
<ol class="pf5-list">${P.five.map((c) => { const [k, l] = c.staff ? ['sure', 'Staff pick'] : tg(c); return `<li class="pf5-${k}"><span class="pf5-pos">${esc(c.pos ? c.pos[0].toUpperCase() : '')}</span><a href="${playerHref(c.id)}"><strong>${esc(c.name)}</strong></a><span class="pf5-tag">${l}</span>${compact ? '' : `<small>${c.staff ? 'Put in the starting five by the staff · ' : ''}${esc(why(c))}</small>`}</li>`; }).join('')}</ol>
${P.rest.length ? `<p class="small"><strong>Next in line:</strong> ${P.rest.map((c) => `${esc(c.name)} <span class="muted">(${esc(why(c))})</span>`).join(' · ')}</p>` : ''}
${P.absent.length ? `<p class="small neg"><strong>Did not play their last game(s) — still counted as available unless known to be out:</strong> ${P.absent.map((c) => `${esc(c.name)} — ${c.miss === 1 ? 'last game' : 'last ' + c.miss + ' games'} (${c.sAll} starts this season)`).join(' · ')}</p>` : ''}
</section>`;
}
function oppScheduleHtml(oc, beforeDate) {
  const until = beforeDate || new Date().toISOString().slice(0, 10), from = new Date(Date.parse(until) - 10 * 864e5).toISOString().slice(0, 10);
  const G = games.filter((g) => (g.home.code === oc || g.away.code === oc) && g.date >= from && g.date < until).sort((a, b) => a.date.localeCompare(b.date));
  const stars = players.filter((p) => p.team === oc).sort((a, b) => b.totalMin - a.totalMin).slice(0, 4);
  if (!G.length) return `<section class="card" id="their-week"><h2>Their last 10 days</h2><p class="muted">No ${LEAGUE === 'il' ? 'Winner League' : 'EuroLeague'} games in the 10 days before ours. Domestic games are in the rest and travel card when we have them.</p></section>`;
  return `<section class="card" id="their-week"><h2>Their last 10 days (${LEAGUE === 'il' ? 'Winner League' : 'EuroLeague'})</h2><div class="scroll"><table class="rtab"><thead><tr><th>Date</th><th>Game</th><th>Result</th>${stars.map((p) => `<th class="num">${esc(p.name.split(' ').slice(-1)[0])} min</th>`).join('')}</tr></thead><tbody>${G.map((g) => { const me = g.home.code === oc ? g.home : g.away, op = g.home.code === oc ? g.away : g.home; return `<tr><td>${esc(fmtDate(g.date))}</td><td>${g.home.code === oc ? 'vs' : '@'} ${esc(op.tv)}</td><td class="${me.score > op.score ? 'pos' : 'neg'}"><strong>${me.score > op.score ? 'W' : 'L'} ${me.score}–${op.score}</strong></td>${stars.map((s) => { const q = me.players.find((x) => x.id === s.id); return `<td class="num${q && q.min >= 30 ? ' neg' : ''}">${q && q.min > 0 ? Math.round(q.min) : '–'}</td>`; }).join('')}</tr>`; }).join('')}</tbody></table></div><p class="muted small">Red = 30+ minutes. Days between their last game and ours: <strong>${Math.round((Date.parse(until) - Date.parse(G[G.length - 1].date)) / 864e5)}</strong>.</p></section>`;
}

// =====================================================================================================
// Night batch 2: record finder, shooting detail, season review, style matchups, video index & late-game
// library, league risers/fallers, data health, social cards, season booklet, roster watch, staff room data.
// =====================================================================================================
const NB2 = (() => {
  if (!HAP_GAME_CODE) return null;
  const HC = HAP_GAME_CODE, NM = new Map(players.map((p) => [p.id, p.name])), nm = (id) => esc(NM.get(id) || id || '');
  const sd = (g, c) => (g.home.code === c ? 'H' : g.away.code === c ? 'A' : null);
  const meOf = (g, c = HC) => (g.home.code === c ? g.home : g.away), opOf = (g, c = HC) => (g.home.code === c ? g.away : g.home);
  const HGB = games.filter((g) => sd(g, HC)).sort((a, b) => a.date.localeCompare(b.date));
  const PERX = perGames(), HGP = PERX.filter((x) => sd(x.g, HC)).sort((a, b) => a.g.date.localeCompare(b.g.date));
  const pv = (t) => (t === '2FGM' ? 2 : t === '3FGM' ? 3 : t === 'FTM' ? 1 : 0);
  const sg = (v, dp = 1) => (v == null || !Number.isFinite(v) ? '–' : Math.abs(v) < 0.05 ? '0.0' : (v > 0 ? '+' : '−') + Math.abs(v).toFixed(dp));
  const cls = (v) => (v == null ? '' : v > 0.05 ? 'pos' : v < -0.05 ? 'neg' : '');
  const pct = (m, a) => (a ? (100 * m / a).toFixed(1) + '%' : '–');
  const lgName = LEAGUE === 'il' ? 'Winner League' : 'EuroLeague';
  const gl = (g) => `<a href="${gameHref(g.gameCode)}">${esc(fmtDate(g.date))} ${g.home.code === HC ? 'vs' : '@'} ${esc(opOf(g).tv)}</a>`;
  const poss = (t) => t.fga2 + t.fga3 - t.oreb + t.tov + 0.44 * t.fta;
  const HP = players.filter((p) => p.team === HC);

  // ---------- D1. "Our record when…" finder ----------
  {
    const G = HGB.map((g) => { const m = meOf(g), o = opOf(g), P = (poss(m.totals) + poss(o.totals)) / 2, st = (t, s) => ({ pts: s.score, fgm3: t.fgm3, fga3: t.fga3, p3: t.fga3 ? 100 * t.fgm3 / t.fga3 : 0, fg: (t.fga2 + t.fga3) ? 100 * (t.fgm2 + t.fgm3) / (t.fga2 + t.fga3) : 0, efg: (t.fga2 + t.fga3) ? 100 * (t.fgm2 + 1.5 * t.fgm3) / (t.fga2 + t.fga3) : 0, tov: t.tov, oreb: t.oreb, dreb: t.dreb, reb: t.oreb + t.dreb, ast: t.ast, stl: t.stl, fta: t.fta, ftm: t.ftm, pf: t.pf });
      return { d: g.date, c: g.gameCode, h: g.home.code === HC ? 1 : 0, opp: o.tv, w: m.score > o.score ? 1 : 0, mg: m.score - o.score, pace: +P.toFixed(1), us: st(m.totals, m), them: st(o.totals, o), pl: Object.fromEntries(m.players.filter((p) => p.min > 0).map((p) => [p.id, [+p.min.toFixed(1), p.pts, p.fgm3, p.fga3, p.tov, p.reb, p.ast, p.pir, p.starter ? 1 : 0]])) }; });
    const PL = HP.filter((p) => p.gp).sort((a, b) => b.totalMin - a.totalMin).map((p) => [p.id, p.name]);
    writePage('record-finder.html', 'Our record when…', `<section class="card"><div id="rf-app"></div></section><script type="application/json" id="rf-data">${JSON.stringify({ G, PL }).replace(/</g, '\\u003c')}</script>`, HOME,
      cover({ kicker: esc(roundLine), title: 'Our record when…', lede: `Pick conditions — our shooting, their shooting, turnovers, a player’s minutes or points — and see Hapoel’s ${lgName} record and margin when they are true, and when they are not.` }),
      { scripts: `<script src="record-finder.js?v=${assetVersion()}" defer></script>` });
    copyFileSync('static/record-finder.js', join(OUT, 'record-finder.js'));
  }

  // ---------- D4 + D5. Hot hand and free throws in detail ----------
  {
    const S = new Map(); const get = (id) => { if (!S.has(id)) S.set(id, { am: 0, mm: 0, amiss: 0, mmiss: 0, a2: 0, m2: 0, a3: 0, m3: 0, a3m: 0, m3m: 0, ft1a: 0, ft1m: 0, ft2a: 0, ft2m: 0, fhA: 0, fhM: 0, q4a: 0, q4m: 0, homeA: 0, homeM: 0, awayA: 0, awayM: 0, iceA: 0, iceM: 0, lateA: 0, lateM: 0 }); return S.get(id); };
    for (const x of HGP) { const s0 = sd(x.g, HC), prev = new Map(), streak = new Map(), home = s0 === 'H'; let lastTO = null;
      const P = x.plays;
      for (let i = 0; i < P.length; i++) { const p = P[i];
        if (p[4] === 'TOUT' && p[2] && p[2] !== s0) lastTO = p;
        if (p[2] !== s0 || !p[3]) continue; const o = get(p[3]);
        if (/^[23]FG[MA]$/.test(p[4])) { const made = p[4].endsWith('M'), is3 = p[4][0] === '3', pr = prev.get(p[3]), sk = streak.get(p[3]) || 0;
          if (pr === true) { o.am++; if (made) o.mm++; if (is3) { o.a3++; if (made) o.m3++; } } else if (pr === false) { o.amiss++; if (made) o.mmiss++; if (is3) { o.a3m++; if (made) o.m3m++; } }
          if (sk >= 2) { o.a2++; if (made) o.m2++; }
          prev.set(p[3], made); streak.set(p[3], made ? sk + 1 : 0); }
        if (p[4] === 'FTM' || p[4] === 'FTA') { const made = p[4] === 'FTM', prevFt = P[i - 1] && P[i - 1][3] === p[3] && (P[i - 1][4] === 'FTM' || P[i - 1][4] === 'FTA') && P[i - 1][7] === p[7];
          if (prevFt) { o.ft2a++; if (made) o.ft2m++; } else { o.ft1a++; if (made) o.ft1m++; }
          if (p[0] <= 2) { o.fhA++; if (made) o.fhM++; } else if (p[0] >= 4) { o.q4a++; if (made) o.q4m++; }
          if (home) { o.homeA++; if (made) o.homeM++; } else { o.awayA++; if (made) o.awayM++; }
          if (lastTO && Math.abs(lastTO[7] - p[7]) < 1) { o.iceA++; if (made) o.iceM++; }
          if (p[0] >= 4 && p[7] >= 2280 && Math.abs(p[5] - p[6]) <= 6) { o.lateA++; if (made) o.lateM++; } } } }
    const L = HP.filter((p) => S.has(p.id)).sort((a, b) => b.totalMin - a.totalMin);
    const diff = (m1, a1, m2, a2) => (a1 >= 8 && a2 >= 8 ? 100 * m1 / a1 - 100 * m2 / a2 : null);
    const hot = L.map((p) => { const o = S.get(p.id), d = diff(o.mm, o.am, o.mmiss, o.amiss); return `<tr><td>${esc(p.name)}</td><td class="num">${o.mm}/${o.am} <span class="muted small">${pct(o.mm, o.am)}</span></td><td class="num">${o.mmiss}/${o.amiss} <span class="muted small">${pct(o.mmiss, o.amiss)}</span></td><td class="num ${cls(d)}"><strong>${sg(d)}</strong></td><td class="num">${o.m2}/${o.a2} <span class="muted small">${pct(o.m2, o.a2)}</span></td><td class="num">${o.m3}/${o.a3} → ${o.m3m}/${o.a3m}</td></tr>`; }).join('');
    const ft = L.filter((p) => { const o = S.get(p.id); return o.ft1a + o.ft2a >= 6; }).map((p) => { const o = S.get(p.id); return `<tr><td>${esc(p.name)}</td><td class="num">${pct(o.ft1m, o.ft1a)} <span class="muted small">${o.ft1m}/${o.ft1a}</span></td><td class="num">${pct(o.ft2m, o.ft2a)} <span class="muted small">${o.ft2m}/${o.ft2a}</span></td><td class="num">${pct(o.homeM, o.homeA)}</td><td class="num">${pct(o.awayM, o.awayA)}</td><td class="num">${pct(o.fhM, o.fhA)}</td><td class="num">${pct(o.q4m, o.q4a)}</td><td class="num">${o.lateA ? `${o.lateM}/${o.lateA}` : '–'}</td><td class="num">${o.iceA ? `${o.iceM}/${o.iceA}` : '–'}</td></tr>`; }).join('');
    writePage(`team-${safe(HC)}-shooting.html`, 'Hot hand and free throws', `<section class="card"><h2>Hot hand — after a make or a miss</h2><div class="scroll"><table class="rtab"><thead><tr><th>Player</th><th class="num">FG after his make</th><th class="num">FG after his miss</th><th class="num">Difference</th><th class="num">After 2+ makes in a row</th><th class="num">3P after make → after miss</th></tr></thead><tbody>${hot}</tbody></table></div><p class="muted small">His next field-goal attempt in the same game after he made or missed his previous one. Difference shown with 8+ attempts each way. Research on the “hot hand” finds the effect is small; a big positive difference usually means confidence shots, a big negative one that he keeps shooting after makes with harder shots.</p></section>
<section class="card"><h2>Free throws in detail</h2><div class="scroll"><table class="rtab"><thead><tr><th>Player</th><th class="num">1st FT</th><th class="num">2nd / 3rd FT</th><th class="num">Home</th><th class="num">Away</th><th class="num">1st half</th><th class="num">4th + OT</th><th class="num">Last 2 min, within 6</th><th class="num">After their timeout (“icing”)</th></tr></thead><tbody>${ft}</tbody></table></div><p class="muted small">Players with 6+ free throws in games with play-by-play.</p></section>`, HOME,
      cover({ kicker: esc(roundLine), title: 'Hot hand and free throws', lede: 'Who shoots better after a make, and every Hapoel free-throw split: first and second, home and away, early and late, and after an icing timeout.' }));
  }

  // ---------- E4 + E5 + D8. Season review per player ----------
  {
    const lines = (id) => HGB.map((g) => ({ g, q: meOf(g).players.find((p) => p.id === id) }));
    const card = (p) => { const L = lines(p.id).filter((x) => x.q && x.q.min > 0); if (L.length < 3) return ''; const by = L.slice().sort((a, b) => b.q.pir - a.q.pir), best = by[0], worst = by[by.length - 1];
      const row = (x, lab, c) => `<tr><td class="${c}"><strong>${lab}</strong></td><td>${gl(x.g)}</td><td class="num">${Math.round(x.q.min)}</td><td class="num">${x.q.pts}</td><td class="num">${x.q.fgm2 + x.q.fgm3}/${x.q.fga2 + x.q.fga3}</td><td class="num">${x.q.fgm3}/${x.q.fga3}</td><td class="num">${x.q.reb}</td><td class="num">${x.q.ast}</td><td class="num">${x.q.tov}</td><td class="num"><strong>${x.q.pir}</strong></td><td class="small">${meOf(x.g).score > opOf(x.g).score ? 'won' : 'lost'}, ${x.g.home.code === HC ? 'home' : 'away'}</td></tr>`;
      return row(best, '▲ ' + esc(p.name), 'pos') + row(worst, '▼', 'neg'); };
    const bw = HP.sort((a, b) => b.totalMin - a.totalMin).map(card).join('');
    // minutes share vs production share (PIR) and impact
    const tMin = HP.reduce((a, p) => a + p.totalMin, 0), tPir = HP.reduce((a, p) => a + Math.max(0, p.pirpg * p.gp), 0);
    const md = HP.filter((p) => p.totalMin >= 60).map((p) => { const ms = 100 * p.totalMin / tMin, ps = 100 * Math.max(0, p.pirpg * p.gp) / tPir, oo = onOffOf(p.id); return { p, ms, ps, d: ps - ms, sw: oo?.swing ?? null }; }).sort((a, b) => b.d - a.d);
    const mdRows = md.map((x) => `<tr><td>${esc(x.p.name)}</td><td class="num">${x.ms.toFixed(1)}%</td><td class="num">${x.ps.toFixed(1)}%</td><td class="num ${cls(x.d)}"><strong>${sg(x.d)}</strong></td><td class="num ${cls(x.sw)}">${sg(x.sw)}</td><td class="small">${x.d >= 3 && (x.sw ?? 0) > 0 ? '<span class="pos">could play more</span>' : x.d <= -3 && (x.sw ?? 0) < 0 ? '<span class="neg">plays more than he produces</span>' : ''}</td></tr>`).join('');
    // return to play
    const rtp = [];
    for (const p of HP.filter((q) => q.gp >= 3)) { const L = lines(p.id); let i = 0;
      while (i < L.length) { if (L[i].q && L[i].q.min > 0) { i++; continue; } const s = i; while (i < L.length && !(L[i].q && L[i].q.min > 0)) i++; const before = L.slice(0, s).filter((x) => x.q && x.q.min > 0), after = L.slice(i, i + 3).filter((x) => x.q && x.q.min > 0);
        if (before.length >= 2 && s > 0 && i < L.length) { const av = (A, k) => A.reduce((a, x) => a + x.q[k], 0) / (A.length || 1); rtp.push({ p, missed: i - s, back: L[i].g, bMin: av(before, 'min'), aMin: av(after, 'min'), bPts: av(before, 'pts'), aPts: av(after, 'pts'), n: after.length }); } } }
    const rtpRows = rtp.map((r) => `<tr><td>${esc(r.p.name)}</td><td class="num">${r.missed}</td><td>${gl(r.back)}</td><td class="num">${r.bMin.toFixed(1)} → <strong>${r.aMin.toFixed(1)}</strong></td><td class="num">${r.bPts.toFixed(1)} → <strong>${r.aPts.toFixed(1)}</strong></td><td class="num muted">${r.n}</td></tr>`).join('');
    writePage(`team-${safe(HC)}-season.html`, 'Season review by player', `<nav class="hap-toc no-print"><a href="#bw">Best and worst games</a><a href="#md">Minutes vs production</a><a href="#rtp">Return to play</a></nav>
<section class="card" id="bw"><h2>Best and worst game of every player</h2><div class="scroll"><table class="rtab"><thead><tr><th></th><th>Game</th><th class="num">MIN</th><th class="num">PTS</th><th class="num">FG</th><th class="num">3P</th><th class="num">REB</th><th class="num">AST</th><th class="num">TOV</th><th class="num">PIR</th><th></th></tr></thead><tbody>${bw}</tbody></table></div><p class="muted small">By PIR, players with 3+ games.</p></section>
<section class="card" id="md"><h2>Minutes against production</h2><div class="scroll"><table class="rtab"><thead><tr><th>Player</th><th class="num">Share of team minutes</th><th class="num">Share of team PIR</th><th class="num">Difference</th><th class="num">On/off swing</th><th></th></tr></thead><tbody>${mdRows}</tbody></table></div><p class="muted small">A player whose share of production (PIR) is clearly above his share of minutes, and whose team does better with him on the court, may deserve more minutes — and the other way round. PIR does not see most defense; read with the on/off.</p></section>
<section class="card" id="rtp"><h2>Return to play</h2>${rtpRows ? `<div class="scroll"><table class="rtab"><thead><tr><th>Player</th><th class="num">Games missed</th><th>Back in</th><th class="num">Minutes before → first 3 back</th><th class="num">Points before → after</th><th class="num">Games after</th></tr></thead><tbody>${rtpRows}</tbody></table></div>` : '<p class="muted">No player has missed games and come back yet.</p>'}<p class="muted small">Games missed = ${lgName} games without minutes between games he played (injury, rest or coach’s decision — the data does not say which).</p></section>`, HOME,
      cover({ kicker: esc(roundLine), title: 'Season review by player', lede: 'The best and worst game of every player, who plays more or less than he produces, and how players came back after missing games.' }));
  }

  // ---------- E3 + C6 + E7. Style matchups, pace control, turnover types ----------
  {
    const tert = (k) => { const v = teams.map((t) => t[k]).filter(Number.isFinite).sort((a, b) => a - b); return [v[Math.floor(v.length / 3)], v[Math.floor(2 * v.length / 3)]]; };
    const styles = [['Fast teams (pace top third)', 'pace', 'hi'], ['Slow teams (pace bottom third)', 'pace', 'lo'], ['Three-point heavy (3PA rate top third)', 'threeRate', 'hi'], ['Strong on the offensive glass (OREB% top third)', 'orebPct', 'hi'], ['Best offenses (top third)', 'ortg', 'hi'], ['Best defenses (top third)', 'drtg', 'lo'], ['Turnover-forcing defenses (top third)', 'tov100D', 'hi']];
    const rowsSt = styles.map(([l, k, w]) => { const [a, b] = tert(k), ok = (t) => (w === 'hi' ? t[k] >= b : t[k] <= a); const G = HGB.filter((g) => { const t = teams.find((x) => x.code === opOf(g).code); return t && t.code !== HC && ok(t); });
      if (!G.length) return ''; const W = G.filter((g) => meOf(g).score > opOf(g).score).length; let pf = 0, pa = 0, P = 0; for (const g of G) { pf += meOf(g).score; pa += opOf(g).score; P += (poss(meOf(g).totals) + poss(opOf(g).totals)) / 2; }
      return `<tr><td>${esc(l)}</td><td class="num">${W}–${G.length - W}</td><td class="num">${(100 * pf / P).toFixed(1)}</td><td class="num">${(100 * pa / P).toFixed(1)}</td><td class="num ${cls(pf - pa)}"><strong>${sg(100 * (pf - pa) / P)}</strong></td></tr>`; }).join('');
    // pace
    const PG = HGB.map((g) => ({ g, P: (poss(meOf(g).totals) + poss(opOf(g).totals)) / 2, w: meOf(g).score > opOf(g).score, m: meOf(g).score - opOf(g).score })).sort((a, b) => a.P - b.P);
    const third = Math.ceil(PG.length / 3), grp = [['Slowest third', PG.slice(0, third)], ['Middle', PG.slice(third, PG.length - third)], ['Fastest third', PG.slice(PG.length - third)]];
    const paceRows = grp.map(([l, A]) => A.length ? `<tr><td>${l}</td><td class="num">${(A.reduce((a, x) => a + x.P, 0) / A.length).toFixed(1)}</td><td class="num">${A.filter((x) => x.w).length}–${A.filter((x) => !x.w).length}</td><td class="num ${cls(A.reduce((a, x) => a + x.m, 0))}"><strong>${sg(A.reduce((a, x) => a + x.m, 0) / A.length)}</strong></td></tr>` : '').join('');
    const nx = upcoming.find((u) => u.h.code === HC || u.a.code === HC), noc = nx ? (nx.h.code === HC ? nx.a.code : nx.h.code) : null, NT = noc && teams.find((t) => t.code === noc), HT = teams.find((t) => t.code === HC);
    const pr = (k, code) => 1 + teams.slice().sort((a, b) => b[k] - a[k]).findIndex((t) => t.code === code);
    const fastBetter = grp[2][1].length && grp[0][1].length ? grp[2][1].reduce((a, x) => a + x.m, 0) / grp[2][1].length > grp[0][1].reduce((a, x) => a + x.m, 0) / grp[0][1].length : null;
    const advice = NT && HT ? `<p class="lead">Next: <strong>${esc(titleCase(NT.name))}</strong> play at the ${ord(pr('pace', NT.code))}-fastest pace (${NT.pace.toFixed(1)}); we are ${ord(pr('pace', HC))} (${HT.pace.toFixed(1)}). ${fastBetter == null ? '' : fastBetter ? 'We have done better in our faster games — <strong>push the pace</strong>.' : 'We have done better in our slower games — <strong>control the tempo</strong>.'}</p>` : '';
    // turnover types (the play-by-play has no turnover type: we infer offensive fouls and steals)
    const TT = new Map();
    for (const x of HGP) { const s0 = sd(x.g, HC), P = x.plays, PO = possessions(P).filter((q) => q.team !== s0 && q.start === 'steal');
      const stolen = new Set(PO.map((q) => { let k = -1; for (let i = 0; i < P.length; i++) { if (P[i][7] > q.t0 + 0.01) break; if (P[i][2] === s0 && P[i][4] === 'TO') k = i; } return k; }));
      for (let i = 0; i < P.length; i++) { const p = P[i]; if (p[2] !== s0 || p[4] !== 'TO' || !p[3]) continue; const near = P.slice(Math.max(0, i - 3), i + 4).filter((q) => Math.abs(q[7] - p[7]) < 1);
        const kind = stolen.has(i) ? 'st' : near.some((q) => q[4] === 'OF' && q[3] === p[3]) ? 'of' : 'other'; const o = TT.get(p[3]) || { of: 0, st: 0, other: 0 }; o[kind]++; TT.set(p[3], o); } }
    const ttRows = [...TT.entries()].map(([id, o]) => ({ id, ...o, n: o.of + o.st + o.other })).sort((a, b) => b.n - a.n).map((o) => `<tr><td>${nm(o.id)}</td><td class="num"><strong>${o.n}</strong></td><td class="num">${o.st}</td><td class="num">${o.of}</td><td class="num">${o.other}</td><td><span class="tt-bar"><i class="st" style="width:${100 * o.st / o.n}%"></i><i class="of" style="width:${100 * o.of / o.n}%"></i><i class="ot" style="width:${100 * o.other / o.n}%"></i></span></td></tr>`).join('');
    writePage(`team-${safe(HC)}-style.html`, 'Style matchups and pace', `<nav class="hap-toc no-print"><a href="#style">Against each style</a><a href="#pace">Pace</a><a href="#tt">Turnover types</a></nav>
<section class="card" id="style"><h2>How we do against each style of team</h2><table class="rtab"><thead><tr><th>Opponents</th><th class="num">Record</th><th class="num">Our off. rating</th><th class="num">Our def. rating</th><th class="num">Net</th></tr></thead><tbody>${rowsSt}</tbody></table><p class="muted small">Opponents grouped by their season numbers (top or bottom third of the league).</p></section>
<section class="card" id="pace"><h2>Pace control</h2>${advice}<table class="rtab"><thead><tr><th>Our games by pace</th><th class="num">Possessions</th><th class="num">Record</th><th class="num">Avg margin</th></tr></thead><tbody>${paceRows}</tbody></table></section>
<section class="card" id="tt"><h2>Turnovers by type</h2><div class="scroll"><table class="rtab"><thead><tr><th>Player</th><th class="num">TOV</th><th class="num">Stolen</th><th class="num">Offensive fouls</th><th class="num">Other</th><th><span class="tt-key"><i class="st"></i>stolen <i class="of"></i>offensive foul <i class="ot"></i>other</span></th></tr></thead><tbody>${ttRows}</tbody></table></div><p class="muted small">The official play-by-play does not say what kind of turnover it was. We can tell when the ball was stolen and when it was an offensive foul; “other” = bad passes out of bounds, travelling, 3 seconds, shot clock and other violations together.</p></section>`, HOME,
      cover({ kicker: esc(roundLine), title: 'Style matchups and pace', lede: 'Our results against fast, slow, shooting and rebounding teams, whether we win faster or slower games, and our turnovers by type.' }));
  }

  // ---------- C5 + E1. Video index and late-game library ----------
  {
    const label = (t) => PLAY_LABEL[t] || t;
    const keep = new Set(['2FGM', '2FGA', '3FGM', '3FGA', 'FTM', 'FTA', 'O', 'D', 'AS', 'TO', 'ST', 'FV', 'AG', 'CM', 'CMU', 'CMT', 'OF', 'RV', 'TOUT', 'IN', 'OUT', 'CCH']);
    const GI = HGP.map((x) => ({ d: x.g.date, opp: opOf(x.g).tv, h: x.g.home.code === HC ? 1 : 0, c: x.g.gameCode }));
    const rows = []; HGP.forEach((x, gi) => { const s0 = sd(x.g, HC); for (const p of x.plays) { if (!keep.has(p[4]) || !p[2]) continue; rows.push([gi, p[0], p[1], p[2] === s0 ? 1 : 0, p[3] ? NM.get(p[3]) || '' : '', p[4], s0 === 'H' ? p[5] : p[6], s0 === 'H' ? p[6] : p[5]]); } });
    const LATE = []; const LG = [];
    for (const x of PERX) { const late = x.plays.filter((p) => p[0] >= 4 && p[7] >= 2280 && p[2] && keep.has(p[4]) && p[4] !== 'IN' && p[4] !== 'OUT');
      if (!late.length || Math.abs(late[0][5] - late[0][6]) > 6) continue; const gi = LG.length; LG.push({ d: x.g.date, h: x.g.home.tv, a: x.g.away.tv, hc: x.g.home.code, ac: x.g.away.code, c: x.g.gameCode });
      for (const p of late) LATE.push([gi, p[0], p[1], p[2] === 'H' ? x.g.home.code : x.g.away.code, p[3] ? NM.get(p[3]) || '' : '', p[4], p[5], p[6]]); }
    const LBL = Object.fromEntries([...keep].map((k) => [k, label(k)]));
    writePage('video-index.html', 'Video index', `<section class="card"><div id="vi-app"></div></section><script type="application/json" id="vi-data">${JSON.stringify({ GI, rows, LG, LATE, LBL, teams: teams.map((t) => [t.code, t.tv]) }).replace(/</g, '\\u003c')}</script>`, HOME,
      cover({ kicker: esc(roundLine), title: 'Video index', lede: 'Find any moment in our games — by player, play, quarter or game — and every play of every close finish in the league. Export the list for the video software.' }),
      { scripts: `<script src="video-index.js?v=${assetVersion()}" defer></script>` });
    copyFileSync('static/video-index.js', join(OUT, 'video-index.js'));
  }

  // ---------- E9. Risers and fallers ----------
  {
    const logs = new Map(); for (const g of [...games].sort((a, b) => a.date.localeCompare(b.date))) for (const s of [g.home, g.away]) for (const p of s.players) { if (!(p.min > 0)) continue; if (!logs.has(p.id)) logs.set(p.id, []); logs.get(p.id).push(p); }
    const L = players.filter((p) => (logs.get(p.id) || []).length >= 8).map((p) => { const lg = logs.get(p.id), a = lg.slice(0, 5), b = lg.slice(-5), av = (A, k) => A.reduce((s, q) => s + q[k], 0) / A.length; return { p, dPir: av(b, 'pir') - av(a, 'pir'), dPts: av(b, 'pts') - av(a, 'pts'), dMin: av(b, 'min') - av(a, 'min'), a1: av(a, 'pir'), b1: av(b, 'pir') }; });
    const tab = (A) => `<table class="rtab"><thead><tr><th>Player</th><th>Team</th><th class="num">PIR first 5 → last 5</th><th class="num">Points</th><th class="num">Minutes</th></tr></thead><tbody>${A.map((x) => `<tr data-team="${esc(x.p.team)}"${x.p.team === HC ? ' class="hap-row"' : ''}><td><a href="${playerHref(x.p.id)}">${esc(x.p.name)}</a></td><td>${esc(x.p.team)}</td><td class="num">${x.a1.toFixed(1)} → <strong>${x.b1.toFixed(1)}</strong> <span class="${cls(x.dPir)}">(${sg(x.dPir)})</span></td><td class="num ${cls(x.dPts)}">${sg(x.dPts)}</td><td class="num ${cls(x.dMin)}">${sg(x.dMin)}</td></tr>`).join('')}</tbody></table>`;
    writePage('risers.html', 'Risers and fallers', `<section class="card"><h2>Most improved</h2>${tab(L.slice().sort((a, b) => b.dPir - a.dPir).slice(0, 20))}</section><section class="card"><h2>Biggest drops</h2>${tab(L.slice().sort((a, b) => a.dPir - b.dPir).slice(0, 20))}</section><section class="card"><h2>Hapoel</h2>${tab(L.filter((x) => x.p.team === HC).sort((a, b) => b.dPir - a.dPir))}<p class="muted small">Average of his first 5 games with minutes against his last 5 (players with 8+ games).</p></section>`, HOME,
      cover({ kicker: esc(roundLine), title: 'Risers and fallers', lede: `${lgName} players whose numbers changed most from the start of the season to now — for scouting and recruiting.` }));
  }

  // ---------- D10. Data health ----------
  {
    const nShots = ALLSHOTS.length, withXY = ALLSHOTS.filter((s) => s.z).length;
    writePage('data-health.html', 'Data health', `<section class="card"><h2>How complete is the data</h2><div class="r-tiles"><div><b>${games.length}</b><span>${lgName} games played</span></div><div><b>${pbpOk.length}</b><span>with a play-by-play that matches the box score</span></div><div><b>${pbpBad.length}</b><span>left out of play-by-play numbers</span></div><div><b>${nShots ? Math.round(100 * withXY / nShots) + '%' : 'none'}</b><span>shots with a location${nShots ? ` (${withXY} of ${nShots})` : ''}</span></div></div>
<p>Last game in the data: <strong>${esc(roundLine)}</strong>. The site rebuilds every night (and after every change) — if a number looks old, check this page first.</p>
${pbpBad.length ? `<h3>Games left out of the play-by-play numbers</h3><ul class="ud">${pbpBad.map((x) => `<li>${esc(x)}</li>`).join('')}</ul><p class="muted small">Their box scores still count everywhere; only lineups, on/off, runs and other play-by-play numbers skip them, so nothing wrong is shown.</p>` : '<p class="pos">Every game’s play-by-play matches its box score.</p>'}</section>`, HOME,
      cover({ kicker: 'HTA LAB', title: 'Data health', lede: `What is in the ${lgName} data right now and what the accuracy checks left out.` }));
  }

  // ---------- D9. Social media cards (data) + E10. Season booklet ----------
  {
    const lastG = HGB[HGB.length - 1];
    if (lastG) { const m = meOf(lastG), o = opOf(lastG), best = m.players.filter((p) => p.min > 0).sort((a, b) => b.pir - a.pir)[0], t = m.totals;
      const HT = teams.find((x) => x.code === HC);
      const D = { comp: lgName, date: fmtDate(lastG.date), home: lastG.home.code === HC, us: titleCase(m.name), them: titleCase(o.name), s: [m.score, o.score], q: [m.quarters || [], o.quarters || []], potg: best ? { name: best.name, pts: best.pts, reb: best.reb, ast: best.ast, pir: best.pir, fg: `${best.fgm2 + best.fgm3}/${best.fga2 + best.fga3}` } : null,
        key: [['3PT', `${t.fgm3}/${t.fga3}`], ['Rebounds', String(t.oreb + t.dreb)], ['Assists', String(t.ast)], ['Steals', String(t.stl)]], record: HT ? `${HT.w}–${HT.l}` : '',
        leaders: [['Points', 'ppg'], ['Rebounds', 'rpg'], ['Assists', 'apg']].map(([l, k]) => { const p = HP.filter((q) => q.gp >= 3).sort((a, b) => b[k] - a[k])[0]; return p ? [l, p.name, p[k].toFixed(1)] : null; }).filter(Boolean) };
      writePage('social-cards.html', 'Social media cards', `<section class="card"><div id="soc-app"></div></section><script type="application/json" id="soc-data">${JSON.stringify(D).replace(/</g, '\\u003c')}</script>`, HOME,
        cover({ kicker: esc(roundLine), title: 'Social media cards', lede: 'Ready-made images after every game — final score, player of the game, key numbers, season leaders — in Hapoel colours, as PNG.' }),
        { scripts: `<script src="social-cards.js?v=${assetVersion()}" defer></script>` });
      copyFileSync('static/social-cards.js', join(OUT, 'social-cards.js'));
    }
    // season booklet
    const HT = teams.find((x) => x.code === HC), rk = (k, hi = true) => 1 + teams.slice().sort((a, b) => (hi ? b[k] - a[k] : a[k] - b[k])).findIndex((t) => t.code === HC);
    const pPage = (p) => { const L = HGB.map((g) => meOf(g).players.find((q) => q.id === p.id)).filter((q) => q && q.min > 0); if (!L.length) return ''; const s = p.totals, oo = onOffOf(p.id), best = L.slice().sort((a, b) => b.pir - a.pir)[0];
      const spark = L.map((q) => `<i style="height:${Math.max(2, Math.round(q.pts * 2))}px" title="${q.pts}"></i>`).join('');
      return `<section class="bk-p"><h2>${esc(p.name)}</h2><div class="r-tiles"><div><b>${p.gp}</b><span>games</span></div><div><b>${p.mpg.toFixed(1)}</b><span>minutes</span></div><div><b>${p.ppg.toFixed(1)}</b><span>points</span></div><div><b>${p.rpg.toFixed(1)}</b><span>rebounds</span></div><div><b>${p.apg.toFixed(1)}</b><span>assists</span></div><div><b>${p.pirpg.toFixed(1)}</b><span>PIR</span></div></div>
<p>Shooting: 2P ${pct(s.fgm2, s.fga2)} (${s.fgm2}/${s.fga2}) · 3P ${pct(s.fgm3, s.fga3)} (${s.fgm3}/${s.fga3}) · FT ${pct(s.ftm, s.fta)} (${s.ftm}/${s.fta}) · TOV ${(s.tov / p.gp).toFixed(1)} per game${oo?.swing != null ? ` · on/off swing <strong class="${cls(oo.swing)}">${sg(oo.swing)}</strong>` : ''}</p>
<p>Best game: <strong>${best.pts} pts, ${best.reb} reb, ${best.ast} ast (PIR ${best.pir})</strong>.</p><div class="bk-spark">${spark}</div><p class="muted small">Points game by game.</p></section>`; };
    const results = HGB.map((g) => `<tr><td>${esc(fmtDate(g.date))}</td><td>${g.home.code === HC ? 'vs' : '@'} ${esc(titleCase(opOf(g).name))}</td><td class="${meOf(g).score > opOf(g).score ? 'pos' : 'neg'}"><strong>${meOf(g).score > opOf(g).score ? 'W' : 'L'} ${meOf(g).score}–${opOf(g).score}</strong></td></tr>`).join('');
    if (HT) writePage('season-booklet.html', 'Season booklet', `<p class="no-print"><button type="button" class="btn" onclick="window.print()">Download the booklet as PDF</button></p>
<section class="card bk-cover"><h2>Hapoel IBI Tel Aviv · ${lgName} 2026–27</h2><p class="lead">${esc(roundLine)}</p><div class="r-tiles"><div><b>${HT.w}–${HT.l}</b><span>record</span></div><div><b>${HT.ortg.toFixed(1)}</b><span>offensive rating (${ord(rk('ortg'))})</span></div><div><b>${HT.drtg.toFixed(1)}</b><span>defensive rating (${ord(rk('drtg', false))})</span></div><div><b>${HT.pace.toFixed(1)}</b><span>pace (${ord(rk('pace'))})</span></div><div><b>${HT.efg.toFixed(1)}</b><span>eFG% (${ord(rk('efg'))})</span></div><div><b>${HT.tov100.toFixed(1)}</b><span>turnovers / 100 (${ord(rk('tov100', false))} fewest)</span></div></div>
<h3>Results</h3><table class="rtab"><tbody>${results}</tbody></table></section>
${HP.slice().sort((a, b) => b.totalMin - a.totalMin).map(pPage).join('')}`, HOME,
      cover({ kicker: 'Printable', title: 'Season booklet', lede: `Hapoel’s ${lgName} season in one printable document: team numbers, results and a page for every player.` }));
  }

  // ---------- C9. Roster watch (from who plays: new arrivals and long absences) ----------
  {
    const today = games.reduce((m, g) => (g.date > m ? g.date : m), '');
    const rows = [];
    for (const t of teams) { const G = games.filter((g) => sd(g, t.code)).sort((a, b) => a.date.localeCompare(b.date)); if (G.length < 4) continue;
      const first = new Map(), lastSeen = new Map(), cnt = new Map();
      G.forEach((g, i) => { for (const p of meOf(g, t.code).players) { if (!(p.min > 0)) continue; if (!first.has(p.id)) first.set(p.id, i); lastSeen.set(p.id, i); cnt.set(p.id, (cnt.get(p.id) || 0) + 1); } });
      const news = [...first.entries()].filter(([, i]) => i >= 3 && i >= G.length - 4).map(([id, i]) => ({ id, kind: 'new', since: G[i].date }));
      const gone = [...lastSeen.entries()].filter(([id, i]) => i <= G.length - 3 && (cnt.get(id) || 0) >= 3 && (cnt.get(id) / (i + 1)) >= 0.6).map(([id, i]) => ({ id, kind: 'out', since: G[i].date, missed: G.length - 1 - i }));
      for (const x of [...news, ...gone]) rows.push({ t, ...x });
    }
    const nx = upcoming.find((u) => u.h.code === HC || u.a.code === HC), noc = nx ? (nx.h.code === HC ? nx.a.code : nx.h.code) : null;
    rows.sort((a, b) => (a.t.code === noc ? -1 : b.t.code === noc ? 1 : 0) || b.since.localeCompare(a.since));
    const pl = new Map(players.map((p) => [p.id, p]));
    writePage('roster-watch.html', 'Roster watch', `<section class="card"><h2>New faces and long absences</h2><div class="scroll"><table class="rtab"><thead><tr><th>Team</th><th>Player</th><th></th><th>Since</th><th class="num">MIN</th><th class="num">PTS</th></tr></thead><tbody>${rows.map((r) => { const p = pl.get(r.id); return `<tr${r.t.code === noc ? ' class="hap-row"' : ''}><td>${esc(titleCase(r.t.name))}${r.t.code === noc ? ' <span class="chip">next</span>' : ''}</td><td><a href="${playerHref(r.id)}">${nm(r.id)}</a></td><td>${r.kind === 'new' ? '<span class="pos"><strong>New</strong> — first games recently</span>' : `<span class="neg"><strong>Missing</strong> — ${r.missed} game${r.missed === 1 ? '' : 's'} without minutes</span>`}</td><td>${esc(fmtDate(r.since))}</td><td class="num">${p ? p.mpg.toFixed(1) : '–'}</td><td class="num">${p ? p.ppg.toFixed(1) : '–'}</td></tr>`; }).join('')}</tbody></table></div>
<p class="muted small">From who actually plays: “new” = first ${lgName} minutes after the team’s 4th game and within its last 4 games (a signing or a player back from a long injury); “missing” = a regular (played 60%+ of the games until then) without minutes in at least the last 2 games (injury, release or rest — the data does not say which). As of ${esc(fmtDate(today))}.</p></section>`, HOME,
      cover({ kicker: esc(roundLine), title: 'Roster watch', lede: `New players and regulars who stopped playing, for every ${lgName} team — next opponent first.` }));
  }

  // ---------- staff room: data for game plans (next opponents) ----------
  {
    const up = upcoming.filter((u) => u.h.code === HC || u.a.code === HC).slice(0, 6).map((u) => { const oc = u.h.code === HC ? u.a.code : u.h.code, O = teams.find((t) => t.code === oc); const ON = O ? titleCase(O.name) : oc;
      const cf = INS?.GM?.closingFive(oc)?.ids || [], ks = keysFor(oc).map((k) => keyText(k, ON).replace(/<[^>]+>/g, ''));
      const top = players.filter((p) => p.team === oc && p.gp >= 2).sort((a, b) => b.ppg - a.ppg).slice(0, 5).map((p) => `${p.name} ${p.ppg.toFixed(1)} pts`);
      return { c: Number(u.c), date: String(u.utc || '').slice(0, 10), home: u.h.code === HC, opp: ON, code: oc, keys: ks, close: cf.map((id) => NM.get(id) || id), top, oppRoster: players.filter((p) => p.team === oc && p.gp >= 1).sort((a, b) => b.totalMin - a.totalMin).map((p) => [p.name, String(posOf.get(p.id) || '').slice(0, 1).toUpperCase()]) }; });
    const roster = HP.filter((p) => p.gp).sort((a, b) => b.totalMin - a.totalMin).map((p) => [p.name, p.totals.fta >= 5 ? +(100 * p.totals.ftm / p.totals.fta).toFixed(1) : null, p.totals.fga3 >= 5 ? +(100 * p.totals.fgm3 / p.totals.fga3).toFixed(1) : null, String(p.pos || '')]);
    // + players on Hapoel's roster who have not played yet (new signings, injured)
    try { const ppl = JSON.parse(readFileSync(join(dataDir, '_people.json'), 'utf8')); const have = new Set(roster.map((r) => r[0].toLowerCase()));
      for (const p of Array.isArray(ppl) ? ppl : Object.values(ppl)) if (p.club === HC && p.active !== false && p.engName && !have.has(p.engName.toLowerCase())) roster.push([p.engName, null, null, String(p.position || p.pos || '')]); } catch { /* no roster file */ }
    for (const [n, pos] of HAP_ADD) if (!roster.some((r) => nkey(r[0]) === nkey(n))) roster.push([n, null, null, String(pos || '')]);
    const rosterNow = roster.filter((r) => !hapGone(r[0]));
    writeFileSync(join(OUT, 'plan-seed.json'), JSON.stringify({ league: LEAGUE, comp: lgName, games: up, roster: rosterNow, gone: baseCfg.hapoelRoster?.gone || [] }));
    if (IS_EL) writePage('staff-room.html', 'Staff room', `<div id="sr-app"><p class="muted">Loading…</p></div>`, HOME,
      cover({ kicker: 'Staff only', title: 'Staff room', lede: 'Game plans for the next opponents, scouting assignments, practice shooting and the staff calendar — encrypted with the team password and shared with the whole staff.' }),
      { head: '<meta name="robots" content="noindex, nofollow">', scripts: STAFF_TAG + `<script src="staffroom.js?v=${assetVersion()}" defer></script>` });
    if (IS_EL) copyFileSync('static/staffroom.js', join(OUT, 'staffroom.js'));
    if (IS_EL) writePage('practice-plan.html', 'Practice plan', `<div id="pp-app"><p class="muted">Loading…</p></div>`, HOME,
      cover({ kicker: 'Staff only', title: 'Practice plan', lede: 'Build the practice: who is available, the drills and times, the teams, the calls and the matchups — save it for the staff and print it.' }),
      { head: '<meta name="robots" content="noindex, nofollow">', scripts: STAFF_TAG + `<script src="practiceplan.js?v=${assetVersion()}" defer></script>` });
    if (IS_EL) copyFileSync('static/practiceplan.js', join(OUT, 'practiceplan.js'));
    if (IS_EL) writePage('game-tracker.html', 'Game tracker', `<div id="gt-app"><p class="muted">Loading…</p></div>`, HOME,
      cover({ kicker: 'Scouting · staff only', title: 'Game tracker', lede: 'Every game the staff follow, in any league: the date, the score, who watched it, notes on the game and on the players — encrypted with the team password and shared with the whole staff.' }),
      { head: '<meta name="robots" content="noindex, nofollow">', scripts: STAFF_TAG + `<script src="gametracker.js?v=${assetVersion()}" defer></script>` });
    if (IS_EL) copyFileSync('static/gametracker.js', join(OUT, 'gametracker.js'));
    if (IS_EL) writePage('roster-planner.html', 'Roster planner', `<div id="rp-app"><p class="muted">Loading…</p></div>`, HOME,
      cover({ kicker: 'Staff only · next season', title: 'Roster planner', lede: 'Build next season’s roster: the budget, the salaries, every position, Israelis and foreigners — in as many scenarios as you want, encrypted with the team password and shared with the staff.' }),
      { head: '<meta name="robots" content="noindex, nofollow">', scripts: STAFF_TAG + `<script src="rosterplanner.js?v=${assetVersion()}" defer></script>` });
    if (IS_EL) copyFileSync('static/rosterplanner.js', join(OUT, 'rosterplanner.js'));
    if (IS_EL) writePage('israeli-market.html', 'Israeli market', `<div id="im-app"><p class="muted">Loading…</p></div>`, HOME,
      cover({ kicker: 'Recruiting', title: 'Israeli market', lede: 'Every Israeli, naturalised and dual-citizen player we know of — NBA, Europe, the Winner League and the NCAA — plus Jewish players who may be eligible for Israel. Media research and the official league data, with this season’s numbers where we have them.' }),
      { head: '<meta name="robots" content="noindex, nofollow">', scripts: STAFF_TAG + `<script src="israelimarket.js?v=${assetVersion()}" defer></script>` });
    if (IS_EL) copyFileSync('static/israelimarket.js', join(OUT, 'israelimarket.js'));
    if (IS_EL) writePage('pregame-report.html', 'Pre-game scouting report', `<div id="pg-app"><p class="muted">Loading…</p></div>`, HOME,
      cover({ kicker: 'Scouting · every opponent', title: 'Pre-game scouting report', lede: 'The full printed report for any opponent: depth chart, leaders, team stats, players with your descriptions, box scores, shot charts and their last games. The numbers fill in by themselves — you add the scouting.' }),
      { head: '<meta name="robots" content="noindex, nofollow">', scripts: STAFF_TAG + `<script src="pregame.js?v=${assetVersion()}" defer></script>` });
    if (IS_EL) copyFileSync('static/pregame.js', join(OUT, 'pregame.js'));
    if (IS_EL) writePage('individual-characteristics.html', 'Individual characteristics', `<div id="is-app"><p class="muted">Loading…</p></div>`, HOME,
      cover({ kicker: 'Scouting · every opponent', title: 'Individual characteristics', lede: 'One card per opponent player, like the staff sheet: number, position, threat, photo, height, age, club, role and scouting keys — with the stats of the games you choose next to his whole season. Edit, save for the staff, print.' }),
      { head: '<meta name="robots" content="noindex, nofollow">', scripts: STAFF_TAG + `<script src="oppsheet.js?v=${assetVersion()}" defer></script>` });
    if (IS_EL) copyFileSync('static/oppsheet.js', join(OUT, 'oppsheet.js'));
    if (IS_EL) writePage('pregame-routine.html', 'Hapoel pre-game routine', `<div id="rt-app"><p class="muted">Loading…</p></div>`, HOME,
      cover({ kicker: 'Hapoel Tel Aviv · staff', title: 'Hapoel pre-game routine', lede: 'Everything for the next opponent in one place: individual characteristics, game plan, bench plan, practice plans, rotations and game objectives. Choose the opponent, write in any document, save for the staff and download as PDF.' }),
      { head: '<meta name="robots" content="noindex, nofollow">', scripts: STAFF_TAG + `<script src="routine.js?v=${assetVersion()}" defer></script>` });
    if (IS_EL) copyFileSync('static/routine.js', join(OUT, 'routine.js'));
    // ---- Our team: roster report (names, ages, positions, nationality) — EuroLeague + Winner League rosters ----
    if (IS_EL) {
      const nice = (n) => { const [l, f] = String(n || '').split(/,\s*/); return titleCase(f ? `${f} ${l}` : l); };
      const key = (n) => String(n || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z, ]/g, '').replace(/\s+/g, ' ').trim();
      const rd = (dir) => { try { return JSON.parse(readFileSync(join(dir, '_people.json'), 'utf8')); } catch { return []; } };
      const today = new Date().toISOString().slice(0, 10), M = new Map();
      for (const p of rd(dataDir).filter((x) => x.club === 'HTA' && x.active)) M.set(key(p.name), { key0: p.name, el: 'P' + p.code, n: nice(p.name), no: p.dorsal || '', pos: p.position || '', ht: p.height || null, birth: p.birthDate, age: ageOn(p.birthDate, today), nat: p.country || '', born: p.birthCountry && p.birthCountry !== p.country ? p.birthCountry : '', comps: ['EL'] });
      for (const p of rd(join('data', 'raw', baseCfg.leagues?.il?.dataDir || 'ISR2027')).filter((x) => x.club === 'HTA' && x.active)) {
        const last = (n) => key(n).split(',')[0];
        const k = key(p.name), o = M.get(k) || [...M.values()].find((x) => x.comps.length === 1 && x.birth && x.birth === p.birthDate && (last(x.key0) === last(p.name) || (key(x.key0).split(',')[1] || '').trim() === (key(p.name).split(',')[1] || '').trim() || Number(x.no) === Number(p.dorsal)));
        if (o) { o.il = p.code; o.comps.push('WL'); o.ht ||= p.height; o.birth ||= p.birthDate; o.age ??= ageOn(p.birthDate, today); o.nat ||= p.country || ''; o.wlNo = String(Number(p.dorsal) || '') || ''; }
        else M.set(k, { il: p.code, n: p.engName || nice(p.name), no: String(Number(p.dorsal) || '') || '', pos: p.position || '', ht: p.height || null, birth: p.birthDate, age: ageOn(p.birthDate, today), nat: p.country || '', born: '', comps: ['WL'] });
      }
      const nn = (v) => (v === '' || v == null || !Number.isFinite(Number(v)) ? 999 : Number(v));
      const list = [...M.values()].map(({ key0, ...x }) => ({ ...x, id: x.el || x.il })).sort((a, b) => nn(a.no) - nn(b.no));
      writeFileSync(join(OUT, 'roster-hapoel.json'), JSON.stringify({ updated: new Date().toISOString(), crest: crests.get('HTA') || null, season: String(cfg.seasonCode || ''), players: list }));
      writePage('roster-report.html', 'Our team — roster report', `<div id="rr-app"><p class="muted">Loading…</p></div>`, HOME,
        cover({ kicker: 'Hapoel Tel Aviv', title: 'Our team — roster report', lede: 'All our personnel on one page: numbers, names, positions, height, age and nationality, from the EuroLeague and Winner League rosters. Edit anything, add or hide people, then print it.' }),
        { head: '<meta name="robots" content="noindex, nofollow">', scripts: STAFF_TAG + `<script src="roster.js?v=${assetVersion()}" defer></script>` });
      copyFileSync('static/roster.js', join(OUT, 'roster.js'));
    }
    if (IS_EL) writePage('free-agency.html', 'Free agency', `<div id="fa-app"><p class="muted">Loading…</p></div>`, HOME,
      cover({ kicker: 'Recruiting · summer 2027', title: 'Free agency', lede: 'EuroLeague players whose contracts end in summer 2027, with this season’s numbers, and NBA players with an average salary of $12M or less. Track them, set a status and priority, and write notes for the whole staff.' }),
      { head: '<meta name="robots" content="noindex, nofollow">', scripts: STAFF_TAG + `<script src="freeagency.js?v=${assetVersion()}" defer></script>` });
    if (IS_EL) copyFileSync('static/freeagency.js', join(OUT, 'freeagency.js'));
    if (IS_EL) writePage('staff-tools.html', 'Staff tools', `<div id="st-app"><p class="muted">Loading…</p></div>`, HOME,
      cover({ kicker: 'Staff only', title: 'Staff tools', lede: 'Target board, contracts, agents, assignments, tasks, travel, return to play, minutes, development, video requests, draft watch, alumni, sponsors and staff votes — encrypted with the team password and shared with the staff.' }),
      { head: '<meta name="robots" content="noindex, nofollow">', scripts: STAFF_TAG + `<script src="stafftools.js?v=${assetVersion()}" defer></script>` });
    if (IS_EL) copyFileSync('static/stafftools.js', join(OUT, 'stafftools.js'));
    if (IS_EL) writePage('bench.html', 'Bench mode', `<div id="bn-app"><p class="muted">Loading…</p></div><div id="pts-tags" style="margin-top:16px"></div>`, HOME,
      cover({ kicker: 'Game day · phone', title: 'Bench mode', lede: 'Timeouts, team fouls, fouls to give, player fouls and quick notes — big buttons for the bench. Kept on this phone only.' }),
      { head: '<meta name="robots" content="noindex, nofollow">', scripts: STAFF_TAG + `<script src="bench.js?v=${assetVersion()}" defer></script><script src="ptstags.js?v=${assetVersion()}" defer></script>` });
    if (IS_EL) copyFileSync('static/bench.js', join(OUT, 'bench.js'));
    if (IS_EL) copyFileSync('static/ptstags.js', join(OUT, 'ptstags.js'));
    if (IS_EL) writePage('strategy.html', 'Strategy', `<div id="sg-app"><p class="muted">Loading…</p></div>`, HOME,
      cover({ kicker: 'Staff only', title: 'Strategy', lede: 'Defensive and offensive strategy and special situations for every opponent — fill it in, save it for the staff and download a designed PDF.' }),
      { head: '<meta name="robots" content="noindex, nofollow">', scripts: STAFF_TAG + `<script src="strategy.js?v=${assetVersion()}" defer></script>` });
    if (IS_EL) copyFileSync('static/strategy.js', join(OUT, 'strategy.js'));
  }
  console.log('✓ Night batch 2 pages');
  return true;
})();

// ---------- opponent helpers 2: first 5 minutes, rotation map, form alerts, coach vs coach ----------
// ---------- more opponent helpers: best fives, what changed since we met, the last minutes ----------
function oppBestFivesHtml(oc) {
  if (!PBP?.lineups) return '';
  const HC = HAP_GAME_CODE, nm = (id) => (nameOf.get(id) || '').split(' ').slice(-1)[0];
  const top = (c) => PBP.lineups.filter((l) => l.team === c && l.secs >= 240).sort((a, b) => b.secs - a.secs)[0];
  const row = (l, who) => { if (!l) return `<tr><td>${who}</td><td colspan="4" class="muted">Not enough minutes together.</td></tr>`; const net = l.poss ? (100 * (l.pf - l.pa)) / l.poss : 0; return `<tr><td>${who}</td><td>${[...l.ids].map(nm).map(esc).join(' · ')}</td><td class="num">${(l.secs / 60).toFixed(0)}</td><td class="num">${l.pf}–${l.pa}</td><td class="num ${net >= 0 ? 'pos' : 'neg'}">${net >= 0 ? '+' : '−'}${Math.abs(net).toFixed(1)}</td></tr>`; };
  const a = top(oc), b = HC ? top(HC) : null; if (!a && !b) return '';
  return `<section class="card" id="best-fives"><h2>Their most-used five against ours</h2><div class="scroll"><table class="rtab"><thead><tr><th></th><th>Five</th><th class="num">Min</th><th class="num">Score</th><th class="num">Net / 100</th></tr></thead><tbody>${row(a, 'Them')}${row(b, 'Us')}</tbody></table></div><p class="muted small">All season, from the play-by-play (at least 4 minutes together).</p></section>`;
}
function oppChangedHtml(oc) {
  const HC = HAP_GAME_CODE; if (!HC) return '';
  const vs = games.filter((g) => (g.home.code === HC && g.away.code === oc) || (g.away.code === HC && g.home.code === oc)).sort((a, b) => b.date.localeCompare(a.date))[0];
  if (!vs) return '';
  const theirs = (g) => (g.home.code === oc ? g.home : g.away), ours = (g) => (g.home.code === HC ? g.home : g.away);
  const since = games.filter((g) => (g.home.code === oc || g.away.code === oc) && g.date > vs.date).sort((a, b) => a.date.localeCompare(b.date));
  const then = new Set(theirs(vs).players.filter((p) => p.min > 0).map((p) => p.id));
  const recent = since.slice(-3), now = new Map(); for (const g of recent) for (const p of theirs(g).players) if (p.min > 0) now.set(p.id, (now.get(p.id) || 0) + p.min);
  const nw = [...now.keys()].filter((id) => !then.has(id)), gone = recent.length ? [...then].filter((id) => !now.has(id)) : [];
  const W = since.filter((g) => { const t = theirs(g), o = g.home.code === oc ? g.away : g.home; return t.score > o.score; }).length;
  const lst = (L) => L.map((id) => `<a href="${playerHref(id)}">${esc(nameOf.get(id) || id)}</a>`).join(', ');
  return `<section class="card" id="changed"><h2>What changed since we last played them</h2><p>Last meeting: <a href="${gameHref(vs.gameCode)}"><strong>${esc(fmtDate(vs.date))}</strong></a> — Hapoel ${ours(vs).score}–${theirs(vs).score} ${esc(theirs(vs).tv)} (${ours(vs).score > theirs(vs).score ? 'we won' : 'we lost'}).</p>
<ul class="ud"><li>Their record since: <strong>${W}–${since.length - W}</strong>${since.length ? ` (${since.slice(-5).map((g) => { const t = theirs(g), o = g.home.code === oc ? g.away : g.home; return t.score > o.score ? 'W' : 'L'; }).join(' ')} last ${Math.min(5, since.length)})` : ''}</li>
${nw.length ? `<li>Playing now, not against us: ${lst(nw)}</li>` : ''}${gone.length ? `<li>Played against us, not in their last ${recent.length} games: ${lst(gone)}</li>` : ''}${!nw.length && !gone.length && recent.length ? '<li>Same rotation as against us.</li>' : ''}</ul></section>`;
}
function oppLateHtml(oc) {
  const X = perGames().filter((x) => x.g.home.code === oc || x.g.away.code === oc); if (!X.length) return '';
  const sc = new Map(), last = new Map(); let pts = 0, ga = 0, close = 0, t3 = 0, ft = 0;
  const secLeft = (p) => { const m = String(p[1] || '').match(/(\d+):(\d+)/); return m ? +m[1] * 60 + +m[2] : 0; };
  for (const x of X) { const sd = x.g.home.code === oc ? 'H' : 'A'; let isClose = false;
    for (const p of x.plays) { if (p[0] < 4) continue; const s = secLeft(p), diff = Math.abs(p[5] - p[6]); if (s > 180 || diff > 6) continue; isClose = true; if (p[2] !== sd) continue;
      const v = p[4] === '2FGM' ? 2 : p[4] === '3FGM' ? 3 : p[4] === 'FTM' ? 1 : 0; if (v && p[3]) { sc.set(p[3], (sc.get(p[3]) || 0) + v); pts += v; if (v === 3) t3 += 3; if (v === 1) ft++; }
      if (/^[23]FG[MA]$/.test(p[4]) && p[3]) { ga++; if (s <= 24 && diff <= 3) last.set(p[3], (last.get(p[3]) || 0) + 1); } }
    if (isClose) close++; }
  if (!close) return '';
  const L = (M, n) => [...M.entries()].sort((a, b) => b[1] - a[1]).slice(0, n).map(([id, v]) => `<a href="${playerHref(id)}">${esc(nameOf.get(id) || id)}</a> (${v})`).join(', ');
  return `<section class="card" id="late"><h2>The last 3 minutes of close games</h2><p class="muted">Their ${close} games with a margin of 6 or less inside the last 3 minutes (and overtime).</p><ul class="ud">
<li>Their scorers: ${L(sc, 5) || '–'}</li><li>Points: <strong>${pts}</strong> — ${t3} from threes, ${ft} from free throws, on ${ga} shots</li>
<li>Last shot (last 24 seconds, within 3): ${L(last, 4) || 'no such possession yet'}</li></ul></section>`;
}
function oppFirst5Html(oc) {
  const X = perGames().filter((x) => x.g.home.code === oc || x.g.away.code === oc); if (!X.length) return '';
  let pf = 0, pa = 0, good = { w: 0, l: 0 }, bad = { w: 0, l: 0 }; const sh = new Map();
  for (const x of X) { const s0 = x.g.home.code === oc ? 'H' : 'A'; let a = 0, b = 0, n = 0; for (const p of x.plays) { if (p[7] > 300) break; const v = p[4] === '2FGM' ? 2 : p[4] === '3FGM' ? 3 : p[4] === 'FTM' ? 1 : 0; if (p[2] === s0) { a += v; if (/^[23]FG[MA]$/.test(p[4]) && n < 4 && p[3]) { n++; sh.set(p[3], (sh.get(p[3]) || 0) + 1); } } else if (p[2]) b += v; }
    pf += a; pa += b; const me = x.g.home.code === oc ? x.g.home : x.g.away, op = x.g.home.code === oc ? x.g.away : x.g.home, W = me.score > op.score; const o = a > b ? good : bad; if (W) o.w++; else o.l++; }
  const nm = new Map(players.map((p) => [p.id, p.name]));
  const top = [...sh.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([id, n]) => `${esc(nm.get(id) || id)} (${n})`).join(', ');
  return `<section class="card" id="first5"><h2>How they start games — first 5 minutes</h2><div class="r-tiles"><div><b>${(pf / X.length).toFixed(1)}–${(pa / X.length).toFixed(1)}</b><span>average score after 5:00</span></div><div><b>${good.w}–${good.l}</b><span>record when they win the first 5 minutes</span></div><div><b>${bad.w}–${bad.l}</b><span>when they don’t</span></div></div><p>Who takes their first shots (first 4 field-goal attempts of each game): ${top}.</p></section>`;
}
function oppRotationGridHtml(oc) {
  const E = pbpOk.filter((e) => e.game.home.code === oc || e.game.away.code === oc); if (E.length < 3) return '';
  const on = new Map(), mins = new Map();
  for (const e of E) { const home = e.game.home.code === oc; for (const s of e.periodStints || []) { if (!s.secs) continue; const ids = home ? s.home : s.away; const t0 = s.start, t1 = s.start + s.secs; for (let m = Math.floor(t0 / 60); m < Math.min(40, Math.ceil(t1 / 60)); m++) { const ov = Math.min(t1, (m + 1) * 60) - Math.max(t0, m * 60); if (ov <= 0) continue; for (const id of ids) { const a = on.get(id) || new Array(40).fill(0); a[m] += ov; on.set(id, a); } } for (const id of ids) mins.set(id, (mins.get(id) || 0) + s.secs); } }
  const nm = new Map(players.map((p) => [p.id, p.name])), top = [...mins.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10);
  const cell = (v) => { const f = v / (60 * E.length); return `<td style="background:rgba(215,24,42,${(f * 0.95).toFixed(2)})" title="${Math.round(100 * f)}%"></td>`; };
  return `<section class="card" id="rot-map"><h2>Their rotation map — who plays when</h2><div class="scroll"><table class="rot-grid"><thead><tr><th></th>${Array.from({ length: 40 }, (_, m) => `<th>${m % 10 === 0 ? 'Q' + (m / 10 + 1) : ''}</th>`).join('')}</tr></thead><tbody>${top.map(([id]) => `<tr><td>${esc(nm.get(id) || id)}</td>${(on.get(id) || new Array(40).fill(0)).map(cell).join('')}</tr>`).join('')}</tbody></table></div><p class="muted small">Each square = one minute of the game; the darker, the more often he is on the court in that minute (${E.length} games). Light squares inside a quarter = when he usually rests — the moment to attack his replacement.</p></section>`;
}
function oppAlertsHtml(oc) {
  const G = games.filter((g) => g.home.code === oc || g.away.code === oc).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 3); if (G.length < 2) return '';
  const pl = players.filter((p) => p.team === oc && p.gp >= 4), out = [];
  for (const p of pl) { const L = G.map((g) => (g.home.code === oc ? g.home : g.away).players.find((q) => q.id === p.id)).filter((q) => q && q.min > 0); if (L.length < 2) continue;
    const av = L.reduce((a, q) => a + q.pts, 0) / L.length, m3 = L.reduce((a, q) => a + q.fgm3, 0), a3 = L.reduce((a, q) => a + q.fga3, 0);
    if (av >= p.ppg + 5 && av >= 12) out.push(`<strong>${esc(p.name)}</strong> is in form: ${av.toFixed(1)} pts in his last ${L.length} (season ${p.ppg.toFixed(1)})`);
    if (L.length >= 3 && L.every((q) => q.pts >= 18)) out.push(`<strong>${esc(p.name)}</strong>: 18+ points in ${L.length} straight games`);
    if (a3 >= 8 && m3 / a3 >= 0.5) out.push(`<strong>${esc(p.name)}</strong> is hot from three: ${m3}/${a3} in the last ${L.length}`);
    if (av <= p.ppg - 5 && p.ppg >= 10) out.push(`<strong>${esc(p.name)}</strong> is cold: ${av.toFixed(1)} pts in his last ${L.length} (season ${p.ppg.toFixed(1)})`); }
  return out.length ? `<section class="card note-warn" id="opp-alerts"><h2>Form alerts — their last ${G.length} games</h2><ul class="ud">${out.map((x) => `<li>${x}</li>`).join('')}</ul></section>` : '';
}
function coachVsHtml(oc) {
  const HC = HAP_GAME_CODE, X = perGames().filter((x) => (x.g.home.code === HC && x.g.away.code === oc) || (x.g.away.code === HC && x.g.home.code === oc)); if (!X.length) return '';
  const rows = X.map((x) => { const s0 = x.g.home.code === HC ? 'H' : 'A', o0 = s0 === 'H' ? 'A' : 'H', c = (side, f) => x.plays.filter((p) => p[2] === side && f(p)).length;
    const q3 = (side) => x.plays.filter((p) => p[0] === 3 && p[2] === side).reduce((a, p) => a + (p[4] === '2FGM' ? 2 : p[4] === '3FGM' ? 3 : p[4] === 'FTM' ? 1 : 0), 0);
    const nxt = (side) => { let n = 0, d = 0; for (const t of x.plays.filter((p) => p[4] === 'TOUT' && p[2] === side)) { n++; for (const p of x.plays) { if (p[7] <= t[7] || p[7] > t[7] + 180) continue; const v = p[4] === '2FGM' ? 2 : p[4] === '3FGM' ? 3 : p[4] === 'FTM' ? 1 : 0; d += p[2] === side ? v : p[2] ? -v : 0; } } return n ? d / n : null; };
    const co = COACHES?.get?.(x.g.gameCode) || {};
    const me = x.g.home.code === HC ? x.g.home : x.g.away, op = x.g.home.code === HC ? x.g.away : x.g.home;
    return `<tr><td><a href="${gameHref(x.g.gameCode)}">${esc(fmtDate(x.g.date))}</a> <span class="${me.score > op.score ? 'pos' : 'neg'}">${me.score}–${op.score}</span></td><td>${esc(co[HC] || 'Hapoel')} <span class="muted">vs</span> ${esc(co[oc] || op.tv)}</td><td class="num">${c(s0, (p) => p[4] === 'TOUT')}–${c(o0, (p) => p[4] === 'TOUT')}</td><td class="num">${(() => { const a = nxt(s0), b = nxt(o0); return `${a == null ? '–' : (a > 0 ? '+' : '') + a.toFixed(1)} / ${b == null ? '–' : (b > 0 ? '+' : '') + b.toFixed(1)}`; })()}</td><td class="num">${q3(s0)}–${q3(o0)}</td><td class="num">${c(s0, (p) => p[4] === 'CCH')}–${c(o0, (p) => p[4] === 'CCH')}</td><td class="num">${c(s0, (p) => /^CMT/.test(p[4]) && p[4] !== 'CMTI')}–${c(o0, (p) => /^CMT/.test(p[4]) && p[4] !== 'CMTI')}</td></tr>`; }).join('');
  return `<section class="card" id="coach-vs"><h2>Bench against bench — this season’s meetings</h2><div class="scroll"><table class="rtab"><thead><tr><th>Game</th><th>Coaches</th><th class="num">Timeouts (us–them)</th><th class="num">Net 3 min after timeouts (us / them)</th><th class="num">3rd quarter</th><th class="num">Challenges</th><th class="num">Technicals</th></tr></thead><tbody>${rows}</tbody></table></div><p class="muted small">The 3rd quarter shows who adjusted better at halftime. Technicals include players, coaches and bench.</p></section>`;
}

// ---- Lineup builder: pick 2–4 Hapoel players, get the best five-man lineups around them ----
if (HAP_GAME_CODE && PBP && IMPACT_OD) {
  const HC = HAP_GAME_CODE, grp = (id) => { const p = String(posOf.get(id) || '').toLowerCase(); return p.startsWith('g') ? 'G' : p.startsWith('f') ? 'F' : p.startsWith('c') ? 'C' : '?'; };
  const R = players.filter((p) => p.team === HC && p.gp >= 1).sort((a, b) => b.totalMin - a.totalMin).map((p) => ({ id: p.id, n: p.name, g: grp(p.id), o: +(IMPACT_OD.o.get(p.id) ?? 0).toFixed(2), d: +(IMPACT_OD.d.get(p.id) ?? 0).toFixed(2), r: IMPACT_OD.o.has(p.id) ? 1 : 0, mpg: +p.mpg.toFixed(1), gp: p.gp }));
  const L = (PBP.lineups || []).filter((l) => l.team === HC && l.poss > 0).map((l) => ({ ids: [...l.ids].sort(), m: +(l.secs / 60).toFixed(1), p: +l.poss.toFixed(1), f: l.pf, a: l.pa }));
  writePage('lineup-builder.html', 'Lineup builder', `<section class="card"><div id="lb-app"><p class="muted">Loading…</p></div></section>
<section class="card"><h2>How the suggestions are made</h2><p class="muted">For every possible five that includes your chosen players: <strong>model</strong> = the sum of the five players’ offensive and defensive impact (O-RAPM + D-RAPM, points per 100 possessions against an average player, adjusted for teammates and opponents). When the five have already played together, their <strong>real</strong> points margin is blended in, weighted by possessions (after about 150 possessions — two full games together — it counts as much as the model; a few good minutes cannot push a five to the top). “Balanced” keeps at least one guard and at least one center or forward — untick it to see any five. Impact numbers after one season are still noisy: use the list to find options worth trying, not as a verdict.</p></section>
<script type="application/json" id="lb-data">${JSON.stringify({ R, L, comp: LEAGUE === 'il' ? 'Winner League' : 'EuroLeague' }).replace(/</g, '\\u003c')}</script>`, HOME,
    cover({ kicker: esc(roundLine), title: 'Lineup builder', lede: 'Choose two, three or four players and get the best five-man lineups around them — with what the five have already done together.' }),
    { scripts: `<script src="lineup-builder.js?v=${assetVersion()}" defer></script>` });
  copyFileSync('static/lineup-builder.js', join(OUT, 'lineup-builder.js'));
}
// ---- Scouting-card generator: one card per player, every team (next opponent first); drawn in the browser on <canvas> ----
if (HAP_GAME_CODE && (LEAGUE === 'el' || LEAGUE === 'il')) {
  const SC_COMP = LEAGUE === 'il' ? 'Winner League' : 'EuroLeague';
  const nx = upcoming.find((x) => x.h.code === HAP_GAME_CODE || x.a.code === HAP_GAME_CODE);
  const nextOpp = nx ? (nx.h.code === HAP_GAME_CODE ? nx.a.code : nx.h.code) : null;
  const POS = { Guard: 'GUARD', Forward: 'FORWARD', Center: 'CENTER' };
  const today = new Date().toISOString().slice(0, 10);
  const pct = (m, a) => (a ? (100 * m / a).toFixed(1) + '%' : '–');
  const per = (v, gp) => (gp ? (v / gp).toFixed(1) : '–');
  const CT = teams.filter((t) => t.code !== HAP_GAME_CODE).sort((a, b) => (a.code === nextOpp ? -1 : b.code === nextOpp ? 1 : titleCase(a.name).localeCompare(titleCase(b.name)))).map((t) => ({
    code: t.code, name: titleCase(t.name), crest: crests.get(t.code) || '',
    players: players.filter((p) => p.team === t.code && p.gp >= 1).sort((a, b) => b.totalMin - a.totalMin).map((p) => {
      const pe = findPerson(peopleIndex, p), s = p.totals, gp = p.gp;
      let first = '', last = '';
      if (pe?.name && pe.name.includes(',')) { const [l, f] = pe.name.split(','); last = titleCase(l.trim()); first = titleCase((f || '').trim()); }
      else { const w = String(p.name).split(' '); first = w.slice(0, -1).join(' '); last = w.slice(-1)[0] || ''; }
      return { id: p.id, num: String(pe?.dorsal ?? p.number ?? '').replace(/^0+(?=[1-9])/, ''), first, last, pos: POS[pe?.position] || (pe?.position || '').toUpperCase() || '–', age: pe?.birthDate ? String(ageOn(pe.birthDate, today) ?? '–') : '–', height: pe?.height ? String(pe.height) : '–',
        pts: per(s.pts, gp), ast: per(s.ast, gp), reb: per(s.reb, gp), p2: pct(s.fgm2, s.fga2), p2sub: `${per(s.fgm2, gp)}/${per(s.fga2, gp)}`, p3: pct(s.fgm3, s.fga3), p3sub: `${per(s.fgm3, gp)}/${per(s.fga3, gp)}`, no3: !s.fga3, ft: pct(s.ftm, s.fta), ftsub: `${per(s.ftm, gp)}/${per(s.fta, gp)}`, min: per(p.totalMin, gp), gp: String(gp) };
    })
  }));
  writePage('cards.html', 'Scouting cards', `<section class="card no-print"><h2>Scouting cards</h2>
<p>One card per player with this season’s ${SC_COMP} averages, in the same layout as the Milano cards. Pick a team, drop a photo on any card (or click it to choose a file), and download one card or all of them as PNG images. Photos stay on this device — nothing is uploaded.</p>
<div class="sc-bar"><label>Team <select id="sc-team"></select></label> <label>Opponent logo <input type="file" id="sc-logo" accept="image/*"></label> <button type="button" id="sc-all" class="btn">Download all cards</button> <span id="sc-msg" class="muted small"></span></div></section>
<div id="sc-grid" class="sc-grid"></div>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Barlow+Condensed:ital,wght@0,600;0,700;0,800;1,800;1,900&display=swap">`, HOME,
    `<section class="cover"><div class="wrap"><div><div class="kicker">${SC_COMP}</div><h1>Scouting cards</h1><p class="lede">Player cards for the next opponent — or any team — ready to download.</p></div></div></section>`,
    { scripts: `<script>window.SC_DATA=${JSON.stringify({ season: '2026/27', comp: SC_COMP.toUpperCase(), teams: CT }).replace(/</g, '\\u003c')};</script><script src="cards.js?v=${assetVersion()}" defer></script>` });
  copyFileSync('static/cards.js', join(OUT, 'cards.js'));
  copyFileSync('static/hapoel-crest.png', join(OUT, 'hapoel-crest.png'));
  console.log(`✓ Scouting cards: ${CT.length} teams${nextOpp ? `, next opponent ${nextOpp} first` : ''}`);
}
// ---- Game-day pack for Hapoel's next game: summary, end-of-game sheet, opponent player cards (printable) ----
{
  const nx = HAP_GAME_CODE ? upcoming.find((x) => x.h.code === HAP_GAME_CODE || x.a.code === HAP_GAME_CODE) : null;
  const oc = nx ? (nx.h.code === HAP_GAME_CODE ? nx.a.code : nx.h.code) : null, O = oc && teams.find((t) => t.code === oc), Hh = teams.find((t) => t.code === HAP_GAME_CODE);
  if (nx && O && Hh) {
    const sg = (v) => (v == null ? "–" : (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v).toFixed(1));
    const home = nx.h.code === HAP_GAME_CODE, ON = titleCase(O.name);
    const pr = FORECAST?.prob(nx.h.code, nx.a.code);
    const hapWin = pr ? (home ? pr.win : 1 - pr.win) : null;
    const KEYS = [['Net rating', 'net', true], ['Offensive rating', 'ortg', true], ['Defensive rating', 'drtg', false], ['Pace', 'pace', null], ['eFG%', 'efg', true], ['3P%', 'threePct', true], ['3-point rate', 'threeRate', null], ['Turnovers / 100', 'tov100', false], ['Forced turnovers / 100', 'tov100D', true], ['Offensive rebound %', 'orebPct', true], ['Defensive rebound %', 'drebPct', true], ['Free-throw rate', 'ftr', true], ['Opp eFG%', 'efgD', false]];
    const kv = (t, k) => `${t[k] == null ? '–' : k === 'net' ? sg(t[k]) : f1(t[k])} <small class="muted">${t.ranks?.[k] ? ord(t.ranks[k]) : ''}</small>`;
    const compTable = `<table class="rtab"><thead><tr><th>Stat</th><th class="num">Hapoel</th><th class="num">${esc(O.tv)}</th></tr></thead><tbody>${KEYS.map(([l, k, good]) => { const a = Hh[k], b = O[k]; const ca = good == null || a === b ? '' : (good ? a > b : a < b) ? 'pos' : 'neg'; return `<tr><td>${l}</td><td class="num ${ca}">${kv(Hh, k)}</td><td class="num">${kv(O, k)}</td></tr>`; }).join('')}</tbody></table>`;
    // end of game: their free-throw shooters, closers, closing lineups, after timeouts, clutch
    const roster = players.filter((p) => p.team === oc && p.gp >= 2).sort((a, b) => b.totalMin - a.totalMin);
    const rot = PBP ? rotationOf(pbpOk, oc) : null, rotBy = new Map((rot?.players || []).map((x) => [x.id, x]));
    const closeShare = (id) => { const r = rotBy.get(id); return r ? r.share.slice(36, 40).reduce((a, b) => a + b, 0) / 4 : 0; };
    // form watch: who changed most in his last 5 games; and our own free-throw shooters
    const LOGS5 = playerGameLogs(games);
    const formW = roster.filter((p) => p.gp >= 5).map((p) => { const l = (LOGS5.get(p.id) || []).slice(0, 5); if (l.length < 3) return null; const pir5 = l.reduce((a, g) => a + g.line.pir, 0) / l.length, pts5 = l.reduce((a, g) => a + g.line.pts, 0) / l.length, min5 = l.reduce((a, g) => a + g.line.min, 0) / l.length; return { p, pir5, pts5, min5, d: pir5 - p.pirpg }; }).filter(Boolean).sort((a, b) => Math.abs(b.d) - Math.abs(a.d)).slice(0, 5);
    const formHtml = formW.length ? `<section class="card"><h2>${esc(ON)} form watch</h2><p class="muted">The players whose last 5 games differ most from their season — who is hot, who has cooled down.</p><div class="scroll"><table class="rtab"><thead><tr><th>Player</th><th class="num">PIR last 5</th><th class="num">Season</th><th class="num">Change</th><th class="num">PTS last 5</th><th class="num">Season</th><th class="num">MIN last 5</th><th class="num">Season</th></tr></thead><tbody>${formW.map((x) => `<tr data-pname="${esc(pkey(x.p.name))}"><td><a href="${playerHref(x.p.id)}">${esc(x.p.name)}</a></td><td class="num"><strong>${x.pir5.toFixed(1)}</strong></td><td class="num muted">${x.p.pirpg.toFixed(1)}</td><td class="num ${x.d > 0 ? 'neg' : 'pos'}"><strong>${x.d > 0 ? '▲ +' : '▼ −'}${Math.abs(x.d).toFixed(1)}</strong></td><td class="num">${x.pts5.toFixed(1)}</td><td class="num muted">${x.p.ppg.toFixed(1)}</td><td class="num">${x.min5.toFixed(1)}</td><td class="num muted">${x.p.mpg.toFixed(1)}</td></tr>`).join('')}</tbody></table></div><p class="muted small">Red = a player in better form than usual (a bigger threat for us); green = cooled down.</p></section>` : '';
    const ourFt = players.filter((p) => p.team === HAP_GAME_CODE && p.totals.fta >= 8 && p.mpg >= 8).map((p) => ({ p, pct: 100 * p.totals.ftm / p.totals.fta })).sort((a, b) => a.pct - b.pct);
    const ftList = roster.filter((p) => p.mpg >= 8 && p.totals.fta >= 4).map((p) => ({ p, pct: 100 * p.totals.ftm / p.totals.fta, close: closeShare(p.id) })).sort((a, b) => a.pct - b.pct);
    const closers = roster.map((p) => ({ p, close: closeShare(p.id) })).filter((x) => x.close > 0.15).sort((a, b) => b.close - a.close).slice(0, 8);
    // fives in the last 5 minutes of the 4th quarter, any score
    const lastFives = new Map();
    for (const e of pbpOk.filter((x) => x.game.home.code === oc || x.game.away.code === oc)) { const side = e.game.home.code === oc ? 'home' : 'away', me = oc, op = side === 'home' ? e.game.away.code : e.game.home.code; for (const s2 of e.periodStints) { if (s2.period !== 4 || s2.start == null) continue; const a = Math.max(s2.start, 2100), b = Math.min(s2.start + s2.secs, 2400); if (b <= a) continue; const k = s2[side].slice().sort().join(','); const f = b - a, frac = s2.secs ? f / s2.secs : 0; const o = lastFives.get(k) || { ids: s2[side], secs: 0, pf: 0, pa: 0, g: new Set() }; o.secs += f; o.pf += s2.pts[me] * frac; o.pa += s2.pts[op] * frac; o.g.add(e.game.gameCode); lastFives.set(k, o); } }
    const lf = [...lastFives.values()].sort((a, b) => b.secs - a.secs).slice(0, 4);
    const at = ATO?.find((x) => x.code === oc), ct = CLUTCH?.teams.find((x) => x.code === oc);
    const ctR = ct ? situRates({ secs: ct.secs, poss: ct.poss, possD: ct.possD, pf: ct.pf, pa: ct.pa, box: ct.box, opp: ct.opp }) : null;
    const clutchBy = new Map((CLUTCH?.players || []).filter((x) => x.team === oc).map((x) => [x.id, x]));
    const mmss = (s2) => `${Math.floor(s2 / 60)}:${String(Math.round(s2 % 60)).padStart(2, '0')}`;
    const endSheet = `<div class="r-two"><div><h3>Free-throw shooters — worst first</h3><table class="rtab"><thead><tr><th>Player</th><th class="num">FT</th><th class="num">FT%</th><th class="num">On court at the end</th></tr></thead><tbody>${ftList.map((x) => `<tr data-pname="${esc(pkey(x.p.name))}"${x.pct < 70 && x.close > 0.3 ? ' class="hap-row"' : ''}><td>${esc(x.p.name)}</td><td class="num">${x.p.totals.ftm}/${x.p.totals.fta}</td><td class="num ${x.pct < 70 ? 'neg' : x.pct >= 85 ? 'pos' : ''}"><strong>${x.pct.toFixed(0)}%</strong></td><td class="num">${Math.round(100 * x.close)}%</td></tr>`).join('')}</tbody></table><p class="muted small">Highlighted: under 70% from the line and often on the court in the last 4 minutes — candidates to foul.</p></div>
<div><h3>Who closes games</h3><table class="rtab"><thead><tr><th>Player</th><th class="num">On court, last 4 min</th><th class="num">Clutch PTS</th><th class="num">Clutch FG</th></tr></thead><tbody>${closers.map((x) => { const c = clutchBy.get(x.p.id); return `<tr data-pname="${esc(pkey(x.p.name))}"><td>${esc(x.p.name)}</td><td class="num"><strong>${Math.round(100 * x.close)}%</strong></td><td class="num">${c ? c.box.pts : '–'}</td><td class="num">${c ? `${c.box.fgm2 + c.box.fgm3}/${c.box.fga2 + c.box.fga3}` : '–'}</td></tr>`; }).join('')}</tbody></table></div></div>
${lf.length ? `<h3>Their most used fives in the last 5 minutes of the 4th quarter</h3><table class="rtab"><thead><tr><th>Lineup</th><th class="num">MIN</th><th class="num">Games</th><th class="num">Score</th></tr></thead><tbody>${lf.map((u) => `<tr data-pnames="${esc(u.ids.map((id) => pkey(nameOf.get(id) || id)).join('|'))}"><td class="small">${u.ids.map((id) => esc(nameOf.get(id) || id)).join(' · ')}</td><td class="num">${mmss(u.secs)}</td><td class="num">${u.g.size}</td><td class="num">${Math.round(u.pf)}–${Math.round(u.pa)}</td></tr>`).join('')}</tbody></table>` : ''}
<div class="r-grid">${ct ? `<div class="rs"><span>Clutch record</span><b>${ct.w}–${ct.l}</b></div><div class="rs"><span>Clutch net rating</span><b>${sg(ctR.net)}</b></div><div class="rs"><span>Clutch FT</span><b>${ct.box.ftm}/${ct.box.fta}</b></div>` : ''}${at && at.off.n ? `<div class="rs"><span>Points per possession after their timeouts</span><b>${(at.off.pts / at.off.n).toFixed(2)} <small>${ord(1 + ATO.filter((x) => x.off.n && x.off.pts / x.off.n > at.off.pts / at.off.n).length)}</small></b></div><div class="rs"><span>Last 2 min after timeouts</span><b>${at.off.late.n ? `${at.off.late.pts} pts / ${at.off.late.n}` : '–'}</b></div>` : ''}<div class="rs"><span>Team FT%</span><b>${f1(O.ftPct)}</b></div></div>`;
    // opponent player cards
    const cards = roster.filter((p) => p.mpg >= 10).slice(0, 9).map((p) => {
      const sh = ALLSHOTS.filter((x) => x.pid === p.id), r = rotBy.get(p.id), c = clutchBy.get(p.id), oo = onOffOf(p.id);
      const last = games.filter((g) => [...g.home.players, ...g.away.players].some((x) => x.id === p.id && x.min > 0)).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 5).map((g) => { const x = [...g.home.players, ...g.away.players].find((y) => y.id === p.id); return `${x.pts}<small>/${Math.round(x.min)}′</small>`; }).join(' · ');
      const t = p.totals;
      return `<article class="pcard" data-pname="${esc(pkey(p.name))}"><header><strong>${esc(p.name)}</strong><span class="muted small">${esc(posOf.get(p.id) || '')}</span></header>
<div class="pc-stats"><span><b>${f1(p.ppg)}</b> pts</span><span><b>${f1(p.rpg)}</b> reb</span><span><b>${f1(p.apg)}</b> ast</span><span><b>${f1(p.mpg)}</b> min</span><span><b>${f1(p.ts)}</b> TS%</span><span><b>${f1(p.usg)}</b> USG%</span><span><b>${t.fga3 ? (100 * t.fgm3 / t.fga3).toFixed(0) : '–'}%</b> 3P (${(t.fga3 / p.gp).toFixed(1)}/g)</span><span><b>${t.fta ? (100 * t.ftm / t.fta).toFixed(0) : '–'}%</b> FT</span>${oo?.swing != null ? `<span><b>${sg(oo.swing)}</b> on/off</span>` : ''}${c ? `<span><b>${c.box.pts}</b> clutch pts</span>` : ''}</div>
<p class="small"><span class="muted">Last 5 (pts/min):</span> ${last}</p>
${r ? `<div class="pc-rot" title="Share of games on the court in each minute">${r.share.map((v, m) => `<i class="${m % 10 === 0 ? 'q' : ''}" style="opacity:${(0.08 + 0.92 * Math.min(1, v)).toFixed(2)}"></i>`).join('')}</div><p class="muted small">Minutes pattern: Q1 → Q4</p>` : ''}
${sh.length >= 15 ? courtSvg(sh, { mode: 'zones', league: ALLSHOTS, title: p.name + ' zones' }) : ''}</article>`;
    }).join('');
    const H2H = games.filter((g) => (g.home.code === HAP_GAME_CODE && g.away.code === oc) || (g.away.code === HAP_GAME_CODE && g.home.code === oc));
    const body = `<p class="no-print" style="margin:0"><button type="button" class="btn" id="print-btn">Download the pack as PDF</button> <a class="btn ghost" href="team-${safe(oc)}-report.html">Full pre-game report</a> <a class="btn ghost" href="matchup.html?a=${encodeURIComponent(HAP_GAME_CODE)}&b=${encodeURIComponent(oc)}">Matchup</a></p>
<header class="print-only split-ph"><div class="r-kicker">Hapoel Tel Aviv · Game-day pack</div><h1>${home ? 'Hapoel vs ' + esc(ON) : 'Hapoel at ' + esc(ON)}</h1><div class="r-meta">${esc(nx.utc ? nx.utc.slice(0, 16).replace('T', ' ') + ' UTC' : '')}${nx.rn ? ' · ' + esc(nx.rn) : ''}</div></header>
<section class="card"><h2>The game</h2><div class="r-grid"><div class="rs"><span>Records</span><b>Hapoel ${Hh.w}–${Hh.l} · ${esc(O.tv)} ${O.w}–${O.l}</b></div>${pr ? `<div class="rs"><span>Expected score</span><b>${home ? `Hapoel ${Math.round(pr.ph)}–${Math.round(pr.pa)}` : `Hapoel ${Math.round(pr.pa)}–${Math.round(pr.ph)}`}</b></div><div class="rs"><span>Hapoel win chance</span><b>${Math.round(100 * hapWin)}%</b></div>` : ''}<div class="rs"><span>Earlier meetings</span><b>${H2H.length ? H2H.map((g) => { const me = g.home.code === HAP_GAME_CODE ? g.home : g.away, op = me === g.home ? g.away : g.home; return `${me.score > op.score ? 'W' : 'L'} ${me.score}–${op.score}`; }).join(', ') : 'None this season'}</b></div></div>
<h3>Team numbers</h3>${compTable}<p class="muted small">Small numbers are league ranks. Green = Hapoel better.</p></section>
<div id="avail-note" class="no-print"></div>
${rematchHtml(oc)}
<p class="no-print"><a class="btn ghost" href="pregame-report.html?team=${safe(oc)}">📋 Open the pre-game scouting report</a></p>${probableFiveHtml(oc)}${oppAlertsHtml(oc)}${oppChangedHtml(oc)}${oppScheduleHtml(oc, nx?.utc?.slice(0, 10))}${oppFirst5Html(oc)}${oppBestFivesHtml(oc)}${oppLateHtml(oc)}${oppFtHtml(oc)}${oppHistoryHtml(oc)}${oppRotationGridHtml(oc)}<p class="no-print"><button type="button" class="btn ghost" id="offline-btn">⤓ Save this pack for offline (flights)</button> <span id="offline-msg" class="muted small"></span></p>
<section class="card gd-end"><h2>End-of-game sheet — ${esc(ON)}</h2>${endSheet}${ourFt.length ? `<h3>Our free-throw shooters — who should have the ball late</h3><div class="scroll"><table class="rtab"><thead><tr><th>Player</th><th class="num">FT</th><th class="num">FT%</th><th class="num">FTA / game</th></tr></thead><tbody>${ourFt.map((x) => `<tr data-pname="${esc(pkey(x.p.name))}"><td>${esc(x.p.name)}</td><td class="num">${x.p.totals.ftm}/${x.p.totals.fta}</td><td class="num ${x.pct < 70 ? 'neg' : x.pct >= 85 ? 'pos' : ''}"><strong>${x.pct.toFixed(0)}%</strong></td><td class="num">${(x.p.totals.fta / x.p.gp).toFixed(1)}</td></tr>`).join('')}</tbody></table></div><p class="muted small">Worst first. Red = under 70%: the player opponents will look to foul late in close games.</p>` : ''}</section>
${formHtml}
${(() => { const h = INS?.habitFor(oc); if (!h) return ''; return `<section class="card"><h2>${esc(ON)} coach habits</h2><div class="r-grid"><div class="rs"><span>Timeouts per game</span><b>${h.toG.toFixed(1)}</b></div><div class="rs"><span>Calls a timeout after a 6+ run</span><b>${h.run6 == null ? '–' : Math.round(100 * h.run6) + '%'}</b></div><div class="rs"><span>Our run before his timeout (avg)</span><b>${h.avgRun == null ? '–' : h.avgRun.toFixed(1)} pts</b></div><div class="rs"><span>First substitution (Q1 clock)</span><b>${INS.clk(h.firstSub)}</b></div><div class="rs"><span>Starters' Q1 minutes</span><b>${h.sq == null ? '–' : (h.sq / 60).toFixed(1)}</b></div><div class="rs"><span>Players used in last 5 min of close games</span><b>${h.lateUsed == null ? '–' : h.lateUsed.toFixed(1)}</b></div></div><p class="muted small"><a href="coach-habits.html">Every coach</a> · <a href="team-${safe(oc)}-passing.html">${esc(ON)} passing network</a></p></section>`; })()}
${(() => { const ks = keysFor(oc); return ks.length ? `<section class="card"><h2>Keys to the game (automatic)</h2><p class="muted">The numbers that best separate ${esc(ON)}’s wins from its losses this season, with the line between them. After the game, the Hapoel game report checks each one.</p><ol class="ud">${ks.map((x) => `<li>${keyText(x, ON)}</li>`).join('')}</ol><p class="muted small">Your own keys: <a href="keys.html">Keys to the game &amp; season goals</a>.</p></section>` : ''; })()}
${rot ? `<section class="card"><h2>When ${esc(ON)} rest their players</h2>${restStrip(rot)}</section>` : ''}
${(() => { const G = INS?.GM; if (!G) return ''; const a = G.ato(oc), d = G.adj(oc); if (!a || !a.n) return ''; const f2 = (v) => (Number.isFinite(v) ? v.toFixed(2) : '–'), sg = (v) => (Number.isFinite(v) ? (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(1) : '–'); return `<section class="card"><h2>${esc(ON)} after timeouts and adjustments</h2><div class="r-grid"><div class="rs"><span>Points per possession after their timeouts</span><b>${f2(a.pts / a.n)} <small>normal ${f2(a.base / a.bn)} · ${a.n} times</small></b></div><div class="rs"><span>Last 2 min after their timeouts</span><b>${a.late ? f2(a.lpts / a.late) : '–'} <small>${a.late} times</small></b></div>${d ? `<div class="rs"><span>3rd quarter when trailing at half</span><b>${d.tr ? sg(d.trQ3 / d.tr) : '–'} <small>${d.tr} games</small></b></div><div class="rs"><span>New starting five after a loss</span><b>${d.nL ? Math.round(100 * d.chL / d.nL) + '%' : '–'}</b></div>` : ''}</div><h3>Who finishes their ATO plays</h3>${G.finTable(oc)}<h3>Last 2 minutes of close games</h3>${G.lateTable(oc)}<p class="muted small"><a href="game-management.html">Game management: every team</a></p></section>`; })()}
<!--DOMESTIC:${esc(oc)}-->

<section class="card gd-cards"><h2>${esc(ON)} — player cards</h2><div class="pcards">${cards}</div><p class="muted small">Season numbers. On/off = their team's net rating with him on minus off. Zones: red = better than the league, blue = worse.</p></section>`;
    writePage('gameday-next.html', `Game-day pack: Hapoel ${home ? 'vs' : 'at'} ${O.tv}`, `<div class="split-page">${body}</div>`, HOME,
      cover({ kicker: esc(nx.rn || 'Next game'), title: `Game-day pack: ${home ? 'vs' : 'at'} ${esc(ON)}`, lede: 'Everything for the next game in one place: the numbers, a prediction, the end-of-game sheet and a card for every opponent player. Download it as one PDF.' }),
      { scripts: `<script>document.getElementById('print-btn').addEventListener('click', () => window.print());</script>${STAFF_TAG}` });
  }
}

// ---- Glossary ----
{
  const all = GLOSSARY.flatMap(([, items]) => items);
  const live = all.filter((x) => x[5] === 'live').length;
  writePage('glossary.html', 'Glossary', `
<section class="card"><div class="gl-bar"><input type="search" id="gl-q" placeholder="Search: TS%, usage, rebound…" aria-label="Search the glossary">
<div class="tabs" role="group" aria-label="Show"><button type="button" data-gl="all" aria-pressed="true">All</button><button type="button" data-gl="live" aria-pressed="false">On HTA LAB</button><button type="button" data-gl="soon" aria-pressed="false">Coming</button></div></div></section>
${GLOSSARY.map(([section, items]) => `<section class="card gl-sec"><h2>${esc(section)}</h2><dl class="gl">
${items.map(([ab, name, def, formula, where, status]) => `<div class="gl-item" data-status="${status}" data-text="${esc((ab + ' ' + name + ' ' + def).toLowerCase())}"><dt><span class="gl-ab">${esc(ab)}</span><span class="gl-name">${esc(name)}</span><span class="chip ${status === 'live' ? 'hot' : ''}">${status === 'live' ? 'On HTA LAB' : 'Coming'}</span></dt>
<dd><p>${esc(def)}</p>${formula ? `<code>${esc(formula)}</code>` : ''}<p class="muted small">${status === 'live' ? 'Where: ' : ''}${esc(where)}</p></dd></div>`).join('')}
</dl></section>`).join('')}
<p class="muted small">${live} of ${all.length} stats are on HTA LAB today. Formulas in detail: <a href="method.html">How we calculate</a>.</p>
<script>(function(){var q=document.getElementById('gl-q'),mode='all';function f(){var t=q.value.toLowerCase();document.querySelectorAll('.gl-item').forEach(function(i){i.hidden=!((mode==='all'||i.dataset.status===mode)&&(!t||i.dataset.text.indexOf(t)>-1));});document.querySelectorAll('.gl-sec').forEach(function(s){s.hidden=!s.querySelector('.gl-item:not([hidden])');});}
q.addEventListener('input',f);document.querySelectorAll('[data-gl]').forEach(function(b){b.addEventListener('click',function(){mode=b.dataset.gl;document.querySelectorAll('[data-gl]').forEach(function(x){x.setAttribute('aria-pressed',x===b);});f();});});})();</script>`,
  'glossary.html', cover({ kicker: 'Reference', title: 'Glossary', lede: `Every stat in basketball analytics, explained in plain words with its formula. ${live} of ${all.length} are already on HTA LAB; the rest are marked as coming.` }));
}

// ---- Matchup (head-to-head) ----
{
  const METRICS = [['ortg', 'Offensive rating', true, 'points per 100'], ['drtg', 'Defensive rating', false, 'allowed per 100'], ['net', 'Net rating', true], ['pace', 'Pace', null, 'possessions per 40'],
    ['efg', 'Effective FG%', true], ['efgD', 'Opponent eFG%', false], ['threeRate', 'Share of shots from three', null], ['threePct', '3P%', true], ['threePctD', 'Opponent 3P%', false],
    ['tov100', 'Turnovers per 100', false], ['tov100D', 'Forced turnovers per 100', true], ['orebPct', 'Offensive rebound %', true], ['drebPct', 'Defensive rebound %', true],
    ['ftr', 'Free throws per 100 shots', true], ['ftrD', 'Opponent FT per 100 shots', false], ['astRate', 'Assisted baskets %', true]];
  const data = {
    defaultA: teams.some((t) => t.code === 'HTA') ? 'HTA' : teams[0]?.code,
    defaultB: teams.find((t) => t.code !== 'HTA')?.code,
    metrics: METRICS,
    teams: teams.map((t) => {
      const list = teamGames(games, t.code);
      return {
        code: t.code, tv: t.tv, name: titleCase(t.name), crest: crests.get(t.code) || null, href: teamHref(t.code),
        w: t.w, l: t.l, rank: t.rank, form: list.slice(0, 5).map((g) => (g.win ? 'W' : 'L')).join(' '),
        ...Object.fromEntries(METRICS.map(([k]) => [k, +t[k].toFixed(2)])), ranks: t.ranks,
        players: players.filter((p) => p.team === t.code).sort((a, b) => b.totalMin - a.totalMin).slice(0, 7)
          .map((p) => ({ name: p.name, href: playerHref(p.id), mpg: +p.mpg.toFixed(1), ppg: +p.ppg.toFixed(1), rpg: +p.rpg.toFixed(1), apg: +p.apg.toFixed(1), pir: +p.pirpg.toFixed(1) }))
      };
    }),
    games: games.map((g) => ({ h: g.home.code, v: g.away.code, hs: g.home.score, vs: g.away.score, date: g.date, round: g.round, gc: g.gameCode, href: gameHref(g.gameCode) }))
  };
  // ---- More for the matchup: situations, quarters, shot zones, every player (with ranks across the league) ----
  const rankIn = (vals, hi) => { const arr = Object.values(vals).filter((v) => v != null && Number.isFinite(v)).sort((x, y) => (hi ? y - x : x - y)); return (v) => (v == null || !Number.isFinite(v) ? null : 1 + arr.indexOf(v)); };
  const X = {};
  for (const t of teams) {
    const list = games.filter((g) => g.home.code === t.code || g.away.code === t.code), n = list.length || 1;
    const fl = FLOW?.find((x) => x.code === t.code), ct = CLUTCH?.teams.find((x) => x.code === t.code), at = ATO?.find((x) => x.code === t.code);
    const sh = ALLSHOTS.filter((x) => x.team === t.code), shD = ALLSHOTS.filter((x) => x.opp === t.code);
    const ctR = ct ? situRates({ secs: ct.secs, poss: ct.poss, possD: ct.possD, pf: ct.pf, pa: ct.pa, box: ct.box, opp: ct.opp }) : null;
    const q = [0, 1, 2, 3].map((i) => { let f = 0, a = 0, k = 0; for (const g of list) { const me = g.home.code === t.code ? g.home : g.away, op = g.home.code === t.code ? g.away : g.home; if (me.quarters?.length > i && op.quarters?.length > i) { f += me.quarters[i]; a += op.quarters[i]; k++; } } return k ? (f - a) / k : null; });
    const benchPg = list.reduce((s2, g) => { const me = g.home.code === t.code ? g.home : g.away; return s2 + me.players.filter((p) => !p.starter).reduce((a, p) => a + p.pts, 0); }, 0) / n;
    X[t.code] = {
      offTO: fl ? fl.offTO / fl.games : null, offTOA: fl ? fl.offTOA / fl.games : null, second: fl ? fl.second / fl.games : null, secondA: fl ? fl.secondA / fl.games : null,
      runs: fl ? fl.runs / fl.games : null, runsA: fl ? fl.runsA / fl.games : null, lastMin: fl ? fl.lastMin / fl.games : null,
      fb: sh.length ? sh.filter((x) => x.made && x.fb).reduce((a, x) => a + (x.is3 ? 3 : 2), 0) / n : null, fbA: shD.length ? shD.filter((x) => x.made && x.fb).reduce((a, x) => a + (x.is3 ? 3 : 2), 0) / n : null,
      paint: sh.length ? 2 * sh.filter((x) => x.made && !x.is3 && (x.z === 'rim' || x.z === 'paint')).length / n : null, paintA: shD.length ? 2 * shD.filter((x) => x.made && !x.is3 && (x.z === 'rim' || x.z === 'paint')).length / n : null,
      bench: benchPg, clutchNet: ctR?.net ?? null, clutchRec: ct ? `${ct.w}–${ct.l}` : null, atoPPP: at && at.off.n ? at.off.pts / at.off.n : null, atoN: at?.off.n ?? null, atoDef: at && at.def.n ? at.def.pts / at.def.n : null,
      q1: q[0], q2: q[1], q3: q[2], q4: q[3],
      zones: sh.length ? { off: zoneRows(sh, ALLSHOTS).map((r) => [r.label, r.pct, r.share, r.lpct, r.m, r.a]), def: zoneRows(shD, ALLSHOTS).map((r) => [r.label, r.pct, r.share, r.lpct, r.m, r.a]),
        svgOff: courtSvg(sh, { mode: 'zones', league: ALLSHOTS, title: 'Offense zones' }), svgDef: courtSvg(shD, { mode: 'zones', league: ALLSHOTS, title: 'Defense zones' }) } : null
    };
  }
  // [key, label, higher is better, hint]
  const XM = [['offTO', 'Points off turnovers', true], ['offTOA', 'Opp points off turnovers', false], ['second', 'Second-chance points', true], ['secondA', 'Opp second-chance points', false],
    ['fb', 'Fast-break points', true], ['fbA', 'Opp fast-break points', false], ['paint', 'Points in the paint', true], ['paintA', 'Opp points in the paint', false],
    ['bench', 'Bench points', true], ['runs', 'Runs of 8+ per game', true], ['runsA', 'Opp runs of 8+ per game', false], ['lastMin', 'Points in last minute of quarters', true],
    ['clutchNet', 'Clutch net rating', true, 'last 5 min, within 5'], ['atoPPP', 'Points per possession after timeouts', true], ['atoDef', 'Allowed after opp timeouts', false],
    ['q1', '1st quarter margin', true], ['q2', '2nd quarter margin', true], ['q3', '3rd quarter margin', true], ['q4', '4th quarter margin', true]].filter(([k]) => teams.some((t) => X[t.code][k] != null));
  for (const [k, , hi] of XM) { const r = rankIn(Object.fromEntries(teams.map((t) => [t.code, X[t.code][k]])), hi); for (const t of teams) { X[t.code].xr ||= {}; X[t.code].xr[k] = r(X[t.code][k]); } }
  data.xmetrics = XM;
  const r1 = (v, d = 1) => (v == null || !Number.isFinite(v) ? null : +v.toFixed(d));
  const clutchPts = new Map((CLUTCH?.players || []).map((p) => [p.id + '|' + p.team, p.box.pts]));
  for (const T of data.teams) {
    T.x = Object.fromEntries(Object.entries(X[T.code]).map(([k, v]) => [k, typeof v === 'number' ? r1(v, k.startsWith('ato') ? 2 : 1) : v]));
    T.roster = players.filter((p) => p.team === T.code && p.mpg >= 4 && p.gp >= 2).sort((a, b) => b.totalMin - a.totalMin).map((p) => {
      const t2 = p.totals; const oo = onOffOf(p.id);
      return { name: p.name, href: playerHref(p.id), pos: posOf.get(p.id) || '', gp: p.gp, gs: p.gs, mpg: r1(p.mpg), ppg: r1(p.ppg), rpg: r1(p.rpg), apg: r1(p.apg), spg: r1(p.spg), bpg: r1(p.bpg), tpg: r1(p.tpg),
        p2: t2.fga2 ? r1(100 * t2.fgm2 / t2.fga2) : null, p3: t2.fga3 ? r1(100 * t2.fgm3 / t2.fga3) : null, a3: r1(t2.fga3 / p.gp), ft: t2.fta ? r1(100 * t2.ftm / t2.fta) : null,
        ts: r1(p.ts), usg: r1(p.usg), pir: r1(p.pirpg), pm: r1(p.pmpg), onoff: r1(oo?.swing ?? null), imp: r1(IMPACT?.values.get(p.id) ?? null), clutch: clutchPts.get(p.id + '|' + p.team) ?? null };
    });
  }
  writeFileSync(join(OUT, 'matchup.json'), JSON.stringify(data));
  writePage('matchup.html', 'Matchup', `<div id="matchup-app"><p class="muted">Loading…</p></div>`, 'matchup.html',
    cover({ kicker: esc(roundLine), title: 'Matchup', lede: 'Put any two teams side by side: ratings, four factors, this season’s meetings, key players, and where the mismatches are.' }),
    { scripts: `<script src="matchup.js?v=${assetVersion()}" defer></script>` });
}

// ---- HAPOEL – SCHEDULE: every Hapoel Tel Aviv game of the season, EuroLeague + Winner League ----
if (IS_EL) {
  const H_EL = cfg.hapoelCode || 'HTA';
  const rows = [];
  const byCode = new Map(games.map((g) => [Number(g.gameCode), g]));
  // EuroLeague: the schedule has every game (played and to play) with its time; results from the box scores.
  for (const x of schedule) {
    if (x.h?.code !== H_EL && x.a?.code !== H_EL) continue;
    const g = byCode.get(Number(x.c)), home = x.h.code === H_EL, opp = home ? x.a : x.h;
    const me = g ? (home ? g.home : g.away) : null, op = g ? (home ? g.away : g.home) : null;
    rows.push({ comp: 'EL', utc: x.utc, round: x.r, home, opp: { name: titleCase(opp.name || opp.code), crest: crests.get(opp.code) || null, href: teamHref(opp.code) }, venue: x.venue ? titleCase(x.venue) : '',
      result: me ? { for: me.score, against: op.score } : null, href: g ? gameHref(g.gameCode) : null });
  }
  // EuroLeague games played but missing from the schedule file (should not happen, but never lose a result).
  for (const g of games) if ((g.home.code === H_EL || g.away.code === H_EL) && !schedule.some((x) => Number(x.c) === Number(g.gameCode))) {
    const home = g.home.code === H_EL, me = home ? g.home : g.away, op = home ? g.away : g.home;
    rows.push({ comp: 'EL', utc: g.date + 'T18:00:00Z', dateOnly: true, round: g.round, home, opp: { name: titleCase(op.name), crest: crests.get(op.code) || null, href: teamHref(op.code) }, venue: '', result: { for: me.score, against: op.score }, href: gameHref(g.gameCode) });
  }
  // Winner League (Israel): same data the /il/ pages are built from.
  let ilNote = '';
  const ilDir = join('data', 'raw', cfg.leagues?.il?.dataDir || 'ISR2027');
  if (!sample && existsSync(join(ilDir, '_schedule.json'))) {
    try {
      const ilClubs = JSON.parse(readFileSync(join(ilDir, '_clubs.json')));
      const me = ilClubs.find((c) => /hapoel/i.test(c.name) && /tel[ -]?aviv/i.test(c.name));
      const ilCrest = new Map(ilClubs.map((c) => [c.code, c.crest]));
      if (me) for (const x of JSON.parse(readFileSync(join(ilDir, '_schedule.json')))) {
        if (x.h?.code !== me.code && x.a?.code !== me.code) continue;
        const home = x.h.code === me.code, opp = home ? x.a : x.h;
        let result = null;
        const f = join(ilDir, `${x.c}.json`);
        if (x.played && existsSync(f)) { const g = parseGame(JSON.parse(readFileSync(f))); const mine = home ? g.home : g.away, theirs = home ? g.away : g.home; result = { for: mine.score, against: theirs.score }; }
        rows.push({ comp: 'IL', utc: x.utc, round: x.r, home, opp: { name: titleCase(opp.name || opp.code), crest: ilCrest.get(opp.code) || null, href: `il/team-${safe(opp.code)}.html` }, venue: x.venue || '',
          result, href: result ? `il/game-${safe(String(x.c))}.html` : null });
      }
      else ilNote = 'Hapoel Tel Aviv was not found in the Winner League team list.';
    } catch (err) { ilNote = 'The Winner League schedule could not be read: ' + err.message; }
  }
  rows.sort((a, b) => String(a.utc || '9').localeCompare(String(b.utc || '9')));
  const COMP = { EL: 'EuroLeague', IL: 'Winner League' };
  const rec = (c) => { const r = rows.filter((x) => x.result && (!c || x.comp === c)); const w = r.filter((x) => x.result.for > x.result.against).length; return `${w}–${r.length - w}`; };
  const next = rows.find((x) => !x.result && x.utc && Date.parse(x.utc) > Date.now() - 3 * 3600000);
  const last = [...rows].reverse().find((x) => x.result);
  const months = new Map();
  for (const x of rows) { const k = (x.utc || '').slice(0, 7) || 'tbd'; if (!months.has(k)) months.set(k, []); months.get(k).push(x); }
  const monthName = (k) => (k === 'tbd' ? 'Date to be confirmed' : new Date(k + '-15T12:00:00Z').toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }));
  const row = (x) => {
    const res = x.result ? `<span class="hs-res ${x.result.for > x.result.against ? 'w' : 'l'}">${x.result.for > x.result.against ? 'W' : 'L'} ${x.result.for}–${x.result.against}</span>` : `<span class="hs-res up">${x.utc ? 'Upcoming' : 'TBD'}</span>`;
    const inner = `<span class="hs-date">${x.dateOnly ? esc(fmtDate(x.utc.slice(0, 10))) : x.utc ? `<time data-utc="${esc(x.utc)}" datetime="${esc(x.utc)}">${esc(x.utc.slice(0, 10))}</time>` : 'TBD'}</span>
<span class="hs-comp ${x.comp.toLowerCase()}">${COMP[x.comp]}${x.round ? ` · Rd ${x.round}` : ''}</span>
<span class="hs-ha">${x.home ? 'vs' : '@'}</span>
<span class="hs-opp">${x.opp.crest ? `<img src="${esc(x.opp.crest)}" alt="" width="26" height="26" loading="lazy">` : '<i></i>'}<b>${esc(x.opp.name)}</b></span>
<span class="hs-venue">${esc(x.venue || (x.home ? 'Home' : 'Away'))}</span>${res}`;
    return x.href ? `<a class="hs-row" href="${esc(x.href)}" data-c="${x.comp}" data-h="${x.home ? 1 : 0}" data-p="${x.result ? 1 : 0}">${inner}</a>`
      : `<div class="hs-row" data-c="${x.comp}" data-h="${x.home ? 1 : 0}" data-p="0">${inner}</div>`;
  };
  // Calendar file for phones and Outlook (times in UTC; every calendar shows them in local time).
  const icsDate = (iso) => iso.replace(/[-:]/g, '').replace(/\.\d+/, '').replace(/Z?$/, 'Z');
  const icsEsc = (t) => String(t).replace(/[\;,]/g, (m) => '\\' + m).replace(/\n/g, '\\n');
  const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//HTA LAB//Hapoel schedule//EN', 'CALSCALE:GREGORIAN', 'X-WR-CALNAME:Hapoel Tel Aviv 2026-27',
    ...rows.filter((x) => x.utc && !x.dateOnly).flatMap((x) => {
      const end = new Date(Date.parse(x.utc) + 2 * 3600000).toISOString();
      return ['BEGIN:VEVENT', `UID:hta-${x.comp}-${x.utc}@hta-lab.github.io`, `DTSTAMP:${icsDate(new Date().toISOString())}`, `DTSTART:${icsDate(x.utc)}`, `DTEND:${icsDate(end)}`,
        `SUMMARY:${icsEsc((x.home ? 'Hapoel Tel Aviv vs ' : x.opp.name + ' vs ') + (x.home ? x.opp.name : 'Hapoel Tel Aviv') + ` (${COMP[x.comp]})` + (x.result ? ` ${x.result.for}–${x.result.against}` : ''))}`,
        ...(x.venue ? [`LOCATION:${icsEsc(x.venue)}`] : []), 'END:VEVENT'];
    }), 'END:VCALENDAR'].join('\r\n');
  writeFileSync(join(OUT, 'hapoel-schedule.ics'), ics);
  writePage('hapoel-schedule.html', 'Hapoel schedule', `
<p class="no-print"><a class="btn" href="${IS_EL ? '' : '../'}calendar.html">📅 Monthly calendar view, with the players’ birthdays</a></p>
<div class="tiles">
<div class="tile"><span class="label">Season record</span><span class="big">${rec()}</span><span class="sub">EuroLeague ${rec('EL')} · Winner League ${rec('IL')}</span></div>
${next ? `<div class="tile mvp-tile"><span class="label">Next game</span><span class="big hs-next">${next.home ? 'vs' : '@'} ${esc(next.opp.name)}</span><span class="sub"><time data-utc="${esc(next.utc)}">${esc(next.utc.slice(0, 10))}</time> · ${COMP[next.comp]}</span></div>` : ''}
${last ? `<a class="tile" href="${esc(last.href || '#')}"><span class="label">Last game</span><span class="big">${last.result.for > last.result.against ? 'W' : 'L'} ${last.result.for}–${last.result.against}</span><span class="sub">${last.home ? 'vs' : '@'} ${esc(last.opp.name)} · ${COMP[last.comp]}</span></a>` : ''}
<div class="tile"><span class="label">Games</span><span class="big">${rows.length}</span><span class="sub">${rows.filter((x) => x.result).length} played · ${rows.filter((x) => !x.result).length} to play</span></div>
</div>
<section class="card">
<div class="hs-bar"><div class="filters" id="hs-filter">
<label>Competition <select data-f="c"><option value="">All</option><option value="EL">EuroLeague</option><option value="IL">Winner League</option></select></label>
<label>Venue <select data-f="h"><option value="">Home and away</option><option value="1">Home</option><option value="0">Away</option></select></label>
<label>Games <select data-f="p"><option value="">All</option><option value="0">Still to play</option><option value="1">Played</option></select></label>
<span class="muted small" data-f="n"></span></div>
<a class="btn" href="hapoel-schedule.ics" download>Add to my calendar (.ics)</a></div>
${ilNote ? `<p class="note-warn">${esc(ilNote)}</p>` : ''}
${[...months].map(([k, list]) => `<h2 class="hs-month">${esc(monthName(k))}</h2><div class="hs-list">${list.map(row).join('')}</div>`).join('')}
<p class="muted small">Times in your time zone. Click a played game for the full box score and analysis. The calendar file works with iPhone, Google Calendar and Outlook; download it again later to get time changes.</p>
</section>
<script>
(() => {
  const box = document.getElementById('hs-filter'); if (!box) return;
  const f = (k) => box.querySelector('[data-f="' + k + '"]');
  const apply = () => {
    let n = 0;
    document.querySelectorAll('.hs-row').forEach((r) => { const ok = (!f('c').value || r.dataset.c === f('c').value) && (!f('h').value || r.dataset.h === f('h').value) && (!f('p').value || r.dataset.p === f('p').value); r.hidden = !ok; if (ok) n++; });
    document.querySelectorAll('.hs-month').forEach((h) => { const list = h.nextElementSibling; h.hidden = ![...list.children].some((r) => !r.hidden); });
    f('n').textContent = n + ' game' + (n === 1 ? '' : 's');
  };
  box.addEventListener('change', apply); apply();
  const nx = [...document.querySelectorAll('.hs-row[data-p="0"]')][0]; if (nx) nx.classList.add('hs-isnext');
})();
</script>`, 'hapoel-schedule.html', cover({ kicker: 'Hapoel Tel Aviv', title: 'Hapoel schedule', lede: 'Every game of the season in one place — EuroLeague and Winner League — with results, upcoming games in your time zone and a calendar file for your phone.' }));
  console.log(`✓ Hapoel schedule: ${rows.length} games (${rows.filter((x) => x.comp === 'EL').length} EuroLeague, ${rows.filter((x) => x.comp === 'IL').length} Winner League)`);
}

// ---- HAPOEL – INTERNAL (password-protected, encrypted in the browser) ----
if (IS_EL) {
  const IC = cfg.internal || {};
  const encFiles = existsSync('internal') ? readdirSync('internal').filter((f) => /^[a-z0-9][a-z0-9-]{0,80}\.enc$/.test(f)).sort() : [];
  mkdirSync(join(OUT, 'internal'), { recursive: true });
  for (const f of encFiles) {
    const text = readFileSync(join('internal', f), 'utf8');
    try { const o = JSON.parse(text); if (![1, 2].includes(o.v) || !o.iv || !o.ct) throw new Error('not an encrypted document'); }
    catch (e) { console.warn(`Skipping internal/${f}: ${e.message}`); continue; }
    writeFileSync(join(OUT, 'internal', f), text);
  }
  // Encrypted file parts (binary). Published only if their description file is published.
  const partFiles = existsSync('internal') ? readdirSync('internal').filter((f) => /^[a-z0-9][a-z0-9-]{0,80}-\d{1,3}\.part$/.test(f)) : [];
  for (const f of partFiles) {
    const owner = f.replace(/-\d{1,3}\.part$/, '.enc');
    if (encFiles.includes(owner)) copyFileSync(join('internal', f), join(OUT, 'internal', f));
  }
  const published = encFiles.filter((f) => existsSync(join(OUT, 'internal', f)));
  writeFileSync(join(OUT, 'internal', 'index.json'), JSON.stringify(published));
  // Warn loudly if anything that is not an encrypted document was put in the folder.
  if (existsSync('internal')) for (const f of readdirSync('internal')) {
    if (f !== 'README.md' && !f.endsWith('.enc') && !f.endsWith('.part')) console.warn(`WARNING: internal/${f} is not an encrypted .enc file. It is NOT published, but it IS visible in the public GitHub repository. Delete it there.`);
  }
  // The repository is taken from GitHub Actions when building there, so the site keeps working if it moves.
  const REPO = process.env.GITHUB_REPOSITORY || IC.repo;
  const BRANCH = process.env.GITHUB_REF_NAME || 'main';
  const clientCfg = JSON.stringify({ salt: IC.salt, iterations: IC.iterations, uploadUrl: `https://github.com/${REPO}/upload/${BRANCH}/internal`, repo: REPO, branch: BRANCH, categories: IC.categories, teams: teams.map((t) => titleCase(t.name)).sort() }).replace(/</g, '\\u003c');
  const extra = {
    head: '<meta name="robots" content="noindex, nofollow">',
    scripts: `<script>window.HTA_INTERNAL = ${clientCfg};</script>\n<script src="internal.js?v=${assetVersion()}" defer></script>`
  };
  const internalCover = (lede) => cover({ kicker: 'Staff only', title: esc(IC.title || 'Internal'), lede });
  writePage('internal.html', IC.title || 'Internal', `<div id="internal-app" data-mode="vault"><p class="muted">Loading…</p></div>
<noscript><p>The internal section needs JavaScript.</p></noscript>`, 'internal.html',
    internalCover('Strategy, scouting reports and game plans for the Hapoel staff. Every document is locked with the team password and opened only on your device.'), extra);
  writePage('internal-upload.html', 'Add internal document', `<div id="internal-app" data-mode="upload"><p class="muted">Loading…</p></div>`, 'internal.html',
    internalCover('Add a document. It is locked here in your browser before it goes anywhere.'), extra);
  console.log(`✓ Internal section: ${published.length} encrypted document(s)`);
}

// ---- Scouting: staff database (encrypted in the repository) + official stats pool ----
if (IS_EL) {
  const IC = cfg.internal || {};
  const today = new Date().toISOString().slice(0, 10);
  const el = poolRows(players, { src: 'EL', teamName: (c) => titleCase(teams.find((t) => t.code === c)?.name || c), people: peopleIndex, crests, today });
  const ecRows = [], ecNotes = [];
  for (const season of sample ? [] : (cfg.scoutingSeasons || [])) {
    const r = poolFromDir(join('data', 'raw', season), season[0] === 'U' ? 'EC' : season[0], today);
    for (const row of r.rows) { row[4] = titleCase(row[4]); ecRows.push(row); }
    if (r.games) ecNotes.push(`EuroCup: ${r.rows.length} players from ${r.games} games`);
    console.log(`✓ Scouting pool ${season}: ${r.rows.length} players from ${r.games} games` + (r.skipped ? ` (${r.skipped} games left out by the checks)` : ''));
  }
  for (const [key, L] of sample ? [] : Object.entries(cfg.leagues || {})) {
    const r = poolFromDir(join('data', 'raw', L.dataDir), L.poolCode, today);
    for (const row of r.rows) { if (L.poolCode === 'EC') row[4] = titleCase(row[4]); ecRows.push(row); }
    if (r.games) ecNotes.push(`${L.leagueName}: ${r.rows.length} players from ${r.games} games`);
    // Hapoel players on the roster who have not played yet (new signings): in the pool too, so photos and notes can be added
    try {
      const ppl = JSON.parse(readFileSync(join('data', 'raw', L.dataDir, '_people.json'), 'utf8')), arr = Array.isArray(ppl) ? ppl : Object.values(ppl);
      const have = new Set(r.rows.map((x) => x[1])), ref = r.rows.find((x) => x[3] === 'HTA');
      for (const p of arr) if (p.club === 'HTA' && p.active !== false && !have.has(p.code) && p.engName) {
        const age = p.birthDate ? Math.floor((Date.parse(today) - Date.parse(p.birthDate)) / 31557600000) : null;
        ecRows.push([L.poolCode, p.code, p.engName, 'HTA', ref ? ref[4] : 'Hapoel Tel Aviv', p.position || '', p.height || null, age, p.country || '', 0, ...Array(18).fill(0), ref ? ref[28] : '']);
      }
    } catch { /* no roster file for this league */ }
    console.log(`✓ Scouting pool ${key}: ${r.rows.length} players from ${r.games} games` + (r.skipped ? ` (${r.skipped} games left out by the checks)` : ''));
  }
  writeFileSync(join(OUT, 'scouting-pool.json'), JSON.stringify({ note: [`EuroLeague: ${el.length} players from ${info.games} games`, ...ecNotes].join(' · ') + '. Official stats, updated nightly.', players: [...el, ...ecRows] }));
  const REPO = process.env.GITHUB_REPOSITORY || IC.repo;
  const BRANCH = process.env.GITHUB_REF_NAME || 'main';
  const sc = JSON.stringify({ salt: IC.salt, iterations: IC.iterations, repo: REPO, branch: BRANCH, path: 'scouting/db.enc', seasonLabel: cfg.seasonLabel }).replace(/</g, '\\u003c');
  writePage('scouting.html', 'Scouting', `<div id="scouting-app"><p class="muted">Loading…</p></div><noscript><p>The scouting section needs JavaScript.</p></noscript>`, 'scouting.html',
    cover({ kicker: 'Staff only', title: 'Scouting', lede: 'Every EuroLeague and EuroCup player with official stats, plus anyone in the world you add or import. Build folders, rate players, write notes — locked with the team password and shared with the whole staff.' }),
    { head: '<meta name="robots" content="noindex, nofollow">', scripts: `<script>window.HTA_SCOUT = ${sc};</script>\n<script src="scouting.js?v=${assetVersion()}" defer></script>` });
}

// Static files + data for the browser
mkdirSync(OUT, { recursive: true });
copyFileSync('static/style.css', join(OUT, 'style.css'));
try { mkdirSync(join(OUT, 'fonts'), { recursive: true }); for (const f of readdirSync('static/fonts')) copyFileSync(join('static/fonts', f), join(OUT, 'fonts', f)); } catch { /* no fonts */ }
copyFileSync('static/app.js', join(OUT, 'app.js'));
copyFileSync('static/internal.js', join(OUT, 'internal.js'));
copyFileSync('static/matchup.js', join(OUT, 'matchup.js'));
copyFileSync('static/splitlineups.js', join(OUT, 'splitlineups.js'));
copyFileSync('static/lineups.js', join(OUT, 'lineups.js'));
copyFileSync('static/teams.js', join(OUT, 'teams.js'));
copyFileSync('static/rankings.js', join(OUT, 'rankings.js'));
copyFileSync('static/teambox.js', join(OUT, 'teambox.js'));
copyFileSync('static/share.js', join(OUT, 'share.js'));
if (existsSync('static/gamequarters.js')) copyFileSync('static/gamequarters.js', join(OUT, 'gamequarters.js'));
if (existsSync('static/quarter-split.js')) copyFileSync('static/quarter-split.js', join(OUT, 'quarter-split.js'));
copyFileSync('static/game.js', join(OUT, 'game.js'));
copyFileSync('static/mvp.js', join(OUT, 'mvp.js'));
copyFileSync('static/boards.js', join(OUT, 'boards.js'));
copyFileSync('static/charges.js', join(OUT, 'charges.js'));
copyFileSync('static/players.js', join(OUT, 'players.js'));
copyFileSync('static/scouting.js', join(OUT, 'scouting.js'));
copyFileSync('static/live.js', join(OUT, 'live.js'));
for (const f of ['clips.js', 'staff.js', 'fmt.js', 'docx.js', 'keys.js', 'efftag.js', 'dpts.js', 'practicescore.js', 'injuries.js', 'pagenotes.js', 'sw.js']) if (existsSync('static/' + f)) copyFileSync('static/' + f, join(OUT, f));
mkdirSync(join(OUT, 'lib'), { recursive: true });
for (const f of ['parse.mjs', 'pbp.mjs', 'game.mjs', 'zones.mjs', 'refs-he.mjs', 'livestats.mjs', 'clock.mjs']) copyFileSync(join('lib', f), join(OUT, 'lib', f));
writeFileSync(join(OUT, 'players.json'), JSON.stringify(players.map((p) => ({
  id: p.id, name: p.name, team: teamName.get(p.team) ? titleCase(teamName.get(p.team)) : p.team, tv: p.tv, gp: p.gp,
  stats: [['PTS', p.ppg], ['REB', p.rpg], ['AST', p.apg], ['STL', p.spg], ['BLK', p.bpg], ['PIR', p.pirpg], ['MIN', p.mpg], ['TS%', p.ts], ['USG%', p.usg]].map(([k, v]) => [k, f1(v)])
}))));
writeFileSync(join(OUT, '.nojekyll'), '');
console.log(`Quarter box: ${QB_CHECK.games} games with play-by-play, ${QB_CHECK.time} playing time exact, ${QB_CHECK.stats} quarter stats exact`, JSON.stringify(QB_CHECK.why), QB_CHECK.ex || '');
console.log(`✓ Site written to ${OUT}/ (${teams.length} teams, ${players.length} players)`);

function boardsJson() {
  const isQ = new Set(qual.map((q) => q.id));
  const PK = [...new Set(BOARD_REG.flatMap((b) => (b.parts || []).map(([k]) => k)))];
  const rnd = (v) => (v == null || !Number.isFinite(v) ? null : Math.round(v * 100) / 100);
  return JSON.stringify({
    boards: BOARD_REG.map((b) => ({ id: b.id, fmt: b.fmt, asc: b.asc, all: b.all, parts: b.parts ? b.parts.map(([k, l, c]) => [PK.indexOf(k), l, c]) : null })),
    teams: teams.slice().sort((a, b) => a.name.localeCompare(b.name)).map((t) => [t.code, titleCase(t.name)]),
    players: players.map((p) => [p.name, p.tv, p.team, playerHref(p.id), findPerson(peopleIndex, p)?.position || '', p.gp, +p.mpg.toFixed(1), isQ.has(p.id) ? 1 : 0,
      BOARD_REG.map((b) => rnd(b.val(p))), PK.map((k) => rnd(p[k]))])
  }).replace(/</g, '\\u003c');
}

function writePage(file, title, body, active, hero, extra = {}) {
  mkdirSync(OUT, { recursive: true });
  const pn = `<script src="${IS_EL ? '' : '../'}pagenotes.js?v=${assetVersion()}" defer></script>`;
  writeFileSync(join(OUT, file), page({ title, cfg, info, active, sample, body, hero, ...extra, scripts: (extra.scripts || '') + pn }));
}

if (process.env.ONOFF_DUMP && IS_EL && PBP) {
  const all = [...PBP.onoff.keys()].map((id) => { const o = PBP.onoff.get(id), off = { secs: o.teamTot.secs - o.on.secs, poss: o.teamTot.poss - o.on.poss, pf: o.teamTot.pf - o.on.pf, pa: o.teamTot.pa - o.on.pa }; const p = players.find((q) => q.id === id); return { id, name: p?.name, team: p?.team, gp: p?.gp, on: o.on, off, imp: IMPACT_OD ? { o: IMPACT_OD.o.get(id) ?? null, d: IMPACT_OD.d.get(id) ?? null } : null }; });
  writeFileSync(process.env.ONOFF_DUMP, JSON.stringify({ hap: HAP_GAME_CODE, roundLine, players: all, lineups: PBP.lineups.filter((l) => l.team === HAP_GAME_CODE), games: pbpOk.filter((x) => x.game.home.code === HAP_GAME_CODE || x.game.away.code === HAP_GAME_CODE).length, gamesAll: games.filter(isHapGame).length, names: Object.fromEntries(players.filter((p) => p.team === HAP_GAME_CODE).map((p) => [p.id, p.name])) }));
  console.log('dumped on/off');
}
