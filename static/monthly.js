// Monthly development: each player's numbers month by month (from leaders.json game lines).
(function () {
  'use strict';
  const root = document.getElementById('monthly-app'); if (!root) return;
  const el = (tag, attrs = {}, ...kids) => { const n = document.createElement(tag); for (const [k, v] of Object.entries(attrs)) { if (v == null || v === false) continue; if (k === 'class') n.className = v; else if (k.startsWith('on')) n.addEventListener(k.slice(2), v); else n.setAttribute(k, v === true ? '' : v); } for (const k of kids.flat(Infinity)) if (k != null && k !== false) n.append(k.nodeType ? k : document.createTextNode(String(k))); return n; };
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  fetch('leaders.json').then((r) => r.json()).then((D) => {
    const K = D.keys, ix = (k) => K.indexOf(k);
    const STATS = [['pts', 'Points', 'g'], ['reb', 'Rebounds', 'g'], ['ast', 'Assists', 'g'], ['stl', 'Steals', 'g'], ['tov', 'Turnovers', 'g', 1], ['min', 'Minutes', 'g'], ['pir', 'PIR', 'g'], ['pm', '+/-', 'g'],
      ['p3', '3P%', 'r'], ['p2', '2P%', 'r'], ['pft', 'FT%', 'r'], ['efg', 'eFG%', 'r'], ['ts', 'TS%', 'r'], ['fga3', '3PA', 'g'], ['fta', 'FTA', 'g']];
    const val = (a, k) => {
      const s = a.s, g = a.gp;
      switch (k) {
        case 'reb': return (s.oreb + s.dreb) / g; case 'min': return a.min / g; case 'pm': return a.pm / g;
        case 'p3': return s.fga3 >= 5 ? 100 * s.fgm3 / s.fga3 : null; case 'p2': return s.fga2 >= 8 ? 100 * s.fgm2 / s.fga2 : null; case 'pft': return s.fta >= 5 ? 100 * s.ftm / s.fta : null;
        case 'efg': { const fga = s.fga2 + s.fga3; return fga >= 10 ? 100 * (s.fgm2 + 1.5 * s.fgm3) / fga : null; }
        case 'ts': { const d = 2 * (s.fga2 + s.fga3 + 0.44 * s.fta); return d >= 20 ? 100 * s.pts / d : null; }
        default: return s[k] / g;
      }
    };
    const months = [...new Set(D.games.map((g) => g[1].slice(0, 7)))].sort();
    const teamOf = (r) => D.teams[r[2] ? D.games[r[1]][4] : D.games[r[1]][3]][0];
    const st = { team: D.hap, stat: 'pts' };
    const draw = () => {
      const by = new Map();
      for (const r of D.pg) {
        if (teamOf(r) !== st.team) continue;
        const m = D.games[r[1]][1].slice(0, 7), k = r[0];
        if (!by.has(k)) by.set(k, new Map()); const mm = by.get(k); const a = mm.get(m) || { gp: 0, min: 0, pm: 0, s: Object.fromEntries(K.map((x) => [x, 0])) };
        a.gp++; a.min += r[4]; a.pm += r[5]; K.forEach((x, i) => { a.s[x] += r[6 + i]; }); mm.set(m, a);
      }
      const ms = months.filter((m) => [...by.values()].some((mm) => mm.has(m)));
      const S = STATS.find((x) => x[0] === st.stat), low = S[3];
      const rows = [...by.entries()].map(([pi, mm]) => ({ p: D.p[pi], mm, tot: [...mm.values()].reduce((a, x) => a + x.min, 0) })).filter((x) => x.tot >= 30).sort((a, b) => b.tot - a.tot);
      const fmt = (v) => (v == null || !Number.isFinite(v) ? '–' : (st.stat === 'pm' && v > 0 ? '+' : '') + v.toFixed(1));
      root.replaceChildren(el('div', { class: 'filters' },
        el('label', {}, 'Team ', el('select', { onchange: (e) => { st.team = e.target.value; draw(); } }, D.teams.slice().sort((a, b) => a[1].localeCompare(b[1])).map((t) => { const o = el('option', { value: t[0] }, t[1]); if (t[0] === st.team) o.selected = true; return o; }))),
        el('label', {}, 'Stat ', el('select', { onchange: (e) => { st.stat = e.target.value; draw(); } }, STATS.map(([k, l]) => { const o = el('option', { value: k }, l + (STATS.find((x) => x[0] === k)[2] === 'g' ? ' per game' : '')); if (k === st.stat) o.selected = true; return o; })))),
        el('div', { class: 'scroll' }, el('table', { class: 'rtab' }, el('thead', {}, el('tr', {}, el('th', {}, 'Player'), ms.map((m) => el('th', { class: 'num' }, MON[Number(m.slice(5)) - 1] + ' ' + m.slice(2, 4))), el('th', { class: 'num' }, 'Trend'))),
          el('tbody', {}, rows.map((x) => {
            const vals = ms.map((m) => (x.mm.has(m) ? val(x.mm.get(m), st.stat) : null)), have = vals.filter((v) => v != null);
            const tr = have.length >= 2 ? have[have.length - 1] - have[0] : null, good = tr == null ? '' : (low ? tr < 0 : tr > 0) ? 'pos' : 'neg';
            return el('tr', {}, el('td', {}, el('a', { href: x.p[2] }, x.p[1])), vals.map((v, i) => el('td', { class: 'num', title: x.mm.has(ms[i]) ? x.mm.get(ms[i]).gp + ' games' : '' }, fmt(v), x.mm.has(ms[i]) ? el('small', { class: 'muted' }, ' ' + x.mm.get(ms[i]).gp + 'g') : null)),
              el('td', { class: 'num ' + (tr != null && Math.abs(tr) >= (S[2] === 'r' ? 3 : 1) ? good : '') }, tr == null ? '–' : (tr > 0 ? '▲ +' : tr < 0 ? '▼ ' : '') + tr.toFixed(1)));
          })))),
        el('p', { class: 'muted small' }, 'Per game in each calendar month (small number = games that month). Percentages need a minimum number of attempts in the month. Trend = latest month minus first month; green = better.'));
    };
    draw();
  }).catch(() => { root.replaceChildren(el('p', { class: 'muted' }, 'Could not load the monthly numbers.')); });
})();
