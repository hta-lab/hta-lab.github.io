// Season records and "where does this game rank" notes, from the box scores alone.

/** Team game metrics for one side of one game. */
export function teamLine(g, side) {
  const me = side === 'H' ? g.home : g.away, op = side === 'H' ? g.away : g.home, t = me.totals, o = op.totals;
  const fga = t.fga2 + t.fga3, ofga = o.fga2 + o.fga3;
  return {
    pts: me.score, opp: op.score, margin: me.score - op.score,
    fgm3: t.fgm3, fga3: t.fga3, p3: t.fga3 >= 15 ? 100 * t.fgm3 / t.fga3 : null,
    pfg: fga ? 100 * (t.fgm2 + t.fgm3) / fga : null, efg: fga ? 100 * (t.fgm2 + 1.5 * t.fgm3) / fga : null,
    oefg: ofga ? 100 * (o.fgm2 + 1.5 * o.fgm3) / ofga : null,
    ftm: t.ftm, fta: t.fta, reb: t.oreb + t.dreb, oreb: t.oreb, ast: t.ast, stl: t.stl, blk: t.blk, tov: t.tov, otov: o.tov, pir: t.pir
  };
}

// [key, label for the most, label for the fewest, direction that is good (1 = more is good), threshold to mention a "most"]
export const TEAM_STATS = [
  ['pts', 'points scored', 1], ['opp', 'points allowed', -1], ['margin', 'margin', 1],
  ['fgm3', '3-pointers made', 1], ['p3', '3-point % (15+ attempts)', 1], ['efg', 'effective FG%', 1], ['oefg', 'opponent effective FG%', -1],
  ['ftm', 'free throws made', 1], ['reb', 'rebounds', 1], ['oreb', 'offensive rebounds', 1], ['ast', 'assists', 1],
  ['stl', 'steals', 1], ['blk', 'blocks', 1], ['tov', 'turnovers', -1], ['otov', 'turnovers forced', 1], ['pir', 'team PIR', 1]
];
// [key, label, minimum value worth a "high" note]
export const PLAYER_STATS = [
  ['pts', 'points', 12], ['reb', 'rebounds', 7], ['oreb', 'offensive rebounds', 4], ['ast', 'assists', 5], ['stl', 'steals', 3], ['blk', 'blocks', 2],
  ['fgm3', '3-pointers made', 3], ['ftm', 'free throws made', 6], ['pir', 'PIR', 15], ['pm', 'plus-minus', 12]
];

/** rank of v among values (1 = best); `good` 1 = higher is better. Ties share the better rank. */
export function rankOf(v, values, good = 1) {
  if (v == null) return null;
  return 1 + values.filter((x) => x != null && good * (x - v) > 0).length;
}
const tie = (v, values) => values.filter((x) => x === v).length > 1;

/**
 * Notes for one team's game: where its numbers rank among its own games this season and among every team-game
 * in the league up to that date.  allGames: every game of the season in this league.
 */
export function teamNotes(g, code, allGames, { minGames = 4 } = {}) {
  const upTo = allGames.filter((x) => x.date <= g.date);
  const mine = upTo.filter((x) => x.home.code === code || x.away.code === code).map((x) => teamLine(x, x.home.code === code ? 'H' : 'A'));
  const league = upTo.flatMap((x) => [teamLine(x, 'H'), teamLine(x, 'A')]);
  const me = teamLine(g, g.home.code === code ? 'H' : 'A');
  const out = [];
  if (mine.length < minGames) return out;
  for (const [k, label, good] of TEAM_STATS) {
    const v = me[k]; if (v == null) continue;
    const vals = mine.map((x) => x[k]), best = rankOf(v, vals, good), worst = rankOf(v, vals, -good);
    const lgVals = league.map((x) => x[k]), lgBest = rankOf(v, lgVals, good), lgWorst = rankOf(v, lgVals, -good);
    const shown = Number.isInteger(v) ? String(v) : v.toFixed(1);
    if (best <= 3) {
      out.push({ good: true, w: 4 - best + (lgBest <= 3 ? 3 : 0), k, text: `${best === 1 ? (tie(v, vals) ? 'Ties our season best' : 'Our season best') : `Our ${ord(best)}-best this season`}: ${label} ${shown}${lgBest <= 3 ? ` — ${lgBest === 1 ? (tie(v, lgVals) ? 'ties the best' : 'the best') : ord(lgBest) + '-best'} by any team in the league this season` : ''}` });
    } else if (worst <= 3) {
      out.push({ good: false, w: 4 - worst + (lgWorst <= 3 ? 3 : 0), k, text: `${worst === 1 ? (tie(v, vals) ? 'Ties our season worst' : 'Our season worst') : `Our ${ord(worst)}-worst this season`}: ${label} ${shown}${lgWorst <= 3 ? ` — ${lgWorst === 1 ? (tie(v, lgVals) ? 'ties the worst' : 'the worst') : ord(lgWorst) + '-worst'} by any team in the league this season` : ''}` });
    }
  }
  return out.sort((a, b) => b.w - a.w);
}

