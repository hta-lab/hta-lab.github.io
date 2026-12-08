// probe: Hapoel Tel Aviv 2025-26 Israeli games (league, playoffs, Winner Cup, Supercup) from the league's stats provider, as the league's own LiveStats viewer loads them; the branch is deleted after
import { execSync as x } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
const sh = (c) => { console.log('$ ' + c); console.log(x(c, { stdio: ['ignore', 'pipe', 'inherit'] }).toString()); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const H = { 'User-Agent': 'HTA LAB stats (Hapoel Tel Aviv basketball staff)', Accept: 'application/json' };
const get = async (u) => { for (let i = 1; i <= 3; i++) { try { const r = await fetch(u, { headers: H }); if (!r.ok) throw new Error(r.status); return JSON.parse((await r.text()).replace(/^﻿/, '')); } catch (e) { if (i === 3) { console.log('fail', u, e.message); return null; } await sleep(2000 * i); } } };
const W = 'https://basket.co.il/ws/ws.asmx/Games?league_id=0&team_uid=0&cYear=2026&board_id=0&board_round=0&team_id=0&game_id=0';
let all = await get(W); all = Array.isArray(all) ? all : (all?.d || Object.values(all || {}).find(Array.isArray) || []);
const mine = all.filter((g) => /hapoel\s*(ibi\s*)?tel[\s-]?aviv/i.test(`${g.team1_name_eng}|${g.team2_name_eng}`) && String(g.score_team1 || '').trim() !== '');
await mkdir('out/il', { recursive: true });
await writeFile('out/il/games-2026.json', JSON.stringify(mine));
const S = 'https://stats.segevstats.com/realtimestat_heb/api/';
let ok = 0;
for (const g of mine) {
  const id = g.ExternalID; if (!id) continue;
  const gi = await get(`${S}?method=getGameInfo&game_id=${id}`); await sleep(400);
  const bs = await get(`${S}?method=getBoxScore&game_id=${id}`); await sleep(400);
  const ac = await get(`${S}?method=getActions&game_id=${id}`); await sleep(400);
  if (!gi) continue;
  await writeFile(`out/il/ls-${g.game_id}.json`, JSON.stringify({ gameInfo: gi.gameInfo || gi, boxscore: bs?.boxscore || bs, actions: ac?.actions && !Array.isArray(ac.actions) ? ac.actions : { actions: ac?.actions || ac } }));
  ok++;
}
console.log('saved', ok, 'of', mine.length);
sh('tar czf /tmp/il.tgz out && ls -la /tmp/il.tgz');
sh('git config user.name probe && git config user.email probe@users.noreply.github.com');
sh('git checkout --orphan probe-data3 && git rm -rq --cached . && cp /tmp/il.tgz il.tgz && git add il.tgz && git commit -qm data && git push -f origin probe-data3');
