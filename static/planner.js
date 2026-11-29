// Matchup planner: pick our five and theirs, see the predicted margin per 100 possessions from O-RAPM / D-RAPM.
(() => {
  const el = document.getElementById('mp-app'), src = document.getElementById('mp-data');
  if (!el || !src) return;
  const D = JSON.parse(src.textContent), T = D.teams;
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const sg = (v) => (Math.abs(v) < 0.05 ? '0.0' : (v > 0 ? '+' : '−') + Math.abs(v).toFixed(1));
  const hap = D.hap, codes = Object.keys(T).filter((c) => c !== hap).sort((a, b) => T[a].name.localeCompare(T[b].name));
  let opp = D.next && T[D.next] ? D.next : codes[0], home = D.nextHome == null ? true : D.nextHome;
  const def5 = (c) => (T[c].top || T[c].players.slice(0, 5).map((p) => p[0])).slice(0, 5);
  const clean = (c, ids) => new Set((ids || []).filter((id) => T[c].players.some((p) => p[0] === id)));
  let ours = clean(hap, def5(hap)), theirs = clean(opp, T[opp].close || def5(opp));
  const P = (c, id) => T[c].players.find((p) => p[0] === id);
  const sum = (c, set) => { let o = 0, d = 0; for (const id of set) { const p = P(c, id); if (p) { o += p[2]; d += p[3]; } } return { o, d }; };
  const margin = (us, them) => { const a = sum(hap, us), b = sum(opp, them); return a.o - b.d - (b.o - a.d) + (home ? D.home : -D.home); };
  // best five of ours against a given five of theirs (exhaustive over our top 12 by minutes)
  const best = (them) => {
    const pool = T[hap].players.slice(0, 12).map((p) => p[0]); let top = null;
    const rec = (i, pick) => {
      if (pick.length === 5) { const m = margin(new Set(pick), them); if (!top || m > top.m) top = { m, ids: pick.slice() }; return; }
      for (let j = i; j < pool.length; j++) { pick.push(pool[j]); rec(j + 1, pick); pick.pop(); }
    };
    rec(0, []); return top;
  };
  const list = (c, set, side) => T[c].players.map((p) => `<label class="mp-p${set.has(p[0]) ? ' on' : ''}"><input type="checkbox" data-side="${side}" value="${esc(p[0])}"${set.has(p[0]) ? ' checked' : ''}> <span>${esc(p[1])}${p[5] ? '' : ' *'}</span> <span class="muted small">${p[4]} min · O ${sg(p[2])} · D ${sg(p[3])}</span></label>`).join('');
  const render = () => {
    const ok = ours.size === 5 && theirs.size === 5, a = sum(hap, ours), b = sum(opp, theirs);
    let res = '<p class="muted">Pick exactly five players on each side.</p>';
    if (ok) {
      const m = margin(ours, theirs), bt = best(theirs);
      res = `<div class="mp-res"><div class="big ${m >= 0 ? 'pos' : 'neg'}">${sg(m)}</div><div>predicted points per 100 possessions for ${esc(T[hap].name)}${home ? ' at home' : ' away'}</div></div>
<ul class="small"><li>Our offense ${sg(a.o)} against their defense ${sg(b.d)} → <strong>${sg(a.o - b.d)}</strong></li><li>Their offense ${sg(b.o)} against our defense ${sg(a.d)} → <strong>${sg(-(b.o - a.d))}</strong></li><li>Home court ${sg(home ? D.home : -D.home)}</li></ul>
${bt ? `<p><strong>Best five we have against this five:</strong> ${bt.ids.map((id) => esc(P(hap, id)[1])).join(', ')} (${sg(bt.m)}). <button type="button" class="btn-ghost" id="mp-use">Use it</button></p>` : ''}`;
    }
    el.innerHTML = `<div class="mp-top"><label>Opponent <select id="mp-opp">${codes.map((c) => `<option value="${esc(c)}"${c === opp ? ' selected' : ''}>${esc(T[c].name)}${c === D.next ? ' (next)' : ''}</option>`).join('')}</select></label>
<div class="seg" role="group" aria-label="Venue"><button type="button" data-home="1" aria-pressed="${home}">We are at home</button><button type="button" data-home="0" aria-pressed="${!home}">Away</button></div>
<button type="button" class="btn-ghost" id="mp-close">Their closing five</button><button type="button" class="btn-ghost" id="mp-most">Their most-used five</button></div>
<div class="mp-out">${res}</div>
<div class="split-2"><div><h3>${esc(T[hap].name)} (${ours.size}/5)</h3>${list(hap, ours, 'us')}</div><div><h3>${esc(T[opp].name)} (${theirs.size}/5)</h3>${list(opp, theirs, 'them')}</div></div>`;
  };
  el.addEventListener('change', (e) => {
    const t = e.target;
    if (t.id === 'mp-opp') { opp = t.value; theirs = clean(opp, T[opp].close || def5(opp)); return render(); }
    if (t.dataset.side) { const s = t.dataset.side === 'us' ? ours : theirs; if (t.checked) s.add(t.value); else s.delete(t.value); render(); }
  });
  el.addEventListener('click', (e) => {
    const t = e.target.closest('button'); if (!t) return;
    if (t.dataset.home) { home = t.dataset.home === '1'; render(); }
    else if (t.id === 'mp-close') { theirs = clean(opp, T[opp].close || def5(opp)); render(); }
    else if (t.id === 'mp-most') { theirs = clean(opp, def5(opp)); render(); }
    else if (t.id === 'mp-use') { const bt = best(theirs); if (bt) { ours = clean(hap, bt.ids); render(); } }
  });
  render();
})();
