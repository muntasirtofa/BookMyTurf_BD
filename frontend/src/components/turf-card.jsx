import { MapPin } from 'lucide-react';
import { Link } from 'react-router';
import { hour, SPORTS, taka } from '../lib/format.js';
import { SaveTurf } from './save-turf.jsx';
import { TurfPicture } from './turf-picture.jsx';
import { Rating } from './ui.jsx';

/** `turf.slot` is there when someone searched for a day and a time: the card then shows that slot's price and opens it. */
export function TurfCard({ turf, className = '', tall = false, first = false }) {
  const s = turf.slot;
  return (
    <div className={`relative ${className}`}><Link to={`/turfs/${turf.turf_id}${s ? `?day=${s.day}&slot=${s.slot_id}` : ''}`} className="group block rounded-2xl" draggable="false">
      <div className="relative">
        <TurfPicture turf={turf} first={first} sizes={tall ? '340px' : undefined} second={turf.images[1]} className={`rounded-2xl ${tall ? 'aspect-[4/5]' : 'aspect-[4/3]'}`} />
        <p className="absolute right-3 bottom-3 rounded-xl bg-night/90 px-3.5 pt-2.5 pb-1.5">{s ? <><span className="num text-2xl text-white">{taka(s.price)}</span> <span className="text-sm text-mist">{s.tag === 'deal' ? <s>{taka(s.usual_price)}</s> : `at ${hour(s.start_time)}`}</span></>
          : <><span className="num text-2xl text-white">{taka(turf.price_per_hour)}</span> <span className="text-sm text-mist">per hour</span></>}</p>
        {(s ? s.tag === 'deal' : turf.last_minute_off > 0) && <p className="absolute top-3 left-3 rounded-full bg-amber px-3 py-1 text-[0.9rem] font-semibold text-night">{s ? `${turf.last_minute_off}% off now` : `${turf.last_minute_off}% off last minute`}</p>}
      </div>
      <div className="mt-4 flex items-start justify-between gap-4">
        <h3 className="title text-2xl transition-colors group-hover:text-lit">{turf.name}</h3>
        <Rating value={turf.avg_rating} count={turf.review_count} className="flex-none pt-0.5 text-[0.95rem]" />
      </div>
      <p className="mt-1 flex items-start gap-1.5 text-mist"><MapPin className="mt-1 size-4 flex-none" aria-hidden="true" />{turf.location}</p>
      <p className="mt-1 text-[0.95rem]">{turf.sports.map((s) => SPORTS[s] ?? s).join(', ')}</p>
    </Link><SaveTurf turf={turf} className="absolute top-3 right-3" /></div>
  );
}
