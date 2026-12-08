// probe: read basket.co.il's LiveStats viewer scripts (data source for earlier seasons); the branch is deleted after
const H = { 'User-Agent': 'HTA LAB stats (Hapoel Tel Aviv basketball staff)' };
const t = await (await fetch('https://basket.co.il/livestats/assets/game.js?v=44', { headers: H })).text();
for (const m of t.matchAll(/.{0,200}(?:BASE_URL|segevBase|method[=:]|getGame|cacheUrl|function load).{0,240}/g)) console.log('>>', m[0]);
const l = await (await fetch('https://basket.co.il/livestats/assets/list.js?v=7', { headers: H })).text();
for (const m of l.matchAll(/.{0,200}(?:segevBase|getGameList|BASE).{0,200}/g)) console.log('L>', m[0]);
