/** Upright bars for one series. The tallest and the last bar carry their value; the others show it on hover, focus or tap. */
export function BarChart({ data, format = String, label }) {
  const top = Math.max(...data.map((d) => d.value), 0), peak = data.findIndex((d) => d.value === top);
  return (
    <ul aria-label={label} className="grid h-60 auto-cols-fr grid-flow-col gap-1 border-b border-line">
      {data.map((d, i) => {
        const shown = top > 0 && (i === peak || i === data.length - 1);
        return (
          <li key={d.name} tabIndex={0} className="group relative grid h-full grid-rows-[1fr_auto] outline-offset-0">
            <span className="flex flex-col items-center justify-end">
              <span aria-hidden="true" className={`num mb-1.5 text-lg whitespace-nowrap transition-opacity group-hover:opacity-100 group-focus:opacity-100 ${shown ? '' : 'opacity-0'}`}>{format(d.value)}</span>
              <span className="w-full max-w-6 rounded-t-[4px] bg-lit transition-colors group-hover:bg-chalk group-focus:bg-chalk" style={{ height: top ? `${(d.value / top) * 78}%` : 0, minHeight: d.value ? 3 : 0 }} />
            </span>
            <span aria-hidden="true" className="absolute inset-x-0 top-full pt-2 text-center text-[0.95rem] text-mist">{d.name}</span>
            <span className="sr-only">{d.full ?? d.name}: {format(d.value)}</span>
          </li>
        );
      })}
    </ul>
  );
}

/** Lying bars with the value at the end, for a short ranked or ordered list. */
export function BarList({ data, label, format = String, wide }) {
  const top = Math.max(...data.map((d) => d.value), 1);
  return (
    <ul aria-label={label} className="grid gap-3">{data.map((d) => (
      <li key={d.name} className={`grid items-center gap-3 ${wide ? 'grid-cols-[7rem_1fr_5rem]' : 'grid-cols-[4.5rem_1fr_2.5rem]'}`}><span>{d.name}</span>
        <span aria-hidden="true" className="h-4 border-l border-line"><span className="block h-full rounded-r-[4px] bg-lit" style={{ width: `${(d.value / top) * 100}%` }} /></span>
        <span className={`num text-xl ${wide ? 'text-right' : ''}`}>{format(d.value)}</span></li>))}
    </ul>
  );
}

export const months = (rows, key) => rows.map((r) => {
  const d = new Date(`${r.month}-01T00:00:00Z`), f = (o) => d.toLocaleDateString('en-GB', { ...o, timeZone: 'UTC' });
  return { name: f({ month: 'short' }), full: f({ month: 'long', year: 'numeric' }), value: Number(r[key]) };
});
