// HTA LAB — SCOUTING
// A private scouting database for the staff: every EuroLeague and EuroCup player with official stats,
// plus any player in the world added by hand or imported from CSV / Excel exports, with folders, notes,
// ratings and status.
//
// Privacy: the scouting database (notes, folders, imported players) is encrypted in the browser with the
// team password (AES-GCM 256, key from PBKDF2-SHA256, same key as HAPOEL – INTERNAL) and stored as one
// file, scouting/db.enc, in the site's repository. Nothing readable ever leaves the device.
(function () {
  'use strict';
  const CFG = window.HTA_SCOUT || {};
  // Local preview only (never on the real site): ?demo opens an empty, unsaved database without the password.
  const DEMO = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) && new URLSearchParams(location.search).has('demo');
  const root = document.getElementById('scouting-app');
  if (!root || !window.crypto?.subtle) { if (root) root.textContent = 'This browser cannot open the scouting section. Please use an up-to-date Chrome, Safari, Edge or Firefox.'; return; }

  // ---------- helpers ----------
  const enc = new TextEncoder(), dec = new TextDecoder();
  const hex = (h) => new Uint8Array(h.match(/../g).map((b) => parseInt(b, 16)));
  const b64 = (bytes) => { let s = ''; const c = 0x8000; for (let i = 0; i < bytes.length; i += c) s += String.fromCharCode.apply(null, bytes.subarray(i, i + c)); return btoa(s); };
  const unb64 = (s) => { const bin = atob(s.replace(/\s/g, '')); const out = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i); return out; };
  const el = (tag, attrs = {}, ...kids) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') n.className = v; else if (k.startsWith('on') && typeof v === 'function') n.addEventListener(k.slice(2), v); else if (k === 'value') n.value = v; else if (k === 'checked') n.checked = !!v; else n.setAttribute(k, v === true ? '' : v);
    }
    for (const k of kids.flat(Infinity)) if (k != null && k !== false) n.append(k.nodeType ? k : document.createTextNode(String(k)));
    return n;
  };
  const put = (node, ...kids) => node.replaceChildren(...kids.flat(Infinity).filter((k) => k != null && k !== false && k !== ''));
  const uid = (p) => p + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
  const now = () => new Date().toISOString();
  const f1 = (v) => (v == null || v === '' || !Number.isFinite(+v) ? '–' : (+v).toFixed(1));
  const pct = (m, a) => (a > 0 ? (100 * m) / a : null);
  const num = (v) => { if (v == null) return null; const s = String(v).trim().replace(',', '.').replace('%', ''); if (s === '' || s === '-' || s === '–') return null; const n = Number(s); return Number.isFinite(n) ? n : null; };
  const safeUrl = (u) => { try { const x = new URL(u); return /^https?:$/.test(x.protocol) ? x.href : null; } catch { return null; } };
  const SESSION = 'hta-internal-key', TOKEN = 'hta-github-token', WHO = 'hta-scout-initials';
  const getToken = () => { try { return localStorage.getItem(TOKEN) || ''; } catch { return ''; } };
  const setToken = (t) => { try { t ? localStorage.setItem(TOKEN, t) : localStorage.removeItem(TOKEN); } catch { /* ignore */ } };
  const getWho = () => { try { return localStorage.getItem(WHO) || ''; } catch { return ''; } };
  const setWho = (t) => { try { localStorage.setItem(WHO, t); } catch { /* ignore */ } };
  const STATUSES = ['', 'Watch', 'Target', 'Priority', 'Contacted', 'Signed', 'Pass'];
  const LEAGUE_NAME = { EL: 'EuroLeague', EC: 'EuroCup', IL: 'Winner League (Israel)', IT: 'Serie A (Italy)', ES: 'Liga Endesa (Spain)', DE: 'Basketball Bundesliga (Germany)', GR: 'Greek Basketball League', AU: 'NBL (Australia)', AD: 'ABA League (Adriatic)', RU: 'VTB United League', TR: 'Basketbol Süper Ligi (Turkey)' };
  const LEAGUE_DIR = { EC: 'ec/', IL: 'il/', IT: 'lba/', ES: 'acb/', DE: 'bbl/', GR: 'gr/', AU: 'nbl/', AD: 'aba/', RU: 'vtb/', TR: 'bsl/' };

  // ---------- crypto ----------
  async function deriveKey(password) {
    const base = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey({ name: 'PBKDF2', salt: hex(CFG.salt), iterations: CFG.iterations, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
  }
  async function encryptJson(key, obj) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify(obj))));
    return JSON.stringify({ v: 2, iv: b64(iv), ct: b64(ct) });
  }
  async function decryptJson(key, text) { const o = JSON.parse(text); return JSON.parse(dec.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(o.iv) }, key, unb64(o.ct)))); }
  async function saveKey(key) { try { const raw = b64(new Uint8Array(await crypto.subtle.exportKey('raw', key))); sessionStorage.setItem(SESSION, raw); localStorage.setItem('hta-photo-key', raw); } catch { /* private mode */ } }
  async function loadKey() { try { const raw = sessionStorage.getItem(SESSION); return raw ? crypto.subtle.importKey('raw', unb64(raw), 'AES-GCM', true, ['encrypt', 'decrypt']) : null; } catch { return null; } }
  /** Checks a key against the encrypted internal documents (so a typo can never create a second database). */
  async function keyMatchesInternal(key) {
    try {
      const list = await (await fetch('internal/index.json', { cache: 'no-store' })).json();
      if (!list.length) return true;
      await decryptJson(key, await (await fetch('internal/' + encodeURIComponent(list[0]), { cache: 'no-store' })).text());
      return true;
    } catch { return false; }
  }

  // ---------- GitHub storage ----------
  async function gh(path, opts = {}, auth = true) {
    let r;
    const headers = { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', ...(opts.body ? { 'Content-Type': 'application/json' } : {}) };
    if (auth && getToken()) headers.Authorization = 'Bearer ' + getToken();
    try { r = await fetch('https://api.github.com/repos/' + CFG.repo + path, { ...opts, cache: 'no-store', headers }); }
    catch { throw new Error('could not reach GitHub. Check the internet connection'); }
    if (r.status === 404 && opts.allow404) return null;
    if (!r.ok) {
      let detail = ''; try { detail = (await r.json()).message || ''; } catch { /* none */ }
      const why = r.status === 401 ? 'GitHub does not recognise this key (mistyped, expired or deleted)'
        : r.status === 403 && /rate limit/i.test(detail) ? 'GitHub is limiting requests from this network for a while. Connecting this device with the staff key removes the limit'
        : r.status === 403 ? 'this key cannot write to the site. On GitHub: Repository access → Only select repositories → ' + String(CFG.repo).split('/')[1] + ', and Permissions → Contents → “Read and write”'
        : r.status === 404 ? 'this key cannot see ' + CFG.repo + ' (it must be created for the hta-lab account)' : 'GitHub answered ' + r.status;
      throw new Error(why + (detail && !why.includes(detail) ? ` (GitHub: “${detail}”)` : ''));
    }
    return r.status === 204 ? null : r.json();
  }
  /** Returns { sha, text } of scouting/db.enc, or { sha: null, text: null } when there is no database yet. */
  async function readRemote() {
    if (DEMO) return { sha: null, text: null };
    // The repository is public, so reading works without a key. A saved key is used when it works
    // (higher GitHub limits); an old, expired or wrong key never blocks reading.
    const path = '/contents/' + CFG.path + '?ref=' + (CFG.branch || 'main');
    let meta, auth = !!getToken();
    if (auth) { try { meta = await gh(path, { allow404: true }, true); if (!meta) auth = false; } catch { auth = false; } }
    if (!auth) meta = await gh(path, { allow404: true }, false);
    if (!meta) return { sha: null, text: null };
    if (meta.content && meta.encoding === 'base64' && meta.size <= 900000) return { sha: meta.sha, text: dec.decode(unb64(meta.content)) };
    const blob = await gh('/git/blobs/' + meta.sha, {}, auth);
    return { sha: meta.sha, text: dec.decode(unb64(blob.content)) };
  }
  async function writeRemote(text, message) {
    const branch = CFG.branch || 'main';
    const ref = await gh('/git/ref/heads/' + branch);
    const head = await gh('/git/commits/' + ref.object.sha);
    const blob = await gh('/git/blobs', { method: 'POST', body: JSON.stringify({ content: b64(enc.encode(text)), encoding: 'base64' }) });
    const tree = await gh('/git/trees', { method: 'POST', body: JSON.stringify({ base_tree: head.tree.sha, tree: [{ path: CFG.path, mode: '100644', type: 'blob', sha: blob.sha }] }) });
    const commit = await gh('/git/commits', { method: 'POST', body: JSON.stringify({ message, tree: tree.sha, parents: [ref.object.sha] }) });
    await gh('/git/refs/heads/' + branch, { method: 'PATCH', body: JSON.stringify({ sha: commit.sha }) });
    return blob.sha;
  }

  // ---------- state ----------
  const emptyDb = () => ({ v: 1, players: {}, folders: {} });
  let KEY = null, DB = emptyDb(), SHA = null, dirty = false, saving = false, POOL = [], POOL_BY = new Map();
  const toInternal = [];
  const S = { view: 'all', folder: null, q: '', league: '', team: '', pos: '', ageMax: '', minGp: '', minMin: '', status: '', tag: '', sort: 'ppg', dir: -1, limit: 60, sel: new Set(), open: null };

  /** Merge two databases record by record: the newest change wins; deletions are kept as tombstones. */
  function merge(a, b) {
    const out = emptyDb();
    for (const kind of ['players', 'folders']) {
      const ids = new Set([...Object.keys(a[kind] || {}), ...Object.keys(b[kind] || {})]);
      for (const id of ids) {
        const x = a[kind]?.[id], y = b[kind]?.[id];
        out[kind][id] = !x ? y : !y ? x : (x.updatedAt || '') >= (y.updatedAt || '') ? x : y;
      }
      // notes are merged inside players so two people writing at once both keep their notes
      if (kind === 'players') for (const id of ids) {
        const x = a.players?.[id], y = b.players?.[id];
        if (x && y) { const m = new Map(); for (const n of [...(x.notes || []), ...(y.notes || [])]) { const had = m.get(n.id); m.set(n.id, had?.deleted ? had : n); } out.players[id] = { ...out.players[id], notes: [...m.values()].sort((p, q) => (p.t < q.t ? 1 : -1)) }; }
      }
    }
    return out;
  }

  // ---------- players (pool + private records) ----------
  const POOL_KEYS = ['src', 'pid', 'name', 'team', 'teamName', 'pos', 'height', 'age', 'nat', 'gp', 'mpg', 'ppg', 'rpg', 'apg', 'spg', 'bpg', 'tpg', 'fgm2', 'fga2', 'fgm3', 'fga3', 'ftm', 'fta', 'ts', 'usg', 'pir', 'orpg', 'drpg', 'crest'];
  function fromPool(row) {
    const o = Object.fromEntries(POOL_KEYS.map((k, i) => [k, row[i]]));
    return {
      id: o.src + ':' + o.pid, src: o.src, league: LEAGUE_NAME[o.src] || o.src, name: o.name, team: o.teamName, teamCode: o.team, crest: o.crest, pos: o.pos, height: o.height, age: o.age, nat: o.nat,
      stats: { season: `${LEAGUE_NAME[o.src] || o.src} · 2026–27`, gp: o.gp, mpg: o.mpg, ppg: o.ppg, rpg: o.rpg, apg: o.apg, spg: o.spg, bpg: o.bpg, tpg: o.tpg, p2: pct(o.fgm2, o.fga2), p3: pct(o.fgm3, o.fga3), p3a: o.gp ? o.fga3 / o.gp : null, ft: pct(o.ftm, o.fta), ts: o.ts, usg: o.usg, pir: o.pir, orpg: o.orpg, drpg: o.drpg },
      official: true, season: LEAGUE_DIR[o.src] ? '2026-27' : null, href: o.src === 'EL' || LEAGUE_DIR[o.src] ? (LEAGUE_DIR[o.src] || '') + 'player-' + String(o.pid).replace(/[^A-Za-z0-9]/g, '') + '.html' : null
    };
  }
  function allPlayers() {
    const out = [];
    const recs = DB.players;
    for (const p of POOL) { const r = recs[p.id]; if (r?.deleted) { out.push({ ...p, rec: null }); continue; } out.push({ ...p, rec: r || null }); }
    for (const r of Object.values(recs)) if (!r.deleted && !POOL_BY.has(r.id)) out.push({ id: r.id, src: r.src || 'M', league: r.league || '', name: r.name, team: r.team || '', pos: r.pos || '', height: num(r.height), age: num(r.age), nat: r.nat || '', stats: r.stats || {}, official: false, rec: r });
    return out;
  }
  const recOf = (id) => DB.players[id] && !DB.players[id].deleted ? DB.players[id] : null;
  function touchRec(id, base) {
    let r = recOf(id);
    if (!r) { r = { id, notes: [], rating: 0, status: '', tags: [], links: [], ...(base || {}) }; DB.players[id] = r; }
    r.updatedAt = now(); markDirty(); return r;
  }
  const folders = () => Object.values(DB.folders).filter((f) => !f.deleted).sort((a, b) => a.name.localeCompare(b.name));
  const foldersOf = (id) => folders().filter((f) => f.ids.includes(id));
  function addToFolder(fid, ids) { const f = DB.folders[fid]; if (!f) return; for (const id of ids) if (!f.ids.includes(id)) f.ids.push(id); f.updatedAt = now(); markDirty(); }

  // ---------- saving ----------
  let saveTimer = null;
  const status = el('span', { class: 'sc-status', role: 'status' });
  function markDirty() { dirty = true; paintStatus(); clearTimeout(saveTimer); if (getToken()) saveTimer = setTimeout(save, 2500); }
  function paintStatus(msg) {
    status.className = 'sc-status ' + (msg ? 'err' : saving ? 'saving' : dirty ? 'dirty' : 'ok');
    status.textContent = msg || (saving ? 'Saving…' : dirty ? (getToken() ? 'Unsaved changes — saving shortly' : 'Unsaved changes — connect this device to save') : SHA ? '✓ Saved for the whole staff' : 'Nothing saved yet');
  }
  async function save() {
    if (!dirty || saving) return;
    if (DEMO) { await uploadPhotos(); dirty = false; paintStatus(); return; }
    if (!getToken()) { paintStatus(); openConnect(); return; }
    saving = true; paintStatus();
    try {
      const remote = await readRemote();
      if (remote.sha && remote.sha !== SHA) DB = merge(DB, await decryptJson(KEY, remote.text));
      await uploadPhotos();
      const text = await encryptJson(KEY, DB);
      SHA = await writeRemote(text, `Scouting update (${getWho() || 'staff'})`);
      dirty = false; saving = false; paintStatus(); render();
      // then the copies of new notes in Hapoel Internal (one at a time, after the scouting save, so the two never collide)
      let copied = 0;
      while (toInternal.length) {
        const { p, n } = toInternal[0];
        try { if (await copyToInternal(p, n) === 'ok') copied++; toInternal.shift(); }
        catch (err) { status.className = 'sc-status err'; status.textContent = 'Saved in scouting; the copy in Hapoel Internal failed (' + err.message + '). It will be tried again with the next save.'; break; }
      }
      if (copied) { status.className = 'sc-status ok'; status.textContent = `✓ Saved for the whole staff — ${copied === 1 ? 'the note is' : copied + ' notes are'} also in Hapoel Internal (Player notes).`; }
    } catch (err) { saving = false; paintStatus('Not saved: ' + err.message + '. Your changes are still here — try Save again.'); }
  }
  window.addEventListener('beforeunload', (e) => { if (dirty) { e.preventDefault(); e.returnValue = ''; } });

  // ---------- lock ----------
  function lock(note) {
    const pw = el('input', { type: 'password', id: 'sc-pw', autocomplete: 'current-password', required: true });
    const msg = el('p', { class: 'form-msg', role: 'alert' });
    const btn = el('button', { type: 'submit', class: 'btn' }, 'Unlock');
    put(root, el('form', { class: 'lock card', onsubmit: async (e) => {
      e.preventDefault(); msg.textContent = ''; btn.disabled = true; btn.textContent = 'Checking…';
      try { const key = await deriveKey(pw.value); if (await open(key)) return; lock('Wrong password.'); return; }
      catch (err) { msg.textContent = 'Something went wrong: ' + err.message; }
      btn.disabled = false; btn.textContent = 'Unlock'; pw.select();
    } }, el('div', { class: 'lock-icon', 'aria-hidden': 'true' }), el('h2', {}, 'Staff only'), el('p', { class: 'muted' }, 'Enter the team password. Scouting notes are decrypted on this device only.'), el('label', { for: 'sc-pw' }, 'Team password'), pw, btn, msg));
    if (note) msg.textContent = note;
    pw.focus();
  }
  async function open(key) {
    put(root, el('p', { class: 'muted' }, 'Opening the scouting database…'));
    let remote;
    try { remote = await readRemote(); } catch (err) { put(root, el('div', { class: 'card' }, el('p', { class: 'form-msg' }, 'Could not load the scouting database: ' + err.message + '.'), el('button', { class: 'btn', onclick: () => open(key) }, 'Try again'))); return true; }
    if (remote.text) { try { DB = await decryptJson(key, remote.text); } catch { return false; } }
    else if (!DEMO && !(await keyMatchesInternal(key))) return false;
    KEY = key; SHA = remote.sha; await saveKey(key);
    try { const pool = await (await fetch('scouting-pool.json', { cache: 'no-store' })).json(); POOL = pool.players.map(fromPool); CFG.poolNote = pool.note; } catch { POOL = []; }
    POOL_BY = new Map(POOL.map((p) => [p.id, p]));
    await loadAuto();
    DB.players ||= {}; DB.folders ||= {};
    shell();
    // Opened from a player page: show that player, ready for a note
    const qp = new URLSearchParams(location.search), want = qp.get('player');
    if (want && allPlayers().some((x) => x.id === want)) { S.open = want; S.tab = qp.get('note') ? 'notes' : 'overview'; render(); if (qp.get('note')) setTimeout(() => drawer.querySelector('textarea')?.focus(), 50); }
    return true;
  }
  // Every scouting note is also kept in Hapoel Internal (category "Player note"), encrypted with the same team password.
  async function copyToInternal(p, n) {
    if (!getToken() || !KEY) return 'not connected';
    const id = `${n.t.slice(0, 10)}-${Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => b.toString(16).padStart(2, '0')).join('')}`;
    const meta = { v: 2, id, kind: 'note', title: `${p.name} — scouting note`, category: 'Player note', opponent: p.team || '', author: n.by || 'Staff', date: n.t.slice(0, 10), text: n.text, created: n.t, player: p.id };
    await gh('/contents/internal/' + id + '.enc', { method: 'PUT', body: JSON.stringify({ message: 'Internal: add player note', content: b64(enc.encode(await encryptJson(KEY, meta))), branch: CFG.branch || 'main' }) });
    return 'ok';
  }

  // ---------- photos (encrypted, one file per player: scouting/photos/<id>.enc) ----------
  const PHOTOS = new Map(), PENDING = new Map();
  const photoPath = (id) => 'scouting/photos/' + id.replace(/[^A-Za-z0-9_-]/g, '_') + '.enc';
  async function photoOf(rec) {
    if (!rec?.photo?.path) return null;
    const k = rec.photo.path + '#' + rec.photo.v;
    if (PHOTOS.has(k)) return PHOTOS.get(k);
    if (PENDING.has(rec.photo.path)) { PHOTOS.set(k, PENDING.get(rec.photo.path)); return PENDING.get(rec.photo.path); }
    if (DEMO) return null;
    const job = (async () => {
      try {
        const r = await fetch(`https://raw.githubusercontent.com/${CFG.repo}/${CFG.branch || 'main'}/${rec.photo.path}?v=${rec.photo.v}`, { cache: 'no-store' });
        if (!r.ok) return null;
        return (await decryptJson(KEY, await r.text())).data || null;
      } catch { return null; }
    })();
    PHOTOS.set(k, job); return job;
  }
  function resizeImage(file, max = 640) {
    return new Promise((res, rej) => {
      const img = new Image(), url = URL.createObjectURL(file);
      img.onload = () => { const s = Math.min(1, max / Math.max(img.width, img.height)); const c = document.createElement('canvas'); c.width = Math.round(img.width * s); c.height = Math.round(img.height * s); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url); const alpha = /png|webp|gif/.test(file.type); let out = alpha ? c.toDataURL('image/webp', 0.9) : c.toDataURL('image/jpeg', 0.85); if (alpha && !out.startsWith('data:image/webp')) out = c.toDataURL('image/png'); res(out); };
      img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('this file is not an image')); };
      img.src = url;
    });
  }
  async function setPhoto(p, file) {
    if (!file) return;
    if (!/^image\//.test(file.type)) { alert('Please choose an image file (JPG, PNG, HEIC from the phone gallery).'); return; }
    const data = await resizeImage(file, 900);
    const rec = touchRec(p.id, p.official ? null : { src: 'M' }), path = photoPath(p.id);
    rec.photo = { path, v: Date.now() }; PENDING.set(path, data); PHOTOS.set(path + '#' + rec.photo.v, data);
    render();
  }
  async function uploadPhotos() {
    for (const [path, data] of [...PENDING]) {
      if (DEMO) { PENDING.delete(path); continue; }
      const meta = await gh('/contents/' + path + '?ref=' + (CFG.branch || 'main'), { allow404: true });
      await gh('/contents/' + path, { method: 'PUT', body: JSON.stringify({ message: 'Scouting photo', content: b64(enc.encode(await encryptJson(KEY, { data }))), branch: CFG.branch || 'main', ...(meta?.sha ? { sha: meta.sha } : {}) }) });
      PENDING.delete(path);
    }
  }
  const initials = (n) => String(n || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
  const hue = (s) => { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) % 360; return h; };
  /** Avatar: the staff photo when there is one, else initials on a colour from the name. */
  function avatar(p, size = 'md') {
    const box = el('div', { class: `sc-av ${size}`, style: `--h:${hue(p.name)}` }, el('span', {}, initials(p.name)));
    if (p.rec?.photo) photoOf(p.rec).then((src) => { if (src) put(box, el('img', { src, alt: p.name, loading: 'lazy' })); });
    return box;
  }

  // ---------- automatic profile from HTA LAB (EuroLeague and Winner League players) ----------
  let AUTO = new Map();
  async function loadAuto() {
    for (const [src, url] of [['EL', 'characteristics.json'], ['IL', 'il/characteristics.json']]) {
      try { const j = await (await fetch(url, { cache: 'no-store' })).json(); for (const x of j.players) AUTO.set(src + ':' + x.id, x); } catch { /* not built for this league */ }
    }
  }

  // ---------- skills (staff grades, 1–5) ----------
  const SKILLS = [['shoot', 'Shooting'], ['finish', 'Finishing'], ['create', 'Creating / playmaking'], ['iq', 'Basketball IQ'], ['onball', 'On-ball defense'], ['team', 'Team defense'], ['reb', 'Rebounding'], ['ath', 'Athleticism']];
  function radar(sk, size = 220) {
    const n = SKILLS.length, c = size / 2, R = size / 2 - 34, pt = (i, v) => { const a = -Math.PI / 2 + (2 * Math.PI * i) / n; return [c + Math.cos(a) * R * v / 5, c + Math.sin(a) * R * v / 5]; };
    const ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns, 'svg'); svg.setAttribute('viewBox', `-46 -6 ${size + 92} ${size + 12}`); svg.setAttribute('class', 'sc-radar');
    const add = (tag, a) => { const e = document.createElementNS(ns, tag); for (const [k, v] of Object.entries(a)) e.setAttribute(k, v); svg.append(e); return e; };
    for (const lv of [1, 2, 3, 4, 5]) add('polygon', { points: SKILLS.map((_, i) => pt(i, lv).join(',')).join(' '), class: 'g' + (lv === 5 ? ' o' : '') });
    SKILLS.forEach(([k, l], i) => { const [x, y] = pt(i, 5.9); const t = add('text', { x, y, 'text-anchor': Math.abs(x - c) < 6 ? 'middle' : x > c ? 'start' : 'end', 'dominant-baseline': 'middle' }); t.textContent = l.split(' /')[0]; });
    if (Object.values(sk || {}).some((v) => v > 0)) add('polygon', { points: SKILLS.map(([k], i) => pt(i, sk?.[k] || 0).join(',')).join(' '), class: 'v' });
    return svg;
  }

  // ---------- layout ----------
  const side = el('nav', { class: 'sc-side', 'aria-label': 'Scouting folders' });
  const main = el('div', { class: 'sc-main' });
  const drawer = el('aside', { class: 'sc-drawer', hidden: true, 'aria-label': 'Player' });
  const modal = el('div', { class: 'sc-modal', hidden: true, role: 'dialog', 'aria-modal': 'true' });
  S.mode = (() => { try { return localStorage.getItem('hta-scout-mode') || 'cards'; } catch { return 'cards'; } })();
  S.tab = 'overview'; S.cmp = new Set();
  /** Many photos at once: each file is matched to a player by the name in the file name (Hapoel players first). */
  const normN = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z]/g, '');
  const bulkIn = el('input', { type: 'file', accept: 'image/*,.zip,application/zip', multiple: true, hidden: true, onchange: (e) => bulkPhotos([...e.target.files]).finally(() => { e.target.value = ''; }) });
  /** Images inside a .zip (stored or deflate), read in the browser. */
  async function unzipImages(file) {
    const buf = new Uint8Array(await file.arrayBuffer()), dv = new DataView(buf.buffer), out = [];
    let e = buf.length - 22; while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0) return out;
    const n = dv.getUint16(e + 10, true); let p = dv.getUint32(e + 16, true);
    const TYPES = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif' };
    for (let i = 0; i < n; i++) {
      const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true), nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), off = dv.getUint32(p + 42, true);
      const name = new TextDecoder().decode(buf.subarray(p + 46, p + 46 + nl)); p += 46 + nl + xl + cl;
      const base = name.split('/').pop(), type = TYPES[(base.split('.').pop() || '').toLowerCase()];
      if (!type || !base || base.startsWith('.') || name.includes('__MACOSX')) continue;
      const s0 = off + 30 + dv.getUint16(off + 26, true) + dv.getUint16(off + 28, true), data = buf.subarray(s0, s0 + csize);
      let bytes = null;
      if (method === 0) bytes = data;
      else if (method === 8) bytes = new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
      if (bytes) out.push(new File([bytes], base, { type }));
    }
    return out;
  }
  async function bulkPhotos(files) {
    const L = allPlayers(), ok = [], miss = [];
    const flat = [];
    for (const f of files) { if (/\.zip$/i.test(f.name) || /zip/.test(f.type)) { try { flat.push(...await unzipImages(f)); } catch { miss.push(f.name); } } else flat.push(f); }
    files = flat;
    for (const f of files) {
      const fn = normN(f.name.replace(/\.[^.]+$/, ''));
      const score = (p) => String(p.name).split(/[ ,]+/).map(normN).filter((w) => w.length >= 4 && fn.includes(w)).length;
      const hit = (list) => { const best = Math.max(0, ...list.map(score)); return best ? list.filter((p) => score(p) === best) : []; };
      let m = hit(L.filter((p) => p.teamCode === 'HTA'));
      if (!m.length) m = hit(L);
      const names = new Set(m.map((p) => p.name));
      if (!m.length || names.size > 1) { miss.push(f.name); continue; }
      for (const p of m) await setPhoto(p, f);
      ok.push(m[0].name);
    }
    alert(`Photos added: ${ok.length}` + (ok.length ? `\n${ok.join(', ')}` : '') + (miss.length ? `\n\nNot matched (put the player's name in the file name): ${miss.join(', ')}` : '') + (ok.length ? '\n\nThey are saved for the whole staff in a few seconds (or press "Save now").' : ''));
  }
  function shell() {
    const who = el('input', { type: 'text', maxlength: '24', placeholder: 'Your name / initials', value: getWho(), 'aria-label': 'Your name or initials (shown on your notes)', onchange: (e) => setWho(e.target.value.trim()) });
    put(root,
      el('div', { class: 'sc-top' }, el('div', { class: 'sc-top-l' }, status, el('button', { type: 'button', class: 'btn ghost', onclick: save }, 'Save now')),
        el('div', { class: 'sc-top-r' }, who, el('button', { type: 'button', class: 'btn sc-add', onclick: () => openAdd() }, '＋ Add a player'), el('a', { class: 'btn ghost', href: 'game-tracker.html' }, '🎥 Game tracker'), el('button', { type: 'button', class: 'btn ghost', onclick: () => openImport() }, 'Import CSV / Excel'), el('button', { type: 'button', class: 'btn ghost', title: 'Choose many photos at once. Each file name must contain the player\'s name, e.g. 2-Blakeney.jpg', onclick: () => bulkIn.click() }, '＋ Team photos'), bulkIn, el('button', { type: 'button', class: 'btn ghost', onclick: () => openConnect() }, getToken() || DEMO ? '✓ Device connected' : 'Connect this device'))),
      el('div', { class: 'sc-layout' }, side, main));
    document.body.append(drawer, modal);
    paintStatus(); render();
  }
  function render() { renderSide(); renderMain(); if (S.open) renderDrawer(); }
  document.addEventListener('keydown', (e) => { if (e.key !== 'Escape') return; if (!modal.hidden) { modal.hidden = true; return; } if (!drawer.hidden) closeDrawer(); });
  modal.addEventListener('click', (e) => { if (e.target === modal) modal.hidden = true; });
  const closeDrawer = () => { S.open = null; drawer.hidden = true; document.body.classList.remove('sc-noscroll'); renderMain(); };
  const isScouted = (p) => p.rec && (p.rec.notes?.some((n) => !n.deleted) || p.rec.rating || p.rec.status || p.rec.photo || foldersOf(p.id).length || !p.official);

  function renderSide() {
    const all = allPlayers();
    const item = (view, folder, label, n, color) => el('button', { type: 'button', class: 'sc-f' + (S.view === view && S.folder === folder ? ' on' : ''), onclick: () => { S.view = view; S.folder = folder; S.sel.clear(); S.limit = 60; render(); } },
      el('span', { class: 'dot', style: color ? `background:${color}` : null }), el('span', { class: 'nm' }, label), el('span', { class: 'n' }, String(n)));
    const fs = folders(), counts = Object.fromEntries(STATUSES.filter(Boolean).map((s) => [s, all.filter((p) => p.rec?.status === s).length]));
    put(side, ...[
      el('h3', {}, 'Database'),
      item('all', null, 'All players', all.length), item('scouted', null, '★ My scouted players', all.filter(isScouted).length),
      item('manual', null, 'Added by the staff', all.filter((p) => !p.official).length),
      el('h3', {}, 'Pipeline'),
      STATUSES.filter(Boolean).map((s) => item('status', s, s, counts[s], `var(--st-${s.toLowerCase()})`)),
      el('h3', {}, 'Folders'),
      fs.length ? fs.map((f) => item('folder', f.id, f.name, f.ids.filter((id) => all.some((p) => p.id === id)).length, f.color)) : el('p', { class: 'muted small' }, 'No folders yet.'),
      el('button', { type: 'button', class: 'btn ghost sc-newf', onclick: () => { const name = prompt('Folder name (e.g. “PG targets 2027”)'); if (!name?.trim()) return; const id = uid('F'); DB.folders[id] = { id, name: name.trim(), color: ['#d7182a', '#14161b', '#e8a317', '#2f6fdb', '#0f7a3a', '#7a3dd1'][fs.length % 6], ids: [], updatedAt: now() }; markDirty(); S.view = 'folder'; S.folder = id; render(); } }, '+ New folder'),
      el('p', { class: 'muted small sc-note' }, CFG.poolNote || '')].flat(Infinity).filter(Boolean));
  }

  const COLS = [['name', 'Player', 't'], ['league', 'League', 't'], ['team', 'Team', 't'], ['pos', 'Pos', 't'], ['age', 'Age', 'i'], ['height', 'Ht', 'i'], ['gp', 'GP', 'i'], ['mpg', 'MIN'], ['ppg', 'PTS'], ['rpg', 'REB'], ['apg', 'AST'], ['spg', 'STL'], ['bpg', 'BLK'], ['tpg', 'TOV'],
    ['p2', '2P%'], ['p3', '3P%'], ['p3a', '3PA'], ['ft', 'FT%'], ['ts', 'TS%'], ['pir', 'PIR'], ['rating', '★', 'i'], ['status', 'Status', 't']];
  const val = (p, k) => (['name', 'league', 'team', 'pos', 'age', 'height', 'nat'].includes(k) ? p[k] : k === 'rating' ? (p.rec?.rating || 0) : k === 'status' ? (p.rec?.status || '') : num(p.stats?.[k]));
  function filtered() {
    let list = allPlayers();
    if (S.view === 'scouted') list = list.filter(isScouted);
    if (S.view === 'manual') list = list.filter((p) => !p.official);
    if (S.view === 'status') list = list.filter((p) => p.rec?.status === S.folder);
    if (S.view === 'folder') { const f = DB.folders[S.folder]; const ids = new Set(f?.ids || []); list = list.filter((p) => ids.has(p.id)); }
    const q = S.q.toLowerCase();
    return list.filter((p) => (!q || (p.name + ' ' + p.team + ' ' + (p.nat || '') + ' ' + (p.rec?.tags || []).join(' ') + ' ' + (AUTO.get(p.id)?.tags || []).join(' ')).toLowerCase().includes(q))
      && (!S.league || p.league === S.league) && (!S.team || p.team === S.team) && (!S.pos || (p.pos || '').toUpperCase().startsWith(S.pos))
      && (!S.ageMax || (p.age != null && p.age <= +S.ageMax)) && (!S.minGp || (num(p.stats?.gp) || 0) >= +S.minGp) && (!S.minMin || (num(p.stats?.mpg) || 0) >= +S.minMin)
      && (!S.status || (p.rec?.status || '') === S.status) && (!S.tag || (AUTO.get(p.id)?.tags || []).includes(S.tag) || (p.rec?.tags || []).includes(S.tag)));
  }
  const sorted = (L) => L.sort((a, b) => { const x = val(a, S.sort), y = val(b, S.sort); if (x == null || x === '') return 1; if (y == null || y === '') return -1; return (typeof x === 'string' ? x.localeCompare(y) : x - y) * S.dir; });
  const openPlayer = (id) => { S.open = id; S.tab = 'overview'; renderDrawer(); };

  function card(p) {
    const s = p.stats || {}, r = p.rec || {}, a = AUTO.get(p.id);
    const chip = (t) => el('span', { class: 'sc-tag' }, t);
    return el('article', { class: 'scp-card' + (S.cmp.has(p.id) ? ' cmp' : ''), draggable: 'true', tabindex: '0', ondragstart: (e) => e.dataTransfer.setData('text/plain', p.id), onclick: (e) => { if (e.target.closest('button,input,label')) return; openPlayer(p.id); }, onkeydown: (e) => { if (e.key === 'Enter') openPlayer(p.id); } },
      el('div', { class: 'sc-ch' }, avatar(p), el('div', { class: 'sc-cn' }, el('strong', {}, p.name), el('span', {}, [p.team, p.league].filter(Boolean).join(' · ') || '—'), el('span', { class: 'meta' }, [p.pos, p.age ? p.age + ' y' : null, p.height ? p.height + ' cm' : null, p.nat].filter(Boolean).join(' · '))),
        el('label', { class: 'sc-cmpbox', title: 'Compare' }, el('input', { type: 'checkbox', checked: S.cmp.has(p.id), onchange: (e) => { e.target.checked ? S.cmp.add(p.id) : S.cmp.delete(p.id); renderMain(); } }), el('span', {}, 'Compare'))),
      el('div', { class: 'sc-cs' }, [['PTS', s.ppg], ['REB', s.rpg], ['AST', s.apg], ['3P%', s.p3], ['MIN', s.mpg]].map(([l, v]) => el('div', {}, el('b', {}, f1(v)), el('span', {}, l)))),
      el('div', { class: 'sc-cf' }, r.status ? el('span', { class: 'sc-st st-' + r.status.toLowerCase() }, r.status) : null, r.rating ? el('span', { class: 'stars' }, '★'.repeat(r.rating)) : null,
        ...((a?.tags || []).slice(0, 3).map(chip)), ...((r.tags || []).slice(0, 2).map(chip)),
        r.notes?.filter((n) => !n.deleted).length ? el('span', { class: 'sc-nb', title: 'notes' }, '✎ ' + r.notes.filter((n) => !n.deleted).length) : null));
  }

  function renderMain() {
    const all = allPlayers(), list = sorted(filtered());
    const opts = (k) => [...new Set(all.map((p) => p[k]).filter(Boolean))].sort();
    const f = S.view === 'folder' ? DB.folders[S.folder] : null;
    const title = f ? f.name : S.view === 'status' ? 'Pipeline · ' + S.folder : { all: 'All players', scouted: 'My scouted players', manual: 'Added by the staff' }[S.view];
    const set = (k) => (e) => { S[k] = e.target.value; S.limit = 60; renderMain(); };
    const fsel = (k, label, options) => el('label', {}, el('span', {}, label), el('select', { onchange: set(k), 'aria-label': label }, options.map(([v, t]) => el('option', { value: v, selected: S[k] === v ? true : null }, t))));
    const search = el('input', { type: 'search', class: 'sc-search', placeholder: 'Search a name, team, country or characteristic…', value: S.q, 'aria-label': 'Search', oninput: (e) => { S.q = e.target.value; S.limit = 60; paintList(); } });
    const tags = [...new Set([...AUTO.values()].flatMap((x) => x.tags || []))].sort();
    const modeBtn = (m, l) => el('button', { type: 'button', 'aria-pressed': String(S.mode === m), onclick: () => { S.mode = m; try { localStorage.setItem('hta-scout-mode', m); } catch { /* ignore */ } renderMain(); } }, l);
    const body = el('div', { class: 'sc-body' }), count = el('span', { class: 'sc-count' });
    function paintList() {
      const L = sorted(filtered()); count.textContent = `${L.length} player${L.length === 1 ? '' : 's'}`;
      if (S.mode === 'cards') put(body, el('div', { class: 'scp-cards' }, L.slice(0, S.limit).map(card)), L.length > S.limit ? el('button', { type: 'button', class: 'btn ghost sc-more', onclick: () => { S.limit += 60; paintList(); } }, `Show more (${L.length - S.limit} left)`) : null, !L.length ? empty() : null);
      else if (S.mode === 'board') put(body, board(L));
      else if (S.mode === 'compare') put(body, compare());
      else put(body, table(L));
    }
    const empty = () => el('div', { class: 'sc-empty' }, el('p', {}, 'No players here yet.'), el('button', { type: 'button', class: 'btn', onclick: () => openAdd() }, '＋ Add a player'));
    put(main,
      el('div', { class: 'sc-head' },
        el('div', { class: 'sc-title' }, el('h2', {}, title), el('div', { class: 'seg sc-modes', role: 'group', 'aria-label': 'View' }, modeBtn('cards', 'Cards'), modeBtn('board', 'Board'), modeBtn('table', 'Table'), modeBtn('compare', `Compare${S.cmp.size ? ' (' + S.cmp.size + ')' : ''}`)),
          f ? el('div', { class: 'row-btns' },
            el('button', { type: 'button', class: 'btn ghost', onclick: () => { const n = prompt('Rename folder', f.name); if (n?.trim()) { f.name = n.trim(); f.updatedAt = now(); markDirty(); render(); } } }, 'Rename'),
            el('button', { type: 'button', class: 'btn ghost', onclick: () => printFolder(list, f) }, 'Print / PDF'),
            el('button', { type: 'button', class: 'btn ghost danger', onclick: () => { if (!confirm(`Delete the folder “${f.name}”? The players and their notes stay in the database.`)) return; f.deleted = true; f.updatedAt = now(); markDirty(); S.view = 'all'; S.folder = null; render(); } }, 'Delete folder')) : null,
          el('button', { type: 'button', class: 'btn ghost', onclick: () => exportCsv(list, title) }, 'Export CSV')),
        search,
        el('div', { class: 'sc-filters' },
          fsel('league', 'League', [['', 'All'], ...opts('league').map((x) => [x, x])]),
          fsel('team', 'Team', [['', 'All teams'], ...opts('team').map((x) => [x, x])]),
          fsel('pos', 'Position', [['', 'All'], ['G', 'Guard'], ['F', 'Forward'], ['C', 'Center']]),
          fsel('ageMax', 'Age', [['', 'Any'], ['21', '≤ 21'], ['23', '≤ 23'], ['25', '≤ 25'], ['28', '≤ 28'], ['31', '≤ 31']]),
          fsel('minMin', 'Minutes', [['', 'Any'], ['10', '10+'], ['15', '15+'], ['20', '20+'], ['25', '25+']]),
          fsel('tag', 'Characteristic', [['', 'Any'], ...tags.map((x) => [x, x])]),
          fsel('sort', 'Sort by', [['ppg', 'Points'], ['rpg', 'Rebounds'], ['apg', 'Assists'], ['p3', '3P%'], ['ts', 'TS%'], ['pir', 'PIR'], ['mpg', 'Minutes'], ['age', 'Age'], ['rating', 'Staff rating'], ['name', 'Name']])),
        el('div', { class: 'sc-bulk' }, count, S.sel.size ? el('span', {}, `${S.sel.size} selected`) : null)),
      body);
    paintList();
  }
  function table(L) {
    const tbody = el('tbody');
    put(tbody, ...L.slice(0, S.limit * 3).map((p) => el('tr', { class: S.open === p.id ? 'on' : null },
      COLS.map(([k, , kind]) => {
        if (k === 'name') return el('td', { class: 'nm' }, el('button', { type: 'button', class: 'link', onclick: () => openPlayer(p.id) }, p.name));
        if (k === 'team') return el('td', {}, p.crest ? el('img', { class: 'crest', src: p.crest, alt: '', width: '16', height: '16', loading: 'lazy' }) : null, ' ', p.team || '–');
        if (k === 'rating') return el('td', { class: 'num stars' }, p.rec?.rating ? '★'.repeat(p.rec.rating) : '');
        if (k === 'status') return el('td', {}, p.rec?.status ? el('span', { class: 'sc-st st-' + p.rec.status.toLowerCase() }, p.rec.status) : '');
        const v = val(p, k); return el('td', { class: kind === 't' ? null : 'num' }, kind === 't' ? (v || '–') : kind === 'i' ? (v == null ? '–' : String(Math.round(v))) : f1(v));
      }))));
    const head = el('tr', {}, COLS.map(([k, l, kind]) => el('th', { scope: 'col', class: kind === 't' ? null : 'num' }, el('button', { type: 'button', onclick: () => { if (S.sort === k) S.dir = -S.dir; else { S.sort = k; S.dir = kind === 't' ? 1 : -1; } renderMain(); } }, l))));
    return el('div', { class: 'card' }, el('div', { class: 'scroll sc-scroll' }, el('table', { class: 'sc-table' }, el('thead', {}, head), tbody)));
  }
  // Pipeline board: drag a card to another column to change its status
  function board(L) {
    const pool = S.view === 'all' ? L.filter((p) => p.rec?.status) : L;
    const loose = allPlayers().filter((p) => isScouted(p) && !p.rec?.status && (S.view !== 'folder' || L.includes(p)));
    const looseCol = el('section', { class: 'sc-col loose', ondragover: (e) => e.preventDefault(), ondrop: (e) => { e.preventDefault(); const id = e.dataTransfer.getData('text/plain'); const rec = recOf(id); if (rec) { rec.status = ''; rec.updatedAt = now(); markDirty(); render(); } } },
      el('h3', {}, el('span', {}, 'Scouted, no status'), el('span', { class: 'n' }, String(loose.length))),
      loose.slice(0, 60).map((p) => el('div', { class: 'sc-bc', draggable: 'true', ondragstart: (e) => e.dataTransfer.setData('text/plain', p.id), onclick: () => openPlayer(p.id) }, avatar(p, 'sm'), el('div', {}, el('strong', {}, p.name), el('span', {}, [p.team, p.pos].filter(Boolean).join(' · '))), el('span', { class: 'sc-mv' }, el('button', { type: 'button', 'aria-label': 'Move to Watch', onclick: (e) => { e.stopPropagation(); touchRec(p.id).status = 'Watch'; render(); } }, '›')))),
      !loose.length ? el('p', { class: 'muted small' }, 'Players you rate, note or put in a folder appear here.') : null);
    return el('div', { class: 'sc-board' }, looseCol, STATUSES.filter(Boolean).map((st) => {
      const col = pool.filter((p) => p.rec?.status === st);
      return el('section', { class: 'sc-col', ondragover: (e) => { e.preventDefault(); e.currentTarget.classList.add('over'); }, ondragleave: (e) => e.currentTarget.classList.remove('over'),
        ondrop: (e) => { e.preventDefault(); const id = e.dataTransfer.getData('text/plain'); const p = allPlayers().find((x) => x.id === id); if (!p) return; touchRec(id, p.official ? null : { src: 'M' }).status = st; render(); } },
        el('h3', {}, el('span', { class: 'sc-st st-' + st.toLowerCase() }, st), el('span', { class: 'n' }, String(col.length))),
        col.map((p) => { const SL = STATUSES.filter(Boolean), i = SL.indexOf(st), mv = (d) => (e) => { e.stopPropagation(); const n = SL[i + d]; if (!n) return; touchRec(p.id).status = n; render(); };
          return el('div', { class: 'sc-bc', draggable: 'true', ondragstart: (e) => e.dataTransfer.setData('text/plain', p.id), onclick: () => openPlayer(p.id) }, avatar(p, 'sm'), el('div', {}, el('strong', {}, p.name), el('span', {}, [p.team, p.pos].filter(Boolean).join(' · ')), p.rec?.rating ? el('span', { class: 'stars' }, ' ' + '★'.repeat(p.rec.rating)) : null),
            el('span', { class: 'sc-mv' }, i > 0 ? el('button', { type: 'button', 'aria-label': 'Move back', onclick: mv(-1) }, '‹') : null, i < SL.length - 1 ? el('button', { type: 'button', 'aria-label': 'Move forward', onclick: mv(1) }, '›') : null)); }),
        !col.length ? el('p', { class: 'muted small' }, 'Drag players here') : null);
    }), el('p', { class: 'muted small sc-boardnote' }, 'Drag a card between columns to move a player along the pipeline. On a phone, change the status in his profile.'));
  }
  function compare() {
    const L = allPlayers().filter((p) => S.cmp.has(p.id)).slice(0, 4);
    if (L.length < 2) return el('div', { class: 'sc-empty' }, el('p', {}, 'Tick “Compare” on two to four player cards, then come back here.'));
    const rows = [['ppg', 'Points'], ['rpg', 'Rebounds'], ['apg', 'Assists'], ['spg', 'Steals'], ['bpg', 'Blocks'], ['tpg', 'Turnovers', true], ['p2', '2P%'], ['p3', '3P%'], ['p3a', '3PA'], ['ft', 'FT%'], ['ts', 'TS%'], ['usg', 'Usage %'], ['pir', 'PIR'], ['mpg', 'Minutes']];
    return el('div', { class: 'sc-cmp card' },
      el('div', { class: 'sc-cmp-h', style: `--n:${L.length}` }, el('div', {}), L.map((p) => el('div', { class: 'sc-cmp-p', onclick: () => openPlayer(p.id) }, avatar(p, 'lg'), el('strong', {}, p.name), el('span', {}, [p.team, p.league].filter(Boolean).join(' · ')), el('span', { class: 'meta' }, [p.pos, p.age ? p.age + ' y' : null, p.height ? p.height + ' cm' : null].filter(Boolean).join(' · ')), el('button', { type: 'button', class: 'link small', onclick: (e) => { e.stopPropagation(); S.cmp.delete(p.id); renderMain(); } }, 'remove')))),
      rows.map(([k, l, low]) => { const v = L.map((p) => num(p.stats?.[k])), ok = v.filter((x) => x != null), mx = ok.length ? Math.max(...ok) : 0, best = ok.length ? (low ? Math.min(...ok) : mx) : null;
        return el('div', { class: 'sc-cmp-r', style: `--n:${L.length}` }, el('span', { class: 'l' }, l), v.map((x) => el('div', { class: 'c' + (x != null && x === best && ok.length > 1 ? ' best' : '') }, el('b', {}, f1(x)), el('i', { style: `width:${x == null || !mx ? 0 : Math.max(4, 100 * x / mx)}%` })))); }),
      el('div', { class: 'sc-cmp-r sk', style: `--n:${L.length}` }, el('span', { class: 'l' }, 'Staff grades'), L.map((p) => el('div', { class: 'c' }, radar(p.rec?.skills, 170)))));
  }

  // ---------- player profile ----------
  function renderDrawer() {
    const p = allPlayers().find((x) => x.id === S.open);
    if (!p) { drawer.hidden = true; return; }
    drawer.hidden = false; document.body.classList.add('sc-noscroll');
    const r = p.rec, s = p.stats || {}, a = AUTO.get(p.id);
    const fileIn = el('input', { type: 'file', accept: 'image/*', hidden: true, onchange: (e) => setPhoto(p, e.target.files[0]) });
    const ph = el('button', { type: 'button', class: 'sc-ph', title: 'Add or change the photo', onclick: () => fileIn.click(), ondragover: (e) => e.preventDefault(), ondrop: (e) => { e.preventDefault(); setPhoto(p, e.dataTransfer.files[0]); } }, avatar(p, 'xl'), el('span', { class: 'sc-ph-t' }, r?.photo ? 'Change photo' : '＋ Photo'));
    const statusSel = el('select', { 'aria-label': 'Status', onchange: (e) => { touchRec(p.id, p.official ? null : { src: 'M' }).status = e.target.value; render(); } }, STATUSES.map((x) => el('option', { value: x, selected: (r?.status || '') === x ? true : null }, x || '— pipeline status —')));
    const stars = el('div', { class: 'sc-stars', role: 'group', 'aria-label': 'Rating' }, [1, 2, 3, 4, 5].map((n) => el('button', { type: 'button', 'aria-label': n + ' stars', class: (r?.rating || 0) >= n ? 'on' : null, onclick: () => { const rec = touchRec(p.id); rec.rating = rec.rating === n ? 0 : n; render(); } }, '★')));
    const tab = (k, l) => el('button', { type: 'button', role: 'tab', 'aria-selected': String(S.tab === k), onclick: () => { S.tab = k; renderDrawer(); } }, l);
    const nNotes = (r?.notes || []).filter((n) => !n.deleted).length;
    put(drawer,
      el('header', { class: 'sc-hero', style: `--h:${hue(p.name)}` }, fileIn, ph,
        el('div', { class: 'sc-hero-t' }, el('div', { class: 'kick' }, p.official ? `${p.league} · official stats` : 'Added by the staff'), el('h2', {}, p.name),
          el('p', {}, [p.team, p.pos, p.age ? p.age + ' years' : null, p.height ? p.height + ' cm' : null, r?.weight ? r.weight + ' kg' : null, p.nat || r?.nat].filter(Boolean).join(' · ')),
          el('div', { class: 'sc-row' }, statusSel, stars)),
        el('div', { class: 'sc-hero-a' }, el('button', { type: 'button', class: 'sc-x', 'aria-label': 'Close', onclick: closeDrawer }, '×'),
          el('button', { type: 'button', class: 'btn ghost small', onclick: () => printProfile(p) }, 'Print / PDF'),
          el('button', { type: 'button', class: 'btn ghost small', onclick: () => openAdd(p) }, p.official ? 'Add details' : 'Edit'))),
      el('nav', { class: 'sc-tabs', role: 'tablist' }, tab('overview', 'Overview'), tab('report', 'Scouting report'), tab('stats', 'Stats'), tab('notes', `Notes${nNotes ? ' (' + nNotes + ')' : ''}`)),
      el('div', { class: 'sc-tabp' }, S.tab === 'overview' ? overview(p, s, a, r) : S.tab === 'report' ? report(p, r) : S.tab === 'stats' ? statsTab(p, s, r) : notesTab(p, r)));
  }
  const tile = (l, v, sub) => el('div', { class: 'sc-tile' }, el('b', {}, v), el('span', {}, l), sub ? el('small', {}, sub) : null);
  function overview(p, s, a, r) {
    return [
      el('div', { class: 'sc-tiles' }, tile('Points', f1(s.ppg)), tile('Rebounds', f1(s.rpg)), tile('Assists', f1(s.apg)), tile('3P%', f1(s.p3), s.p3a != null ? f1(s.p3a) + ' att.' : null), tile('TS%', f1(s.ts)), tile('Minutes', f1(s.mpg), s.gp != null ? s.gp + ' games' : null)),
      a?.tags?.length ? el('div', { class: 'sc-chips big' }, a.tags.map((t) => el('span', { class: 'sc-tag dark' }, t))) : null,
      el('div', { class: 'sc-two' },
        el('div', {}, el('h3', {}, 'Staff grades'), radar(r?.skills), el('button', { type: 'button', class: 'link small', onclick: () => { S.tab = 'report'; renderDrawer(); } }, r?.skills ? 'Change the grades →' : 'Grade him →')),
        el('div', {}, el('h3', {}, 'At a glance'),
          r?.report?.role ? el('p', {}, el('strong', {}, 'Projection: '), r.report.role) : null,
          a?.s?.length ? el('div', {}, el('h4', { class: 'pos' }, 'Best at (vs his position)'), el('ul', {}, a.s.map(([l, v]) => el('li', {}, `${l}: ${v}`)))) : null,
          a?.w?.length ? el('div', {}, el('h4', { class: 'neg' }, 'Worst at'), el('ul', {}, a.w.map(([l, v]) => el('li', {}, `${l}: ${v}`)))) : null,
          r?.contract || r?.agent ? el('p', { class: 'small' }, [r.contract ? 'Contract: ' + r.contract : null, r.agent ? 'Agent: ' + r.agent : null, r.passport ? 'Passport: ' + r.passport : null].filter(Boolean).join(' · ')) : null,
          !a?.s?.length && !a?.w?.length && !r?.report?.role && !r?.contract && !r?.agent ? el('p', { class: 'muted small' }, 'Write a scouting report (projection, contract, agent) to fill this card.') : null)),
      a?.nt?.length ? el('div', { class: 'sc-media' }, el('h3', {}, 'Scouting notes (HTA LAB)'), el('ul', {}, a.nt.map((b) => el('li', {}, b)))) : null,
      a?.notes?.length ? el('div', { class: 'sc-media' }, el('h3', {}, 'How to guard him (from his numbers)'), el('ul', {}, a.notes.map((b) => el('li', {}, b)))) : null,
      p.href ? el('p', {}, el('a', { href: p.href }, 'Full HTA LAB player page →')) : null,
      el('h3', {}, 'Folders'),
      el('div', { class: 'sc-chips' }, folders().length ? folders().map((f) => el('label', { class: 'chip-check' }, el('input', { type: 'checkbox', checked: f.ids.includes(p.id), onchange: (e) => { if (e.target.checked) addToFolder(f.id, [p.id]); else { f.ids = f.ids.filter((x) => x !== p.id); f.updatedAt = now(); markDirty(); } if (!recOf(p.id) && p.official) touchRec(p.id); render(); } }), ' ', f.name)) : el('span', { class: 'muted small' }, 'Create a folder on the left first.'))];
  }
  function report(p, r) {
    const rep = r?.report || {};
    const area = (k, l, ph) => el('label', { class: 'sc-fi wide' }, el('span', {}, l), el('textarea', { rows: '3', placeholder: ph, value: rep[k] || '', onchange: (e) => { const rec = touchRec(p.id, p.official ? null : { src: 'M' }); rec.report = { ...(rec.report || {}), [k]: e.target.value.trim() }; } }));
    const sk = r?.skills || {};
    const radarBox = el('div', {}, radar(sk));
    return [
      el('h3', {}, 'Grades (1 = weak, 5 = elite)'),
      el('div', { class: 'sc-two' }, el('div', { class: 'sc-sliders' }, SKILLS.map(([k, l]) => el('label', {}, el('span', {}, l), el('input', { type: 'range', min: '0', max: '5', step: '1', value: sk[k] || 0, oninput: (e) => { const rec = touchRec(p.id, p.official ? null : { src: 'M' }); rec.skills = { ...(rec.skills || {}), [k]: +e.target.value }; e.target.nextSibling.textContent = e.target.value === '0' ? '–' : e.target.value; put(radarBox, radar(rec.skills)); } }), el('b', {}, sk[k] ? String(sk[k]) : '–')))), radarBox),
      el('div', { class: 'sc-grid' },
        el('label', { class: 'sc-fi wide' }, el('span', {}, 'Projection / role for us'), el('select', { onchange: (e) => { const rec = touchRec(p.id, p.official ? null : { src: 'M' }); rec.report = { ...(rec.report || {}), role: e.target.value }; render(); } }, ['', 'EuroLeague star', 'EuroLeague starter', 'EuroLeague rotation', 'Winner League starter', 'Development / future', 'Not for us'].map((x) => el('option', { value: x, selected: (rep.role || '') === x ? true : null }, x || '— choose —')))),
        area('strengths', 'Strengths', 'What he does well…'), area('weaknesses', 'Weaknesses', 'What to worry about…'), area('fit', 'Fit with Hapoel', 'How he would fit our system and roster…'), area('summary', 'Summary / recommendation', 'One paragraph for the head coach…')),
      el('p', { class: 'muted small' }, 'Saved automatically for the whole staff, encrypted with the team password.')];
  }
  function statsTab(p, s, r) {
    const seasons = r?.seasons || [];
    const H = ['Season', 'Team / league', 'GP', 'MIN', 'PTS', 'REB', 'AST', '3P%', 'FT%', 'PIR'];
    const row = (x) => el('tr', {}, el('td', {}, x.season || '–'), el('td', {}, [x.team, x.league].filter(Boolean).join(' · ') || '–'), ...['gp', 'mpg', 'ppg', 'rpg', 'apg', 'p3', 'ft', 'pir'].map((k) => el('td', { class: 'num' }, k === 'gp' ? (x[k] ?? '–') : f1(x[k]))));
    const cur = p.official ? [{ season: s.season || '2026–27', team: p.team, league: '', ...s }] : (Object.values(s).some((v) => v != null && v !== '') ? [{ season: s.season || 'Current', team: p.team, league: p.league, ...s }] : []);
    return [
      el('div', { class: 'scroll' }, el('table', { class: 'rtab sc-seasons' }, el('thead', {}, el('tr', {}, H.map((h, i) => el('th', { class: i > 1 ? 'num' : null }, h)))), el('tbody', {}, [...cur, ...seasons].map(row)))),
      !cur.length && !seasons.length ? el('p', { class: 'muted' }, 'No stats yet.') : null,
      el('div', { class: 'row-btns' }, el('button', { type: 'button', class: 'btn ghost', onclick: () => openSeason(p) }, '＋ Add a season'), seasons.length ? el('button', { type: 'button', class: 'btn ghost', onclick: () => { if (!confirm('Remove the last added season?')) return; const rec = touchRec(p.id); rec.seasons = rec.seasons.slice(0, -1); render(); } }, 'Remove last season') : null),
      p.official ? el('h3', {}, 'All official numbers (per game)') : null,
      p.official ? el('div', { class: 'sc-stats' }, [['GP', s.gp ?? '–'], ['MIN', f1(s.mpg)], ['PTS', f1(s.ppg)], ['REB', f1(s.rpg)], ['OREB', f1(s.orpg)], ['DREB', f1(s.drpg)], ['AST', f1(s.apg)], ['STL', f1(s.spg)], ['BLK', f1(s.bpg)], ['TOV', f1(s.tpg)], ['2P%', f1(s.p2)], ['3P%', f1(s.p3)], ['3PA', f1(s.p3a)], ['FT%', f1(s.ft)], ['TS%', f1(s.ts)], ['USG%', f1(s.usg)], ['PIR', f1(s.pir)]].map(([l, v]) => el('div', { class: 'sc-s' }, el('span', {}, l), el('b', {}, v)))) : null];
  }
  function notesTab(p, r) {
    const noteBox = el('textarea', { rows: '4', placeholder: 'Write a scouting note… (game watched, strengths, weaknesses, contract, agent, video timestamps)' });
    const tagIn = el('input', { type: 'text', placeholder: 'Add a tag and press Enter (e.g. shooter, EU passport)', onkeydown: (e) => { if (e.key !== 'Enter') return; e.preventDefault(); const t = e.target.value.trim(); if (!t) return; const rec = touchRec(p.id); rec.tags = [...new Set([...(rec.tags || []), t])]; render(); } });
    const linkIn = el('input', { type: 'url', placeholder: 'Paste a video or profile link and press Enter', onkeydown: (e) => { if (e.key !== 'Enter') return; e.preventDefault(); const u = safeUrl(e.target.value.trim()); if (!u) { alert('Please paste a full link starting with https://'); return; } const rec = touchRec(p.id); rec.links = [...(rec.links || []), u]; render(); } });
    return [
      noteBox, el('button', { type: 'button', class: 'btn', onclick: () => { const t = noteBox.value.trim(); if (!t) return; const rec = touchRec(p.id, p.official ? null : { src: 'M' }); const n = { id: uid('N'), t: now(), by: getWho() || 'Staff', text: t }; rec.notes = [n, ...(rec.notes || [])]; render(); toInternal.push({ p, n }); } }, 'Add note'),
      el('ol', { class: 'sc-notes' }, (r?.notes || []).filter((n) => !n.deleted).map((n) => el('li', {}, el('div', { class: 'meta' }, el('span', { class: 'sc-av xs', style: `--h:${hue(n.by)}` }, el('span', {}, initials(n.by))), el('strong', {}, n.by || 'Staff'), ' · ', new Date(n.t).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }),
        el('button', { type: 'button', class: 'link small', onclick: () => { if (!confirm('Delete this note?')) return; n.deleted = true; touchRec(p.id); render(); } }, 'delete')), el('p', {}, n.text)))),
      el('h3', {}, 'Tags'), el('div', { class: 'sc-chips' }, (r?.tags || []).map((t) => el('span', { class: 'chip' }, t, el('button', { type: 'button', 'aria-label': 'Remove tag ' + t, onclick: () => { const rec = touchRec(p.id); rec.tags = rec.tags.filter((x) => x !== t); render(); } }, '×')))), tagIn,
      el('h3', {}, 'Video & links'), el('ul', { class: 'sc-links' }, (r?.links || []).map((u, i) => el('li', {}, el('a', { href: u, target: '_blank', rel: 'noopener noreferrer' }, u.replace(/^https?:\/\//, '').slice(0, 60)), el('button', { type: 'button', 'aria-label': 'Remove link', onclick: () => { const rec = touchRec(p.id); rec.links = rec.links.filter((_, j) => j !== i); render(); } }, '×')))), linkIn,
      !p.official ? el('button', { type: 'button', class: 'btn ghost danger sc-del', onclick: () => { if (!confirm(`Delete ${p.name} and all notes about him?`)) return; const rec = touchRec(p.id); rec.deleted = true; for (const f of folders()) f.ids = f.ids.filter((x) => x !== p.id); closeDrawer(); render(); } }, 'Delete this player') : null];
  }
  function printProfile(p) {
    const w = window.open('', '_blank'); if (!w) { alert('Allow pop-ups for this site to print.'); return; }
    const r = p.rec || {}, s = p.stats || {}, a = AUTO.get(p.id), d = w.document, esc2 = (t) => String(t ?? '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
    const sk = r.skills ? SKILLS.filter(([k]) => r.skills[k]).map(([k, l]) => `<tr><td>${l}</td><td>${'●'.repeat(r.skills[k])}${'○'.repeat(5 - r.skills[k])}</td></tr>`).join('') : '';
    const rp = r.report || {};
    photoOf(r).then((src) => {
      d.write(`<!doctype html><title>${esc2(p.name)} — HTA LAB scouting</title><style>body{font:12px/1.45 system-ui,sans-serif;color:#14161b;margin:0}@page{size:A4;margin:14mm}.top{display:flex;gap:16px;align-items:center;border-bottom:4px solid #d7182a;padding-bottom:10px}img{width:96px;height:96px;object-fit:cover;border-radius:12px}h1{margin:0;font-size:24px}.m{color:#555}.t{display:grid;grid-template-columns:repeat(6,1fr);gap:6px;margin:12px 0}.t div{background:#f3f4f7;border-radius:8px;padding:6px 8px}.t b{display:block;font-size:17px}h2{font-size:14px;margin:14px 0 4px;text-transform:uppercase;letter-spacing:.04em;color:#d7182a}table{border-collapse:collapse}td{padding:2px 10px 2px 0}.n{border-left:3px solid #ddd;padding-left:8px;margin:6px 0}</style>
<div class="top">${src ? `<img src="${src}">` : ''}<div><h1>${esc2(p.name)}</h1><div class="m">${esc2([p.team, p.league, p.pos, p.age ? p.age + ' years' : '', p.height ? p.height + ' cm' : '', p.nat].filter(Boolean).join(' · '))}</div><div>${r.status ? '<b>' + esc2(r.status) + '</b> ' : ''}${r.rating ? '★'.repeat(r.rating) : ''}${rp.role ? ' · ' + esc2(rp.role) : ''}</div></div></div>
<div class="t">${[['PTS', s.ppg], ['REB', s.rpg], ['AST', s.apg], ['3P%', s.p3], ['TS%', s.ts], ['MIN', s.mpg]].map(([l, v]) => `<div><b>${f1(v)}</b>${l}</div>`).join('')}</div>
${a?.tags?.length ? `<div><b>Characteristics:</b> ${esc2(a.tags.join(' · '))}</div>` : ''}
${sk ? `<h2>Staff grades</h2><table>${sk}</table>` : ''}
${['strengths', 'weaknesses', 'fit', 'summary'].filter((k) => rp[k]).map((k) => `<h2>${{ strengths: 'Strengths', weaknesses: 'Weaknesses', fit: 'Fit with Hapoel', summary: 'Summary' }[k]}</h2><p>${esc2(rp[k])}</p>`).join('')}
${a?.nt?.length ? `<h2>Scouting notes (HTA LAB)</h2><ul>${a.nt.map((b) => `<li>${esc2(b)}</li>`).join('')}</ul>` : ''}
${(r.notes || []).filter((n) => !n.deleted).length ? `<h2>Staff notes</h2>${r.notes.filter((n) => !n.deleted).map((n) => `<div class="n"><b>${esc2(n.by)}</b>, ${new Date(n.t).toLocaleDateString('en-GB')}: ${esc2(n.text)}</div>`).join('')}` : ''}
${r.contract || r.agent ? `<h2>Contract</h2><p>${esc2([r.contract ? 'Contract: ' + r.contract : '', r.agent ? 'Agent: ' + r.agent : '', r.buyout ? 'Buy-out: ' + r.buyout : '', r.passport ? 'Passport: ' + r.passport : ''].filter(Boolean).join(' · '))}</p>` : ''}
<p class="m" style="margin-top:18px">HTA LAB scouting · ${new Date().toLocaleDateString('en-GB')} · confidential</p>`);
      d.close(); w.setTimeout(() => w.print(), 400);
    });
  }

  // ---------- add / edit player ----------
  const FIELDS = [['name', 'Full name *'], ['team', 'Team'], ['league', 'League'], ['nat', 'Nationality'], ['passport', 'Passports (e.g. USA, BUL)'], ['pos', 'Position (PG, SG, SF, PF, C)'], ['born', 'Birth date (YYYY-MM-DD)'], ['height', 'Height (cm)'], ['weight', 'Weight (kg)'], ['hand', 'Shooting hand'], ['contract', 'Contract until'], ['buyout', 'Buy-out / clause'], ['agent', 'Agent']];
  const SFIELDS = [['season', 'Season'], ['gp', 'GP'], ['mpg', 'MIN'], ['ppg', 'PTS'], ['rpg', 'REB'], ['apg', 'AST'], ['spg', 'STL'], ['bpg', 'BLK'], ['tpg', 'TOV'], ['p2', '2P%'], ['p3', '3P%'], ['p3a', '3PA'], ['ft', 'FT%'], ['ts', 'TS%'], ['usg', 'USG%'], ['pir', 'PIR']];
  const ageFrom = (b) => { const d = Date.parse(b); if (!Number.isFinite(d)) return null; const n = new Date(), x = new Date(d); let a = n.getFullYear() - x.getFullYear(); if (n < new Date(n.getFullYear(), x.getMonth(), x.getDate())) a--; return a; };
  function openModal(...kids) { modal.hidden = false; put(modal, el('div', { class: 'sc-mbox card' }, el('button', { type: 'button', class: 'sc-x', 'aria-label': 'Close', onclick: () => { modal.hidden = true; } }, '×'), kids)); }
  function openAdd(p) {
    const r = p ? recOf(p.id) : null, official = !!p?.official;
    const inputs = {}; let photoFile = null;
    const field = ([k, l], v, small) => { inputs[k] = el('input', { type: 'text', value: v ?? '', id: 'sc-' + k }); return el('div', { class: small ? 'sc-fi sm' : 'sc-fi' }, el('label', { for: 'sc-' + k }, l), inputs[k]); };
    const msg = el('p', { class: 'form-msg', role: 'alert' });
    const prev = el('div', { class: 'sc-av xl', style: `--h:${hue(p?.name || 'new')}` }, el('span', {}, p ? initials(p.name) : '＋'));
    if (r?.photo) photoOf(r).then((src) => { if (src) put(prev, el('img', { src, alt: '' })); });
    const fileIn = el('input', { type: 'file', accept: 'image/*', id: 'sc-photo', onchange: async (e) => { photoFile = e.target.files[0]; if (photoFile) put(prev, el('img', { src: await resizeImage(photoFile, 320), alt: '' })); } });
    const fieldsShown = official ? FIELDS.filter(([k]) => !['name', 'team', 'league', 'nat', 'pos', 'height'].includes(k)) : FIELDS;
    openModal(el('h2', {}, p ? (official ? 'Details for ' : 'Edit ') + p.name : 'Add a player'), el('p', { class: 'muted small' }, official ? 'His official stats come from the league. Add what only the staff knows.' : 'Any player in the world. Leave blank what you don’t know — you can add more later.'),
      el('div', { class: 'sc-addtop' }, el('label', { for: 'sc-photo', class: 'sc-ph' }, prev, el('span', { class: 'sc-ph-t' }, 'Photo')), fileIn, el('p', { class: 'muted small' }, 'Photo from your phone or computer. It is shrunk and encrypted on this device before it is saved.')),
      el('div', { class: 'sc-grid' }, fieldsShown.map((f) => field(f, r?.[f[0]] ?? (f[0] === 'name' ? p?.name : null)))),
      official ? null : el('h3', {}, 'Current season (per game)'), official ? null : el('div', { class: 'sc-grid sm' }, SFIELDS.map((f) => field(f, r?.stats?.[f[0]], true))), msg,
      el('button', { type: 'button', class: 'btn', onclick: async () => {
        const name = official ? p.name : inputs.name.value.trim(); if (!name) { msg.textContent = 'The name is required.'; return; }
        const id = p ? p.id : uid('M:');
        const rec = touchRec(id, official ? null : { src: 'M' });
        for (const [k] of fieldsShown) rec[k] = inputs[k].value.trim();
        if (!official) { rec.stats = Object.fromEntries(SFIELDS.map(([k]) => [k, k === 'season' ? inputs[k].value.trim() : num(inputs[k].value)])); const ag = ageFrom(rec.born); if (ag != null) rec.age = String(ag); }
        if (!p && S.view === 'folder' && S.folder) addToFolder(S.folder, [id]);
        modal.hidden = true;
        if (photoFile) await setPhoto({ id, official, name, rec }, photoFile);
        S.open = id; S.tab = 'overview'; render();
      } }, p ? 'Save' : 'Add player'));
    (official ? fileIn : inputs.name).focus?.();
  }
  function openSeason(p) {
    const inputs = {};
    const field = ([k, l]) => { inputs[k] = el('input', { type: 'text', id: 'ss-' + k }); return el('div', { class: 'sc-fi sm' }, el('label', { for: 'ss-' + k }, l), inputs[k]); };
    const F = [['season', 'Season'], ['team', 'Team'], ['league', 'League'], ...SFIELDS.filter(([k]) => k !== 'season')];
    openModal(el('h2', {}, 'Add a season — ' + p.name), el('p', { class: 'muted small' }, 'Per game. For example a past season, the national team or a summer league.'), el('div', { class: 'sc-grid sm' }, F.map(field)),
      el('button', { type: 'button', class: 'btn', onclick: () => { const x = Object.fromEntries(F.map(([k]) => [k, ['season', 'team', 'league'].includes(k) ? inputs[k].value.trim() : num(inputs[k].value)])); if (!x.season) { alert('Write the season (e.g. 2025–26).'); return; } const rec = touchRec(p.id, p.official ? null : { src: 'M' }); rec.seasons = [...(rec.seasons || []), x]; modal.hidden = true; S.tab = 'stats'; render(); } }, 'Add season'));
    inputs.season.focus();
  }

  // ---------- import CSV / Excel ----------
  const SYN = {
    name: ['player', 'name', 'player name', 'full name', 'giocatore', 'jugador'], team: ['team', 'club', 'squadra', 'equipo'], league: ['league', 'competition', 'comp', 'lega', 'liga'],
    nat: ['nationality', 'nat', 'country', 'nazionalità'], pos: ['position', 'pos', 'role', 'ruolo'], age: ['age', 'età', 'edad'], height: ['height', 'ht', 'h', 'altezza', 'height (cm)'],
    season: ['season', 'year', 'stagione'], gp: ['gp', 'g', 'games', 'games played', 'pg', 'partite'], mpg: ['min', 'mpg', 'minutes', 'mins', 'min/g'], ppg: ['pts', 'ppg', 'points', 'punti'],
    rpg: ['reb', 'rpg', 'rebounds', 'tot reb', 'tr', 'rimbalzi'], apg: ['ast', 'apg', 'assists', 'as'], spg: ['stl', 'spg', 'steals', 'st'], bpg: ['blk', 'bpg', 'blocks', 'bs'],
    tpg: ['tov', 'to', 'turnovers', 'tpg'], p2: ['2p%', '2pt%', '2fg%', 'fg2%', '2p %'], p3: ['3p%', '3pt%', '3fg%', 'fg3%', '3p %'], p3a: ['3pa', '3pta', '3fga', '3p att'], ft: ['ft%', 'ft %', 'tl%'],
    ts: ['ts%', 'ts', 'true shooting'], usg: ['usg%', 'usg', 'usage'], pir: ['pir', 'val', 'eff', 'efficiency', 'index', 'valutazione']
  };
  const norm = (h) => String(h || '').toLowerCase().replace(/[_\-.]+/g, ' ').replace(/\s+/g, ' ').trim();
  function guessMap(headers) {
    const map = {};
    for (const [k, list] of Object.entries(SYN)) { const i = headers.findIndex((h) => list.includes(norm(h))); if (i >= 0) map[k] = i; }
    if (map.name == null) { const i = headers.findIndex((h) => /name|player/.test(norm(h))); if (i >= 0) map.name = i; }
    return map;
  }
  function parseCsv(text) {
    const first = text.split(/\r?\n/)[0] || '';
    const d = [';', '\t', ','].sort((a, b) => first.split(b).length - first.split(a).length)[0];
    const rows = []; let row = [], cell = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
      else if (c === '"') q = true; else if (c === d) { row.push(cell); cell = ''; } else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; } else cell += c;
    }
    if (cell || row.length) { row.push(cell); rows.push(row); }
    return rows.filter((r) => r.some((c) => String(c).trim() !== ''));
  }
  /** Minimal .xlsx reader (first sheet) using the browser's built-in decompression. */
  async function parseXlsx(buf) {
    const u8 = new Uint8Array(buf), dv = new DataView(buf);
    let eocd = -1; for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    if (eocd < 0) throw new Error('not an Excel (.xlsx) file');
    const n = dv.getUint16(eocd + 10, true); let p = dv.getUint32(eocd + 16, true); const files = {};
    for (let i = 0; i < n; i++) {
      const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true), nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), off = dv.getUint32(p + 42, true);
      files[dec.decode(u8.subarray(p + 46, p + 46 + nl))] = { method, csize, off }; p += 46 + nl + xl + cl;
    }
    const read = async (name) => {
      const f = files[name]; if (!f) return null;
      const start = f.off + 30 + dv.getUint16(f.off + 26, true) + dv.getUint16(f.off + 28, true), data = u8.subarray(start, start + f.csize);
      if (f.method === 0) return dec.decode(data);
      const ds = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      return dec.decode(await new Response(ds).arrayBuffer());
    };
    const sheetName = Object.keys(files).filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/.test(k)).sort((a, b) => parseInt(a.match(/\d+/)) - parseInt(b.match(/\d+/)))[0];
    if (!sheetName) throw new Error('no sheet found in this Excel file');
    const xml = (t) => new DOMParser().parseFromString(t, 'application/xml');
    const ssText = await read('xl/sharedStrings.xml');
    const shared = ssText ? [...xml(ssText).getElementsByTagName('si')].map((si) => [...si.getElementsByTagName('t')].map((t) => t.textContent).join('')) : [];
    const sheet = xml(await read(sheetName));
    const col = (ref) => { let c = 0; for (const ch of ref.replace(/\d+/g, '')) c = c * 26 + (ch.charCodeAt(0) - 64); return c - 1; };
    const rows = [];
    for (const r of sheet.getElementsByTagName('row')) {
      const row = [];
      for (const c of r.getElementsByTagName('c')) {
        const t = c.getAttribute('t'), v = c.getElementsByTagName('v')[0]?.textContent ?? '';
        row[col(c.getAttribute('r') || 'A1')] = t === 's' ? shared[+v] ?? '' : t === 'inlineStr' ? [...c.getElementsByTagName('t')].map((x) => x.textContent).join('') : v;
      }
      rows.push(Array.from(row, (x) => x ?? ''));
    }
    return rows.filter((r) => r.some((c) => String(c).trim() !== ''));
  }
  function openImport() {
    const file = el('input', { type: 'file', accept: '.csv,.tsv,.txt,.xlsx', id: 'sc-file' });
    const area = el('div');
    const msg = el('p', { class: 'form-msg', role: 'alert' });
    file.addEventListener('change', async () => {
      msg.textContent = ''; put(area, );
      const f = file.files[0]; if (!f) return;
      let rows;
      try { rows = /\.xlsx$/i.test(f.name) ? await parseXlsx(await f.arrayBuffer()) : parseCsv(await f.text()); }
      catch (err) { msg.textContent = 'Could not read this file: ' + err.message + '. Save it as CSV (File → Save as → CSV) and try again.'; return; }
      if (rows.length < 2) { msg.textContent = 'No rows found in this file.'; return; }
      // header row = first row with a name-like column
      let hi = rows.findIndex((r) => guessMap(r).name != null); if (hi < 0) hi = 0;
      const headers = rows[hi].map(String), data = rows.slice(hi + 1);
      const map = guessMap(headers);
      const keys = [...FIELDS, ...SFIELDS].map(([k, l]) => [k, l.replace(' *', '')]);
      const selects = Object.fromEntries(keys.map(([k]) => [k, el('select', { 'aria-label': k }, el('option', { value: '' }, '— not in file —'), headers.map((h, i) => el('option', { value: String(i), selected: map[k] === i ? true : null }, h || `Column ${i + 1}`)))]));
      const target = el('select', { 'aria-label': 'Folder' }, el('option', { value: '' }, 'No folder'), el('option', { value: '__new' }, 'New folder named after the file'), folders().map((x) => el('option', { value: x.id, selected: S.folder === x.id ? true : null }, x.name)));
      const leagueDefault = el('input', { type: 'text', placeholder: 'e.g. Lega Basket Serie A', 'aria-label': 'League for all rows' });
      const seasonDefault = el('input', { type: 'text', placeholder: 'e.g. 2026-27', 'aria-label': 'Season for all rows' });
      put(area, 
        el('p', {}, el('strong', {}, `${data.length} rows found.`), ' Check which column is which (we guessed from the headers):'),
        el('div', { class: 'sc-map' }, keys.map(([k, l]) => el('label', {}, l, selects[k]))),
        el('div', { class: 'sc-grid' }, el('div', { class: 'sc-fi' }, el('label', {}, 'League for rows without one'), leagueDefault), el('div', { class: 'sc-fi' }, el('label', {}, 'Season for rows without one'), seasonDefault), el('div', { class: 'sc-fi' }, el('label', {}, 'Put the players in'), target)),
        el('p', { class: 'muted small' }, 'Percentages can be 45.2, 45.2% or 0.452. Players already in the database with the same name and team are updated, not duplicated. Imported data is encrypted and visible only to the staff.'),
        el('button', { type: 'button', class: 'btn', onclick: () => {
          const m = Object.fromEntries(keys.map(([k]) => [k, selects[k].value === '' ? null : +selects[k].value]));
          if (m.name == null) { msg.textContent = 'Choose which column has the player names.'; return; }
          let fid = target.value;
          if (fid === '__new') { fid = uid('F'); DB.folders[fid] = { id: fid, name: f.name.replace(/\.[^.]+$/, ''), color: '#2f6fdb', ids: [], updatedAt: now() }; }
          const existing = new Map(Object.values(DB.players).filter((r) => !r.deleted && !POOL_BY.has(r.id)).map((r) => [(r.name + '|' + (r.team || '')).toLowerCase(), r.id]));
          const ids = []; let added = 0, updated = 0;
          for (const row of data) {
            const get = (k) => (m[k] == null ? '' : String(row[m[k]] ?? '').trim());
            const name = get('name'); if (!name) continue;
            const team = get('team');
            const key = (name + '|' + team).toLowerCase();
            const id = existing.get(key) || uid('M:');
            const rec = touchRec(id, { src: 'I' });
            existing.has(key) ? updated++ : added++; existing.set(key, id);
            rec.name = name; rec.team = team; rec.league = get('league') || leagueDefault.value.trim() || rec.league || ''; rec.nat = get('nat') || rec.nat || ''; rec.pos = get('pos') || rec.pos || ''; rec.age = get('age') || rec.age || ''; rec.height = get('height') || rec.height || '';
            const st = {};
            for (const [k] of SFIELDS) { if (k === 'season') { st.season = get('season') || seasonDefault.value.trim(); continue; } let v = num(get(k)); if (v != null && ['p2', 'p3', 'ft', 'ts', 'usg'].includes(k) && v > 0 && v <= 1) v = Math.round(v * 1000) / 10; st[k] = v; }
            rec.stats = st; ids.push(id);
          }
          if (fid) addToFolder(fid, ids);
          modal.hidden = true; S.view = fid ? 'folder' : 'manual'; S.folder = fid || null; render();
          alert(`Imported: ${added} new players, ${updated} updated.` + (getToken() ? ' Saving for the staff…' : ' Connect this device to save it for the staff.'));
        } }, 'Import players'));
    });
    openModal(el('h2', {}, 'Import players from CSV or Excel'), el('p', { class: 'muted' }, 'Use exports from TeamKeys or any tool your club subscribes to. One row per player. The file is read on this device and stored encrypted — never public.'),
      el('label', { for: 'sc-file' }, 'Choose a .csv or .xlsx file'), file, msg, area);
  }

  // ---------- export / print ----------
  function exportCsv(list, name) {
    const head = ['Name', 'League', 'Team', 'Position', 'Age', 'Height', 'Nationality', 'GP', 'MIN', 'PTS', 'REB', 'AST', 'STL', 'BLK', 'TOV', '2P%', '3P%', '3PA', 'FT%', 'TS%', 'PIR', 'Rating', 'Status', 'Tags', 'Latest note'];
    const q = (v) => { const s = v == null ? '' : String(v); return /[",\n;]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    const r1 = (v) => (v == null || !Number.isFinite(+v) ? '' : (+v).toFixed(1));
    const lines = [head.join(',')].concat(list.map((p) => { const s = p.stats || {}, r = p.rec || {}; return [p.name, p.league, p.team, p.pos, p.age, p.height, p.nat, s.gp, r1(s.mpg), r1(s.ppg), r1(s.rpg), r1(s.apg), r1(s.spg), r1(s.bpg), r1(s.tpg), r1(s.p2), r1(s.p3), r1(s.p3a), r1(s.ft), r1(s.ts), r1(s.pir), r.rating || '', r.status || '', (r.tags || []).join(' / '), (r.notes || []).filter((n) => !n.deleted)[0]?.text || ''].map(q).join(','); }));
    const a = el('a', { href: URL.createObjectURL(new Blob(['﻿' + lines.join('\n')], { type: 'text/csv' })), download: (name || 'scouting').replace(/[^\w\- ]+/g, '') + '.csv' });
    document.body.append(a); a.click(); a.remove();
  }
  function printFolder(list, f) {
    const w = window.open('', '_blank');
    if (!w) { alert('Allow pop-ups for this site to print the folder.'); return; }
    const d = w.document;
    d.title = f.name + ' — HTA LAB scouting';
    const st = d.createElement('style'); st.textContent = 'body{font:12px/1.4 system-ui,sans-serif;margin:16mm;color:#14161b}h1{font-size:22px;margin:0 0 4px;border-bottom:3px solid #d7182a;padding-bottom:6px}.p{break-inside:avoid;border-bottom:1px solid #ddd;padding:10px 0}.p h2{font-size:15px;margin:0}.m{color:#666}.s{margin:4px 0;font-variant-numeric:tabular-nums}.n{margin:4px 0 0 12px}@page{size:A4;margin:12mm}';
    d.head.append(st);
    const h = d.createElement('h1'); h.textContent = f.name + ' — ' + list.length + ' players'; d.body.append(h);
    for (const p of list) {
      const s = p.stats || {}, r = p.rec || {}, box = d.createElement('div'); box.className = 'p';
      const add = (tag, cls, text) => { const x = d.createElement(tag); if (cls) x.className = cls; x.textContent = text; box.append(x); };
      add('h2', '', p.name + (r.rating ? '  ' + '★'.repeat(r.rating) : '') + (r.status ? '  [' + r.status + ']' : ''));
      add('div', 'm', [p.team, p.league, p.pos, p.age ? p.age + ' yrs' : '', p.height ? p.height + ' cm' : '', p.nat].filter(Boolean).join(' · '));
      add('div', 's', `GP ${s.gp ?? '–'} · MIN ${f1(s.mpg)} · PTS ${f1(s.ppg)} · REB ${f1(s.rpg)} · AST ${f1(s.apg)} · STL ${f1(s.spg)} · BLK ${f1(s.bpg)} · TOV ${f1(s.tpg)} · 2P% ${f1(s.p2)} · 3P% ${f1(s.p3)} (${f1(s.p3a)} att) · FT% ${f1(s.ft)} · PIR ${f1(s.pir)}`);
      if (r.tags?.length) add('div', 'm', 'Tags: ' + r.tags.join(', '));
      for (const n of (r.notes || []).filter((x) => !x.deleted)) add('div', 'n', `${n.by || 'Staff'}, ${new Date(n.t).toLocaleDateString('en-GB')}: ${n.text}`);
      d.body.append(box);
    }
    w.setTimeout(() => w.print(), 300);
  }

  // ---------- connect device ----------
  function openConnect() {
    const input = el('input', { type: 'password', id: 'sc-token', autocomplete: 'off', placeholder: 'github_pat_…' });
    const msg = el('p', { class: 'form-msg', role: 'status' });
    openModal(el('h2', {}, 'Connect this device'), el('p', { class: 'muted' }, 'Needed once per device to save scouting changes for the whole staff. Viewing works without it.'),
      el('ol', {}, el('li', {}, 'On GitHub, signed in with access to hta-lab, open ', el('a', { href: 'https://github.com/settings/personal-access-tokens/new', target: '_blank', rel: 'noopener' }, 'new fine-grained key'), '.'),
        el('li', {}, el('strong', {}, 'Resource owner: hta-lab'), ' · Repository access: ', el('strong', {}, 'Only select repositories → hta-lab.github.io')),
        el('li', {}, el('strong', {}, 'Permissions → Contents → Read and write'), '. Generate, copy the key, paste it below.')),
      el('label', { for: 'sc-token' }, 'GitHub access key'), input,
      el('div', { class: 'row-btns' }, el('button', { type: 'button', class: 'btn', onclick: async () => {
        const t = input.value.trim(); if (!t) return; const old = getToken(); setToken(t); msg.textContent = 'Checking…';
        try { const r = await gh(''); if (r.permissions && r.permissions.push === false) throw new Error('this key is read-only (Contents must be “Read and write”, for hta-lab.github.io)'); msg.textContent = '✓ Connected.'; input.value = ''; modal.hidden = true; shell(); if (dirty) save(); }
        catch (err) { setToken(old); msg.textContent = 'Not connected: ' + err.message + '.'; }
      } }, 'Connect'), getToken() ? el('button', { type: 'button', class: 'btn ghost', onclick: () => { setToken(''); modal.hidden = true; shell(); } }, 'Disconnect this device') : null), msg);
    input.focus();
  }

  // ---------- start ----------
  (async () => { if (DEMO) { await open(await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt'])); return; } const k = await loadKey(); if (k && await open(k)) return; lock(); })();
})();
