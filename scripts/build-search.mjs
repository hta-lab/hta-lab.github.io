// Site search: search-index.json (every page with its headings, every player and team of every league)
// and search.html, where a plain-words question is turned into a live answer by the leaderboards engine.
// Runs after every league and the Hapoel pages are built (from build-cross.mjs).
import { readFileSync, writeFileSync, existsSync, readdirSync, copyFileSync } from 'node:fs';
import { join } from 'node:path';
import { page, assetVersion } from '../lib/render.mjs';

const base = JSON.parse(readFileSync(new URL('../config.json', import.meta.url)));
const SITE = 'site';
const LEAGUES = [['el', 'EuroLeague'], ...Object.entries(base.leagues || {}).map(([k, L]) => [k, L.shortName || L.leagueName || k])];
const pre = (k) => (k === 'el' ? '' : k + '/');
const strip = (s) => s.replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&#39;|&rsquo;|’/g, "'").replace(/&[a-z]+;/g, ' ').replace(/\s+/g, ' ').trim();
const idx = { hap: base.hapoelCode || 'HTA', leagues: [], teams: [], players: [], pages: [] };
for (const [k, name] of LEAGUES) {
  const dir = k === 'el' ? SITE : join(SITE, k);
  const lf = join(dir, 'leaders.json');
  if (!existsSync(lf)) continue;
  idx.leagues.push([k, name, pre(k)]);
  const L = JSON.parse(readFileSync(lf, 'utf8'));
  for (const [code, tname, tv, , href] of L.teams) idx.teams.push([code, tname, tv, pre(k) + href, k]);
  const tByGame = new Map(); // latest team of each player
  const last = new Map();
  for (const r of L.pg) last.set(r[0], L.teams[r[2] ? L.games[r[1]][4] : L.games[r[1]][3]]);
  L.p.forEach(([, pname, href], i) => { const t = last.get(i); idx.players.push([pname, t ? t[2] : '', t ? t[0] : '', pre(k) + href, k]); });
  void tByGame;
  // pages of this league (not the thousands of player / game / other-team pages)
  for (const f of readdirSync(dir).filter((f) => f.endsWith('.html'))) {
    if (/^player-|^game-|^team-(?!HTA)|^search\.html$|^access-setup/.test(f)) continue;
    const html = readFileSync(join(dir, f), 'utf8');
    const t = html.match(/<title>([^<]*)<\/title>/); if (!t) continue;
    const title = strip(t[1]).replace(/\s*·.*$/, '');
    const heads = [...html.matchAll(/<h[23][^>]*>([\s\S]*?)<\/h[23]>/g)].map((m) => strip(m[1])).filter((h) => h && h.length < 80);
    const own = (html.match(/<meta name="hta-league" content="([^"]+)"/) || [])[1];
    idx.pages.push([title, pre(k) + f, [...new Set(heads)].slice(0, 25), own === 'hub' ? 'hub' : k]);
  }
}
// the Hapoel / staff pages at the site root are in the 'el' folder; they carry league 'hub'
writeFileSync(join(SITE, 'search-index.json'), JSON.stringify(idx));
const cfg = { ...base, LEAGUE: 'el', root: '' };
writeFileSync(join(SITE, 'search.html'), page({ title: 'Search', cfg, info: { games: 0, lastDate: null, lastRound: null }, active: 'search.html', sample: false,
  body: '<div id="search-app"><p class="muted">Loading search…</p></div>',
  hero: '<section class="cover"><div class="wrap"><div><div class="kicker">HTA LAB</div><h1>Search</h1><p class="lede">Write what you want in plain words — a stat, a team, a player, a filter (home, away, wins, last 5, against a team, bench, guards, per 40, Winner League…) or a page — and get the answer.</p></div></div></section>',
  scripts: `<script src="leaders.js?v=${assetVersion()}" defer></script><script src="search.js?v=${assetVersion()}" defer></script>` }));
copyFileSync('static/search.js', join(SITE, 'search.js'));
if (!existsSync(join(SITE, 'leaders.js'))) copyFileSync('static/leaders.js', join(SITE, 'leaders.js'));
console.log(`✓ Search: ${idx.pages.length} pages, ${idx.players.length} players, ${idx.teams.length} teams in ${idx.leagues.length} leagues`);
