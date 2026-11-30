// "Our record when…": combine conditions on Hapoel's games and see the record and margin, and the opposite.
(() => {
  const app = document.getElementById('rf-app'), src = document.getElementById('rf-data'); if (!app || !src) return;
  const { G, PL } = JSON.parse(src.textContent);
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const TEAM = [['us.p3', 'Our 3P%'], ['us.fga3', 'Our 3PA'], ['us.efg', 'Our eFG%'], ['us.pts', 'Our points'], ['us.tov', 'Our turnovers'], ['us.oreb', 'Our offensive rebounds'], ['us.reb', 'Our rebounds'], ['us.ast', 'Our assists'], ['us.fta', 'Our free-throw attempts'], ['us.stl', 'Our steals'],
    ['them.p3', 'Their 3P%'], ['them.efg', 'Their eFG%'], ['them.pts', 'Their points'], ['them.tov', 'Their turnovers'], ['them.oreb', 'Their offensive rebounds'], ['them.fta', 'Their free-throw attempts'], ['pace', 'Possessions (pace)'], ['h', 'Home game (1 = yes)']];
  const PS = [['0', 'minutes'], ['1', 'points'], ['2', '3PM'], ['3', '3PA'], ['4', 'turnovers'], ['5', 'rebounds'], ['6', 'assists'], ['7', 'PIR'], ['8', 'started (1 = yes)']];
  const conds = [{ k: 'us.p3', op: '>=', v: 35 }];
  const val = (g, c) => { if (c.k.startsWith('p:')) { const [, id, i] = c.k.split(':'); const r = g.pl[id]; return r ? r[+i] : (i === '0' ? 0 : null); } return c.k.split('.').reduce((o, x) => o?.[x], g); };
  const ok = (g, c) => { const x = val(g, c); if (x == null) return false; return c.op === '>=' ? x >= c.v : c.op === '<=' ? x <= c.v : x === c.v; };
  const sum = (L) => ({ n: L.length, w: L.filter((g) => g.w).length, m: L.length ? L.reduce((a, g) => a + g.mg, 0) / L.length : 0 });
  const optList = () => [...TEAM.map(([k, l]) => [k, l]), ...PL.flatMap(([id, n]) => PS.map(([i, l]) => [`p:${id}:${i}`, `${n} — ${l}`]))];
  const render = () => {
    const yes = G.filter((g) => conds.every((c) => ok(g, c))), no = G.filter((g) => !conds.every((c) => ok(g, c))), A = sum(yes), B = sum(no);
    const box = (t, s, cl) => `<div class="rf-box ${cl}"><span>${t}</span><b>${s.w}–${s.n - s.w}</b><small>${s.n ? `${s.m > 0 ? '+' : ''}${s.m.toFixed(1)} avg margin · ${Math.round(100 * s.w / s.n)}% wins` : 'no games'}</small></div>`;
    app.innerHTML = `<h2>Our record when…</h2><div class="rf-conds">${conds.map((c, i) => `<div class="rf-c"><select data-i="${i}" data-f="k">${optList().map(([k, l]) => `<option value="${esc(k)}"${k === c.k ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select><select data-i="${i}" data-f="op">${['>=', '<=', '='].map((o) => `<option${o === c.op ? ' selected' : ''}>${o}</option>`).join('')}</select><input type="number" step="any" data-i="${i}" data-f="v" value="${c.v}"><button type="button" class="link" data-del="${i}" aria-label="Remove">×</button></div>`).join('')}
<button type="button" class="btn ghost small" id="rf-add">＋ Add a condition</button></div>
<div class="rf-res">${box('When all are true', A, 'yes')}${box('All other games', B, 'no')}</div>
<details${yes.length ? ' open' : ''}><summary>The ${yes.length} game${yes.length === 1 ? '' : 's'}</summary><table class="rtab"><tbody>${yes.map((g) => `<tr><td>${esc(g.d)}</td><td>${g.h ? 'vs' : '@'} ${esc(g.opp)}</td><td class="${g.w ? 'pos' : 'neg'}"><strong>${g.w ? 'W' : 'L'} ${g.us.pts}–${g.them.pts}</strong></td><td class="num muted">${conds.map((c) => { const x = val(g, c); return x == null ? '–' : typeof x === 'number' ? (Number.isInteger(x) ? x : x.toFixed(1)) : x; }).join(' · ')}</td></tr>`).join('')}</tbody></table></details>
<p class="muted small">${G.length} games. A player condition counts a game he did not play as 0 minutes (other numbers: not true).</p>`;
  };
  app.addEventListener('change', (e) => { const i = e.target.dataset.i, f = e.target.dataset.f; if (i == null) return; conds[i][f] = f === 'v' ? Number(e.target.value) : e.target.value; render(); });
  app.addEventListener('click', (e) => { if (e.target.id === 'rf-add') { conds.push({ k: 'us.tov', op: '<=', v: 12 }); render(); } else if (e.target.dataset.del != null) { conds.splice(+e.target.dataset.del, 1); if (!conds.length) conds.push({ k: 'us.p3', op: '>=', v: 35 }); render(); } });
  render();
})();
