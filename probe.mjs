// probe: check whether live game feeds allow browser (CORS) access from the site, for a live bench view; the branch is deleted after
const O = 'https://hta-lab.github.io';
for (const u of ['https://basket.co.il/livestats/data/game-673.json', 'https://stats.segevstats.com/realtimestat_heb/api/?method=getActions&game_id=673',
  'https://live.euroleague.net/api/PlayByPlay?gamecode=150&seasoncode=E2026', 'https://live.euroleague.net/api/Boxscore?gamecode=150&seasoncode=E2026',
  'https://api-live.euroleague.net/v1/competitions/E/seasons/E2026/games/150/stats']) {
  try {
    const r = await fetch(u, { headers: { Origin: O, 'User-Agent': 'HTA LAB stats (Hapoel Tel Aviv basketball staff)' } });
    console.log('R>', r.status, u, '| ACAO=', r.headers.get('access-control-allow-origin'), '| cache=', r.headers.get('cache-control'));
    const p = await fetch(u, { method: 'OPTIONS', headers: { Origin: O, 'Access-Control-Request-Method': 'GET' } });
    console.log('P>', p.status, '| ACAO=', p.headers.get('access-control-allow-origin'));
  } catch (e) { console.log('R>', 'ERR', u, e.message); }
}
