// probe: what lnb.fr serves in its calendar and match-center HTML (box score in the page?); branch deleted after
import { writeFileSync, mkdirSync } from 'node:fs';
import { execSync as x } from 'node:child_process';
const H = { 'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36', 'Accept-Language': 'fr-FR,fr;q=0.9' };
mkdirSync('/tmp/lnb', { recursive: true });
for (const [k, u] of [['cal', 'https://lnb.fr/fr/calendar/betclicelite?did=1&abbrev=PROA&yid=2026&cid=317'], ['match', 'https://lnb.fr/fr/match-center/a0c886e2-a543-11f1-a44e-b9515c5be892'], ['stats', 'https://lnb.fr/fr/stats-centre/betclicelite?did=1&abbrev=PROA&yid=2026&cid=317']]) {
  const r = await fetch(u, { headers: H }); const t = await r.text(); console.log(k, r.status, t.length, /Carlos Stewart|STEWART/i.test(t), (t.match(/match-center\/[0-9a-f-]{36}/g) || []).length, (t.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g) || []).length);
  writeFileSync(`/tmp/lnb/${k}.html`, t);
}
const sh = (c) => console.log(x(c, { stdio: ['ignore', 'pipe', 'inherit'] }).toString());
sh('git config user.name probe && git config user.email probe@users.noreply.github.com');
sh('tar czf /tmp/lnb.tgz -C /tmp lnb && git checkout --orphan probe-data3 && git rm -rq --cached . && cp /tmp/lnb.tgz lnb.tgz && git add lnb.tgz && git commit -qm data && git push -f origin probe-data3');
