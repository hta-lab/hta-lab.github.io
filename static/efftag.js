// HTA LAB — Efficiency tagging. Tag every possession of our games live (offense and defense): the play type,
// our set (offense), the quarter and the result (miss / points / turnover). Shows points per possession by type,
// play and quarter. Each tap is kept on this device at once; "Save to the database" adds the game to the staff
// store (scouting/plan.enc, encrypted with the team password) so every game builds one season database.
(() => {
  'use strict';
  const app = document.getElementById('et-app'); if (!app) return;
  const S = window.HTAStaff;
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const now = () => new Date().toISOString();
  const get = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k) || 'null'); return v ?? d; } catch { return d; } };
  const put = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage full */ } };
  // play types, in groups. One possession can have several types (e.g. P&R vs Show + 2nd chance) and one of our sets:
  // it is counted in each of them. P&R and drags also take the finish: handler shot, roller shot or kick out.
  const GO = [['Transition', ['Fastbreak', 'Transition']], ['P&R vs coverage', ['P&R vs Drop', 'P&R vs Show', 'P&R vs Switch', 'P&R vs Hedge', 'P&R vs Blitz', 'P&R vs Ice', 'P&R vs Under']], ['1 on 1', ['Close outs', 'ISO vs defense']], ['Other', ['Post ups', 'Pin down / off screens', '2nd chance']]];
  const GD = [['Transition', ['Transition (non P&R)', 'Drags']], ['P&R coverage', ['White', 'Single', 'Double', 'Green 1', 'Green 2', 'Black', 'Red']], ['1 on 1 defense', ['Close outs', 'Direct ISO']], ['Other', ['Post ups', 'Pin downs', 'OREB', 'Cuts']]];
  const NEWO = GO.flatMap((g) => g[1]), NEWD = GD.flatMap((g) => g[1]);
  const FIN = ['Handler shot', 'Roller shot', 'Kick out'];
  const finOn = (c, sd) => (sd === 'O' ? GO[1][1] : [...GD[1][1], 'Drags']).includes(c) || /P&R|drag/i.test(c);
  const catsOf = (t) => (t.cats?.length ? t.cats : t.cat ? [t.cat] : []);
  const BASE = ['Transition points', 'Transition plays', 'P&R Dives', 'P&R Drives', '1 on 1 Drives', 'Isolation pull ups', 'Post up', 'Spot ups', 'After time outs', '2nd chance points', 'Turnovers'];
  // [code, label, points, shot (2/3), shot made]
  const RES = [['2', '2PT made', 2, '2', 1], ['3', '3PT made', 3, '3', 1], ['M2', '2PT miss', 0, '2', 0], ['M3', '3PT miss', 0, '3', 0], ['A2', 'And-1 · 2+1', 3, '2', 1], ['A3', 'And-1 · 3+1', 4, '3', 1],
    ['F2', 'FT 2/2', 2, '', 0], ['F1', 'FT 1/2', 1, '', 0], ['F0', 'FT 0/2', 0, '', 0], ['TO', 'Turnover', 0, '', 0]];
  const OLD = [['0', 'Miss'], ['1', '+1'], ['4', '+4']];
  // actions that are not a possession: tagged good or bad, counted apart from PPP
  const EXR = [['OK', '✓ Successful', 0, '', 0], ['NO', '✗ Unsuccessful', 0, '', 0]];
  const rlabel = (c) => (EXR.find((r) => r[0] === c) || RES.find((r) => r[0] === c) || OLD.find((r) => r[0] === c))?.[1] || c;
  const QS = [1, 2, 3, 4, 5], qn = (q) => (q <= 4 ? 'Q' + q : 'OT');
  const SIDE = { O: 'Offense (our ball)', D: 'Defense (their ball)' };

  let D = { games: [], upcoming: [] }, PLAN = null;
  let view = get('hta-et-view', 'tag'), gk = get('hta-et-game', ''), side = 'O', q = 1, cat = '', cats = [], fin = '', play = '', editCats = false, msg = '', busy = false;
  let F = { comp: '', side: 'O' };
  const settings = () => { const st = PLAN?.etag?._settings; const loc = get('hta-et-settings', null); const s = st && (!loc || (st.updatedAt || '') >= (loc.updatedAt || '')) ? st : loc; const v2 = s?.v === 2, extra = (L) => (L || []).filter((c) => !BASE.includes(c)); return { v: 2, O: v2 && s?.O?.length ? s.O : [...NEWO, ...extra(s?.O).filter((c) => !NEWO.includes(c))], D: v2 && s?.D?.length ? s.D : [...NEWD, ...extra(s?.D).filter((c) => !NEWD.includes(c))], plays: s?.plays || [], grp: { O: { ...(s?.grp?.O || {}) }, D: { ...(s?.grp?.D || {}) } }, gnames: { O: [...(s?.gnames?.O || [])], D: [...(s?.gnames?.D || [])] }, updatedAt: s?.updatedAt || '' }; };
  const saveSettings = (s) => { s.v = 2; s.updatedAt = now(); put('hta-et-settings', s); queueSync(); };

  // ---- games ----
  const gameList = () => {
    const out = [];
    for (const x of D.upcoming || []) out.push({ k: `${x.c}:${x.gc}`, comp: x.comp, date: (x.utc || '').slice(0, 10), opp: x.opp, home: x.home, res: '', up: true });
    for (const g of (D.games || []).slice().reverse()) out.push({ k: `${g.c}:${g.code}`, comp: g.comp, date: g.date, opp: g.opp, home: g.home, res: g.res, href: g.href });
    for (const r of Object.values(PLAN?.etag || {})) if (r && r.game && !r.deleted && !out.some((o) => o.k === r.id)) out.push({ ...r.game, k: r.id });
    for (const r of Object.values(get('hta-et-custom', {}))) if (!out.some((o) => o.k === r.k)) out.push(r);
    return out;
  };
  const gameOf = (k) => gameList().find((g) => g.k === k);
  const gname = (g) => g ? `${g.date || ''} · ${g.comp || ''} · ${g.home === false ? '@' : 'vs'} ${g.opp}${g.res ? ' · ' + g.res : ''}` : '';

  // ---- tags (local first, merged with the staff database) ----
  const LK = (k) => 'hta-et-tags:' + k;
  const local = (k) => get(LK(k), { tags: {}, removed: [] });
  const merged = (k) => { const a = local(k), b = PLAN?.etag?.[k] || { tags: {}, removed: [] }; const rm = new Set([...(a.removed || []), ...(b.removed || [])]); const t = { ...(b.tags || {}), ...(a.tags || {}) }; for (const id of rm) delete t[id]; return Object.values(t).sort((x, y) => x.at.localeCompare(y.at)); };
  const dirty = () => get('hta-et-dirty', {});
  function addTag(r) {
    if (!gk) { msg = 'Pick the game first.'; return paint(); }
    if (!cats.length) { msg = 'Pick the type first.'; return paint(); }
    const L = local(gk), id = uid();
    L.tags[id] = { id, at: now(), side, q, cat: cats[0], cats: cats.slice(), fin: cats.some((c) => finOn(c, side)) ? fin : '', play: side === 'O' ? play : '', r: r[0], p: r[2], s: r[3], m: r[4] };
    put(LK(gk), L); const d = dirty(); d[gk] = 1; put('hta-et-dirty', d);
    play = ''; cats = []; cat = ''; fin = ''; msg = ''; paint(); queueSync();
  }
  function removeTag(id) { const L = local(gk); delete L.tags[id]; L.removed = [...new Set([...(L.removed || []), id])]; put(LK(gk), L); const d = dirty(); d[gk] = 1; put('hta-et-dirty', d); paint(); queueSync(); }

  // ---- sync to the staff database ----
  let timer = null, lastSync = '';
  function queueSync() { clearTimeout(timer); timer = setTimeout(() => sync(false), 60000); }
  async function sync(manual) {
    clearTimeout(timer);
    if (!S) { if (manual) { msg = 'The staff database is not available on this page.'; paint(); } return; }
    const st = await S.ready().catch(() => null);
    if (!st || !S.canSave()) { if (manual) { msg = !st ? 'Unlock with the team password below to save to the database.' : 'This device is not connected to save. Connect it once on the Scouting page (Connect this device).'; paint(); } return; }
    const d = dirty(), keys = Object.keys(d), s = get('hta-et-settings', null);
    if (!keys.length && !(s && s.updatedAt > (PLAN?.etag?._settings?.updatedAt || ''))) { if (manual) { msg = 'Everything is already saved.'; paint(); } return; }
    if (busy) return; busy = true; paint();
    try {
      await S.save((pl) => {
        pl.etag ||= {};
        for (const k of keys) {
          const L = local(k), old = pl.etag[k] || { id: k, tags: {}, removed: [] }, rm = new Set([...(old.removed || []), ...(L.removed || [])]);
          const tags = { ...(old.tags || {}), ...(L.tags || {}) }; for (const id of rm) delete tags[id];
          const g = gameOf(k); pl.etag[k] = { id: k, game: g ? { comp: g.comp, date: g.date, opp: g.opp, home: g.home, res: g.res || '', href: g.href || '' } : old.game, tags, removed: [...rm], updatedAt: now() };
        }
        if (s && s.updatedAt > (pl.etag._settings?.updatedAt || '')) pl.etag._settings = s;
      }, 'Efficiency tags');
      for (const k of keys) { const L = local(k); L.removed = []; put(LK(k), L); }
      put('hta-et-dirty', {}); lastSync = new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }); msg = manual ? 'Saved to the database.' : '';
    } catch (e) { msg = 'Not saved: ' + e.message + ' — the tags are kept on this device.'; }
    busy = false; paint();
  }

  // ---- numbers ----
  const agg = (all) => { const tags = all.filter((t) => t.r !== 'OK' && t.r !== 'NO'), ok = all.filter((t) => t.r === 'OK').length, no = all.filter((t) => t.r === 'NO').length; const n = tags.length, pts = tags.reduce((a, t) => a + (t.p || 0), 0), sc = tags.filter((t) => t.p > 0).length, to = tags.filter((t) => t.r === 'TO').length, fd = tags.filter((t) => /^(F[012]|A[23])$/.test(t.r)).length; const c = (sh, mm) => tags.filter((t) => t.s === sh && (mm == null || t.m === mm)).length;
    return { n, pts, sc, to, fd, ok, no, ppp: n ? pts / n : null, sp: n ? 100 * sc / n : null, m2: c('2', 1), a2: c('2'), m3: c('3', 1), a3: c('3') }; };
  const okc = (a) => (a.ok + a.no ? `<span class="pos">${a.ok}✓</span> <span class="neg">${a.no}✗</span> <span class="muted">${Math.round(100 * a.ok / (a.ok + a.no))}%</span>` : '<span class="muted">–</span>');
  const shot = (m, a) => (a ? `${m}/${a} <span class="muted">${Math.round(100 * m / a)}%</span>` : '<span class="muted">–</span>');
  const f2 = (v) => (v == null ? '–' : v.toFixed(2)), f0 = (v) => (v == null ? '–' : Math.round(v) + '%');
  const pppCls = (v) => (v == null ? '' : v >= 1.1 ? 'pos' : v < 0.9 ? 'neg' : '');
  // click a column header to sort: first click biggest first, second smallest first, third back to the normal order
  let SORT = get('hta-et-sort', { k: '', d: -1 });
  const pct = (m, n) => (n ? m / n : null);
  const SK = { n: (a) => a.n, pts: (a) => a.pts, ppp: (a) => a.ppp, sp: (a) => a.sp, p2: (a) => pct(a.m2, a.a2), p3: (a) => pct(a.m3, a.a3), fd: (a) => a.fd, to: (a) => a.to, ok: (a) => (a.ok + a.no ? a.ok / (a.ok + a.no) + (a.ok + a.no) / 1e4 : null) };
  const srt = (rows) => { const f = SK[SORT.k]; if (!f) return rows; return rows.slice().sort((x, y) => { const u = f(x.a), v = f(y.a); if (u == null && v == null) return 0; if (u == null) return 1; if (v == null) return -1; return SORT.d * (u - v) || y.a.n - x.a.n; }); };
  const th = (lbl, k) => `<th class="num et-sort${SORT.k === k ? ' on' : ''}" data-sort="${k}" title="Sort">${lbl}<i>${SORT.k === k ? (SORT.d < 0 ? ' ▼' : ' ▲') : ' ⇅'}</i></th>`;
  const COLS = (first) => `${first}${th('PPP', 'ppp')}${th('Scored', 'sp')}${th('2PT', 'p2')}${th('3PT', 'p3')}${th('FD', 'fd')}${th('TOV', 'to')}${th('✓ / ✗', 'ok')}`;
  const cells = (a) => `<td class="num"><strong class="${pppCls(a.ppp)}">${f2(a.ppp)}</strong></td><td class="num">${f0(a.sp)}</td><td class="num">${shot(a.m2, a.a2)}</td><td class="num">${shot(a.m3, a.a3)}</td><td class="num">${a.fd || '–'}</td><td class="num">${a.to || '–'}</td><td class="num">${okc(a)}</td>`;
  function catTable(tags, cats, title) {
    const all = [...new Set([...cats, ...tags.flatMap(catsOf)])];
    const rows = srt(all.map((c) => { const T = tags.filter((t) => catsOf(t).includes(c)); return (T.length || cats.includes(c)) ? { c, a: agg(T) } : null; }).filter(Boolean))
      .map(({ c, a }) => `<tr><td><strong>${esc(c)}</strong></td><td class="num">${a.n}</td><td class="num">${a.n ? a.pts : '–'}</td>${cells(a)}</tr>`).join('');
    const t = agg(tags);
    return `<h3>${esc(title)}</h3><div class="scroll"><table class="rtab et-tab"><thead><tr><th>Type</th>${COLS(th('Poss', 'n') + th('Pts', 'pts'))}</tr></thead><tbody>${rows}<tr class="et-tot"><td><strong>Total</strong></td><td class="num">${t.n}</td><td class="num">${t.pts}</td>${cells(t)}</tr></tbody></table></div><p class="muted small">PPP = points per possession. 2PT / 3PT = shots made / taken (and-ones count as made). Click a column header to sort it (biggest first, again for smallest first, a third time for the normal order).${tags.some((x) => x.q === 5) ? ' Overtime counts in the totals.' : ''}</p>`;
  }
  function finTable(tags, sd) {
    let rows = [];
    for (const c of [...new Set(tags.flatMap(catsOf))].filter((c) => finOn(c, sd))) for (const f of FIN) { const T = tags.filter((t) => catsOf(t).includes(c) && t.fin === f); if (T.length) rows.push({ c, f, a: agg(T) }); }
    if (!rows.length) return '';
    rows = srt(rows);
    return `<h3>${sd === 'O' ? 'P&R' : 'P&R coverages and drags'} — by finish</h3><div class="scroll"><table class="rtab et-tab"><thead><tr><th>Type</th><th>Finish</th>${COLS(th('Poss', 'n') + th('Pts', 'pts'))}</tr></thead><tbody>${rows.map(({ c, f, a }) => `<tr><td><strong>${esc(c)}</strong></td><td>${esc(f)}</td><td class="num">${a.n}</td><td class="num">${a.pts}</td>${cells(a)}</tr>`).join('')}</tbody></table></div>`;
  }
  function playTable(tags) {
    const P = [...new Set(tags.filter((t) => t.play).map((t) => t.play))]; if (!P.length) return '';
    let rows = P.map((p) => ({ p, a: agg(tags.filter((t) => t.play === p)) })).sort((x, y) => y.a.n - x.a.n);
    rows = srt(rows);
    return `<h3>Our sets</h3><div class="scroll"><table class="rtab et-tab"><thead><tr><th>Set</th>${COLS(th('Poss', 'n') + th('Pts', 'pts'))}</tr></thead><tbody>${rows.map(({ p, a }) => `<tr><td><strong>${esc(p)}</strong></td><td class="num">${a.n}</td><td class="num">${a.pts}</td>${cells(a)}</tr>`).join('')}</tbody></table></div>`;
  }
  // ---- report for the coach (PDF): only what we tagged; types never used are left out ----
  let FONTCSS = '';
  const toData = (blob) => new Promise((r) => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(blob); });
  async function fontCss() {
    if (FONTCSS) return FONTCSS;
    const F = [['HTA Anton', 400, 'Anton-Regular'], ['HTA Fira', 400, 'FiraSans-Regular'], ['HTA Fira', 600, 'FiraSans-SemiBold'], ['HTA Fira', 700, 'FiraSans-Bold'], ['HTA Fira', 800, 'FiraSans-ExtraBold']];
    const out = await Promise.all(F.map(async ([f, w, n]) => { try { return `@font-face{font-family:'${f}';font-weight:${w};src:url(${await toData(await (await fetch(new URL(`fonts/${n}.woff`, document.baseURI))).blob())}) format('woff')}`; } catch { return ''; } }));
    return (FONTCSS = out.join('\n'));
  }
  function pdfBytes(pages, W, H) {
    const enc = new TextEncoder(), parts = [], offs = [];
    let len = 0; const push = (x) => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); len += b.length; };
    const obj = (n, body) => { offs[n] = len; push(`${n} 0 obj\n`); for (const b of [].concat(body)) push(b); push('\nendobj\n'); };
    push('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
    const n = pages.length, kids = pages.map((_, i) => `${3 + i * 3} 0 R`).join(' ');
    obj(1, '<< /Type /Catalog /Pages 2 0 R >>'); obj(2, `<< /Type /Pages /Kids [${kids}] /Count ${n} >>`);
    pages.forEach((p, i) => { const pg = 3 + i * 3, ct = pg + 1, im = pg + 2, cs = `q ${W} 0 0 ${H} 0 0 cm /Im0 Do Q`;
      obj(pg, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /XObject << /Im0 ${im} 0 R >> >> /Contents ${ct} 0 R >>`);
      obj(ct, [`<< /Length ${cs.length} >>\nstream\n`, cs, '\nendstream']);
      obj(im, [`<< /Type /XObject /Subtype /Image /Width ${p.w} /Height ${p.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpg.length} >>\nstream\n`, p.jpg, '\nendstream']); });
    const xref = len, total = 3 + n * 3;
    push(`xref\n0 ${total}\n0000000000 65535 f \n`); for (let i = 1; i < total; i++) push(`${String(offs[i]).padStart(10, '0')} 00000 n \n`);
    push(`trailer\n<< /Size ${total} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
    return new Blob(parts, { type: 'application/pdf' });
  }
  const RCSS = `.er{width:1123px;height:794px;box-sizing:border-box;background:#fff;color:#1C1D24;font-family:'HTA Fira','Fira Sans',Arial,sans-serif;display:flex;flex-direction:column;overflow:hidden}
.er *{box-sizing:border-box}.er-top{background:linear-gradient(90deg,#8E0B20,#C8102E 60%,#E0303F);color:#fff;padding:14px 26px 12px;display:flex;justify-content:space-between;align-items:flex-end}
.er-top h1{font-family:'HTA Anton','Anton',Impact,sans-serif;font-weight:400;font-size:34px;line-height:1;margin:0;letter-spacing:.01em;text-transform:uppercase}.er-top p{margin:4px 0 0;font-size:14px;font-weight:600;opacity:.95}
.er-top .er-tag{font-family:'HTA Anton','Anton',Impact,sans-serif;font-size:22px;background:#1C1D24;padding:6px 14px;text-transform:uppercase}
.er-body{flex:1;display:grid;grid-template-columns:1fr 1fr;gap:22px;padding:14px 26px 6px;font-size:13px;min-height:0;overflow:hidden}
.er-col h2{font-family:'HTA Anton','Anton',Impact,sans-serif;font-weight:400;font-size:1.75em;margin:0 0 .3em;text-transform:uppercase;border-bottom:4px solid #1C1D24;padding-bottom:.1em}.er-col.d h2{border-color:#C8102E}
.er-k{display:flex;gap:.5em;margin:0 0 .6em}.er-k div{flex:1;border:2px solid #1C1D24;padding:.3em .5em}.er-k b{display:block;font-family:'HTA Anton','Anton',Impact,sans-serif;font-weight:400;font-size:2em;line-height:1.05}.er-k span{font-size:.78em;font-weight:700;text-transform:uppercase;color:#555}
.er h3{font-size:.9em;font-weight:800;text-transform:uppercase;letter-spacing:.04em;margin:.7em 0 .2em;color:#1C1D24}
.er table{width:100%;border-collapse:collapse}.er th{font-size:.72em;text-transform:uppercase;font-weight:800;text-align:right;padding:.25em .35em;background:#1C1D24;color:#fff}.er th:first-child,.er td:first-child{text-align:left}
.er td{padding:.28em .35em;text-align:right;border-bottom:1px solid #ddd;font-weight:600;white-space:nowrap}.er td:first-child{font-weight:800;white-space:normal}.er tr:nth-child(even) td{background:#f5f5f5}
.er tr.sub td{font-weight:500;font-size:.94em;color:#333}.er tr.sub td:first-child{padding-left:1.6em;font-weight:700;color:#C8102E}.er .g{color:#0f7a2e;font-weight:800}.er .r{color:#C8102E;font-weight:800}.er .m{color:#888;font-weight:400}.er .ppp{font-weight:800}
.er-ft{background:#1C1D24;color:#fff;font-size:11px;padding:6px 26px;display:flex;justify-content:space-between}`;
  function repTable(rows, first) {
    if (!rows.length) return '';
    const sh = (m, a) => (a ? `${m}/${a} <span class="m">${Math.round(100 * m / a)}%</span>` : '<span class="m">–</span>');
    const cls = (v) => (v == null ? '' : v >= 1.1 ? 'g' : v < 0.9 ? 'r' : '');
    const hasOk = rows.some((x) => x.a.ok + x.a.no), hasFd = rows.some((x) => x.a.fd), hasTo = rows.some((x) => x.a.to);
    return `<table><thead><tr><th>${first}</th><th>Poss</th><th>Pts</th><th>PPP</th><th>2PT</th><th>3PT</th>${hasFd ? '<th>FD</th>' : ''}${hasTo ? '<th>TOV</th>' : ''}${hasOk ? '<th>✓ / ✗</th>' : ''}</tr></thead><tbody>${rows.map(({ l, a, sub }) => `<tr${sub ? ' class="sub"' : ''}><td>${l}</td><td>${a.n || '<span class="m">–</span>'}</td><td>${a.n ? a.pts : '<span class="m">–</span>'}</td><td class="ppp ${cls(a.ppp)}">${f2(a.ppp)}</td><td>${sh(a.m2, a.a2)}</td><td>${sh(a.m3, a.a3)}</td>${hasFd ? `<td>${a.fd || '<span class="m">–</span>'}</td>` : ''}${hasTo ? `<td>${a.to || '<span class="m">–</span>'}</td>` : ''}${hasOk ? `<td>${a.ok + a.no ? `<span class="g">${a.ok}✓</span> <span class="r">${a.no}✗</span>` : '<span class="m">–</span>'}</td>` : ''}</tr>`).join('')}</tbody></table>`;
  }
  function repSide(tags, sd) {
    const used = (a) => a.n || a.ok + a.no;
    const order = (rows) => rows.filter((x) => used(x.a)).sort((x, y) => y.a.n - x.a.n || (y.a.ok + y.a.no) - (x.a.ok + x.a.no));
    // every type, and under it the calls (our plays) it was run with: e.g. P&R vs Drop → FIST, HORNS
    const types = order([...new Set(tags.flatMap(catsOf))].map((c) => ({ c, l: esc(c), a: agg(tags.filter((t) => catsOf(t).includes(c))) })))
      .flatMap((r) => { const T = tags.filter((t) => catsOf(t).includes(r.c)); return [r, ...order([...new Set(T.filter((t) => t.play).map((t) => t.play))].map((p) => ({ sub: 1, l: `↳ ${esc(p)}`, a: agg(T.filter((t) => t.play === p)) })))]; });
    const fins = []; for (const c of [...new Set(tags.flatMap(catsOf))].filter((c) => finOn(c, sd))) for (const f of FIN) { const T = tags.filter((t) => catsOf(t).includes(c) && t.fin === f); if (T.length) fins.push({ l: `${esc(c)} · <span class="m">${esc(f)}</span>`, a: agg(T) }); }
    const sets = order([...new Set(tags.filter((t) => t.play).map((t) => t.play))].map((p) => ({ l: esc(p), a: agg(tags.filter((t) => t.play === p)) })));
    const a = agg(tags), k = (v, l) => `<div><b>${v}</b><span>${l}</span></div>`;
    const title = sd === 'O' ? 'Our offense' : 'Our defense — their offense';
    if (!tags.length) return `<div class="er-col ${sd === 'O' ? 'o' : 'd'}"><h2>${title}</h2><p class="m">Nothing tagged.</p></div>`;
    return `<div class="er-col ${sd === 'O' ? 'o' : 'd'}"><h2>${title}</h2><div class="er-k">${k(f2(a.ppp), 'PPP')}${k(`${a.pts}/${a.n}`, 'Pts / poss')}${k(a.a2 ? Math.round(100 * a.m2 / a.a2) + '%' : '–', `2PT ${a.m2}/${a.a2}`)}${k(a.a3 ? Math.round(100 * a.m3 / a.a3) + '%' : '–', `3PT ${a.m3}/${a.a3}`)}${k(a.to, 'TOV')}</div>
<h3>By type — and the call under it</h3>${repTable(types, 'Type / call')}${fins.length ? `<h3>${sd === 'O' ? 'P&R' : 'P&R / drags'} — by finish</h3>${repTable(order(fins), 'Type · finish')}` : ''}${sets.length ? `<h3>Our sets</h3>${repTable(sets, 'Set')}` : ''}</div>`;
  }
  // which part of the game: [label on the page, label in the file name, quarters]
  const PER = { full: ['Full game', 'full game', [1, 2, 3, 4, 5]], half: ['Halftime · Q1–Q2', 'halftime', [1, 2]], h2: ['2nd half · Q3–Q4', '2nd half', [3, 4, 5]], t3: ['After 3 quarters · Q1–Q3', 'after Q3', [1, 2, 3]],
    q1: ['Q1', 'Q1', [1]], q2: ['Q2', 'Q2', [2]], q3: ['Q3', 'Q3', [3]], q4: ['Q4', 'Q4', [4]], ot: ['Overtime', 'OT', [5]], last: ['Last quarter played', 'last quarter', null] };
  let repPer = get('hta-et-rep', 'half');
  async function report(kind, btn) {
    if (!gk) return;
    const g = gameOf(gk), all = merged(gk), P = PER[kind] || PER.full, lastQ = Math.max(0, ...all.map((t) => t.q)), QQ = P[2] || [lastQ], T = all.filter((t) => QQ.includes(t.q));
    if (!T.length) { msg = `Nothing tagged in this part of the game yet (${P[0]}).`; return paint(); }
    const label = btn?.textContent; if (btn) { btn.disabled = true; btn.textContent = 'Preparing the PDF…'; }
    const host = document.createElement('div'); host.style.cssText = 'position:fixed;left:-20000px;top:0';
    const lbl = P[2] ? P[0] : (lastQ === 5 ? 'Overtime' : 'Q' + lastQ);
    const name = gname(g);
    try {
      host.innerHTML = `<style>${RCSS}</style><div class="er"><div class="er-top"><div><h1>Efficiency report</h1><p>${esc(name)}</p></div><div class="er-tag">${lbl}</div></div><div class="er-body">${repSide(T.filter((t) => t.side === 'O'), 'O')}${repSide(T.filter((t) => t.side === 'D'), 'D')}</div><div class="er-ft"><span>Prepared by Danny Danieli, Head of Scouting. Confidential: staff only.</span><span>PPP = points per possession · ✓ / ✗ = actions without a possession</span></div></div>`;
      document.body.appendChild(host);
      const css = await fontCss(); const st = document.createElement('style'); st.textContent = css; host.prepend(st);
      await document.fonts?.load?.("16px 'HTA Anton'"); await document.fonts?.load?.("700 12px 'HTA Fira'");
      // shrink the text until both columns fit on the page
      const body = host.querySelector('.er-body'); let fs = 13;
      const over = () => [...body.children].some((c) => c.scrollHeight > body.clientHeight - 6);
      while (over() && fs > 7) { fs -= 0.4; body.style.fontSize = fs + 'px'; }
      const pg = host.querySelector('.er'), w = pg.offsetWidth, h = pg.offsetHeight, SC = 2.2;
      const xml = new XMLSerializer().serializeToString(pg);
      const cssAll = (css + '\n' + RCSS).replace(/&/g, '&amp;').replace(/</g, '&lt;');
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.round(w * SC)}" height="${Math.round(h * SC)}" viewBox="0 0 ${w} ${h}"><foreignObject x="0" y="0" width="${w}" height="${h}"><div xmlns="http://www.w3.org/1999/xhtml" style="margin:0"><style>${cssAll}</style>${xml}</div></foreignObject></svg>`;
      const img = new Image();
      await new Promise((res, rej) => { img.onload = res; img.onerror = () => rej(new Error('draw')); img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg); });
      const cv = document.createElement('canvas'); cv.width = Math.round(w * SC); cv.height = Math.round(h * SC);
      const cx = cv.getContext('2d'); cx.fillStyle = '#fff'; cx.fillRect(0, 0, cv.width, cv.height); cx.drawImage(img, 0, 0, cv.width, cv.height);
      await new Promise((r) => setTimeout(r, 60)); cx.drawImage(img, 0, 0, cv.width, cv.height);
      const b = await new Promise((r) => cv.toBlob(r, 'image/jpeg', 0.92));
      const pdf = pdfBytes([{ jpg: new Uint8Array(await b.arrayBuffer()), w: cv.width, h: cv.height }], 841.89, 595.28);
      const a = document.createElement('a'); a.href = URL.createObjectURL(pdf); a.download = `${name.replace(/ · /g, ' - ').replace(/[^\w .@+-]/g, '')} - Efficiency ${P[2] ? P[1] : (lastQ === 5 ? 'OT' : 'Q' + lastQ)}.pdf`;
      document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
    } catch (e) { console.warn('report failed', e); msg = 'Could not build the PDF on this device — try again or use Print.'; paint(); }
    finally { host.remove(); if (btn) { btn.disabled = false; btn.textContent = label; } }
  }
  const box = (lbl, a) => `<div class="et-kpi"><span>${esc(lbl)}</span><b class="${pppCls(a.ppp)}">${f2(a.ppp)}</b><em>${a.pts} pts · ${a.n} poss · ${f0(a.sp)} scored · ${a.to} TO${a.ok + a.no ? ` · ${a.ok}✓ ${a.no}✗` : ''}</em><em>2PT ${a.a2 ? `${a.m2}/${a.a2} (${Math.round(100 * a.m2 / a.a2)}%)` : '–'} · 3PT ${a.a3 ? `${a.m3}/${a.a3} (${Math.round(100 * a.m3 / a.a3)}%)` : '–'}</em></div>`;

  // ---- views ----
  function tagView() {
    const G = gameList(), g = gameOf(gk), T = gk ? merged(gk) : [], st = settings(), catList = st[side];
    const O = T.filter((t) => t.side === 'O'), Dd = T.filter((t) => t.side === 'D');
    const pend = Object.keys(dirty()).length;
    const sel = `<label class="et-game"><b>Game</b> <select data-game="1"><option value="">Pick the game…</option>${G.map((x) => `<option value="${esc(x.k)}"${x.k === gk ? ' selected' : ''}>${esc((x.up ? '▶ ' : '') + gname(x))}</option>`).join('')}</select></label> <button type="button" class="btn ghost small" data-newgame="1">＋ Other game</button>`;
    if (!g) return `<section class="card">${sel}<p class="muted">Pick one of our games (the next games are at the top), or add another game (friendly, cup).</p></section>`;
    const log = T.slice(-12).reverse().map((t) => `<li><span class="et-q">${qn(t.q)}</span> <span class="et-s et-s${t.side}">${t.side === 'O' ? 'OFF' : 'DEF'}</span> ${esc(catsOf(t).join(' + '))}${t.fin ? ` · ${esc(t.fin)}` : ''}${t.play ? ` · <em>${esc(t.play)}</em>` : ''} → <strong>${esc(rlabel(t.r))}</strong> <button type="button" class="et-x" data-del="${esc(t.id)}" title="Remove">✕</button></li>`).join('');
    return `<section class="card et-live">${sel}
<div class="et-grid"><div class="et-left">
<div class="et-row"><div class="et-seg">${['O', 'D'].map((s) => `<button type="button" class="${s === side ? 'on' : ''} et-side${s}" data-side="${s}">${s === 'O' ? 'OFFENSE' : 'DEFENSE'}</button>`).join('')}</div>
<div class="et-seg">${QS.map((n) => `<button type="button" class="${n === q ? 'on' : ''}" data-q="${n}">${qn(n)}</button>`).join('')}</div></div>
<h3>1 · ${side === 'O' ? 'How we attacked' : 'How they attacked'} <button type="button" class="btn ghost small" data-editcats="1">${editCats ? '✓ Done' : '✎ Edit types'}</button></h3>
<div class="et-cats">${(() => {
  // groups: the built-in ones, then the staff's own; a type can be moved to any group; what has no group sits in "More"
  const G = side === 'O' ? GO : GD, my = st.grp[side], names = [...G.map((g) => g[0]), ...st.gnames[side].filter((n) => !G.some((g) => g[0] === n))];
  const home = (c) => (my[c] && names.includes(my[c]) ? my[c] : (G.find((g) => g[1].includes(c)) || [])[0] || 'More');
  const btn = (c) => { const i = st[side].indexOf(c); if (!editCats) return `<button type="button" class="et-cat${cats.includes(c) ? ' on' : ''}" data-cat="${esc(c)}">${esc(c)}</button>`;
    return `<span class="et-cat et-ed">${esc(c)} <select data-mvcat="${esc(c)}" title="Move to group">${[...names, 'More'].map((n) => `<option${n === home(c) ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select><span class="et-rm" data-rmcat="${i}" title="Remove">✕</span></span>`; };
  return [...names, 'More'].map((gl) => { const L = st[side].filter((c) => home(c) === gl); const own = st.gnames[side].includes(gl);
    if (!L.length && !editCats) return '';
    return `<div class="et-grp"><span class="et-gl">${esc(gl)}${editCats && own && !L.length ? ` <span class="et-rm" data-rmgrp="${esc(gl)}" title="Remove group">✕</span>` : ''}</span>${L.map(btn).join('')}${editCats ? `<form class="et-add et-addg" data-addcat="1" data-grp="${esc(gl)}"><input name="c" placeholder="+ add to ${esc(gl)}" maxlength="40"><button class="btn small">Add</button></form>` : ''}</div>`; }).join('')
    + (editCats ? `<div class="et-grp"><form class="et-add" data-addgrp="1"><input name="g" placeholder="New group (e.g. Horns sets)" maxlength="30"><button class="btn small">Add group</button></form><span class="muted small" style="flex-basis:100%">Add types inside any group, move a type with its menu, ✕ removes it. Tags already made keep their type.</span></div>` : ''); })()}</div>
