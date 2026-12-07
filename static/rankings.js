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
          el('button', { type: 'button', class: 'btn', onclick: () => window.print() }, 'Download as PDF'),
          el('button', { type: 'button', class: 'btn ghost', onclick: (e) => savePng(e.currentTarget) }, 'Save as picture')),
        el('section', { class: 'card rk-card' },
          el('div', { class: 'rk-top' },
            el('h2', {}, S.side === 'opp' ? 'Opponent stats' : 'Team stats', el('small', {}, S.mode === 'game' ? ' · per game' : ' · per 100 possessions')),
            el('div', { class: 'rk-legend' }, el('span', { class: 'rk-b g' }, '1–' + Math.round(N * 0.2)), el('span', { class: 'rk-b y' }, (Math.round(N * 0.2) + 1) + '–' + Math.round(N * 0.4)), el('span', { class: 'rk-b r' }, (N - Math.round(N * 0.2) + 1) + '–' + N), el('span', { class: 'muted' }, 'league rank'))),
          el('p', { class: 'muted small rk-what' }, what),
          el('div', { class: 'rk-scroll' }, el('table', { class: 'rk-table' }, el('thead', {}, head), el('tbody', {}, body))),
          el('p', { class: 'muted small' }, D.note)));
    }
    // ---- Save as picture: the table drawn on a canvas in our design (PNG, 2x for sharp text) ----
    const load = (src) => new Promise((res) => { if (!src) return res(null); const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => res(i); i.onerror = () => res(null); i.src = src; });
    async function savePng(btn) {
      const old = btn.textContent; btn.textContent = 'Preparing…'; btn.disabled = true;
      try {
        await (document.fonts && document.fonts.ready);
        const rows = rowsNow(), D2 = 'Barlow Condensed", "Arial Narrow", "sans-serif', B = 'Inter, system-ui, sans-serif';
        const TW = 350, CW = 66, RH = 54, TOP = 150, HH = 46, W = TW + CW * COLS.length + 24, H = TOP + HH + RH * rows.length + 56, k = 2;
        const cv = document.createElement('canvas'); cv.width = W * k; cv.height = H * k;
        const c = cv.getContext('2d'); c.scale(k, k);
        const crests = await Promise.all(rows.map((x) => load(x.T.crest)));
        // background + red title band
        c.fillStyle = '#f5f5f7'; c.fillRect(0, 0, W, H);
        const g = c.createLinearGradient(0, 0, W, 0); g.addColorStop(0, '#d7182a'); g.addColorStop(1, '#7d0b16');
        c.fillStyle = g; c.fillRect(0, 0, W, TOP - 20);
        c.fillStyle = 'rgba(255,255,255,.08)'; for (let i = 0; i < 8; i++) { c.beginPath(); c.moveTo(W - 520 + i * 70, 0); c.lineTo(W - 470 + i * 70, 0); c.lineTo(W - 580 + i * 70, TOP - 20); c.lineTo(W - 630 + i * 70, TOP - 20); c.fill(); }
        c.fillStyle = '#fff'; c.textBaseline = 'alphabetic'; c.textAlign = 'left';
        c.font = `800 54px "${D2}"`; c.fillText((S.side === 'opp' ? 'OPPONENT STATS' : 'TEAM STATS') + ' — ' + (root.dataset.league || '').toUpperCase(), 28, 66);
        c.font = `600 17px ${B}`; c.fillText((S.mode === 'game' ? 'Per game' : 'Per 100 possessions') + ' · ' + (S.side === 'opp' ? 'rank 1 = allows the least' : 'rank 1 = best in the league') + ' · ' + (root.dataset.round || ''), 30, 100);
        // legend
        const n5 = Math.round(N * 0.2), n4 = Math.round(N * 0.4);
        let lx = W - 24; c.textAlign = 'right'; c.font = `600 14px ${B}`; c.fillStyle = '#fff'; c.fillText('league rank', lx, 100); lx -= c.measureText('league rank').width + 12;
        for (const [t, col, tc] of [[(N - n5 + 1) + '–' + N, '#e0414f', '#fff'], [(n5 + 1) + '–' + n4, '#f4c430', '#14161b'], ['1–' + n5, '#2fb45a', '#fff']]) {
          c.font = `800 14px ${B}`; const w = c.measureText(t).width + 16; rr(c, lx - w, 84, w, 22, 6); c.fillStyle = col; c.fill(); c.fillStyle = tc; c.textAlign = 'center'; c.fillText(t, lx - w / 2, 100); lx -= w + 8;
        }
        // card + header row
        const y0 = TOP; c.fillStyle = '#fff'; rr(c, 12, y0 - 6, W - 24, H - y0 - 30, 14); c.fill();
        c.fillStyle = '#14161b'; c.fillRect(12, y0, W - 24, HH);
        c.font = `700 19px "${D2}"`; c.fillStyle = '#fff'; c.textAlign = 'left'; c.fillText('TEAM', 30, y0 + 30);
        COLS.forEach(([key, l], i) => { const x = TW + CW * i + CW / 2; c.textAlign = 'center'; c.fillStyle = S.sort === key ? '#ff6b78' : '#fff'; c.fillText(l, x, y0 + 30); });
        // rows
        rows.forEach((x, r) => {
          const y = y0 + HH + RH * r, hap = x.T.code === HAP;
          c.fillStyle = hap ? '#fdecee' : (r % 2 ? '#fafafb' : '#fff'); c.fillRect(12, y, W - 24, RH);
          if (hap) { c.fillStyle = '#d7182a'; c.fillRect(12, y, 5, RH); }
          c.fillStyle = '#e7e8ec'; c.fillRect(12, y + RH - 1, W - 24, 1); c.fillRect(TW - 8, y, 1, RH);
          c.textAlign = 'left'; c.fillStyle = '#5d6270'; c.font = `700 14px ${B}`; c.fillText(String(r + 1), 28, y + 33);
          const im = crests[r];
          if (im) { const s = 34, ar = im.width / im.height || 1, w = ar >= 1 ? s : s * ar, h = ar >= 1 ? s / ar : s; c.drawImage(im, 56 + (s - w) / 2, y + (RH - h) / 2, w, h); }
          else { c.fillStyle = '#f1f2f4'; c.beginPath(); c.arc(73, y + RH / 2, 17, 0, 7); c.fill(); c.fillStyle = '#14161b'; c.font = `800 11px ${B}`; c.textAlign = 'center'; c.fillText(x.T.tv, 73, y + RH / 2 + 4); c.textAlign = 'left'; }
          c.fillStyle = '#14161b'; c.font = `700 16px ${B}`; let nm = x.T.name; while (c.measureText(nm).width > TW - 112 && nm.length > 4) nm = nm.slice(0, -2).trimEnd() + '…'; c.fillText(nm, 100, y + 33);
          COLS.forEach(([key], i) => {
            const cx = TW + CW * i + CW / 2, v = x.v[key], rk = x.rk[key], t = rk ? tier(rk) : '';
            if (S.sort === key && !hap) { c.fillStyle = 'rgba(215,24,42,.05)'; c.fillRect(TW + CW * i, y, CW, RH - 1); }
            c.textAlign = 'center'; c.fillStyle = '#14161b'; c.font = `600 16px ${B}`; c.fillText(v == null ? '–' : v.toFixed(1), cx, y + 23);
            if (rk) {
              c.font = `800 12px ${B}`; const w = Math.max(26, c.measureText(String(rk)).width + 12);
              if (t) { rr(c, cx - w / 2, y + 30, w, 18, 5); c.fillStyle = t === 'g' ? '#2fb45a' : t === 'y' ? '#f4c430' : '#e0414f'; c.fill(); }
              c.fillStyle = t === 'g' || t === 'r' ? '#fff' : '#3c414c'; c.fillText(String(rk), cx, y + 43);
            }
          });
        });
        c.textAlign = 'left'; c.fillStyle = '#5d6270'; c.font = `500 13px ${B}`; c.fillText(D.note || '', 22, H - 12);
        const name = `team-rankings-${(root.dataset.league || 'league').toLowerCase().replace(/[^a-z]+/g, '-')}-${S.side}.png`;
        const blob = await new Promise((res) => cv.toBlob(res, 'image/png'));
        if (!blob) throw new Error('no image');
        const file = new File([blob], name, { type: 'image/png' });
        if (navigator.canShare && navigator.canShare({ files: [file] }) && /iPhone|iPad|Android/i.test(navigator.userAgent)) { try { await navigator.share({ files: [file] }); return; } catch { /* fall back to download */ } }
        const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
        btn.textContent = old;
      } catch (e) { btn.textContent = 'Could not make the picture'; setTimeout(() => { btn.textContent = old; }, 3000); }
      finally { btn.disabled = false; }
    }
    function rr(c, x, y, w, h, r) { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }
    draw();
  }).catch(() => { root.innerHTML = '<p class="muted">Could not load the team stats.</p>'; });
})();
