// HTA LAB — Practice scoring. Offense: 2PT, 3PT, FT. Defense: STOP, DEF, STL, CHARGE, BASKET, OREB (1 point each).
// Control screen (buttons) + TV screen (?tv). Both stay in sync on the same computer (second window on the TV,
// or the whole screen mirrored / cast). The score is kept on this device, so a refresh loses nothing.
(() => {
  const app = document.getElementById('ps-app'); if (!app) return;
  const TV = new URLSearchParams(location.search).has('tv');
  const KEY = 'hta-practice-score-v1';
  const COLS = { RED: ['#D7102A', '#FFFFFF'], WHITE: ['#FFFFFF', '#15171C'], BLACK: ['#1C1D24', '#FFFFFF'], YELLOW: ['#F5C400', '#15171C'], BLUE: ['#1F5FD1', '#FFFFFF'], GREEN: ['#14874A', '#FFFFFF'] };
  const ORDER = Object.keys(COLS);
  const OFF = [['p2', '2PT', 2], ['p3', '3PT', 3], ['ft', 'FT', 1]];
  const DEF = [['stop', 'STOP', 1], ['def', 'DEF', 1], ['stl', 'STL', 1], ['chg', 'CHARGE', 1], ['bsk', 'BASKET', 1], ['oreb', 'OREB', 1]];
  const ALL = Object.fromEntries([...OFF, ...DEF].map(([k, l, p]) => [k, { l, p, d: DEF.some((x) => x[0] === k) }]));
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const fresh = () => ({ n: 2, names: [...ORDER], log: [], to: 0, title: 'Practice' });
  let S = fresh();
  try { const s = JSON.parse(localStorage.getItem(KEY) || 'null'); if (s && Array.isArray(s.log)) S = { ...fresh(), ...s }; } catch {}
  let bc = null; try { bc = new BroadcastChannel('hta-practice-score'); } catch {}
  let flash = null, hideCtl = false;
  const teams = () => ORDER.slice(0, S.n).map((c, i) => ({ i, c, name: (S.names[i] || c).trim() || c }));
  const tally = (i) => { const o = { tot: 0, offT: 0, defT: 0 }; for (const e of S.log) if (e.t === i) { const a = ALL[e.k]; if (!a) continue; o.tot += a.p; o[a.d ? 'defT' : 'offT'] += a.p; o[e.k] = (o[e.k] || 0) + 1; } return o; };
  function save(push = true) { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch {} if (push && bc) bc.postMessage({ S, flash }); render(); }
  function add(t, k) { S.log.push({ t, k, at: Date.now() }); flash = { t, k, at: Date.now() }; save(); }
  function undo() { const e = S.log.pop(); flash = e ? { t: e.t, k: e.k, undo: true, at: Date.now() } : null; save(); }
  if (bc) bc.onmessage = (m) => { if (m.data?.S) { S = m.data.S; flash = m.data.flash; render(); } };
  window.addEventListener('storage', (e) => { if (e.key === KEY && e.newValue) { try { S = JSON.parse(e.newValue); render(); } catch {} } });

  function board(big) {
    const T = teams(), tl = T.map((t) => tally(t.i)), best = Math.max(...tl.map((x) => x.tot));
    const done = S.to > 0 && best >= S.to;
    return `<div class="ps-board${big ? ' big' : ''}" style="--n:${S.n}">${T.map((t, j) => { const x = tl[j], [bg, fg] = COLS[t.c];
      const lead = x.tot === best && x.tot > 0 && tl.filter((y) => y.tot === best).length === 1;
      return `<div class="ps-team${lead ? ' lead' : ''}${done && lead ? ' won' : ''}"><div class="ps-name" style="background:${bg};color:${fg}">${esc(t.name)}</div>
<div class="ps-score">${x.tot}</div><div class="ps-split"><span>OFF <b>${x.offT}</b></span><span>DEF <b>${x.defT}</b></span></div>
<div class="ps-cats">${DEF.map(([k, l]) => `<span><i>${l}</i><b>${x[k] || 0}</b></span>`).join('')}</div>
<div class="ps-cats o">${OFF.map(([k, l]) => `<span><i>${l}</i><b>${x[k] || 0}</b></span>`).join('')}</div></div>`; }).join('')}</div>
${S.to > 0 ? `<div class="ps-to">${done ? `${esc(T[tl.findIndex((x) => x.tot === best)].name)} WINS` : `GAME TO ${S.to}`}</div>` : ''}`;
  }
  function flashHtml() {
    if (!flash || Date.now() - flash.at > 4000) return '';
    const t = teams()[flash.t], a = ALL[flash.k]; if (!t || !a) return '';
    return `<div class="ps-flash${flash.undo ? ' undo' : ''}" style="--c:${COLS[t.c][0]}">${flash.undo ? 'UNDO · ' : ''}${esc(t.name)} ${flash.undo ? '−' : '+'}${a.p} ${a.l}</div>`;
  }
  function controls() {
    return teams().map((t) => { const [bg, fg] = COLS[t.c];
      return `<div class="ps-ctl"><div class="ps-cn" style="background:${bg};color:${fg}">${esc(t.name)}</div>
<div class="ps-row"><span class="ps-lab">Offense</span>${OFF.map(([k, l, p]) => `<button class="ps-b off" data-t="${t.i}" data-k="${k}">${l}<small>+${p}</small></button>`).join('')}</div>
<div class="ps-row"><span class="ps-lab">Defense</span>${DEF.map(([k, l]) => `<button class="ps-b def" data-t="${t.i}" data-k="${k}">${l}<small>+1</small></button>`).join('')}</div></div>`; }).join('');
  }
  function render() {
    if (TV) {
      app.innerHTML = `<div class="ps-tv"><div class="ps-tvh"><div class="ps-crest"><img src="hapoel-crest.png" alt=""></div><div class="ps-tvt">${esc(S.title || 'Practice')}</div><div class="ps-clock" data-clock></div></div>${board(true)}${flashHtml()}
<button class="ps-fs no-print" data-fs title="Full screen">⛶</button></div>`;
      tick(); return;
    }
    const last = S.log.slice(-6).reverse().map((e) => { const t = teams()[e.t], a = ALL[e.k]; return t && a ? `<span style="--c:${COLS[t.c][0]}">${esc(t.name)} +${a.p} ${a.l}</span>` : ''; }).join('');
    app.innerHTML = `<div class="ps">
<header class="ps-head"><div class="ps-crest"><img src="hapoel-crest.png" alt=""></div><div><span>Hapoel Tel Aviv</span><h1>Practice scoring</h1></div>
<div class="ps-hb"><button class="ps-btn tv" data-open>Open TV screen</button><button class="ps-btn" data-fs>Full screen here</button></div></header>
<div class="ps-nbar"><span>Teams</span>${[2, 3, 4, 5, 6].map((n) => `<button class="ps-chip${S.n === n ? ' on' : ''}" data-setn="${n}">${n}</button>`).join('')}<span class="muted small">${ORDER.slice(0, S.n).join(' · ')}</span></div>
${board(false)}${flashHtml()}
<div class="ps-tools"><button class="ps-btn undo" data-undo ${S.log.length ? '' : 'disabled'}>↶ Undo last</button><div class="ps-last">${last || '<span class="muted">No points yet</span>'}</div>
<button class="ps-btn ghost" data-hide>${hideCtl ? 'Show buttons' : 'Hide buttons'}</button></div>
${hideCtl ? '' : `<div class="ps-ctls" style="--n:${S.n}">${controls()}</div>`}
<details class="ps-set"><summary>Settings</summary><div class="ps-sg">
<label>Title on TV <input data-title value="${esc(S.title)}" maxlength="30"></label>
${teams().map((t) => `<label>${t.c} name <input data-name="${t.i}" value="${esc(S.names[t.i] || t.c)}" maxlength="20"></label>`).join('')}
<label>Game to (0 = no limit) <input type="number" min="0" max="999" data-to value="${S.to || 0}"></label>
<button class="ps-btn danger" data-reset>New game (score to 0)</button></div>
<p class="muted small">How to put it on the TV: connect the laptop to the TV (HDMI or screen cast), press “Open TV screen”, drag that window to the TV and press ⛶ on it. Keep scoring on the laptop: the TV updates at once. Or mirror this screen and use “Full screen here”. Both windows must be on the same computer.</p></details>
<footer class="ps-foot">Prepared by Danny Danieli, Head of Scouting. Confidential: staff only.</footer></div>`;
  }
  function tick() { const c = app.querySelector('[data-clock]'); if (c) c.textContent = new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }); }
  if (TV) setInterval(() => { tick(); if (flash && Date.now() - flash.at > 4000 && app.querySelector('.ps-flash')) render(); }, 1000);
  else setInterval(() => { if (flash && Date.now() - flash.at > 4000 && app.querySelector('.ps-flash')) { flash = null; render(); } }, 1000);

  app.addEventListener('click', (e) => {
    const b = e.target.closest('[data-k]'); if (b) { add(+b.dataset.t, b.dataset.k); b.classList.add('hit'); return; }
    const sn = e.target.closest('[data-setn]'); if (sn) { S.n = +sn.dataset.setn; flash = null; return save(); }
    if (e.target.closest('[data-undo]')) return undo();
    if (e.target.closest('[data-hide]')) { hideCtl = !hideCtl; return render(); }
    if (e.target.closest('[data-open]')) { window.open(location.pathname + '?tv', 'hta-practice-tv', 'width=1280,height=720'); return; }
    if (e.target.closest('[data-fs]')) { const d = document.documentElement; if (!document.fullscreenElement) d.requestFullscreen?.().catch(() => {}); else document.exitFullscreen?.(); return; }
    if (e.target.closest('[data-reset]')) { if (S.log.length && !confirm('Start a new game? The score goes back to 0.')) return; S.log = []; flash = null; save(); }
  });
  app.addEventListener('change', (e) => {
    const t = e.target;
    if (t.matches('[data-name]')) S.names[+t.dataset.name] = t.value.toUpperCase();
    else if (t.matches('[data-to]')) S.to = Math.max(0, +t.value || 0); else if (t.matches('[data-title]')) S.title = t.value; else return;
    flash = null; save();
  });
  render();
})();
