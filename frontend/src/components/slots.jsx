import { Bell, BellRing } from 'lucide-react';
import { hour, taka } from '../lib/format.js';

const PARTS = [['Morning', 0, 12], ['Afternoon', 12, 17], ['Evening', 17, 24]];
const TAKEN = { booked: 'Booked', tournament: 'Tournament', closed: 'Closed' };
const TAGS = { peak: 'busy hour price', deal: 'last-minute price' };

/** `onWatch` turns taken slots into "tell me if it frees up" buttons; `watched` holds the ids already watched. */
export function SlotGrid({ slots, value, onPick, onWatch, watched }) {
  return PARTS.map(([name, from, to]) => {
    const list = slots.filter((s) => { const h = Number(s.start_time.slice(0, 2)); return s.status !== 'past' && h >= from && h < to; });
    return list.length > 0 && (
      <fieldset key={name} className="mt-4"><legend className="mb-2 font-semibold">{name}</legend>
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">{list.map((s) => {
          const free = s.status === 'available', watch = !free && !!onWatch, on = watched?.has(s.slot_id), Icon = on ? BellRing : Bell;
          return (
            <button type="button" key={s.slot_id} disabled={!free && !watch} aria-pressed={free ? value === s.slot_id : watch ? on : undefined} onClick={() => (free ? onPick(s.slot_id) : onWatch(s, !on))}
              aria-label={`${hour(s.start_time)} to ${hour(s.end_time)}${free ? (s.tag ? `, ${taka(s.price)}, ${TAGS[s.tag]}` : '') : `, ${TAKEN[s.status]}${watch ? ', tell me if it opens up' : ''}`}`}
              className={`grid min-h-13 place-content-center justify-items-center rounded-xl border-[1.5px] text-center leading-tight transition-colors ${free ? 'border-turf bg-turf/20 font-semibold hover:bg-turf/50 aria-pressed:border-amber aria-pressed:bg-amber aria-pressed:text-night'
                : `border-transparent bg-night-3/50 text-[#8ba094] ${watch ? 'hover:border-line hover:text-chalk aria-pressed:border-amber aria-pressed:text-chalk' : ''}`}`}>
              {hour(s.start_time)}{free ? s.tag && <span className="text-[0.85rem] font-medium">{taka(s.price)}{s.tag === 'deal' && <> <s className="opacity-70">{taka(s.usual_price)}</s></>}</span>
                : <span className="flex items-center gap-1 text-[0.82rem]">{watch && <Icon className={`size-3.5 ${on ? 'fill-amber text-amber' : ''}`} aria-hidden="true" />}{on ? 'Watching' : TAKEN[s.status]}</span>}
            </button>);
        })}</div>
      </fieldset>
    );
  });
}
