// Compare any two Hapoel games side by side.
(() => {
  const app = document.getElementById('cg-app'), src = document.getElementById('cg-data');
  if (!app || !src) return;
  const G = JSON.parse(src.textContent); if (G.length < 2) { app.textContent = 'Two games are needed.'; return; }
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const lab = (g) => `${g.d} ${g.h ? 'vs' : '@'} ${g.opp} (${g.s[0] > g.s[1] ? 'W' : 'L'} ${g.s[0]}–${g.s[1]})`;
  let a = 0, b = 1;
  const poss = (t) => t.fga2 + t.fga3 - t.oreb + t.tov + 0.44 * t.fta;
  const M = (g) => { const [t, o] = g.t, fga = t.fga2 + t.fga3, ofga = o.fga2 + o.fga3, P = (poss(t) + poss(o)) / 2;
    return [['Points', g.s[0], 1], ['Points allowed', g.s[1], -1], ['Possessions', P, 0], ['Points per 100', 100 * g.s[0] / P, 1], ['Allowed per 100', 100 * g.s[1] / P, -1], ['eFG%', fga ? 100 * (t.fgm2 + 1.5 * t.fgm3) / fga : 0, 1], ['Opponents’ eFG%', ofga ? 100 * (o.fgm2 + 1.5 * o.fgm3) / ofga : 0, -1],
      ['2P%', t.fga2 ? 100 * t.fgm2 / t.fga2 : 0, 1], ['3P%', t.fga3 ? 100 * t.fgm3 / t.fga3 : 0, 1], ['3PA', t.fga3, 0], ['FT', `${t.ftm}/${t.fta}`, 0], ['Offensive rebounds', t.oreb, 1], ['Defensive rebounds', t.dreb, 1], ['Their offensive rebounds', o.oreb, -1], ['Assists', t.ast, 1], ['Turnovers', t.tov, -1], ['Turnovers forced', o.tov, 1], ['Steals', t.stl, 1], ['Blocks', t.blk, 1], ['Fouls', t.pf, -1]]; };
  const f = (v) => (typeof v === 'number' ? (Number.isInteger(v) ? String(v) : v.toFixed(1)) : v);
  const render = () => {
    const A = G[a], B = G[b], ma = M(A), mb = M(B);
    const sel = (v, k) => `<select data-k="${k}">${G.map((g, i) => `<option value="${i}"${i === v ? ' selected' : ''}>${esc(lab(g))}</option>`).join('')}</select>`;
    const q = (g) => (g.q[0] || []).map((x, i) => `${x}–${(g.q[1] || [])[i] ?? '?'}`).join(' · ');
    app.innerHTML = `<div class="cg-pick"><label>Game A ${sel(a, 'a')}</label><label>Game B ${sel(b, 'b')}</label></div>
<div class="cg-head"><div><h3>${esc(A.on)}</h3><p class="${A.s[0] > A.s[1] ? 'pos' : 'neg'}"><strong>${A.s[0]}–${A.s[1]}</strong></p><p class="muted small">${esc(A.d)} · ${A.h ? 'home' : 'away'} · quarters ${esc(q(A))}</p><p class="small">Top: ${A.top.map((x) => `${esc(x[0])} ${x[1]} pts`).join(', ')}</p></div>
<div><h3>${esc(B.on)}</h3><p class="${B.s[0] > B.s[1] ? 'pos' : 'neg'}"><strong>${B.s[0]}–${B.s[1]}</strong></p><p class="muted small">${esc(B.d)} · ${B.h ? 'home' : 'away'} · quarters ${esc(q(B))}</p><p class="small">Top: ${B.top.map((x) => `${esc(x[0])} ${x[1]} pts`).join(', ')}</p></div></div>
<table class="rtab cg-t"><thead><tr><th class="num">Game A</th><th></th><th class="num">Game B</th><th>Better</th></tr></thead><tbody>${ma.map(([l, va, dir], i) => { const vb = mb[i][1], num = typeof va === 'number' && typeof vb === 'number', d = num ? (va - vb) * dir : 0;
      return `<tr><td class="num ${d > 0.05 ? 'pos' : ''}"><strong>${f(va)}</strong></td><td class="cg-l">${esc(l)}</td><td class="num ${d < -0.05 ? 'pos' : ''}"><strong>${f(vb)}</strong></td><td class="small muted">${!num || !dir || Math.abs(va - vb) < 0.05 ? '' : d > 0 ? 'A' : 'B'}</td></tr>`; }).join('')}</tbody></table>`;
  };
  app.addEventListener('change', (e) => { const k = e.target.dataset.k; if (k === 'a') a = +e.target.value; if (k === 'b') b = +e.target.value; render(); });
  render();
})();
