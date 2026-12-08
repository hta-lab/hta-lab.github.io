// probe: Hapoel Tel Aviv games of 2025-26 and 2026-27 in all competitions (EuroLeague E2025 + every basket.co.il board) for a lost-leads analysis; the branch is deleted after
import { execSync as x } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
const sh = (c) => { console.log('$ ' + c); console.log(x(c, { stdio: ['ignore', 'pipe', 'inherit'] }).toString()); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const HEAD = { 'User-Agent': 'HTA LAB stats (Hapoel Tel Aviv basketball staff)', Accept: 'application/json, text/plain, */*' };
async function getJson(url) { for (let i = 1; i <= 4; i++) { try { const r = await fetch(url, { headers: HEAD }); if (r.status === 404) return null; if (!r.ok) throw new Error('HTTP ' + r.status); const t = await r.text(); const j = JSON.parse(t.replace(/^﻿/, '')); return j && j.d !== undefined ? j.d : j; } catch (e) { if (i === 4) { console.log('fail ' + url + ' ' + e.message); return null; } await sleep(3000 * i); } } }
await mkdir('out/il', { recursive: true });
for (const year of [2026, 2027]) {
  const all = await getJson(`https://basket.co.il/ws/ws.asmx/Games?league_id=0&team_uid=0&cYear=${year}&board_id=0&board_round=0&team_id=0&game_id=0`);
  const list = Array.isArray(all) ? all : (Object.values(all || {}).find(Array.isArray) || []);
  const boards = {}; for (const g of list) boards[g.board_name_eng] = (boards[g.board_name_eng] || 0) + 1;
  console.log(year, JSON.stringify(boards));
  const mine = list.filter((g) => /hapoel\s*(ibi\s*)?tel[\s-]?aviv/i.test(`${g.team1_name_eng}|${g.team2_name_eng}`));
  console.log(year, 'hapoel games', mine.length);
  await writeFile(`out/il/games-${year}.json`, JSON.stringify(mine));
  for (const g of mine) {
    if (!g.ExternalID || String(g.score_team1 || '').trim() === '') continue;
    const ls = await getJson(`https://basket.co.il/livestats/data/game-${g.ExternalID}.json`);
    if (ls) await writeFile(`out/il/ls-${g.game_id}.json`, JSON.stringify(ls));
    await sleep(500);
  }
}
sh('node scripts/fetch.mjs E2025 || true');
sh('ls out/il | wc -l; ls data/raw/E2025 | wc -l');
sh("tar czf /tmp/hta.tgz --exclude='*/_shots' out data/raw/E2025 && ls -la /tmp/hta.tgz");
sh('git config user.name probe && git config user.email probe@users.noreply.github.com');
sh('git checkout --orphan probe-data3 && git rm -rq --cached . && cp /tmp/hta.tgz hta.tgz && git add hta.tgz && git commit -qm data && git push -f origin probe-data3');
