// HTA LAB live: reads the official EuroLeague live feed straight from the browser every 15 seconds.
import { parseGame } from './lib/parse.mjs';
import { playLog, flowStats, connections, LABEL } from './lib/game.mjs';
import { buildStints } from './lib/pbp.mjs';
import { zoneOf, groupOf, ZONES } from './lib/zones.mjs';
import { convertGame } from './lib/livestats.mjs';
const CFG0 = JSON.parse(document.getElementById('live-config').textContent);
const US = CFG0.us || '';
const VIEW = new URLSearchParams(location.search).get('view') || (US ? 'us' : '');
// quarter range for the period report: ?view=half&q=1-2 (halftime), 3-4 (second half), all (post-game), 3 (one quarter)
const QR = (() => { const q = new URLSearchParams(location.search).get('q') || '1-2'; if (q === 'all') return { from: 1, to: 99, k: 'all' }; const m = q.match(/^(\d)(?:-(\d))?$/); const from = m ? +m[1] : 1, to = m ? +(m[2] || m[1]) : 2; return { from, to: to >= 5 ? 99 : to, k: q }; })();
const QLABEL = (r) => (r.k === 'all' ? 'whole game' : r.from === 1 && r.to === 2 ? 'first half' : r.from === 3 && r.to === 4 ? 'second half' : r.from === r.to ? (r.from <= 4 ? 'Q' + r.from : 'overtime') : `Q${r.from}–Q${r.to}`);
const LIVEPAGE = () => (CFG0.lg === 'il' ? 'hapoel-live.html' : 'live.html');

const CFG = CFG0;
const API = 'https://live.euroleague.net/api/';
const host = document.getElementById('live-app');
const el = (tag, attrs, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v; else if (k === 'html') e.innerHTML = v; else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else e.setAttribute(k, v);
  }
  e.append(...kids.flat(Infinity).filter((k) => k != null && k !== false));
  return e;
};
const svg = (tag, attrs, ...kids) => { const e = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const [k, v] of Object.entries(attrs || {})) e.setAttribute(k, v); e.append(...kids.flat(Infinity).filter(Boolean)); return e; };
const f1 = (v) => (v == null || !Number.isFinite(v) ? '–' : v.toFixed(1));
const t = (v) => (typeof v === 'string' ? v.trim() : v);
// Winner League: the league's own LiveStats file on basket.co.il (box score + play-by-play), converted to the EuroLeague shape.
const IL = CFG0.lg === 'il', IBBA = 'https://basket.co.il';
const ilCache = new Map();
const ibbaJson = async (url) => { const r = await fetch(url, { cache: 'no-store' }); if (r.status === 404) return null; if (!r.ok) throw new Error('basket.co.il ' + r.status); const j = JSON.parse((await r.text()).replace(/^\uFEFF/, '')); return Array.isArray(j) || !j || typeof j !== 'object' ? j : (j.d ?? j); };
async function ilExt(x) {
  const ov = new URLSearchParams(location.search).get('ext'); if (ov && /^\d+$/.test(ov)) return ov; // ?ext=466 — the id in basket.co.il/livestats/game.html?game_id=…
  if (x.ext) return x.ext;
  const all = await ibbaJson(`${IBBA}/ws/ws.asmx/Games?league_id=0&team_uid=0&cYear=${CFG0.year}&board_id=0&board_round=0&team_id=0&game_id=${x.c}`);
  const L = Array.isArray(all) ? all : (Object.values(all || {}).find(Array.isArray) || []);
  const g = L.find((y) => String(y.game_id) === String(x.c));
  if (g?.ExternalID) x.ext = g.ExternalID;
  return x.ext || null;
}
// The league's LiveStats data comes from its stats provider (Segev); basket.co.il serves a cached copy that browsers on
// other sites are not allowed to read (CORS). So the page reads the provider's feed first — the same feed basket.co.il's own
// live viewer uses — and falls back to the basket.co.il copy.
const SEGEV = 'https://stats.segevstats.com/realtimestat_heb/api/';
const segevJson = async (method, ext) => { const r = await fetch(`${SEGEV}?method=${method}&game_id=${encodeURIComponent(ext)}`, { cache: 'no-store' }); if (!r.ok) throw new Error('league stats feed ' + r.status); const j = JSON.parse((await r.text()).replace(/^\uFEFF/, '')); if (j && j.error) throw new Error('league stats feed: ' + (j.error.message || 'error')); return j && j.result !== undefined ? j.result : j; };
async function ilLiveFile(ext) {
  try {
    const [gi, bs, ac] = await Promise.all([segevJson('getGameInfo', ext), segevJson('getBoxScore', ext), segevJson('getActions', ext)]);
    const ls = { gameInfo: gi?.gameInfo || gi, boxscore: bs?.boxscore || bs, actions: { actions: (Array.isArray(ac?.actions) ? ac.actions : Array.isArray(ac) ? ac : []) } };
    if (ls.boxscore?.homeTeam) return ls;
  } catch (e) { console.warn('league stats feed:', e.message); }
  return ibbaJson(`${IBBA}/livestats/data/game-${ext}.json?w=${Date.now()}`); // the league CDN serves a stale copy without a cache-buster
}
async function ilGame(code) {
  const c = ilCache.get(code); if (c && Date.now() - c.at < 8000) return c.raw;
  const x = CFG.schedule.find((y) => Number(y.c) === Number(code)); if (!x) throw new Error('game not in schedule');
  const ext = await ilExt(x); if (!ext) return null;
  const ls = await ilLiveFile(ext);
  if (!ls?.boxscore?.homeTeam) return null;
  const d = x.utc ? new Date(x.utc) : null;
  const raw = convertGame(ls, { gameId: Number(code), date: d ? d.toLocaleDateString('en-GB') : '', round: x.r, home: { code: x.h.code, name: x.h.name }, away: { code: x.a.code, name: x.a.name } }, CFG.season);
  const acts = ls.actions?.actions || [], last = acts[acts.length - 1];
  raw.header.Live = acts.length > 0 && !ls.gameInfo?.gameFinished;
  raw.header.Quarter = String(last ? Number(last.quarter) || 1 : 0);
  raw.header.RemainingPartialTime = last?.quarterTime || '';
  if (!acts.length && !ls.gameInfo?.gameFinished) { raw.header.ScoreA = '0'; raw.header.ScoreB = '0'; }
  ilCache.set(code, { at: Date.now(), raw });
  return raw;
}
const get = async (what, code) => {
  if (IL) { const raw = await ilGame(code); if (!raw) return what === 'Header' ? null : null; return what === 'Header' ? raw.header : what === 'Boxscore' ? raw.boxscore : what === 'PlaybyPlay' ? raw.pbp : null; }
  const r = await fetch(`${API}${what}?gamecode=${code}&seasoncode=${CFG.season}`, { cache: 'no-store' });
  if (!r.ok) throw new Error(`${what} ${r.status}`);
  const txt = await r.text();
  return txt.trim() ? JSON.parse(txt) : null;
};
const crest = (code, size = 28) => (CFG.crests[code] ? el('img', { src: CFG.crests[code], alt: '', width: String(size), height: String(size), class: 'lv-crest' }) : null);
const titleCase = (s) => String(s || '').toLowerCase().replace(/\b([a-zà-ÿ])/g, (m) => m.toUpperCase()).replace(/\b(Bc|Fc|Kk|Ldlc|Asvel|Aktor|Ea7|Paok|Aek)\b/g, (m) => m.toUpperCase());
const status = (h) => {
  if (!h || !t(h.TeamA)) return 'none';
  if (h.Live === true || h.Live === 'true') return 'live';
  return (Number(h.ScoreA) || 0) + (Number(h.ScoreB) || 0) > 0 ? 'final' : 'upcoming';
};
const quarterName = (h) => { const q = Number(t(h.Quarter)) || 0; return q ? (q <= 4 ? `Q${q}` : `OT${q - 4}`) : ''; };

// ---------- Game list ----------
let headers = new Map(), selected = null, timer = null;
async function loadList() {
  const soon = CFG.schedule.filter((x) => !x.utc || new Date(x.utc).getTime() - Date.now() < 3 * 86400000);
  const codes = new Set(soon.map((x) => x.c));
  if (!IL) for (let c = CFG.firstCode; c < CFG.firstCode + 6; c++) codes.add(c);
  if (selected) codes.add(selected);
  const got = await Promise.all([...codes].map((c) => get('Header', c).then((h) => [c, h]).catch(() => [c, null])));
  headers = new Map(got.filter(([, h]) => h && t(h.TeamA)));
}
const when = (utc) => {
  if (!utc) return 'Time to be confirmed';
  const d = new Date(utc), a = new Date(); a.setHours(0, 0, 0, 0); const b = new Date(d); b.setHours(0, 0, 0, 0);
  const n = Math.round((b - a) / 86400000);
  return `${n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })} · ${d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`;
};
function listView() {
  // Every game we know of: the schedule, plus anything the live feed shows.
  const all = new Map();
  for (const x of CFG.schedule) all.set(x.c, { c: x.c, sched: x, h: headers.get(x.c) || null });
  for (const [c, h] of headers) if (!all.has(c)) all.set(c, { c, sched: null, h });
  const items = [...all.values()].map((g) => ({ ...g, st: g.h && status(g.h) !== 'upcoming' ? status(g.h) : 'upcoming', ts: g.sched?.utc ? new Date(g.sched.utc).getTime() : Infinity }));
  const live = items.filter((g) => g.st === 'live');
  const done = items.filter((g) => g.st === 'final');
  const next = items.filter((g) => g.st === 'upcoming').sort((a, b) => a.ts - b.ts || a.c - b.c).slice(0, 20);
  const side = (g, w) => g.sched ? (w === 'A' ? g.sched.h : g.sched.a) : { code: t(g.h['CodeTeam' + w]), name: g.h['Team' + w] };
  const card = (g) => {
    const H = side(g, 'A'), A = side(g, 'B'), sA = g.h ? Number(g.h.ScoreA) : 0, sB = g.h ? Number(g.h.ScoreB) : 0, played = g.st !== 'upcoming';
    const line = (s, sc, win) => el('span', { class: `gl ${win ? 'w' : ''}` }, crest(s.code, 22) || el('i'), el('span', { class: 'gn' }, titleCase(s.name || s.code)), el('b', {}, played ? String(sc) : ''));
    const top = g.st === 'live' ? el('span', { class: 'live-dot' }, `LIVE · ${quarterName(g.h)} ${t(g.h.RemainingPartialTime) || ''}`) : g.st === 'final' ? `Final${g.sched ? ` · Rd ${g.sched.r}` : ''}` : `${g.sched ? `Rd ${g.sched.r} · ` : ''}${when(g.sched?.utc)}`;
    return el('a', { class: `gcard ${g.st === 'live' ? 'is-live' : ''} ${g.st === 'upcoming' ? 'upcoming' : ''}`, href: `?game=${g.c}` }, el('span', { class: 'gd' }, top), line(H, sA, played && sA > sB), line(A, sB, played && sB > sA), g.sched?.venue && g.st === 'upcoming' ? el('span', { class: 'gm' }, g.sched.venue) : null);
  };
  const block = (title, sub, list) => list.length ? el('section', { class: 'card' }, el('h2', {}, title), sub ? el('p', { class: 'muted' }, sub) : null, el('div', { class: 'gcards' }, list.map(card))) : null;
  const out = [
    block('Live now', 'Updates every 15 seconds. Click to follow the game.', live),
    block('Upcoming games', 'Times in your time zone. Each game goes live here automatically at tip-off — click one to open it and leave the page open.', next),
    block('Just finished', '', done)
  ].filter(Boolean);
  return out.length ? out : [el('section', { class: 'card' }, el('h2', {}, 'No games scheduled'), el('p', { class: 'muted' }, 'There are no upcoming games in the league schedule right now.'))];
}

