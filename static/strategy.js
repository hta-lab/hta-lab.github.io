// HTA LAB — Strategy sheets. One sheet per opponent (defense, offense, special situations): sections of rows,
// "situation" on the left and "coverage / instruction" on the right. Saved in the staff store (record type 'strat'),
// encrypted with the team password. Nothing of the playbook is in this file: the staff write it in.
(() => {
  const app = document.getElementById('sg-app'); if (!app) return;
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const nowIso = () => new Date().toISOString();
  const BY = (() => { try { return localStorage.getItem('hta-scout-initials') || ''; } catch { return ''; } })();
  const KINDS = [['def', 'Defensive strategy'], ['off', 'Offensive strategy'], ['spec', 'Special situations']];
  const TEMPLATE = {
    def: [['P&R defense with 5 man', ['', '', '']], ['P&R defense with 4 man', ['', '']], ['ISO defense', ['', '']]],
    off: [['Vs their P&R coverage', ['', '']], ['Attack these players', ['', '']], ['Sets to use', ['', '']]],
    spec: [['BOB / SOB', ['', '']], ['End of quarter', ['', '']], ['Late game', ['', '']]]
  };
  const COV0 = ['1&Under', 'Avoid', 'Defensive personnel', 'Red', 'Square'];
  let S = null, ST = null, TEAMS = [], POOL = [], SEED = [], ROSTER = [], sel = null, kind = 'def', R = null, msg = '', dirty = false, q = '', focusEl = null;

  const covs = () => [...new Set([...COV0, ...(ST?.ppset?.main?.cov || [])])];
  const nick = (n) => ST?.ppset?.main?.nick?.[n] || String(n).split(' ').slice(-1)[0];
  const teamOf = (k) => TEAMS.find((t) => t.k === k);
  const recId = () => `${sel}:${kind}`;
  const nextGame = (t) => SEED.find((g) => g.lg === t.lg && g.code === t.code);
  function blank(t) {
    const g = nextGame(t);
    return { id: recId(), team: sel, kind, title: KINDS.find((k) => k[0] === kind)[1], sub: `vs ${t.name} | ${t.lgName}${g ? '' : ''}`, tag: g ? `${g.date.slice(8)}.${g.date.slice(5, 7)} · ${g.home ? 'Home' : 'Away'}` : '',
      sections: TEMPLATE[kind].map(([h, rows]) => ({ h, h2: 'Coverage / instruction', rows: rows.map(() => ({ a: '', b: '', hot: false })) })) };
  }
  function open(teamKey, k) {
    if (dirty && !confirm('You have unsaved changes. Leave this sheet?')) return;
    sel = teamKey; kind = k || kind; const t = teamOf(sel);
    R = structuredClone(ST.strat?.[recId()] || blank(t)); dirty = false; msg = ''; paint();
  }
  async function save() {
    msg = 'Saving…'; paint();
    const x = { ...structuredClone(R), by: BY || 'Staff', updatedAt: nowIso() };
    try { ST = await S.save((pl) => { pl.strat ||= {}; pl.strat[x.id] = x; }, 'Strategy: ' + x.sub); msg = '✓ Saved for the whole staff'; dirty = false; } catch (e) { msg = 'Not saved: ' + e.message; }
    paint();
  }
  const touch = () => { dirty = true; msg = 'Unsaved changes'; const m = app.querySelector('.sg-msg'); if (m) { m.textContent = msg; m.className = 'sg-msg warn'; } };

  // ---------- views ----------
  function side() {
    const k = q.toLowerCase(), has = (t) => KINDS.some(([kk]) => ST.strat?.[`${t.k}:${kk}`] && !ST.strat[`${t.k}:${kk}`].deleted);
    const up = SEED.map((g) => TEAMS.find((t) => t.lg === g.lg && t.code === g.code)).filter(Boolean);
    const L = TEAMS.filter((t) => !k || t.name.toLowerCase().includes(k));
    const item = (t, g) => `<button type="button" class="sg-t${t.k === sel ? ' on' : ''}" data-team="${esc(t.k)}">${t.crest ? `<img src="${esc(t.crest)}" alt="">` : '<i></i>'}<span>${esc(t.name)}${g ? `<small>${esc(g.date.slice(8))}.${esc(g.date.slice(5, 7))} · ${g.home ? 'home' : 'away'}</small>` : ''}</span>${has(t) ? '<em>●</em>' : ''}</button>`;
    return `<aside class="sg-side"><input type="search" placeholder="Find a team…" value="${esc(q)}" data-q="1">
${!k && up.length ? `<h4>Next opponents</h4>${SEED.map((g) => { const t = TEAMS.find((x) => x.lg === g.lg && x.code === g.code); return t ? item(t, g) : ''; }).join('')}` : ''}
${['el', 'il'].map((lg) => { const X = L.filter((t) => t.lg === lg); return X.length ? `<h4>${lg === 'el' ? 'EuroLeague' : 'Winner League'}</h4>${X.map((t) => item(t)).join('')}` : ''; }).join('')}</aside>`;
  }
  function chips() {
    const t = teamOf(sel), their = POOL.filter((p) => p[0] === (t.lg === 'el' ? 'EL' : 'IL') && p[3] === t.code).sort((a, b) => (b[10] || 0) - (a[10] || 0));
    return `<div class="sg-chips no-print"><div><b>Our players</b>${ROSTER.map((n) => `<button type="button" class="sg-c us" data-ins="${esc(nick(n))}">${esc(nick(n))}</button>`).join('')}</div>
<div><b>${esc(t.name)}</b>${their.map((p) => `<button type="button" class="sg-c them" data-ins="${esc(String(p[2]).split(' ').slice(-1)[0])}" title="${esc(p[2])} · ${esc(p[5] || '')}">${esc(String(p[2]).split(' ').slice(-1)[0])}</button>`).join('') || '<span class="muted small">no roster in our data — type the names</span>'}</div>
<div><b>Coverages</b>${covs().map((c) => `<button type="button" class="sg-c cov" data-ins="${esc(c)}" data-cov="1">${esc(c)}</button>`).join('')}</div>
<p class="muted small">Click in a box, then tap a name or a coverage to add it. Players go in with “/”.</p></div>`;
  }
  function sheet() {
    const t = teamOf(sel);
    return `<div class="sg-sheet" id="sg-sheet"><header class="sg-head"><div class="sg-ht"><input class="sg-title" data-r="title" value="${esc(R.title)}"><input class="sg-sub" data-r="sub" value="${esc(R.sub)}"></div>
<div class="sg-crests"><img src="hapoel-crest.png" alt="Hapoel">${t.crest ? `<span>vs</span><img src="${esc(t.crest)}" alt="">` : ''}</div><input class="sg-tag" data-r="tag" value="${esc(R.tag)}" placeholder="Round · Home/Away"></header>
${R.sections.map((s, i) => `<section class="sg-sec"><div class="sg-sh"><input data-s="${i}" data-sf="h" value="${esc(s.h)}" placeholder="Section (e.g. P&R defense with 5 man)"><input data-s="${i}" data-sf="h2" value="${esc(s.h2)}"><span class="sg-tools no-print"><button type="button" data-up="${i}" title="Move up">↑</button><button type="button" data-down="${i}" title="Move down">↓</button><button type="button" data-delsec="${i}" title="Delete section">×</button></span></div>
${s.rows.map((r, j) => `<div class="sg-row${r.hot ? ' hot' : ''}"><textarea rows="1" data-s="${i}" data-r2="${j}" data-rf="a" placeholder="Situation / players">${esc(r.a)}</textarea><textarea rows="1" data-s="${i}" data-r2="${j}" data-rf="b" placeholder="Coverage / instruction">${esc(r.b)}</textarea><span class="sg-rt no-print"><button type="button" data-hot="${i}:${j}" title="Highlight in red" class="${r.hot ? 'on' : ''}">!</button><button type="button" data-delrow="${i}:${j}" title="Delete row">×</button></span></div>`).join('')}
<button type="button" class="sg-addrow no-print" data-addrow="${i}">＋ Row</button></section>`).join('')}
<button type="button" class="sg-addsec no-print" data-addsec="1">＋ Section</button>
<footer class="sg-foot">HTA LAB · ${esc(R.by ? 'last saved by ' + R.by : 'staff only')}</footer></div>`;
  }
  function paint() {
    if (!sel) { app.innerHTML = `<div class="sg-wrap">${side()}<div class="sg-main"><div class="sg-empty"><h2>Pick an opponent</h2><p>Each opponent has three sheets — defense, offense and special situations. A dot ● = a sheet is already written.</p></div></div></div>`; return; }
    app.innerHTML = `<div class="sg-wrap">${side()}<div class="sg-main">
<div class="sg-bar no-print"><div class="sg-kinds">${KINDS.map(([k, l]) => `<button type="button" class="${k === kind ? 'on' : ''}" data-kind="${k}">${l}${ST.strat?.[`${sel}:${k}`] && !ST.strat[`${sel}:${k}`].deleted ? ' ●' : ''}</button>`).join('')}</div>
<div class="sg-act"><button type="button" class="btn" data-save="1">Save</button><button type="button" class="btn ghost" data-print="1">⬇ PDF</button><button type="button" class="btn ghost" data-copyfrom="1">Copy from another team</button>${ST.strat?.[R.id] ? '<button type="button" class="btn ghost" data-del="1">Delete</button>' : ''}</div><span class="sg-msg${/^Not|Unsaved/.test(msg) ? ' warn' : ''}">${esc(msg)}</span></div>
${chips()}${sheet()}</div></div>`;
    app.querySelectorAll('.sg-row textarea').forEach(grow);
  }
  const grow = (t) => { t.style.height = 'auto'; t.style.height = t.scrollHeight + 'px'; };

  // ---------- events ----------
  app.addEventListener('focusin', (e) => { if (e.target.matches('textarea, input:not([type=search])')) focusEl = e.target; });
  app.addEventListener('input', (e) => {
    const d = e.target.dataset;
    if (d.q) { q = e.target.value; paint(); const n = app.querySelector('[data-q]'); n.focus(); n.setSelectionRange(q.length, q.length); return; }
    if (!R) return;
    if (d.r) R[d.r] = e.target.value;
    else if (d.sf) R.sections[+d.s][d.sf] = e.target.value;
    else if (d.rf) { R.sections[+d.s].rows[+d.r2][d.rf] = e.target.value; grow(e.target); }
    else return;
    touch();
  });
  app.addEventListener('mousedown', (e) => { if (e.target.closest('[data-ins]')) e.preventDefault(); }); // keep the focus in the box
  app.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
    if (d.team) return open(d.team);
    if (d.kind) return open(sel, d.kind);
    if (d.ins) { const f = focusEl && app.contains(focusEl) ? focusEl : null; if (!f) { msg = 'Click in a box first'; paint(); return; }
      const v = f.value.trim(), sep = d.cov ? (v ? ' + ' : '') : v && !/[\/,+&]\s*$/.test(v) ? '/' : '';
      f.value = v + sep + d.ins; f.dispatchEvent(new Event('input', { bubbles: true })); f.focus(); return; }
    if (d.save) return save();
    if (d.print) return printSheet();
    if (d.copyfrom) { const L = Object.values(ST.strat || {}).filter((x) => !x.deleted && x.kind === kind && x.team !== sel); if (!L.length) { alert('No other team has this sheet yet.'); return; }
      const pick = prompt('Copy the layout from which team?\n' + L.map((x, i) => `${i + 1}. ${x.sub}`).join('\n'), '1'); const x = L[(+pick || 0) - 1]; if (!x) return;
      const t = teamOf(sel), keep = { id: R.id, team: sel, kind, title: R.title, sub: blank(t).sub, tag: R.tag }; R = { ...structuredClone(x), ...keep, by: '', updatedAt: '' }; touch(); paint(); return; }
    if (d.del) { if (!confirm('Delete this sheet?')) return; const id = R.id; S.save((pl) => { pl.strat[id] = { id, deleted: true, updatedAt: nowIso() }; }, 'Strategy: delete').then((x) => { ST = x; R = blank(teamOf(sel)); dirty = false; msg = 'Deleted'; paint(); }); return; }
    if (!R) return;
    if (d.addrow != null) R.sections[+d.addrow].rows.push({ a: '', b: '', hot: false });
    else if (d.addsec) R.sections.push({ h: 'New section', h2: 'Coverage / instruction', rows: [{ a: '', b: '', hot: false }] });
    else if (d.delrow) { const [i, j] = d.delrow.split(':').map(Number); R.sections[i].rows.splice(j, 1); }
    else if (d.hot) { const [i, j] = d.hot.split(':').map(Number); R.sections[i].rows[j].hot = !R.sections[i].rows[j].hot; }
    else if (d.delsec) { if (!confirm('Delete this section?')) return; R.sections.splice(+d.delsec, 1); }
    else if (d.up || d.down) { const i = +(d.up ?? d.down), j = d.up != null ? i - 1 : i + 1; if (j < 0 || j >= R.sections.length) return; [R.sections[i], R.sections[j]] = [R.sections[j], R.sections[i]]; }
    else return;
    touch(); paint();
  });

  function printSheet() {
    const t = teamOf(sel), w = window.open('', '_blank'); if (!w) { alert('Allow pop-ups for this site to download the PDF.'); return; }
    const crest = new URL('hapoel-crest.png', location.href).href, nRows = R.sections.reduce((a, s) => a + 1 + s.rows.filter((r) => r.a || r.b).length, 0), fs = nRows <= 10 ? 19 : nRows <= 14 ? 16.5 : nRows <= 20 ? 14 : 12, pad = nRows <= 10 ? 13 : nRows <= 14 ? 10 : 7;
    w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(R.title)} ${esc(R.sub)}</title><style>
