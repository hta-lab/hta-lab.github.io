// probe: show free-throw and scoring descriptions for two G League games (debugging the converter); branch deleted after
const H = { 'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36', Accept: 'application/json, text/plain, */*', Referer: 'https://stats.gleague.nba.com/', Origin: 'https://stats.gleague.nba.com' };
const B = 'https://stats.gleague.nba.com/stats/';
for (const g of ['2052600008', '2052600063']) {
  const j = await (await fetch(`${B}playbyplayv2?GameID=${g}&StartPeriod=0&EndPeriod=0`, { headers: H })).json();
  const r = j.resultSets[0]; const R = r.rowSet.map((x) => Object.fromEntries(r.headers.map((h, i) => [h, x[i]])));
  console.log('GAME', g, R.length);
  for (const e of R) { const d = [e.HOMEDESCRIPTION, e.NEUTRALDESCRIPTION, e.VISITORDESCRIPTION].filter(Boolean).join(' | '); if (/Davis|Yurtseven/.test(d) && (e.EVENTMSGTYPE === 1 || e.EVENTMSGTYPE === 3)) console.log(e.PERIOD, e.PCTIMESTRING, e.EVENTMSGTYPE, e.EVENTMSGACTIONTYPE, d, e.SCORE); }
  const b = await (await fetch(`${B}boxscoretraditionalv3?GameID=${g}&LeagueID=20&StartPeriod=0&EndPeriod=0&StartRange=0&EndRange=0&RangeType=0`, { headers: H })).json();
  const pl = [...(b.boxScoreTraditional?.homeTeam?.players || []), ...(b.boxScoreTraditional?.awayTeam?.players || [])].filter((p) => /Davis|Yurtseven/.test(p.familyName));
  console.log(JSON.stringify(pl.map((p) => [p.familyName, p.statistics])));
  await new Promise((r) => setTimeout(r, 1500));
}