// ---------- One game ----------
async function loadGame(code) {
  const [header, boxscore, pbp, points] = await Promise.all([get('Header', code), get('Boxscore', code).catch(() => null), get('PlaybyPlay', code).catch(() => null), VIEW === 'half' ? get('Points', code).catch(() => null) : null]);
  return { header, boxscore, pbp, points };
}
const pct = (m, a) => (a ? 100 * m / a : 0);
function compare(g) {
  const h = g.home.totals, a = g.away.totals;
  const rows = [['Points', h.pts, a.pts], ['2-point %', pct(h.fgm2, h.fga2), pct(a.fgm2, a.fga2), 1, `${h.fgm2}/${h.fga2}`, `${a.fgm2}/${a.fga2}`], ['3-point %', pct(h.fgm3, h.fga3), pct(a.fgm3, a.fga3), 1, `${h.fgm3}/${h.fga3}`, `${a.fgm3}/${a.fga3}`],
    ['Free throw %', pct(h.ftm, h.fta), pct(a.ftm, a.fta), 1, `${h.ftm}/${h.fta}`, `${a.ftm}/${a.fta}`], ['Rebounds', h.reb, a.reb], ['Offensive rebounds', h.oreb, a.oreb], ['Assists', h.ast, a.ast], ['Steals', h.stl, a.stl], ['Blocks', h.blk, a.blk], ['Turnovers', h.tov, a.tov, 0, '', '', 1], ['Fouls', h.pf, a.pf, 0, '', '', 1], ['PIR', h.pir, a.pir]];
  return rows.map(([label, x, y, dec, sx, sy, low]) => {
    const tot = Math.abs(x) + Math.abs(y) || 1, wx = 100 * Math.abs(x) / tot;
    const better = x === y ? '' : (low ? x < y : x > y) ? 'h' : 'a';
    return el('div', { class: `cmp ${better ? 'b-' + better : ''}` },
      el('span', { class: 'v h' }, dec ? f1(x) : String(x), sx ? el('small', {}, ' ' + sx) : null), el('span', { class: 'lab' }, label), el('span', { class: 'v a' }, dec ? f1(y) : String(y), sy ? el('small', {}, ' ' + sy) : null),
      el('div', { class: 'split' }, el('i', { style: `width:${wx.toFixed(1)}%` }), el('i', { style: `width:${(100 - wx).toFixed(1)}%` })));
  });
}
const BOX = [['min', 'MIN'], ['pts', 'PTS'], ['fg2', '2P'], ['fg3', '3P'], ['ft', 'FT'], ['oreb', 'OR'], ['dreb', 'DR'], ['reb', 'REB'], ['ast', 'AST'], ['stl', 'STL'], ['tov', 'TOV'], ['blk', 'BLK'], ['pf', 'PF'], ['pm', '+/-'], ['pir', 'PIR']];
const cell = (p, k) => {
  if (k === 'min') return p.min > 0 ? `${Math.floor(p.min)}:${String(Math.round((p.min % 1) * 60)).padStart(2, '0')}` : '–';
  if (k === 'fg2') return `${p.fgm2}/${p.fga2}`; if (k === 'fg3') return `${p.fgm3}/${p.fga3}`; if (k === 'ft') return `${p.ftm}/${p.fta}`;
  if (k === 'pm') return `${p.pm > 0 ? '+' : ''}${p.pm}`;
  return String(p[k]);
};
function boxTable(side, onCourt) {
  const ps = side.players.slice().sort((a, b) => onCourt.has(b.id) - onCourt.has(a.id) || b.min - a.min);
  return el('div', { class: 'scroll' }, el('table', { class: 'gbox' },
    el('thead', {}, el('tr', {}, el('th', { scope: 'col' }, '#'), el('th', { scope: 'col' }, 'Player'), BOX.map(([, l]) => el('th', { scope: 'col', class: 'num' }, l)))),
    el('tbody', {}, ps.map((p) => el('tr', { class: onCourt.has(p.id) ? 'on-court' : '' },
      el('td', { class: 'num muted' }, p.number || ''),
      el('td', {}, onCourt.has(p.id) ? el('span', { class: 'oc', title: 'On the court' }) : null, CFG.players[p.id] ? el('a', { href: CFG.players[p.id] }, p.name) : p.name, p.pf >= 4 ? el('span', { class: 'foul-warn', title: `${p.pf} fouls` }, ` ${p.pf}F`) : null),
      BOX.map(([k]) => el('td', { class: `num ${k === 'pm' ? (p.pm > 0 ? 'pos' : p.pm < 0 ? 'neg' : '') : ''}` }, k === 'pts' ? el('strong', {}, cell(p, k)) : cell(p, k)))))),
    el('tfoot', {}, el('tr', {}, el('td'), el('th', { scope: 'row' }, 'Team'), BOX.map(([k]) => el('td', { class: 'num' }, k === 'min' || k === 'pm' ? '' : cell(side.totals, k)))))));
}
// Live win chance: a simple model on the margin and the time left (game-to-game spread about 13 points per 40 minutes).
const PHI = (z) => { const t = 1 / (1 + 0.2316419 * Math.abs(z)), d = 0.3989423 * Math.exp(-z * z / 2), p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))); return z > 0 ? 1 - p : p; };
function winAt(m, tSec, end) { const left = Math.max(0, end - tSec), f = left / 2400; if (f < 0.0004) return m > 0 ? 1 : m < 0 ? 0 : 0.5; return PHI(m / (13 * Math.sqrt(f))); }
function winCard(line, periods, hTv, aTv, margin, h) {
  const end = periods <= 4 ? 2400 : 2400 + (periods - 4) * 300, last = line[line.length - 1], now = Math.max(last[0], 0);
  const pts = line.map(([tt, m]) => [tt, winAt(m, tt, end)]), w = 560, H = 120, x = (tt) => (tt / end) * w, y = (p) => H - p * H;
  const path = pts.map(([tt, p], i) => `${i ? 'L' : 'M'}${x(tt).toFixed(1)},${y(p).toFixed(1)}`).join(' ');
  const p = winAt(margin, now, end), lead = p >= 0.5 ? hTv : aTv, pp = Math.round(100 * Math.max(p, 1 - p)), proj = margin;
  const box = el('section', { class: 'card live-win' }, el('h2', {}, 'Win chance now'), el('p', { class: 'lw-big' }, el('strong', {}, `${lead} ${pp}%`), el('span', { class: 'muted' }, ` · margin now ${proj > 0 ? hTv + ' +' + proj : proj < 0 ? aTv + ' +' + -proj : 'tied'}`)));
  const svg = new DOMParser().parseFromString(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${H}" class="lw-svg"><rect width="${w}" height="${H / 2}" fill="#fdecee"/><rect y="${H / 2}" width="${w}" height="${H / 2}" fill="#eef0f4"/><line x1="0" x2="${w}" y1="${H / 2}" y2="${H / 2}" stroke="#9aa1ad" stroke-dasharray="3 3"/><path d="${path}" fill="none" stroke="#d7182a" stroke-width="2.5"/><text x="4" y="12" font-size="10" fill="#5b6270">${hTv} 100%</text><text x="4" y="${H - 4}" font-size="10" fill="#5b6270">${aTv} 100%</text></svg>`, 'image/svg+xml').documentElement;
  box.append(svg, el('p', { class: 'muted small' }, 'From the score margin and the time left only (it does not know the teams or fouls). A guide for the bench, not a prediction to bet on.'));
  return box;
}
function flowChart(line, periods, hTv, aTv) {
  const W = 900, H = 220, L = 40, R = 10, T = 12, B = 24;
  const total = periods <= 4 ? 2400 : 2400 + (periods - 4) * 300;
  const top = Math.ceil(Math.max(10, ...line.map(([, v]) => Math.abs(v))) / 5) * 5;
  const sx = (x) => L + (Math.min(x, total) / total) * (W - L - R), sy = (v) => T + ((top - v) / (2 * top)) * (H - T - B);
  let d = `M${sx(0)},${sy(0)}`; for (const [x, v] of line) d += ` H${sx(x).toFixed(1)} V${sy(v).toFixed(1)}`;
  const area = `${d} V${sy(0)} H${sx(0)} Z`;
  const kids = [svg('defs', {}, svg('clipPath', { id: 'lv-up' }, svg('rect', { x: 0, y: 0, width: W, height: sy(0) })), svg('clipPath', { id: 'lv-dn' }, svg('rect', { x: 0, y: sy(0), width: W, height: H })))];
  for (const v of [top, top / 2, 0, -top / 2, -top]) { kids.push(svg('line', { x1: L, x2: W - R, y1: sy(v), y2: sy(v), class: v === 0 ? 'zero' : 'grid' })); const tx = svg('text', { x: L - 6, y: sy(v) + 4, 'text-anchor': 'end' }); tx.textContent = v ? '+' + Math.abs(v) : '0'; kids.push(tx); }
  for (let p = 1; p <= periods; p++) { const s = p <= 4 ? (p - 1) * 600 : 2400 + (p - 5) * 300, e = p <= 4 ? s + 600 : s + 300; if (p > 1) kids.push(svg('line', { x1: sx(s), x2: sx(s), y1: T, y2: H - B, class: 'grid' })); const tx = svg('text', { x: sx((s + e) / 2), y: H - 6, 'text-anchor': 'middle' }); tx.textContent = p <= 4 ? `Q${p}` : `OT${p - 4}`; kids.push(tx); }
  kids.push(svg('path', { d: area, class: 'fa-h', 'clip-path': 'url(#lv-up)' }), svg('path', { d: area, class: 'fa-a', 'clip-path': 'url(#lv-dn)' }), svg('path', { d, class: 'fl' }));
  const a = svg('text', { x: L + 6, y: T + 12, class: 'lbl' }); a.textContent = `${hTv} ahead`; const b = svg('text', { x: L + 6, y: H - B - 6, class: 'lbl' }); b.textContent = `${aTv} ahead`; kids.push(a, b);
  return svg('svg', { class: 'flow', viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': 'Score margin through the game' }, kids);
}
function gameView(code, raw, updated) {
  const h = raw.header, st = status(h);
  const okBox = raw.boxscore?.Stats?.length === 2;
  const g = okBox ? parseGame({ season: CFG.season, gameCode: code, header: h, boxscore: raw.boxscore }) : null;
  const onCourt = new Set((raw.boxscore?.Stats || []).flatMap((s) => (s.PlayersStats || []).filter((p) => Number(p.IsPlaying) === 1).map((p) => t(p.Player_ID))));
  const A = t(h.CodeTeamA), B = t(h.CodeTeamB), sA = Number(h.ScoreA) || 0, sB = Number(h.ScoreB) || 0;
  const log = g && raw.pbp ? playLog(g, raw.pbp) : null;
  const flow = log ? flowStats(log.plays) : null;
  const periods = log ? Math.max(4, ...log.plays.map((p) => p[0])) : 4;
  const qs = (w) => [1, 2, 3, 4].map((q, i) => { const c = Number(h[`ScoreQuarter${q}${w}`]), p = i ? Number(h[`ScoreQuarter${q - 1}${w}`]) : 0; return Number.isFinite(c) && c >= p && t(h[`ScoreQuarter${q}${w}`]) !== '' ? c - p : null; });
  const qA = qs('A'), qB = qs('B');
  const sideH = (s) => el('h3', { class: 'side-h' }, crest(s.code, 24), ' ', titleCase(s.name));
  const head = el('section', { class: 'live-board' },
    el('div', { class: 'lb-top' }, el('a', { href: IL ? 'hapoel-live.html' : 'live.html', class: 'lb-back' }, IL ? '← Our live page' : '← All games'), st === 'live' ? el('span', { class: 'live-dot big' }, 'LIVE') : el('span', { class: 'lb-st' }, st === 'final' ? 'FINAL' : `${t(h.Date)} · ${t(h.Hour)}`), el('span', { class: 'lb-upd' }, `Updated ${updated.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}${st === 'live' ? ' · refreshes every 15 s' : ''}`)),
    el('div', { class: 'scoreboard' },
      el('div', { class: 'sb-team' }, CFG.crests[A] ? el('span', { class: 'sb-crest' }, el('img', { src: CFG.crests[A], alt: '' })) : null, el('span', { class: 'sb-name' }, titleCase(h.TeamA)), el('span', { class: 'muted-w' }, `Fouls ${t(h.FoultsA) || 0} · Timeouts ${t(h.TimeoutsA) || 0}`)),
      el('div', { class: 'sb-score' }, el('span', { class: sA >= sB ? 'win' : '' }, String(sA)), el('span', { class: 'dash' }, '–'), el('span', { class: sB >= sA ? 'win' : '' }, String(sB)), el('small', {}, st === 'live' ? `${quarterName(h)} · ${t(h.RemainingPartialTime)}` : st === 'final' ? 'Final' : 'Not started')),
      el('div', { class: 'sb-team' }, CFG.crests[B] ? el('span', { class: 'sb-crest' }, el('img', { src: CFG.crests[B], alt: '' })) : null, el('span', { class: 'sb-name' }, titleCase(h.TeamB)), el('span', { class: 'muted-w' }, `Fouls ${t(h.FoultsB) || 0} · Timeouts ${t(h.TimeoutsB) || 0}`))),
    qA.some((v) => v != null) ? el('table', { class: 'qtable' }, el('thead', {}, el('tr', {}, el('th'), ['Q1', 'Q2', 'Q3', 'Q4'].map((q) => el('th', { scope: 'col' }, q)))),
      el('tbody', {}, [[t(h.TVCodeA), qA, qB], [t(h.TVCodeB), qB, qA]].map(([tv, me, op]) => el('tr', {}, el('th', { scope: 'row' }, tv), me.map((v, i) => el('td', { class: v != null && v > (op[i] ?? -1) ? 'w' : '' }, v == null ? '' : String(v))))))) : null);
  if (!g) return [head, el('section', { class: 'card' }, el('p', { class: 'muted' }, 'Stats appear here when the game starts.'))];
  const tabs = el('div', { class: 'seg lv-views', role: 'group', 'aria-label': 'View' }, [['', 'Full game', ''], ['half', 'Halftime report', '1-2'], ['half', '2nd half (Q3–Q4)', '3-4'], ['half', 'Post-game report', 'all'], ['bench', 'Bench screen', '']].map((x) => (IL && x[0] === '' ? ['us', 'Our live page', ''] : x)).map(([k, l, q]) => el('a', { class: 'btn ghost small', href: `?game=${code}${k ? '&view=' + k : ''}${q ? '&q=' + q : ''}`, 'aria-pressed': String(VIEW === k && (k !== 'half' || QR.k === q)) }, l)));
  if (VIEW === 'us' && g && (g.home.code === US || g.away.code === US)) return usView(h, g, raw, onCourt, log, st, updated);
  if (VIEW === 'bench') return benchView(h, g, raw, onCourt, log, st);
  if (VIEW === 'half') return [head, tabs, ...halftimeView(h, g, raw, log, st)];
  head.append(tabs);
  const mvpPool = st === 'final' ? (sA > sB ? g.home : g.away).players : [...g.home.players, ...g.away.players];
  const leader = mvpPool.filter((p) => p.min > 0).sort((x, y) => y.pir - x.pir || y.pts - x.pts)[0];
  const best = (s, k) => s.players.filter((p) => p.min > 0).sort((x, y) => y[k] - x[k] || y.pir - x.pir)[0];
  const perf = [['pts', 'Points'], ['reb', 'Rebounds'], ['ast', 'Assists'], ['pir', 'PIR']].map(([k, l]) => {
    const c = (p) => (p ? [el('span', {}, p.name), el('strong', {}, String(p[k]))] : []);
    return el('div', { class: 'perf' }, el('span', { class: 'ph' }, c(best(g.home, k))), el('span', { class: 'lab' }, l), el('span', { class: 'pa' }, c(best(g.away, k))));
  });
  const conn = log ? connections(log.plays) : [];
  const names = Object.fromEntries([...g.home.players, ...g.away.players].map((p) => [p.id, p.name]));
  const recent = log ? log.plays.filter((p) => !['BP', 'EP', 'EG'].includes(p[4])).slice(-40).reverse() : [];
  const onList = (s) => s.players.filter((p) => onCourt.has(p.id));
  return [head,
    el('div', { class: 'tiles' },
      leader ? el('div', { class: 'tile mvp-tile' }, el('span', { class: 'label' }, st === 'final' ? 'Game MVP' : 'Top PIR so far'), el('span', { class: 'big' }, String(leader.pir)), el('span', { class: 'sub' }, `${leader.pts} pts, ${leader.reb} reb, ${leader.ast} ast`), el('span', { class: 'chip hot' }, `${leader.name} · ${leader.team}`)) : null,
      flow ? [el('div', { class: 'tile' }, el('span', { class: 'label' }, 'Lead changes'), el('span', { class: 'big' }, String(flow.leadChanges)), el('span', { class: 'sub' }, `and ${flow.ties} ties`)),
        el('div', { class: 'tile' }, el('span', { class: 'label' }, 'Biggest lead'), el('span', { class: 'big' }, String(Math.max(flow.maxLead.H, flow.maxLead.A))), el('span', { class: 'sub' }, `${t(h.TVCodeA)} +${flow.maxLead.H} · ${t(h.TVCodeB)} +${flow.maxLead.A}`)),
        el('div', { class: 'tile' }, el('span', { class: 'label' }, 'Biggest run'), el('span', { class: 'big' }, `${Math.max(flow.bestRun.H, flow.bestRun.A)}–0`), el('span', { class: 'sub' }, `${t(h.TVCodeA)} ${flow.bestRun.H}–0 · ${t(h.TVCodeB)} ${flow.bestRun.A}–0`))] : null),
    st === 'live' && onCourt.size ? el('section', { class: 'card' }, el('h2', {}, 'On the court now'), el('div', { class: 'row two' }, [g.home, g.away].map((s) => el('div', {}, sideH(s), el('ul', { class: 'oc-list' }, onList(s).map((p) => el('li', {}, el('span', {}, `#${p.number} ${p.name}`), el('span', { class: 'muted' }, `${p.pts} pts · ${p.pf} PF · ${p.pm > 0 ? '+' : ''}${p.pm}`)))))))) : null,
    flow && flow.line.length > 1 ? el('section', { class: 'card' }, el('h2', {}, 'Game flow'), flowChart(flow.line, periods, t(h.TVCodeA), t(h.TVCodeB))) : null,
    flow && flow.line.length > 1 && st !== 'final' ? winCard(flow.line, periods, t(h.TVCodeA), t(h.TVCodeB), sA - sB, h) : null,
    el('div', { class: 'row' },
      el('section', { class: 'card' }, el('h2', {}, 'Top performers'), el('div', { class: 'perf-head' }, el('span', {}, t(h.TVCodeA)), el('span'), el('span', {}, t(h.TVCodeB))), perf),
      el('section', { class: 'card' }, el('h2', {}, 'Team comparison'), el('div', { class: 'perf-head' }, el('span', {}, t(h.TVCodeA)), el('span'), el('span', {}, t(h.TVCodeB))), compare(g))),
    el('section', { class: 'card' }, el('h2', {}, 'Box score'), sideH(g.home), boxTable(g.home, onCourt), sideH(g.away), boxTable(g.away, onCourt), el('p', { class: 'muted small' }, 'Green dot = on the court now. Red number = 4+ fouls.')),
    log ? el('div', { class: 'row' },
      el('section', { class: 'card' }, el('h2', {}, 'Latest plays'), el('ol', { class: 'pbp' }, recent.map((p) => el('li', { class: `pbp-row ${p[2] === 'H' ? 'ph' : p[2] === 'A' ? 'pa' : 'pn'}${['2FGM', '3FGM', 'FTM'].includes(p[4]) ? ' sc' : ''}` },
        el('span', { class: 'pt' }, `${p[0] <= 4 ? 'Q' + p[0] : 'OT' + (p[0] - 4)} ${p[1]}`), el('span', {}, p[2] ? el('b', {}, p[2] === 'H' ? t(h.TVCodeA) : t(h.TVCodeB)) : null, ' ', p[3] ? `${names[p[3]] || log.names[p[3]] || ''} · ` : '', LABEL[p[4]] || p[4]), el('span', { class: 'ps' }, `${p[5]}–${p[6]}`))))),
      el('section', { class: 'card' }, el('h2', {}, 'Best connections'), ['H', 'A'].map((s) => [sideH(s === 'H' ? g.home : g.away), el('ol', { class: 'conn' }, conn.filter((c) => c.side === s).slice(0, 5).map((c) => el('li', {}, el('span', {}, `${names[c.from] || c.from} → ${names[c.to] || c.to}`), el('strong', {}, `${c.pts} pts`), el('span', { class: 'muted small' }, `${c.n} ast`))))]))) : null,
    el('p', { class: 'muted small' }, 'Live numbers come straight from the official EuroLeague live feed and can be corrected by the league after the game. The checked, final version is published on the site the same night.')];
}

// ---------- Halftime report: everything from the first half ----------
function halftimeView(h, g, raw, log, st) {
  const { from: QF, to: QT } = QR, inQ = (n) => n >= QF && n <= QT, LBL = QLABEL(QR);
  const plays = log ? log.plays.filter((p) => inQ(p[0])) : [];
  const q = Number(t(h.Quarter)) || 0, done = st === 'final' || q > QT || (q === QT && /^0?0:00$/.test(t(h.RemainingPartialTime) || ''));
  const started = q >= QF || st === 'final';
  const side = (w) => (w === 'H' ? g.home : g.away), tv = (w) => (w === 'H' ? t(h.TVCodeA) : t(h.TVCodeB));
  // team and player numbers from the first-half plays
  const Z = () => ({ pts: 0, fgm2: 0, fga2: 0, fgm3: 0, fga3: 0, ftm: 0, fta: 0, oreb: 0, dreb: 0, ast: 0, tov: 0, stl: 0, blk: 0, pf: 0, offTO: 0, second: 0 });
  const T = { H: Z(), A: Z() }, P = new Map(), tag = { H: {}, A: {} };
  const add = (o, k, n = 1) => { o[k] += n; };
  for (const p of plays) {
    const w = p[2], type = p[4]; if (w !== 'H' && w !== 'A') continue;
    const o = w === 'H' ? 'A' : 'H';
    if (!P.has(p[3]) && p[3]) P.set(p[3], { w, ...Z() });
    const pl = P.get(p[3]);
    const both = (k, n = 1) => { add(T[w], k, n); if (pl) add(pl, k, n); };
    const pts = type === '2FGM' ? 2 : type === '3FGM' ? 3 : type === 'FTM' ? 1 : 0;
    if (type === '2FGM') { both('fgm2'); both('fga2'); } else if (type === '2FGA') both('fga2'); else if (type === '3FGM') { both('fgm3'); both('fga3'); } else if (type === '3FGA') both('fga3');
    else if (type === 'FTM') { both('ftm'); both('fta'); } else if (type === 'FTA') both('fta'); else if (type === 'O') { both('oreb'); tag[w] = { ...tag[w], sc: true }; } else if (type === 'D') { both('dreb'); tag[w] = {}; }
    else if (type === 'AS') both('ast'); else if (type === 'TO') { both('tov'); tag[o] = { to: true }; } else if (type === 'ST') both('stl'); else if (type === 'FV') both('blk'); else if (type === 'CM' || type === 'OF' || type === 'CMU' || type === 'CMT') both('pf');
    if (pts) { both('pts', pts); if (tag[w].to) add(T[w], 'offTO', pts); if (tag[w].sc) add(T[w], 'second', pts); tag[o] = {}; }
  }
  // minutes, +/- and lineups from the first-half lineups
  let stints = null; try { const r = buildStints(g, raw.pbp); if (r.ok) stints = r.periodStints.filter((x) => inQ(x.period)); } catch { /* lineups unavailable */ }
  const mins = new Map(), pm = new Map(), units = { H: new Map(), A: new Map() };
  if (stints) for (const x of stints) for (const [w, ids, me, op] of [['H', x.home, g.home.code, g.away.code], ['A', x.away, g.away.code, g.home.code]]) {
    for (const id of ids) { mins.set(id, (mins.get(id) || 0) + x.secs); pm.set(id, (pm.get(id) || 0) + x.pts[me] - x.pts[op]); }
    const k = ids.join(','); const u = units[w].get(k) || { ids, secs: 0, pf: 0, pa: 0 }; u.secs += x.secs; u.pf += x.pts[me]; u.pa += x.pts[op]; units[w].set(k, u);
  }
  const nm = Object.fromEntries([...g.home.players, ...g.away.players].map((p) => [p.id, p]));
  const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
  const pc = (m, a) => (a ? `${m}/${a} (${Math.round(100 * m / a)}%)` : '0/0');
  const rowsT = [['Points', (x) => x.pts], ['2-pointers', (x) => pc(x.fgm2, x.fga2)], ['3-pointers', (x) => pc(x.fgm3, x.fga3)], ['Free throws', (x) => pc(x.ftm, x.fta)], ['Off. rebounds', (x) => x.oreb], ['Def. rebounds', (x) => x.dreb], ['Assists', (x) => x.ast], ['Turnovers', (x) => x.tov], ['Steals', (x) => x.stl], ['Fouls', (x) => x.pf], ['Points off turnovers', (x) => x.offTO], ['Second-chance points', (x) => x.second]];
  const fl = plays.length ? flowStats(plays) : null;
  // shooting zones (official shot locations)
  const shots = (raw.points?.Rows || []).filter((r) => /^[23]FG[AM]$/.test(t(r.ID_ACTION)) && Number(r.MINUTE) > (QF - 1) * 10 && (QT >= 5 || Number(r.MINUTE) <= QT * 10) && !(Number(r.COORD_X) === -1 && Number(r.COORD_Y) === -1));
  const zoneT = (code) => ZONES.map(([k, l]) => { const s2 = shots.filter((r) => t(r.TEAM) === code && groupOf(zoneOf(Number(r.COORD_X), Number(r.COORD_Y), t(r.ID_ACTION).startsWith('3'))) === k); const m = s2.filter((r) => t(r.ID_ACTION).endsWith('M')).length; return el('tr', {}, el('td', {}, l), el('td', { class: 'num' }, `${m}/${s2.length}`), el('td', { class: 'num' }, s2.length ? Math.round(100 * m / s2.length) + '%' : '–')); });
  const playersT = (w) => { const s2 = side(w); const list = s2.players.filter((p) => mins.get(p.id) || P.get(p.id)).sort((a, b) => (mins.get(b.id) || 0) - (mins.get(a.id) || 0)); return el('div', { class: 'scroll' }, el('table', { class: 'gbox' }, el('thead', {}, el('tr', {}, ['Player', 'MIN', 'PTS', '2P', '3P', 'FT', 'REB', 'AST', 'TOV', 'PF', '+/-'].map((x, i) => el('th', { class: i ? 'num' : '' }, x)))),
    el('tbody', {}, list.map((p) => { const x = P.get(p.id) || Z(), v = pm.get(p.id) || 0; return el('tr', {}, el('td', {}, p.name), el('td', { class: 'num' }, mins.has(p.id) ? mmss(mins.get(p.id)) : '–'), el('td', { class: 'num' }, el('strong', {}, String(x.pts))), el('td', { class: 'num' }, `${x.fgm2}/${x.fga2}`), el('td', { class: 'num' }, `${x.fgm3}/${x.fga3}`), el('td', { class: 'num' }, `${x.ftm}/${x.fta}`), el('td', { class: 'num' }, String(x.oreb + x.dreb)), el('td', { class: 'num' }, String(x.ast)), el('td', { class: 'num' }, String(x.tov)), el('td', { class: `num ${x.pf >= 3 ? 'neg' : x.pf >= 2 ? 'warn' : ''}` }, String(x.pf)), el('td', { class: `num ${v > 0 ? 'pos' : v < 0 ? 'neg' : ''}` }, `${v > 0 ? '+' : ''}${v}`)); })))); };
  const unitsT = (w) => {
    const list = [...units[w].values()].sort((a, b) => b.secs - a.secs).slice(0, 6);
    if (!list.length) return el('p', { class: 'muted' }, 'Lineups not available.');
    const head = el('thead', {}, el('tr', {}, el('th', {}, 'Lineup'), el('th', { class: 'num' }, 'MIN'), el('th', { class: 'num' }, 'Score'), el('th', { class: 'num' }, '+/-')));
    const body = el('tbody', {}, list.map((u) => { const d = u.pf - u.pa; return el('tr', {}, el('td', { class: 'small' }, u.ids.map((id) => nm[id]?.name || id).join(' · ')), el('td', { class: 'num' }, mmss(u.secs)), el('td', { class: 'num' }, `${u.pf}–${u.pa}`), el('td', { class: `num ${d > 0 ? 'pos' : d < 0 ? 'neg' : ''}` }, `${d > 0 ? '+' : ''}${d}`)); }));
    return el('table', { class: 'gbox' }, head, body);
  };
  const trouble = [...P.entries()].filter(([, x]) => x.pf >= 2).sort((a, b) => b[1].pf - a[1].pf).map(([id, x]) => el('li', { class: x.pf >= 3 ? 'neg' : '' }, `${tv(x.w)} · ${nm[id]?.name || id}: ${x.pf} fouls`));
  return [
    el('section', { class: 'card ht-head' }, el('h2', {}, QR.k === 'all' ? (done ? 'Post-game report' : 'Game report so far') : QR.k === '1-2' ? (done ? 'Halftime report' : 'First half so far') : `Report — ${LBL}${done ? '' : ' (so far)'}`), el('div', { class: 'seg lv-views', role: 'group', 'aria-label': 'Quarters' }, [['1-2', '1st half'], ['3-4', '2nd half'], ['all', 'Whole game'], ['1', 'Q1'], ['2', 'Q2'], ['3', 'Q3'], ['4', 'Q4'], ['5', 'OT']].map(([k, l]) => el('a', { class: 'btn ghost small', href: `?game=${selected}&view=half&q=${k}`, 'aria-pressed': String(QR.k === k) }, l))), el('p', { class: 'muted' }, !started ? `The ${LBL} has not started yet — this page fills in by itself when it does.` : done ? `${t(h.TVCodeA)} ${T.H.pts} – ${T.A.pts} ${t(h.TVCodeB)} in the ${LBL}. Everything below is from the ${LBL} only.` : `Still being played: numbers update every 15 seconds. Everything below is from the ${LBL} only.`)),
    el('div', { class: 'row' },
      el('section', { class: 'card' }, el('h2', {}, `Teams — ${LBL}`), el('table', { class: 'gbox ht-cmp' }, el('thead', {}, el('tr', {}, el('th'), el('th', { class: 'num' }, t(h.TVCodeA)), el('th', { class: 'num' }, t(h.TVCodeB)))), el('tbody', {}, rowsT.map(([l, f]) => el('tr', {}, el('td', {}, l), el('td', { class: 'num' }, String(f(T.H))), el('td', { class: 'num' }, String(f(T.A))))))),
        fl ? el('p', { class: 'small' }, `Lead changes ${fl.leadChanges} · ties ${fl.ties} · biggest lead ${t(h.TVCodeA)} +${fl.maxLead.H} / ${t(h.TVCodeB)} +${fl.maxLead.A} · biggest run ${t(h.TVCodeA)} ${fl.bestRun.H}–0 / ${t(h.TVCodeB)} ${fl.bestRun.A}–0`) : null),
      el('section', { class: 'card' }, el('h2', {}, 'Foul trouble'), trouble.length ? el('ul', { class: 'ht-fouls' }, trouble) : el('p', { class: 'muted' }, 'Nobody has 2 or more fouls.'),
        shots.length ? [el('h2', {}, 'Shooting by zone'), el('div', { class: 'row two' }, [['A', t(h.CodeTeamA)], ['B', t(h.CodeTeamB)]].map(([w, code]) => el('div', {}, el('h3', {}, w === 'A' ? t(h.TVCodeA) : t(h.TVCodeB)), el('table', { class: 'gbox' }, el('tbody', {}, zoneT(code))))))] : null)),
    el('section', { class: 'card' }, el('h2', {}, `Players — ${LBL}`), el('h3', {}, titleCase(g.home.name)), playersT('H'), el('h3', {}, titleCase(g.away.name)), playersT('A'), el('p', { class: 'muted small' }, 'Fouls: orange = 2, red = 3+.')),
    el('section', { class: 'card' }, el('h2', {}, `Lineups used — ${LBL}`), el('h3', {}, titleCase(g.home.name)), el('div', { class: 'scroll' }, unitsT('H')), el('h3', {}, titleCase(g.away.name)), el('div', { class: 'scroll' }, unitsT('A')))
  ];
}

// ---------- Bench screen: big, simple, for the bench or a tablet ----------
function benchView(h, g, raw, onCourt, log, st) {
  const mmss = (m) => `${Math.floor(m)}:${String(Math.round((m % 1) * 60)).padStart(2, '0')}`;
  const recent = log ? log.plays.filter((p) => !['BP', 'EP', 'EG'].includes(p[4])).slice(-4).reverse() : [];
  const names = Object.fromEntries([...g.home.players, ...g.away.players].map((p) => [p.id, p.name]));
  const QN = Number(t(h.Quarter)) || 0;
  // points for/against since this five came on together (last substitution of the team)
  const fiveNet = (w) => {
    if (!log) return null; const P = log.plays; let i = P.length - 1;
    for (; i >= 0; i--) if (P[i][2] === w && (P[i][4] === 'IN' || P[i][4] === 'OUT')) break;
    const a = i >= 0 ? P[i] : [1, '10:00', '', '', '', 0, 0], z = P[P.length - 1];
    const us = w === 'H' ? z[5] - a[5] : z[6] - a[6], them = w === 'H' ? z[6] - a[6] : z[5] - a[5];
    return el('span', { class: 'bs-five ' + (us > them ? 'pos' : us < them ? 'neg' : '') }, `This five: ${us}–${them}`);
  };
  // lead watch: our biggest lead in the game against the margin now (the blown-leads report)
  const leadWatch = (() => {
    if (!log || !log.plays.length) return null;
    const ours = US && g.away.code === US ? 'A' : 'H', code = ours === 'H' ? t(h.TVCodeA) : t(h.TVCodeB);
    let peak = 0, at = null, idx = -1;
    log.plays.forEach((p, i) => { const m = ours === 'H' ? p[5] - p[6] : p[6] - p[5]; if (m > peak) { peak = m; at = p; idx = i; } });
    const z = log.plays[log.plays.length - 1], now = ours === 'H' ? z[5] - z[6] : z[6] - z[5];
    if (peak < 10 || now > peak - 7) return null;
    const usSince = ours === 'H' ? z[5] - at[5] : z[6] - at[6], themSince = ours === 'H' ? z[6] - at[6] : z[5] - at[5];
    return el('div', { class: 'bs-watch' }, `LEAD WATCH · ${code} led by +${peak} (${at[0] <= 4 ? 'Q' + at[0] : 'OT'} ${at[1]}) — now ${now > 0 ? '+' : ''}${now}. Since then ${usSince}–${themSince}.`);
  })();
  const team = (s, w) => {
    const on = s.players.filter((p) => onCourt.has(p.id)), bench = s.players.filter((p) => !onCourt.has(p.id) && (p.min > 0 || p.pf > 0)).sort((a, b) => b.min - a.min);
    const row = (p, big) => el('tr', { class: big ? 'bs-on' : '' }, el('td', { class: 'bs-num' }, p.number || ''), el('td', { class: 'bs-name' }, p.name), el('td', {}, mmss(p.min)), el('td', {}, el('strong', {}, String(p.pts))), el('td', { class: p.pf >= 4 ? 'bs-f4' : p.pf >= 3 || (p.pf >= 2 && QN === 1) ? 'bs-f3' : '', title: p.pf >= 4 ? 'One more = fouled out' : p.pf >= 3 && QN <= 2 ? '3 fouls in the first half' : p.pf >= 2 && QN === 1 ? '2 fouls in the 1st quarter' : null }, `${p.pf}F`), el('td', { class: p.pm > 0 ? 'pos' : p.pm < 0 ? 'neg' : '' }, `${p.pm > 0 ? '+' : ''}${p.pm}`));
    return el('div', { class: 'bs-team' }, el('div', { class: 'bs-th' }, crest(s.code, 34), el('span', {}, titleCase(s.name)), fiveNet(w === 'A' ? 'H' : 'A'), el('span', { class: 'bs-tf' }, `Team fouls ${t(h['Foults' + w]) || 0} · TO left ${t(h['Timeouts' + w]) || 0}`, Number(t(h['Foults' + w])) >= 4 ? el('b', { class: 'bs-pen' }, ' · PENALTY: next foul = free throws') : null)),
      el('table', { class: 'bs-table' }, el('thead', {}, el('tr', {}, ['#', 'On the court', 'MIN', 'PTS', 'PF', '+/-'].map((x) => el('th', {}, x)))), el('tbody', {}, on.map((p) => row(p, true)))),
      el('table', { class: 'bs-table bs-bench' }, el('thead', {}, el('tr', {}, ['#', 'Bench', 'MIN', 'PTS', 'PF', '+/-'].map((x) => el('th', {}, x)))), el('tbody', {}, bench.map((p) => row(p, false)))));
  };
  return [el('section', { class: 'bench-screen' },
    el('div', { class: 'bs-top' }, el('a', { href: `?game=${selected}`, class: 'lb-back' }, '← Full view'), el('button', { type: 'button', class: 'btn ghost small', onclick: () => document.documentElement.requestFullscreen?.() }, 'Full screen'), el('span', { class: 'lb-upd' }, st === 'live' ? 'LIVE · refreshes every 15 s' : st === 'final' ? 'FINAL' : 'Not started')),
    el('div', { class: 'bs-score' }, el('span', {}, `${t(h.TVCodeA)} ${Number(h.ScoreA) || 0}`), el('span', { class: 'bs-clock' }, st === 'live' ? `${quarterName(h)} ${t(h.RemainingPartialTime) || ''}` : st === 'final' ? 'Final' : ''), el('span', {}, `${Number(h.ScoreB) || 0} ${t(h.TVCodeB)}`)),
    (() => { if (!log) return null; let side = null, run = 0, other = 0; for (let i = log.plays.length - 1; i >= 0; i--) { const p = log.plays[i], v = p[4] === '2FGM' ? 2 : p[4] === '3FGM' ? 3 : p[4] === 'FTM' ? 1 : 0; if (!v) continue; if (!side) side = p[2]; if (p[2] !== side) break; run += v; } return run >= 6 ? el('div', { class: 'bs-run' }, `${side === 'H' ? t(h.TVCodeA) : t(h.TVCodeB)} run: ${run}–0`) : null; })(),
    leadWatch,
    el('div', { class: 'bs-grid' }, team(g.home, 'A'), team(g.away, 'B')),
    recent.length ? el('ol', { class: 'bs-plays' }, recent.map((p) => el('li', {}, `${p[0] <= 4 ? 'Q' + p[0] : 'OT' + (p[0] - 4)} ${p[1]} · ${p[2] === 'H' ? t(h.TVCodeA) : p[2] === 'A' ? t(h.TVCodeB) : ''} ${p[3] ? names[p[3]] || '' : ''} ${LABEL[p[4]] || p[4]} · ${p[5]}–${p[6]}`))) : null)];
}

// team and player numbers counted from a list of plays (used by the halftime report and our live page)
function tally(plays) {
  const Z = () => ({ pts: 0, fgm2: 0, fga2: 0, fgm3: 0, fga3: 0, ftm: 0, fta: 0, oreb: 0, dreb: 0, ast: 0, tov: 0, stl: 0, blk: 0, pf: 0, offTO: 0, second: 0 });
  const T = { H: Z(), A: Z() }, Q = {}, tag = { H: {}, A: {} };
  for (const p of plays) {
    const w = p[2], type = p[4]; if (w !== 'H' && w !== 'A') continue;
    const o = w === 'H' ? 'A' : 'H', X = T[w];
    const pts = type === '2FGM' ? 2 : type === '3FGM' ? 3 : type === 'FTM' ? 1 : 0;
    if (type === '2FGM') { X.fgm2++; X.fga2++; } else if (type === '2FGA') X.fga2++; else if (type === '3FGM') { X.fgm3++; X.fga3++; } else if (type === '3FGA') X.fga3++;
    else if (type === 'FTM') { X.ftm++; X.fta++; } else if (type === 'FTA') X.fta++; else if (type === 'O') { X.oreb++; tag[w] = { ...tag[w], sc: true }; } else if (type === 'D') { X.dreb++; tag[w] = {}; }
    else if (type === 'AS') X.ast++; else if (type === 'TO') { X.tov++; tag[o] = { to: true }; } else if (type === 'ST') X.stl++; else if (type === 'FV') X.blk++; else if (type === 'CM' || type === 'OF' || type === 'CMU' || type === 'CMT') X.pf++;
    if (pts) { X.pts += pts; if (tag[w].to) X.offTO += pts; if (tag[w].sc) X.second += pts; tag[o] = {}; (Q[p[0]] ||= { H: 0, A: 0 })[w] += pts; }
  }
  return { T, Q };
}

// Extra live numbers: live-ball / dead-ball turnovers and the points off each, fast-break points (estimate),
// bench points, time leading. Everything from the official play-by-play; any failure just hides the card.
function liveExtras(plays, g) {
  const Z = () => ({ tov: 0, ltov: 0, dtov: 0, ptsL: 0, ptsD: 0, fb: 0, lead: 0, big: 0 });
  const X = { H: Z(), A: Z() }, opp = (w) => (w === 'H' ? 'A' : 'H');
  const ptsOf = (ty) => (ty === '2FGM' ? 2 : ty === '3FGM' ? 3 : ty === 'FTM' ? 1 : 0);
  let tag = { H: null, A: null }, gain = { H: null, A: null }, lastT = 0, lastM = 0;
  for (let i = 0; i < plays.length; i++) {
    const p = plays[i], w = p[2], ty = p[4], t = p[7] ?? 0;
    // time leading: margin (home - away) holds from the last scoring play until this one
    if (t > lastT) { if (lastM > 0) X.H.lead += t - lastT; else if (lastM < 0) X.A.lead += t - lastT; lastT = t; }
    if (w !== 'H' && w !== 'A') continue;
    const o = opp(w);
    if (ty === 'TO') {
      X[w].tov++;
      let live = false; for (let j = Math.max(0, i - 3); j <= Math.min(plays.length - 1, i + 3); j++) { const q = plays[j]; if (q[4] === 'ST' && q[2] === o && Math.abs((q[7] ?? 0) - t) <= 3) { live = true; break; } }
      if (live) X[w].ltov++; else X[w].dtov++;
      tag[o] = live ? 'L' : 'D'; if (live) gain[o] = t; else gain[o] = null;
    } else if (ty === 'D') { gain[w] = t; tag[o] = null; tag[w] = null; }
    else if (ty === 'ST') { gain[w] = t; }
    const v = ptsOf(ty);
    if (v) {
      if (tag[w] === 'L') X[w].ptsL += v; else if (tag[w] === 'D') X[w].ptsD += v;
      if ((ty === '2FGM' || ty === '3FGM') && gain[w] != null && t - gain[w] <= 8) X[w].fb += v;
      if (ty !== 'FTM') { tag[w] = null; gain[w] = null; }
      tag[o] = null; gain[o] = null;
      const m = (p[5] ?? 0) - (p[6] ?? 0); lastM = m; X.H.big = Math.max(X.H.big, m); X.A.big = Math.max(X.A.big, -m);
    }
  }
  const bench = (s) => s.players.filter((q) => !q.starter).reduce((a, q) => a + (q.pts || 0), 0);
  X.H.bench = bench(g.home); X.A.bench = bench(g.away);
  return X;
}

// ---------- How they scored on us: the staff tags each basket by hand (saved on this device, per game) ----------
const TAG_BASE = ['AVOID', '1 DEFENSE', '1 ON 1', 'OVERHELP', 'CLOSE OUT', 'OREB', 'TRANSITION'];
const tagKey = () => 'hta-pts-tags:' + CFG.season + ':' + selected;
const tagLoad = () => { try { return JSON.parse(localStorage.getItem(tagKey()) || '[]'); } catch { return []; } };
const tagSave = (L) => { try { localStorage.setItem(tagKey(), JSON.stringify(L)); } catch { /* full */ } };
const catLoad = () => { try { const c = JSON.parse(localStorage.getItem('hta-pts-cats') || 'null'); return Array.isArray(c) && c.length ? c : TAG_BASE.slice(); } catch { return TAG_BASE.slice(); } };
const catSave = (c) => { try { localStorage.setItem('hta-pts-cats', JSON.stringify(c)); } catch { /* full */ } };
let tagCtx = { q: 0, clock: '' }, tagEdit = false, tagListOpen = false, tagMsg = '';
async function tagSync(mode) {
  const S = window.HTAStaff; const k = String(selected);
  try {
    const ST = S ? await S.ready() : null;
    if (!ST) { tagMsg = 'To save for the staff, unlock first (Scouting page) — the tags are still kept on this device.'; return; }
    if (mode === 'restore') { const r = ST.ptags?.[k]; if (r?.tags?.length) { const mine = tagLoad(), seen = new Set(mine.map((x) => x.at)); tagSave([...mine, ...r.tags.filter((x) => !seen.has(x.at))].sort((a, b) => a.at - b.at)); tagMsg = `✓ Restored ${r.tags.length} tags from the staff copy`; } else tagMsg = 'No staff copy for this game yet.'; return; }
    tagMsg = 'Saving…';
    await S.save((pl) => { pl.ptags ||= {}; const old = pl.ptags[k]?.tags || [], seen = new Set(old.map((x) => x.at)); const mine = tagLoad(); const all = [...old.filter((x) => mine.some((y) => y.at === x.at) || !mine.length), ...mine.filter((x) => !seen.has(x.at))]; pl.ptags[k] = { game: selected, tags: mine.length ? mine : all, cats: catLoad(), updatedAt: new Date().toISOString() }; }, `Points-against tags (game ${k})`);
    tagMsg = `✓ Saved for the staff at ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
  } catch (e) { tagMsg = 'Not saved: ' + e.message + ' — the tags are still kept on this device.'; }
}
function tagBackup() { const blob = new Blob([JSON.stringify({ game: selected, season: CFG.season, tags: tagLoad(), cats: catLoad(), saved: new Date().toISOString() }, null, 1)], { type: 'application/json' }); const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `tags-game-${selected}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); }
function tagPanel() {
  const L = tagLoad(), cats = catLoad(), total = L.reduce((a, x) => a + x.p, 0);
  const qs = [...new Set(L.map((x) => x.q))].sort((a, b) => a - b);
  const redraw = () => { const old = document.getElementById('hl-tags'); if (old) old.replaceWith(tagPanel()); };
  const add = (c, p) => { const L2 = tagLoad(); L2.push({ c, p, q: tagCtx.q, k: tagCtx.clock, at: Date.now() }); tagSave(L2); redraw(); };
  const rows = cats.map((c) => { const mine = L.filter((x) => x.c === c), pts = mine.reduce((a, x) => a + x.p, 0); return el('div', { class: 'hl-tg' },
    el('b', {}, c), el('span', { class: 'hl-tgbar' }, el('i', { style: `width:${total ? Math.round(100 * pts / total) : 0}%` })), el('span', { class: 'hl-tgn' }, `${pts} pts · ${mine.length}×`),
    el('span', { class: 'hl-tgb' }, [2, 3, 1].map((p) => el('button', { type: 'button', class: 'btn small', onclick: () => add(c, p) }, `+${p}`)), el('button', { type: 'button', class: 'btn ghost small hl-minus', title: 'Remove the last basket in this category', disabled: mine.length ? null : true, onclick: () => { const L2 = tagLoad(); for (let i = L2.length - 1; i >= 0; i--) if (L2[i].c === c) { L2.splice(i, 1); break; } tagSave(L2); redraw(); } }, '−')),
    tagEdit ? el('button', { type: 'button', class: 'linkish', onclick: () => { if (confirmFree(c)) { catSave(catLoad().filter((x) => x !== c)); redraw(); } } }, 'remove') : null); });
  const inp = el('input', { type: 'text', placeholder: 'New category, e.g. POST UP', maxlength: '30' });
  return el('div', { class: 'hl-card hl-tags', id: 'hl-tags' },
    el('div', { class: 'hl-tgh' }, el('h3', {}, `How they scored on us — your tags (${total} pts)`), el('span', { class: 'hl-btns' },
      el('button', { type: 'button', class: 'btn ghost small', onclick: () => { const L2 = tagLoad(); L2.pop(); tagSave(L2); redraw(); } }, '↶ Undo'),
      el('button', { type: 'button', class: `btn ghost small${tagEdit ? ' on' : ''}`, onclick: () => { tagEdit = !tagEdit; redraw(); } }, tagEdit ? '✓ Done' : '✎ Categories'),
      el('button', { type: 'button', class: 'btn ghost small', onclick: () => { const t = tagText(); try { navigator.clipboard.writeText(t); } catch { /* */ } alertBox(t); } }, 'Copy summary'),
      el('button', { type: 'button', class: 'btn small', onclick: async () => { tagMsg = 'Saving…'; redraw(); await tagSync('save'); redraw(); } }, '💾 Save for the staff'),
      el('button', { type: 'button', class: 'btn ghost small', onclick: () => tagBackup() }, '⬇ Backup file'),
      el('button', { type: 'button', class: 'btn ghost small', onclick: async () => { await tagSync('restore'); redraw(); } }, '↺ Restore'))),
    tagMsg ? el('p', { class: 'im-msg' }, tagMsg) : null,
    el('p', { class: 'muted small' }, 'Tap +2, +3 or +1 (free throws) on the reason for each basket they score. Saved on this device for this game; quarter and clock are recorded from the live feed.'),
    el('div', { class: 'hl-tgl' }, rows),
    tagEdit ? el('form', { class: 'hl-tgadd', onsubmit: (e) => { e.preventDefault(); const v = inp.value.trim().toUpperCase(); if (v && !catLoad().includes(v)) { catSave([...catLoad(), v]); } inp.value = ''; redraw(); } }, inp, el('button', { type: 'submit', class: 'btn small' }, '＋ Add category'), el('button', { type: 'button', class: 'linkish', onclick: () => { catSave(TAG_BASE.slice()); redraw(); } }, 'reset to the 7 defaults')) : null,
    qs.length > 1 ? el('table', { class: 'hl-cmp hl-tgq' }, el('thead', {}, el('tr', {}, el('th'), qs.map((q) => el('th', {}, q ? (q <= 4 ? 'Q' + q : 'OT' + (q - 4)) : '–')))), el('tbody', {}, cats.filter((c) => L.some((x) => x.c === c)).map((c) => el('tr', {}, el('th', {}, c), qs.map((q) => el('td', {}, String(L.filter((x) => x.c === c && x.q === q).reduce((a, x) => a + x.p, 0)))))))) : null,
    L.length ? el('details', { class: 'hl-tgall', open: tagListOpen || null, ontoggle: (e) => { tagListOpen = e.target.open; } }, el('summary', {}, `Every tag (${L.length}) — tap ✕ to delete one`), el('ol', {}, L.map((x, i) => ({ x, i })).reverse().map(({ x, i }) => el('li', {}, el('span', {}, `${x.c} +${x.p}${x.q ? ` · Q${x.q} ${x.k || ''}` : ''}`), el('button', { type: 'button', class: 'linkish', 'aria-label': 'Delete', onclick: () => { const L2 = tagLoad(); L2.splice(i, 1); tagSave(L2); redraw(); } }, '✕')))),
      el('button', { type: 'button', class: 'linkish', onclick: () => { if (window.confirm('Delete all tags of this game?')) { tagSave([]); redraw(); } } }, 'Delete all tags of this game')) : null);
}
const confirmFree = () => true;
function tagText() { const L = tagLoad(), total = L.reduce((a, x) => a + x.p, 0); return `How they scored on us (${total} pts tagged)\n` + catLoad().map((c) => { const m = L.filter((x) => x.c === c); return m.length ? `${c}: ${m.reduce((a, x) => a + x.p, 0)} pts (${m.length})` : null; }).filter(Boolean).join('\n'); }
function alertBox(t) { const d = el('div', { class: 'hl-copied' }, el('pre', {}, t), el('button', { type: 'button', class: 'btn small', onclick: () => d.remove() }, 'Close')); document.body.append(d); }

// ---------- Our game: one page for the bench, always from Hapoel's side ----------
let wake = null, pbpOpen = false;
async function keepAwake(on) {
  try { if (on) { wake = await navigator.wakeLock.request('screen'); wake.addEventListener?.('release', () => { wake = null; }); } else { await wake?.release(); wake = null; } } catch { wake = null; }
  try { localStorage.setItem('hta-live-awake', on ? '1' : ''); } catch { /* */ }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && !wake && (() => { try { return localStorage.getItem('hta-live-awake') === '1'; } catch { return false; } })()) keepAwake(true); });
const secs = (s) => { const m = String(s || '').match(/(\d+):(\d+)/); return m ? +m[1] * 60 + +m[2] : null; };
function usView(h, g, raw, onCourt, log, st, updated) {
  const home = g.home.code === US, U = home ? g.home : g.away, O = home ? g.away : g.home, uw = home ? 'A' : 'B', ow = home ? 'B' : 'A', us = home ? 'H' : 'A';
  const tvU = t(h['TVCode' + uw]) || U.code, tvO = t(h['TVCode' + ow]) || O.code;
  const sU = Number(h['Score' + uw]) || 0, sO = Number(h['Score' + ow]) || 0, mar = sU - sO;
  const q = Number(t(h.Quarter)) || 0, rem = secs(h.RemainingPartialTime), plen = q > 4 ? 300 : 600;
  const now = q ? (q <= 4 ? (q - 1) * 600 : 2400 + (q - 5) * 300) + (plen - (rem ?? plen)) : 0;
  const fU = Number(t(h['Foults' + uw])) || 0, fO = Number(t(h['Foults' + ow])) || 0, toU = t(h['Timeouts' + uw]) ?? '–', toO = t(h['Timeouts' + ow]) ?? '–';
  const plays = log ? log.plays : [];
  const ptsOf = (ty) => (ty === '2FGM' ? 2 : ty === '3FGM' ? 3 : ty === 'FTM' ? 1 : 0);
  const since = (t0) => { let a = 0, b = 0; for (const p of plays) if (p[7] >= t0) { const v = ptsOf(p[4]); if (p[2] === us) a += v; else if (p[2]) b += v; } return [a, b]; };
  const last5 = since(Math.max(0, now - 300));
  const lastTo = [...plays].reverse().find((p) => p[4] === 'TOUT');
  const sinceTo = lastTo ? (() => { const [hs, as] = [lastTo[5], lastTo[6]]; const a = (home ? sU - hs : sU - as), b = (home ? sO - as : sO - hs); return [a, b]; })() : null;
  // current run
  let rSide = null, run = 0; for (let i = plays.length - 1; i >= 0; i--) { const v = ptsOf(plays[i][4]); if (!v) continue; if (!rSide) rSide = plays[i][2]; if (plays[i][2] !== rSide) break; run += v; }
  const lim = { 1: 2, 2: 3, 3: 4, 4: 4 }[Math.min(q || 1, 4)];
  const mm = (m) => `${Math.floor(m)}:${String(Math.round((m % 1) * 60)).padStart(2, '0')}`;
  const alerts = [];
  if (st === 'live') {
    if (run >= 6) alerts.push([rSide === us ? 'good' : 'bad', rSide === us ? `${tvU} run ${run}–0` : `${tvO} run ${run}–0 — timeout?`]);
    if (fO >= 4) alerts.push(['good', `${tvO} in the penalty (${fO} team fouls) — attack the basket`]);
    if (fU >= 4) alerts.push(['bad', `We are in the penalty (${fU} team fouls) — every foul is 2 free throws`]);
    else if (rem != null && rem <= 120 && q >= 2) alerts.push(['info', `Foul to give: ${4 - fU} before the penalty`]);
    for (const p of U.players.filter((p) => onCourt.has(p.id) && p.pf >= lim)) alerts.push(['bad', `${p.name} has ${p.pf} fouls in Q${Math.min(q, 4)}${p.pf >= 4 ? ' — one more and he is out' : ''}`]);
    for (const p of O.players.filter((p) => onCourt.has(p.id) && p.pf >= Math.max(3, lim))) alerts.push(['good', `Attack ${p.number ? '#' + p.number + ' ' : ''}${p.name} — ${p.pf} fouls`]);
    const hot = O.players.map((p) => [p, plays.filter((x) => x[3] === p.id && x[7] >= now - 300).reduce((a, x) => a + ptsOf(x[4]), 0)]).sort((a, b) => b[1] - a[1])[0];
    if (hot && hot[1] >= 6) alerts.push(['bad', `${hot[0].name} is hot: ${hot[1]} points in the last 5 minutes`]);
  }
  const fcls = (p) => (p.pf >= 5 ? 'hl-f5' : p.pf >= lim ? 'hl-f4' : p.pf >= lim - 1 ? 'hl-f3' : '');
  const pm = (v) => el('td', { class: v > 0 ? 'pos' : v < 0 ? 'neg' : '' }, `${v > 0 ? '+' : ''}${v}`);
  const ourRow = (p) => el('tr', { class: onCourt.has(p.id) ? 'hl-on' : '' }, el('td', { class: 'hl-n' }, p.number || ''), el('td', { class: 'hl-name' }, p.name), el('td', {}, mm(p.min)), el('td', {}, el('strong', {}, String(p.pts))), el('td', {}, String(p.reb)), el('td', {}, String(p.ast)), el('td', {}, String(p.tov)), el('td', { class: fcls(p) }, String(p.pf)), pm(p.pm));
  const head = ['#', 'Player', 'MIN', 'PTS', 'REB', 'AST', 'TO', 'PF', '+/-'];
  const on = U.players.filter((p) => onCourt.has(p.id)), bench = U.players.filter((p) => !onCourt.has(p.id)).sort((a, b) => b.min - a.min);
  const oOn = O.players.filter((p) => onCourt.has(p.id)), oTop = O.players.filter((p) => !onCourt.has(p.id) && (p.pts >= 8 || p.pf >= 3)).sort((a, b) => b.pts - a.pts);
  const theirRow = (p) => el('tr', { class: onCourt.has(p.id) ? 'hl-on' : '' }, el('td', { class: 'hl-n' }, p.number || ''), el('td', { class: 'hl-name' }, p.name), el('td', {}, el('strong', {}, String(p.pts))), el('td', {}, `${p.fgm3}/${p.fga3}`), el('td', {}, String(p.reb)), el('td', { class: p.pf >= 4 ? 'hl-f4' : p.pf >= 3 ? 'hl-f3' : '' }, String(p.pf)));
  const T1 = U.totals, T2 = O.totals, pc = (m, a) => (a ? Math.round(100 * m / a) + '%' : '–');
  const cmpRows = [['2P', `${T1.fgm2}/${T1.fga2} ${pc(T1.fgm2, T1.fga2)}`, `${T2.fgm2}/${T2.fga2} ${pc(T2.fgm2, T2.fga2)}`], ['3P', `${T1.fgm3}/${T1.fga3} ${pc(T1.fgm3, T1.fga3)}`, `${T2.fgm3}/${T2.fga3} ${pc(T2.fgm3, T2.fga3)}`], ['FT', `${T1.ftm}/${T1.fta}`, `${T2.ftm}/${T2.fta}`], ['Off. reb', T1.oreb, T2.oreb], ['Rebounds', T1.reb, T2.reb], ['Assists', T1.ast, T2.ast], ['Turnovers', T1.tov, T2.tov], ['Steals', T1.stl, T2.stl]];
  const names = Object.fromEntries([...U.players, ...O.players].map((p) => [p.id, p.name]));
  const recent = plays.filter((p) => !['BP', 'EP', 'EG', 'IN', 'OUT'].includes(p[4])).slice(-8).reverse();
  const awake = (() => { try { return localStorage.getItem('hta-live-awake') === '1'; } catch { return false; } })();
  // lineups tonight, from the play-by-play (every five that played together, all periods)
  let stints = null; try { let r = buildStints(g, raw.pbp); if (!r.ok) r = buildStints(g, raw.pbp, { lenient: true }); if (r.ok) stints = r.periodStints; } catch { /* lineups unavailable */ }
  const nm = Object.fromEntries([...U.players, ...O.players].map((p) => [p.id, p]));
  const short = (id) => { const n = nm[id]?.name || String(id); const w = n.split(' '); return w.length > 1 ? w.slice(1).join(' ') : n; };
  const mmss = (x) => `${Math.floor(x / 60)}:${String(Math.round(x % 60)).padStart(2, '0')}`;
  const unitsOf = (mine) => { const m = new Map(); for (const x of stints || []) { const ids = mine === 'H' ? x.home : x.away, me = mine === 'H' ? g.home.code : g.away.code, op = mine === 'H' ? g.away.code : g.home.code; const k = ids.join(','); const u = m.get(k) || { ids, secs: 0, pf: 0, pa: 0, n: 0 }; u.secs += x.secs; u.pf += x.pts[me]; u.pa += x.pts[op]; u.n++; m.set(k, u); } return [...m.values()].sort((a, b) => b.secs - a.secs); };
  const ourU = stints ? unitsOf(us) : [], theirU = stints ? unitsOf(us === 'H' ? 'A' : 'H') : [];
  const cur = stints && stints.length ? stints[stints.length - 1] : null;
  const curK = cur ? (us === 'H' ? cur.home : cur.away).join(',') : '', curO = cur ? (us === 'H' ? cur.away : cur.home).join(',') : '';
  const curS = cur ? [cur.pts[U.code], cur.pts[O.code], cur.secs] : null;
  const luRow = (u, now) => { const d = u.pf - u.pa; return el('tr', { class: now ? 'hl-now' : '' }, el('td', { class: 'hl-lu' }, now ? el('span', { class: 'hl-tag' }, 'ON NOW') : null, u.ids.map(short).join(' · ')), el('td', {}, mmss(u.secs)), el('td', {}, `${u.pf}–${u.pa}`), el('td', { class: d > 0 ? 'pos' : d < 0 ? 'neg' : '' }, el('strong', {}, `${d > 0 ? '+' : ''}${d}`))); };
  const luTab = (list, ck, n) => el('table', { class: 'hl-tab hl-lus' }, el('thead', {}, el('tr', {}, ['Lineup', 'MIN', 'Score', '+/-'].map((x) => el('th', {}, x)))), el('tbody', {}, list.slice(0, n).map((u) => luRow(u, st === 'live' && u.ids.join(',') === ck))));
  // ---- the full report, live: how we score, how they score, ratings, quarters, pairs, shooting, box scores ----
  const ot = us === 'H' ? 'A' : 'H', TY = tally(plays), A1 = TY.T[us], A2 = TY.T[ot];
  const fga = (x) => x.fga2 + x.fga3, poss = (x) => fga(x) + 0.44 * x.fta - x.oreb + x.tov;
  const pct1 = (a, b) => (b ? Math.round(1000 * a / b) / 10 : 0);
  const shotsAll = (raw.points?.Rows || []).filter((r) => /^[23]FG[AM]$/.test(t(r.ID_ACTION)) && !(Number(r.COORD_X) === -1 && Number(r.COORD_Y) === -1));
  const zoneStats = (code) => ZONES.map(([k, l]) => { const z = shotsAll.filter((r) => t(r.TEAM) === code && groupOf(zoneOf(Number(r.COORD_X), Number(r.COORD_Y), t(r.ID_ACTION).startsWith('3'))) === k); const m = z.filter((r) => t(r.ID_ACTION).endsWith('M')); return { k, l, m: m.length, a: z.length, pts: m.reduce((s2, r) => s2 + (t(r.ID_ACTION).startsWith('3') ? 3 : 2), 0) }; });
  const zU = zoneStats(t(h['CodeTeam' + uw]) || U.code), zO = zoneStats(t(h['CodeTeam' + ow]) || O.code);
  const paint = (zs) => zs.filter((z) => z.k === 'rim' || z.k === 'paint').reduce((a, z) => a + z.pts, 0);
  const how = (X, zs) => { const tot = X.pts || 1; const rows = [['2-pointers', X.fgm2 * 2, `${X.fgm2}/${X.fga2}`], ['3-pointers', X.fgm3 * 3, `${X.fgm3}/${X.fga3}`], ['Free throws', X.ftm, `${X.ftm}/${X.fta}`], ...(shotsAll.length ? [['In the paint', paint(zs), '']] : []), ['Off turnovers', X.offTO, ''], ['Second chance', X.second, '']]; return el('div', { class: 'hl-how' }, rows.map(([l, v, d], i) => el('div', { class: `hl-hr${i === 3 ? ' sep' : ''}` }, el('span', {}, l), el('span', { class: 'hl-bar' }, el('i', { style: `width:${Math.min(100, Math.round(100 * v / tot))}%` })), el('b', {}, String(v)), el('small', {}, `${Math.round(100 * v / tot)}%${d ? ' · ' + d : ''}`)))); };
  const fRows = [['Possessions', (x) => Math.round(poss(x)), 0], ['Points per 100 poss.', (x, y) => Math.round(100 * x.pts / Math.max(1, poss(x))), 1], ['Effective FG%', (x) => pct1(x.fgm2 + 1.5 * x.fgm3, fga(x)) + '%', 1], ['Turnover %', (x) => pct1(x.tov, poss(x)) + '%', -1], ['Off. rebound %', (x, y) => pct1(x.oreb, x.oreb + y.dreb) + '%', 1], ['Free-throw rate', (x) => pct1(x.ftm, fga(x)) + '%', 1], ['Assists / made FG', (x) => pct1(x.ast, x.fgm2 + x.fgm3) + '%', 1]];
  const better = (a, b, dir) => (!dir || parseFloat(a) === parseFloat(b) ? ['', ''] : (parseFloat(a) > parseFloat(b)) === dir > 0 ? ['hl-win', ''] : ['', 'hl-win']);
  const factors = el('table', { class: 'hl-cmp' }, el('thead', {}, el('tr', {}, el('th'), el('th', {}, tvU), el('th', {}, tvO))), el('tbody', {}, fRows.map(([l, f, dir]) => { const a = f(A1, A2), b = f(A2, A1), [ca, cb] = better(a, b, dir); return el('tr', {}, el('th', {}, l), el('td', { class: ca }, String(a)), el('td', { class: cb }, String(b))); })));
  const pers = Object.keys(TY.Q).map(Number).sort((a, b) => a - b);
  const quarters = el('table', { class: 'hl-cmp hl-q' }, el('thead', {}, el('tr', {}, el('th'), pers.map((n) => el('th', {}, n <= 4 ? 'Q' + n : 'OT' + (n - 4))), el('th', {}, 'Total'))),
    el('tbody', {}, [[tvU, us], [tvO, ot]].map(([l, w]) => el('tr', {}, el('th', {}, l), pers.map((n) => { const a = TY.Q[n][w], b = TY.Q[n][w === 'H' ? 'A' : 'H']; return el('td', { class: a > b ? 'hl-win' : '' }, String(a)); }), el('td', {}, el('strong', {}, String(w === us ? sU : sO)))))));
  const fl = plays.length ? flowStats(plays) : null;
  const flowP = fl ? el('p', { class: 'hl-flow' }, `Lead changes ${fl.leadChanges} · ties ${fl.ties} · our biggest lead +${fl.maxLead[us]} · theirs +${fl.maxLead[ot]} · our best run ${fl.bestRun[us]}–0 · theirs ${fl.bestRun[ot]}–0`) : null;
  // pairs on the court together (our team)
  const pairs = new Map();
  for (const x of stints || []) { const ids = us === 'H' ? x.home : x.away; for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) { const k = ids[i] + ',' + ids[j]; const e = pairs.get(k) || { a: ids[i], b: ids[j], secs: 0, pf: 0, pa: 0 }; e.secs += x.secs; e.pf += x.pts[U.code]; e.pa += x.pts[O.code]; pairs.set(k, e); } }
  const pl = [...pairs.values()].filter((e) => e.secs >= 180).sort((a, b) => (b.pf - b.pa) - (a.pf - a.pa));
  const pairT = (list) => el('table', { class: 'hl-tab hl-lus' }, el('thead', {}, el('tr', {}, ['Pair', 'MIN', 'Score', '+/-'].map((x) => el('th', {}, x)))), el('tbody', {}, list.map((e) => { const d = e.pf - e.pa; return el('tr', {}, el('td', { class: 'hl-lu' }, `${short(e.a)} + ${short(e.b)}`), el('td', {}, mmss(e.secs)), el('td', {}, `${e.pf}–${e.pa}`), el('td', { class: d > 0 ? 'pos' : d < 0 ? 'neg' : '' }, el('strong', {}, `${d > 0 ? '+' : ''}${d}`))); })));
  const conn = plays.length ? connections(plays) : [];
  const connL = (w) => el('ol', { class: 'hl-conn' }, conn.filter((c) => c.side === w).slice(0, 5).map((c) => el('li', {}, `${short(c.from)} → ${short(c.to)}`, el('b', {}, ` ${c.n}× · ${c.pts} pts`))));
  const zoneT2 = el('table', { class: 'hl-cmp' }, el('thead', {}, el('tr', {}, el('th'), el('th', {}, tvU), el('th', {}, tvO))), el('tbody', {}, ZONES.map(([k, l], i) => { const a = zU[i], b = zO[i]; return el('tr', {}, el('th', {}, l), el('td', {}, a.a ? `${a.m}/${a.a} · ${Math.round(100 * a.m / a.a)}%` : '–'), el('td', {}, b.a ? `${b.m}/${b.a} · ${Math.round(100 * b.m / b.a)}%` : '–')); })));
  let extra = null;
  try {
    const E = liveExtras(plays, g), a = E[us], b = E[ot], mmssX = (x) => `${Math.floor(x / 60)}:${String(Math.round(x % 60)).padStart(2, '0')}`;
    const rowsE = [['Turnovers', A1.tov, A2.tov, -1], ['  · live-ball (stolen)', a.ltov, b.ltov, -1], ['  · dead-ball', a.dtov, b.dtov, -1], ['Points off live-ball TOs', a.ptsL, b.ptsL, 1], ['Points off dead-ball TOs', a.ptsD, b.ptsD, 1], ['Fast-break points (est.)', a.fb, b.fb, 1], ['Second-chance points', A1.second, A2.second, 1], ['Bench points', a.bench, b.bench, 1], ['Steals', A1.stl, A2.stl, 1], ['Blocks', A1.blk, A2.blk, 1], ['Fouls', A1.pf, A2.pf, -1], ['Free-throw attempts', A1.fta, A2.fta, 1], ['Biggest lead', a.big, b.big, 1], ['Time leading', mmssX(a.lead), mmssX(b.lead), 0]];
    extra = el('div', { class: 'hl-card', id: 'hl-ext' }, el('h3', {}, 'Turnovers, transition & more'), el('table', { class: 'hl-cmp' }, el('thead', {}, el('tr', {}, el('th'), el('th', {}, tvU), el('th', {}, tvO))), el('tbody', {}, rowsE.map(([l, x, y, dir]) => { const nx = parseFloat(x), ny = parseFloat(y), win = dir && nx !== ny ? ((nx > ny) === dir > 0 ? 0 : 1) : -1; return el('tr', { class: l.startsWith('  ') ? 'hl-subrow' : '' }, el('th', {}, l.trim()), el('td', { class: win === 0 ? 'hl-win' : '' }, String(x)), el('td', { class: win === 1 ? 'hl-win' : '' }, String(y))); }))),
      el('p', { class: 'muted small' }, 'Live-ball = the turnover was a steal (the ball stays live, they can run). Fast-break points = a basket within 8 seconds of a defensive rebound or steal (estimate from the play-by-play).'));
  } catch { extra = null; }
  const report = el('div', { class: 'hl-report' },
    el('nav', { class: 'hl-jump' }, [['hl-how', 'How we score'], ['hl-ext', 'Turnovers'], ['hl-fac', 'Ratings'], ['hl-qq', 'Quarters'], ['hl-lu', 'Lineups'], ['hl-pairs', 'Pairs'], ['hl-zones', 'Shooting'], ['hl-box', 'Box scores'], ['hl-pbp', 'Play-by-play']].map(([id, l]) => el('a', { href: '#' + id }, l))),
    el('div', { class: 'hl-grid2', id: 'hl-how' }, el('div', { class: 'hl-card' }, el('h3', {}, `How we score — ${sU}`), how(A1, zU)), el('div', { class: 'hl-card' }, el('h3', {}, `How they score on us — ${sO}`), how(A2, zO))),
    el('div', { class: 'hl-grid2' }, el('div', { class: 'hl-card', id: 'hl-fac' }, el('h3', {}, 'Ratings & four factors'), factors), el('div', { class: 'hl-card', id: 'hl-qq' }, el('h3', {}, 'Quarter by quarter'), quarters, flowP)), extra);
  const lineups = stints ? el('div', { class: 'hl-card', id: 'hl-lu' }, el('h3', {}, 'Lineups tonight'),
    st === 'live' && curS ? (() => { const tot = ourU.find((u) => u.ids.join(',') === curK); const sg = (x) => `${x > 0 ? '+' : ''}${x}`; return el('p', { class: 'hl-curlu' }, el('b', {}, 'Our five right now: '), `${ourU.length && tot ? tot.ids.map(short).join(' · ') : ''} — since the last change ${mmss(curS[2])}, ${curS[0]}–${curS[1]} (${sg(curS[0] - curS[1])})${tot ? ` · tonight together ${mmss(tot.secs)}, ${tot.pf}–${tot.pa} (${sg(tot.pf - tot.pa)})` : ''}`); })() : null,
    el('div', { class: 'hl-grid2' }, el('div', {}, el('h4', {}, `${tvU} — every five used`), luTab(ourU, curK, 12)), el('div', {}, el('h4', {}, `${tvO} — their most used fives`), luTab(theirU, curO, 6))),
    el('p', { class: 'muted small' }, 'Built from the official play-by-play: minutes and score while each five was on the court together.')) : el('div', { class: 'hl-card' }, el('h3', {}, 'Lineups tonight'), el('p', { class: 'muted' }, st === 'live' ? 'Lineups appear after the first substitutions are in the feed.' : 'Lineups appear once the game starts.'));
  return [el('section', { class: `hl ${st === 'live' ? 'is-live' : ''}` },
    el('div', { class: 'hl-top' }, el('a', { href: IL ? '../index.html' : 'index.html', class: 'lb-back' }, '← Hapoel'), st === 'live' ? el('span', { class: 'live-dot big' }, 'LIVE') : el('span', { class: 'lb-st' }, st === 'final' ? 'FINAL' : 'NOT STARTED'),
      el('span', { class: 'lb-upd' }, `Updated ${updated.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}${st === 'live' ? ' · every 15 s' : ''}`),
      el('span', { class: 'hl-btns' }, el('button', { type: 'button', class: 'btn ghost small', onclick: () => tick() }, '↻ Now'), el('button', { type: 'button', class: `btn ghost small${awake ? ' on' : ''}`, 'aria-pressed': String(awake), onclick: async (e) => { await keepAwake(!wake); e.target.classList.toggle('on', !!wake); e.target.setAttribute('aria-pressed', String(!!wake)); } }, '☀ Keep screen on'), el('button', { type: 'button', class: 'btn ghost small', onclick: () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.()) }, '⛶ Full screen'))),
    el('div', { class: 'hl-score' },
      el('div', { class: 'hl-t us' }, crest(U.code, 54), el('b', {}, tvU), el('span', { class: 'hl-pts' }, String(sU))),
      el('div', { class: 'hl-mid' }, el('span', { class: `hl-mar ${mar > 0 ? 'up' : mar < 0 ? 'dn' : ''}` }, mar > 0 ? `+${mar}` : mar < 0 ? String(mar) : 'TIED'), el('span', { class: 'hl-clock' }, st === 'live' ? `${quarterName(h)} · ${t(h.RemainingPartialTime) || ''}` : st === 'final' ? 'Final' : '')),
      el('div', { class: 'hl-t' }, el('span', { class: 'hl-pts' }, String(sO)), el('b', {}, tvO), crest(O.code, 54))),
    el('div', { class: 'hl-chips' },
      el('span', { class: `hl-chip ${fU >= 4 ? 'bad' : ''}` }, el('small', {}, 'Our team fouls'), el('b', {}, String(fU))), el('span', { class: 'hl-chip' }, el('small', {}, 'Our timeouts left'), el('b', {}, String(toU))),
      el('span', { class: 'hl-chip' }, el('small', {}, 'Last 5 min'), el('b', {}, `${last5[0]}–${last5[1]}`)), sinceTo ? el('span', { class: 'hl-chip' }, el('small', {}, 'Since last timeout'), el('b', {}, `${sinceTo[0]}–${sinceTo[1]}`)) : null,
      el('span', { class: `hl-chip ${fO >= 4 ? 'good' : ''}` }, el('small', {}, `${tvO} team fouls`), el('b', {}, String(fO))), el('span', { class: 'hl-chip' }, el('small', {}, `${tvO} timeouts left`), el('b', {}, String(toO)))),
    alerts.length ? el('ul', { class: 'hl-alerts' }, alerts.map(([k, x]) => el('li', { class: k }, x))) : null,
    (() => { const pq = tagCtx.q; tagCtx = { q, clock: t(h.RemainingPartialTime) || '' }; if (pq && q && pq !== q && tagLoad().length) tagSync('save').then(() => { const o = document.getElementById('hl-tags'); if (o) o.replaceWith(tagPanel()); }); try { return tagPanel(); } catch { return null; } })(),
    el('div', { class: 'hl-grid' },
      el('div', { class: 'hl-card' }, el('h3', {}, `${tvU} — on the court`), el('table', { class: 'hl-tab us' }, el('thead', {}, el('tr', {}, head.map((x) => el('th', {}, x)))), el('tbody', {}, on.map(ourRow))),
        el('h4', {}, 'Bench'), el('table', { class: 'hl-tab us small' }, el('tbody', {}, bench.map(ourRow)))),
      el('div', { class: 'hl-side' },
        el('div', { class: 'hl-card' }, el('h3', {}, `${tvO} — on the court`), el('table', { class: 'hl-tab' }, el('thead', {}, el('tr', {}, ['#', 'Player', 'PTS', '3P', 'REB', 'PF'].map((x) => el('th', {}, x)))), el('tbody', {}, oOn.map(theirRow))),
          oTop.length ? [el('h4', {}, 'Watch on their bench'), el('table', { class: 'hl-tab small' }, el('tbody', {}, oTop.map(theirRow)))] : null),
        el('div', { class: 'hl-card' }, el('h3', {}, 'Team numbers'), el('table', { class: 'hl-cmp' }, el('thead', {}, el('tr', {}, el('th'), el('th', {}, tvU), el('th', {}, tvO))), el('tbody', {}, cmpRows.map(([l, a, b]) => el('tr', {}, el('th', {}, l), el('td', {}, String(a)), el('td', {}, String(b))))))))),
    report,
    lineups,
    el('div', { class: 'hl-grid2', id: 'hl-pairs' }, el('div', { class: 'hl-card' }, el('h3', {}, 'Our pairs on the court'), pl.length ? [el('h4', {}, 'Best together'), pairT(pl.slice(0, 6)), pl.length > 6 ? [el('h4', {}, 'Struggling together'), pairT(pl.slice(-3).reverse())] : null] : el('p', { class: 'muted' }, 'Pairs appear after 3 minutes together on the court.')),
      el('div', { class: 'hl-card' }, el('h3', {}, 'Best connections (assist → basket)'), el('h4', {}, tvU), connL(us), el('h4', {}, tvO), connL(ot))),
    el('div', { class: 'hl-card', id: 'hl-zones' }, el('h3', {}, 'Shooting by zone'), shotsAll.length ? zoneT2 : el('p', { class: 'muted' }, 'Shot locations not in the feed yet.')),
    el('div', { class: 'hl-card', id: 'hl-box' }, el('h3', {}, `Box score — ${titleCase(U.name || tvU)}`), boxTable(U, onCourt), el('h3', { style: 'margin-top:16px' }, `Box score — ${titleCase(O.name || tvO)}`), boxTable(O, onCourt)),
    recent.length ? el('div', { class: 'hl-card', id: 'hl-pbp' }, el('h3', {}, 'Last plays'), el('ol', { class: 'hl-plays' }, recent.map((p) => el('li', { class: p[2] === us ? 'us' : '' }, el('span', {}, `${p[0] <= 4 ? 'Q' + p[0] : 'OT' + (p[0] - 4)} ${p[1]}`), el('b', {}, p[2] === us ? tvU : p[2] ? tvO : ''), ` ${p[3] ? names[p[3]] || '' : ''} ${LABEL[p[4]] || p[4]}`, el('span', { class: 'hl-sc' }, home ? `${p[5]}–${p[6]}` : `${p[6]}–${p[5]}`)))),
      el('details', { class: 'hl-all', open: pbpOpen || null, ontoggle: (e) => { pbpOpen = e.target.open; } }, el('summary', {}, `Whole play-by-play (${plays.length} plays)`), el('ol', { class: 'hl-plays' }, plays.filter((p) => !['BP', 'EP', 'EG', 'IN', 'OUT'].includes(p[4])).slice().reverse().map((p) => el('li', { class: p[2] === us ? 'us' : '' }, el('span', {}, `${p[0] <= 4 ? 'Q' + p[0] : 'OT' + (p[0] - 4)} ${p[1]}`), el('b', {}, p[2] === us ? tvU : p[2] ? tvO : ''), ` ${p[3] ? names[p[3]] || '' : ''} ${LABEL[p[4]] || p[4]}`, el('span', { class: 'hl-sc' }, home ? `${p[5]}–${p[6]}` : `${p[6]}–${p[5]}`)))))) : null,
    el('p', { class: 'hl-links' }, IL ? null : [el('a', { href: `live.html?game=${selected}` }, 'Full game view'), ' · '], el('a', { href: `${LIVEPAGE()}?game=${selected}&view=half&q=1-2` }, 'Halftime report'), ' · ', el('a', { href: `${LIVEPAGE()}?game=${selected}&view=half&q=3-4` }, '2nd half report'), ' · ', el('a', { href: `${LIVEPAGE()}?game=${selected}&view=half&q=all` }, 'Post-game report'), IL ? null : [' · ', el('a', { href: 'bench.html' }, 'Bench mode (manual)')]))];
}
function usPick() {
  // Hapoel's game: the one in progress or the next one (anything that tipped off less than 4 hours ago counts as now).
  const mine = CFG.schedule.filter((x) => x.h.code === US || x.a.code === US).sort((a, b) => new Date(a.utc || 8.64e15) - new Date(b.utc || 8.64e15));
  return mine.find((x) => !x.utc || new Date(x.utc).getTime() > Date.now() - 4 * 3600000) || null;
}
function usWaiting(x) {
  const opp = x ? (x.h.code === US ? x.a : x.h) : null, homeG = x && x.h.code === US;
  const left = x?.utc ? new Date(x.utc).getTime() - Date.now() : null;
  const cd = left == null ? '' : left <= 0 ? 'Tip-off — waiting for the live feed…' : `${Math.floor(left / 86400000) ? Math.floor(left / 86400000) + 'd ' : ''}${Math.floor(left / 3600000) % 24}h ${String(Math.floor(left / 60000) % 60).padStart(2, '0')}m`;
  return el('section', { class: 'hl' },
    el('div', { class: 'hl-top' }, el('a', { href: IL ? '../index.html' : 'index.html', class: 'lb-back' }, '← Hapoel'), el('span', { class: 'lb-st' }, x ? `Rd ${x.r} · ${when(x.utc)}` : 'NO GAME SCHEDULED'), el('span', { class: 'lb-upd' }, 'Opens by itself at tip-off — leave it open')),
    x ? el('div', { class: 'hl-score' }, el('div', { class: 'hl-t us' }, crest(US, 54), el('b', {}, 'Hapoel')), el('div', { class: 'hl-mid' }, el('span', { class: 'hl-mar' }, homeG ? 'vs' : 'at'), el('span', { class: 'hl-clock' }, cd)), el('div', { class: 'hl-t' }, el('b', {}, titleCase(opp.name || opp.code)), crest(opp.code, 54))) : el('p', { class: 'muted' }, 'No Hapoel EuroLeague game in the schedule right now.'),
    x?.venue ? el('p', { class: 'muted', style: 'text-align:center' }, x.venue) : null,
    el('div', { class: 'hl-prep' }, (IL ? [['gameday-next.html', 'Game-day pack'], ['matchup-planner.html', 'Matchup planner'], ['../pregame-report.html?lg=il', 'Pre-game report'], ['../hapoel-live.html?stay', 'EuroLeague live page']] : [['gameday-next.html', 'Game-day pack'], ['strategy.html', 'Strategy'], ['matchup-planner.html', 'Matchup planner'], ['bench.html', 'Bench mode (manual)'], ['il/hapoel-live.html?stay', 'Winner League live page']]).map(([u, l]) => el('a', { class: 'btn ghost', href: u }, l))),
    el('p', { class: 'muted small', style: 'text-align:center' }, IL ? 'Winner League: live numbers come from the league’s own live stats (basket.co.il) once the game starts. Your manual tags below work either way.' : 'EuroLeague games come from the official live feed. For Winner League games open the Winner League live page.'),
    x ? (() => { tagCtx = { q: 0, clock: '' }; try { return tagPanel(); } catch { return null; } })() : null);
}

