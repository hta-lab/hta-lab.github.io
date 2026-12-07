// Team rankings: one row per team, every box-score stat per game with its league rank as a coloured badge.
(function () {
  'use strict';
  const root = document.getElementById('rank-app');
  if (!root) return;
  const HAP = root.dataset.hap || '';
  const el = (tag, attrs = {}, ...kids) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'class') n.className = v; else if (k.startsWith('on')) n.addEventListener(k.slice(2), v); else if (v != null && v !== false) n.setAttribute(k, v === true ? '' : v);
    }
    for (const k of kids.flat(Infinity)) if (k != null) n.append(k.nodeType ? k : document.createTextNode(String(k)));
    return n;
  };
  const div = (a, b) => (b > 0 ? a / b : null);

  // [key, label, kind, better, title]  kind: c = count (per game / per 100), p = percentage. better: 1 = higher is better, -1 = lower.
  const COLS = [
    ['pts', 'PTS', 'c', 1, 'Points'],
    ['pir', 'VAL', 'c', 1, 'Valuation (PIR)'],
    ['fgm', 'FGM', 'c', 1, 'Field goals made'],
    ['fga', 'FGA', 'c', 1, 'Field goals attempted'],
    ['pfg', 'FG%', 'p', 1, 'Field goal %'],
    ['fgm3', '3PM', 'c', 1, 'Threes made'],
    ['fga3', '3PA', 'c', 1, 'Threes attempted'],
    ['p3', '3P%', 'p', 1, 'Three-point %'],
    ['fgm2', '2PM', 'c', 1, 'Twos made'],
    ['fga2', '2PA', 'c', 1, 'Twos attempted'],
    ['p2', '2P%', 'p', 1, 'Two-point %'],
    ['ftm', 'FTM', 'c', 1, 'Free throws made'],
    ['fta', 'FTA', 'c', 1, 'Free throws attempted'],
    ['pft', 'FT%', 'p', 1, 'Free throw %'],
    ['oreb', 'OR', 'c', 1, 'Offensive rebounds'],
    ['dreb', 'DR', 'c', 1, 'Defensive rebounds'],
    ['reb', 'TR', 'c', 1, 'Total rebounds'],
    ['ast', 'AS', 'c', 1, 'Assists'],
    ['tov', 'TO', 'c', -1, 'Turnovers'],
    ['stl', 'ST', 'c', 1, 'Steals'],
    ['blk', 'BS', 'c', 1, 'Blocks'],
    ['pf', 'PF', 'c', -1, 'Fouls committed']
  ];

  fetch('teams.json').then((r) => r.json()).then((D) => {
    const S = { side: 'team', mode: 'game', sort: 'pts', dir: -1 };
    const N = D.teams.length;

    function line(s, T) {
      const fgm = s.fgm2 + s.fgm3, fga = s.fga2 + s.fga3;
      const den = S.mode === 'game' ? T.gp : T.raw.poss / 100;
      const c = (v) => (v == null ? null : div(v, den));
      return {
        pts: c(s.pts), pir: c(s.pir), fgm: c(fgm), fga: c(fga), pfg: div(100 * fgm, fga),
        fgm3: c(s.fgm3), fga3: c(s.fga3), p3: div(100 * s.fgm3, s.fga3),
        fgm2: c(s.fgm2), fga2: c(s.fga2), p2: div(100 * s.fgm2, s.fga2),
        ftm: c(s.ftm), fta: c(s.fta), pft: div(100 * s.ftm, s.fta),
        oreb: c(s.oreb), dreb: c(s.dreb), reb: c(s.reb), ast: c(s.ast), tov: c(s.tov), stl: c(s.stl), blk: c(s.blk), pf: c(s.pf)
      };
    }
    // Rank tiers scale with league size: top fifth green, next fifth yellow, bottom fifth red.
    const tier = (r) => (r <= Math.round(N * 0.2) ? 'g' : r <= Math.round(N * 0.4) ? 'y' : r > N - Math.round(N * 0.2) ? 'r' : '');

    function rowsNow() {
      const opp = S.side === 'opp';
      const rows = D.teams.map((T) => ({ T, v: line(opp ? T.raw.opp : T.raw.tot, T), rk: {} }));
      for (const [k, , , better] of COLS) {
        const b = opp ? -better : better; // for what opponents do against you, less is better (more turnovers / fouls is better)
        const sorted = rows.filter((x) => x.v[k] != null).sort((a, c) => b * (c.v[k] - a.v[k]));
        sorted.forEach((x, i) => { x.rk[k] = i > 0 && Math.abs(sorted[i - 1].v[k] - x.v[k]) < 1e-9 ? sorted[i - 1].rk[k] : i + 1; });
      }
      rows.sort((a, c) => {
        if (S.sort === 'name') return S.dir * a.T.name.localeCompare(c.T.name);
        return S.dir * ((a.v[S.sort] ?? -1e9) - (c.v[S.sort] ?? -1e9));
      });
      return rows;
    }

    function seg(name, opts) {
      return el('div', { class: 'rk-seg', role: 'group' }, opts.map(([v, l]) => el('button', { type: 'button', class: S[name] === v ? 'on' : '', 'aria-pressed': S[name] === v ? 'true' : 'false', onclick: () => { S[name] = v; draw(); } }, l)));
    }

    function draw() {
      const rows = rowsNow();
      const head = el('tr', {},
        el('th', { class: 'rk-team', scope: 'col' }, el('button', { type: 'button', class: 'rk-sort' + (S.sort === 'name' ? ' on' : ''), onclick: () => { S.dir = S.sort === 'name' ? -S.dir : 1; S.sort = 'name'; draw(); } }, 'Team')),
        COLS.map(([k, l, , , t]) => el('th', { scope: 'col', title: t }, el('button', { type: 'button', class: 'rk-sort' + (S.sort === k ? ' on' : ''), onclick: () => { S.dir = S.sort === k ? -S.dir : -1; S.sort = k; draw(); } }, l, el('span', { class: 'rk-arr', 'aria-hidden': 'true' }, S.sort === k ? (S.dir < 0 ? '↓' : '↑') : '⇅')))));
      const body = rows.map((x, i) => el('tr', { class: x.T.code === HAP ? 'rk-hap' : '' },
        el('td', { class: 'rk-team' }, el('span', { class: 'rk-pos' }, i + 1), el('a', { href: x.T.href },
          x.T.crest ? el('img', { class: 'rk-crest', src: x.T.crest, alt: '', width: '28', height: '28', loading: 'lazy' }) : el('span', { class: 'rk-code' }, x.T.tv),
          el('span', { class: 'rk-name' }, x.T.name))),
        COLS.map(([k]) => {
          const v = x.v[k], r = x.rk[k];
          return el('td', { class: S.sort === k ? 'on' : '' }, el('span', { class: 'rk-v' }, v == null ? '–' : v.toFixed(1)), r ? el('span', { class: 'rk-b ' + tier(r) }, r) : null);
        })));
      const what = S.side === 'opp' ? 'What opponents do against each team — rank 1 = allows the least (forces the most turnovers and fouls).' : 'What each team does — rank 1 = best in the league (fewest turnovers and fouls).';
      root.replaceChildren(
        el('div', { class: 'rk-bar no-print' },
          seg('side', [['team', 'Team stats'], ['opp', 'Opponent stats']]),
          seg('mode', [['game', 'Per game'], ['100', 'Per 100 possessions']]),
          el('button', { type: 'button', class: 'btn', onclick: () => window.print() }, 'Download as PDF')),
        el('section', { class: 'card rk-card' },
          el('div', { class: 'rk-top' },
            el('h2', {}, S.side === 'opp' ? 'Opponent stats' : 'Team stats', el('small', {}, S.mode === 'game' ? ' · per game' : ' · per 100 possessions')),
            el('div', { class: 'rk-legend' }, el('span', { class: 'rk-b g' }, '1–' + Math.round(N * 0.2)), el('span', { class: 'rk-b y' }, (Math.round(N * 0.2) + 1) + '–' + Math.round(N * 0.4)), el('span', { class: 'rk-b r' }, (N - Math.round(N * 0.2) + 1) + '–' + N), el('span', { class: 'muted' }, 'league rank'))),
          el('p', { class: 'muted small rk-what' }, what),
          el('div', { class: 'rk-scroll' }, el('table', { class: 'rk-table' }, el('thead', {}, head), el('tbody', {}, body))),
          el('p', { class: 'muted small' }, D.note)));
    }
    draw();
  }).catch(() => { root.innerHTML = '<p class="muted">Could not load the team stats.</p>'; });
})();
