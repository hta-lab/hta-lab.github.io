import { test } from 'node:test';
import assert from 'node:assert/strict';
import { convertTbf, tbfPlayType, playerName, teamName, ascii, shotXY, calendarRow } from '../lib/tbf.mjs';
import { parseGame } from '../lib/parse.mjs';
import { validateGame } from '../lib/validate.mjs';

test('Turkish play-by-play texts map to EuroLeague play types', () => {
  assert.equal(tbfPlayType('3 Sayı Sıçrayarak Atış Başarılı'), '3FGM');
  assert.equal(tbfPlayType('2 Sayı Top Sürerek Turnike Başarısız'), '2FGA');
  assert.equal(tbfPlayType('Serbest Atış 2/3 Başarılı'), 'FTM');
  assert.equal(tbfPlayType('Serbest Atış 1/1 Başarısız'), 'FTA');
  assert.equal(tbfPlayType('Top Kaybı - 24 Saniye'), 'TO');
  assert.equal(tbfPlayType('Takım Savunma Ribaundu'), 'D');
  assert.equal(tbfPlayType('Hücum Faul'), 'OF');
  assert.equal(tbfPlayType('Koç Teknik Faul'), 'CMT');
  assert.equal(tbfPlayType('Uzatma Başladı'), 'BP');
  assert.equal(tbfPlayType('Ribaund'), null); // dead-ball rebound: not counted in the box score
  assert.equal(tbfPlayType('Head Coach Challenge'), null);
});

test('names: players "LAST, First", teams in Turkish casing, codes in plain letters', () => {
  assert.equal(playerName('Keye Van der Vuurst'), 'Van der Vuurst, Keye');
  assert.equal(playerName('Mike Davis Jr.'), 'Davis Jr., Mike');
  assert.equal(playerName('Ömer Can İlyasoğlu'), 'İlyasoğlu, Ömer Can');
  assert.equal(teamName('FENERBAHÇE TARFİN'), 'Fenerbahçe Tarfin');
  assert.equal(teamName('KARŞIYAKA'), 'Karşıyaka');
  assert.equal(teamName('GALATASARAY MCT TECHNIC'), 'Galatasaray MCT Technic');
  assert.equal(ascii('KÖR'), 'KOR');
});

test('shot chart: % of the court -> cm from the basket, both halves the same way round', () => {
  assert.deepEqual(shotXY(5.625, 50), [0, 0]);
  assert.deepEqual(shotXY(94.375, 50), [0, 0]);
  assert.deepEqual(shotXY(30, 50), [0, 683]); // 6.83 m out: a three
  assert.deepEqual(shotXY(20, 40), shotXY(80, 60)); // the same spot on the other half
});

test('calendar: Istanbul time to UTC, played flag, round', () => {
  const codes = new Map([[1, 'FBT'], [2, 'EFS']]);
  const r = calendarRow({ matchId: 9, matchDate: '2026-12-06T13:00:00', week: '10. Hafta', matchStatusId: 1, homeTeam: { id: 1, name: 'FENERBAHÇE TARFİN', score: '105' }, awayTeam: { id: 2, name: 'ANADOLU EFES', score: '74' }, salonAdi: 'Ülker' }, codes);
  assert.equal(r.utc, '2026-12-06T10:00:00.000Z');
  assert.equal(r.round, 10);
  assert.equal(r.played, true);
  assert.equal(r.home.code, 'FBT');
  assert.equal(r.home.name, 'Fenerbahçe Tarfin');
});