@page{size:A4 landscape;margin:0}*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{margin:0;font-family:Inter,'Helvetica Neue',Arial,sans-serif;color:#111;background:#fff}
.p{width:297mm;min-height:210mm;padding:10mm 12mm}
.h{display:grid;grid-template-columns:1fr auto auto;gap:18px;align-items:center;background:linear-gradient(115deg,#141416 0%,#24242a 62%,#b70e2a 62.2%,#d4142f 100%);color:#fff;border-radius:18px;padding:14px 22px;position:relative;overflow:hidden}
.h:before{content:'';position:absolute;left:0;top:0;bottom:0;width:10px;background:#d4142f}
.h h1{margin:0;font-size:${nRows <= 14 ? 40 : 32}px;font-weight:900;letter-spacing:.01em;text-transform:uppercase;line-height:1}.h p{margin:6px 0 0;font-size:15px;font-weight:600;letter-spacing:.06em;text-transform:uppercase;opacity:.92}
.cr{display:flex;align-items:center;gap:10px}.cr img{width:64px;height:64px;object-fit:contain;background:#fff;border-radius:50%;padding:6px;box-shadow:0 3px 10px rgba(0,0,0,.35)}.cr span{font-weight:900;opacity:.85}
.tag{background:#fff;color:#c8102e;font-weight:900;text-transform:uppercase;letter-spacing:.04em;border-radius:12px;padding:10px 16px;font-size:15px;white-space:nowrap}
.s{margin-top:${pad}px;border-radius:14px;overflow:hidden;border:1.5px solid #e5e5ea;break-inside:avoid}
.sh{display:grid;grid-template-columns:1fr 1fr;background:#c8102e;color:#fff;font-weight:900;text-transform:uppercase;letter-spacing:.04em;font-size:${fs}px}.sh div{padding:${pad}px 16px}.sh div+div{border-left:2px solid rgba(255,255,255,.4)}
.r{display:grid;grid-template-columns:1fr 1fr;font-weight:800;text-transform:uppercase;font-size:${fs}px;letter-spacing:.01em}.r:nth-child(odd){background:#f4f4f6}.r div{padding:${pad}px 16px;white-space:pre-wrap}.r div+div{border-left:2px solid #e5e5ea}
.r.hot div+div{color:#c8102e}.r.hot div:first-child{box-shadow:inset 5px 0 #c8102e}
.ft{display:flex;justify-content:space-between;color:#aaa;font-size:9px;margin-top:8px;text-transform:uppercase;letter-spacing:.08em}
</style></head><body><div class="p"><div class="h"><div><h1>${esc(R.title)}</h1><p>${esc(R.sub)}</p></div><div class="cr"><img src="${crest}" alt="">${t.crest ? `<span>VS</span><img src="${esc(t.crest)}" alt="">` : ''}</div>${R.tag ? `<div class="tag">${esc(R.tag)}</div>` : '<div></div>'}</div>
${R.sections.map((s) => `<div class="s"><div class="sh"><div>${esc(s.h)}</div><div>${esc(s.h2)}</div></div>${s.rows.filter((r) => r.a || r.b).map((r) => `<div class="r${r.hot ? ' hot' : ''}"><div>${esc(r.a)}</div><div>${esc(r.b)}</div></div>`).join('')}</div>`).join('')}
<div class="ft"><span>Hapoel Tel Aviv · staff only</span><span>HTA LAB</span></div></div></body></html>`);
    w.document.close();
    let done = false; const go = () => { if (done) return; done = true; w.focus(); w.print(); };
    const imgs = [...w.document.images].filter((i) => !i.complete); if (imgs.length) { let n = imgs.length; imgs.forEach((i) => { i.onload = i.onerror = () => { if (--n <= 0) go(); }; }); setTimeout(go, 2500); } else setTimeout(go, 300);
  }

  window.addEventListener('beforeunload', (e) => { if (dirty) { e.preventDefault(); e.returnValue = ''; } });
  async function boot() {
    const J = async (u) => { try { return await (await fetch(u, { cache: 'no-store' })).json(); } catch { return null; } };
    const [te, ti, pool, se, si] = await Promise.all([J('teams.json'), J('il/teams.json'), J('scouting-pool.json'), J('plan-seed.json'), J('il/plan-seed.json')]);
    for (const [d, lg, lgName] of [[te, 'el', 'EuroLeague'], [ti, 'il', 'Winner League']]) for (const t of d?.teams || []) if (!/hapoel/i.test(t.name) || !/tel[ -]?aviv/i.test(t.name)) TEAMS.push({ k: `${lg}:${t.code}`, lg, lgName, code: t.code, name: t.name, crest: t.crest || '' });
    TEAMS.sort((a, b) => a.name.localeCompare(b.name));
    POOL = pool?.players || [];
    SEED = [...(se?.games || []).map((g) => ({ ...g, lg: 'el' })), ...(si?.games || []).map((g) => ({ ...g, lg: 'il' }))].sort((a, b) => a.date.localeCompare(b.date));
    ROSTER = [...new Set([...(se?.roster || []), ...(si?.roster || [])].map((r) => r[0]))];
    if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname) && new URLSearchParams(location.search).has('demo')) { const mem = {}; window.HTAStaff = { ready: async () => mem, save: async (fn) => { fn(mem); return mem; }, canSave: () => true }; }
    S = window.HTAStaff; if (!S) { app.textContent = 'The staff store could not load.'; return; }
    ST = await S.ready();
    if (!ST) { app.replaceChildren(S.unlockForm((pl) => { ST = pl; start(); }, 'Strategy sheets are for the staff only.')); return; }
    start();
  }
  function start() {
    const want = new URLSearchParams(location.search).get('team');
    if (!S.canSave()) msg = 'Viewing only — connect this device on the Scouting page to save.';
    if (want && teamOf(want)) open(want); else if (SEED[0]) { const t = TEAMS.find((x) => x.lg === SEED[0].lg && x.code === SEED[0].code); if (t) open(t.k); else paint(); } else paint();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