${cats.some((c) => finOn(c, side)) ? `<h3>Finish <span class="muted small">(P&R${side === 'D' ? ' / drags' : ''})</span></h3><div class="et-cats">${FIN.map((f) => `<button type="button" class="et-cat et-fin${f === fin ? ' on' : ''}" data-fin="${esc(f)}">${esc(f)}</button>`).join('')}</div>` : ''}${side === 'O' ? `<h3>Our set <span class="muted small">(optional — counted in the set too)</span></h3><div class="et-cats et-plays">${st.plays.map((p, i) => `<button type="button" class="et-cat${p === play ? ' on' : ''}" data-play="${esc(p)}">${esc(p)}${editCats ? ` <span class="et-rm" data-rmplay="${i}">✕</span>` : ''}</button>`).join('')}<form class="et-add" data-addplay="1"><input name="p" placeholder="Add a play (e.g. Horns Flare)" maxlength="40"><button class="btn small">Add</button></form></div>` : ''}
</div><div class="et-right">
<h3>2 · Result</h3><div class="et-res">${RES.map((r) => `<button type="button" class="et-r et-r${r[0]}" data-res="${r[0]}">${r[1]}</button>`).join('')}</div><h3>Or: action only <span class="muted small">(not a possession — no shot or TOV)</span></h3><div class="et-res et-ex">${EXR.map((r) => `<button type="button" class="et-r et-r${r[0]}" data-res="${r[0]}">${r[1]}</button>`).join('')}</div>
<p class="muted small">One tap = one possession. FD = fouled: use the FT buttons. A possession counts in every type you picked and in the set. Selected: <strong>${esc(cats.join(' + ') || '— pick a type (you can pick more than one)')}</strong>${fin && cats.some((c) => finOn(c, side)) ? ' · ' + esc(fin) : ''}${play ? ' · set ' + esc(play) : ''} · ${qn(q)}</p>
${msg ? `<p class="im-msg">${esc(msg)}</p>` : ''}
<div class="et-kpis">${box('Our offense — PPP', agg(O))}${box('Our defense — their PPP', agg(Dd))}</div>
<div class="et-sync"><button type="button" class="btn small" data-sync="1"${busy ? ' disabled' : ''}>${busy ? 'Saving…' : '💾 Save to the database'}</button> <span class="muted small">${pend ? `${pend} game(s) with changes not in the database yet — kept on this device` : 'All saved'}${lastSync ? ' · last save ' + lastSync : ''}. Saves by itself a minute after the last tag when this device is connected.</span></div>
${log ? `<h3>Last tags</h3><ul class="et-log">${log}</ul>` : ''}</div></div></section>
<section class="card"><h2>${esc(gname(g))}</h2>${catTable(O, st.O, 'Offense — how we scored')}${finTable(O, 'O')}${playTable(O)}${catTable(Dd, st.D, 'Defense — how they scored on us')}${finTable(Dd, 'D')}
<p class="no-print"><span class="et-repbar"><strong>Report for the coach:</strong> <select data-repper="1">${Object.entries(PER).map(([k, v]) => `<option value="${k}"${k === repPer ? ' selected' : ''}>${esc(v[0])}</option>`).join('')}</select> <button type="button" class="btn small" data-rep="sel">⬇ Download (PDF)</button></span> <button type="button" class="btn ghost small" data-csv="game">⬇ Download this game (CSV)</button> <button type="button" class="btn ghost small" onclick="window.print()">🖨 Print</button></p></section>`;
  }
  function dbView() {
    const st = settings(), rows = [];
    const keys = new Set([...Object.keys(PLAN?.etag || {}).filter((k) => k !== '_settings'), ...Object.keys(dirty())]);
    for (const k of keys) { const r = PLAN?.etag?.[k]; if (r?.deleted) continue; const g = gameOf(k) || r?.game || { opp: k }; const T = merged(k); if (!T.length) continue; rows.push({ k, g, T }); }
    rows.sort((a, b) => String(b.g.date || '').localeCompare(String(a.g.date || '')));
    const comps = [...new Set(rows.map((r) => r.g.comp).filter(Boolean))];
    const R = rows.filter((r) => !F.comp || r.g.comp === F.comp), all = R.flatMap((r) => r.T.map((t) => ({ ...t, g: r.k })));
    const T = all.filter((t) => t.side === F.side);
    const games = R.map((r) => { const o = agg(r.T.filter((t) => t.side === 'O')), d = agg(r.T.filter((t) => t.side === 'D')); return `<tr><td>${esc(r.g.date || '')}</td><td>${esc(r.g.comp || '')}</td><td><a href="#" data-open="${esc(r.k)}">${r.g.home === false ? '@' : 'vs'} ${esc(r.g.opp || '')}</a></td><td>${esc(r.g.res || '')}</td><td class="num">${o.n}</td><td class="num"><strong class="${pppCls(o.ppp)}">${f2(o.ppp)}</strong></td><td class="num">${d.n}</td><td class="num"><strong class="${pppCls(d.ppp == null ? null : 2 - d.ppp)}">${f2(d.ppp)}</strong></td></tr>`; }).join('');
    return `<section class="card"><h2>Season database</h2><p class="muted small">Every tagged game together. ${rows.length} game(s) tagged.</p>
