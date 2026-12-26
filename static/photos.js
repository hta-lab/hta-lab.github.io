// HTA LAB — Hapoel player photos on every page. The photos are the ones the staff add on the Scouting page,
// encrypted with the team password; they appear only on a device that is unlocked (staff key in this browser session).
(() => {
  'use strict';
  const me = document.currentScript; if (!me) return;
  let raw = null; try { raw = sessionStorage.getItem('hta-internal-key') || localStorage.getItem('hta-photo-key'); } catch { /* private mode */ }
  if (!raw) return; // locked: nothing to show
  try { if (sessionStorage.getItem('hta-internal-key')) localStorage.setItem('hta-photo-key', raw); } catch { /* private mode */ }
  const base = new URL('.', me.src).href;
  const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  const key = (n) => String(n || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z]/g, '');
  const mem = new Map(); let K = null, MAP = null, CFG = null;
  const slot = Math.floor(Date.now() / 6e5); // refresh at most every 10 minutes
  async function photo(k) {
    if (mem.has(k)) return mem.get(k);
    const job = (async () => {
      try { const c = sessionStorage.getItem('hta-ph:' + k); if (c) { const [, v] = JSON.parse(c); if (v) return v; } } catch { /* ignore */ }
      let out = null;
      for (const id of MAP[k]?.ids || []) {
        try { const r = await fetch(`https://raw.githubusercontent.com/${CFG.repo}/${CFG.branch || 'main'}/scouting/photos/${id}.enc?t=${slot}`, { cache: 'no-store' }); if (!r.ok) continue;
          const o = JSON.parse(await r.text()); out = JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(o.iv) }, K, unb64(o.ct)))).data || null; if (out) break; } catch { /* try next */ }
      }
      try { if (out) sessionStorage.setItem('hta-ph:' + k, JSON.stringify([slot, out])); } catch { /* full */ }
      return out;
    })();
    mem.set(k, job); return job;
  }
  const pageKey = new Map();
  function decorate(root) {
    // 1. links to a Hapoel player's page → small round photo before the name
    root.querySelectorAll('a[href*="player-"]:not([data-ph])').forEach((a) => {
      a.dataset.ph = '1'; let path; try { path = new URL(a.getAttribute('href'), location.href).pathname; } catch { return; }
      const k = [...pageKey.keys()].find((p) => path.endsWith('/' + p) || path === '/' + p); if (!k) return;
      photo(pageKey.get(k)).then((src) => { if (src && !a.querySelector('.ph-av')) { const i = new Image(); i.src = src; i.alt = ''; i.className = 'ph-av'; a.prepend(i); } });
    });
    // 2. anything marked with a player's name (practice plan, staff tools)
    root.querySelectorAll('[data-photo-name]:not([data-ph])').forEach((x) => {
      x.dataset.ph = '1'; const k = key(x.dataset.photoName); if (!MAP[k]) return;
      photo(k).then((src) => { if (src && !x.querySelector('.ph-av')) { const i = new Image(); i.src = src; i.alt = ''; i.className = 'ph-av'; x.prepend(i); } });
    });
  }
  async function boot() {
    try {
      K = await crypto.subtle.importKey('raw', unb64(raw), 'AES-GCM', false, ['decrypt']);
      [MAP, CFG] = await Promise.all([fetch(base + 'hap-photos.json', { cache: 'no-store' }).then((r) => r.json()), fetch(base + 'staff-cfg.json', { cache: 'no-store' }).then((r) => r.json())]);
    } catch { return; }
    for (const [k, v] of Object.entries(MAP)) for (const p of v.pages) pageKey.set(p, k);
    // 3. the player's own page: a large photo in the header
    const here = location.pathname.replace(/^.*?\/((il\/)?player-[^/]+\.html)$/, '$1'), mine = pageKey.get(here);
    if (mine) photo(mine).then((src) => {
      if (!src || document.querySelector('.ph-hero')) return;
      const i = new Image(); i.src = src; i.alt = MAP[mine].n; i.className = 'ph-hero';
      const side = document.querySelector('.cover .side');
      if (/^data:image\/jpe?g/.test(src)) i.classList.add('ph-box'); // a photo with its own background: shown as a card
      if (side) { side.classList.add('has-ph'); side.append(i); }
      else { const wrap = document.querySelector('.cover .wrap') || document.querySelector('.cover'); if (wrap) wrap.prepend(i); }
    });
    decorate(document);
    // right away (not after a delay): a page that redraws gets its photos back before the screen is painted, so nothing jumps
    new MutationObserver(() => decorate(document)).observe(document.body, { childList: true, subtree: true });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
