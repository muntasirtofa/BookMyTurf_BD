import { useState } from 'react';
import { hour } from '../lib/format.js';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const at = (h) => hour(`${h % 24}:00`);
export const busiest = (heat) => heat.reduce((a, b) => (b.used > (a?.used ?? 0) ? b : a), null);
export const slotName = (c) => `${DAYS[c.dow]} at ${at(c.hour)}`;

/** Day by hour, darker to brighter as it gets busier. Phones show the days across and the hours down. */
export function Heatmap({ heat, hours, unit = 'match', units = 'matches' }) {
  const [over, setOver] = useState(null);
  const list = hours?.length ? hours : [...new Set(heat.map((c) => c.hour))].sort((a, b) => a - b), used = new Map(heat.map((c) => [`${c.dow} ${c.hour}`, c.used]));
  const top = Math.max(...heat.map((c) => c.used), 0), best = busiest(heat);
  if (!top) return <p className="text-mist">Nothing played in this period yet.</p>;
  const text = (c) => `${slotName(c)}: ${c.used} ${c.used === 1 ? unit : units}`;
  const spot = (d, h) => ({ '--d': d, '--h': h }), place = '[grid-column:var(--d)] [grid-row:var(--h)] md:[grid-column:var(--h)] md:[grid-row:var(--d)]';
  return (
    <figure>
      <div role="img" aria-label={`Busiest: ${text(best)}`} onPointerLeave={() => setOver(null)} className="grid auto-cols-fr grid-cols-[3.4rem] gap-0.5 md:grid-cols-[3rem]">
        {DAYS.map((d, i) => <span key={d} style={spot(i + 2, 1)} className={`${place} text-center text-[0.9rem] text-mist md:self-center md:text-left`}>{d.slice(0, 3)}</span>)}
        {list.map((h, i) => <span key={h} style={spot(1, i + 2)} className={`${place} self-center text-[0.85rem] whitespace-nowrap text-mist md:text-center ${i % 2 ? 'md:invisible' : ''}`}>{at(h).replace(' ', '\u00a0')}</span>)}
        {DAYS.flatMap((_, d) => list.map((h, i) => {
          const c = { dow: d, hour: h, used: used.get(`${d} ${h}`) ?? 0 };
          return <span key={`${d} ${h}`} style={{ ...spot(d + 2, i + 2), background: c.used ? `color-mix(in oklab, var(--color-lit) ${15 + 85 * (c.used / top)}%, var(--color-night-3))` : 'var(--color-night-3)' }} onPointerEnter={() => setOver(c)} onPointerDown={() => setOver(c)} className={`${place} h-6 rounded-[4px] outline-offset-1 hover:outline-2 hover:outline-chalk md:h-9`} />;
        }))}
      </div>
      <figcaption className="mt-3 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 text-[0.97rem]"><span className="font-semibold">{over ? text(over) : `Busiest: ${text(best)}`}</span>
        <span className="flex items-center gap-2 text-mist">0<span aria-hidden="true" className="h-2.5 w-28 rounded-full bg-[linear-gradient(90deg,var(--color-night-3),color-mix(in_oklab,var(--color-lit)_15%,var(--color-night-3)),var(--color-lit))]" />{top}</span></figcaption>
      <Numbers head={['Day', ...list.map(at)]} rows={DAYS.map((d, i) => [d, ...list.map((h) => used.get(`${i} ${h}`) ?? 0)])} />
    </figure>
  );
}

/** The figures behind a chart, for anyone who would rather read them. */
export function Numbers({ head, rows }) {
  return <details className="mt-2"><summary className="link inline-block py-2 text-[0.95rem] text-mist">See the numbers</summary><div className="mt-2 max-h-80 overflow-auto" tabIndex={0} role="region" aria-label="Numbers"><table className="w-full text-left text-[0.95rem]"><thead><tr>{head.map((h) => <th key={h} className="border-b border-line py-2 pr-4 font-semibold whitespace-nowrap">{h}</th>)}</tr></thead><tbody>{rows.map((r) => <tr key={r[0]}>{r.map((c, i) => <td key={i} className="border-b border-line/60 py-1.5 pr-4 whitespace-nowrap tabular-nums">{c}</td>)}</tr>)}</tbody></table></div></details>;
}
