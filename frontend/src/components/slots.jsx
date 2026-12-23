import { hour } from '../lib/format.js';

const PARTS = [['Morning', 0, 12], ['Afternoon', 12, 17], ['Evening', 17, 24]];
const TAKEN = { booked: 'Booked', tournament: 'Tournament' };

export function SlotGrid({ slots, value, onPick }) {
  return PARTS.map(([name, from, to]) => {
    const list = slots.filter((s) => { const h = Number(s.start_time.slice(0, 2)); return s.status !== 'past' && h >= from && h < to; });
    return list.length > 0 && (
      <fieldset key={name} className="mt-4"><legend className="mb-2 font-semibold">{name}</legend>
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">{list.map((s) => (
          <button type="button" key={s.slot_id} disabled={s.status !== 'available'} aria-pressed={value === s.slot_id} onClick={() => onPick(s.slot_id)} aria-label={`${hour(s.start_time)} to ${hour(s.end_time)}${TAKEN[s.status] ? `, ${TAKEN[s.status]}` : ''}`}
            className="grid min-h-13 place-content-center rounded-xl border-[1.5px] border-turf bg-turf/20 text-center leading-tight font-semibold transition-colors hover:not-disabled:bg-turf/50 disabled:border-transparent disabled:bg-night-3/50 disabled:font-normal disabled:text-[#8ba094] aria-pressed:border-amber aria-pressed:bg-amber aria-pressed:text-night">
            {hour(s.start_time)}{TAKEN[s.status] && <span className="text-[0.82rem]">{TAKEN[s.status]}</span>}
          </button>))}</div>
      </fieldset>
    );
  });
}