<div class="et-row"><label>Competition <select data-fcomp="1"><option value="">All</option>${comps.map((c) => `<option${c === F.comp ? ' selected' : ''}>${esc(c)}</option>`).join('')}</select></label>
<div class="et-seg">${['O', 'D'].map((s) => `<button type="button" class="${s === F.side ? 'on' : ''} et-side${s}" data-fside="${s}">${s === 'O' ? 'OFFENSE' : 'DEFENSE'}</button>`).join('')}</div>
<button type="button" class="btn ghost small" data-csv="all">⬇ Download everything (CSV)</button></div>
<div class="et-kpis">${box('Our offense — PPP', agg(all.filter((t) => t.side === 'O')))}${box('Our defense — their PPP', agg(all.filter((t) => t.side === 'D')))}</div>
${catTable(T, st[F.side], F.side === 'O' ? 'Offense by type — all games' : 'Defense by type — all games')}${finTable(T, F.side)}${F.side === 'O' ? playTable(T) : ''}
<h3>Game by game</h3>${games ? `<div class="scroll"><table class="rtab"><thead><tr><th>Date</th><th>Comp</th><th>Game</th><th>Result</th><th class="num">Off poss</th><th class="num">Off PPP</th><th class="num">Def poss</th><th class="num">Their PPP</th></tr></thead><tbody>${games}</tbody></table></div>` : '<p class="muted">No tagged games yet.</p>'}</section>`;
  }
  function csv(which) {
    const keys = which === 'game' ? [gk] : [...new Set([...Object.keys(PLAN?.etag || {}).filter((k) => k !== '_settings'), ...Object.keys(dirty())])];
    const lines = [['date', 'competition', 'opponent', 'home', 'result', 'side', 'quarter', 'type', 'finish', 'play', 'outcome', 'points', 'shot', 'shot_made', 'tagged_at'].join(',')];
    const q2 = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    for (const k of keys) { const g = gameOf(k) || PLAN?.etag?.[k]?.game || {}; for (const t of merged(k)) lines.push([g.date, g.comp, g.opp, g.home === false ? 'away' : 'home', g.res, t.side === 'O' ? 'offense' : 'defense', qn(t.q), catsOf(t).join(' + '), t.fin || '', t.play, rlabel(t.r), t.p, t.s ? t.s + 'PT' : '', t.s ? (t.m ? 'yes' : 'no') : '', t.at].map(q2).join(',')); }
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + lines.join('\n')], { type: 'text/csv' })); a.download = which === 'game' ? `efficiency-${(gameOf(gk)?.date || 'game')}-${(gameOf(gk)?.opp || '').replace(/[^A-Za-z0-9]+/g, '-')}.csv` : 'efficiency-database.csv'; a.click();
  }
  function paint() {
    const tabs = `<div class="et-tabs no-print">${[['tag', 'Tag a game'], ['db', 'Season database']].map(([k, l]) => `<button type="button" class="${k === view ? 'on' : ''}" data-view="${k}">${l}</button>`).join('')}</div>`;
    const lock = S && !PLAN ? '<div id="et-lock"></div>' : '';
    app.innerHTML = tabs + lock + (view === 'db' ? dbView() : tagView());
    const lk = document.getElementById('et-lock'); if (lk && S) lk.replaceChildren(S.unlockForm(() => {}, 'Tagging works on this device now. To save to the database and see every game, enter the team password:'));
  }
  app.addEventListener('click', (e) => {
    const so = e.target.closest('[data-sort]'); if (so) { const k = so.dataset.sort; SORT = SORT.k !== k ? { k, d: -1 } : SORT.d < 0 ? { k, d: 1 } : { k: '', d: -1 }; put('hta-et-sort', SORT); return paint(); }
    const b = e.target.closest('[data-rep],[data-res],[data-cat],[data-fin],[data-play],[data-side],[data-q],[data-del],[data-sync],[data-view],[data-editcats],[data-rmgrp],[data-rmcat],[data-rmplay],[data-newgame],[data-csv],[data-fside],[data-open]'); if (!b) return;
    const d = b.dataset;
    if (d.rmgrp != null) { e.stopPropagation(); const s = settings(); s.gnames[side] = s.gnames[side].filter((x) => x !== d.rmgrp); saveSettings(s); return paint(); }
    if (d.rmcat != null) { e.stopPropagation(); const s = settings(); s[side] = s[side].filter((_, i) => i !== +d.rmcat); saveSettings(s); return paint(); }
    if (d.rmplay != null) { e.stopPropagation(); const s = settings(); s.plays = s.plays.filter((_, i) => i !== +d.rmplay); saveSettings(s); return paint(); }
    if (d.res) { const r = [...RES, ...EXR].find((x) => x[0] === d.res); return addTag(r); }
    if (d.cat != null) { if (editCats) return; cats = cats.includes(d.cat) ? cats.filter((x) => x !== d.cat) : [...cats, d.cat]; cat = cats[0] || ''; return paint(); }
    if (d.fin != null) { fin = fin === d.fin ? '' : d.fin; return paint(); }
    if (d.play != null) { if (editCats) return; play = play === d.play ? '' : d.play; return paint(); }
    if (d.side) { side = d.side; cat = ''; cats = []; fin = ''; play = ''; return paint(); }
    if (d.q) { q = +d.q; return paint(); }
    if (d.del) return removeTag(d.del);
    if (d.sync) return sync(true);
    if (d.view) { view = d.view; put('hta-et-view', view); return paint(); }
    if (d.editcats) { editCats = !editCats; return paint(); }
    if (d.fside) { F.side = d.fside; return paint(); }
    if (d.rep) return report(d.rep === 'sel' ? repPer : d.rep, b);
    if (d.csv) return csv(d.csv);
    if (d.open) { e.preventDefault(); gk = d.open; put('hta-et-game', gk); view = 'tag'; put('hta-et-view', view); return paint(); }
    if (d.newgame) { const opp = (prompt('Opponent?') || '').trim(); if (!opp) return; const date = (prompt('Date (YYYY-MM-DD)?', new Date().toISOString().slice(0, 10)) || '').trim(); const comp = (prompt('Competition?', 'Friendly') || '').trim(); const k = 'X:' + uid(); const c = get('hta-et-custom', {}); c[k] = { k, comp, date, opp, home: true, res: '' }; put('hta-et-custom', c); gk = k; put('hta-et-game', gk); return paint(); }
  });
  app.addEventListener('change', (e) => {
    const t = e.target;
    if (t.dataset.game != null) { gk = t.value; put('hta-et-game', gk); cat = ''; cats = []; fin = ''; play = ''; msg = ''; paint(); }
    if (t.dataset.repper != null) { repPer = t.value; put('hta-et-rep', repPer); return; }
    if (t.dataset.mvcat != null) { const s = settings(); s.grp[side][t.dataset.mvcat] = t.value; saveSettings(s); return paint(); }
    if (t.dataset.fcomp != null) { F.comp = t.value; paint(); }
  });
  app.addEventListener('submit', (e) => {
    e.preventDefault(); const f = e.target, s = settings();
    if (f.dataset.addcat != null) { const v = f.c.value.trim(), gr = f.dataset.grp; if (v) { if (!s[side].includes(v)) s[side] = [...s[side], v]; if (gr) s.grp[side][v] = gr; saveSettings(s); } }
    if (f.dataset.addgrp != null) { const v = f.g.value.trim(); if (v && v !== 'More' && !s.gnames[side].includes(v)) { s.gnames[side] = [...s.gnames[side], v]; saveSettings(s); } }
    if (f.dataset.addplay != null) { const v = f.p.value.trim(); if (v && !s.plays.includes(v)) { s.plays = [...s.plays, v]; saveSettings(s); play = v; } }
    paint();
  });
  window.addEventListener('pagehide', () => { if (Object.keys(dirty()).length) sync(false); });

  fetch('hapoel-games.json', { cache: 'no-store' }).then((r) => r.json()).then((d) => { D = d || D; }).catch(() => {}).finally(() => {
    if (!gk) { const n = (D.upcoming || [])[0]; if (n) gk = `${n.c}:${n.gc}`; }
    paint();
    if (S) { S.onChange((p) => { PLAN = p; paint(); }); S.ready().then(() => { if (Object.keys(dirty()).length) queueSync(); }); }
  });
})();
