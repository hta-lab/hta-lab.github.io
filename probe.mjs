// probe: read basket.co.il's LiveStats viewer scripts (data source for earlier seasons); the branch is deleted after
const H = { 'User-Agent': 'HTA LAB stats (Hapoel Tel Aviv basketball staff)' };
const t = await (await fetch('https://basket.co.il/livestats/assets/game.js?v=44', { headers: H })).text();
let i = t.indexOf('const BASE_URL'); console.log('A>', t.slice(i, i + 400).replace(/\n/g, ' '));
i = t.indexOf('async function load()'); console.log('B>', t.slice(i, i + 1800).replace(/\n/g, ' '));
for (const m of t.matchAll(/apiFetch\('(\w+)'/g)) console.log('M>', m[1]);
