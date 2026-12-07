// probe: hand the cached official data of every league to the analysis session; the branch is deleted after
import { execSync as x } from 'node:child_process';
const sh = (c) => { console.log('$ ' + c); console.log(x(c, { stdio: ['ignore', 'pipe', 'inherit'] }).toString()); };
sh('du -sh data/raw/* | head -40');
sh("tar czf /tmp/data.tgz --exclude='*/_shots' data/raw && ls -la /tmp/data.tgz");
sh('git config user.name probe && git config user.email probe@users.noreply.github.com');
sh('git checkout --orphan probe-data3 && git rm -rq --cached . && cp /tmp/data.tgz data.tgz && git add data.tgz && git commit -qm data && git push -f origin probe-data3');
