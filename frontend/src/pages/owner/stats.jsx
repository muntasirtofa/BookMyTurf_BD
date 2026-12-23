import { keepPreviousData } from '@tanstack/react-query';
import { useState } from 'react';
import { BarChart, BarList, months } from '../../components/bar-chart.jsx';
import { Field, Problem, useTitle } from '../../components/ui.jsx';
import { plural, stamp } from '../../lib/format.js';
import { Head } from '../app/shell.jsx';
import { useOwner } from './shell.jsx';

export default function Stats() {
  useTitle('Ratings and stats');
  const [turf, setTurf] = useState('');
  const turfs = useOwner('turfs'), { data: s, error, refetch } = useOwner(`stats${turf}`, `/owner/stats${turf && `?turf_id=${turf}`}`, { placeholderData: keepPreviousData });
  const rated = s?.review_count > 0;
  return (
    <>
      <Head title="Ratings and stats" action={turfs.data?.length > 1 && <Field label="Turf" as="select" className="w-full sm:w-64" value={turf} onChange={(e) => setTurf(e.target.value)}><option value="">All turfs</option>{turfs.data.map((t) => <option key={t.turf_id} value={t.turf_id}>{t.name}</option>)}</Field>} />
      {error ? <Problem error={error} retry={refetch} /> : !s ? <div className="skeleton h-96" /> : <>
        <dl className="grid grid-cols-2 gap-x-8 gap-y-6 rounded-3xl bg-night-2 p-6 sm:grid-cols-4 sm:p-8">{[['Average rating', rated ? Number(s.average_rating).toFixed(1) : 'None yet'], ['Gave 4 or 5 stars', rated ? `${Number(s.satisfaction)}%` : 'None yet'], ['Bookings', s.total_bookings], ['Customers', s.active_customers]].map(([k, v]) => <div key={k} className="flex flex-col-reverse justify-end"><dt className="text-mist">{k}</dt><dd className={`num ${v === 'None yet' ? 'py-2 text-2xl' : 'text-5xl'}`}>{v}</dd></div>)}</dl>
        <div className="mt-12 grid gap-x-14 gap-y-20 xl:grid-cols-2">
          <section><h2 className="title mb-6 text-3xl">Matches by month</h2><BarChart label="Bookings each month, by match date" data={months(s.booking_trend, 'count')} /></section>
          <section><h2 className="title mb-6 text-3xl">Stars given</h2><BarList label="Reviews for each number of stars" data={[...s.rating_distribution].reverse().map((r) => ({ name: plural(r.stars, 'star'), value: r.count }))} /></section>
        </div>
        <section className="mt-20"><h2 className="title text-3xl">Latest reviews</h2>
          {!s.recent_reviews.length ? <p className="mt-3 text-mist">Players can review a turf after they have played there.</p> : <ul className="mt-4 border-t border-line">{s.recent_reviews.map((r, i) => <li key={i} className="border-b border-line py-5"><div className="flex flex-wrap justify-between gap-2"><h3 className="font-semibold">{r.user_name} at {r.turf_name}</h3><p className="text-mist">{r.rating} of 5, {stamp(r.created_at)}</p></div><p className="mt-1.5 max-w-prose wrap-anywhere">{r.comment}</p></li>)}</ul>}</section></>}
    </>
  );
}
