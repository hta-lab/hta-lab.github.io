// Türkiye Sigorta Basketbol Süper Ligi (BSL, Turkey): reads the Turkish Basketball Federation's own match service on
// tbf.org.tr (the same JSON the league site shows: header, box score, play-by-play, shot chart) and converts each game
// to the EuroLeague feed shape, so every check and every page of the site works unchanged.
//
// Feed notes (checked on every 2026-27 game):
//  - box score: made shots are "twoPointShots" / "threePointShots" / "freeThrows", attempts "...Attempts";
//    "rivalFoul" = fouls drawn; "blocksReceived" is always 0, so shots blocked are counted from the play-by-play.
//  - play-by-play: Turkish action texts, player by name (no id); overtime is periodType 2, quarterNumber 1, 2, …
//  - shot chart: x, y in % of the full 28 × 15 m court (basket centres at 5.625 % and 94.375 % of the length).
//    It has no 2/3 flag: the shots come in the same order as the field-goal attempts of the play-by-play,
//    which give the type.

const n = (v) => { const x = Number(String(v ?? '').trim()); return Number.isFinite(x) ? x : 0; };
const QUARTER_KEYS = ['FirstQuarter', 'SecondQuarter', 'ThirdQuarter', 'ForthQuarter'];
const STAT = ['Points', 'FieldGoalsMade2', 'FieldGoalsAttempted2', 'FieldGoalsMade3', 'FieldGoalsAttempted3', 'FreeThrowsMade', 'FreeThrowsAttempted', 'OffensiveRebounds', 'DefensiveRebounds', 'TotalRebounds', 'Assistances', 'Steals', 'Turnovers', 'BlocksFavour', 'BlocksAgainst', 'FoulsCommited', 'FoulsReceived', 'Valuation'];
const TR = { Ç: 'C', Ğ: 'G', İ: 'I', I: 'I', Ö: 'O', Ş: 'S', Ü: 'U', ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u' };

/** Turkish letters -> plain Latin ("KÖR" -> "KOR"), for team codes. */
export const ascii = (s) => String(s ?? '').replace(/[ÇĞİIÖŞÜçğıöşü]/g, (c) => TR[c] || c);

/** "FENERBAHÇE TARFİN" -> "Fenerbahçe Tarfin" (Turkish casing; words without vowels, like "MCT", stay upper case). */
const FOREIGN = { TECHNIC: 'Technic' }; // sponsor words that are not Turkish (Turkish casing would give "Technıc")
export function teamName(s) {
  return String(s ?? '').trim().split(/\s+/).map((w) => FOREIGN[w] || (/[AEIİOÖUÜaeıioöuü]/.test(w) ? w.charAt(0).toLocaleUpperCase('tr') + w.slice(1).toLocaleLowerCase('tr') : w)).join(' ');
}

/** "Keye Van der Vuurst" -> "Van der Vuurst, Keye"; "Mike Davis Jr." -> "Davis Jr., Mike"; "Ömer Can İlyasoğlu" -> "İlyasoğlu, Ömer Can". */
export function playerName(full) {
  const w = String(full ?? '').trim().split(/\s+/).filter(Boolean);
  if (w.length < 2) return w.join(' ');
  let i = w.length - 1;
  if (i > 1 && /^(jr\.?|sr\.?|ii|iii|iv|v)$/i.test(w[i])) i--;
  while (i > 1 && /^(van|von|der|den|de|da|di|del|la|le|el)$/i.test(w[i - 1])) i--;
  return `${w.slice(i).join(' ')}, ${w.slice(0, i).join(' ')}`;
}

/** One play-by-play action text -> EuroLeague play type (null = not used: jump balls, coach challenges, dead-ball rebounds). */
export function tbfPlayType(action) {
  const s = String(action ?? '').trim();
  let m = s.match(/^([23]) Sayı .*\b(Başarılı|Başarısız)$/);
  if (m) return `${m[1]}FG${m[2] === 'Başarılı' ? 'M' : 'A'}`;
  m = s.match(/^Serbest Atış \d+\/\d+ (Başarılı|Başarısız)$/);
  if (m) return m[1] === 'Başarılı' ? 'FTM' : 'FTA';
  if (/^Top Kaybı/.test(s)) return 'TO';
  const T = {
    'Hücum Ribaundu': 'O', 'Takım Hücum Ribaundu': 'O', 'Savunma Ribaundu': 'D', 'Takım Savunma Ribaundu': 'D',
    Asist: 'AS', 'Top Çalma': 'ST', Blok: 'FV', 'Faul Yapılan': 'RV',
    'Kişisel Faul': 'CM', Faul: 'CM', 'Atış Halinde Faul': 'CM', 'Hücum Faul': 'OF',
    'Teknik Faul': 'CMT', 'Benç Teknik Faul': 'CMT', 'Koç Teknik Faul': 'CMT', 'Diskalifiye Faul': 'CMD', 'Koç Diskalifiye': 'CMD',
    'Değişiklik Giren': 'IN', 'Değişiklik Çıkan': 'OUT', Mola: 'TOUT',
    'Çeyrek Başladı': 'BP', 'Uzatma Başladı': 'BP', 'Çeyrek Sonu': 'EP', 'Uzatma Sonu': 'EP',
  };
  if (T[s]) return T[s];
  if (/Sportmenlik/i.test(s)) return 'CMU';
  if (/Diskalifiye/i.test(s)) return 'CMD';
  if (/Teknik/i.test(s)) return 'CMT';
  if (/Faul$/.test(s)) return 'CM';
  return null;
}

/** Shot-chart point (% of the full court) -> centimetres from the centre of the basket: x across the court, y towards half court. */
export function shotXY(px, py) {
  const left = n(px) < 50;
  const along = (left ? n(px) : 100 - n(px)) * 28 - 157.5; // 28 m court; basket centre 1.575 m from the baseline
  const across = (left ? 50 - n(py) : n(py) - 50) * 15; // 15 m wide; rotated for the right basket so both halves agree
  return [Math.round(across), Math.round(along)];
}

const mmss = (t) => { const m = String(t ?? '').match(/^(\d+):(\d{2})/); return m ? `${m[1].padStart(2, '0')}:${m[2]}` : ''; };
const secsOf = (t) => { const m = String(t ?? '').match(/^(\d+):(\d{2})/); return m ? +m[1] * 60 + +m[2] : 0; };
const isOT = (e) => n(e.periodType) === 2;
const periodOf = (e) => (isOT(e) ? 4 + Math.max(1, n(e.quarterNumber)) : Math.min(4, Math.max(1, n(e.quarterNumber))));

/**
 * src: { header, stats, flow, shots } = the .data of mac-header, mac-istatistik, game-flow (.events) and shot-chart (.shotInfos).
 * meta: { gameId, round, utc, home: {code, name}, away: {code, name} }.
 * Returns { raw, shots } — raw like the EuroLeague feed; shots = rows for data/raw/<dir>/_shots (or [] if they cannot be matched).
 */
export function convertTbf(src, meta, season) {
  const H = src.header || {}, S = src.stats || {}, events = Array.isArray(src.flow) ? src.flow : [], shotInfos = Array.isArray(src.shots) ? src.shots : [];
  const sides = { A: meta.home, B: meta.away };
  const lists = { A: [...(S.homeTopFive || []).map((p) => [p, 1]), ...(S.homeBenchPlayers || []).map((p) => [p, 0])], B: [...(S.awayTopFive || []).map((p) => [p, 1]), ...(S.awayBenchPlayers || []).map((p) => [p, 0])] };
  if (!lists.A.length || !lists.B.length || !S.homeTeamTotal || !S.awayTeamTotal) throw new Error('box score missing');

  // Names in the play-by-play and the shot chart -> box-score player id (per side); the shirt number is the fallback.
  const idByName = { A: new Map(), B: new Map() }, idByShirt = { A: new Map(), B: new Map() }, nameById = new Map();
  for (const w of ['A', 'B']) for (const [p] of lists[w]) {
    const id = 'TR' + n(p.playerId);
    idByName[w].set(String(p.playerName || '').trim().toLocaleLowerCase('tr'), id); nameById.set(id, playerName(p.playerName));
    if (String(p.jerseyNumber ?? '') !== '') idByShirt[w].set(String(p.jerseyNumber), id);
  }
  const who = (w, name, shirt) => idByName[w]?.get(String(name || '').trim().toLocaleLowerCase('tr')) || (name && shirt != null && String(shirt) !== '' ? idByShirt[w]?.get(String(shirt)) || '' : '');
  const sideOf = (e) => (e.isHome === true ? 'A' : e.isHome === false ? 'B' : '');

  // Play-by-play in feed order.
  const plays = [];
  for (const e of events) {
    const type = tbfPlayType(e.action); if (!type) continue;
    const w = sideOf(e), pid = w ? who(w, e.playerName, e.jerseyNumber) : '';
    plays.push({ type, w, pid, per: periodOf(e), clock: mmss(e.time), score: String(e.score || '') });
  }
  // Shots blocked: each block is credited against the last missed field goal of the other team at the same moment.
  const blocked = new Map(), agAfter = new Map();
  plays.forEach((p, i) => {
    if (p.type !== 'FV' || !p.w) return;
    for (let j = i - 1; j >= 0 && j >= i - 6; j--) {
      const q = plays[j];
      if (/^[23]FGA$/.test(q.type) && q.w && q.w !== p.w && q.per === p.per && q.clock === p.clock && !agAfter.has(j)) {
        if (q.pid) blocked.set(q.pid, (blocked.get(q.pid) || 0) + 1);
        agAfter.set(j, { type: 'AG', w: q.w, pid: q.pid, per: q.per, clock: q.clock, score: q.score });
        break;
      }
    }
  });
  if (agAfter.size) { const all = []; plays.forEach((p, i) => { all.push(p); if (agAfter.has(i)) all.push(agAfter.get(i)); }); plays.splice(0, plays.length, ...all); }

  const stats = ['A', 'B'].map((w) => {
    const team = sides[w], ts = w === 'A' ? S.homeTeamStats || {} : S.awayTeamStats || {}, tot = w === 'A' ? S.homeTeamTotal : S.awayTeamTotal;
    const players = lists[w].map(([p, starter]) => {
      const id = 'TR' + n(p.playerId), min = mmss(p.minutesPlayed), played = secsOf(p.minutesPlayed) > 0;
      const line = { Points: n(p.points), FieldGoalsMade2: n(p.twoPointShots), FieldGoalsAttempted2: n(p.twoPointShotAttempts), FieldGoalsMade3: n(p.threePointShots), FieldGoalsAttempted3: n(p.threePointShotAttempts),
        FreeThrowsMade: n(p.freeThrows), FreeThrowsAttempted: n(p.freeThrowAttempts), OffensiveRebounds: n(p.offensiveRebounds), DefensiveRebounds: n(p.defensiveRebounds), TotalRebounds: n(p.totalRebounds),
        Assistances: n(p.assists), Steals: n(p.steals), Turnovers: n(p.turnovers), BlocksFavour: n(p.blocks), BlocksAgainst: n(p.blocksReceived) || blocked.get(id) || 0, FoulsCommited: n(p.fouls), FoulsReceived: n(p.rivalFoul), Valuation: n(p.efficiency) };
      return { Player_ID: id, Player: nameById.get(id), Team: team.code, Dorsal: String(p.jerseyNumber ?? ''), IsStarter: starter, IsPlaying: 0, Minutes: played ? min : 'DNP', Plusminus: played ? n(p.plusMinus) : 0, ...(played ? line : Object.fromEntries(STAT.map((s) => [s, 0]))) };
    });
    const tmr = Object.fromEntries(STAT.map((s) => [s, 0]));
    tmr.OffensiveRebounds = n(ts.offensiveRebounds); tmr.DefensiveRebounds = n(ts.defensiveRebounds); tmr.TotalRebounds = n(ts.totalRebounds) || tmr.OffensiveRebounds + tmr.DefensiveRebounds; tmr.Turnovers = n(ts.turnovers); tmr.FoulsCommited = n(ts.fouls);
    const totr = { Points: n(tot.points), FieldGoalsMade2: n(tot.twoPointShots), FieldGoalsAttempted2: n(tot.twoPointShotAttempts), FieldGoalsMade3: n(tot.threePointShots), FieldGoalsAttempted3: n(tot.threePointShotAttempts),
      FreeThrowsMade: n(tot.freeThrows), FreeThrowsAttempted: n(tot.freeThrowAttempts), OffensiveRebounds: n(tot.offensiveRebounds), DefensiveRebounds: n(tot.defensiveRebounds), TotalRebounds: n(tot.totalRebounds),
      Assistances: n(tot.assists), Steals: n(tot.steals), Turnovers: n(tot.turnovers), BlocksFavour: n(tot.blocks), BlocksAgainst: players.reduce((a, p) => a + p.BlocksAgainst, 0), FoulsCommited: n(tot.fouls), FoulsReceived: n(tot.rivalFoul), Valuation: n(tot.efficiency) };
    totr.Minutes = mmss(tot.minutesPlayed) || '200:00';
    return { Team: team.name, PlayersStats: players, tmr, totr };
  });

  // Play-by-play in the EuroLeague shape; running score at the end of each quarter for the header.
  const out = { FirstQuarter: [], SecondQuarter: [], ThirdQuarter: [], ForthQuarter: [], ExtraTime: [] };
  const endScore = {};
  let seq = 0;
  for (const p of plays) {
    const key = p.per <= 4 ? QUARTER_KEYS[p.per - 1] : 'ExtraTime';
    out[key].push({ NUMBEROFPLAY: ++seq, PLAYTYPE: p.type, CODETEAM: p.w ? sides[p.w].code : '', PLAYER_ID: p.pid, PLAYER: p.pid ? nameById.get(p.pid) || '' : '', MARKERTIME: p.type === 'BP' ? '' : p.clock });
    const sc = p.score.match(/^(\d+)-(\d+)$/); if (sc) endScore[p.per] = [n(sc[1]), n(sc[2])];
  }
  const q = [1, 2, 3, 4].map((k) => endScore[k] || null);
  for (let k = 1; k < 4; k++) if (!q[k]) q[k] = q[k - 1];
  if (!out.ExtraTime.length) q[3] = [stats[0].totr.Points, stats[1].totr.Points]; // no overtime: the 4th quarter ends on the official final score
  const d = String(meta.utc || '').slice(0, 10).split('-');
  const coach = (c) => (c ? playerName(String(c).toLocaleLowerCase('tr').replace(/(^|\s)\S/g, (x) => x.toLocaleUpperCase('tr'))) : '');
  const header = {
    TeamA: sides.A.name, TeamB: sides.B.name, CodeTeamA: sides.A.code, CodeTeamB: sides.B.code, TVCodeA: sides.A.code, TVCodeB: sides.B.code,
    ScoreA: String(stats[0].totr.Points), ScoreB: String(stats[1].totr.Points), Date: `${d[2]}/${d[1]}/${d[0]}`, Round: String(meta.round ?? ''), Phase: 'REGULAR SEASON', Live: false, GameTime: '40:00',
    Stadium: H.location || '', CoachA: coach(H.homeTeam?.coachName), CoachB: coach(H.awayTeam?.coachName),
    ScoreQuarter1A: String(q[0]?.[0] ?? 0), ScoreQuarter2A: String(q[1]?.[0] ?? 0), ScoreQuarter3A: String(q[2]?.[0] ?? 0), ScoreQuarter4A: String(q[3]?.[0] ?? 0),
    ScoreQuarter1B: String(q[0]?.[1] ?? 0), ScoreQuarter2B: String(q[1]?.[1] ?? 0), ScoreQuarter3B: String(q[2]?.[1] ?? 0), ScoreQuarter4B: String(q[3]?.[1] ?? 0),
  };
  const raw = { season, gameCode: Number(meta.gameId), fetchedAt: new Date().toISOString(), source: 'tbf.org.tr', header, boxscore: { Stats: stats }, pbp: seq ? out : null };
  return { raw, shots: matchShots(shotInfos, plays, sides, who) };
}

/** Shot-chart points + play-by-play field goals (same order) -> rows for _shots: [team, player, type, x, y, 0, 0, 0, minute, clock]. */
function matchShots(shotInfos, plays, sides, who) {
  const fg = plays.filter((p) => /^[23]FG[AM]$/.test(p.type));
  if (!shotInfos.length || shotInfos.length !== fg.length) return [];
  const rows = [];
  for (let i = 0; i < fg.length; i++) {
    const s = shotInfos[i], p = fg[i], w = s.isHome === true ? 'A' : s.isHome === false ? 'B' : '';
    const made = s.isSucceed === true;
    if (w !== p.w || who(w, s.playerName) !== p.pid || made !== p.type.endsWith('M')) return []; // out of step: leave the game without shots
    const [x, y] = shotXY(s.x, s.y);
    const [mm, ss] = p.clock.split(':').map(Number);
    const minute = p.per <= 4 ? Math.min(40, (p.per - 1) * 10 + Math.floor(10 - (mm + ss / 60)) + 1) : 41;
    rows.push([sides[w].code, p.pid, p.type, x, y, 0, 0, 0, minute, p.clock]);
  }
  return rows;
}

/** Game ID list entry (get-all-matches-for-filter) -> calendar row. Times are Istanbul time (UTC+3, no daylight saving). */
export function calendarRow(m, codeById) {
  const local = String(m.matchDate || '');
  const utc = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(local) ? new Date(Date.parse(local.slice(0, 16) + ':00Z') - 3 * 3600e3).toISOString() : null;
  const hs = m.homeTeam?.score, as = m.awayTeam?.score;
  const played = n(m.matchStatusId) === 1 && String(hs ?? '') !== '' && String(as ?? '') !== '' && (n(hs) > 0 || n(as) > 0);
  const t = (x) => ({ code: codeById.get(n(x?.id)) || ascii(x?.name).replace(/[^A-Z]/gi, '').slice(0, 3).toUpperCase(), name: teamName(x?.name) });
  const round = n(String(m.week || '').match(/\d+/)?.[0]);
  return { id: n(m.matchId), round, label: round ? `Round ${round}` : String(m.week || ''), utc, played, home: t(m.homeTeam), away: t(m.awayTeam), venue: m.salonAdi || '' };
}
