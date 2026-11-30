// Video index: filter every play of Hapoel's games, or every play of the league's close finishes; export CSV.
(() => {
  const app = document.getElementById('vi-app'), src = document.getElementById('vi-data'); if (!app || !src) return;
  const D = JSON.parse(src.textContent), T = Object.fromEntries(D.teams);
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const st = { mode: 'ours', game: '', player: '', type: '', q: '', side: '', late: false, team: '', limit: 200 };
  const qn = (p) => (p <= 4 ? 'Q' + p : 'OT' + (p > 5 ? p - 4 : ''));
  const GROUP = { shots: ['2FGM', '2FGA', '3FGM', '3FGA'], made: ['2FGM', '3FGM'], miss: ['2FGA', '3FGA'], threes: ['3FGM', '3FGA'], ft: ['FTM', 'FTA'], tov: ['TO'], stl: ['ST'], reb: ['O', 'D'], oreb: ['O'], fouls: ['CM', 'CMU', 'CMT', 'OF'], drawn: ['RV'], blk: ['FV'], ast: ['AS'], tout: ['TOUT'], subs: ['IN', 'OUT'] };
  const GL = { shots: 'All shots', made: 'Made shots', miss: 'Missed shots', threes: 'Threes', ft: 'Free throws', tov: 'Turnovers', stl: 'Steals', reb: 'Rebounds', oreb: 'Offensive rebounds', fouls: 'Fouls committed', drawn: 'Fouls drawn', blk: 'Blocks', ast: 'Assists', tout: 'Timeouts', subs: 'Substitutions' };
  const rowsOurs = () => D.rows.filter((r) => (st.game === '' || r[0] === +st.game) && (!st.player || r[4] === st.player) && (!st.type || GROUP[st.type].includes(r[5])) && (!st.q || String(r[1] > 4 ? 5 : r[1]) === st.q) && (st.side === '' || String(r[3]) === st.side) && (!st.late || (r[1] >= 4 && (r[1] > 4 || clockLeft(r[2]) <= 120) && Math.abs(r[6] - r[7]) <= 6)));
  const rowsLate = () => D.LATE.filter((r) => (!st.team || D.LG[r[0]].hc === st.team || D.LG[r[0]].ac === st.team) && (!st.player || r[4] === st.player) && (!st.type || GROUP[st.type].includes(r[5])));
  function clockLeft(c) { const [m, s] = String(c).split(':').map(Number); return (m || 0) * 60 + (s || 0); }
  const csv = (L) => { const head = st.mode === 'ours' ? ['Game', 'Quarter', 'Clock', 'Team', 'Player', 'Play', 'Score (Hapoel–opp)'] : ['Game', 'Quarter', 'Clock', 'Team', 'Player', 'Play', 'Score (home–away)'];
    const q = (v) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    const lines = L.map((r) => st.mode === 'ours' ? [`${D.GI[r[0]].d} ${D.GI[r[0]].h ? 'vs' : '@'} ${D.GI[r[0]].opp}`, qn(r[1]), r[2], r[3] ? 'Hapoel' : D.GI[r[0]].opp, r[4], D.LBL[r[5]], `${r[6]}-${r[7]}`] : [`${D.LG[r[0]].d} ${D.LG[r[0]].h}-${D.LG[r[0]].a}`, qn(r[1]), r[2], T[r[3]] || r[3], r[4], D.LBL[r[5]], `${r[6]}-${r[7]}`]);
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + [head, ...lines].map((x) => x.map(q).join(',')).join('\n')], { type: 'text/csv' })); a.download = 'hta-video-index.csv'; document.body.append(a); a.click(); a.remove(); };
  const render = () => {
    const L = st.mode === 'ours' ? rowsOurs() : rowsLate();
    const names = [...new Set((st.mode === 'ours' ? D.rows : D.LATE).map((r) => r[4]).filter(Boolean))].sort();
    const sel = (k, opts, label) => `<label><span>${label}</span><select data-k="${k}">${opts.map(([v, l]) => `<option value="${esc(v)}"${String(st[k]) === String(v) ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></label>`;
    app.innerHTML = `<div class="seg" role="group"><button type="button" data-mode="ours" aria-pressed="${st.mode === 'ours'}">Hapoel games — every play</button><button type="button" data-mode="late" aria-pressed="${st.mode === 'late'}">League close finishes (last 2 min, within 6)</button></div>
<div class="filters vi-f">${st.mode === 'ours' ? sel('game', [['', 'All games'], ...D.GI.map((g, i) => [i, `${g.d} ${g.h ? 'vs' : '@'} ${g.opp}`])], 'Game') + sel('side', [['', 'Both teams'], ['1', 'Hapoel'], ['0', 'Opponent']], 'Team') + sel('q', [['', 'All'], ['1', 'Q1'], ['2', 'Q2'], ['3', 'Q3'], ['4', 'Q4'], ['5', 'OT']], 'Quarter') : sel('team', [['', 'All teams'], ...D.teams.map(([c, tv]) => [c, tv])], 'Team')}
${sel('player', [['', 'Everyone'], ...names.map((n) => [n, n])], 'Player')}${sel('type', [['', 'Every play'], ...Object.entries(GL)], 'Play')}${st.mode === 'ours' ? `<label class="vi-late"><input type="checkbox" data-k="late"${st.late ? ' checked' : ''}> Only close finishes</label>` : ''}</div>
<p><strong>${L.length}</strong> plays <button type="button" class="btn ghost small" id="vi-csv">Export CSV for the video software</button></p>
<div class="scroll"><table class="rtab vi-t"><thead><tr><th>Game</th><th>Time</th><th>Team</th><th>Player</th><th>Play</th><th class="num">Score</th></tr></thead><tbody>${L.slice(0, st.limit).map((r) => { const g = st.mode === 'ours' ? D.GI[r[0]] : D.LG[r[0]]; return `<tr${(st.mode === 'ours' ? r[3] : 0) ? ' class="vi-us"' : ''}><td class="small">${esc(st.mode === 'ours' ? `${g.d} ${g.h ? 'vs' : '@'} ${g.opp}` : `${g.d} ${g.h}–${g.a}`)}</td><td>${qn(r[1])} ${esc(r[2])}</td><td>${esc(st.mode === 'ours' ? (r[3] ? 'Hapoel' : g.opp) : (T[r[3]] || r[3]))}</td><td>${esc(r[4])}</td><td>${esc(D.LBL[r[5]] || r[5])}</td><td class="num">${r[6]}–${r[7]}</td></tr>`; }).join('')}</tbody></table></div>
${L.length > st.limit ? `<button type="button" class="btn ghost" id="vi-more">Show more (${L.length - st.limit})</button>` : ''}<p class="muted small">Clock = time left in the quarter, as in the official play-by-play. ${st.mode === 'ours' ? 'Score: Hapoel first.' : 'Score: home first.'}</p>`;
    app.querySelector('#vi-csv').onclick = () => csv(L);
  };
  app.addEventListener('change', (e) => { const k = e.target.dataset.k; if (!k) return; st[k] = e.target.type === 'checkbox' ? e.target.checked : e.target.value; st.limit = 200; render(); });
  app.addEventListener('click', (e) => { const m = e.target.dataset?.mode; if (m) { st.mode = m; st.player = ''; st.type = ''; st.limit = 200; render(); } if (e.target.id === 'vi-more') { st.limit += 400; render(); } });
  render();
})();
