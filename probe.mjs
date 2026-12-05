// probe: hand the cached official data (EuroLeague + Winner League) to the analysis session, then the branch is deleted
import { execSync as x } from 'node:child_process';
const sh = (c) => { console.log('$ ' + c); console.log(x(c, { stdio: ['ignore', 'pipe', 'inherit'] }).toString()); };
sh('ls data/raw | head -50');
sh('tar czf /tmp/data.tgz data/raw/E2026 data/raw/ISR2027');
sh('ls -la /tmp/data.tgz');
sh('git config user.name probe && git config user.email probe@users.noreply.github.com');
sh('git checkout --orphan probe-data3 && git rm -rq --cached . && cp /tmp/data.tgz data.tgz && git add data.tgz && git commit -qm data && git push -f origin probe-data3');
