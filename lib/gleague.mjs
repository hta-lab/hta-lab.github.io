// NBA G League: converts one game from the league's official stats service (stats.gleague.nba.com —
// boxscoretraditionalv2, playbyplayv2 and boxscoresummaryv2, the data behind the G League stats site)
// into the EuroLeague feed shape. Games have four 12-minute quarters; overtime is untimed (first to 7 points),
// so overtime events carry no clock and are spread evenly over the overtime period.
// Source: NBA.com (G League). Use for private, non-commercial purposes, with attribution to NBA.com.

const n = (v) => { const x = Number(v); return Number.isFinite(x) ? x : 0; };
const QUARTER_KEYS = ['FirstQuarter', 'SecondQuarter', 'ThirdQuarter', 'ForthQuarter'];
const STAT = ['Points', 'FieldGoalsMade2', 'FieldGoalsAttempted2', 'FieldGoalsMade3', 'FieldGoalsAttempted3', 'FreeThrowsMade', 'FreeThrowsAttempted', 'OffensiveRebounds', 'DefensiveRebounds', 'TotalRebounds', 'Assistances', 'Steals', 'Turnovers', 'BlocksFavour', 'BlocksAgainst', 'FoulsCommited', 'FoulsReceived', 'Valuation'];
export const pid = (id) => (id ? 'GL' + id : '');
const rows = (j, name) => { const r = (j?.resultSets || []).find((x) => x.name === name) || j?.resultSets?.[0]; return r ? r.rowSet.map((x) => Object.fromEntries(r.headers.map((h, i) => [h, x[i]]))) : []; };
const secsOf = (m) => { const s = String(m || ''); if (!s) return 0; const [a, b] = s.split(':'); return Math.round(parseFloat(a) * 60 + (parseFloat(b) || 0)); };
const mmss = (secs) => `${String(Math.floor(secs / 60)).padStart(2, '0')}:${String(Math.round(secs % 60)).padStart(2, '0')}`;
const desc = (r) => [r.HOMEDESCRIPTION, r.NEUTRALDESCRIPTION, r.VISITORDESCRIPTION].filter(Boolean).join(' | ');

