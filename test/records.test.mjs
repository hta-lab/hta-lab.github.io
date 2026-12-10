import test from 'node:test';
import assert from 'node:assert/strict';
import { rankOf, longestStreak, teamNotes, playerNotes } from '../lib/records.mjs';

const tot = (o = {}) => ({ fgm2: 20, fga2: 40, fgm3: 8, fga3: 25, ftm: 10, fta: 14, oreb: 8, dreb: 24, ast: 18, stl: 6, blk: 3, tov: 12, pir: 80, ...o });
const pl = (id, o = {}) => ({ id, name: id, min: 25, pts: 10, reb: 4, oreb: 1, ast: 2, stl: 1, blk: 0, fgm3: 1, ftm: 2, pir: 10, pm: 0, tov: 2, ...o });
const game = (i, hs, as, ht = {}, hp = []) => ({ gameCode: i, date: `2026-10-${String(i).padStart(2, '0')}`, home: { code: 'HTA', score: hs, totals: tot(ht), players: hp }, away: { code: 'OPP', score: as, totals: tot(), players: [] } });

test('rankOf: 1 = best, ties share the better rank', () => {
  assert.equal(rankOf(10, [5, 10, 12]), 2);
  assert.equal(rankOf(10, [10, 10, 3]), 1);
  assert.equal(rankOf(3, [5, 10, 3], -1), 1);
});

test('longestStreak', () => {
  const s = longestStreak([1, 1, 0, 1, 1, 1, 0], (x) => x === 1);
  assert.equal(s.n, 3);
});

test('teamNotes flags a season-best and a season-worst number', () => {
  const gs = [game(1, 80, 70), game(2, 82, 75), game(3, 79, 77), game(4, 95, 60, { fgm3: 15 })];
  const n = teamNotes(gs[3], 'HTA', gs);
  assert.ok(n.some((x) => x.good && /points scored 95/.test(x.text)));
  assert.ok(n.some((x) => x.good && /3-pointers made 15/.test(x.text)));
});

test('playerNotes: season high and team high', () => {
  const gs = [1, 2, 3].map((i) => game(i, 80, 70, {}, [pl('A', { pts: 10 }), pl('B', { pts: 8 })]));
  gs.push(game(4, 90, 70, {}, [pl('A', { pts: 31 }), pl('B', { pts: 8 })]));
  const n = playerNotes(gs[3], 'HTA', gs);
  const a = n.find((x) => x.id === 'A' && /points 31/.test(x.text));
  assert.ok(a && /league season high/.test(a.text) && /his season high/.test(a.text));
});
