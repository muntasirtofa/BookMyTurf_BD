import { MapPin } from 'lucide-react';
import { Link } from 'react-router';
import { SPORTS, taka } from '../lib/format.js';
import { TurfPicture } from './turf-picture.jsx';
import { Rating } from './ui.jsx';

export function TurfCard({ turf, className = '', tall = false }) {
  return (
    <Link to={`/turfs/${turf.turf_id}`} className={`group block rounded-2xl ${className}`} draggable="false">
      <div className="relative">
        <TurfPicture turf={turf} className={`rounded-2xl ${tall ? 'aspect-[4/5]' : 'aspect-[4/3]'}`} />
        <p className="absolute right-3 bottom-3 rounded-xl bg-night/90 px-3.5 pt-2.5 pb-1.5"><span className="num text-2xl text-white">{taka(turf.price_per_hour)}</span> <span className="text-sm text-mist">per hour</span></p>
      </div>
      <div className="mt-4 flex items-start justify-between gap-4">
        <h3 className="title text-2xl transition-colors group-hover:text-lit">{turf.name}</h3>
        <Rating value={turf.avg_rating} count={turf.review_count} className="flex-none pt-0.5 text-[0.95rem]" />
      </div>
      <p className="mt-1 flex items-start gap-1.5 text-mist"><MapPin className="mt-1 size-4 flex-none" aria-hidden="true" />{turf.location}</p>
      <p className="mt-1 text-[0.95rem]">{turf.sports.map((s) => SPORTS[s] ?? s).join(', ')}</p>
    </Link>
  );
}
