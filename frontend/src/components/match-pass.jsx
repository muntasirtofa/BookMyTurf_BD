import { CalendarPlus, MapPin, Share2 } from 'lucide-react';
import { useState } from 'react';
import { encode } from 'uqr';
import { saveCalendar } from '../lib/files.js';
import { day, hour, taka } from '../lib/format.js';
import { Dialog } from './ui.jsx';
import { Weather } from './weather.jsx';

export function Qr({ text, label, className }) {
  const { data, size } = encode(text, { ecc: 'M', border: 2 });
  return <svg viewBox={`0 0 ${size} ${size}`} role="img" aria-label={label} className={className} shapeRendering="crispEdges"><rect width={size} height={size} fill="#fff" /><path fill="#07100b" d={data.flatMap((row, y) => row.map((on, x) => (on ? `M${x} ${y}h1v1h-1z` : ''))).join('')} /></svg>;
}

/** What a player shows at the gate. The owner scans it with a phone camera, which opens this booking in the owner's panel. */
export function MatchPass({ match: m, onClose }) {
  const [note, setNote] = useState('');
  const name = m && (m.event_name ?? m.turf_name), left = m ? Math.max(m.total_price - m.paid, 0) : 0;
  const share = async () => {
    const text = `${name}: ${day(m.play_date)}, ${hour(m.start_time)} at ${m.turf_name}, ${m.location}`, url = `${location.origin}/turfs/${m.turf_id}`;
    try { if (navigator.share) await navigator.share({ title: name, text, url }); else { await navigator.clipboard.writeText(`${text}\n${url}`); setNote('Match details copied. Paste them in your group chat.'); } }
    catch (e) { if (e.name !== 'AbortError') setNote('Your browser did not allow sharing. Take a screenshot instead.'); }
  };
  return (
    <Dialog open={!!m} onClose={() => { setNote(''); onClose(); }} title="Match pass">{m && <>
      <div className="overflow-hidden rounded-3xl bg-chalk text-night">
        <div className="mown px-6 pt-6 pb-5 text-white"><p className="display text-5xl wrap-anywhere">{name}</p><p className="mt-2 font-semibold">{day(m.play_date, { weekday: 'long', day: 'numeric', month: 'long' })}, {hour(m.start_time)} to {hour(m.end_time)}</p><Weather date={m.play_date} time={m.start_time} /></div>
        <div className="grid justify-items-center gap-3 border-t-2 border-dashed border-night/40 p-6 text-center"><Qr text={`${location.origin}/owner/bookings?q=${m.booking_code}`} label={`QR code for booking ${m.booking_code}`} className="w-52 rounded-xl" />
          <p className="num text-6xl tracking-wider">{m.booking_code}</p><p>{left > 0 ? `${taka(left)} to pay at the venue` : 'Fully paid'}</p></div>
      </div>
      <p className="mt-4 text-mist">Show this at the gate. The venue scans it to check you in.</p>
      <div className="mt-4 grid gap-2 sm:grid-cols-3">
        <button className="btn btn-line btn-small" onClick={() => saveCalendar({ id: `booking-${m.booking_id}`, date: m.play_date, time: m.start_time, title: name, place: `${m.turf_name}, ${m.location}`, code: m.booking_code, left })}><CalendarPlus className="size-5" aria-hidden="true" />Calendar</button>
        <button className="btn btn-line btn-small" onClick={share}><Share2 className="size-5" aria-hidden="true" />Share</button>
        <a className="btn btn-line btn-small" target="_blank" rel="noreferrer" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${m.turf_name}, ${m.location}`)}`}><MapPin className="size-5" aria-hidden="true" />Map</a>
      </div>
      <p role="status" className="mt-3 empty:hidden">{note}</p></>}
    </Dialog>
  );
}
