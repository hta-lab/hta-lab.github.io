// Coach's challenge results, marked by the staff (the league's data doesn't include them).
// Marks live in the encrypted staff store (HTAStaff, record type "chal"): { r: 'y' | 'n', updatedAt }.
(function () {
  'use strict';
  const root = document.getElementById('chal-app'), src = document.getElementById('chal-data');
  if (!root || !src) return;
  const D = JSON.parse(src.textContent);
  const el = (tag, attrs = {}, ...kids) => { const n = document.createElement(tag); for (const [k, v] of Object.entries(attrs)) { if (v == null || v === false) continue; if (k === 'class') n.className = v; else if (k.startsWith('on')) n.addEventListener(k.slice(2), v); else n.setAttribute(k, v === true ? '' : v); } for (const k of kids.flat(Infinity)) if (k != null && k !== false) n.append(k.nodeType ? k : document.createTextNode(String(k))); return n; };
  const L = D.list.map(([id, gc, date, game, team, coach, when, margin, call, href, iso]) => ({ id, gc, date, game, team, coach, when, margin, call, href, iso })).sort((a, b) => b.iso.localeCompare(a.iso));
  const S = window.HTAStaff;
  let plan = null, filter = 'hap', busy = false;
  const mark = (id) => plan?.chal?.[id]?.r || '';
  const msg = el('span', { class: 'muted small' });
  async function set(id, r) {
    if (busy) return; busy = true; msg.textContent = 'Saving…';
    try { await S.save((p) => { p.chal ||= {}; p.chal[id] = { r, updatedAt: new Date().toISOString() }; }, 'Challenge result'); msg.textContent = 'Saved.'; } catch (e) { msg.textContent = 'Not saved: ' + e.message; }
    busy = false;
  }
  function draw() {
    const coaches = new Map();
    for (const x of L) { const k = x.coach + '|' + x.team; const o = coaches.get(k) || { coach: x.coach, team: x.team, n: 0, y: 0, no: 0 }; o.n++; const m = mark(x.id); if (m === 'y') o.y++; if (m === 'n') o.no++; coaches.set(k, o); }
    const cRows = [...coaches.values()].filter((o) => o.y + o.no > 0).sort((a, b) => b.y / (b.y + b.no) - a.y / (a.y + a.no) || b.n - a.n);
    const pct = (o) => Math.round(100 * o.y / (o.y + o.no)) + '%';
    const list = L.filter((x) => (filter === 'hap' ? x.game.includes(D.teams[D.hap] || D.hap) : filter === 'open' ? !mark(x.id) : filter === 'all' ? true : x.team === filter));
    const canEdit = !!plan && S.canSave();
    const btn = (x, r, t) => el('button', { type: 'button', class: 'btn small' + (mark(x.id) === r ? '' : ' ghost'), disabled: !canEdit || busy, title: r === 'y' ? 'The call was changed' : r === 'n' ? 'The call stood' : 'Clear', onclick: () => set(x.id, r) }, t);
    const sel = el('select', { 'aria-label': 'Show', onchange: (e) => { filter = e.target.value; draw(); } },
      [['hap', 'Hapoel games'], ['open', 'Not marked yet'], ['all', 'Every challenge'], ...Object.entries(D.teams).sort((a, b) => a[1].localeCompare(b[1])).map(([c, tv]) => [c, tv + ' challenges'])].map(([v, t]) => el('option', { value: v }, t)));
    sel.value = filter;
    root.replaceChildren(
      cRows.length ? el('div', { class: 'scroll' }, el('table', { class: 'rtab' }, el('thead', {}, el('tr', {}, el('th', {}, 'Coach'), el('th', {}, 'Team'), el('th', { class: 'num' }, 'Challenges'), el('th', { class: 'num' }, 'Marked'), el('th', { class: 'num' }, 'Successful'), el('th', { class: 'num' }, 'Unsuccessful'), el('th', { class: 'num' }, 'Success rate'))),
        el('tbody', {}, cRows.map((o) => el('tr', { class: o.team === D.hap ? 'hap-row' : null }, el('td', {}, o.coach), el('td', {}, D.teams[o.team] || o.team), el('td', { class: 'num' }, o.n), el('td', { class: 'num' }, o.y + o.no), el('td', { class: 'num' }, o.y), el('td', { class: 'num' }, o.no), el('td', { class: 'num' }, el('strong', {}, pct(o)))))))) : el('p', { class: 'muted' }, plan ? 'No challenges marked yet.' : 'Unlock to see and add the staff’s marks.'),
      el('div', { class: 'filters' }, el('label', {}, 'Show ', sel), msg),
      !plan ? S.unlockForm(() => {}, 'Challenge results are staff marks:') : !S.canSave() ? el('p', { class: 'muted small' }, 'To mark results, connect this device once on the Scouting page.') : null,
      el('div', { class: 'scroll' }, el('table', { class: 'rtab' }, el('thead', {}, el('tr', {}, el('th', {}, 'Game'), el('th', {}, 'Team'), el('th', {}, 'Coach'), el('th', {}, 'When'), el('th', { class: 'num' }, 'Margin'), el('th', {}, 'Call at that moment'), el('th', {}, 'Result'))),
        el('tbody', {}, list.map((x) => el('tr', { class: x.team === D.hap ? 'hap-row' : null }, el('td', {}, el('a', { href: x.href }, x.date + ' ' + x.game)), el('td', {}, D.teams[x.team] || x.team), el('td', {}, x.coach), el('td', {}, x.when), el('td', { class: 'num' }, x.margin > 0 ? '+' + x.margin : x.margin < 0 ? '−' + Math.abs(x.margin) : '0'), el('td', {}, x.call),
          el('td', { class: 'chal-res' }, plan ? [btn(x, 'y', '✓ Changed'), ' ', btn(x, 'n', '✗ Stood'), mark(x.id) ? [' ', btn(x, '', 'Clear')] : null] : el('span', { class: 'muted' }, '–'))))))));
  }
  if (!S) { root.replaceChildren(el('p', { class: 'muted' }, 'Staff tools are not available on this page.')); return; }
  S.onChange((p) => { plan = p; draw(); });
  S.ready().then((p) => { plan = p; draw(); });
})();
