import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Heart, Search, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useSaved } from '../components/save-turf.jsx';
import { TurfCard } from '../components/turf-card.jsx';
import { Empty, PageHead, Problem, useTitle } from '../components/ui.jsx';
import { api } from '../lib/api.js';
import { addDays, day as pretty, hour as clock, plural, SPORTS, today } from '../lib/format.js';

const SORTS = { default: 'Any order', price_asc: 'Price: low to high', price_desc: 'Price: high to low', rating_desc: 'Rating: high to low', rating_asc: 'Rating: low to high' };

const nowHour = () => Number(new Date().toLocaleString('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone: 'Asia/Dhaka' }));

export default function Turfs() {
  useTitle('Turfs in Dhaka');
  const [params, setParams] = useSearchParams();
  const sport = params.get('sport') in SPORTS ? params.get('sport') : '', sort = params.get('sort') in SORTS ? params.get('sort') : 'default', q = (params.get('q') ?? '').slice(0, 100);
  const days = Array.from({ length: 8 }, (_, i) => addDays(today(), i));
  const date = days.includes(params.get('day')) ? params.get('day') : '', time = /^([01]?\d|2[0-3])$/.test(params.get('hour') ?? '') ? params.get('hour') : '';
  const finding = date !== '' && time !== '', only = params.get('saved') === '1', saved = useSaved();
  const [text, setText] = useState(q);
  const set = (key, value) => setParams((p) => { value ? p.set(key, value) : p.delete(key); return p; }, { replace: true, preventScrollReset: true });
  useEffect(() => { if (text === q) return; const t = setTimeout(() => set('q', text.trim()), 300); return () => clearTimeout(t); }, [text]);
  const query = useQuery({
    queryKey: ['turfs', { q, sport, sort, ...(finding && { date, time }) }], ...(finding && { staleTime: 5000 }), placeholderData: keepPreviousData,
    queryFn: ({ signal }) => api(`/turfs?${new URLSearchParams({ q, sort, ...(sport && { sport }), ...(finding && { day: date, hour: time }) })}`, { signal }),
  });
  const list = only && saved.data ? query.data?.filter((t) => saved.data.includes(t.turf_id)) : query.data;
  const find = (d, h) => setParams((p) => {
    if (d === null) { p.delete('day'); p.delete('hour'); return p; }
    p.set('day', d); p.set('hour', h !== '' ? h : String(d === days[0] ? Math.min(Math.max(nowHour() + 1, 18), 23) : 18)); return p;
  }, { replace: true, preventScrollReset: true });
  const reset = () => { setText(''); setParams({}); };
  return (
    <>
      <PageHead title="Turfs in Dhaka">Compare photos, prices and ratings, then pick a free slot.</PageHead>
      <section className="wrap pb-28" aria-label="Turf list">
        <div className="mown mb-8 grid grid-cols-2 items-end gap-x-3 gap-y-4 rounded-3xl p-5 sm:grid-cols-[1fr_1fr_auto] sm:gap-4 sm:p-7 lg:grid-cols-[1fr_220px_220px_auto]">
          <div className="col-span-2 sm:col-span-3 lg:col-span-1"><h2 className="title text-3xl">When do you want to play?</h2><p>See every turf that is free at that time, with its price.</p></div>
          <label><span className="mb-1.5 block font-semibold">Day</span><select className="field" value={date} onChange={(e) => (e.target.value ? find(e.target.value, time) : find(null))}><option value="">Any day</option>{days.map((d, i) => <option key={d} value={d}>{i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : pretty(d)}</option>)}</select></label>
          <label><span className="mb-1.5 block font-semibold">Start time</span><select className="field" value={time} onChange={(e) => (e.target.value ? find(date || days[0], e.target.value) : find(null))}><option value="">Any time</option>{Array.from({ length: 24 }, (_, i) => (i + 6) % 24).map((h) => <option key={h} value={h} disabled={date === days[0] && h <= nowHour()}>{clock(`${h}:00`)}</option>)}</select></label>
          {finding && <button className="btn btn-line max-sm:col-span-2" onClick={() => find(null)}><X className="size-5" aria-hidden="true" />Clear time</button>}
        </div>
        <div className="flex gap-3 max-[359px]:flex-col">
          <label className="relative min-w-0 flex-1"><span className="sr-only">Search by name or area</span><Search className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-mist" aria-hidden="true" />
            <input type="search" className="field !pl-12" placeholder="Search by name or area" value={text} maxLength={100} onChange={(e) => setText(e.target.value)} /></label>
          <select className="field min-[360px]:!w-[38%] lg:!w-60" aria-label="Sort by" value={sort} onChange={(e) => set('sort', e.target.value === 'default' ? '' : e.target.value)}>{Object.entries(SORTS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        </div>
        <div className="rail -mx-5 mt-4 !gap-2 scroll-px-5 px-5 sm:mx-0 sm:flex-wrap sm:px-0" role="group" aria-label="Sport">
          {[['', 'All sports'], ...Object.entries(SPORTS)].map(([k, v]) => <button key={k} className="chip" aria-pressed={sport === k} onClick={() => set('sport', k)}>{v}</button>)}
          {saved.data && <button className="chip" aria-pressed={only} onClick={() => set('saved', only ? '' : '1')}><Heart className="size-4" aria-hidden="true" />Saved</button>}
        </div>
        <p className="mt-6 text-mist" role="status">{!list ? 'Loading turfs' : finding ? `${plural(list.length, 'turf')} free on ${pretty(date)} at ${clock(`${time}:00`)}` : plural(list.length, 'turf')}</p>
        {query.error && !query.data ? <div className="mt-6"><Problem error={query.error} retry={query.refetch} /></div>
          : list?.length === 0 ? <Empty title={only && !saved.data?.length ? 'No saved turfs yet' : finding ? 'Nothing free then' : 'No turf matches'} action={<button className="btn btn-main" onClick={reset}>Clear search</button>}>{only && !saved.data?.length ? 'Press the heart on a turf to keep it here.' : finding ? 'Try an hour earlier or later, or another day.' : 'Try a wider area, such as "Dhaka", or another sport.'}</Empty>
          : <ul className={`mt-6 grid gap-x-6 gap-y-12 transition-opacity sm:grid-cols-2 lg:grid-cols-3 ${query.isPlaceholderData ? 'opacity-50' : ''}`}>
              {list ? list.map((t, i) => <li key={t.turf_id}><TurfCard turf={t} first={i === 0} /></li>) : Array.from({ length: 6 }, (_, i) => <li key={i}><div className="skeleton aspect-[4/3]" /><div className="skeleton mt-4 h-6 w-2/3" /><div className="skeleton mt-3 h-5 w-1/2" /></li>)}
            </ul>}
      </section>
    </>
  );
}
