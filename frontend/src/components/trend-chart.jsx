import { useId, useState } from 'react';
import { Numbers } from './heatmap.jsx';

/** A round number at or above the highest value, so the grid lines read well. */
function ceiling(v) {
  if (v <= 4) return 4;
  const p = 10 ** Math.floor(Math.log10(v));
  return [1, 2, 3, 4, 5, 6, 8, 10].map((m) => m * p).find((n) => n >= v);
}

/** One line over time with a filled base. `data` holds { name, full, value }. Point, tap or use the arrow keys to read a value. */
export function TrendChart({ data, label, format = String, axis = format }) {
  const id = useId(), [at, setAt] = useState(null);
  const top = ceiling(Math.max(...data.map((d) => d.value))), n = data.length;
  const x = (i) => (n > 1 ? (i / (n - 1)) * 100 : 50), y = (v) => 100 - (v / top) * 100;
  const line = data.map((d, i) => `${i ? 'L' : 'M'}${x(i)} ${y(d.value)}`).join('');
  const i = at ?? n - 1, d = data[i], step = Math.ceil(n / 6);
  const point = (e) => { const r = e.currentTarget.getBoundingClientRect(); setAt(Math.min(n - 1, Math.max(0, Math.round(((e.clientX - r.left) / r.width) * (n - 1))))); };
  const key = (e) => { const to = { ArrowLeft: i - 1, ArrowRight: i + 1, Home: 0, End: n - 1 }[e.key]; if (to !== undefined) { e.preventDefault(); setAt(Math.min(n - 1, Math.max(0, to))); } };
  return (
    <figure>
      <figcaption className="mb-4 flex flex-wrap items-baseline gap-x-3"><span className="num text-3xl">{format(d.value)}</span><span className="text-mist">{d.full}</span></figcaption>
      <div className="grid grid-cols-[auto_1fr] gap-x-3">
        <div aria-hidden="true" className="flex h-60 -translate-y-0 flex-col justify-between text-right text-[0.85rem] leading-none text-mist sm:h-72">{[1, 0.5, 0].map((p) => <span key={p}>{axis(top * p)}</span>)}</div>
        <div role="slider" tabIndex={0} aria-label={label} aria-valuemin={0} aria-valuemax={n - 1} aria-valuenow={i} aria-valuetext={`${d.full}: ${format(d.value)}`} onKeyDown={key} onPointerMove={point} onPointerDown={point} onPointerLeave={() => setAt(null)} className="relative h-60 cursor-crosshair touch-pan-y sm:h-72">
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible" aria-hidden="true">
            <defs><linearGradient id={id} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="var(--color-lit)" stopOpacity=".32" /><stop offset="1" stopColor="var(--color-lit)" stopOpacity="0" /></linearGradient></defs>
            {[0, 50, 100].map((v) => <path key={v} d={`M0 ${v}H100`} stroke="var(--color-line)" vectorEffect="non-scaling-stroke" />)}
            <path d={`${line}L${x(n - 1)} 100L${x(0)} 100Z`} fill={`url(#${id})`} /><path d={line} fill="none" stroke="var(--color-lit)" strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
          </svg>
          {at !== null && <span aria-hidden="true" className="absolute inset-y-0 w-px bg-chalk/50" style={{ left: `${x(i)}%` }} />}
          <span aria-hidden="true" className="absolute size-3 -translate-1/2 rounded-full bg-lit ring-2 ring-night" style={{ left: `${x(i)}%`, top: `${y(d.value)}%` }} />
        </div>
        <span /><div aria-hidden="true" className="relative mt-3 h-5 text-[0.9rem] text-mist">{data.map((p, k) => (n - 1 - k) % step === 0 && <span key={k} className={`absolute whitespace-nowrap ${k === n - 1 ? 'right-0' : k === 0 ? 'left-0' : '-translate-x-1/2'}`} style={k > 0 && k < n - 1 ? { left: `${x(k)}%` } : undefined}>{p.name}</span>)}</div>
      </div>
      <Numbers head={['When', label]} rows={[...data].reverse().map((r) => [r.full, format(r.value)])} />
    </figure>
  );
}
