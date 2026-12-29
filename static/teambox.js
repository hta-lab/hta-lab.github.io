// Team season box score: cumulative player stats for one team, with game filters.
(function () {
  'use strict';
  const root = document.getElementById('teambox-app');
  const dataEl = document.getElementById('teambox-data');
  if (!root || !dataEl) return;
  const D = JSON.parse(dataEl.textContent);
  const el = (tag, attrs = {}, ...kids) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'class') n.className = v; else if (k.startsWith('on')) n.addEventListener(k.slice(2), v); else if (v != null && v !== false) n.setAttribute(k, v === true ? '' : v);
    }
    for (const k of kids.flat(Infinity)) if (k != null) n.append(k.nodeType ? k : document.createTextNode(String(k)));
    return n;
  };
  const K = D.keys, ix = Object.fromEntries(K.map((k, i) => [k, i]));
  const f1 = (v) => (v == null || !Number.isFinite(v) ? '–' : v.toFixed(1));
  const pct = (m, a) => (a > 0 ? 100 * m / a : null);
  const S = { filter: 'all', mode: 'total', sort: 'min', dir: -1, pick: null, open: false };
  const FILTERS = [['all', 'All games'], ['home', 'Home'], ['away', 'Away'], ['wins', 'Wins'], ['losses', 'Losses']];
  const keep = (g, i) => S.pick ? S.pick.has(i) : S.filter === 'all' || (S.filter === 'home' && g.h) || (S.filter === 'away' && !g.h) || (S.filter === 'wins' && g.w) || (S.filter === 'losses' && !g.w);

  // [key, label, kind]  kind: c = count (per-mode), p = percentage, i = integer, m = minutes, s = signed
  const COLS = [['gp', 'GP', 'i'], ['gs', 'GS', 'i'], ['min', 'MIN', 'm'], ['pts', 'PTS', 'c'],
    ['fgm2', '2PM', 'c'], ['fga2', '2PA', 'c'], ['p2', '2P%', 'p'], ['fgm3', '3PM', 'c'], ['fga3', '3PA', 'c'], ['p3', '3P%', 'p'],
    ['fgm', 'FGM', 'c'], ['fga', 'FGA', 'c'], ['pfg', 'FG%', 'p'], ['ftm', 'FTM', 'c'], ['fta', 'FTA', 'c'], ['pft', 'FT%', 'p'],
    ['oreb', 'ORB', 'c'], ['dreb', 'DRB', 'c'], ['reb', 'REB', 'c'], ['ast', 'AST', 'c'], ['stl', 'STL', 'c'], ['tov', 'TOV', 'c'],
    ['blk', 'BLK', 'c'], ['blka', 'BLKA', 'c'], ['pf', 'PF', 'c'], ['fd', 'FD', 'c'], ['pm', '+/-', 's'], ['pir', 'PIR', 'c']];

  function aggregate() {
    const by = new Map(), games = D.games.filter((g, i) => keep(g, i));
    const team = { gp: games.length, gs: 0, min: 0, pm: 0, s: new Array(K.length).fill(0) };
    for (const g of games) {
      team.min += g.min; team.pm += g.pm; g.team.forEach((v, i) => { team.s[i] += v; });
      for (const row of g.p) {
        const [id, st, min, pm, ...vals] = row;
        if (!by.has(id)) by.set(id, { id, gp: 0, gs: 0, min: 0, pm: 0, s: new Array(K.length).fill(0) });
        const r = by.get(id); r.gp++; r.gs += st; r.min += min; r.pm += pm; vals.forEach((v, i) => { r.s[i] += v; });
      }
    }
    return { rows: [...by.values()].map(derive), team: derive(team), games: games.length };
  }
  function derive(r) {
    const s = (k) => r.s[ix[k]];
    const fgm = s('fgm2') + s('fgm3'), fga = s('fga2') + s('fga3');
    return { id: r.id, gp: r.gp, gs: r.gs, min: r.min, pm: r.pm, fgm, fga,
      ...Object.fromEntries(K.map((k) => [k, s(k)])),
      p2: pct(s('fgm2'), s('fga2')), p3: pct(s('fgm3'), s('fga3')), pfg: pct(fgm, fga), pft: pct(s('ftm'), s('fta')) };
  }
  const val = (x, [k, , kind]) => {
    const v = x[k];
    if ((kind === 'c' || kind === 'm' || kind === 's') && S.mode === 'game') return x.gp ? v / x.gp : 0;
    return v;
  };
  const text = (x, c) => {
    const v = val(x, c), kind = c[2];
    if (kind === 'i') return v === '–' ? '–' : String(v);
    if (kind === 'p') return f1(v);
    if (kind === 's') { const n = S.mode === 'game' ? v : Math.round(v); return (n > 0 ? '+' : n < 0 ? '−' : '') + (S.mode === 'game' ? Math.abs(n).toFixed(1) : Math.abs(n)); }
    if (kind === 'm') return S.mode === 'game' ? f1(v) : String(Math.round(v));
    return S.mode === 'game' ? f1(v) : String(v);
  };

  const pill = (opts, cur, on, label) => {
    const g = el('div', { class: 'tabs', role: 'group', 'aria-label': label }, opts.map(([k, l]) => el('button', { type: 'button', 'aria-pressed': k === cur ? 'true' : 'false', onclick: (e) => {
      on(k); g.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', b === e.currentTarget)); draw();
    } }, l)));
    return g;
  };
  const body = el('div');
  // choose specific games
  const order = D.games.map((g, i) => i).sort((a, b) => String(D.games[b].d).localeCompare(String(D.games[a].d)));
  const fmtD = (d) => { const t = new Date(String(d).slice(0, 10) + 'T12:00:00'); return isNaN(t) ? String(d || '') : t.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }); };
  const pickBox = el('div', { class: 'lu-games' });
  let filterPills;
  const setPick = (list) => { S.pick = list === null ? null : new Set(list); if (S.pick) filterPills.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', 'false')); fillPick(); draw(); };
  function fillPick() {
    const n = S.pick ? S.pick.size : D.games.filter((g, i) => keep(g, i)).length;
    pickBox.replaceChildren(
      el('div', { class: 'lu-sub' }, el('strong', {}, 'Choose games'), el('span', { class: 'muted small' }, ` ${n} of ${D.games.length} games`),
        el('button', { type: 'button', class: 'btn ghost small', onclick: () => { S.open = !S.open; fillPick(); } }, S.open ? 'Hide games' : 'Pick games')),
      S.open ? el('div', {},
        el('div', { class: 'lu-quick' }, [['All', () => setPick(order)], ['None', () => setPick([])], ['Last 3', () => setPick(order.slice(0, 3))], ['Last 5', () => setPick(order.slice(0, 5))], ['Last 10', () => setPick(order.slice(0, 10))],
          ['Wins', () => setPick(order.filter((i) => D.games[i].w))], ['Losses', () => setPick(order.filter((i) => !D.games[i].w))], ['Home', () => setPick(order.filter((i) => D.games[i].h))], ['Away', () => setPick(order.filter((i) => !D.games[i].h))]]
          .map(([l, f]) => el('button', { type: 'button', class: 'btn ghost small', onclick: f }, l))),
        el('div', { class: 'lu-glist' }, order.map((i) => {
          const g = D.games[i], on = keep(g, i), sc = g.f != null ? `${g.f}–${g.a}` : (g.pm > 0 ? '+' : '') + g.pm;
          return el('label', { class: 'lu-g' + (on ? ' on' : '') }, el('input', { type: 'checkbox', checked: on, onchange: (e) => {
            const cur = S.pick ? new Set(S.pick) : new Set(order.filter((j) => keep(D.games[j], j))); if (e.target.checked) cur.add(i); else cur.delete(i); setPick([...cur]);
          } }), el('span', { class: 'lu-gd' }, fmtD(g.d)), el('span', {}, `${g.h ? 'vs' : 'at'} ${g.on || g.o}`), el('span', { class: g.w ? 'pos' : 'neg' }, `${g.w ? 'W' : 'L'} ${sc}`));
        }))) : '');
  }
  filterPills = pill(FILTERS, S.filter, (k) => { S.filter = k; S.pick = null; fillPick(); }, 'Games');
  root.replaceChildren(el('div', { class: 'tb-controls' },
    filterPills,
    pill([['total', 'Totals'], ['game', 'Per game']], S.mode, (k) => { S.mode = k; }, 'Per mode'),
    el('button', { type: 'button', class: 'btn small', onclick: (e) => picture(e.currentTarget) }, 'Download as picture')), pickBox, body);
  fillPick();

  function draw() {
    const { rows, team, games } = aggregate();
    const col = COLS.find((c) => c[0] === S.sort);
    rows.sort((a, b) => S.dir * ((val(a, col) ?? -1) - (val(b, col) ?? -1)) || b.min - a.min);
    const head = el('tr', {}, el('th', { scope: 'col' }, 'Player'), COLS.map((c) => el('th', { scope: 'col', class: 'num', 'aria-sort': S.sort === c[0] ? (S.dir < 0 ? 'descending' : 'ascending') : null },
      el('button', { type: 'button', onclick: () => { if (S.sort === c[0]) S.dir = -S.dir; else { S.sort = c[0]; S.dir = -1; } draw(); } }, c[1]))));
    const tr = (x, name, cls) => el('tr', { class: cls || null }, el('td', {}, name), COLS.map((c) => el('td', { class: 'num' + (S.sort === c[0] ? ' sorted' : '') }, text(x, c))));
    const sum = { ...team, gs: '' };
    body.replaceChildren(
      games ? el('div', { class: 'scroll tb-scroll' }, el('table', { class: 'tb-table' }, el('thead', {}, head),
        el('tbody', {}, rows.map((x) => tr(x, el('a', { href: D.players[x.id]?.[1] || '#' }, D.players[x.id]?.[0] || x.id)))),
        el('tfoot', {}, tr({ ...sum, gs: '–' }, el('strong', {}, `Team totals (${games} game${games === 1 ? '' : 's'})`), 'tb-total'))))
        : el('p', { class: 'muted' }, 'No games match this filter yet.'),
      el('p', { class: 'muted small' }, 'Team totals are the official team line from each box score (they include team rebounds, so they can be a little higher than the players’ sum). Click a column to sort from highest to lowest; click again to flip.'));
  }
  // ---------- "Download as picture": the whole table as it is set now (filter, totals/per game, sort), every column ----------
  async function picture(btn) {
    const old = btn.textContent; btn.disabled = true; btn.textContent = 'Making the picture…';
    try {
      try { await document.fonts?.ready; } catch { /* no font API */ }
      const { rows, team, games } = aggregate();
      const col = COLS.find((c) => c[0] === S.sort);
      rows.sort((a, b) => S.dir * ((val(a, col) ?? -1) - (val(b, col) ?? -1)) || b.min - a.min);
      const F = getComputedStyle(document.body).fontFamily || 'Arial, sans-serif';
      const hF = getComputedStyle(document.querySelector('h1') || document.body).fontFamily || F;
      const NW = 300, CW = 66, RH = 46, PAD = 40, HEAD = 190, TH = 46, FOOT = 64;
      const W = PAD * 2 + NW + CW * COLS.length, H = HEAD + TH + RH * (rows.length + 1) + FOOT;
      const k = 2, cv = document.createElement('canvas'); cv.width = W * k; cv.height = H * k;
      const c = cv.getContext('2d'); c.scale(k, k);
      c.fillStyle = '#ffffff'; c.fillRect(0, 0, W, H);
      const g = c.createRadialGradient(W * 0.82, 0, 10, W * 0.82, 0, W * 0.9); g.addColorStop(0, '#F0243C'); g.addColorStop(0.45, '#D7102A'); g.addColorStop(1, '#6E0010');
      c.fillStyle = g; c.fillRect(0, 0, W, HEAD - 24);
      const title = (document.querySelector('h1')?.textContent || 'Team').trim();
      const fl = S.pick ? 'Picked games' : FILTERS.find((x) => x[0] === S.filter)?.[1] || '';
      c.fillStyle = '#ffffff'; c.font = `800 16px ${F}`; c.fillText('SEASON BOX SCORE', PAD, 50);
      c.font = `400 64px ${hF}`; c.fillText(title.toUpperCase(), PAD, 118);
      c.font = `600 20px ${F}`; c.fillText(`${fl} · ${S.mode === 'game' ? 'Per game' : 'Totals'} · ${games} game${games === 1 ? '' : 's'} · sorted by ${col?.[1] || 'MIN'}`, PAD, 150);
      let y = HEAD;
      c.fillStyle = '#15171C'; c.fillRect(PAD, y, W - PAD * 2, TH);
      c.font = `800 15px ${F}`; c.fillStyle = '#ffffff'; c.textAlign = 'left'; c.fillText('PLAYER', PAD + 14, y + 29);
      c.textAlign = 'center'; COLS.forEach((cc, i) => { c.fillStyle = cc[0] === S.sort ? '#FF6B7A' : '#ffffff'; c.fillText(cc[1], PAD + NW + CW * i + CW / 2, y + 29); });
      y += TH;
      const line = (x, name, total, zebra) => {
        if (total) { c.fillStyle = '#D7102A'; c.fillRect(PAD, y, W - PAD * 2, RH); } else if (zebra) { c.fillStyle = '#F6F3F2'; c.fillRect(PAD, y, W - PAD * 2, RH); }
        const sx = COLS.findIndex((cc) => cc[0] === S.sort); if (sx >= 0 && !total) { c.fillStyle = 'rgba(215,16,42,.07)'; c.fillRect(PAD + NW + CW * sx, y, CW, RH); }
        c.textAlign = 'left'; c.fillStyle = total ? '#ffffff' : '#15171C'; c.font = `${total ? 800 : 700} 18px ${F}`;
        let nm = name; while (c.measureText(nm).width > NW - 24 && nm.length > 3) nm = nm.slice(0, -2) + '…';
        c.fillText(nm, PAD + 14, y + 29);
        c.textAlign = 'center'; COLS.forEach((cc, i) => { c.font = `${total || cc[0] === S.sort ? 800 : 500} 17px ${F}`; c.fillText(text(x, cc), PAD + NW + CW * i + CW / 2, y + 29); });
        y += RH;
      };
      rows.forEach((x, i) => line(x, D.players[x.id]?.[0] || x.id, false, i % 2 === 1));
      line({ ...team, gs: '–' }, `Team totals (${games} game${games === 1 ? '' : 's'})`, true, false);
      c.textAlign = 'left'; c.fillStyle = '#5A5E66'; c.font = `500 15px ${F}`;
      c.fillText('Prepared by Danny Danieli, Head of Scouting. Confidential: staff only.', PAD, H - 26);
      const name = `season-box-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}-${S.pick ? 'picked' : S.filter}-${S.mode === 'game' ? 'per-game' : 'totals'}.png`;
      const blob = await new Promise((r) => cv.toBlob(r, 'image/png'));
      if (!blob) throw new Error('no image');
      const file = new File([blob], name, { type: 'image/png' });
      if (navigator.canShare && navigator.canShare({ files: [file] }) && /iPhone|iPad|Android/i.test(navigator.userAgent)) { try { await navigator.share({ files: [file] }); return; } catch { /* fall back to download */ } }
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    } catch (e) { btn.textContent = 'Could not make the picture'; await new Promise((r) => setTimeout(r, 2500)); }
    finally { btn.disabled = false; btn.textContent = old; }
  }
  draw();
})();
