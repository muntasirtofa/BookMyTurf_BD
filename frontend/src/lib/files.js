import { taka } from './format.js';

function save(name, type, text) {
  const url = URL.createObjectURL(new Blob([text], { type })), a = Object.assign(document.createElement('a'), { href: url, download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

/** Downloads rows as a spreadsheet. Text that a spreadsheet would run as a formula is defused with an apostrophe. */
export function saveCsv(name, rows) {
  const cell = (v) => { const s = String(v ?? ''), safe = typeof v === 'string' && /^[=+\-@\t\r]/.test(s) ? `'${s}` : s; return `"${safe.replaceAll('"', '""')}"`; };
  const keys = Object.keys(rows[0] ?? {});
  save(name, 'text/csv', `\ufeff${[keys.map((k) => k.replaceAll('_', ' ')), ...rows.map((r) => keys.map((k) => r[k]))].map((r) => r.map(cell).join(',')).join('\r\n')}`);
}

/** Downloads a one-hour match as a calendar entry with a reminder two hours before. */
export function saveCalendar({ id, date, time, title, place, code, left }) {
  const start = new Date(`${date}T${time}+06:00`), utc = (d) => d.toISOString().replace(/[-:]|\.\d+/g, '');
  const text = (s) => String(s).replace(/([\\;,])/g, '\\$1').replace(/\r?\n/g, '\\n');
  save('match.ics', 'text/calendar', ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//BookMyTurf BD//EN', 'BEGIN:VEVENT', `UID:${id}@bookmyturf`, `DTSTAMP:${utc(new Date())}`, `DTSTART:${utc(start)}`, `DTEND:${utc(new Date(start.getTime() + 3_600_000))}`,
    `SUMMARY:${text(title)}`, `LOCATION:${text(place)}`, `DESCRIPTION:${text(`${code ? `Booking code ${code}. ` : ''}${left > 0 ? `${taka(left)} to pay at the venue.` : 'Fully paid.'}`)}`,
    'BEGIN:VALARM', 'TRIGGER:-PT2H', 'ACTION:DISPLAY', 'DESCRIPTION:Match in two hours', 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n'));
}
