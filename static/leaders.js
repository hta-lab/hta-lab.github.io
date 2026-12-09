// Leaderboards: players and teams, every stat, recalculated from the game lines for any filter.
// Filters on games (rounds, home/away, wins/losses, last N, opponent, starters/bench) and on players
// (team, position, nationality, age, height, minutes, games). Modes: per game, totals, per 40, per 100 possessions.
(function () {
  'use strict';
  const el = (tag, attrs = {}, ...kids) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) { if (v == null || v === false) continue; if (k === 'class') n.className = v; else if (k.startsWith('on')) n.addEventListener(k.slice(2), v); else n.setAttribute(k, v === true ? '' : v); }
    for (const k of kids.flat(Infinity)) if (k != null && k !== false) n.append(k.nodeType ? k : document.createTextNode(String(k)));
    return n;
  };
  const div = (a, b) => (b > 0 ? a / b : null);
  const fx = (d) => (v) => (v == null || !Number.isFinite(v) ? '–' : v.toFixed(d));
  const f0 = fx(0), f1 = fx(1), f2 = fx(2);
  const sg = (v) => (v == null || !Number.isFinite(v) ? '–' : Math.abs(v) < 0.05 ? '0.0' : (v > 0 ? '+' : '−') + Math.abs(v).toFixed(1));

  const cache = new Map();
  const load = (url) => { if (!cache.has(url)) cache.set(url, fetch(url).then((r) => r.json())); return cache.get(url); };
  const STATE_KEYS = ['view', 'display', 'tab', 'mode', 'sort', 'dir', 'rFrom', 'rTo', 'loc', 'res', 'last', 'opp', 'role', 'team', 'pos', 'nat', 'age', 'ht', 'min', 'gp', 'q', 'gt', 'vmin', 'vmax'];
  // mount(root, { url, base, state, compact, limit, onReady })
  function mount(root, opts = {}) {
  const url = opts.url || 'leaders.json', BASE = opts.base || '', compact = !!opts.compact;
  return load(url).then((D) => {
    const K = D.keys, NK = K.length;
    const TEAMS = D.teams.map(([code, name, tv, crest, href]) => ({ code, name, tv, crest, href: BASE + href }));
    const GAMES = D.games.map(([code, date, round, h, a, hs, as, href]) => ({ code, date, round, h, a, hs, as, href }));
    const line = (arr, off) => { const o = {}; for (let i = 0; i < NK; i++) o[K[i]] = arr[off + i]; return o; };
    // team-game rows, with the opponent's line attached. Two versions: every minute, and without garbage time
    // (D.gtg / D.gpg: what happened after the game was decided; subtracted from the box score lines).
    const poss = (s) => s.fga2 + s.fga3 + 0.44 * s.fta - s.oreb + s.tov;
    const PL = D.p.map(([id, name, href, pos, age, ht, nat, num]) => ({ id, name, href: BASE + href, pos, age, ht, nat, num }));
    const sub = (a, b) => { const o = {}; for (const k of K) o[k] = a[k] - (b ? b[k] : 0); return o; };
    function makeData(noGarbage) {
      const TG = D.tg.map((r, i) => { const x = noGarbage && D.gtg?.[i]; const s0 = line(r, 2); return { gi: r[0], side: r[1], s: x ? sub(s0, line(x, 1)) : s0, tmin: r[2 + NK] - (x ? x[0] : 0) }; });
      const tgBy = new Map(TG.map((r) => [r.gi * 2 + r.side, r]));
      for (const r of TG) {
        const g = GAMES[r.gi], o = tgBy.get(r.gi * 2 + 1 - r.side);
        r.o = o.s; r.team = r.side ? g.a : g.h; r.opp = r.side ? g.h : g.a;
        r.home = r.side === 0; r.win = (r.side ? g.as : g.hs) > (r.side ? g.hs : g.as); r.pf = r.s.pts; r.pa = o.s.pts;
        r.poss = (poss(r.s) + poss(r.o)) / 2; r.date = g.date; r.round = g.round;
      }
      const PG = D.pg.map((r, i) => { const x = noGarbage && D.gpg?.[i]; const t = tgBy.get(r[1] * 2 + r[2]); const s0 = line(r, 6); return { pi: r[0], gi: r[1], side: r[2], starter: r[3], min: r[4] - (x ? x[0] : 0), pm: r[5] - (x ? x[1] : 0), s: x ? sub(s0, line(x, 2)) : s0, t }; }).filter((r) => r.min > 0.01);
      return { TG, tgBy, PG };
    }
    const DATA = { all: makeData(false), ng: D.gtg ? makeData(true) : null };
    let { TG, tgBy, PG } = DATA.all;
    const rounds = [...new Set(GAMES.map((g) => g.round).filter((x) => x != null))].sort((a, b) => a - b);
    const hasRounds = rounds.length > 1;

    // ---------- state ----------
    const S = { view: 'players', display: 'table', tab: 'trad', mode: 'game', sort: 'pts', dir: -1,
      rFrom: '', rTo: '', loc: '', res: '', last: 0, opp: '', role: '', team: '', pos: '', nat: '', age: '', ht: '', min: 'q', gp: 0, q: '', gt: '', vmin: '', vmax: '' };
    if (!compact) { try { const saved = JSON.parse(sessionStorage.getItem('hta-leaders') || 'null'); if (saved && saved.lg === D.league) Object.assign(S, saved.s); } catch { /* ignore */ } }
    if (opts.state) Object.assign(S, opts.state);
    // team given by code (from a link or the search): turn into the index the filters use
    for (const k of ['team', 'opp']) if (S[k] !== '' && S[k] != null && Number.isNaN(Number(S[k]))) { const i = TEAMS.findIndex((t) => t.code === S[k]); S[k] = i >= 0 ? String(i) : ''; }
    const save = () => { if (compact) return; try { sessionStorage.setItem('hta-leaders', JSON.stringify({ lg: D.league, s: S })); } catch { /* ignore */ } };

    // ---------- game filters ----------
    const gameOk = (tr) => {
      if (S.rFrom !== '' && (tr.round == null || tr.round < Number(S.rFrom))) return false;
      if (S.rTo !== '' && (tr.round == null || tr.round > Number(S.rTo))) return false;
      if (S.loc === 'home' && !tr.home) return false; if (S.loc === 'away' && tr.home) return false;
      if (S.res === 'w' && !tr.win) return false; if (S.res === 'l' && tr.win) return false;
      if (S.opp !== '' && tr.opp !== Number(S.opp)) return false;
      return true;
    };
    const lastN = (rows) => (Number(S.last) ? rows.slice().sort((a, b) => (b.t || b).date.localeCompare((a.t || a).date)).slice(0, Number(S.last)) : rows);

    // ---------- player aggregates ----------
    const blankP = () => ({ gp: 0, gs: 0, min: 0, pm: 0, w: 0, s: Object.fromEntries(K.map((k) => [k, 0])), possOn: 0,
      usgN: 0, usgD: 0, astD: 0, orbD: 0, drbD: 0, stlD: 0, blkD: 0, dd: 0, td: 0, g20: 0, g10r: 0, hi: { pts: 0, reb: 0, ast: 0, pir: -99 }, teams: new Set() });
    function players() {
      const by = new Map();
      for (const r of PG) {
        if (!gameOk(r.t)) continue;
        if (S.role === 's' && !r.starter) continue; if (S.role === 'b' && r.starter) continue;
        if (S.team !== '' && r.t.team !== Number(S.team)) continue;
        if (!by.has(r.pi)) by.set(r.pi, []); by.get(r.pi).push(r);
      }
      const out = [];
      for (const [pi, rows] of by) {
        const a = blankP(), p = PL[pi];
        for (const r of lastN(rows)) {
          const s = r.s, t = r.t, T = t.s, O = t.o, f5 = t.tmin / 5 || 40;
          a.gp++; a.gs += r.starter; a.min += r.min; a.pm += r.pm; if (t.win) a.w++; a.teams.add(t.team);
          for (const k of K) a.s[k] += s[k];
          const share = r.min / f5;
          a.possOn += share * t.poss;
          a.usgN += (s.fga2 + s.fga3 + 0.44 * s.fta + s.tov) * f5; a.usgD += r.min * (T.fga2 + T.fga3 + 0.44 * T.fta + T.tov);
          a.astD += share * (T.fgm2 + T.fgm3) - (s.fgm2 + s.fgm3);
          a.orbD += share * (T.oreb + O.dreb); a.drbD += share * (T.dreb + O.oreb);
          a.stlD += share * poss(O); a.blkD += share * O.fga2;
          const reb = s.oreb + s.dreb, ten = [s.pts, reb, s.ast, s.stl, s.blk].filter((v) => v >= 10).length;
          if (ten >= 2) a.dd++; if (ten >= 3) a.td++; if (s.pts >= 20) a.g20++; if (reb >= 10) a.g10r++;
          a.hi.pts = Math.max(a.hi.pts, s.pts); a.hi.reb = Math.max(a.hi.reb, reb); a.hi.ast = Math.max(a.hi.ast, s.ast); a.hi.pir = Math.max(a.hi.pir, s.pir);
        }
        const last = rows.slice().sort((x, y) => y.t.date.localeCompare(x.t.date))[0];
        out.push(Object.assign(derive(a.s, a), { kind: 'p', p, name: p.name, href: p.href, team: TEAMS[last.t.team], traded: a.teams.size > 1 }));
      }
      return out;
    }
    // ---------- team aggregates ----------
    function teams() {
      const by = new Map();
      for (const r of TG) { if (!gameOk(r)) continue; if (!by.has(r.team)) by.set(r.team, []); by.get(r.team).push(r); }
      const out = [];
      for (const [ti, rows] of by) {
        const a = { gp: 0, w: 0, min: 0, s: Object.fromEntries(K.map((k) => [k, 0])), o: Object.fromEntries(K.map((k) => [k, 0])), poss: 0, pf: 0, pa: 0, hw: 0, hl: 0, aw: 0, al: 0, close: 0, closeW: 0 };
        for (const r of lastN(rows)) {
          a.gp++; if (r.win) a.w++; a.min += r.tmin / 5; a.poss += r.poss; a.pf += r.pf; a.pa += r.pa;
          if (r.home) { if (r.win) a.hw++; else a.hl++; } else if (r.win) a.aw++; else a.al++;
          if (Math.abs(r.pf - r.pa) <= 5) { a.close++; if (r.win) a.closeW++; }
          for (const k of K) { a.s[k] += r.s[k]; a.o[k] += r.o[k]; }
        }
        const d = derive(a.s, { ...a, possOn: a.poss }), od = derive(a.o, { gp: a.gp, min: a.min, possOn: a.poss });
        const t = TEAMS[ti];
        out.push(Object.assign(d, { kind: 't', name: t.name, href: t.href, team: t, gp: a.gp, w: a.w, l: a.gp - a.w, wpct: div(100 * a.w, a.gp),
          rec: `${a.w}–${a.gp - a.w}`, home: `${a.hw}–${a.hl}`, away: `${a.aw}–${a.al}`, closeRec: `${a.closeW}–${a.close - a.closeW}`,
          o: od, ortg: div(100 * a.pf, a.poss), drtg: div(100 * a.pa, a.poss), net: a.poss ? 100 * (a.pf - a.pa) / a.poss : null, pace: div(40 * a.poss, a.min), margin: div(a.pf - a.pa, a.gp),
          orbp: div(100 * a.s.oreb, a.s.oreb + a.o.dreb), drbp: div(100 * a.s.dreb, a.s.dreb + a.o.oreb), trbp: div(100 * (a.s.oreb + a.s.dreb), a.s.oreb + a.s.dreb + a.o.oreb + a.o.dreb),
          astRate: div(100 * a.s.ast, a.s.fgm2 + a.s.fgm3), stlp: div(100 * a.s.stl, a.poss), blkp: div(100 * a.s.blk, a.o.fga2), forcedTov: div(100 * a.o.tov, a.poss) }));
      }
      return out;
    }
    // stats every group shares (players and teams)
    function derive(s, a) {
      const fgm = s.fgm2 + s.fgm3, fga = s.fga2 + s.fga3, reb = s.oreb + s.dreb, plays = fga + 0.44 * s.fta + s.tov;
      return {
        gp: a.gp, gs: a.gs, min: a.min, w: a.w, pm: a.pm, possOn: a.possOn, ...s, reb, fgm, fga, stocks: s.stl + s.blk, pra: s.pts + reb + s.ast,
        p2: div(100 * s.fgm2, s.fga2), p3: div(100 * s.fgm3, s.fga3), pfg: div(100 * fgm, fga), pft: div(100 * s.ftm, s.fta),
        efg: div(100 * (fgm + 0.5 * s.fgm3), fga), ts: div(100 * s.pts, 2 * (fga + 0.44 * s.fta)), r3: div(100 * s.fga3, fga), ftr: div(100 * s.fta, fga),
        pps: div(s.pts, fga), ppp: div(s.pts, plays), astTo: div(s.ast, s.tov), tovp: div(100 * s.tov, plays),
        pts2: div(100 * 2 * s.fgm2, s.pts), pts3: div(100 * 3 * s.fgm3, s.pts), ptsFt: div(100 * s.ftm, s.pts),
        usg: a.usgD ? 100 * a.usgN / a.usgD : null, astp: a.astD > 0 ? 100 * s.ast / a.astD : null, orbp: a.orbD ? 100 * s.oreb / a.orbD : null, drbp: a.drbD ? 100 * s.dreb / a.drbD : null,
        trbp: a.orbD + a.drbD ? 100 * reb / (a.orbD + a.drbD) : null, stlp: a.stlD ? 100 * s.stl / a.stlD : null, blkp: a.blkD ? 100 * s.blk / a.blkD : null,
        pir40: div(40 * s.pir, a.min), pts40: div(40 * s.pts, a.min), pm40: div(40 * (a.pm || 0), a.min), wpct: div(100 * (a.w || 0), a.gp),
        dd: a.dd, td: a.td, g20: a.g20, g10r: a.g10r, hiPts: a.hi?.pts, hiReb: a.hi?.reb, hiAst: a.hi?.ast, hiPir: a.hi?.pir
      };
    }

    // ---------- columns: [key, label, kind, better (1 high / 0 low / null), tip, getter] ----------
    // kind: c = count (follows per-mode), s = signed count, p = rate, p2 = 2 decimals, r = signed rate, i = integer, t = text, m = minutes
    const C = (k, l, kind, b, tip, get) => [k, l, kind, b, tip || null, get || ((x) => x[k])];
    const PT = {
      trad: { label: 'Traditional', cols: [C('gp', 'GP', 'i'), C('gs', 'GS', 'i'), C('min', 'MIN', 'm'), C('pts', 'PTS', 'c', 1), C('fgm2', '2PM', 'c', 1), C('fga2', '2PA', 'c'), C('p2', '2P%', 'p', 1),
        C('fgm3', '3PM', 'c', 1), C('fga3', '3PA', 'c'), C('p3', '3P%', 'p', 1), C('ftm', 'FTM', 'c', 1), C('fta', 'FTA', 'c', 1), C('pft', 'FT%', 'p', 1),
        C('oreb', 'ORB', 'c', 1), C('dreb', 'DRB', 'c', 1), C('reb', 'TRB', 'c', 1), C('ast', 'AST', 'c', 1), C('stl', 'STL', 'c', 1), C('tov', 'TOV', 'c', 0), C('blk', 'BLK', 'c', 1),
        C('blka', 'BLKA', 'c', 0, 'His shots that were blocked'), C('pf', 'PF', 'c', 0), C('fd', 'FD', 'c', 1, 'Fouls drawn'), C('pir', 'PIR', 'c', 1), C('pm', '+/-', 's', 1)] },
      shoot: { label: 'Shooting', cols: [C('fgm', 'FGM', 'c', 1), C('fga', 'FGA', 'c'), C('pfg', 'FG%', 'p', 1), C('p2', '2P%', 'p', 1), C('p3', '3P%', 'p', 1), C('pft', 'FT%', 'p', 1),
        C('efg', 'eFG%', 'p', 1, 'Field-goal % with threes worth 1.5'), C('ts', 'TS%', 'p', 1, 'True shooting: free throws included'), C('r3', '%3PA', 'p', null, 'Share of shots that are threes'),
        C('ftr', 'FT RATE', 'p', 1, 'Free throws per 100 field-goal attempts'), C('pps', 'PTS/SHOT', 'p2', 1), C('ppp', 'PPP', 'p2', 1, 'Points per play he finishes (FGA + 0.44×FTA + TOV)'),
        C('pts2', '% PTS 2PT', 'p'), C('pts3', '% PTS 3PT', 'p'), C('ptsFt', '% PTS FT', 'p')] },
      adv: { label: 'Advanced', cols: [C('usg', 'USG%', 'p', null, 'Share of team plays he uses while on the court'), C('astp', 'AST%', 'p', 1, 'Share of teammates’ baskets he assisted while on the court'),
        C('astTo', 'AST/TO', 'p2', 1), C('tovp', 'TOV%', 'p', 0, 'Turnovers per 100 of his plays'), C('orbp', 'ORB%', 'p', 1, 'Share of available offensive rebounds he grabbed'),
        C('drbp', 'DRB%', 'p', 1), C('trbp', 'TRB%', 'p', 1), C('stlp', 'STL%', 'p', 1, 'Steals per 100 opponent possessions while on the court'), C('blkp', 'BLK%', 'p', 1, 'Share of opponent 2-pt attempts he blocked'),
        C('pir40', 'PIR/40', 'p', 1), C('pts40', 'PTS/40', 'p', 1), C('pm40', '+/- /40', 'r', 1), C('pra', 'PRA', 'c', 1, 'Points + rebounds + assists'), C('stocks', 'STOCKS', 'c', 1, 'Steals + blocks')] },
      misc: { label: 'Highs & misc', cols: [C('wpct', 'TEAM WIN%', 'p', 1, 'Team record in his games'), C('dd', 'DBL-DBL', 'i', 1), C('td', 'TRP-DBL', 'i', 1), C('g20', '20+ PTS', 'i', 1), C('g10r', '10+ REB', 'i', 1),
        C('hiPts', 'HIGH PTS', 'i', 1), C('hiReb', 'HIGH REB', 'i', 1), C('hiAst', 'HIGH AST', 'i', 1), C('hiPir', 'HIGH PIR', 'i', 1)] },
      bio: { label: 'Profile', cols: [C('num', '#', 't', null, null, (x) => x.p.num), C('pos', 'POS', 't', null, null, (x) => x.p.pos), C('age', 'AGE', 'i', null, null, (x) => x.p.age), C('ht', 'HEIGHT', 'i', null, null, (x) => x.p.ht),
        C('nat', 'NATIONALITY', 't', null, null, (x) => x.p.nat), C('gp', 'GP', 'i'), C('gs', 'GS', 'i'), C('min', 'MIN', 'm')] }
    };
    const o = (k) => (x) => x.o[k];
    const TT = {
      trad: { label: 'Traditional', cols: [C('gp', 'GP', 'i'), C('rec', 'W–L', 't'), C('wpct', 'WIN%', 'p', 1), C('pts', 'PTS', 'c', 1), C('fgm2', '2PM', 'c', 1), C('fga2', '2PA', 'c'), C('p2', '2P%', 'p', 1), C('fgm3', '3PM', 'c', 1), C('fga3', '3PA', 'c'), C('p3', '3P%', 'p', 1),
        C('ftm', 'FTM', 'c', 1), C('fta', 'FTA', 'c', 1), C('pft', 'FT%', 'p', 1), C('oreb', 'ORB', 'c', 1), C('dreb', 'DRB', 'c', 1), C('reb', 'TRB', 'c', 1), C('ast', 'AST', 'c', 1), C('stl', 'STL', 'c', 1), C('tov', 'TOV', 'c', 0), C('blk', 'BLK', 'c', 1),
        C('blka', 'BLKA', 'c', 0), C('pf', 'PF', 'c', 0), C('fd', 'FD', 'c', 1), C('pir', 'PIR', 'c', 1)] },
      opp: { label: 'Opponents', cols: [C('opts', 'OPP PTS', 'c', 0, null, o('pts')), C('op2', 'OPP 2P%', 'p', 0, null, (x) => x.o.p2), C('op3', 'OPP 3P%', 'p', 0, null, (x) => x.o.p3), C('ofga3', 'OPP 3PA', 'c', 0, null, o('fga3')),
        C('ofta', 'OPP FTA', 'c', 0, null, o('fta')), C('oreb2', 'OPP ORB', 'c', 0, null, o('oreb')), C('oreb3', 'OPP TRB', 'c', 0, null, (x) => x.o.reb), C('oast', 'OPP AST', 'c', 0, null, o('ast')), C('otov', 'OPP TOV', 'c', 1, null, o('tov')),
        C('ostl', 'OPP STL', 'c', 0, null, o('stl')), C('oblk', 'OPP BLK', 'c', 0, null, o('blk')), C('opf', 'OPP PF', 'c', null, null, o('pf')), C('opir', 'OPP PIR', 'c', 0, null, o('pir'))] },
      adv: { label: 'Advanced', cols: [C('tppp', 'PPP', 'p2', 1, 'Points per possession', (x) => (x.ortg == null ? null : x.ortg / 100)), C('toppp', 'OPP PPP', 'p2', 0, 'Opponent points per possession', (x) => (x.drtg == null ? null : x.drtg / 100)), C('ortg', 'ORTG', 'p', 1, 'Points per 100 possessions'), C('drtg', 'DRTG', 'p', 0, 'Points allowed per 100 possessions'), C('net', 'NET', 'r', 1), C('pace', 'PACE', 'p', null, 'Possessions per 40 minutes'),
        C('margin', 'MARGIN', 'r', 1, 'Average point difference'), C('astRate', 'AST RATE', 'p', 1, 'Share of baskets assisted'), C('astTo', 'AST/TO', 'p2', 1), C('stlp', 'STL%', 'p', 1, 'Steals per 100 opponent possessions'),
        C('blkp', 'BLK%', 'p', 1, 'Share of opponent 2-pt attempts blocked'), C('forcedTov', 'FORCED TOV%', 'p', 1, 'Opponent turnovers per 100 possessions'), C('ts', 'TS%', 'p', 1), C('ots', 'OPP TS%', 'p', 0, null, (x) => x.o.ts)] },
      four: { label: 'Four factors', cols: [C('efg', 'eFG%', 'p', 1), C('tovp', 'TOV%', 'p', 0, 'Turnovers per 100 plays'), C('orbp', 'ORB%', 'p', 1), C('ftr', 'FT RATE', 'p', 1, 'FTA per 100 FGA'),
        C('oefg', 'OPP eFG%', 'p', 0, null, (x) => x.o.efg), C('otovp', 'OPP TOV%', 'p', 1, null, (x) => x.o.tovp), C('drbp', 'DRB%', 'p', 1), C('oftr', 'OPP FT RATE', 'p', 0, null, (x) => x.o.ftr)] },
      shoot: { label: 'Shooting', cols: [C('pfg', 'FG%', 'p', 1), C('efg', 'eFG%', 'p', 1), C('ts', 'TS%', 'p', 1), C('r3', '%3PA', 'p'), C('pps', 'PTS/SHOT', 'p2', 1), C('ppp', 'PTS/PLAY', 'p2', 1),
        C('pts2', '% PTS 2PT', 'p'), C('pts3', '% PTS 3PT', 'p'), C('ptsFt', '% PTS FT', 'p'), C('or3', 'OPP %3PA', 'p', null, null, (x) => x.o.r3), C('opps', 'OPP PTS/SHOT', 'p2', 0, null, (x) => x.o.pps)] },
      rec: { label: 'Records', cols: [C('rec', 'W–L', 't'), C('wpct', 'WIN%', 'p', 1), C('home', 'HOME', 't'), C('away', 'AWAY', 't'), C('closeRec', 'WITHIN 5', 't', null, 'Games decided by 5 points or fewer'), C('margin', 'MARGIN', 'r', 1)] }
    };
    // stats that need a minimum number of attempts to be ranked
    const MIN_ATT = { p2: (x) => x.fga2 >= 20, p3: (x) => x.fga3 >= 15, pft: (x) => x.fta >= 15, pfg: (x) => x.fga >= 30, efg: (x) => x.fga >= 30, ts: (x) => x.fga >= 30, pps: (x) => x.fga >= 30, ppp: (x) => x.fga >= 30, astTo: (x) => x.tov >= 5 };

    const scale = (x, v) => {
      if (S.mode === 'tot') return v;
      if (S.mode === 'p40') return div(40 * v, x.kind === 't' ? x.min : x.min);
      if (S.mode === 'p100') return div(100 * v, x.possOn);
      return div(v, x.gp);
    };
    const value = (x, c) => { const v = c[5](x); if (v == null || typeof v === 'string') return v; if (c[2] === 'c' || c[2] === 's') return scale(x, v); if (c[2] === 'm') return S.mode === 'tot' ? v : div(v, x.gp); return v; };
    const fmt = (v, c) => {
      const kind = c[2];
      if (kind === 't') return v || '–'; if (v == null) return '–';
      if (kind === 'i') return f0(v); if (kind === 'p2') return f2(v); if (kind === 'r') return sg(v);
      if (kind === 'm') return S.mode === 'tot' ? f0(v) : f1(v);
      if (kind === 's') return S.mode === 'tot' ? (v > 0 ? '+' : '') + Math.round(v) : sg(v);
      if (kind === 'c') return S.mode === 'tot' ? String(Math.round(v * 10) / 10) : f1(v);
      return f1(v);
    };

    // ---------- controls ----------
    const opt = (v, t) => el('option', { value: v }, t);
    const rngLabel = (v, u) => { const m = /^r(\d*)-(\d*)$/.exec(v); return !m ? v : m[1] && m[2] ? `${m[1]}–${m[2]}${u}` : m[1] ? `${m[1]}${u} or more` : `${m[2]}${u} or less`; };
    const sel = (key, label, opts, extra) => { if (S[key] !== '' && S[key] != null && !opts.some(([v]) => String(v) === String(S[key]))) opts = [...opts, [String(S[key]), key === 'age' ? rngLabel(S[key], '') : key === 'ht' ? rngLabel(S[key], ' cm') : key === 'min' ? S[key] + '+ min' : String(S[key])]]; const s = el('select', { 'aria-label': label, onchange: (e) => { S[key] = e.target.value; draw(); } }, opts.map(([v, t]) => opt(v, t))); s.value = String(S[key]); if (extra) extra(s); return el('label', {}, label, ' ', s); };
    const teamOpts = TEAMS.map((t, i) => [String(i), t.name]).sort((a, b) => a[1].localeCompare(b[1]));
    const positions = [...new Set(PL.map((p) => p.pos).filter(Boolean))].sort();
    const nats = [...new Set(PL.map((p) => p.nat).filter(Boolean))].sort();
    const viewBar = el('div', { class: 'tabs', role: 'group', 'aria-label': 'Players or teams' });
    const dispBar = el('div', { class: 'tabs', role: 'group', 'aria-label': 'Display' });
    const tabBar = el('div', { class: 'tabs tm-tabs', role: 'group', 'aria-label': 'Stat group' });
    const modeBar = el('div', { class: 'tabs', role: 'group', 'aria-label': 'Per mode' });
    const gameF = el('div', { class: 'filters pl-filters' });
    const playF = el('div', { class: 'filters pl-filters' });
    const count = el('span', { class: 'muted small' });
    const csvBtn = el('button', { type: 'button', class: 'btn ghost', onclick: () => csv() }, 'Download CSV');
    const resetBtn = el('button', { type: 'button', class: 'btn-ghost', onclick: () => { Object.assign(S, { vmin: '', vmax: '', rFrom: '', rTo: '', loc: '', res: '', last: 0, opp: '', role: '', team: '', pos: '', nat: '', age: '', ht: '', min: 'q', gp: 0, q: '', gt: '' }); build(); } }, 'Reset filters');
    const note = el('p', { class: 'muted small' });
    const body = el('div', {});
    const search = el('input', { type: 'search', placeholder: 'Find a player…', 'aria-label': 'Find a player', oninput: (e) => { S.q = e.target.value.trim().toLowerCase(); draw(); } });

    function build() {
      const rOpts = [['', 'Any'], ...rounds.map((r) => [String(r), 'Round ' + r])];
      gameF.replaceChildren(
        hasRounds ? sel('rFrom', 'From', rOpts) : null, hasRounds ? sel('rTo', 'To', rOpts) : null,
        sel('loc', 'Where', [['', 'Home and away'], ['home', 'Home'], ['away', 'Away']]),
        sel('res', 'Result', [['', 'Wins and losses'], ['w', 'Wins'], ['l', 'Losses']]),
        sel('last', 'Games', [['0', 'All games'], ['3', 'Last 3'], ['5', 'Last 5'], ['10', 'Last 10']]),
        sel('opp', 'Against', [['', 'Every opponent'], ...teamOpts]),
        DATA.ng ? sel('gt', 'Garbage time', [['', 'Included'], ['x', 'Left out']]) : null,
        S.view === 'players' ? sel('role', 'Role', [['', 'Starters and bench'], ['s', 'Started'], ['b', 'Off the bench']]) : null);
      search.value = S.q;
      playF.replaceChildren(...(S.view === 'players' ? [
        sel('team', 'Team', [['', 'All teams'], ...teamOpts]),
        positions.length ? sel('pos', 'Position', [['', 'All'], ...positions.map((p) => [p, p])]) : null,
        nats.length ? sel('nat', 'Nationality', [['', 'All'], ...nats.map((n) => [n, n])]) : null,
        PL.some((p) => p.age) ? sel('age', 'Age', [['', 'Any'], ['u23', '23 or younger'], ['24-29', '24–29'], ['30', '30 or older']]) : null,
        PL.some((p) => p.ht) ? sel('ht', 'Height', [['', 'Any'], ['u195', 'Under 195 cm'], ['195-204', '195–204 cm'], ['205', '205 cm or taller']]) : null,
        sel('min', 'Minutes', [['q', 'Qualified (10+ min, 40% of games)'], ['0', 'Everyone'], ['5', '5+ min'], ['15', '15+ min'], ['20', '20+ min'], ['25', '25+ min']]),
        sel('gp', 'Min. games', [['0', 'Any'], ['3', '3+'], ['5', '5+'], ['8', '8+'], ['10', '10+']]), search] : []), resetBtn, csvBtn, count);
      draw();
    }
    const rng = (v, x) => { const m = /^r(\d*)-(\d*)$/.exec(v); return m ? (m[1] === '' || x >= Number(m[1])) && (m[2] === '' || x <= Number(m[2])) : null; };
    const agePass = (p) => !S.age || (p.age != null && (/^r/.test(S.age) ? rng(S.age, p.age) : S.age === 'u23' ? p.age <= 23 : S.age === '30' ? p.age >= 30 : p.age >= 24 && p.age <= 29));
    const htPass = (p) => !S.ht || (p.ht != null && (/^r/.test(S.ht) ? rng(S.ht, p.ht) : S.ht === 'u195' ? p.ht < 195 : S.ht === '205' ? p.ht >= 205 : p.ht >= 195 && p.ht < 205));
    let current = { list: [], cols: [] };

    function draw() {
      save();
      ({ TG, tgBy, PG } = S.gt === 'x' && DATA.ng ? DATA.ng : DATA.all);
      const tabs = S.view === 'players' ? PT : TT;
      if (!tabs[S.tab]) S.tab = 'trad';
      viewBar.replaceChildren(...[['players', 'Players'], ['teams', 'Teams']].map(([k, l]) => el('button', { type: 'button', 'aria-pressed': String(S.view === k), onclick: () => { if (S.view === k) return; S.view = k; S.tab = 'trad'; S.sort = 'pts'; S.dir = -1; if (S.mode === 'p40' && k === 'teams') S.mode = 'game'; build(); } }, l)));
      dispBar.replaceChildren(...[['table', 'Table'], ['boards', 'Top-10 boards']].map(([k, l]) => el('button', { type: 'button', 'aria-pressed': String(S.display === k), onclick: () => { S.display = k; draw(); } }, l)));
      tabBar.replaceChildren(...Object.entries(tabs).map(([k, t]) => el('button', { type: 'button', 'aria-pressed': String(S.tab === k), onclick: () => { S.tab = k; const c = tabs[k].cols.find((x) => x[3] != null) || tabs[k].cols[0]; S.sort = c[0]; S.dir = c[3] === 0 ? 1 : -1; draw(); } }, t.label)));
      const modes = S.view === 'players' ? [['game', 'Per game'], ['tot', 'Totals'], ['p40', 'Per 40 min'], ['p100', 'Per 100 poss.']] : [['game', 'Per game'], ['tot', 'Totals'], ['p100', 'Per 100 poss.']];
      modeBar.replaceChildren(...modes.map(([k, l]) => el('button', { type: 'button', 'aria-pressed': String(S.mode === k), onclick: () => { S.mode = k; draw(); } }, l)));

      const T = tabs[S.tab], cols = T.cols;
      let list = S.view === 'players' ? players() : teams();
      if (S.view === 'players') {
        const maxGp = Math.max(1, ...TEAMS.map((_, i) => TG.filter((r) => r.team === i && gameOk(r)).length));
        const need = Number(S.last) ? Math.min(Number(S.last), maxGp) : maxGp;
        list = list.filter((x) => (!S.pos || x.p.pos === S.pos) && (!S.nat || x.p.nat === S.nat) && agePass(x.p) && htPass(x.p) && x.gp >= Number(S.gp) && (!S.q || x.name.toLowerCase().includes(S.q))
          && (S.min === 'q' ? x.min / x.gp >= 10 && x.gp >= 0.4 * need : x.min / x.gp >= Number(S.min)));
      }
      const sc = cols.find((c) => c[0] === S.sort) || null;
      if (sc && (S.vmin !== '' || S.vmax !== '')) list = list.filter((x) => { const v = value(x, sc); return typeof v === 'number' && Number.isFinite(v) && (S.vmin === '' || v >= Number(S.vmin)) && (S.vmax === '' || v <= Number(S.vmax)) && (!MIN_ATT[sc[0]] || MIN_ATT[sc[0]](x)); });
      list.sort((a, b) => {
        if (S.sort === 'name') return a.name.localeCompare(b.name) * -S.dir;
        if (S.sort === 'team') return a.team.tv.localeCompare(b.team.tv) * -S.dir;
        if (!sc) return 0;
        const x = value(a, sc), y = value(b, sc);
        if (x == null && y == null) return 0; if (x == null) return 1; if (y == null) return -1;
        return (typeof x === 'string' ? x.localeCompare(y) : x - y) * S.dir;
      });
      current = { list, cols };
      if (opts.onReady) opts.onReady({ list, cols, S, D, value: (x, c) => value(x, c), fmt });
      if (compact && opts.limit) list = list.slice(0, opts.limit);
      const who = S.view === 'players' ? 'player' : 'team';
      count.textContent = `${list.length} ${who}${list.length === 1 ? '' : 's'}`;
      const games = TG.filter(gameOk).length / 2;
      note.textContent = (sc && (S.vmin !== '' || S.vmax !== '') ? `Only ${S.view === 'players' ? 'players' : 'teams'} with ${sc[1]} ${S.vmin !== '' && S.vmax !== '' ? `between ${S.vmin} and ${S.vmax}` : S.vmin !== '' ? `of ${S.vmin} or more` : `of ${S.vmax} or less`}. ` : '') + `${Math.round(games)} game${games === 1 ? '' : 's'} match the game filters. Every number is recalculated from the box scores of those games. ` +
        (S.mode === 'p100' ? (S.view === 'players' ? 'Per 100 possessions = per 100 team possessions while he is on the court (estimated from his minutes). ' : 'Per 100 possessions of the team. ') : '') +
        'Shooting percentages are ranked only with enough attempts.' + (S.gt === 'x' ? ` Garbage time left out: from the moment a game was decided in the 4th quarter (20+ points with 5 minutes or less left, or 25+ with 8 minutes or less, and never back under 12) — ${D.gtNote || ''}` : '');
      // ranks among those shown
      const rank = new Map();
      for (const c of cols) {
        if (c[3] == null || c[2] === 't') continue;
        const vals = list.filter((x) => !MIN_ATT[c[0]] || MIN_ATT[c[0]](x)).map((x) => [x, value(x, c)]).filter(([, v]) => v != null && Number.isFinite(v));
        if (vals.length < (S.view === 'teams' ? 6 : 10) || new Set(vals.map(([, v]) => v)).size < 4) continue;
        vals.sort((a, b) => (c[3] ? b[1] - a[1] : a[1] - b[1]));
        vals.forEach(([x, v]) => { const r = vals.findIndex(([, w]) => w === v) + 1; rank.set(x.name + c[0], [r, vals.length]); });
      }
      const isHap = (x) => x.team.code === D.hap;
      const crest = (t) => (t.crest ? el('img', { class: 'crest', src: t.crest, alt: '', width: '18', height: '18', loading: 'lazy' }) : null);
      if (S.display === 'boards') {
        const bcols = cols.filter((c) => c[3] != null && c[2] !== 't');
        body.replaceChildren(el('div', { class: 'ld-grid' }, bcols.map((c) => {
          const top = list.filter((x) => !MIN_ATT[c[0]] || MIN_ATT[c[0]](x)).map((x) => [x, value(x, c)]).filter(([, v]) => v != null && Number.isFinite(v)).sort((a, b) => (c[3] ? b[1] - a[1] : a[1] - b[1])).slice(0, 10);
          return el('section', { class: 'ld-card' }, el('h3', { title: c[4] || null }, c[1], c[3] === 0 ? el('small', {}, ' (fewest)') : null),
            el('ol', {}, top.map(([x, v]) => el('li', { class: isHap(x) ? 'hap' : null }, el('span', { class: 'ld-n' }, crest(x.team), ' ', el('a', { href: x.href }, x.name), S.view === 'players' ? el('span', { class: 'muted small' }, ' ' + x.team.tv) : null), el('b', {}, fmt(v, c))))));
        })));
        return;
      }
      const th = (label, key, tip, num, better) => el('th', { scope: 'col', class: num ? 'num' : null, title: tip || null, 'aria-sort': S.sort === key ? (S.dir < 0 ? 'descending' : 'ascending') : null },
        el('button', { type: 'button', onclick: () => { if (S.sort === key) S.dir = -S.dir; else { S.sort = key; S.dir = better === 0 || key === 'name' || key === 'team' ? 1 : -1; if (key === 'name' || key === 'team') S.dir = -1; } draw(); } }, label));
      const head = el('tr', {}, el('th', { scope: 'col', class: 'num' }, '#'), th(S.view === 'players' ? 'Player' : 'Team', 'name'), S.view === 'players' ? th('Team', 'team') : null, cols.map((c) => th(c[1], c[0], c[4], true, c[3])));
      const trs = list.map((x, i) => el('tr', { class: isHap(x) ? 'hap-row' : null }, el('td', { class: 'num muted' }, String(i + 1)),
        el('td', {}, S.view === 'teams' ? crest(x.team) : null, S.view === 'teams' ? ' ' : null, el('a', { href: x.href }, x.name), x.traded ? el('span', { class: 'muted small', title: 'Played for more than one team in these games' }, ' *') : null),
        S.view === 'players' ? el('td', {}, crest(x.team), ' ', x.team.tv) : null,
        cols.map((c) => { const v = value(x, c), rk = rank.get(x.name + c[0]); return el('td', { class: 'num' + (rk ? (rk[0] <= 3 ? ' rk-' + rk[0] : rk[0] > rk[1] - 3 ? ' rk-bot' : '') : '') }, fmt(v, c)); })));
      body.replaceChildren(el('div', { class: 'scroll tm-scroll' }, el('table', { class: 'tm-table pl-table' }, el('thead', {}, head), el('tbody', {}, trs))),
        S.view === 'players' ? el('p', { class: 'muted small' }, '* played for more than one team in these games; the team shown is his latest.') : null);
    }
    function csv() {
      const { list, cols } = current;
      const q = (v) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
      const rows = [[S.view === 'players' ? 'Player' : 'Team', ...(S.view === 'players' ? ['Team'] : []), ...cols.map((c) => c[1])]];
      for (const x of list) rows.push([x.name, ...(S.view === 'players' ? [x.team.tv] : []), ...cols.map((c) => { const v = value(x, c); return typeof v === 'number' ? fmt(v, c).replace('−', '-') : v ?? ''; })]);
      const blob = new Blob(['﻿' + rows.map((r) => r.map(q).join(',')).join('\n')], { type: 'text/csv;charset=utf-8' });
      const a = el('a', { href: URL.createObjectURL(blob), download: `${D.league}-${S.view}-${S.tab}-${S.mode}.csv`.replace(/\s+/g, '-').toLowerCase() });
      document.body.appendChild(a); a.click(); a.remove();
    }
    if (compact) { root.replaceChildren(note, body); draw(); return; }
    root.replaceChildren(
      el('section', { class: 'card tm-controls' },
        el('div', { class: 'tm-row' }, viewBar, dispBar),
        el('h3', { class: 'ld-h' }, 'Which games'), gameF,
        el('h3', { class: 'ld-h' }, 'Which players / options'), playF,
        tabBar, el('div', { class: 'tm-row' }, modeBar, el('div', { class: 'rk-legend' }, el('span', { class: 'rk-1' }, '1st'), el('span', { class: 'rk-2' }, '2nd'), el('span', { class: 'rk-3' }, '3rd'), el('span', { class: 'rk-bot' }, 'bottom 3'))), note),
      body);
    build();
  }).catch((e) => { console.error(e); root.replaceChildren(el('p', { class: 'muted' }, 'Could not load the leaderboards.')); });
  }
  window.HTA_LEADERS = { mount, STATE_KEYS };
  const root0 = document.getElementById('leaders-app');
  if (root0) {
    const qs = new URLSearchParams(location.search), st = {};
    for (const k of STATE_KEYS) if (qs.has(k)) st[k] = k === 'dir' ? Number(qs.get(k)) : qs.get(k);
    mount(root0, { state: Object.keys(st).length ? st : null });
  }
})();
