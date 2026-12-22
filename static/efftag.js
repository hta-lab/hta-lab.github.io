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
  const settings = () => { const st = PLAN?.etag?._settings; const loc = get('hta-et-settings', null); const s = st && (!loc || (st.updatedAt || '') >= (loc.updatedAt || '')) ? st : loc; const v2 = s?.v === 2, extra = (L) => (L || []).filter((c) => !BASE.includes(c)); return { v: 2, O: v2 && s?.O?.length ? s.O : [...NEWO, ...extra(s?.O).filter((c) => !NEWO.includes(c))], D: v2 && s?.D?.length ? s.D : [...NEWD, ...extra(s?.D).filter((c) => !NEWD.includes(c))], plays: s?.plays || [], updatedAt: s?.updatedAt || '' }; };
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
<div class="et-cats">${(() => { const G = side === 'O' ? GO : GD, inG = new Set(G.flatMap((g) => g[1])), btn = (c) => { const i = st[side].indexOf(c); return `<button type="button" class="et-cat${cats.includes(c) ? ' on' : ''}" data-cat="${esc(c)}">${esc(c)}${editCats ? ` <span class="et-rm" data-rmcat="${i}">✕</span>` : ''}</button>`; }; const more = st[side].filter((c) => !inG.has(c)); return [...G.map(([gl, L]) => [gl, L.filter((c) => st[side].includes(c))]), ['More', more]].filter(([, L]) => L.length).map(([gl, L]) => `<div class="et-grp"><span class="et-gl">${esc(gl)}</span>${L.map(btn).join('')}</div>`).join(''); })()}${editCats ? `<form class="et-add" data-addcat="1"><input name="c" placeholder="New type" maxlength="40"><button class="btn small">Add</button></form>` : ''}</div>
${cats.some((c) => finOn(c, side)) ? `<h3>Finish <span class="muted small">(P&R${side === 'D' ? ' / drags' : ''})</span></h3><div class="et-cats">${FIN.map((f) => `<button type="button" class="et-cat et-fin${f === fin ? ' on' : ''}" data-fin="${esc(f)}">${esc(f)}</button>`).join('')}</div>` : ''}${side === 'O' ? `<h3>Our set <span class="muted small">(optional — counted in the set too)</span></h3><div class="et-cats et-plays">${st.plays.map((p, i) => `<button type="button" class="et-cat${p === play ? ' on' : ''}" data-play="${esc(p)}">${esc(p)}${editCats ? ` <span class="et-rm" data-rmplay="${i}">✕</span>` : ''}</button>`).join('')}<form class="et-add" data-addplay="1"><input name="p" placeholder="Add a play (e.g. Horns Flare)" maxlength="40"><button class="btn small">Add</button></form></div>` : ''}
</div><div class="et-right">
<h3>2 · Result</h3><div class="et-res">${RES.map((r) => `<button type="button" class="et-r et-r${r[0]}" data-res="${r[0]}">${r[1]}</button>`).join('')}</div><h3>Or: action only <span class="muted small">(not a possession — no shot or TOV)</span></h3><div class="et-res et-ex">${EXR.map((r) => `<button type="button" class="et-r et-r${r[0]}" data-res="${r[0]}">${r[1]}</button>`).join('')}</div>
<p class="muted small">One tap = one possession. FD = fouled: use the FT buttons. A possession counts in every type you picked and in the set. Selected: <strong>${esc(cats.join(' + ') || '— pick a type (you can pick more than one)')}</strong>${fin && cats.some((c) => finOn(c, side)) ? ' · ' + esc(fin) : ''}${play ? ' · set ' + esc(play) : ''} · ${qn(q)}</p>
${msg ? `<p class="im-msg">${esc(msg)}</p>` : ''}
<div class="et-kpis">${box('Our offense — PPP', agg(O))}${box('Our defense — their PPP', agg(Dd))}</div>
<div class="et-sync"><button type="button" class="btn small" data-sync="1"${busy ? ' disabled' : ''}>${busy ? 'Saving…' : '💾 Save to the database'}</button> <span class="muted small">${pend ? `${pend} game(s) with changes not in the database yet — kept on this device` : 'All saved'}${lastSync ? ' · last save ' + lastSync : ''}. Saves by itself a minute after the last tag when this device is connected.</span></div>
${log ? `<h3>Last tags</h3><ul class="et-log">${log}</ul>` : ''}</div></div></section>
<section class="card"><h2>${esc(gname(g))}</h2>${catTable(O, st.O, 'Offense — how we scored')}${finTable(O, 'O')}${playTable(O)}${catTable(Dd, st.D, 'Defense — how they scored on us')}${finTable(Dd, 'D')}
<p class="no-print"><button type="button" class="btn ghost small" data-csv="game">⬇ Download this game (CSV)</button> <button type="button" class="btn ghost small" onclick="window.print()">🖨 Print</button></p></section>`;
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
    const b = e.target.closest('[data-res],[data-cat],[data-fin],[data-play],[data-side],[data-q],[data-del],[data-sync],[data-view],[data-editcats],[data-rmcat],[data-rmplay],[data-newgame],[data-csv],[data-fside],[data-open]'); if (!b) return;
    const d = b.dataset;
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
    if (d.csv) return csv(d.csv);
    if (d.open) { e.preventDefault(); gk = d.open; put('hta-et-game', gk); view = 'tag'; put('hta-et-view', view); return paint(); }
    if (d.newgame) { const opp = (prompt('Opponent?') || '').trim(); if (!opp) return; const date = (prompt('Date (YYYY-MM-DD)?', new Date().toISOString().slice(0, 10)) || '').trim(); const comp = (prompt('Competition?', 'Friendly') || '').trim(); const k = 'X:' + uid(); const c = get('hta-et-custom', {}); c[k] = { k, comp, date, opp, home: true, res: '' }; put('hta-et-custom', c); gk = k; put('hta-et-game', gk); return paint(); }
  });
  app.addEventListener('change', (e) => {
    const t = e.target;
    if (t.dataset.game != null) { gk = t.value; put('hta-et-game', gk); cat = ''; cats = []; fin = ''; play = ''; msg = ''; paint(); }
    if (t.dataset.fcomp != null) { F.comp = t.value; paint(); }
  });
  app.addEventListener('submit', (e) => {
    e.preventDefault(); const f = e.target, s = settings();
    if (f.dataset.addcat != null) { const v = f.c.value.trim(); if (v && !s[side].includes(v)) { s[side] = [...s[side], v]; saveSettings(s); } }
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
