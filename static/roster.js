// HTA LAB — Our team: roster report. Every person on the team with number, name, position, height, age and
// nationality, from the EuroLeague and Winner League rosters (roster-hapoel.json, rebuilt with the site).
// Everything is editable; the staff's changes, added people (players or staff) and the order are saved encrypted
// in the staff store (record type "scout", key "roster:HTA").
(() => {
  const app = document.getElementById('rr-app'); if (!app) return;
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const KEY = 'roster:HTA';
  let D = null, S = null, ST = null, edit = false, msg = '', stats = { EL: new Map(), WL: new Map() }, crest = null, PK = null, PCFG = null;
  const PHOTOS = {}, photoState = {};
  // photos: the same encrypted files as the scouting reports (scouting/photos/EL_<id>.enc or IL_<id>.enc)
  const phId = (p) => (p.el ? 'EL_' + p.el : p.il ? 'IL_' + p.il : 'RR_' + p.id).replace(/[^A-Za-z0-9_-]/g, '_');
  const R = () => (ST?.scout?.[KEY] && !ST.scout[KEY].deleted ? ST.scout[KEY] : {});
  const today = () => new Date().toISOString().slice(0, 10);
  const ageOf = (b) => { if (!/^\d{4}-\d{2}-\d{2}$/.test(b || '')) return null; const [y, m, d] = b.split('-').map(Number), [ty, tm, td] = today().split('-').map(Number); let a = ty - y; if (tm < m || (tm === m && td < d)) a--; return a > 10 && a < 90 ? a : null; };
  const fmtDate = (b) => (/^\d{4}-\d{2}-\d{2}$/.test(b || '') ? new Date(b + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
  const NAT = (n) => ({ 'United States of America': 'USA', 'United States': 'USA', 'United Kingdom': 'UK', 'Bosnia and Herzegovina': 'Bosnia & Herz.' }[n] || n);
  const POS = ['Guard', 'Forward', 'Center', 'Point guard', 'Shooting guard', 'Small forward', 'Power forward'];
  const FIELDS = [['no', '#', 'w3'], ['n', 'Name', 'w14'], ['pos', 'Position', 'w8'], ['ht', 'Height (cm)', 'w4'], ['birth', 'Date of birth', 'w8', 'date'], ['nat', 'Nationality', 'w9'], ['born', 'Born in', 'w8'], ['note', 'Note', 'w14']];
  const SFIELDS = [['n', 'Name', 'w14'], ['role', 'Role', 'w12'], ['birth', 'Date of birth', 'w8', 'date'], ['nat', 'Nationality', 'w9'], ['note', 'Note', 'w14']];

  // the merged list: built roster + staff edits + people the staff added, in the staff's order
  function people() {
    const r = R(), ed = r.edits || {};
    const base = (D?.players || []).map((p) => ({ ...p, kind: 'player', auto: true }));
    const all = [...base, ...(r.add || [])].map((p) => ({ ...p, ...(ed[p.id] || {}) }));
    const ord = r.order || [], ix = (id) => { const i = ord.indexOf(id); return i < 0 ? 1e4 : i; };
    const nn = (v) => (v === '' || v == null || !Number.isFinite(Number(v)) ? 999 : Number(v));
    return all.sort((a, b) => ix(a.id) - ix(b.id) || nn(a.no) - nn(b.no));
  }
  const hidden = () => new Set(R().hide || []);
  const statCell = (lg, p) => { const id = lg === 'EL' ? p.el : p.il, x = id ? stats[lg].get(id) : null; return x && x.gp ? `<b>${x.gp}</b> G · <b>${(x.t[0] / x.gp).toFixed(1)}</b> PTS · ${(x.min / x.gp).toFixed(0)}′` : '<span class="muted">–</span>'; };

  async function loadStats() {
    for (const [lg, base] of [['EL', 'pregame/'], ['WL', 'il/pregame/']]) {
      try {
        const ix = await (await fetch(base + 'index.json', { cache: 'no-store' })).json();
        const c = ix.teams?.[0]?.[0]; if (!c) continue;
        const t = await (await fetch(base + encodeURIComponent(c) + '.json', { cache: 'no-store' })).json();
        crest ||= t.hapCrest || null;
        for (const p of t.hap?.roster || []) stats[lg].set(p.id, p);
      } catch { /* numbers are optional */ }
    }
  }

  async function put(fn, label) {
    msg = 'Saving…'; render();
    try { ST = await S.save((pl) => { pl.scout ||= {}; const b = pl.scout[KEY] && !pl.scout[KEY].deleted ? pl.scout[KEY] : { code: KEY }; pl.scout[KEY] = { ...fn({ ...b, edits: { ...(b.edits || {}) }, add: [...(b.add || [])], hide: [...(b.hide || [])], order: [...(b.order || [])] }), code: KEY, updatedAt: new Date().toISOString() }; }, label || 'Roster report'); msg = '✓ Saved for the staff'; }
    catch (e) { msg = 'Not saved: ' + e.message; }
    render();
  }

  function inputs(p, F) {
    return F.map(([k, l, w, type]) => {
      if (k === 'pos') return `<td><input list="rr-pos" class="${w}" data-f="${esc(p.id)}|${k}" value="${esc(p[k] ?? '')}" aria-label="${l}"></td>`;
      return `<td><input class="${w}"${type === 'date' ? ' type="date"' : ''} data-f="${esc(p.id)}|${k}" value="${esc(p[k] ?? '')}" aria-label="${l}"${k === 'note' ? ' placeholder="optional"' : ''}></td>`;
    }).join('');
  }
  function ctl(p, hid) {
    return `<td class="rr-ctl no-print"><button type="button" data-mv="${esc(p.id)}|-1" title="Move up">↑</button><button type="button" data-mv="${esc(p.id)}|1" title="Move down">↓</button><button type="button" data-hide="${esc(p.id)}" title="${hid ? 'Show in the report' : 'Hide from the report'}">${hid ? '👁' : '✕'}</button>${p.auto ? '' : `<button type="button" data-del="${esc(p.id)}" title="Delete">🗑</button>`}</td>`;
  }

  function playersTable(L) {
    const hid = hidden();
    if (edit) {
      return `<div class="rr-scroll"><table class="rr-tab rr-edit"><thead><tr>${FIELDS.map(([, l]) => `<th>${l}</th>`).join('')}<th>Age</th><th class="no-print"></th></tr></thead><tbody>${L.map((p) => `<tr class="${hid.has(p.id) ? 'rr-off' : ''}">${inputs(p, FIELDS)}<td class="c"><b>${ageOf(p.birth) ?? p.age ?? '–'}</b></td>${ctl(p, hid.has(p.id))}</tr>`).join('')}</tbody></table></div>`;
    }
    const V = L.filter((p) => !hid.has(p.id));
    return `<div class="rr-scroll"><table class="rr-tab"><thead><tr><th class="c">#</th><th>Name</th><th>Position</th><th class="c">Height</th><th class="c">Age</th><th>Date of birth</th><th>Nationality</th><th>Competitions</th><th>EuroLeague</th><th>Winner League</th></tr></thead><tbody>${V.map((p) => `<tr><td class="c rr-no">${esc(p.no || '')}</td><td class="rr-n">${esc(p.n)}${p.note ? `<small>${esc(p.note)}</small>` : ''}</td><td>${esc(p.pos || '')}</td><td class="c">${p.ht ? esc(p.ht) + ' cm' : ''}</td><td class="c"><b>${ageOf(p.birth) ?? p.age ?? ''}</b></td><td>${fmtDate(p.birth)}</td><td><b>${esc(NAT(p.nat || ''))}</b>${p.born ? `<small>born in ${esc(NAT(p.born))}</small>` : ''}</td><td>${(p.comps || []).map((c) => `<i class="rr-c ${c}">${c}</i>`).join('')}</td><td>${statCell('EL', p)}</td><td>${statCell('WL', p)}</td></tr>`).join('')}</tbody></table></div>`;
  }
  // full season lines per competition (from the pre-game data: same numbers as the rest of the site)
  const TK = ['pts', 'fgm2', 'fga2', 'fgm3', 'fga3', 'ftm', 'fta', 'oreb', 'dreb', 'reb', 'ast', 'stl', 'tov', 'blk', 'pf'], ti = Object.fromEntries(TK.map((k, i) => [k, i]));
  const lineOf = (lg, p) => { const id = lg === 'EL' ? p.el : p.il; return id ? stats[lg].get(id) : null; };
  function comboOf(p) { const a = lineOf('EL', p), b = lineOf('WL', p); if (!a?.gp || !b?.gp) return null; return { gp: a.gp + b.gp, gs: (a.gs || 0) + (b.gs || 0), min: a.min + b.min, t: a.t.map((v, i) => (v || 0) + (b.t[i] || 0)) }; }
  function statsTable(title, L, get, noTot = false) {
    const rows = L.map((p) => [p, get(p)]).filter(([, x]) => x?.gp);
    if (!rows.length) return '';
    const v = (x, k) => x.t[ti[k]] || 0, g = (x, k) => (v(x, k) / x.gp).toFixed(1), pc = (m, a) => (a ? (100 * m / a).toFixed(1) + '%' : '–');
    const pct = (x, m, a) => `${(v(x, m) / x.gp).toFixed(1)}-${(v(x, a) / x.gp).toFixed(1)}<small>${pc(v(x, m), v(x, a))}</small>`;
    const sum = (k) => rows.reduce((s2, [, x]) => s2 + v(x, k), 0);
    const tg = Math.max(...rows.map(([, x]) => x.gp));
    return `<h3 class="rr-h2">${esc(title)}</h3><div class="rr-scroll"><table class="rr-tab rr-st"><thead><tr><th class="c">#</th><th>Player</th><th class="c">GP-GS</th><th class="c">MIN</th><th class="c">PTS</th><th class="c">2P</th><th class="c">3P</th><th class="c">FT</th><th class="c">ORB</th><th class="c">REB</th><th class="c">AST</th><th class="c">STL</th><th class="c">TO</th><th class="c">BLK</th><th class="c">PF</th></tr></thead><tbody>${rows.sort((a, b) => v(b[1], 'pts') / b[1].gp - v(a[1], 'pts') / a[1].gp).map(([p, x]) => `<tr><td class="c rr-no">${esc(p.no || '')}</td><td class="rr-n">${esc(p.n)}</td><td class="c">${x.gp}-${x.gs || 0}</td><td class="c">${(x.min / x.gp).toFixed(1)}</td><td class="c rr-pts">${g(x, 'pts')}</td><td class="c">${pct(x, 'fgm2', 'fga2')}</td><td class="c">${pct(x, 'fgm3', 'fga3')}</td><td class="c">${pct(x, 'ftm', 'fta')}</td>${['oreb', 'reb', 'ast', 'stl', 'tov', 'blk', 'pf'].map((k) => `<td class="c">${g(x, k)}</td>`).join('')}</tr>`).join('')}${noTot ? '' : `<tr class="rr-tot"><td></td><td class="rr-n">TEAM AVERAGE (${tg} G)</td><td></td><td></td><td class="c">${(sum('pts') / tg).toFixed(1)}</td><td class="c">${(sum('fgm2') / tg).toFixed(1)}-${(sum('fga2') / tg).toFixed(1)}<small>${pc(sum('fgm2'), sum('fga2'))}</small></td><td class="c">${(sum('fgm3') / tg).toFixed(1)}-${(sum('fga3') / tg).toFixed(1)}<small>${pc(sum('fgm3'), sum('fga3'))}</small></td><td class="c">${(sum('ftm') / tg).toFixed(1)}-${(sum('fta') / tg).toFixed(1)}<small>${pc(sum('ftm'), sum('fta'))}</small></td>${['oreb', 'reb', 'ast', 'stl', 'tov', 'blk', 'pf'].map((k) => `<td class="c">${(sum(k) / tg).toFixed(1)}</td>`).join('')}</tr>`}</tbody></table></div>`;
  }
  function statsSection(pl) {
    const V = pl.filter((p) => !hidden().has(p.id)), r = R();
    if (r.noStats) return edit ? '<p class="no-print"><button type="button" class="btn ghost small" data-togstats="1">👁 Show the stats in the report</button></p>' : '';
    const html = statsTable('EuroLeague 2026-27 — per game', V, (p) => lineOf('EL', p)) + statsTable('Winner League 2026-27 — per game', V, (p) => lineOf('WL', p)) + statsTable('Both competitions combined — per game (players who played in both)', V, comboOf, true);
    return html ? `<div class="rr-stats"><h2 class="rr-h">Stats${edit ? ' <button type="button" class="btn ghost small no-print" data-togstats="1">✕ Hide the stats from the report</button>' : ''}</h2>${html}</div>` : '';
  }
  async function loadPhotos() {
    for (const el of app.querySelectorAll('[data-photo]')) { const v = PHOTOS[el.dataset.photo]; if (v) { const i = new Image(); i.src = v; i.alt = ''; el.replaceChildren(i); el.classList.add('has'); el.dataset.done = '1'; } }
    try {
      const raw = sessionStorage.getItem('hta-internal-key') || localStorage.getItem('hta-photo-key'); if (!raw) return;
      const unb64 = (x) => Uint8Array.from(atob(x), (c) => c.charCodeAt(0));
      PK ||= await crypto.subtle.importKey('raw', unb64(raw), 'AES-GCM', false, ['decrypt']);
      PCFG ||= await fetch('staff-cfg.json', { cache: 'no-store' }).then((r) => r.json());
      const slot = Math.floor(Date.now() / 6e5), want = new Map();
      for (const el of app.querySelectorAll('[data-photo]:not([data-done])')) { el.dataset.done = '1'; const id = el.dataset.photo; (want.get(id) || want.set(id, []).get(id)).push(el); }
      for (const [id, els] of want) (async () => {
        let src = null; try { src = sessionStorage.getItem('hta-ph:pg:' + id); } catch { /* */ }
        if (!src) { try { const r = await fetch(`https://raw.githubusercontent.com/${PCFG.repo}/${PCFG.branch || 'main'}/scouting/photos/${id}.enc?t=${slot}`, { cache: 'no-store' }); if (r.ok) { const o = JSON.parse(await r.text()); src = JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(o.iv) }, PK, unb64(o.ct)))).data || null; try { if (src) sessionStorage.setItem('hta-ph:pg:' + id, src); } catch { /* full */ } } } catch { /* no photo */ } }
        if (src) { PHOTOS[id] = src; for (const el of els) { const i = new Image(); i.src = src; i.alt = ''; el.replaceChildren(i); el.classList.add('has'); } }
      })();
    } catch { /* photos are optional */ }
  }
  function resizeImage(file, max = 900) {
    return new Promise((res, rej) => {
      const img = new Image(), url = URL.createObjectURL(file);
      img.onload = () => { const k = Math.min(1, max / Math.max(img.width, img.height)), c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url); res(/png|webp|gif/.test(file.type) ? c.toDataURL('image/webp', 0.9) : c.toDataURL('image/jpeg', 0.85)); };
      img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('this file is not an image')); };
      img.src = url;
    });
  }
  async function uploadPhoto(id, file) {
    try {
      photoState[id] = 'Saving…'; const data = await resizeImage(file); PHOTOS[id] = data;
      try { sessionStorage.setItem('hta-ph:pg:' + id, data); } catch { /* full */ }
      render(); await S.putPhoto(id, data); photoState[id] = '✓ Saved'; render(); setTimeout(() => { delete photoState[id]; }, 4000);
    } catch (e) { photoState[id] = 'Not saved'; msg = 'Photo not saved: ' + e.message; render(); }
  }
  const ph = (p, cls) => `<div class="${cls}" data-photo="${phId(p)}"><span>${esc(p.no || '')}</span></div>`;
  const mini = (lg, p) => { const x = lineOf(lg, p); if (!x?.gp) return ''; const v = (k) => x.t[ti[k]] || 0, g = (k) => (v(k) / x.gp).toFixed(1); return `<div class="rr-ml"><i class="rr-c ${lg}">${lg}</i><span><b>${x.gp}</b>GP</span><span><b>${g('pts')}</b>PTS</span><span><b>${g('reb')}</b>REB</span><span><b>${g('ast')}</b>AST</span><span><b>${v('fga3') ? (100 * v('fgm3') / v('fga3')).toFixed(0) + '%' : '–'}</b>3P</span><span><b>${(x.min / x.gp).toFixed(0)}</b>MIN</span></div>`; };
  function cards(pl) {
    const V = pl.filter((p) => !hidden().has(p.id));
    return `<div class="rr-cards">${V.map((p) => `<article class="rr-card">${ph(p, 'rr-ph')}<div class="rr-cb"><div class="rr-ct"><b class="rr-cno">${esc(p.no || '')}</b><h3>${esc(p.n)}</h3></div>
<div class="rr-facts"><span><small>Position</small>${esc(p.pos || '–')}</span><span><small>Height</small>${p.ht ? esc(p.ht) + ' cm' : '–'}</span><span><small>Age</small>${ageOf(p.birth) ?? p.age ?? '–'}</span><span><small>Born</small>${fmtDate(p.birth) || '–'}</span><span class="w"><small>Nationality</small>${esc(NAT(p.nat || '')) || '–'}${p.born ? ` <em>(born in ${esc(NAT(p.born))})</em>` : ''}</span></div>
${mini('EL', p)}${mini('WL', p)}${p.note ? `<p class="rr-cnote">${esc(p.note)}</p>` : ''}
${ST ? `<label class="rr-phbtn no-print"><input type="file" accept="image/*" data-photofile="${phId(p)}" hidden>📷 ${photoState[phId(p)] || (PHOTOS[phId(p)] ? 'Change photo' : 'Add photo')}</label>` : ''}</div></article>`).join('')}</div>`;
  }
  function cover(pl, sf, title) {
    const V = pl.filter((p) => !hidden().has(p.id)), S2 = sf.filter((p) => !hidden().has(p.id));
    const ages = V.map((p) => ageOf(p.birth) ?? p.age).filter((a) => a != null), hts = V.map((p) => Number(p.ht)).filter((h) => h > 0), nats = new Set(V.map((p) => p.nat).filter(Boolean));
    const el = stats.EL.size ? [...stats.EL.values()][0] : null;
    return `<section class="rr-cover"><div class="pgc-top"><span class="pgc-cr">${crest ? `<img src="${esc(crest)}" alt="">` : ''}</span><div class="pgc-k">Hapoel Tel Aviv · Team report</div><span></span></div>
<div class="pgc-mid"><p class="pgc-r">EuroLeague · Winner League · ${esc(seasonTxt())}</p><h1><span>${esc(title)}</span></h1><p class="pgc-d">Personnel, profiles and season stats</p></div>
<div class="pgc-big"><div><b>${V.length}</b><span>Players</span></div><div><b>${ages.length ? (ages.reduce((a, b) => a + b, 0) / ages.length).toFixed(1) : '–'}</b><span>Average age</span></div><div><b>${hts.length ? Math.round(hts.reduce((a, b) => a + b, 0) / hts.length) : '–'}</b><span>Average height</span></div><div><b>${V.filter((p) => p.nat === 'Israel').length}</b><span>Israelis</span></div><div><b>${nats.size}</b><span>Nationalities</span></div></div>
<div class="rr-cgrid">${V.map((p) => `<div>${ph(p, 'rr-cph')}<b>${esc(p.no || '')}</b><span>${esc(p.n)}</span></div>`).join('')}</div>
${S2.length ? `<div class="rr-cstaff">${S2.map((p) => `<span><b>${esc(p.role || 'Staff')}</b>${esc(p.n)}</span>`).join('')}</div>` : ''}
<div class="pgc-foot"><span>Prepared by Danny Danieli — Head of Scouting</span><span>Hapoel Tel Aviv · Confidential — staff only</span></div></section>`;
  }
  const seasonTxt = () => (D?.season ? 'Season ' + D.season.replace(/\D/g, '') + '-' + String(Number(D.season.replace(/\D/g, '')) + 1).slice(2) : '');
  function staffTable(L) {
    const hid = hidden();
    if (!L.length) return edit ? '<p class="muted">No staff members yet — add the coaches and the rest of the staff with the button above.</p>' : '';
    if (edit) return `<div class="rr-scroll"><table class="rr-tab rr-edit"><thead><tr>${SFIELDS.map(([, l]) => `<th>${l}</th>`).join('')}<th>Age</th><th class="no-print"></th></tr></thead><tbody>${L.map((p) => `<tr class="${hid.has(p.id) ? 'rr-off' : ''}">${inputs(p, SFIELDS)}<td class="c"><b>${ageOf(p.birth) ?? '–'}</b></td>${ctl(p, hid.has(p.id))}</tr>`).join('')}</tbody></table></div>`;
    const V = L.filter((p) => !hid.has(p.id)); if (!V.length) return '';
    return `<div class="rr-scroll"><table class="rr-tab"><thead><tr><th>Name</th><th>Role</th><th class="c">Age</th><th>Date of birth</th><th>Nationality</th><th>Note</th></tr></thead><tbody>${V.map((p) => `<tr><td class="rr-n">${esc(p.n)}</td><td><b>${esc(p.role || '')}</b></td><td class="c"><b>${ageOf(p.birth) ?? ''}</b></td><td>${fmtDate(p.birth)}</td><td><b>${esc(p.nat || '')}</b></td><td>${esc(p.note || '')}</td></tr>`).join('')}</tbody></table></div>`;
  }
  function summary(L) {
    const V = L.filter((p) => !hidden().has(p.id)), ages = V.map((p) => ageOf(p.birth) ?? p.age).filter((a) => a != null), hts = V.map((p) => Number(p.ht)).filter((h) => h > 0);
    const nats = {}; V.forEach((p) => { if (p.nat) nats[p.nat] = (nats[p.nat] || 0) + 1; });
    const isr = nats.Israel || 0;
    return `<div class="rr-sum"><div><b>${V.length}</b><span>Players</span></div><div><b>${ages.length ? (ages.reduce((a, b) => a + b, 0) / ages.length).toFixed(1) : '–'}</b><span>Average age</span></div><div><b>${hts.length ? Math.round(hts.reduce((a, b) => a + b, 0) / hts.length) : '–'}</b><span>Average height (cm)</span></div><div><b>${isr}</b><span>Israelis</span></div><div><b>${Object.keys(nats).length}</b><span>Nationalities</span></div></div>`;
  }

  function render() {
    const r = R(), all = people(), pl = all.filter((p) => p.kind !== 'staff'), sf = all.filter((p) => p.kind === 'staff');
    const title = r.title || 'Hapoel Tel Aviv — Roster';
    const upd = D?.updated ? new Date(D.updated).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
    const cov = cover(pl, sf, title);
    app.innerHTML = `<datalist id="rr-pos">${POS.map((p) => `<option value="${p}">`).join('')}</datalist>
<div class="rr-bar no-print">${ST ? `<button type="button" class="btn${edit ? '' : ' ghost'}" data-edit="1">${edit ? '✓ Done editing' : '✎ Edit'}</button>` : '<span class="muted small">Unlock the staff area to edit and save.</span>'}
${edit ? '<button type="button" class="btn" data-saveall="1">💾 Save changes</button><button type="button" class="btn ghost small" data-add="player">＋ Add player</button><button type="button" class="btn ghost small" data-add="staff">＋ Add staff member</button>' : ''}
<button type="button" class="btn ghost" data-print="1">Print / Save PDF</button><span class="small rr-msg">${esc(msg)}</span></div>
${cov}<section class="rr-page">
<header class="rr-head">${crest ? `<img src="${esc(crest)}" alt="">` : ''}<div>${edit ? `<input class="rr-title-in" data-title="1" value="${esc(title)}" aria-label="Report title">` : `<h1>${esc(title)}</h1>`}<p>${esc(seasonTxt())}${upd ? ' · rosters as of ' + esc(upd) : ''}</p></div></header>
${edit ? `<textarea class="rr-note-in" data-note="1" rows="2" placeholder="Note printed at the top (optional)">${esc(r.note || '')}</textarea>` : r.note ? `<div class="rr-note">${esc(r.note).replace(/\n/g, '<br>')}</div>` : ''}
${summary(pl)}
${edit ? '' : `<h2 class="rr-h rr-pgb">Player profiles</h2>${cards(pl)}`}
<h2 class="rr-h rr-pgb">Roster</h2>${playersTable(pl)}
${sf.length || edit ? `<h2 class="rr-h">Staff</h2>${staffTable(sf)}` : ''}
${statsSection(pl)}
${edit ? '<p class="muted small no-print">Numbers come from the EuroLeague and Winner League rosters. Anything you type replaces them in this report only. ✕ hides a person from the printed report; people you added can be deleted with 🗑.</p>' : ''}
</section>`;
    loadPhotos();
  }

  function collect() {
    const ed = {}, r = R();
    app.querySelectorAll('[data-f]').forEach((i) => { const [id, k] = i.dataset.f.split('|'); const v = i.value.trim(); (ed[id] ||= {})[k] = k === 'ht' ? (v ? Number(v) || v : '') : v; });
    const title = app.querySelector('[data-title]')?.value.trim() || '', note = app.querySelector('[data-note]')?.value.trim() || '';
    const base = new Map((D?.players || []).map((p) => [p.id, p]));
    return (o) => {
      const add = (o.add || []).map((p) => (ed[p.id] ? { ...p, ...ed[p.id] } : p));
      const edits = { ...(o.edits || {}) };
      for (const [id, v] of Object.entries(ed)) {
        const b = base.get(id); if (!b) continue;
        const diff = {}; for (const [k, x] of Object.entries(v)) if (String(x ?? '') !== String(b[k] ?? '')) diff[k] = x;
        if (Object.keys(diff).length) edits[id] = diff; else delete edits[id];
      }
      return { ...o, add, edits, title: title === 'Hapoel Tel Aviv — Roster' ? '' : title, note };
    };
    // r kept for clarity of intent
  }

  app.addEventListener('change', (e) => { const f = e.target.dataset?.photofile; if (f && e.target.files?.[0]) uploadPhoto(f, e.target.files[0]); });
  app.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
    if (d.print) { window.print(); return; }
    if (d.edit) { edit = !edit; msg = ''; render(); return; }
    if (d.togstats) { const f = collect(); put((o) => ({ ...f(o), noStats: !o.noStats })); return; }
    if (d.saveall) { put(collect(), 'Roster report'); return; }
    if (d.add) { const f = collect(); const id = 'X' + Date.now().toString(36); put((o) => { const n = f(o); n.add.push(d.add === 'staff' ? { id, kind: 'staff', n: 'New staff member', role: '' } : { id, kind: 'player', n: 'New player', no: '', pos: '', comps: [] }); return n; }); return; }
    if (d.hide) { const f = collect(), id = d.hide; put((o) => { const n = f(o), h = new Set(n.hide); if (h.has(id)) h.delete(id); else h.add(id); return { ...n, hide: [...h] }; }); return; }
    if (d.del) { if (!window.confirm('Delete this person from the report?')) return; const f = collect(), id = d.del; put((o) => { const n = f(o); return { ...n, add: n.add.filter((p) => p.id !== id), order: n.order.filter((x) => x !== id) }; }); return; }
    if (d.mv) { const [id, dir] = d.mv.split('|'), f = collect(); const L = people(), me = L.find((p) => p.id === id), same = L.filter((p) => (p.kind === 'staff') === (me?.kind === 'staff')).map((p) => p.id); const i = same.indexOf(id), j = i + Number(dir); if (i < 0 || j < 0 || j >= same.length) return; [same[i], same[j]] = [same[j], same[i]]; const rest = L.map((p) => p.id).filter((x) => !same.includes(x)); put((o) => ({ ...f(o), order: [...same, ...rest] })); }
  });

  // this report prints in landscape (only on this page)
  document.head.insertAdjacentHTML('beforeend', '<style>@media print{@page{size:A4 portrait;margin:0}}</style>');
  (async () => {
    try { D = await (await fetch('roster-hapoel.json', { cache: 'no-store' })).json(); } catch { app.innerHTML = '<p class="muted">Could not load the roster.</p>'; return; }
    crest = D.crest || null;
    S = window.HTAStaff; try { ST = S ? await S.ready() : null; } catch { ST = null; }
    if (new URLSearchParams(location.search).has('demo')) { const M = { scout: {} }; ST = M; S = { save: async (fn) => { fn(M); return { ...M }; }, putPhoto: async () => true }; }
    render();
    await loadStats(); render();
  })();
})();
