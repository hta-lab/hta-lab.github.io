// Lineup builder: lock 2–4 players, rank every five that contains them.
(() => {
  const app = document.getElementById('lb-app'), src = document.getElementById('lb-data'); if (!app || !src) return;
  const { R, L, comp } = JSON.parse(src.textContent);
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const sg = (v) => (v == null ? '–' : Math.abs(v) < 0.05 ? '0.0' : (v > 0 ? '+' : '−') + Math.abs(v).toFixed(1));
  const P = new Map(R.map((p) => [p.id, p])), key = (ids) => [...ids].sort().join('|');
  const LM = new Map(L.map((l) => [key(l.ids), l]));
  const pairs = new Map(); for (const l of L) for (let i = 0; i < 5; i++) for (let j = i + 1; j < 5; j++) { const k = key([l.ids[i], l.ids[j]]), o = pairs.get(k) || { m: 0, p: 0, f: 0, a: 0 }; o.m += l.m; o.p += l.p; o.f += l.f; o.a += l.a; pairs.set(k, o); }
  const st = { lock: new Set(), out: new Set(), bal: true, minMpg: 5, show: 10, sort: 'score' };
  const last = (n) => n.split(' ').slice(-1)[0];
  const P0 = 150; // possessions of 'model' weight: the real result counts as much as the model after ~150 possessions together (about 2 full games)
  function suggest() {
    const pool = R.filter((p) => !st.out.has(p.id) && !st.lock.has(p.id) && p.mpg >= st.minMpg).map((p) => p.id), need = 5 - st.lock.size, res = [];
    const rec = (i, pick) => {
      if (pick.length === need) { const ids = [...st.lock, ...pick], G = ids.map((id) => P.get(id).g);
        if (st.bal && (!G.includes('G') || !(G.includes('C') || G.filter((g) => g === 'F').length >= 2) || G.filter((g) => g === 'C').length > 2)) return;
        const model = ids.reduce((a, id) => a + P.get(id).o + P.get(id).d, 0), real = LM.get(key(ids)), rn = real && real.p > 0 ? 100 * (real.f - real.a) / real.p : null;
        res.push({ ids, model, real, rn, score: real ? (100 * (real.f - real.a) + model * P0) / (real.p + P0) : model, off: ids.reduce((a, id) => a + P.get(id).o, 0), def: ids.reduce((a, id) => a + P.get(id).d, 0) }); return; }
      for (let j = i; j < pool.length; j++) { pick.push(pool[j]); rec(j + 1, pick); pick.pop(); }
    };
    if (need >= 0 && need <= 5) rec(0, []);
    return res.sort((a, b) => b.score - a.score);
  }
  function render() {
    const n = st.lock.size, ok = n >= 1 && n <= 4, S = ok ? suggest() : [];
    if (st.sort === 'min') S.sort((a, b) => (b.real?.m || 0) - (a.real?.m || 0) || b.score - a.score);
    else if (st.sort === 'real') S.sort((a, b) => ((b.real?.m || 0) >= 10 ? b.rn : -1e9) - ((a.real?.m || 0) >= 10 ? a.rn : -1e9) || b.score - a.score);
    else if (st.sort === 'worst') S.sort((a, b) => a.score - b.score);
    const chip = (p) => { const on = st.lock.has(p.id), out = st.out.has(p.id); return `<button type="button" class="lb-p${on ? ' on' : ''}${out ? ' out' : ''}" data-id="${esc(p.id)}" title="${out ? 'Not available' : on ? 'Locked in' : 'Tap to lock in'}"><b>${esc(p.n)}</b><small>${p.g} · ${p.mpg} min · O ${sg(p.o)} / D ${sg(p.d)}${p.r ? '' : ' *'}</small>${out ? '<i>out</i>' : on ? '<i>✓</i>' : ''}</button>`; };
    const pr = (ids) => { const out = []; for (let i = 0; i < 5; i++) for (let j = i + 1; j < 5; j++) { const o = pairs.get(key([ids[i], ids[j]])); if (o && o.m >= 30) out.push({ a: ids[i], b: ids[j], m: o.m, n: 100 * (o.f - o.a) / o.p }); } return out.sort((x, y) => y.n - x.n); };
    const card = (s, i) => { const ps = pr(s.ids); return `<article class="lb-c${i === 0 ? ' lb-best' : ''}"><div class="lb-rank">${i + 1}</div><div class="lb-five">${s.ids.map((id) => `<span class="lb-n${st.lock.has(id) ? ' lk' : ''}"><b>${esc(last(P.get(id).n))}</b><small>${P.get(id).g}</small></span>`).join('')}</div>
<div class="lb-sc"><b class="${s.score >= 0 ? 'pos' : 'neg'}">${sg(s.score)}</b><small>expected per 100</small></div>
<div class="lb-d"><span>Offense ${sg(s.off)} · Defense ${sg(s.def)}</span><span>${s.real ? (s.real.m >= 10 ? `Together: <strong>${s.real.m.toFixed(0)} min</strong>, real net <strong class="${s.rn >= 0 ? 'pos' : 'neg'}">${sg(s.rn)}</strong>` : `<span class="muted">Together only ${s.real.m.toFixed(0)} min (${s.real.f}–${s.real.a}) — too few to judge</span>`) : '<span class="muted">Never played together — a new idea</span>'}</span>${ps.length ? `<span class="muted small">Best pair inside: ${esc(last(P.get(ps[0].a).n))} + ${esc(last(P.get(ps[0].b).n))} ${sg(ps[0].n)} (${Math.round(ps[0].m)} min)</span>` : ''}</div></article>`; };
    app.innerHTML = `<h2>1. Tap 2–4 players to lock them in</h2><p class="muted small">Tap again to remove. Use “Mark players out” for players who are not available.</p>
<div class="lb-grid">${R.map(chip).join('')}</div>
<div class="lb-opts"><label><input type="checkbox" id="lb-bal"${st.bal ? ' checked' : ''}> Balanced (a guard and size)</label><label>Only players with <select id="lb-min">${[0, 5, 10, 15].map((v) => `<option value="${v}"${v === st.minMpg ? ' selected' : ''}>${v}+</option>`).join('')}</select> minutes a game</label><button type="button" class="btn ghost small" id="lb-outmode">${st.outMode ? '✓ Tap players to mark them out' : 'Mark players out'}</button>${st.lock.size || st.out.size ? '<button type="button" class="btn ghost small" id="lb-clear">Clear</button>' : ''}</div>
<h2>2. Best fives ${n ? `with ${[...st.lock].map((id) => esc(last(P.get(id).n))).join(', ')}` : ''}</h2>
${!n ? '<p class="muted">Choose at least one player (2–4 is best).</p>' : n > 4 ? '<p class="muted">Lock at most 4 players.</p>' : S.length ? `<div class="lb-bar"><label>Sort <select id="lb-sort">${[['score', 'Best expected first'], ['worst', 'Worst expected first'], ['real', 'Best real result (10+ min together)'], ['min', 'Most minutes together']].map(([v, l]) => `<option value="${v}"${v === st.sort ? ' selected' : ''}>${l}</option>`).join('')}</select></label><span><strong>${S.length}</strong> possible fives</span>${S.length > st.show ? `<button type="button" class="btn small" id="lb-all">Show all ${S.length}</button>` : st.show > 10 && S.length > 10 ? '<button type="button" class="btn ghost small" id="lb-ten">Show top 10 only</button>' : ''}</div><div class="lb-list">${S.slice(0, st.show).map((x, i) => card(x, i)).join('')}</div>${S.length > st.show ? `<p><button type="button" class="btn ghost" id="lb-all2">Show all ${S.length} fives</button></p>` : ''}<p class="muted small">${S.length} possible fives. * = too few possessions for an impact rating (counted as average). ${comp} data.</p>` : '<p class="muted">No five fits — untick “Balanced” or lower the minutes filter.</p>'}`;
  }
  app.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.id) { const id = b.dataset.id; if (st.outMode) { st.out.has(id) ? st.out.delete(id) : st.out.add(id); st.lock.delete(id); } else if (!st.out.has(id)) { if (st.lock.has(id)) st.lock.delete(id); else if (st.lock.size < 4) st.lock.add(id); } st.show = 10; render(); return; }
    if (b.id === 'lb-all' || b.id === 'lb-all2') { st.show = Infinity; render(); return; } if (b.id === 'lb-ten') { st.show = 10; render(); return; }
    if (b.id === 'lb-outmode') { st.outMode = !st.outMode; render(); } else if (b.id === 'lb-clear') { st.lock.clear(); st.out.clear(); st.outMode = false; render(); }
  });
  app.addEventListener('change', (e) => { if (e.target.id === 'lb-bal') st.bal = e.target.checked; if (e.target.id === 'lb-min') st.minMpg = +e.target.value; if (e.target.id === 'lb-sort') st.sort = e.target.value; render(); });
  render();
})();
