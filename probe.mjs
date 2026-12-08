// probe: read basket.co.il's LiveStats viewer scripts to find last season's data path; the branch is deleted after
const H = { 'User-Agent': 'HTA LAB stats (Hapoel Tel Aviv basketball staff)' };
for (const u of ['https://basket.co.il/livestats/assets/game.js?v=44', 'https://basket.co.il/livestats/assets/list.js?v=7']) {
  const t = await (await fetch(u, { headers: H })).text(); console.log('==', u, t.length);
  for (const m of t.matchAll(/.{0,160}(?:fetch\(|\.json|data\/|season|archive|year).{0,160}/g)) console.log('>>', m[0]);
}
