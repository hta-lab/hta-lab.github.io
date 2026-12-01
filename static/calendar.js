// Calendar: month navigation, filters and an .ics export (games and birthdays) for phone calendars.
(() => {
  const M = [...document.querySelectorAll('.cal-month')]; if (!M.length) return;
  const now = new Date(), key = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  let i = Math.max(0, M.findIndex((m) => m.dataset.month >= key)); if (M.every((m) => m.dataset.month < key)) i = M.length - 1;
  let all = false;
  const show = () => { M.forEach((m, k) => { m.hidden = !all && k !== i; }); document.getElementById('cal-all').textContent = all ? 'One month at a time' : 'Show all months'; };
  document.addEventListener('click', (e) => {
    const t = e.target.closest('button'); if (!t) return;
    if (t.classList.contains('cal-prev')) { all = false; i = Math.max(0, M.indexOf(t.closest('.cal-month')) - 1); show(); }
    else if (t.classList.contains('cal-next')) { all = false; i = Math.min(M.length - 1, M.indexOf(t.closest('.cal-month')) + 1); show(); }
    else if (t.id === 'cal-today') { all = false; i = Math.max(0, M.findIndex((m) => m.dataset.month === key)); show(); }
    else if (t.id === 'cal-all') { all = !all; show(); }
    else if (t.dataset.f) { document.querySelectorAll('[data-f]').forEach((b) => b.setAttribute('aria-pressed', String(b === t))); const f = t.dataset.f;
      document.querySelectorAll('.cal-g').forEach((g) => { g.hidden = !(f === 'all' || g.classList.contains('cal-' + f)); });
      document.querySelectorAll('.cal-b').forEach((b) => { b.hidden = !(f === 'all' || f === 'b'); }); }
    else if (t.id === 'cal-ics') ics();
  });
  // today highlight
  const d = `${key}-${String(now.getDate()).padStart(2, '0')}`; const td = document.querySelector(`td[data-day="${d}"]`); if (td) td.classList.add('cal-now');
  function ics() {
    const D = JSON.parse(document.getElementById('cal-ics-data').textContent);
    const st = (iso) => iso.replace(/[-:]/g, '').replace(/\.\d+/, '').slice(0, 15) + 'Z', esc = (s) => String(s || '').replace(/([,;\\])/g, '\\$1');
    const stamp = st(new Date().toISOString()), L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//HTA LAB//Calendar//EN', 'X-WR-CALNAME:Hapoel Tel Aviv 2026-27'];
    D.games.forEach(([utc, ok, title, venue, res], k) => {
      if (ok) { const end = new Date(Date.parse(utc) + 2 * 3600e3).toISOString(); L.push('BEGIN:VEVENT', `UID:hta-game-${k}-${utc}@hta-lab`, `DTSTAMP:${stamp}`, `DTSTART:${st(utc)}`, `DTEND:${st(end)}`); }
      else { const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date(utc)).replace(/-/g, ''); L.push('BEGIN:VEVENT', `UID:hta-game-${k}-${utc}@hta-lab`, `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${day}`); }
      L.push(`SUMMARY:${esc(title + (res ? ' (' + res + ')' : ok ? '' : ' (time TBC)'))}`); if (venue) L.push(`LOCATION:${esc(venue)}`); L.push('END:VEVENT');
    });
    D.birthdays.forEach(([born, name], k) => { L.push('BEGIN:VEVENT', `UID:hta-bday-${k}-${born}@hta-lab`, `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${born.replace(/-/g, '')}`, 'RRULE:FREQ=YEARLY', `SUMMARY:${esc('🎂 ' + name + ' birthday')}`, 'END:VEVENT'); });
    L.push('END:VCALENDAR');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([L.join('\r\n')], { type: 'text/calendar' })); a.download = 'hapoel-2026-27.ics'; document.body.appendChild(a); a.click(); a.remove();
  }
  show();
})();
// Staff events (practices, video, travel…) from the encrypted staff store, shown after unlocking.
(() => {
  const top = document.querySelector('.cal-top'); if (!top) return;
  const base = new URL('.', document.currentScript?.src || location.href).href;
  const note = document.createElement('span'); note.className = 'cal-staff'; top.append(note);
  const load = async () => {
    if (!window.HTA_STAFF_CFG) { const c = await (await fetch(base + 'staff-cfg.json', { cache: 'no-store' })).json(); window.HTA_STAFF_CFG = { ...c, root: base }; }
    if (!window.HTAStaff) await new Promise((res, rej) => { const s = document.createElement('script'); s.src = base + 'staff.js'; s.onload = res; s.onerror = rej; document.head.append(s); });
    return window.HTAStaff;
  };
  const show = (plan) => {
    document.querySelectorAll('.cal-e').forEach((x) => x.remove());
    const E = Object.values(plan?.events || {}).filter((e) => !e.deleted);
    for (const e of E) { const td = document.querySelector(`td[data-day="${e.date}"]`); if (!td) continue; const d = document.createElement('div'); d.className = 'cal-e ev-' + String(e.type).split(' ')[0].toLowerCase(); d.textContent = `${e.time ? e.time + ' ' : ''}${e.title}`; d.title = e.type; td.append(d); }
    for (const x of Object.values(plan?.practice || {}).filter((x) => !x.deleted)) { const td = document.querySelector(`td[data-day="${x.date}"]`); if (!td) continue; const d = document.createElement('a'); d.className = 'cal-e ev-practice cal-pp'; d.href = 'practice-plan.html?open=' + encodeURIComponent(x.id); d.textContent = `📋 ${x.start || ''} ${x.subject || 'Practice plan'}`; td.append(d); }
    note.textContent = E.length ? `${E.length} staff event${E.length === 1 ? '' : 's'} shown · ` : ''; const a = document.createElement('a'); a.href = 'staff-room.html'; a.textContent = 'Add staff events'; note.append(a);
  };
  load().then(async (S) => { const plan = await S.ready(); if (plan) show(plan); else { const b = document.createElement('button'); b.type = 'button'; b.className = 'btn ghost small'; b.textContent = '🔒 Show staff events'; b.onclick = () => { note.replaceChildren(S.unlockForm((pl) => show(pl), 'Staff events are locked.')); }; note.replaceChildren(b); } }).catch(() => {});
})();
