// Downloads the Turkish Basketbol Süper Ligi (BSL) from the Turkish Basketball Federation's own site, tbf.org.tr:
// the season's weeks and games and, for every finished game, its header, box score, play-by-play and shot chart
// (the JSON service behind the league's match pages). tbf.org.tr's robots.txt allows everything; we still wait
// between requests.
//
//   node scripts/fetch-tbf.mjs 22214 174 2026   -> BSL 2026-27 (league id 22214 and season id 174 on tbf.org.tr,
//                                                  as in https://www.tbf.org.tr/ligler/bsl-2026-2027)
import { mkdir, writeFile, readFile, readdir, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { convertTbf, calendarRow, ascii, teamName } from '../lib/tbf.mjs';

const LEAGUE = Number(process.argv[2] || 22214), SEASON = Number(process.argv[3] || 174), YEAR = Number(process.argv[4] || 2026);
const OUT = join('data', 'raw', 'BSL' + YEAR), SHOTS = join(OUT, '_shots');
const API = 'https://www.tbf.org.tr/api/';
const DELAY_MS = 800, REFRESH_DAYS = 10;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const HEAD = { 'User-Agent': 'HTA LAB stats (Hapoel Tel Aviv basketball staff)', Accept: 'application/json', Referer: 'https://www.tbf.org.tr/ligler/bsl-' + YEAR + '-' + (YEAR + 1) };
async function getJson(path, tries = 4) {
  for (let i = 1; i <= tries; i++) {
    try {
      const r = await fetch(API + path, { headers: HEAD });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const j = await r.json();
      if (j && j.isSuccess === false) throw new Error('service error');
      return j?.data ?? j;
    } catch (err) { if (i >= tries) throw new Error(`${path}: ${err.message}`); await sleep(3000 * i); }
  }
}

await mkdir(SHOTS, { recursive: true });

// Teams: the federation's own three-letter codes (Turkish letters made plain: KÖR -> KOR), kept unique.
const teams = await getJson(`Team/get-teams-by-leauge?leaugeId=${LEAGUE}`);
const codeById = new Map(), used = new Set();
for (const t of teams) {
  let code = ascii(t.teamCode || t.teamName).replace(/[^A-Za-z]/g, '').slice(0, 3).toUpperCase() || 'TUR';
  for (let k = 2; used.has(code); k++) code = code.slice(0, 2) + k;
  used.add(code); codeById.set(Number(t.teamProcessId), code);
}
await writeFile(join(OUT, '_clubs.json'), JSON.stringify(teams.map((t) => ({ code: codeById.get(Number(t.teamProcessId)), name: teamName(t.teamName), tvCode: codeById.get(Number(t.teamProcessId)), crest: t.teamLogoUrl || null }))));

// Calendar: every week of the season.
const weeks = await getJson(`League/get-league-weeks?leagueId=${LEAGUE}&seasonId=${SEASON}&`);
const cal = [];
for (const w of weeks) {
  const list = await getJson(`Match/get-all-matches-for-filter?ActivityId=${LEAGUE}&Page=1&PageSize=-1&WeekFilter=${encodeURIComponent(w.sezon_Hafta)}&`);
  for (const m of list || []) cal.push(calendarRow(m, codeById));
  await sleep(300);
}
const seen = new Set(); const games = cal.filter((g) => g.id && !seen.has(g.id) && seen.add(g.id));
await writeFile(join(OUT, '_schedule.json'), JSON.stringify(games.map((g) => ({ c: g.id, r: g.round, rn: g.label, utc: g.utc, ok: !!g.utc, played: g.played,
  h: { code: g.home.code, tv: g.home.code, name: g.home.name }, a: { code: g.away.code, tv: g.away.code, name: g.away.name }, venue: g.venue }))));

// Games: download each finished game (games older than REFRESH_DAYS are kept as they are).
const keep = new Set(['_clubs.json', '_schedule.json']), keepShots = new Set();
let fresh = 0, kept = 0, failed = 0, withShots = 0;
for (const g of games.filter((x) => x.played)) {
  const file = `${g.id}.json`; keep.add(file); keepShots.add(file);
  if (g.utc && (Date.now() - Date.parse(g.utc)) / 86400000 > REFRESH_DAYS) { try { JSON.parse(await readFile(join(OUT, file), 'utf8')); kept++; continue; } catch { /* download */ } }
  try {
    await sleep(DELAY_MS);
    const header = await getJson(`Match/mac-header?matchId=${g.id}`);
    const stats = await getJson(`Match/mac-istatistik?matchId=${g.id}`);
    const flow = (await getJson(`Match/game-flow?matchId=${g.id}`))?.events || [];
    const shots = (await getJson(`Match/shot-chart?matchId=${g.id}`, 2).catch(() => null))?.shotInfos || []; // the shot chart is optional (the service sometimes answers 500)
    const { raw, shots: rows } = convertTbf({ header, stats, flow, shots }, { gameId: g.id, round: g.round, utc: g.utc, home: g.home, away: g.away }, 'BSL' + YEAR);
    await writeFile(join(OUT, file), JSON.stringify(raw)); fresh++;
    if (rows.length) { await writeFile(join(SHOTS, file), JSON.stringify({ gameCode: g.id, fetchedAt: new Date().toISOString(), rows })); withShots++; }
    else await unlink(join(SHOTS, file)).catch(() => {});
  } catch (err) { console.warn(`  game ${g.id}: ${err.message}`); failed++; keep.delete(file); keepShots.delete(file); }
}
for (const f of await readdir(OUT)) if (f.endsWith('.json') && !keep.has(f)) await unlink(join(OUT, f));
for (const f of await readdir(SHOTS)) if (f.endsWith('.json') && !keepShots.has(f)) await unlink(join(SHOTS, f));
console.log(`Done: ${games.filter((x) => x.played).length} played BSL games for ${YEAR} (${fresh} downloaded, ${kept} kept, ${failed} failed, ${withShots} with shot locations); ${games.length} games in the calendar`);
