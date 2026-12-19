// HTA LAB — Individual characteristics sheet (the staff's "Individual Characteristics" Excel, on the site).
// One card per opponent player: number, name, position, threat level, photo, height / age / club / role,
// scouting keys, and the stats of the games the staff choose (every game, last 3, home, wins, or any games by hand),
// next to his whole season. Numbers come from pregame/<team>.json (EuroLeague) or il/pregame/<team>.json (Winner League).
// What the staff write is saved encrypted in the staff store (record type "isheet", one record per opponent);
// photos are the same encrypted scouting photos as the pre-game report.
(() => {
  const app = document.getElementById('is-app'); if (!app) return;
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const nowIso = () => new Date().toISOString();
  let LG = new URLSearchParams(location.search).get('lg') === 'il' ? 'il' : 'el';
  const BASE = () => (LG === 'il' ? 'il/pregame/' : 'pregame/'), RK = () => (LG === 'il' ? 'il:' + code : code), PH = () => (LG === 'il' ? 'IL_' : 'EL_');
  let IDX = null, D = null, S = null, ST = null, code = '', msg = '', showHidden = false, gamesOpen = false;
  let draft = null; // unsaved changes: { p: {id: {...}}, top: {games, gk, l1, l2, noSeason, order} }
  let dragId = null;
  const PHOTOS = {}, photoState = {};
  const THREATS = ['HIGH', 'MEDIUM', 'LOW'];

  // ---------- the saved record + unsaved changes ----------
  const saved = () => (ST?.isheet?.[RK()] && !ST.isheet[RK()].deleted ? ST.isheet[RK()] : {});
  const TOPK = ['games', 'gk', 'l1', 'l2', 'noSeason', 'order'];
  const cur = () => { const s = saved(), o = { p: { ...(s.p || {}), ...Object.fromEntries(Object.entries(draft?.p || {}).map(([k, v]) => [k, { ...(s.p?.[k] || {}), ...v }])) } }; for (const k of TOPK) o[k] = draft?.top && k in draft.top ? draft.top[k] : s[k]; return o; };
  const setTop = (k, v) => { draft ||= { p: {} }; draft.top ||= {}; draft.top[k] = v; };
  const pf = (id, k) => cur().p[id]?.[k];
  const setP = (id, k, v) => { draft ||= { p: {}, top: {} }; draft.p ||= {}; draft.p[id] = { ...(draft.p[id] || {}), [k]: v }; };
  const dirty = () => !!draft;

  // ---------- games and stats ----------
  const allCodes = () => D.games.map((g) => g.c);
  const selCodes = () => { const g = cur().games; return Array.isArray(g) ? g.filter((c) => allCodes().includes(c)) : allCodes(); };
  // box row: [no,name,min,pts,fgm2,fga2,fgm3,fga3,ftm,fta,ast,tov,oreb,reb,stl,blk,pf,pm,starter,id,pir?,dreb?]
  function statsOf(id, codes) {
    const t = { gp: 0, min: 0, pts: 0, m2: 0, a2: 0, m3: 0, a3: 0, mf: 0, af: 0, or: 0, dr: 0, ast: 0, stl: 0, to: 0, blk: 0, eff: 0, effOk: true };
    for (const g of D.games) {
      if (!codes.includes(g.c)) continue;
      const r = g.pl.find((x) => x[19] === id); if (!r || !(r[2] > 0)) continue;
      t.gp++; t.min += r[2]; t.pts += r[3]; t.m2 += r[4]; t.a2 += r[5]; t.m3 += r[6]; t.a3 += r[7]; t.mf += r[8]; t.af += r[9];
      t.ast += r[10]; t.to += r[11]; t.or += r[12]; t.dr += r[21] != null ? r[21] : r[13] - r[12]; t.stl += r[14]; t.blk += r[15];
      if (r[20] != null) t.eff += r[20]; else t.effOk = false;
    }
    return t;
  }
  const AUTO = { all: 'SEASON', l3: 'LAST 3 GAMES', l5: 'LAST 5 GAMES', l10: 'LAST 10 GAMES', h: 'HOME GAMES', a: 'AWAY GAMES', w: 'IN WINS', lo: 'IN LOSSES', pick: 'SELECTED GAMES' };
  const isAll = () => selCodes().length === allCodes().length;
  const autoL1 = () => (isAll() ? 'SEASON' : AUTO[cur().gk] || 'SELECTED GAMES');
  const L1 = () => String(cur().l1 || '').trim() || autoL1();
  const L2 = () => String(cur().l2 || '').trim() || 'SEASON';
  const twoLines = () => !isAll() && !cur().noSeason;
  const avg = (t, k) => (t.gp ? t[k] / t.gp : null);
  const f1 = (v) => (v == null || !Number.isFinite(v) ? '–' : v.toFixed(1));
  const pct = (m, a) => (a ? Math.round(100 * m / a) + '%' : '–');
  function statRow(label, t, cls) {
    label = esc(label);
    if (!t.gp) return `<tr class="${cls}"><th>${label}</th><td>0</td><td colspan="19" class="is-none">Did not play in these games</td></tr>`;
    const a = (k) => f1(avg(t, k));
    return `<tr class="${cls}"><th>${label}</th><td>${t.gp}</td><td>${a('min')}</td><td class="b">${a('pts')}</td><td>${a('m2')}</td><td>${a('a2')}</td><td class="p">${pct(t.m2, t.a2)}</td><td>${a('m3')}</td><td>${a('a3')}</td><td class="p">${pct(t.m3, t.a3)}</td><td>${a('mf')}</td><td>${a('af')}</td><td class="p">${pct(t.mf, t.af)}</td><td>${a('or')}</td><td>${a('dr')}</td><td class="b">${f1(avg(t, 'or') + avg(t, 'dr'))}</td><td>${a('ast')}</td><td>${a('stl')}</td><td>${a('to')}</td><td>${a('blk')}</td><td class="b">${t.effOk ? a('eff') : '–'}</td></tr>`;
  }
  const HEAD = `<thead><tr><th rowspan="2">STATS</th><th rowspan="2">GP</th><th rowspan="2">MIN</th><th rowspan="2">PTS</th><th colspan="3">2PT</th><th colspan="3">3PT</th><th colspan="3">FT</th><th colspan="3">REB</th><th rowspan="2">AST</th><th rowspan="2">STL</th><th rowspan="2">TO</th><th rowspan="2">BLK</th><th rowspan="2">EFF</th></tr><tr class="sub"><th>M</th><th>A</th><th>%</th><th>M</th><th>A</th><th>%</th><th>M</th><th>A</th><th>%</th><th>OFF</th><th>DEF</th><th>TOT</th></tr></thead>`;

  // ---------- one player card ----------
  const posLabel = (p) => { const s = String(p || '').toLowerCase(); return s.startsWith('g') ? 'GUARD' : s.startsWith('f') ? 'FORWARD' : s.startsWith('c') ? 'CENTER' : String(p || '').toUpperCase(); };
  function card(p, codes, nSel) {
    const id = p.id, hidden = !!pf(id, 'hide'), th = pf(id, 'threat') || '';
    const field = (k, label, def, ph) => { const v = pf(id, k); return `<div class="is-f"><label>${label}</label><input data-pf="${esc(id)}|${k}" value="${esc(v ?? def ?? '')}" placeholder="${esc(ph || '')}"></div>`; };
    const sel = statsOf(id, codes), all = statsOf(id, allCodes());
    return `<article class="is-card${hidden ? ' is-hid' : ''}" data-pid="${esc(id)}" data-drop="1">
<header class="is-h"><span class="is-mv no-print"><span class="is-grip" draggable="true" title="Drag to move">⠿</span><button type="button" data-mv="${esc(id)}|-1" title="Move up">▲</button><button type="button" data-mv="${esc(id)}|1" title="Move down">▼</button></span><span class="is-no">${esc(p.no || '#')}</span><span class="is-name">${esc(p.n)}</span>
<input class="is-pos" data-pf="${esc(id)}|pos" value="${esc(pf(id, 'pos') ?? posLabel(p.pos))}" placeholder="POS">
<label class="is-thl">THREAT</label><select class="is-th is-th-${th.toLowerCase() || 'none'}" data-pf="${esc(id)}|threat"><option value=""${th ? '' : ' selected'}>–</option>${THREATS.map((t) => `<option${t === th ? ' selected' : ''}>${t}</option>`).join('')}</select></header>
<div class="is-body"><div class="is-photo" data-photo="${esc(id)}"><span>PHOTO</span></div>
<div class="is-info">${field('ht', 'HEIGHT', p.ht ? p.ht + ' cm' : '', 'cm')}${field('age', 'AGE', p.age ?? '', '')}${field('club', 'CLUB', D.name, '')}${field('role', 'ROLE', '', 'e.g. Starter, scorer')}
${ST ? `<label class="is-phbtn no-print"><input type="file" accept="image/*" data-photofile="${esc(id)}" hidden>📷 ${photoState[id] || 'Add photo'}</label>` : ''}</div>
<div class="is-keys"><label>SCOUTING KEYS</label><textarea data-pf="${esc(id)}|keys" rows="5" placeholder="Strengths, weaknesses, how to guard him…">${esc(pf(id, 'keys') ?? '')}</textarea><div class="is-kp">${esc(pf(id, 'keys') ?? '').replace(/\n/g, '<br>')}</div></div></div>
<div class="is-tw"><table class="is-st">${HEAD}<tbody>${statRow(L1(), sel, 'is-sel')}${twoLines() ? statRow(L2(), all, 'is-all') : ''}</tbody></table></div>
<footer class="is-foot no-print"><span class="muted small">${p.gp ?? all.gp} games this season</span><button type="button" class="btn ghost small" data-hide="${esc(id)}">${hidden ? 'Show on the sheet' : 'Hide from the sheet'}</button></footer></article>`;
  }

  // ---------- the printed / downloaded sheet: two players per A4 landscape page, big numbers ----------
  const bullet = (line) => { const t = line.replace(/^[-•·*]\s*/, ''), m = t.match(/^(.{2,40}?)\s+[-–—:]\s+(.+)$/); return m ? `<li><b>${esc(m[1])}</b> ${esc(m[2])}</li>` : `<li>${esc(t)}</li>`; };
  function printCard(p, codes) {
    const id = p.id, sel = statsOf(id, codes), all = statsOf(id, allCodes()), th = pf(id, 'threat') || '';
    const keys = String(pf(id, 'keys') ?? '').split('\n').map((x) => x.trim()).filter(Boolean);
    const info = [['HEIGHT', pf(id, 'ht') ?? (p.ht ? p.ht + ' cm' : '')], ['AGE', pf(id, 'age') ?? (p.age ?? '')], ['CLUB', pf(id, 'club') ?? D.name], ['ROLE', pf(id, 'role') ?? '']];
    return `<div class="isp-card"><div class="isp-h"><span class="isp-no">${esc(p.no || '')}</span><span class="isp-nm">${esc(p.n)}</span><span class="isp-pos">${esc(pf(id, 'pos') ?? posLabel(p.pos))}</span><span class="isp-thl">THREAT</span><span class="isp-th isp-th-${th.toLowerCase() || 'none'}">${esc(th || '–')}</span></div>
<div class="isp-b"><div class="isp-ph" data-photo="${esc(id)}"><span>PHOTO</span></div>
<dl class="isp-info">${info.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v) || '–'}</dd>`).join('')}</dl>
<div class="isp-keys"><div class="isp-kh">SCOUTING KEYS</div>${keys.length ? `<ul>${keys.map(bullet).join('')}</ul>` : ''}</div></div>
<table class="isp-st"><thead><tr><th class="l">STATS</th><th>GP</th><th>MIN</th><th>PTS</th><th>2PT</th><th>3PT</th><th>FT</th><th>REB</th><th>AST</th><th>STL</th><th>TO</th><th>BLK</th><th>EFF</th></tr></thead><tbody>${pRow(L1(), sel, 'a')}${twoLines() ? pRow(L2(), all, 'b') : ''}</tbody></table></div>`;
  }
  // printed stats line: fewer, wider columns — the % big, made/attempted per game small under it
  function pRow(label, t, cls) {
    if (!t.gp) return `<tr class="${cls}"><th class="l">${esc(label)}</th><td>0</td><td colspan="11" class="none">Did not play in these games</td></tr>`;
    const A = (k) => t[k] / t.gp, sh = (m, a) => `<td class="sh"><b>${t[a] ? Math.round(100 * t[m] / t[a]) + '%' : '–'}</b><small>${f1(A(m))}/${f1(A(a))}</small></td>`;
    return `<tr class="${cls}"><th class="l">${esc(label)}</th><td>${t.gp}</td><td>${f1(A('min'))}</td><td class="k">${f1(A('pts'))}</td>${sh('m2', 'a2')}${sh('m3', 'a3')}${sh('mf', 'af')}<td class="sh"><b>${f1(A('or') + A('dr'))}</b><small>${f1(A('or'))} off</small></td><td>${f1(A('ast'))}</td><td>${f1(A('stl'))}</td><td>${f1(A('to'))}</td><td>${f1(A('blk'))}</td><td class="k">${t.effOk ? f1(A('eff')) : '–'}</td></tr>`;
  }
  function printView(list, codes) {
    const per = 6, pages = []; for (let i = 0; i < list.length; i += per) pages.push(list.slice(i, i + per));
    const N = codes.length, sub = N === allCodes().length ? `${D.comp} · all ${N} games` : `${D.comp} · ${esc(L1())} (${N} game${N === 1 ? '' : 's'})`;
    return `<div class="isp">${pages.map((pg, i) => `<section class="isp-page"><div class="isp-top"><div class="isp-tl">${D.hapCrest ? `<img src="${esc(D.hapCrest)}" alt="">` : ''}<div><span>HAPOEL TEL AVIV · SCOUTING</span><h2>INDIVIDUAL CHARACTERISTICS</h2></div></div><div class="isp-tr"><div><h3>${esc(D.name)}</h3><span>${sub}</span></div>${D.crest ? `<img src="${esc(D.crest)}" alt="">` : ''}</div></div>
<div class="isp-grid">${pg.map((p) => printCard(p, codes)).join('')}</div>
<div class="isp-ft"><span>Prepared by Danny Danieli, Head of Scouting. Confidential: staff only.</span><span>${i + 1} / ${pages.length}</span></div></section>`).join('')}</div>`;
  }

  // ---------- games picker ----------
  function gameChip(g, on) {
    const w = g.us > g.them, d = new Date(g.date + 'T12:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
    return `<label class="is-g${on ? ' on' : ''}"><input type="checkbox" data-g="${g.c}"${on ? ' checked' : ''}><span class="is-gr ${w ? 'w' : 'l'}">${w ? 'W' : 'L'}</span><span><b>${g.home ? 'vs' : '@'} ${esc(g.opp)}</b><span class="muted small"> ${d} · ${g.us}-${g.them}</span></span></label>`;
  }
  function gamesPanel(codes) {
    const n = codes.length, N = D.games.length;
    const quick = [['all', 'All games'], ['l3', 'Last 3'], ['l5', 'Last 5'], ['l10', 'Last 10'], ['h', 'Home'], ['a', 'Away'], ['w', 'Wins'], ['lo', 'Losses']];
    return `<section class="card is-games no-print"><div class="is-gtop"><div><strong>Stats from ${n === N ? `all ${N} games` : `${n} of ${N} games`}</strong><span class="muted small"> — the first stats line of every card uses these games${n === N ? '' : '; the second line is his whole season'}.</span></div>
<div class="is-quick">${quick.map(([k, l]) => `<button type="button" class="btn small${(cur().gk || (n === N ? 'all' : 'pick')) === k && (k !== 'all' || n === N) ? '' : ' ghost'}" data-quick="${k}">${l}</button>`).join('')}<button type="button" class="btn small" data-gopen="1">${gamesOpen ? 'Close the list' : 'Pick games one by one'}</button></div></div>
<div class="is-names"><label>Name of the first stats line <input data-top="l1" value="${esc(cur().l1 || '')}" placeholder="${esc(autoL1())}" maxlength="28"></label>${isAll() ? '<span class="muted small">All games are chosen, so the cards show one line.</span>' : `<label>Second line <input data-top="l2" value="${esc(cur().l2 || '')}" placeholder="SEASON" maxlength="28"></label><label class="is-ck"><input type="checkbox" data-noseason="1"${cur().noSeason ? '' : ' checked'}> Show the second line (whole season)</label>`}</div>
${gamesOpen ? `<div class="is-glist">${D.games.map((g) => gameChip(g, codes.includes(g.c))).join('')}</div>` : `<p class="muted small is-gsum">${D.games.filter((g) => codes.includes(g.c)).slice(0, 12).map((g) => `${g.home ? 'vs' : '@'} ${esc(g.opp)} (${g.us > g.them ? 'W' : 'L'} ${g.us}-${g.them})`).join(' · ')}${n > 12 ? ' …' : ''}</p>`}</section>`;
  }

  // ---------- the page ----------
  function ordered() {
    const base = D.players.slice().sort((a, b) => (b.min || 0) - (a.min || 0)), ord = cur().order || [];
    const ix = (id) => { const i = ord.indexOf(id); return i < 0 ? 1e6 : i; };
    return base.map((p, i) => [p, ix(p.id), i]).sort((a, b) => a[1] - b[1] || a[2] - b[2]).map((x) => x[0]);
  }
  function moveTo(id, beforeId, dir) {
    const L = ordered().map((p) => p.id), i = L.indexOf(id); if (i < 0) return;
    L.splice(i, 1);
    if (beforeId) { const j = L.indexOf(beforeId); L.splice(j < 0 ? L.length : j, 0, id); }
    else { const vis = ordered().filter((p) => !pf(p.id, 'hide')).map((p) => p.id), k = vis.indexOf(id), nb = vis[k + dir]; if (!nb) { L.splice(i, 0, id); return; } const j = L.indexOf(nb); L.splice(dir < 0 ? j : j + 1, 0, id); }
    setTop('order', L); msg = ''; render();
    app.querySelector(`.is-card[data-pid="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'nearest' });
  }
  function render() {
    const codes = selCodes(), nSel = codes.length;
    const list = ordered();
    const vis = list.filter((p) => !pf(p.id, 'hide')), hid = list.filter((p) => pf(p.id, 'hide'));
    const lgBtn = (k, l) => `<button type="button" class="btn small${LG === k ? '' : ' ghost'}" data-lg="${k}">${l}</button>`;
    const dl = new Date(); const sub = nSel === D.games.length ? `${D.comp} ${D.games.length ? 'all ' + D.games.length + ' games' : ''}` : `${D.comp}: ${nSel} selected game${nSel === 1 ? '' : 's'}`;
    app.innerHTML = `<div class="is-bar no-print"><div class="is-lg">${lgBtn('el', 'EuroLeague')}${lgBtn('il', 'Winner League')}</div>
<label>Opponent <select data-team="1">${IDX.teams.map(([c, n]) => `<option value="${esc(c)}"${c === code ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select></label>
<button type="button" class="btn" data-print="1">⬇ Download / print PDF</button><button type="button" class="btn ghost small" data-resetorder="1"${cur().order ? '' : ' hidden'}>Order by minutes</button>
${!ST ? `<button type="button" class="btn ghost" data-needunlock="1">🔒 Unlock to save</button>` : !S?.canSave?.() ? `<a class="btn ghost" href="scouting.html">🔗 Connect this device to save</a>` : `<button type="button" class="btn${dirty() ? '' : ' ghost'}" data-save="1"${dirty() ? '' : ' disabled'}>${dirty() ? '💾 Save for the staff' : '✓ Nothing new to save'}</button>${dirty() ? '<button type="button" class="btn ghost small" data-discard="1">Discard changes</button>' : ''}`}
<span class="is-msg ${dirty() ? 'warn' : ''}">${esc(msg || (dirty() ? 'Unsaved changes' : ''))}</span></div>
${ST ? '' : `<div class="card no-print is-lock"></div>`}
${gamesPanel(codes)}
<div class="is-sheet"><header class="is-ph"><div class="is-phl">${D.hapCrest ? `<img src="${esc(D.hapCrest)}" alt="">` : ''}<div><span>HAPOEL TEL AVIV · SCOUTING</span><h2>INDIVIDUAL CHARACTERISTICS</h2></div></div><div class="is-phr">${D.crest ? `<img src="${esc(D.crest)}" alt="">` : ''}<div><h3>${esc(D.name)}</h3><span>${esc(sub)} · ${esc(dl.toLocaleDateString('en-GB'))}</span></div></div></header>
<div class="is-grid">${vis.map((p) => card(p, codes, nSel)).join('')}</div>
<p class="is-foottxt">Prepared by Danny Danieli, Head of Scouting. Confidential: staff only.</p></div>
${printView(vis, codes)}
${hid.length ? `<section class="card no-print"><button type="button" class="btn ghost small" data-showhid="1">${showHidden ? 'Hide' : 'Show'} the ${hid.length} hidden player${hid.length === 1 ? '' : 's'}</button>${showHidden ? `<div class="is-grid">${hid.map((p) => card(p, codes, nSel)).join('')}</div>` : ''}</section>` : ''}`;
    if (!ST && S?.unlockForm) app.querySelector('.is-lock').append(S.unlockForm(async () => { ST = S.plan; render(); }, 'The stats are open to everyone. Unlock with the team password to write the scouting keys, threat levels and photos and save them for the staff.'));
    loadPhotos();
  }

  // ---------- photos (same encrypted files as the pre-game report) ----------
  let PK = null, PCFG = null;
  async function loadPhotos() {
    for (const el of app.querySelectorAll('[data-photo]')) { const v = PHOTOS[el.dataset.photo]; if (v) { const i = new Image(); i.src = v; el.replaceChildren(i); el.classList.add('has'); el.dataset.done = '1'; } }
    try {
      const raw = sessionStorage.getItem('hta-internal-key') || localStorage.getItem('hta-photo-key'); if (!raw) return;
      const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
      PK ||= await crypto.subtle.importKey('raw', unb64(raw), 'AES-GCM', false, ['decrypt']);
      PCFG ||= await fetch('staff-cfg.json', { cache: 'no-store' }).then((r) => r.json());
      const slot = Math.floor(Date.now() / 6e5);
      for (const el of app.querySelectorAll('[data-photo]:not([data-done])')) {
        el.dataset.done = '1';
        const pid = el.dataset.photo, id = (PH() + pid).replace(/[^A-Za-z0-9_-]/g, '_');
        (async () => {
          let src = null; try { src = sessionStorage.getItem('hta-ph:pg:' + id); } catch { /* */ }
          if (!src) { try { const r = await fetch(`https://raw.githubusercontent.com/${PCFG.repo}/${PCFG.branch || 'main'}/scouting/photos/${id}.enc?t=${slot}`, { cache: 'no-store' }); if (r.ok) { const o = JSON.parse(await r.text()); src = JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(o.iv) }, PK, unb64(o.ct)))).data || null; if (src) try { sessionStorage.setItem('hta-ph:pg:' + id, src); } catch { /* full */ } } } catch { /* none */ } }
          if (src) { PHOTOS[pid] = src; for (const x of app.querySelectorAll(`[data-photo="${CSS.escape(pid)}"]`)) { const i = new Image(); i.src = src; i.alt = ''; x.replaceChildren(i); x.classList.add('has'); } }
        })();
      }
    } catch { /* photos are optional */ }
  }
  function resizeImage(file, max = 900) {
    return new Promise((res, rej) => {
      const img = new Image(), url = URL.createObjectURL(file);
      img.onload = () => { const k = Math.min(1, max / Math.max(img.width, img.height)), c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url); res(/png|webp/.test(file.type) ? c.toDataURL('image/png') : c.toDataURL('image/jpeg', 0.86)); };
      img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('this file is not an image')); };
      img.src = url;
    });
  }
  async function uploadPhoto(id, file) {
    try {
      photoState[id] = 'Saving…';
      const data = await resizeImage(file); PHOTOS[id] = data;
      try { sessionStorage.setItem('hta-ph:pg:' + (PH() + id).replace(/[^A-Za-z0-9_-]/g, '_'), data); } catch { /* full */ }
      render();
      await S.putPhoto(PH() + id, data);
      photoState[id] = '✓ Saved'; render();
      setTimeout(() => { delete photoState[id]; render(); }, 4000);
    } catch (e) { photoState[id] = 'Not saved'; msg = 'Photo not saved: ' + e.message; render(); }
  }

  // ---------- saving ----------
  async function save() {
    if (!draft) return;
    msg = 'Saving…'; render();
    const d = draft;
    try {
      ST = await S.save((pl) => {
        pl.isheet ||= {}; const k = RK(); const b = pl.isheet[k] && !pl.isheet[k].deleted ? pl.isheet[k] : {};
        const p = { ...(b.p || {}) }; for (const [id, v] of Object.entries(d.p || {})) p[id] = { ...(p[id] || {}), ...v };
        pl.isheet[k] = { ...b, p, ...(d.top || {}), code, lg: LG, updatedAt: nowIso() };
      }, `Individual characteristics: ${D.name}`);
      draft = null; msg = '✓ Saved for the whole staff';
    } catch (e) { msg = 'Not saved: ' + e.message; }
    render();
  }
  const setGames = (list, gk) => { setTop('games', list.length === allCodes().length ? null : list); setTop('gk', list.length === allCodes().length ? 'all' : gk || 'pick'); render(); };

  // ---------- events ----------
  app.addEventListener('input', (e) => {
    const d = e.target.dataset;
    if (d.top) { setTop(d.top, e.target.value); const was = true; app.querySelectorAll('.is-st tr.' + (d.top === 'l1' ? 'is-sel' : 'is-all') + ' th').forEach((th) => { th.textContent = (e.target.value.trim() || (d.top === 'l1' ? autoL1() : 'SEASON')); }); const b = app.querySelector('[data-save]'); if (b) { b.disabled = false; b.classList.remove('ghost'); b.textContent = '💾 Save for the staff'; } const m = app.querySelector('.is-msg'); if (m) { m.textContent = 'Unsaved changes'; m.classList.add('warn'); } return; }
    if (d.pf) { const [id, k] = [d.pf.slice(0, d.pf.lastIndexOf('|')), d.pf.slice(d.pf.lastIndexOf('|') + 1)]; const was = dirty(); setP(id, k, e.target.value); if (!was) { const b = app.querySelector('[data-save]'); if (b) { b.disabled = false; b.classList.remove('ghost'); b.textContent = '💾 Save for the staff'; } const m = app.querySelector('.is-msg'); if (m) { m.textContent = 'Unsaved changes'; m.classList.add('warn'); } } }
  });
  app.addEventListener('change', (e) => {
    const d = e.target.dataset;
    if (d.team) { if (dirty() && !confirm('You have unsaved changes on this team. Leave without saving?')) { e.target.value = code; return; } load(e.target.value); return; }
    if (d.pf && e.target.tagName === 'SELECT') { const i = d.pf.lastIndexOf('|'); setP(d.pf.slice(0, i), d.pf.slice(i + 1), e.target.value); msg = ''; render(); return; }
    if (d.noseason) { setTop('noSeason', !e.target.checked); render(); return; }
    if (d.g) { const c = Number(d.g), h = new Set(selCodes()); if (e.target.checked) h.add(c); else h.delete(c); setGames(allCodes().filter((x) => h.has(x))); return; }
    if (d.photofile) { const f = e.target.files?.[0]; if (f) uploadPhoto(d.photofile, f); }
  });
  app.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
    if (d.lg) { if (d.lg !== LG) { if (dirty() && !confirm('Leave without saving your changes?')) return; LG = d.lg; boot(true); } return; }
    if (d.print) { render(); setTimeout(() => window.print(), 60); return; }
    if (d.mv) { const i = d.mv.lastIndexOf('|'); moveTo(d.mv.slice(0, i), null, Number(d.mv.slice(i + 1))); return; }
    if (d.resetorder) { setTop('order', null); render(); return; }
    if (d.save) { save(); return; }
    if (d.needunlock) { const f = app.querySelector('.is-lock'); f?.scrollIntoView({ block: 'center' }); f?.querySelector('input[type=password]')?.focus(); msg = 'Type the team password below and press Unlock, then Save.'; const m = app.querySelector('.is-msg'); if (m) m.textContent = msg; return; }
    if (d.discard) { if (confirm('Discard your unsaved changes?')) { draft = null; msg = ''; render(); } return; }
    if (d.gopen) { gamesOpen = !gamesOpen; render(); return; }
    if (d.showhid) { showHidden = !showHidden; render(); return; }
    if (d.hide) { setP(d.hide, 'hide', !pf(d.hide, 'hide')); msg = ''; render(); return; }
    if (d.quick) {
      const G = D.games, q = d.quick;
      const L = q === 'all' ? G : q === 'l3' ? G.slice(0, 3) : q === 'l5' ? G.slice(0, 5) : q === 'l10' ? G.slice(0, 10) : G.filter((g) => (q === 'h' ? g.home : q === 'a' ? !g.home : q === 'w' ? g.us > g.them : g.us < g.them));
      setGames(L.map((g) => g.c), q); return;
    }
  });
  window.addEventListener('beforeprint', () => { if (D) render(); });
  app.addEventListener('dragstart', (e) => { const g = e.target.closest?.('.is-grip'); const c = g?.closest('.is-card'); if (!c) return; dragId = c.dataset.pid; c.classList.add('dragging'); try { e.dataTransfer.setData('text/plain', dragId); e.dataTransfer.effectAllowed = 'move'; } catch { /* */ } });
  app.addEventListener('dragend', () => { dragId = null; app.querySelectorAll('.dragging,.drop-before').forEach((x) => x.classList.remove('dragging', 'drop-before')); });
  app.addEventListener('dragover', (e) => { if (!dragId) return; const c = e.target.closest('.is-card[data-drop]'); if (!c || c.dataset.pid === dragId) return; e.preventDefault(); app.querySelectorAll('.drop-before').forEach((x) => x.classList.remove('drop-before')); c.classList.add('drop-before'); });
  app.addEventListener('drop', (e) => { if (!dragId) return; const c = e.target.closest('.is-card[data-drop]'); const id = dragId; dragId = null; if (!c || c.dataset.pid === id) return; e.preventDefault(); moveTo(id, c.dataset.pid); });
  window.addEventListener('beforeunload', (e) => { if (dirty()) { e.preventDefault(); e.returnValue = ''; } });

  async function load(c) {
    code = c; draft = null; msg = ''; gamesOpen = false; showHidden = false;
    try { D = await (await fetch(`${BASE()}${encodeURIComponent(c)}.json`, { cache: 'no-store' })).json(); } catch { app.innerHTML = '<p class="muted">Could not load this team.</p>'; return; }
    try { history.replaceState(null, '', `?${LG === 'il' ? 'lg=il&' : ''}team=${encodeURIComponent(c)}`); } catch { /* */ }
    render();
  }
  async function boot(switching) {
    const qs = new URLSearchParams(location.search);
    if (!switching && !qs.get('lg') && !qs.get('team')) {
      try {
        const nx = (ix) => Math.min(...(ix?.teams || []).map((t) => (t[3] ? new Date(t[3]).getTime() : Infinity)).filter((u) => u > Date.now() - 3 * 3600e3), Infinity);
        const [e, i] = await Promise.all(['pregame/', 'il/pregame/'].map((b) => fetch(b + 'index.json', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null)));
        if (nx(i) < nx(e)) LG = 'il';
      } catch { /* keep EuroLeague */ }
    }
    try { IDX = await (await fetch(BASE() + 'index.json', { cache: 'no-store' })).json(); } catch { app.textContent = 'Could not load the list of opponents.'; return; }
    if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname) && qs.has('demo')) { const mem = { isheet: {} }; window.HTAStaff = { ready: async () => mem, save: async (fn) => { fn(mem); return mem; }, canSave: () => true, putPhoto: async () => 'demo', plan: mem }; }
    if (!switching) { S = window.HTAStaff; ST = S ? await S.ready() : null; S?.onChange?.((pl) => { ST = pl; }); }
    const want = switching ? null : qs.get('team');
    const now = Date.now(), next = IDX.teams.find((t) => t[3] && new Date(t[3]).getTime() > now - 3 * 3600e3);
    await load(IDX.teams.some((t) => t[0] === want) ? want : (next || IDX.teams[0])[0]);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => boot()); else boot();
})();
