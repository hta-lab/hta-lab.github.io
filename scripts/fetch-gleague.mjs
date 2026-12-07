// Downloads the NBA G League from the league's official stats service (stats.gleague.nba.com, the data behind
// the G League stats site): the season schedule and, for every finished game, box score + play-by-play + shot chart,
// plus player details (age, height, position, nationality).
// Source: NBA.com. Used for private, non-commercial purposes, with attribution to NBA.com on every page.
//
//   node scripts/fetch-gleague.mjs 2026     -> 2026-27 season
import { mkdir, writeFile, readFile, readdir, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { convertGleague, convertShots } from '../lib/gleague.mjs';
import { parseGame } from '../lib/parse.mjs';
import { buildStints, checkStints } from '../lib/pbp.mjs';
import { setQuarterMinutes, setOvertimeUntimed } from '../lib/clock.mjs';

setQuarterMinutes(12); setOvertimeUntimed(true);
const year = Number(process.argv[2] || 2026);
const SEASON = `${year}-${String((year + 1) % 100).padStart(2, '0')}`;
const OUT = join('data', 'raw', 'GL' + year), SHOTS = join(OUT, '_shots');
const B = 'https://stats.gleague.nba.com/stats/';
const DELAY_MS = 1200, REFRESH_DAYS = 3, MAX_NEW = 150, MAX_PEOPLE = 200; // a capped number per run keeps each update short; the rest follow in the next runs
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const HEAD = { 'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36', Accept: 'application/json, text/plain, */*', Referer: 'https://stats.gleague.nba.com/', Origin: 'https://stats.gleague.nba.com', 'Accept-Language': 'en-US,en;q=0.9' };
async function getJson(path) {
  for (let i = 1; i <= 3; i++) {
    try { const c = new AbortController(); const tm = setTimeout(() => c.abort(), 30000); const r = await fetch(B + path, { headers: HEAD, signal: c.signal }); clearTimeout(tm); if (!r.ok) throw new Error('HTTP ' + r.status); return await r.json(); }
    catch (err) { if (i === 3) throw new Error(`${path.split('?')[0]}: ${err.message}`); await sleep(4000 * i); }
  }
}
// Game ids: 20 (G League) + type + season + number. Type 2 = regular season, 4 = playoffs, 5 = Tip-Off Tournament, 6 = Winter Showcase.
const TYPE = { 2: ['REGULAR SEASON', 'Regular Season'], 4: ['PLAYOFFS', 'Playoffs'], 5: ['TIP-OFF TOURNAMENT', 'Showcase'], 6: ['WINTER SHOWCASE', 'Showcase'] };
const typeOf = (id) => TYPE[Number(String(id)[2])] || null;
const rows = (j, name) => { const r = (j?.resultSets || []).find((x) => x.name === name) || j?.resultSets?.[0]; return r ? r.rowSet.map((x) => Object.fromEntries(r.headers.map((h, i) => [h, x[i]]))) : []; };

await mkdir(SHOTS, { recursive: true });
const sched = await getJson(`scheduleleaguev2?LeagueID=20&Season=${SEASON}`);
const all = (sched.leagueSchedule?.gameDates || []).flatMap((d) => d.games || []).filter((g) => typeOf(g.gameId) && g.homeTeam?.teamTricode && g.awayTeam?.teamTricode)
  .sort((a, b) => String(a.gameDateTimeUTC).localeCompare(String(b.gameDateTimeUTC)));
const first = all.length ? Date.parse(all[0].gameDateTimeUTC) : Date.now();
// No rounds in the G League: each game day is numbered from the season's first day (teams can meet twice in a week).
const week = (g) => 1 + Math.floor((Date.parse(String(g.gameDateEst || g.gameDateTimeUTC).slice(0, 10)) - Date.parse(String(all[0]?.gameDateEst || all[0]?.gameDateTimeUTC || '').slice(0, 10))) / 86400000);
const teams = new Map();
for (const g of all) for (const t of [g.homeTeam, g.awayTeam]) teams.set(t.teamTricode, { code: t.teamTricode, name: `${t.teamCity} ${t.teamName}`.trim(), tvCode: t.teamTricode, crest: null, id: t.teamId });
await writeFile(join(OUT, '_clubs.json'), JSON.stringify([...teams.values()]));
const played = (g) => Number(g.gameStatus) === 3;
const nm = (t) => `${t.teamCity} ${t.teamName}`.trim();
await writeFile(join(OUT, '_schedule.json'), JSON.stringify(all.map((g) => ({ c: Number(g.gameId), r: week(g), rn: `Day ${week(g)}`, utc: g.gameDateTimeUTC, ok: true, played: played(g),
  h: { code: g.homeTeam.teamTricode, tv: g.homeTeam.teamTricode, name: nm(g.homeTeam) }, a: { code: g.awayTeam.teamTricode, tv: g.awayTeam.teamTricode, name: nm(g.awayTeam) }, venue: g.arenaName || '', phase: typeOf(g.gameId)[0] }))));

// Box score + play-by-play. Substitutions between free throws can be listed two ways; keep the order that reproduces the official +/-.
function bestConvert(box, pbp, sum, meta) {
  let firstRaw = null;
  for (const subs of ['after', 'asis']) {
    const raw = convertGleague(box, pbp, sum, 'GL' + year, meta, { subs }); firstRaw ||= raw;
    try { const g = parseGame(raw), r = buildStints(g, raw.pbp); if (r.ok && !checkStints(g, r.stints)) return raw; } catch { /* try the other order */ }
  }
  return firstRaw;
}
const keep = new Set(['_clubs.json', '_schedule.json', '_people.json']);
const playerIds = new Set();
let fresh = 0, kept = 0, failed = 0, shotsGot = 0, waiting = 0;
for (const g of all.filter(played)) {
  const file = `${Number(g.gameId)}.json`; keep.add(file);
  const age = (Date.now() - Date.parse(g.gameDateTimeUTC)) / 86400000;
  try { const c = JSON.parse(await readFile(join(OUT, file), 'utf8')); c.boxscore.Stats.forEach((t) => t.PlayersStats.forEach((p) => playerIds.add(p.Player_ID.slice(2)))); if (age > REFRESH_DAYS || Date.now() - Date.parse(c.fetchedAt) < 6 * 3600000) { kept++; continue; } } catch { /* download */ }
  if (fresh >= MAX_NEW) { waiting++; keep.delete(file); continue; } // the rest come in the next runs
  try {
    const [box, pbp, sum] = [await getJson(`boxscoretraditionalv2?GameID=${g.gameId}&StartPeriod=0&EndPeriod=0&StartRange=0&EndRange=0&RangeType=0`), await getJson(`playbyplayv2?GameID=${g.gameId}&StartPeriod=0&EndPeriod=0`), await getJson(`boxscoresummaryv2?GameID=${g.gameId}`)];
    const raw = bestConvert(box, pbp, sum, { gameId: g.gameId, round: week(g), phase: typeOf(g.gameId)[0], homeId: g.homeTeam.teamId, awayId: g.awayTeam.teamId });
    await writeFile(join(OUT, file), JSON.stringify(raw)); fresh++;
    raw.boxscore.Stats.forEach((t) => t.PlayersStats.forEach((p) => playerIds.add(p.Player_ID.slice(2))));
    try {
      const sj = await getJson(`shotchartdetail?ContextMeasure=FGA&GameID=${g.gameId}&LeagueID=20&Season=${SEASON}&SeasonType=${encodeURIComponent(typeOf(g.gameId)[1])}&TeamID=0&PlayerID=0&Period=0&LastNGames=0&Month=0&OpponentTeamID=0&RookieYear=&DateFrom=&DateTo=&GameSegment=&Location=&Outcome=&PlayerPosition=&SeasonSegment=&VsConference=&VsDivision=&EndPeriod=10&EndRange=28800&StartPeriod=1&StartRange=0&RangeType=0`);
      const codeById = new Map([[Number(g.homeTeam.teamId), g.homeTeam.teamTricode], [Number(g.awayTeam.teamId), g.awayTeam.teamTricode]]);
      const srows = convertShots(sj, codeById);
      if (srows.length) { await writeFile(join(SHOTS, file), JSON.stringify({ gameCode: Number(g.gameId), fetchedAt: new Date().toISOString(), rows: srows })); shotsGot++; }
    } catch (err) { console.warn(`  shots ${g.gameId}: ${err.message}`); }
  } catch (err) { console.warn(`  game ${g.gameId}: ${err.message}`); failed++; keep.delete(file); }
  await sleep(DELAY_MS);
}
for (const f of await readdir(OUT)) if (f.endsWith('.json') && !keep.has(f)) await unlink(join(OUT, f));
for (const f of await readdir(SHOTS)) if (!keep.has(f)) await unlink(join(SHOTS, f));

// Player details, once per player (a few each run).
let people = []; try { people = JSON.parse(await readFile(join(OUT, '_people.json'), 'utf8')); } catch { /* first run */ }
const have = new Set(people.map((p) => p.code.slice(2)));
let got = 0;
for (const id of playerIds) {
  if (have.has(id) || got >= MAX_PEOPLE) continue;
  try {
    const r = rows(await getJson(`commonplayerinfo?PlayerID=${id}&LeagueID=20`), 'CommonPlayerInfo')[0];
    if (r) {
      const [ft, inch] = String(r.HEIGHT || '').split('-').map(Number);
      people.push({ code: 'GL' + id, name: `${String(r.LAST_NAME || '').toUpperCase()}, ${String(r.FIRST_NAME || '').toUpperCase()}`, birthDate: r.BIRTHDATE ? String(r.BIRTHDATE).slice(0, 10) : null,
        height: ft ? Math.round((ft * 12 + (inch || 0)) * 2.54) : null, weight: Number(r.WEIGHT) ? Math.round(Number(r.WEIGHT) * 0.4536) : null, country: r.COUNTRY || null, birthCountry: null,
        position: r.POSITION || null, dorsal: r.JERSEY ? String(r.JERSEY).trim() : null, club: r.TEAM_ABBREVIATION || null, active: true, startDate: null });
      got++;
    }
  } catch (err) { console.warn(`  player ${id}: ${err.message}`); }
  await sleep(DELAY_MS);
}
await writeFile(join(OUT, '_people.json'), JSON.stringify(people));
console.log(`Done: ${all.filter(played).length} played G League games for ${SEASON} (${fresh} downloaded, ${kept} kept, ${failed} failed, ${waiting} for the next run); ${shotsGot} shot charts; ${got} new player profiles (${people.length} in all); ${all.length} games in the calendar`);
