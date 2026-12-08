// probe: find where basket.co.il keeps last season's LiveStats files (lost-leads analysis); the branch is deleted after
const H = { 'User-Agent': 'HTA LAB stats (Hapoel Tel Aviv basketball staff)' };
const get = async (u) => { try { const r = await fetch(u, { headers: H }); const t = await r.text(); return [r.status, t]; } catch (e) { return [0, e.message]; } };
for (const u of ['https://basket.co.il/livestats/game.html?game_id=390', 'https://basket.co.il/livestats/index.html']) {
  const [s, t] = await get(u); console.log('==', u, s, t.length);
  for (const m of t.matchAll(/<script[^>]*>[\s\S]*?<\/script>/g)) console.log(m[0].slice(0, 3000));
  for (const m of t.matchAll(/["'`][^"'`]*(?:data|json|game-)[^"'`]*["'`]/g)) console.log('URL?', m[0].slice(0, 200));
}
for (const u of ['https://basket.co.il/livestats/data/game-390.json', 'https://basket.co.il/livestats/data/2026/game-390.json', 'https://basket.co.il/livestats/data/2025-26/game-390.json', 'https://basket.co.il/livestats/data2026/game-390.json', 'https://basket.co.il/livestats/data/game-441.json']) {
  const [s, t] = await get(u); console.log('TRY', u, s, t.slice(0, 120).replace(/\s+/g, ' '));
}
