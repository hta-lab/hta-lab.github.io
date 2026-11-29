// Player characteristics: filters (team, position, tag, name) and one card per player.
(() => {
  const app = document.getElementById('ch-app'), src = document.getElementById('ch-data');
  if (!app || !src) return;
  const D = JSON.parse(src.textContent);
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const q = new URLSearchParams(location.search);
  const st = { team: q.get('team') ?? (D.next || ''), pos: '', tag: '', name: q.get('q') || '', shown: 40 };
  const lab = (g) => (g >= 50 ? `Top ${Math.max(1, 100 - g)}%` : `Bottom ${Math.max(1, g)}%`);
  const bar = (g) => `<span class="pp-bar"><i class="${g >= 80 ? 'hi' : g <= 20 ? 'lo' : ''}" style="width:${g}%"></i></span>`;
  const card = (p) => {
    const head = `<header><strong><a href="${esc(p.h)}">${esc(p.n)}</a></strong>${p.hap ? ' <span class="chip">Hapoel</span>' : ''}<div class="muted small">${esc(p.tn)} · ${esc(p.pos || 'position n/a')}${p.ht ? ` · ${p.ht} cm` : ''}${p.age ? ` · ${p.age} y` : ''}${p.nat ? ` · ${esc(p.nat)}` : ''}</div>
<div class="ch-line">${p.gp} games · <strong>${p.mpg}</strong> min · <strong>${p.ppg}</strong> pts · ${p.rpg} reb · ${p.apg} ast</div></header>`;
    const notes = p.nt ? `<div class="ch-scout"><h4>Scouting notes${p.md ? '' : ' <span class="muted small">(from this season’s stats — media research to come)</span>'}</h4><ul>${p.nt.map((b) => `<li>${esc(b)}</li>`).join('')}</ul>${p.src && p.src.length ? `<p class="muted small">Sources: ${p.src.map((u, i) => { let h = ''; try { h = new URL(u).hostname.replace(/^www\./, ''); } catch { h = 'link'; } return `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(h)}</a>`; }).join(' · ')}</p>` : ''}</div>` : '';
    if (!p.rated) return `<article class="pcard ch-card">${head}${notes}<p class="muted small">Not enough minutes yet to describe him (3+ games and 60+ minutes).</p></article>`;
    const zone = p.z ? `<h4>Shot diet <span class="muted small">(${p.zn} shots)</span></h4><div class="ch-z">${p.z.map((v, i) => `<div><span>${esc(D.zones[i].split(' (')[0])}</span><span class="ch-zb"><i style="width:${Math.min(100, v * 1.6)}%"></i></span><b>${v}%</b><span class="muted small">${p.pps[i] == null ? '' : p.pps[i].toFixed(2) + ' pts/shot'}</span></div>`).join('')}</div>` : '';
    let lastG = '';
    const all = p.m.filter((x) => x[3] != null).map(([, l, g, v, good, raw, style]) => { const h = g !== lastG ? `<div class="pp-g">${esc(g)}</div>` : ''; lastG = g; return `${h}<div class="pp-row"><span class="pp-l">${esc(l)}</span><span class="pp-v">${v}</span>${style ? `<span class="pp-bar"><i style="width:${raw}%;background:#8a94a6"></i></span><span class="pp-p">${raw >= 50 ? `Higher than ${raw}% at his position` : `Lower than ${100 - raw}% at his position`}</span>` : `${bar(good)}<span class="pp-p">${lab(good)}</span>`}</div>`; }).join('');
    return `<article class="pcard ch-card${p.hap ? ' ch-hap' : ''}">${head}${notes}
${p.tags.length ? `<div class="ch-tags">${p.tags.map((t) => `<span class="ch-tag">${esc(t)}</span>`).join('')}</div>` : '<p class="muted small">No standout characteristic — close to average at his position.</p>'}
<div class="split-2 ch-sw"><div><h4 class="pos">Strengths</h4>${p.s.length ? `<ul>${p.s.map(([l, v, g]) => `<li>${esc(l)}: <strong>${v}</strong> <span class="muted small">${lab(g)}</span></li>`).join('')}</ul>` : '<p class="muted small">None in the top 25%.</p>'}</div><div><h4 class="neg">Weaknesses</h4>${p.w.length ? `<ul>${p.w.map(([l, v, g]) => `<li>${esc(l)}: <strong>${v}</strong> <span class="muted small">${lab(g)}</span></li>`).join('')}</ul>` : '<p class="muted small">None in the bottom 25%.</p>'}</div></div>
${p.notes.length ? `<h4>How to guard him</h4><ul class="ch-notes">${p.notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` : ''}
${zone}
<details><summary>All numbers against his position</summary>${all}</details></article>`;
  };
  const render = () => {
    const nm = st.name.trim().toLowerCase();
    const list = D.players.filter((p) => (!st.team || p.t === st.team) && (!st.pos || p.g === st.pos) && (!st.tag || (p.tags || []).includes(st.tag)) && (!nm || p.n.toLowerCase().includes(nm)));
    const counts = {}; for (const p of D.players) if (!st.team || p.t === st.team) for (const t of p.tags || []) counts[t] = (counts[t] || 0) + 1;
    app.innerHTML = `<div class="filters ch-f"><label>Team <select data-k="team"><option value="">All teams</option>${D.teams.map(([c, n]) => `<option value="${esc(c)}"${c === st.team ? ' selected' : ''}>${esc(n)}${c === D.next ? ' (next opponent)' : ''}</option>`).join('')}</select></label>
<label>Position <select data-k="pos"><option value="">All</option>${['Guard', 'Forward', 'Center'].map((g) => `<option${g === st.pos ? ' selected' : ''}>${g}</option>`).join('')}</select></label>
<label>Characteristic <select data-k="tag"><option value="">Any</option>${D.tags.map((t) => `<option value="${esc(t)}"${t === st.tag ? ' selected' : ''}>${esc(t)}${counts[t] ? ` (${counts[t]})` : ''}</option>`).join('')}</select></label>
<label>Player <input type="search" data-k="name" value="${esc(st.name)}" placeholder="Name"></label></div>
<p class="muted small">${list.length} player${list.length === 1 ? '' : 's'} · most minutes first</p>
<div class="ch-grid">${list.slice(0, st.shown).map(card).join('')}</div>${list.length > st.shown ? `<p><button type="button" class="btn ghost" id="ch-more">Show ${Math.min(40, list.length - st.shown)} more (of ${list.length - st.shown})</button></p>` : ''}`;
  };
  app.addEventListener('change', (e) => { const k = e.target.dataset.k; if (k && k !== 'name') { st[k] = e.target.value; st.shown = 40; render(); } });
  app.addEventListener('input', (e) => { if (e.target.dataset.k === 'name') { st.name = e.target.value; st.shown = 40; const pos = e.target.selectionStart; render(); const i = app.querySelector('input[data-k="name"]'); i.focus(); i.setSelectionRange(pos, pos); } });
  app.addEventListener('click', (e) => { if (e.target.id === 'ch-more') { st.shown += 40; render(); } });
  render();
})();
