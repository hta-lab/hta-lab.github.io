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
