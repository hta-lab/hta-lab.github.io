// HTA LAB — Bench mode for the phone during a game: timeouts, team fouls, foul to give, player fouls and quick
// notes. Kept on this device only (localStorage) — nothing is sent anywhere. Notes can be copied or sent to the
// staff tools' video requests afterwards.
(() => {
  const app = document.getElementById('bn-app'); if (!app) return;
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const KEY = 'hta-bench';
  const RULES = { el: { q: 10, to: [2, 3], tf: 4, foulOut: 5, ot: 5 }, il: { q: 10, to: [2, 3], tf: 4, foulOut: 5, ot: 5 } };
  const fresh = (players) => ({ comp: 'el', q: 1, tf: { us: [0, 0, 0, 0, 0], them: [0, 0, 0, 0, 0] }, to: { us: [], them: [] }, pf: Object.fromEntries(players.map((n) => [n, 0])), notes: [], opp: '' });
  let ROSTER = [], S = null;
  const load = () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } };
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch { /* */ } };
  const half = (q) => (q <= 2 ? 0 : q <= 4 ? 1 : 2);
  function paint() {
    const R = RULES[S.comp], h = half(S.q), qi = Math.min(S.q, 4) - 1; // overtime continues the 4th-quarter team fouls (FIBA)
    const toLeft = (w) => { if (h === 2) return Math.max(0, 1 - S.to[w].filter((x) => x === S.q).length); const lim = R.to[h]; let used = S.to[w].filter((x) => half(x) === h).length; return Math.max(0, lim - used); };
    const tf = (w) => S.tf[w][qi], bonus = (w) => tf(w) >= R.tf, give = (w) => Math.max(0, R.tf - tf(w));
    app.innerHTML = `<div class="bn-top"><select id="bn-comp"><option value="el"${S.comp === 'el' ? ' selected' : ''}>EuroLeague</option><option value="il"${S.comp === 'il' ? ' selected' : ''}>Winner League</option></select>
<input id="bn-opp" placeholder="Opponent" value="${esc(S.opp)}"><div class="bn-q">${[1, 2, 3, 4, 5].map((q) => `<button type="button" data-q="${q}" class="${S.q === q ? 'on' : ''}">${q <= 4 ? 'Q' + q : 'OT'}</button>`).join('')}</div></div>
<div class="bn-grid">${['us', 'them'].map((w) => `<section class="bn-team ${w}"><h2>${w === 'us' ? 'Hapoel' : esc(S.opp || 'Them')}</h2>
<div class="bn-big"><span>Timeouts left</span><b>${toLeft(w)}</b><button type="button" data-to="${w}">＋ Timeout</button><button type="button" class="bn-undo" data-unto="${w}">undo</button></div>
<div class="bn-big ${bonus(w) ? 'bonus' : ''}"><span>Team fouls ${S.q <= 4 ? 'Q' + S.q : 'OT (counts from Q4)'}</span><b>${tf(w)}</b><button type="button" data-tf="${w}">＋ Foul</button><button type="button" class="bn-undo" data-untf="${w}">undo</button></div>
<p class="bn-give">${bonus(w) ? '🔴 Penalty — every foul now = free throws' : `Fouls to give before free throws: <strong>${give(w)}</strong>`}</p></section>`).join('')}</div>
<section class="bn-pf"><h2>Our player fouls</h2><div class="bn-pl">${ROSTER.map((n) => { const v = S.pf[n] || 0; return `<button type="button" data-pf="${esc(n)}" class="f${Math.min(v, 5)}"><b>${v}</b><span>${esc(n.split(' ').slice(-1)[0])}</span></button>`; }).join('')}</div><p class="muted small">Tap = +1 foul (also adds a team foul). Long-press = −1.</p></section>
<section class="bn-notes"><h2>Quick notes</h2><div class="bn-nadd"><input id="bn-note" placeholder="e.g. Their 4 slips every ball screen — show the clip"><button type="button" id="bn-addnote">Add</button></div>
<ul>${S.notes.slice().reverse().map((n, i) => `<li><b>${n.q <= 4 ? 'Q' + n.q : 'OT'}</b> ${esc(n.t)} <button type="button" data-rmnote="${S.notes.length - 1 - i}">×</button></li>`).join('')}</ul>
<div class="bn-act"><button type="button" id="bn-copy">Copy notes</button><button type="button" id="bn-reset" class="danger">New game (reset)</button></div></section>`;
  }
  app.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return; const d = b.dataset, qi = Math.min(S.q, 4) - 1;
    if (d.q) S.q = +d.q;
    else if (d.to) S.to[d.to].push(S.q);
    else if (d.unto) { const i = S.to[d.unto].lastIndexOf(S.q); if (i >= 0) S.to[d.unto].splice(i, 1); else S.to[d.unto].pop(); }
    else if (d.tf) S.tf[d.tf][qi]++;
    else if (d.untf) S.tf[d.untf][qi] = Math.max(0, S.tf[d.untf][qi] - 1);
    else if (d.pf) { if (b._long) { b._long = false; return; } S.pf[d.pf] = (S.pf[d.pf] || 0) + 1; S.tf.us[qi]++; }
    else if (d.rmnote) S.notes.splice(+d.rmnote, 1);
    else if (b.id === 'bn-addnote') { const t = app.querySelector('#bn-note').value.trim(); if (t) S.notes.push({ q: S.q, t, at: new Date().toISOString() }); }
    else if (b.id === 'bn-copy') { const txt = `${S.opp ? 'Hapoel vs ' + S.opp + '\n' : ''}${S.notes.map((n) => `${n.q <= 4 ? 'Q' + n.q : 'OT'}: ${n.t}`).join('\n')}`; navigator.clipboard?.writeText(txt).then(() => { b.textContent = '✓ Copied'; }); return; }
    else if (b.id === 'bn-reset') { if (!confirm('Start a new game? This clears timeouts, fouls and notes on this phone.')) return; S = fresh(ROSTER); }
    else return;
    save(); paint();
  });
  // long-press on a player = −1 foul
  let tm = null;
  app.addEventListener('pointerdown', (e) => { const b = e.target.closest('[data-pf]'); if (!b) return; tm = setTimeout(() => { b._long = true; const n = b.dataset.pf, qi = Math.min(S.q, 4) - 1; if (S.pf[n] > 0) { S.pf[n]--; S.tf.us[qi] = Math.max(0, S.tf.us[qi] - 1); save(); paint(); } }, 600); });
  ['pointerup', 'pointerleave', 'pointercancel'].forEach((ev) => app.addEventListener(ev, () => clearTimeout(tm)));
  app.addEventListener('change', (e) => { if (e.target.id === 'bn-comp') S.comp = e.target.value; else if (e.target.id === 'bn-opp') S.opp = e.target.value; else return; save(); paint(); });
  app.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.id === 'bn-note') app.querySelector('#bn-addnote').click(); });
  async function boot() {
    for (const u of ['plan-seed.json', 'il/plan-seed.json']) { try { for (const r of (await (await fetch(u, { cache: 'no-store' })).json()).roster || []) ROSTER.push(r[0]); } catch { /* */ } }
    ROSTER = [...new Set(ROSTER)].slice(0, 20);
    S = load() || fresh(ROSTER); for (const n of ROSTER) S.pf[n] ??= 0;
    paint();
  }
  boot();
})();
