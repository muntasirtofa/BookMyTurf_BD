import { keepPreviousData, useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { BarChart, BarList, months } from '../../components/bar-chart.jsx';
import { busiest, Heatmap, slotName } from '../../components/heatmap.jsx';
import { Dialog, Field, Problem, useTitle } from '../../components/ui.jsx';
import { api } from '../../lib/api.js';
import { plural, stamp, taka } from '../../lib/format.js';
import { Head } from '../app/shell.jsx';
import { Link } from 'react-router';
import { useOwner, useRefresh } from './shell.jsx';

/** Advice drawn from the owner's own numbers. */
function tips(i, turfs) {
  const out = [], best = busiest(i.heat), quiet = i.hours.map((h) => [h, i.heat.filter((c) => c.hour === h).reduce((n, c) => n + c.used, 0)]).sort((a, b) => a[1] - b[1])[0];
  const total = i.heat.reduce((n, c) => n + c.used, 0);
  if (total < 10) return out;
  if (best && turfs.some((t) => !t.peak_price)) out.push([`${slotName(best)} is your busiest time.`, 'A busy-hours price would earn you more.', '/owner/turfs', 'Set prices']);
  if (quiet && quiet[1] < total / i.hours.length / 2 && turfs.some((t) => !t.last_minute_off)) out.push([`Slots at ${slotName({ dow: 0, hour: quiet[0] }).split(' at ')[1]} are often empty.`, 'A last-minute discount can fill them.', '/owner/turfs', 'Set a discount']);
  if (i.cancelled > 2 && i.cancelled / (i.cancelled + i.matches) > 0.15) out.push([`${Math.round((100 * i.cancelled) / (i.cancelled + i.matches))}% of paid bookings were cancelled.`, 'Approving faster gives players less time to change their mind.', '/owner/bookings', 'See bookings']);
  if (i.customers >= 5 && i.returning_customers / i.customers < 0.3) out.push(['Most customers came only once.', 'A coupon could bring them back.', '/owner/coupons', 'Make a coupon']);
  return out;
}

function Insights({ turf, turfs }) {
  const { data: i, error, refetch } = useOwner(`insights${turf}`, `/owner/insights${turf && `?turf_id=${turf}`}`, { placeholderData: keepPreviousData });
  if (error) return <Problem error={error} retry={refetch} />;
  if (!i) return <div className="skeleton h-80" />;
  const advice = tips(i, turfs);
  return (
    <section className="mt-14"><h2 className="title text-3xl">The last 90 days</h2>
      <dl className="mt-6 grid grid-cols-2 gap-x-8 gap-y-6 lg:grid-cols-4">{[['of your slots were used', `${i.occupancy}%`], ['of customers came back', i.customers ? `${Math.round((100 * i.returning_customers) / i.customers)}%` : 'None yet'], ['matches in the next 7 days', i.next_week], ['booked for those days', taka(i.next_week_value)]].map(([k, v]) => <div key={k} className="flex flex-col-reverse justify-end border-t border-line pt-4"><dt className="text-mist">{k}</dt><dd className={`num ${v === 'None yet' ? 'py-1.5 text-2xl' : 'text-4xl'}`}>{v}</dd></div>)}</dl>
      {advice.length > 0 && <ul className="mt-8 grid gap-3">{advice.map(([what, why, to, act]) => <li key={what} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 rounded-2xl bg-night-2 p-5"><p className="min-w-0 flex-1 basis-64"><strong className="block">{what}</strong>{why}</p><Link className="btn btn-line btn-small" to={to}>{act}</Link></li>)}</ul>}
      <h3 className="title mt-12 mb-5 text-2xl">When people play</h3><Heatmap heat={i.heat} hours={i.hours} unit="booking" units="bookings" /></section>
  );
}

function Reply({ r, done }) {
  const [reply, setReply] = useState(r.owner_reply ?? ''), refresh = useRefresh();
  const send = useMutation({ mutationFn: () => api(`/owner/reviews/${r.review_id}/reply`, { method: 'PUT', body: { reply } }), onSuccess: () => { refresh(); done(); } });
  return <form className="grid gap-5" onSubmit={(e) => { e.preventDefault(); send.mutate(); }}><p className="wrap-anywhere"><strong>{r.user_name}</strong>, {r.rating} of 5: {r.comment}</p><Field label="Your reply, shown on the turf page" as="textarea" required maxLength={1000} value={reply} onChange={(e) => setReply(e.target.value)} /><Problem error={send.error} /><button className="btn btn-main" disabled={!reply.trim() || send.isPending}>{send.isPending ? 'Saving' : 'Post reply'}</button></form>;
}

export default function Stats() {
  useTitle('Ratings and stats');
  const [turf, setTurf] = useState(''), [reply, setReply] = useState(null);
  const turfs = useOwner('turfs'), { data: s, error, refetch } = useOwner(`stats${turf}`, `/owner/stats${turf && `?turf_id=${turf}`}`, { placeholderData: keepPreviousData });
  const rated = s?.review_count > 0;
  return (
    <>
      <Head title="Ratings and stats" action={turfs.data?.length > 1 && <Field label="Turf" as="select" className="w-full sm:w-64" value={turf} onChange={(e) => setTurf(e.target.value)}><option value="">All turfs</option>{turfs.data.map((t) => <option key={t.turf_id} value={t.turf_id}>{t.name}</option>)}</Field>} />
      {error ? <Problem error={error} retry={refetch} /> : !s ? <div className="skeleton h-96" /> : <>
        <dl className="grid grid-cols-2 gap-x-8 gap-y-6 rounded-3xl bg-night-2 p-6 sm:grid-cols-4 sm:p-8">{[['Average rating', rated ? Number(s.average_rating).toFixed(1) : 'None yet'], ['Gave 4 or 5 stars', rated ? `${Number(s.satisfaction)}%` : 'None yet'], ['Bookings', s.total_bookings], ['Customers', s.active_customers]].map(([k, v]) => <div key={k} className="flex flex-col-reverse justify-end"><dt className="text-mist">{k}</dt><dd className={`num ${v === 'None yet' ? 'py-2 text-2xl' : 'text-5xl'}`}>{v}</dd></div>)}</dl>
        {turfs.data && <Insights turf={turf} turfs={turf ? turfs.data.filter((t) => String(t.turf_id) === turf) : turfs.data} />}
        <div className="mt-16 grid gap-x-14 gap-y-20 xl:grid-cols-2">
          <section><h2 className="title mb-6 text-3xl">Matches by month</h2><BarChart label="Bookings each month, by match date" data={months(s.booking_trend, 'count')} /></section>
          <section><h2 className="title mb-6 text-3xl">Stars given</h2><BarList label="Reviews for each number of stars" data={[...s.rating_distribution].reverse().map((r) => ({ name: plural(r.stars, 'star'), value: r.count }))} /></section>
        </div>
        <section className="mt-20"><h2 className="title text-3xl">Latest reviews</h2>
          {!s.recent_reviews.length ? <p className="mt-3 text-mist">Players can review a turf after they have played there.</p> : <ul className="mt-4 border-t border-line">{s.recent_reviews.map((r) => <li key={r.review_id} className="border-b border-line py-5"><div className="flex flex-wrap justify-between gap-2"><h3 className="font-semibold">{r.user_name} at {r.turf_name}</h3><p className="text-mist">{r.rating} of 5, {stamp(r.created_at)}</p></div><p className="mt-1.5 max-w-prose wrap-anywhere">{r.comment}</p>{r.owner_reply && <p className="mt-3 max-w-prose rounded-xl bg-night-2 px-4 py-3 wrap-anywhere"><span className="font-semibold">You:</span> {r.owner_reply}</p>}<button className="link mt-1 py-2 text-mist" aria-label={`${r.owner_reply ? 'Edit your reply to' : 'Reply to'} ${r.user_name}`} onClick={() => setReply(r)}>{r.owner_reply ? 'Edit reply' : 'Reply'}</button></li>)}</ul>}</section></>}
      <Dialog open={!!reply} onClose={() => setReply(null)} title="Reply to a review">{reply && <Reply r={reply} done={() => setReply(null)} />}</Dialog>
    </>
  );
}