/** box: boxscoretraditionalv2, pbp: playbyplayv2, sum: boxscoresummaryv2 (all as returned by the service). */
export function convertGleague(box, pbp, sum, season, meta = {}, opts = {}) {
  const gs = rows(sum, 'GameSummary')[0] || {};
  const lines = rows(sum, 'LineScore');
  const P = rows(box, 'PlayerStats'), T = rows(box, 'TeamStats');
  if (!P.length || T.length !== 2) throw new Error('no box score');
  const homeId = n(gs.HOME_TEAM_ID) || n(meta.homeId), awayId = n(gs.VISITOR_TEAM_ID) || n(meta.awayId);
  const team = (id) => T.find((t) => n(t.TEAM_ID) === id);
  const H = team(homeId), A = team(awayId);
  if (!H || !A) throw new Error('teams not found');
  const code = (t) => String(t.TEAM_ABBREVIATION || '').toUpperCase();
  const tname = (t) => `${t.TEAM_CITY || ''} ${t.TEAM_NAME || ''}`.trim();
  const codeById = new Map([[homeId, code(H)], [awayId, code(A)]]);
  const plays = rows(pbp, 'PlayByPlay');

  // Events: play-by-play v2 message types -> EuroLeague play types.
  const events = [], ftExtra = new Map(); let lastShotTeam = null, lastShotWasFt = false;
  const teamOf = (r, k) => codeById.get(n(r[`PLAYER${k}_TEAM_ID`])) || '';
  for (let i = 0; i < plays.length; i++) {
    const r = plays[i], t = n(r.EVENTMSGTYPE), per = n(r.PERIOD), d = desc(r);
    const ev = (type, k = 1, extra = {}) => events.push({ per, clock: r.PCTIMESTRING, type, team: k ? teamOf(r, k) : '', id: k ? n(r[`PLAYER${k}_ID`]) : 0, ...extra });
    const teamEv = (type, tid) => events.push({ per, clock: r.PCTIMESTRING, type, team: codeById.get(n(tid)) || '', id: 0 });
    switch (t) {
      case 12: events.push({ per, clock: '', type: 'BP', team: '', id: 0 }); break;
      case 13: events.push({ per, clock: per <= 4 ? '00:00' : '', type: 'EP', team: '', id: 0 }); break;
      case 1: {
        const three = /3PT/.test(d);
        ev(three ? '3FGM' : '2FGM');
        if (n(r.PLAYER2_ID)) ev('AS', 2);
        lastShotTeam = null; break;
      }
      case 2: {
        const three = /3PT/.test(d);
        ev(three ? '3FGA' : '2FGA');
        if (n(r.PLAYER3_ID)) { ev('FV', 3); ev('AG'); }
        lastShotTeam = teamOf(r, 1); lastShotWasFt = false; break;
      }
      case 3: {
        if (/Technical|Flagrant.*Technical/i.test(d) && !n(r.PLAYER1_ID)) break;
        const miss = /MISS/.test(d);
        // G League: one free throw can be worth 2 or 3 points ("Free Throw 2PT"). Shown as that many free throws,
        // so points, FT% and true shooting stay comparable with every other league.
        const worth = Math.max(1, Math.min(3, n((d.match(/Free Throw[^|]*?([123])PT/) || [])[1]) || 1)); // 'Free Throw 2PT', 'Free Throw Clear Path 2PT', 'Free Throw Flagrant 2PT'
        for (let k = 0; k < worth; k++) ev(miss ? 'FTA' : 'FTM');
        if (worth > 1) { const x = ftExtra.get(n(r.PLAYER1_ID)) || { m: 0, a: 0 }; x.a += worth - 1; if (!miss) x.m += worth - 1; ftExtra.set(n(r.PLAYER1_ID), x); }
        const m = d.match(/(\d) of (\d)/);
        const last = !m || m[1] === m[2];
        if (miss) { if (last) { lastShotTeam = teamOf(r, 1); lastShotWasFt = true; } else lastShotTeam = null; } else lastShotTeam = null;
        break;
      }
      case 4: {
        const isTeam = n(r.PERSON1TYPE) === 2 || n(r.PERSON1TYPE) === 3;
        const side = isTeam ? codeById.get(n(r.PLAYER1_ID)) || (n(r.PERSON1TYPE) === 2 ? code(H) : code(A)) : teamOf(r, 1);
        if (!lastShotTeam) break; // dead-ball "rebound" after a missed first free throw, or none to rebound
        const type = side === lastShotTeam ? 'O' : 'D';
        if (isTeam) events.push({ per, clock: r.PCTIMESTRING, type, team: side, id: 0 }); else ev(type);
        lastShotTeam = null; break;
      }
      case 5: {
        const isTeam = n(r.PERSON1TYPE) === 2 || n(r.PERSON1TYPE) === 3 || !n(r.PLAYER1_ID) || n(r.PLAYER1_ID) === homeId || n(r.PLAYER1_ID) === awayId;
        if (isTeam) teamEv('TO', n(r.PLAYER1_ID) || (n(r.PERSON1TYPE) === 2 ? homeId : awayId)); else ev('TO');
        if (n(r.PLAYER2_ID) && /STEAL/i.test(d)) ev('ST', 2);
        break;
      }
      case 6: {
        if (!n(r.PLAYER1_ID) || n(r.PLAYER1_ID) === homeId || n(r.PLAYER1_ID) === awayId) break; // team / bench / coach technicals
        const a = n(r.EVENTMSGACTIONTYPE);
        const type = a === 4 || a === 26 || /Offensive|OFF\.Foul|Charge/i.test(d) ? 'OF' : a === 11 || a === 12 || a === 13 || a === 16 || /T\.FOUL|Technical/i.test(d) ? 'CMT' : a === 14 || a === 15 || /FLAGRANT/i.test(d) ? 'CMU' : 'CM';
        ev(type);
        if (n(r.PLAYER2_ID) && type !== 'CMT') ev('RV', 2);
        break;
      }
      case 8: ev('OUT', 1); ev('IN', 2); break;
      case 9: { const tid = n(r.PLAYER1_ID); if (tid === homeId || tid === awayId) teamEv('TOUT', tid); break; }
      default: break;
    }
  }

  // Substitutions made between free throws: the official +/- counts the free throws for the players who were on
  // the court when the foul was called. By default those substitutions move behind the free throws (opts.subs = 'asis' keeps the feed's order).
  if (opts.subs !== 'asis') {
    for (let i = 0; i < events.length; i++) {
      if (events[i].type !== 'OUT' && events[i].type !== 'IN') continue;
      let j = i; while (j < events.length && (events[j].type === 'OUT' || events[j].type === 'IN') && events[j].per === events[i].per && events[j].clock === events[i].clock) j++;
      let k = j; while (k < events.length && (events[k].type === 'FTM' || events[k].type === 'FTA') && events[k].per === events[i].per && events[k].clock === events[i].clock) k++;
      if (k > j) { const subs = events.splice(i, j - i); events.splice(i + (k - j), 0, ...subs); i = i + (k - j) + subs.length - 1; }
    }
  }

  // Box score (official), with fouls drawn and shots blocked counted from the play-by-play.
  const drawn = new Map(), blocked = new Map();
  for (const e of events) { if (e.type === 'RV') drawn.set(e.id, (drawn.get(e.id) || 0) + 1); if (e.type === 'AG') blocked.set(e.id, (blocked.get(e.id) || 0) + 1); }
  const names = new Map();
  const stats = [H, A].map((t) => {
    // The box score lists each team's starting five first.
    const players = P.filter((r) => n(r.TEAM_ID) === n(t.TEAM_ID)).map((r, idx) => {
      const full = String(r.PLAYER_NAME || '').trim(), sp = full.indexOf(' ');
      const name = sp > 0 ? `${full.slice(sp + 1)}, ${full.slice(0, sp)}` : full; names.set(n(r.PLAYER_ID), name);
      const secs = secsOf(r.MIN), fg3m = n(r.FG3M), fg3a = n(r.FG3A);
      // Extra free-throw points (2- and 3-point free throws): exact from the official points; misses from the play-by-play.
      const xm = Math.max(0, n(r.PTS) - 2 * (n(r.FGM) - fg3m) - 3 * fg3m - n(r.FTM));
      const s = { Points: n(r.PTS), FieldGoalsMade2: n(r.FGM) - fg3m, FieldGoalsAttempted2: n(r.FGA) - fg3a, FieldGoalsMade3: fg3m, FieldGoalsAttempted3: fg3a, FreeThrowsMade: n(r.FTM) + xm, FreeThrowsAttempted: n(r.FTA) + Math.max(xm, ftExtra.get(n(r.PLAYER_ID))?.a || 0),
        OffensiveRebounds: n(r.OREB), DefensiveRebounds: n(r.DREB), TotalRebounds: n(r.REB), Assistances: n(r.AST), Steals: n(r.STL), Turnovers: n(r.TO), BlocksFavour: n(r.BLK),
        BlocksAgainst: blocked.get(n(r.PLAYER_ID)) || 0, FoulsCommited: n(r.PF), FoulsReceived: drawn.get(n(r.PLAYER_ID)) || 0 };
      s.Valuation = s.Points + s.TotalRebounds + s.Assistances + s.Steals + s.BlocksFavour + s.FoulsReceived - ((s.FieldGoalsAttempted2 - s.FieldGoalsMade2) + (s.FieldGoalsAttempted3 - s.FieldGoalsMade3) + (s.FreeThrowsAttempted - s.FreeThrowsMade) + s.Turnovers + s.BlocksAgainst + s.FoulsCommited);
      return { Player_ID: pid(r.PLAYER_ID), Player: name, Team: code(t), Dorsal: String(meta.jersey?.get(n(r.PLAYER_ID)) ?? ''), IsStarter: idx < 5 ? 1 : 0, IsPlaying: 0, Minutes: secs ? mmss(secs) : 'DNP', Plusminus: n(r.PLUS_MINUS), ...s };
    });
    const sum = (k) => players.reduce((a, p) => a + p[k], 0);
    const tmr = Object.fromEntries(STAT.map((k) => [k, 0]));
    Object.assign(tmr, { OffensiveRebounds: Math.max(0, n(t.OREB) - sum('OffensiveRebounds')), DefensiveRebounds: Math.max(0, n(t.DREB) - sum('DefensiveRebounds')), Turnovers: Math.max(0, n(t.TO) - sum('Turnovers')) });
    tmr.TotalRebounds = tmr.OffensiveRebounds + tmr.DefensiveRebounds;
    const totr = Object.fromEntries(STAT.map((k) => [k, sum(k) + tmr[k]]));
    totr.Minutes = mmss(secsOf(t.MIN)).replace(/^(\d+):\d+$/, '$1:00');
    return { Team: tname(t), PlayersStats: players, tmr, totr };
  });

  // Overtime has no clock (first to 7): spread its events evenly over the overtime's real length.
  const otSecs = Math.max(30, Math.round((secsOf(H.MIN) / 5 - 48 * 60))); // per team: total minutes / 5 - 48
  const ots = [...new Set(events.filter((e) => e.per > 4).map((e) => e.per))];
  const otLen = ots.length ? Math.max(30, Math.round(otSecs / ots.length)) : 0;
  for (const per of ots) {
    const evs = events.filter((e) => e.per === per && e.type !== 'BP' && e.type !== 'EP');
    evs.forEach((e, k) => { e.clock = mmss(otLen - Math.round(otLen * (k + 1) / (evs.length + 1))); });
  }

  const ls = (id) => lines.find((l) => n(l.TEAM_ID) === id) || {};
  const cum = (l) => { let c = 0; return [1, 2, 3, 4].map((q) => (c += n(l[`PTS_QTR${q}`]))); };
  const [qa, qb] = [cum(ls(homeId)), cum(ls(awayId))];
  const d = String(gs.GAME_DATE_EST || meta.date || '').slice(0, 10).split('-');
  const header = {
    TeamA: tname(H), TeamB: tname(A), CodeTeamA: code(H), CodeTeamB: code(A), TVCodeA: code(H), TVCodeB: code(A),
    ScoreA: String(n(H.PTS)), ScoreB: String(n(A.PTS)), Date: `${d[2]}/${d[1]}/${d[0]}`, Round: String(meta.round ?? ''), Phase: meta.phase || 'REGULAR SEASON', Live: false, GameTime: '48:00',
    ScoreQuarter1A: String(qa[0]), ScoreQuarter2A: String(qa[1]), ScoreQuarter3A: String(qa[2]), ScoreQuarter4A: String(qa[3]),
    ScoreQuarter1B: String(qb[0]), ScoreQuarter2B: String(qb[1]), ScoreQuarter3B: String(qb[2]), ScoreQuarter4B: String(qb[3])
  };
  // Substitutions between periods are not in the feed: each period's five are worked out from its own events.
  const out = { FirstQuarter: [], SecondQuarter: [], ThirdQuarter: [], ForthQuarter: [], ExtraTime: [], ...(otLen ? { otLen } : {}) };
  let seq = 0;
  for (const e of events) {
    const clk = e.clock ? String(e.clock).replace(/^(\d):/, '0$1:') : '';
    const row = { NUMBEROFPLAY: ++seq, PLAYTYPE: e.type, CODETEAM: e.team, PLAYER_ID: pid(e.id), PLAYER: e.id ? names.get(e.id) || '' : '', MARKERTIME: e.type === 'BP' ? '' : clk };
    (e.per <= 4 ? out[QUARTER_KEYS[e.per - 1]] : out.ExtraTime).push(row);
  }
  return { season, gameCode: Number(gs.GAME_ID || meta.gameId), fetchedAt: new Date().toISOString(), source: 'NBA.com (G League)', header, boxscore: { Stats: stats }, pbp: out };
}

/** Shot chart rows (shotchartdetail) -> our _shots format. NBA coordinates are tenths of a foot; ours are centimetres. */
export function convertShots(j, codeById) {
  return rows(j, 'Shot_Chart_Detail').map((r) => {
    const three = /3PT/.test(r.SHOT_TYPE), made = n(r.SHOT_MADE_FLAG) === 1;
    const min = (n(r.PERIOD) <= 4 ? (n(r.PERIOD) - 1) * 12 + (12 - n(r.MINUTES_REMAINING)) : 48 + 1) ;
    return [codeById.get(n(r.TEAM_ID)) || '', pid(r.PLAYER_ID), (three ? '3FG' : '2FG') + (made ? 'M' : 'A'), Math.round(n(r.LOC_X) * 3.048), Math.round(n(r.LOC_Y) * 3.048), 0, 0, 0, Math.min(41, Math.ceil(min * 40 / 48)), `${n(r.MINUTES_REMAINING)}:${String(n(r.SECONDS_REMAINING)).padStart(2, '0')}`];
  });
}