// Tiny game: five players a side, every player 40 minutes.
function game() {
  const P = (id, name, shirt, o = {}) => ({ minutesPlayed: '40:00', points: 0, twoPointShots: 0, twoPointShotAttempts: 0, threePointShots: 0, threePointShotAttempts: 0, freeThrows: 0, freeThrowAttempts: 0,
    offensiveRebounds: 0, defensiveRebounds: 0, totalRebounds: 0, assists: 0, blocks: 0, blocksReceived: 0, steals: 0, turnovers: 0, fouls: 0, rivalFoul: 0, plusMinus: '0', efficiency: 0, playerId: id, playerName: name, jerseyNumber: String(shirt), ...o });
  const home = [P(1, 'Ali Veli', 1, { points: 2, twoPointShots: 1, twoPointShotAttempts: 1, efficiency: 2, plusMinus: '1' }), P(2, 'Can Kaya', 2, { assists: 1, efficiency: 1, plusMinus: '1' }), P(3, 'Ege Su', 3, { plusMinus: '1' }), P(4, 'Efe Ay', 4, { plusMinus: '1', blocks: 1, efficiency: 1 }), P(5, 'Ata Er', 5, { plusMinus: '1' })];
  const away = [P(11, 'John Smith Jr.', 10, { points: 1, freeThrows: 1, freeThrowAttempts: 1, threePointShotAttempts: 1, defensiveRebounds: 1, totalRebounds: 1, plusMinus: '-1' }), P(12, 'Bob Lee', 11, { plusMinus: '-1' }), P(13, 'Tom Ray', 12, { plusMinus: '-1' }), P(14, 'Sam Fox', 13, { plusMinus: '-1' }), P(15, 'Jim Day', 14, { plusMinus: '-1' })];
  const sum = (L) => { const t = { minutesPlayed: '200:00' }; for (const k of Object.keys(L[0])) if (typeof L[0][k] === 'number' && k !== 'playerId') t[k] = L.reduce((a, p) => a + p[k], 0); return t; };
  const stats = { homeTopFive: home, homeBenchPlayers: [], awayTopFive: away, awayBenchPlayers: [], homeTeamTotal: sum(home), awayTeamTotal: sum(away), homeTeamStats: {}, awayTeamStats: {} };
  const E = (q, time, score, isHome, playerName, action, jerseyNumber = '') => ({ quarterNumber: q, periodType: 1, time, score, isHome, playerName, jerseyNumber, action });
  const flow = [E(1, '10:00', '0-0', null, '', 'Çeyrek Başladı'),
    E(1, '09:30', '2-0', true, 'Ali Veli', '2 Sayı Turnike Başarılı', '1'), E(1, '09:30', '2-0', true, 'Can Kaya', 'Asist', '2'),
    E(1, '09:00', '2-0', false, 'John Smith Jr.', '3 Sayı Sıçrayarak Atış Başarısız', '10'), E(1, '09:00', '2-0', true, 'Efe Ay', 'Blok', '4'),
    E(1, '08:58', '2-0', false, 'John Smith Jr.', 'Savunma Ribaundu', '10'), E(1, '08:50', '2-1', false, 'J. Smith', 'Serbest Atış 1/1 Başarılı', '10'),
    E(1, '00:00', '2-1', null, '', 'Çeyrek Sonu')];
  for (const q of [2, 3, 4]) flow.push(E(q, '10:00', '2-1', null, '', 'Çeyrek Başladı'), E(q, '00:00', '2-1', null, '', 'Çeyrek Sonu'));
  const shots = [{ x: 92, y: 50, period: 1, periodType: 1, isSucceed: true, isHome: true, playerName: 'Ali Veli' }, { x: 30, y: 50, period: 1, periodType: 1, isSucceed: false, isHome: false, playerName: 'John Smith Jr.' }];
  return { header: { location: 'Ülker', homeTeam: { coachName: 'UFUK SARICA' }, awayTeam: { coachName: 'JOHN DOE' } }, stats, flow, shots };
}

test('a converted game passes the site checks; block, shirt-number fallback and shots', () => {
  const meta = { gameId: 7, round: 1, utc: '2026-10-01T16:00:00.000Z', home: { code: 'AAA', name: 'Home' }, away: { code: 'BBB', name: 'Away' } };
  const { raw, shots } = convertTbf(game(), meta, 'BSL2026');
  const g = parseGame(raw);
  assert.deepEqual(validateGame(g), []);
  assert.equal(raw.header.ScoreQuarter4A, '2');
  assert.equal(raw.header.CoachA, 'Sarıca, Ufuk');
  const plays = raw.pbp.FirstQuarter;
  // the block is credited against the missed three, right after it
  const i = plays.findIndex((p) => p.PLAYTYPE === '3FGA');
  assert.equal(plays[i + 1].PLAYTYPE, 'AG');
  assert.equal(plays[i + 1].PLAYER_ID, 'TR11');
  assert.equal(raw.boxscore.Stats[1].PlayersStats[0].BlocksAgainst, 1);
  // "J. Smith" is not a box-score name: found by his shirt number
  assert.equal(plays.find((p) => p.PLAYTYPE === 'FTM').PLAYER_ID, 'TR11');
  // shots matched to the play-by-play: type from the play-by-play, position from the chart
  assert.equal(shots.length, 2);
  assert.deepEqual(shots[0].slice(0, 5), ['AAA', 'TR1', '2FGM', 0, 67]);
  assert.deepEqual(shots[1].slice(0, 5), ['BBB', 'TR11', '3FGA', 0, 683]);
});
