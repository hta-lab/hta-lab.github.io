// Season records: single-game highs, special games and streaks for players and teams, with filters.
(function () {
  'use strict';
  const root = document.getElementById('records-app');
  if (!root) return;
  const el = (tag, attrs = {}, ...kids) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'class') n.className = v; else if (k.startsWith('on')) n.addEventListener(k.slice(2), v); else if (v != null && v !== false) n.setAttribute(k, v === true ? '' : v);
    }
    for (const k of kids.flat(Infinity)) if (k != null && k !== false) n.append(k.nodeType ? k : document.createTextNode(String(k)));
    return n;
  };
  const fmtD = (d) => { const t = new Date(String(d).slice(0, 10) + 'T12:00:00'); return isNaN(t) ? String(d || '') : t.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }); };

  fetch('records.json').then((r) => r.json()).then((D) => {
    const PX = Object.fromEntries(D.pk.map((k, i) => [k, i + 4])), TX = Object.fromEntries(D.tk.map((k, i) => [k, i + 6]));
    // player-game objects
    const G = D.games.map(([code, date, round, href]) => ({ code, date, round, href }));
    const tgBy = new Map(); // gi|team -> team game
    const TG = D.tg.map((r) => {
      const o = { gi: r[0], g: G[r[0]], team: r[1], opp: r[2], home: r[3], pts: r[4], oppPts: r[5], q: r[6 + D.tk.length], tmin: r[7 + D.tk.length] };
      for (const k of D.tk) o[k] = r[TX[k]];
      o.win = o.pts > o.oppPts; o.margin = o.pts - o.oppPts; o.fgm = o.fgm2 + o.fgm3; o.fga = o.fga2 + o.fga3; o.reb = o.oreb + o.dreb;
      o.p3 = o.fga3 >= 15 ? 100 * o.fgm3 / o.fga3 : null; o.pfg = o.fga >= 40 ? 100 * o.fgm / o.fga : null;
      o.ot = o.tmin > 200;
      tgBy.set(o.gi + '|' + o.team, o); return o;
    });
    for (const t of TG) { const op = tgBy.get(t.gi + '|' + t.opp); t.otov = op ? op.tov : 0; t.oreb2 = op ? op.reb : 0; }
    const PG = D.pg.map((r) => {
      const o = { gi: r[0], g: G[r[0]], id: r[1], team: r[2], starter: r[3] };
      for (const k of D.pk) o[k] = r[PX[k]];
      const tg = tgBy.get(o.gi + '|' + o.team); o.opp = tg?.opp; o.home = tg?.home; o.win = tg?.win;
      o.fgm = o.fgm2 + o.fgm3; o.fga = o.fga2 + o.fga3;
      o.pfg = o.fga >= 10 ? 100 * o.fgm / o.fga : null;
      o.ts = o.pts >= 12 && (o.fga + 0.44 * o.fta) > 0 ? 100 * o.pts / (2 * (o.fga + 0.44 * o.fta)) : null;
      const cats = [o.pts, o.reb, o.ast, o.stl, o.blk].filter((v) => v >= 10).length; o.dd = cats >= 2; o.td = cats >= 3;
      return o;
    });
    const tName = (c) => D.teams[c]?.[0] || c, tFull = (c) => D.teams[c]?.[1] || c;
    const pName = (id) => D.players[id]?.[0] || id;

    const S = { team: '', player: '', opp: '', loc: '', res: '', top: 10 };
    const fo = (o) => !S.opp || o.opp === S.opp;
    const fp = (o) => fo(o) && (!S.team || o.team === S.team) && (!S.player || o.id === S.player) && (!S.loc || (S.loc === 'home') === !!o.home) && (!S.res || (S.res === 'wins') === !!o.win);
    const ft = (o) => fo(o) && (!S.team || o.team === S.team) && (!S.loc || (S.loc === 'home') === !!o.home) && (!S.res || (S.res === 'wins') === !!o.win);

    // ---- definitions ----
    const PLAYER_HIGHS = [['pts', 'Points'], ['reb', 'Rebounds'], ['oreb', 'Offensive rebounds'], ['dreb', 'Defensive rebounds'], ['ast', 'Assists'], ['stl', 'Steals'], ['blk', 'Blocks'],
      ['fgm3', '3-pointers made'], ['fga3', '3-point attempts'], ['fgm', 'Field goals made'], ['ftm', 'Free throws made'], ['fta', 'Free-throw attempts'], ['fd', 'Fouls drawn'], ['pir', 'PIR'], ['pm', 'Plus-minus'], ['min', 'Minutes'],
      ['pfg', 'Best FG% (10+ shots)', 1], ['ts', 'Best true shooting % (12+ pts)', 1], ['tov', 'Most turnovers'], ['pmLow', 'Worst plus-minus'], ['pirLow', 'Lowest PIR (20+ min)']];
    const TEAM_HIGHS = [['pts', 'Most points'], ['ptsLow', 'Fewest points'], ['oppLow', 'Fewest points allowed'], ['oppPts', 'Most points allowed'], ['margin', 'Biggest wins'], ['marginLow', 'Biggest losses'],
      ['fgm3', 'Most 3-pointers'], ['p3', 'Best 3P% (15+ attempts)', 1], ['pfg', 'Best FG%', 1], ['ftm', 'Most free throws made'], ['ast', 'Most assists'], ['reb', 'Most rebounds'], ['oreb', 'Most offensive rebounds'],
      ['stl', 'Most steals'], ['blk', 'Most blocks'], ['tovLow', 'Fewest turnovers'], ['tov', 'Most turnovers'], ['otov', 'Most turnovers forced'], ['pir', 'Highest team PIR'], ['qBest', 'Most points in a quarter'], ['qOpp', 'Fewest allowed in a quarter']];
    const SPECIAL = [
      ['40-point games', (o) => o.pts >= 40], ['30-point games', (o) => o.pts >= 30], ['Triple-doubles', (o) => o.td], ['Double-doubles', (o) => o.dd],
      ['20 points & 10 rebounds', (o) => o.pts >= 20 && o.reb >= 10], ['10+ assists', (o) => o.ast >= 10], ['15+ rebounds', (o) => o.reb >= 15], ['5+ steals', (o) => o.stl >= 5], ['4+ blocks', (o) => o.blk >= 4],
      ['7+ three-pointers', (o) => o.fgm3 >= 7], ['Perfect shooting (5+ shots, all made)', (o) => o.fga >= 5 && o.fgm === o.fga], ['Perfect at the line (10+ FT)', (o) => o.fta >= 10 && o.ftm === o.fta],
      ['40+ PIR', (o) => o.pir >= 40], ['30+ PIR', (o) => o.pir >= 30], ['8+ assists, no turnovers', (o) => o.ast >= 8 && o.tov === 0], ['+25 or better', (o) => o.pm >= 25], ['Fouled out', (o) => o.pf >= 5]];
    const TSPECIAL = [['100-point games', (o) => o.pts >= 100], ['Held the opponent under 60', (o) => o.oppPts < 60], ['Wins by 20+', (o) => o.margin >= 20], ['Losses by 20+', (o) => o.margin <= -20],
      ['15+ three-pointers', (o) => o.fgm3 >= 15], ['30+ assists', (o) => o.ast >= 30], ['Overtime games', (o) => o.ot], ['Won by 1–3 points', (o) => o.margin >= 1 && o.margin <= 3], ['Lost by 1–3 points', (o) => o.margin <= -1 && o.margin >= -3]];

    const pVal = (o, k) => (k === 'pmLow' ? -o.pm : k === 'pirLow' ? (o.min >= 20 ? -o.pir : null) : o[k]);
    const pShow = (o, k) => (k === 'pmLow' ? String(o.pm) : k === 'pirLow' ? String(o.pir) : k === 'pm' ? (o.pm > 0 ? '+' : '') + o.pm : k === 'pfg' ? `${o.pfg.toFixed(1)}% (${o.fgm}/${o.fga})` : k === 'ts' ? `${o.ts.toFixed(1)}% (${o.pts} pts)` : k === 'min' ? String(Math.round(o.min)) : String(o[k]));
    const tVal = (o, k) => ({ ptsLow: -o.pts, oppLow: -o.oppPts, marginLow: -o.margin, tovLow: -o.tov, qBest: o.q ? Math.max(...o.q) : null, qOpp: (() => { const op = tgBy.get(o.gi + '|' + o.opp); return op?.q ? -Math.min(...op.q) : null; })() }[k] ?? o[k]);
    const tShow = (o, k) => ({ ptsLow: o.pts, oppLow: o.oppPts, marginLow: o.margin, tovLow: o.tov, margin: '+' + o.margin, p3: o.p3 != null ? `${o.p3.toFixed(1)}% (${o.fgm3}/${o.fga3})` : '', pfg: o.pfg != null ? `${o.pfg.toFixed(1)}% (${o.fgm}/${o.fga})` : '',
      qBest: o.q ? `${Math.max(...o.q)} (Q${o.q.indexOf(Math.max(...o.q)) + 1})` : '', qOpp: (() => { const op = tgBy.get(o.gi + '|' + o.opp); if (!op?.q) return ''; const m = Math.min(...op.q); return `${m} (Q${op.q.indexOf(m) + 1})`; })() }[k] ?? String(o[k]));
    const top = (list, val, n) => list.map((o) => ({ o, v: val(o) })).filter((x) => x.v != null && Number.isFinite(x.v)).sort((a, b) => b.v - a.v || a.o.g.date.localeCompare(b.o.g.date)).slice(0, n);
    const gameLink = (o, txt) => el('a', { href: o.g.href }, txt);
    const ctx = (o) => [`${o.home ? 'vs' : 'at'} ${tName(o.opp)}`, ` · ${fmtD(o.g.date)}`];
    const pRow = (x, k, i) => el('li', {}, el('span', { class: 'rc-n' }, String(i + 1)), el('b', { class: 'rc-v' }, pShow(x.o, k)),
      el('span', { class: 'rc-who' }, S.player ? '' : el('a', { href: D.players[x.o.id]?.[1] || '#' }, pName(x.o.id)), S.player || S.team ? '' : el('span', { class: 'muted' }, ` ${tName(x.o.team)}`)),
      el('span', { class: 'rc-when muted small' }, gameLink(x.o, ctx(x.o))));
    const tRow = (x, k, i) => el('li', {}, el('span', { class: 'rc-n' }, String(i + 1)), el('b', { class: 'rc-v' }, tShow(x.o, k)),
      el('span', { class: 'rc-who' }, S.team ? '' : tName(x.o.team), el('span', { class: 'muted' }, ` ${x.o.home ? 'vs' : 'at'} ${tName(x.o.opp)}`)),
      el('span', { class: 'rc-when muted small' }, gameLink(x.o, `${x.o.pts}–${x.o.oppPts} · ${fmtD(x.o.g.date)}`)));

    // streaks
    const streakOf = (items, test) => { let best = { n: 0 }, cur = 0, st = null; for (const it of items) { if (test(it)) { if (!cur) st = it; cur++; if (cur > best.n) best = { n: cur, a: st, b: it }; } else cur = 0; } let now = 0; for (let i = items.length - 1; i >= 0 && test(items[i]); i--) now++; return { ...best, now }; };
    const byKey = (list, key) => { const m = new Map(); for (const o of list) { const k = key(o); if (!m.has(k)) m.set(k, []); m.get(k).push(o); } for (const v of m.values()) v.sort((a, b) => a.gi - b.gi); return m; };
    const P_STREAKS = [['10+ points in a row', (o) => o.pts >= 10], ['20+ points in a row', (o) => o.pts >= 20], ['A three-pointer made', (o) => o.fgm3 >= 1], ['Double-doubles in a row', (o) => o.dd], ['15+ PIR in a row', (o) => o.pir >= 15], ['Positive plus-minus', (o) => o.pm > 0]];
    const T_STREAKS = [['Wins in a row', (o) => o.win], ['Losses in a row', (o) => !o.win], ['80+ points', (o) => o.pts >= 80], ['Held under 80', (o) => o.oppPts < 80], ['10+ three-pointers', (o) => o.fgm3 >= 10]];

    // ---- controls ----
    const teamOpts = [['', 'All teams'], ...Object.entries(D.teams).sort((a, b) => a[1][1].localeCompare(b[1][1])).map(([c, t]) => [c, t[1]])];
    const mkSel = (opts, cur, on, label) => el('label', { class: 'rc-f' }, el('span', { class: 'small muted' }, label), el('select', { onchange: on }, opts.map(([v, l]) => el('option', { value: v, selected: v === cur }, l))));
    const playerBox = el('span', { class: 'rc-pbox' });
    const fillPlayers = () => {
      const ids = [...new Set(PG.filter((o) => !S.team || o.team === S.team).map((o) => o.id))].sort((a, b) => pName(a).localeCompare(pName(b)));
      if (S.player && !ids.includes(S.player)) S.player = '';
      const lab = (id) => pName(id) + (S.team ? '' : ` (${tName(PG.find((o) => o.id === id).team)})`);
      const dl = el('datalist', { id: 'rc-pl' }, ids.map((id) => el('option', { value: lab(id) })));
      const find = el('input', { type: 'search', list: 'rc-pl', placeholder: 'Type a name…', value: S.player ? lab(S.player) : '',
        onchange: (e) => { const v = e.target.value.trim().toLowerCase(); const id = v ? ids.find((i) => lab(i).toLowerCase() === v) || ids.find((i) => pName(i).toLowerCase().includes(v)) : ''; if (id === undefined) return; S.player = id; fillPlayers(); draw(); } });
      playerBox.replaceChildren(el('label', { class: 'rc-f' }, el('span', { class: 'small muted' }, 'Find a player'), find, dl), mkSel([['', S.team ? 'All players of the team' : 'All players'], ...ids.map((id) => [id, lab(id)])], S.player, (e) => { S.player = e.target.value; fillPlayers(); draw(); }, 'Player'));
    };
    const controls = el('div', { class: 'rc-controls card' },
      mkSel(teamOpts, S.team, (e) => { S.team = e.target.value; S.player = ''; fillPlayers(); draw(); }, 'Team'), playerBox,
      mkSel([['', 'Any opponent'], ...teamOpts.slice(1)], S.opp, (e) => { S.opp = e.target.value; draw(); }, 'Against'),
      mkSel([['', 'Home and away'], ['home', 'Home'], ['away', 'Away']], S.loc, (e) => { S.loc = e.target.value; draw(); }, 'Where'),
      mkSel([['', 'Wins and losses'], ['wins', 'Wins'], ['losses', 'Losses']], S.res, (e) => { S.res = e.target.value; draw(); }, 'Result'),
      mkSel([['5', 'Top 5'], ['10', 'Top 10'], ['25', 'Top 25']], String(S.top), (e) => { S.top = +e.target.value; draw(); }, 'Show'));
    const out = el('div');
    root.replaceChildren(controls, out);
    fillPlayers();
    const params = new URLSearchParams(location.search);
    if (params.get('team') && D.teams[params.get('team')]) { S.team = params.get('team'); controls.querySelector('select').value = S.team; fillPlayers(); }
    if (params.get('opp') && D.teams[params.get('opp')]) { S.opp = params.get('opp'); controls.querySelectorAll('select')[2].value = S.opp; }
    if (params.get('player') && D.players[params.get('player')]) { S.player = params.get('player'); if (!S.team) { S.team = ''; } fillPlayers(); }

    let openSpecial = null;
    function draw() {
      const P = PG.filter(fp), T = TG.filter(ft);
      const who = (S.player ? pName(S.player) : S.team ? tFull(S.team) : `the ${D.league}`) + (S.opp ? ` against ${tFull(S.opp)}` : '');
      const sec = (title, sub, body) => el('section', { class: 'card rc-sec' }, el('h2', {}, title), sub ? el('p', { class: 'muted small' }, sub) : null, body);
      const blocks = [];
      // 1. special games
      const spec = SPECIAL.map(([l, f]) => ({ l, list: P.filter(f) })), tspec = S.player ? [] : TSPECIAL.map(([l, f]) => ({ l, list: T.filter(f), team: true }));
      const tiles = el('div', { class: 'rc-tiles' }, [...spec, ...tspec].map((x) => el('button', { type: 'button', class: 'rc-tile' + (openSpecial === x.l ? ' on' : ''), 'aria-pressed': openSpecial === x.l ? 'true' : 'false', disabled: !x.list.length, onclick: () => { openSpecial = openSpecial === x.l ? null : x.l; draw(); } },
        el('b', {}, String(x.list.length)), el('span', {}, x.l))));
      const opened = [...spec, ...tspec].find((x) => x.l === openSpecial);
      const openList = opened ? el('div', { class: 'rc-open' }, el('h3', {}, `${opened.l} — ${opened.list.length}`),
        el('ol', { class: 'rc-list' }, opened.list.slice().sort((a, b) => b.g.date.localeCompare(a.g.date)).map((o, i) => opened.team ? tRow({ o }, 'pts', i) : el('li', {}, el('span', { class: 'rc-n' }, String(i + 1)),
          el('b', { class: 'rc-v' }, `${o.pts} pts`), el('span', { class: 'rc-who' }, el('a', { href: D.players[o.id]?.[1] || '#' }, pName(o.id)), el('span', { class: 'muted' }, ` ${tName(o.team)} · ${o.reb} reb · ${o.ast} ast · PIR ${o.pir}`)),
          el('span', { class: 'rc-when muted small' }, gameLink(o, ctx(o))))))) : null;
      blocks.push(sec('Special games', `Count of games in ${who}${S.loc ? ` (${S.loc})` : ''}${S.res ? ` (${S.res})` : ''}. Tap a number to see the games.`, el('div', {}, tiles, openList)));
      // 2. player highs
      blocks.push(sec(S.player ? `${pName(S.player)} — best games, stat by stat` : 'Player single-game records', S.player ? 'His top games in every stat this season.' : 'The best individual games of the season.',
        el('div', { class: 'rc-grid' }, PLAYER_HIGHS.map(([k, l]) => { const L = top(P, (o) => pVal(o, k), S.top); return L.length ? el('div', { class: 'rc-card' }, el('h3', {}, l), el('ol', { class: 'rc-list' }, L.map((x, i) => pRow(x, k, i)))) : null; }))));
      // 3. team highs
      if (!S.player) blocks.push(sec(S.team ? `${tFull(S.team)} — team game records` : 'Team single-game records', S.team ? 'Its best and worst games this season.' : 'The best and worst team games of the season.',
        el('div', { class: 'rc-grid' }, TEAM_HIGHS.map(([k, l]) => { const L = top(T, (o) => tVal(o, k), S.top); return L.length ? el('div', { class: 'rc-card' }, el('h3', {}, l), el('ol', { class: 'rc-list' }, L.map((x, i) => tRow(x, k, i)))) : null; }))));
      // 4. streaks (all games of the player / team, in date order; home/away and result filters do not apply)
      const pAll = PG.filter((o) => (!S.team || o.team === S.team) && (!S.player || o.id === S.player)), tAll = TG.filter((o) => !S.team || o.team === S.team);
      const pBy = byKey(pAll, (o) => o.id), tBy = byKey(tAll, (o) => o.team);
      const streakCard = (title, groups, test, nameOf) => {
        const L = [...groups.entries()].map(([k, items]) => ({ k, s: streakOf(items, test) })).filter((x) => x.s.n >= 2).sort((a, b) => b.s.n - a.s.n || b.s.now - a.s.now).slice(0, S.top);
        return L.length ? el('div', { class: 'rc-card' }, el('h3', {}, title), el('ol', { class: 'rc-list' }, L.map((x, i) => el('li', {}, el('span', { class: 'rc-n' }, String(i + 1)), el('b', { class: 'rc-v' }, String(x.s.n)), el('span', { class: 'rc-who' }, nameOf(x.k)),
          el('span', { class: 'rc-when muted small' }, `${fmtD(x.s.a.g.date)} – ${fmtD(x.s.b.g.date)}${x.s.now === x.s.n ? ' · still going' : x.s.now ? ` · now ${x.s.now}` : ''}`))))) : null;
      };
      const pNameLink = (id) => el('span', {}, el('a', { href: D.players[id]?.[1] || '#' }, pName(id)), S.team ? '' : el('span', { class: 'muted' }, ` ${tName(PG.find((o) => o.id === id)?.team)}`));
      blocks.push(sec('Streaks', 'Longest runs of consecutive games this season (games the player played; the Against, Where and Result filters do not apply here). "Still going" = the streak is alive.',
        el('div', { class: 'rc-grid' }, S.player ? null : T_STREAKS.map(([l, f]) => streakCard(l, tBy, f, (c) => tFull(c))), P_STREAKS.map(([l, f]) => streakCard(l, pBy, f, pNameLink)))));
      // 5. player season line when one player is picked
      if (S.player && P.length) {
        const sum = (k) => P.reduce((a, o) => a + o[k], 0), n = P.length;
        const tiles2 = [['Games', n], ['Points', (sum('pts') / n).toFixed(1)], ['Rebounds', (sum('reb') / n).toFixed(1)], ['Assists', (sum('ast') / n).toFixed(1)], ['PIR', (sum('pir') / n).toFixed(1)], ['Season high', Math.max(...P.map((o) => o.pts)) + ' pts'], ['Double-doubles', P.filter((o) => o.dd).length], ['Wins in his games', P.filter((o) => o.win).length + '–' + P.filter((o) => !o.win).length]];
        blocks.unshift(sec(`${pName(S.player)} — season at a glance`, 'Averages per game in the games matching the filters.', el('div', { class: 'rc-tiles static' }, tiles2.map(([l, v]) => el('div', { class: 'rc-tile' }, el('b', {}, String(v)), el('span', {}, l))))));
      }
      out.replaceChildren(...blocks);
    }
    draw();
  }).catch(() => { root.replaceChildren(el('p', { class: 'card muted' }, 'The records are not available yet.')); });
})();
