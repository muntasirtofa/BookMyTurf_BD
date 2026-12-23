import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { TurfCard } from '../components/turf-card.jsx';
import { Empty, PageHead, Problem, useTitle } from '../components/ui.jsx';
import { api } from '../lib/api.js';
import { plural, SPORTS } from '../lib/format.js';

const SORTS = { default: 'Default order', price_asc: 'Price: low to high', price_desc: 'Price: high to low', rating_desc: 'Rating: high to low', rating_asc: 'Rating: low to high' };

export default function Turfs() {
  useTitle('Turfs in Dhaka');
  const [params, setParams] = useSearchParams();
  const sport = params.get('sport') in SPORTS ? params.get('sport') : '', sort = params.get('sort') in SORTS ? params.get('sort') : 'default', q = (params.get('q') ?? '').slice(0, 100);
  const [text, setText] = useState(q);
  const set = (key, value) => setParams((p) => { value ? p.set(key, value) : p.delete(key); return p; }, { replace: true, preventScrollReset: true });
  useEffect(() => { if (text === q) return; const t = setTimeout(() => set('q', text.trim()), 300); return () => clearTimeout(t); }, [text]);
  const query = useQuery({
    queryKey: ['turfs', { q, sport, sort }], placeholderData: keepPreviousData,
    queryFn: ({ signal }) => api(`/turfs?${new URLSearchParams({ q, sort, ...(sport && { sport }) })}`, { signal }),
  });
  const reset = () => { setText(''); setParams({}); };
  return (
    <>
      <PageHead title="Turfs in Dhaka">Compare photos, prices and ratings, then pick a free slot.</PageHead>
      <section className="wrap pb-28" aria-label="Turf list">
        <div className="flex flex-col gap-3 lg:flex-row">
          <label className="relative flex-1"><span className="sr-only">Search by name or area</span><Search className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-mist" aria-hidden="true" />
            <input type="search" className="field !pl-12" placeholder="Search by name or area" value={text} maxLength={100} onChange={(e) => setText(e.target.value)} /></label>
          <select className="field lg:!w-60" aria-label="Sort by" value={sort} onChange={(e) => set('sort', e.target.value === 'default' ? '' : e.target.value)}>{Object.entries(SORTS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        </div>
        <div className="rail -mx-5 mt-4 !gap-2 scroll-px-5 px-5 sm:mx-0 sm:flex-wrap sm:px-0" role="group" aria-label="Sport">
          {[['', 'All sports'], ...Object.entries(SPORTS)].map(([k, v]) => <button key={k} className="chip" aria-pressed={sport === k} onClick={() => set('sport', k)}>{v}</button>)}
        </div>
        <p className="mt-6 text-mist" role="status">{query.data ? plural(query.data.length, 'turf') : 'Loading turfs'}</p>
        {query.error && !query.data ? <div className="mt-6"><Problem error={query.error} retry={query.refetch} /></div>
          : query.data?.length === 0 ? <Empty title="No turf matches" action={<button className="btn btn-main" onClick={reset}>Clear search</button>}>Try a wider area, such as "Dhaka", or another sport.</Empty>
          : <ul className={`mt-6 grid gap-x-6 gap-y-12 transition-opacity sm:grid-cols-2 lg:grid-cols-3 ${query.isPlaceholderData ? 'opacity-50' : ''}`}>
              {query.data ? query.data.map((t) => <li key={t.turf_id}><TurfCard turf={t} /></li>) : Array.from({ length: 6 }, (_, i) => <li key={i} className="skeleton aspect-[4/3.6]" />)}
            </ul>}
      </section>
    </>
  );
}