export const ord = (n) => { const t = n % 100 >= 11 && n % 100 <= 13; return n + (t ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] || 'th')); };

/** Every player-game of the season: { g, date, team, opp, p }. */
export function playerGames(allGames) {
  const out = [];
  for (const g of allGames) for (const [me, op] of [[g.home, g.away], [g.away, g.home]]) for (const p of me.players) if (p.min > 0) out.push({ g, date: g.date, team: me.code, opp: op.code, p });
  return out;
}

/**
 * Notes for the players of one team in one game: season highs (his own games), team ranks (all player-games
 * of his team) and league ranks (all player-games in the league), plus season lows for regular players.
 */
export function playerNotes(g, code, allGames) {
  const upTo = playerGames(allGames.filter((x) => x.date <= g.date));
  const side = g.home.code === code ? g.home : g.away;
  const out = [];
  for (const p of side.players.filter((x) => x.min > 0)) {
    const own = upTo.filter((x) => x.p.id === p.id).map((x) => x.p);
    const team = upTo.filter((x) => x.team === code).map((x) => x.p);
    for (const [k, label, min] of PLAYER_STATS) {
      const v = p[k]; if (v == null || v < min) continue;
      const ownR = own.length >= 3 ? rankOf(v, own.map((x) => x[k])) : null;
      const teamR = rankOf(v, team.map((x) => x[k])), lgR = rankOf(v, upTo.map((x) => x.p[k]));
      const bits = [];
      if (lgR <= 3) bits.push(lgR === 1 ? (tie(v, upTo.map((x) => x.p[k])) ? 'ties the league season high' : 'the league season high') : `${ord(lgR)} in the league this season`);
      if (teamR <= 3 && !(lgR <= 3)) bits.push(teamR === 1 ? (tie(v, team.map((x) => x[k])) ? 'ties the team season high' : 'the team season high') : `${ord(teamR)}-best by our team this season`);
      if (ownR === 1 && own.length >= 3) bits.push(tie(v, own.map((x) => x[k])) ? 'ties his season high' : 'his season high');
      if (bits.length) out.push({ good: true, w: (lgR <= 3 ? 6 - lgR : 0) + (teamR <= 3 ? 4 - teamR : 0) + (ownR === 1 ? 1 : 0), id: p.id, name: p.name, text: `${label} ${v} — ${bits.join(', ')}` });
    }
    // lows for regulars: at least 5 games, 15+ minutes a game on average, and at least 15 minutes tonight
    if (own.length >= 5 && p.min >= 15) {
      const avgMin = own.reduce((a, x) => a + x.min, 0) / own.length;
      if (avgMin >= 15) for (const [k, label] of [['pts', 'points'], ['pir', 'PIR']]) {
        const vals = own.map((x) => x[k]), r = rankOf(p[k], vals, -1), avg = vals.reduce((a, b) => a + b, 0) / vals.length;
        if (r === 1 && avg - p[k] >= 5) out.push({ good: false, w: 2, id: p.id, name: p.name, text: `${label} ${p[k]} — ${tie(p[k], vals) ? 'ties his season low' : 'his season low'} (average ${avg.toFixed(1)})` });
      }
    }
    // the worst +/- and most turnovers by anyone on the team this season
    const teamPm = team.map((x) => x.pm), rPm = p.min >= 10 ? rankOf(p.pm, teamPm, -1) : 99;
    if (rPm <= 3 && p.pm <= -10) out.push({ good: false, w: 4 - rPm, id: p.id, name: p.name, text: `plus-minus ${p.pm} — ${rPm === 1 ? 'the worst' : ord(rPm) + ' worst'} by our team this season` });
    const rTo = rankOf(p.tov, team.map((x) => x.tov)); if (rTo <= 3 && p.tov >= 5) out.push({ good: false, w: 4 - rTo, id: p.id, name: p.name, text: `turnovers ${p.tov} — ${rTo === 1 ? 'the most' : ord(rTo) + '-most'} by our team this season` });
  }
  return out.sort((a, b) => b.w - a.w);
}

/** Longest streak of consecutive items where test(item) is true; returns { n, from, to }. Items must be in date order. */
export function longestStreak(items, test) {
  let best = { n: 0, from: null, to: null }, cur = 0, start = null;
  for (const it of items) {
    if (test(it)) { if (!cur) start = it; cur++; if (cur > best.n) best = { n: cur, from: start, to: it }; } else cur = 0;
  }
  return best;
}