// ---------- Run ----------
async function tick() {
  clearTimeout(timer);
  let next = 60000;
  try {
    if (selected) {
      let raw, cachedAt = null;
      try { raw = await loadGame(selected); if (raw?.header && t(raw.header.TeamA)) { try { localStorage.setItem('hta-live-' + selected, JSON.stringify({ at: Date.now(), raw })); } catch { /* storage full or blocked */ } } }
      catch (err) { const c = (() => { try { return JSON.parse(localStorage.getItem('hta-live-' + selected) || 'null'); } catch { return null; } })(); if (!c) { if (US && IL) { raw = { header: null }; offlineErr = err; } else throw err; } else { raw = c.raw; cachedAt = c.at; offlineErr = err; } }
      if (US && (!raw.header || !t(raw.header.TeamA))) { host.replaceChildren(usWaiting(CFG.schedule.find((y) => y.c === selected))); if (IL && offlineErr) { host.prepend(el('p', { class: 'note-warn lv-offline' }, `The Winner League live stats can't be reached from this page right now (${offlineErr.message}). Your manual tags work anyway; the page keeps trying.`)); offlineErr = null; next = 30000; } }
      else if (!raw.header || !t(raw.header.TeamA)) {
        const x = CFG.schedule.find((y) => y.c === selected);
        host.replaceChildren(el('section', { class: 'live-board' },
          el('div', { class: 'lb-top' }, el('a', { href: IL ? 'hapoel-live.html' : 'live.html', class: 'lb-back' }, IL ? '← Our live page' : '← All games'), el('span', { class: 'lb-st' }, x ? when(x.utc) : 'NOT STARTED'), el('span', { class: 'lb-upd' }, 'This page checks for tip-off every minute')),
          x ? el('div', { class: 'scoreboard' },
            el('div', { class: 'sb-team' }, CFG.crests[x.h.code] ? el('span', { class: 'sb-crest' }, el('img', { src: CFG.crests[x.h.code], alt: '' })) : null, el('span', { class: 'sb-name' }, titleCase(x.h.name)), el('span', { class: 'muted-w' }, 'Home')),
            el('div', { class: 'sb-score' }, el('span', { class: 'dash' }, 'vs'), el('small', {}, x.venue || '')),
            el('div', { class: 'sb-team' }, CFG.crests[x.a.code] ? el('span', { class: 'sb-crest' }, el('img', { src: CFG.crests[x.a.code], alt: '' })) : null, el('span', { class: 'sb-name' }, titleCase(x.a.name)), el('span', { class: 'muted-w' }, 'Away'))) : el('p', {}, 'This game is not in the live feed yet.')));
      }
      else {
        host.replaceChildren(...gameView(selected, raw, cachedAt ? new Date(cachedAt) : new Date()).filter(Boolean));
        if (cachedAt) { host.prepend(el('p', { class: 'note-warn lv-offline' }, `No connection (${offlineErr?.message || 'offline'}). Showing the last numbers received at ${new Date(cachedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}. Trying again every 10 seconds.`)); next = 10000; }
        else if (status(raw.header) === 'live') next = 15000; else if (status(raw.header) === 'final') next = 0;
      }
    } else if (US) {
      host.replaceChildren(usWaiting(null)); next = 0;
    } else {
      await loadList();
      host.replaceChildren(...listView());
      if ([...headers.values()].some((h) => status(h) === 'live')) next = 30000;
    }
  } catch (e) {
    host.querySelector(':scope > .lv-offline')?.remove();
    host.prepend(el('p', { class: 'note-warn lv-offline' }, `Could not reach the ${IL ? 'Winner League live stats' : 'EuroLeague live feed'} (${e.message}). The numbers below stay as they were; trying again shortly.`));
    next = 20000;
  }
  if (next) timer = setTimeout(() => (document.hidden ? document.addEventListener('visibilitychange', tick, { once: true }) : tick()), next);
}
let offlineErr = null;
// "Live — our game" opens whichever competition Hapoel plays next (EuroLeague or Winner League).
if (US && CFG0.other?.utc && !new URLSearchParams(location.search).get('game') && !new URLSearchParams(location.search).has('stay')) {
  const mine = usPick(), o = new Date(CFG0.other.utc).getTime();
  if (o > Date.now() - 4 * 3600000 && (!mine?.utc || o < new Date(mine.utc).getTime())) location.replace(IL ? '../hapoel-live.html' : 'il/hapoel-live.html');
}
selected = Number(new URLSearchParams(location.search).get('game')) || (US ? usPick()?.c ?? null : null);
tick();
