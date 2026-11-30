// Social media cards: 1080×1080 PNG images drawn in the browser from the latest Hapoel game.
(() => {
  const app = document.getElementById('soc-app'), src = document.getElementById('soc-data'); if (!app || !src) return;
  const D = JSON.parse(src.textContent), base = new URL('.', document.currentScript?.src || location.href).href;
  const crestUrl = /\/il\/$/.test(base) ? base + '../hapoel-crest.png' : base + 'hapoel-crest.png';
  const RED = '#d7182a', INK = '#111318', F = '"Inter", "Helvetica Neue", Arial, sans-serif';
  const crest = new Image(); crest.src = crestUrl;
  const W = 1080;
  function frame(c, title) {
    const g = c.getContext('2d'); g.clearRect(0, 0, W, W);
    const bg = g.createLinearGradient(0, 0, W, W); bg.addColorStop(0, '#16181e'); bg.addColorStop(0.55, '#1d1f27'); bg.addColorStop(1, '#4a0d16'); g.fillStyle = bg; g.fillRect(0, 0, W, W);
    g.save(); g.globalAlpha = 0.08; g.strokeStyle = '#fff'; g.lineWidth = 3; g.beginPath(); g.arc(W * 0.86, W * 0.2, 380, 0, Math.PI * 2); g.stroke(); g.beginPath(); g.arc(W * 0.86, W * 0.2, 250, 0, Math.PI * 2); g.stroke(); g.restore();
    g.fillStyle = RED; g.fillRect(0, 0, W, 14); g.fillRect(70, 150, 120, 10);
    if (crest.complete && crest.naturalWidth) g.drawImage(crest, W - 190, 50, 120, 120 * crest.naturalHeight / crest.naturalWidth);
    g.fillStyle = 'rgba(255,255,255,.65)'; g.font = `700 30px ${F}`; g.fillText(`${D.comp.toUpperCase()} · ${D.date.toUpperCase()}`, 70, 110);
    g.fillStyle = '#fff'; g.font = `900 78px ${F}`; g.fillText(title, 70, 250);
    g.fillStyle = 'rgba(255,255,255,.45)'; g.font = `600 26px ${F}`; g.fillText('HAPOEL IBI TEL AVIV', 70, W - 60);
    return g;
  }
  const draws = {
    score(c) { const g = frame(c, D.s[0] > D.s[1] ? 'WIN' : 'FINAL'); const us = D.s[0], them = D.s[1];
      g.font = `900 190px ${F}`; g.fillStyle = '#fff'; g.textAlign = 'center'; g.fillText(`${us}`, W * 0.26, 560); g.fillStyle = 'rgba(255,255,255,.45)'; g.fillText(`${them}`, W * 0.74, 560); g.font = `800 80px ${F}`; g.fillText('–', W * 0.5, 515);
      g.font = `700 36px ${F}`; g.fillStyle = '#fff'; g.fillText('HAPOEL', W * 0.26, 630); g.fillStyle = 'rgba(255,255,255,.6)'; g.fillText(D.them.toUpperCase().slice(0, 22), W * 0.74, 630);
      g.textAlign = 'left'; g.font = `600 30px ${F}`; g.fillStyle = 'rgba(255,255,255,.7)'; const qs = (D.q[0] || []).map((x, i) => `${x}–${(D.q[1] || [])[i] ?? ''}`).join('   '); if (qs) g.fillText(qs, 70, 740);
      g.font = `800 40px ${F}`; g.fillStyle = RED; g.fillText(`${D.home ? 'HOME' : 'AWAY'} · SEASON ${D.record}`, 70, 820); },
    potg(c) { const g = frame(c, 'PLAYER OF THE GAME'); const p = D.potg; if (!p) return;
      g.fillStyle = '#fff'; g.font = `900 96px ${F}`; const parts = p.name.toUpperCase().split(' '); g.fillText(parts.slice(0, -1).join(' '), 70, 420); g.fillStyle = RED; g.fillText(parts.slice(-1)[0], 70, 520);
      const st = [['PTS', p.pts], ['REB', p.reb], ['AST', p.ast], ['PIR', p.pir]]; st.forEach(([l, v], i) => { const x = 70 + i * 240; g.fillStyle = 'rgba(255,255,255,.08)'; g.fillRect(x, 600, 210, 210); g.fillStyle = '#fff'; g.font = `900 100px ${F}`; g.textAlign = 'center'; g.fillText(String(v), x + 105, 730); g.font = `700 30px ${F}`; g.fillStyle = 'rgba(255,255,255,.6)'; g.fillText(l, x + 105, 785); g.textAlign = 'left'; });
      g.font = `600 30px ${F}`; g.fillStyle = 'rgba(255,255,255,.7)'; g.fillText(`FG ${p.fg} · ${D.home ? 'vs' : '@'} ${D.them}`, 70, 880); },
    keys(c) { const g = frame(c, 'BY THE NUMBERS'); D.key.forEach(([l, v], i) => { const y = 380 + i * 140; g.fillStyle = 'rgba(255,255,255,.06)'; g.fillRect(70, y - 90, W - 140, 120); g.fillStyle = '#fff'; g.font = `900 90px ${F}`; g.fillText(v, 100, y + 5); g.font = `700 38px ${F}`; g.fillStyle = 'rgba(255,255,255,.7)'; g.textAlign = 'right'; g.fillText(l.toUpperCase(), W - 100, y - 10); g.textAlign = 'left'; });
      g.font = `600 30px ${F}`; g.fillStyle = RED; g.fillText(`HAPOEL ${D.s[0]}–${D.s[1]} ${D.them.toUpperCase()}`, 70, 960); },
    leaders(c) { const g = frame(c, 'SEASON LEADERS'); D.leaders.forEach(([l, n, v], i) => { const y = 420 + i * 170; g.fillStyle = RED; g.font = `800 34px ${F}`; g.fillText(l.toUpperCase() + ' PER GAME', 70, y - 60); g.fillStyle = '#fff'; g.font = `900 70px ${F}`; g.fillText(n.toUpperCase(), 70, y + 10); g.textAlign = 'right'; g.font = `900 90px ${F}`; g.fillText(v, W - 70, y + 14); g.textAlign = 'left'; }); g.font = `600 30px ${F}`; g.fillStyle = 'rgba(255,255,255,.7)'; g.fillText(`Record ${D.record}`, 70, 960); }
  };
  const L = [['score', 'Final score'], ['potg', 'Player of the game'], ['keys', 'Key numbers'], ['leaders', 'Season leaders']];
  app.innerHTML = `<p class="muted">Latest game: ${D.home ? 'vs' : '@'} ${D.them}, ${D.date}. Tap “Download” under a card to save the PNG (1080 × 1080, ready for Instagram and X).</p><div class="soc-grid">${L.map(([k, l]) => `<figure><canvas width="${W}" height="${W}" data-k="${k}"></canvas><figcaption><span>${l}</span><button type="button" class="btn small" data-dl="${k}">Download</button></figcaption></figure>`).join('')}</div>`;
  const paint = () => app.querySelectorAll('canvas').forEach((c) => draws[c.dataset.k](c));
  paint(); crest.onload = paint; if (document.fonts?.ready) document.fonts.ready.then(paint);
  app.addEventListener('click', (e) => { const k = e.target.dataset?.dl; if (!k) return; const c = app.querySelector(`canvas[data-k="${k}"]`); const a = document.createElement('a'); a.href = c.toDataURL('image/png'); a.download = `hapoel-${k}-${D.date.replace(/\s+/g, '-')}.png`; document.body.append(a); a.click(); a.remove(); });
})();
