import { BarChart, months } from '../../components/bar-chart.jsx';
import { Problem, useTitle } from '../../components/ui.jsx';
import { day, stamp, taka } from '../../lib/format.js';
import { Head } from '../app/shell.jsx';
import { METHODS } from './bookings.jsx';
import { useOwner } from './shell.jsx';

export default function Money() {
  useTitle('Money');
  const { data, error, refetch } = useOwner('payments');
  if (!data) return <><Head title="Money" />{error ? <Problem error={error} retry={refetch} /> : <div className="skeleton h-96" />}</>;
  const s = data.stats;
  const place = (p) => (p.tournament_name ? `${p.tournament_name} at ${p.turf_name}` : p.turf_name);
  return (
    <>
      <Head title="Money" />
      <section className="grid gap-8 rounded-3xl bg-night-2 p-6 sm:p-8 md:grid-cols-[1fr_auto] md:items-end">
        <div><p className="text-mist">Earned this month</p><p className="display mt-2 text-[clamp(3.6rem,9vw,6.5rem)]">{taka(s.this_month)}</p></div>
        <dl className="flex flex-wrap gap-x-10 gap-y-4">{[['Today', s.today], ['This week', s.this_week], ['All time', s.total]].map(([k, v]) => <div key={k} className="flex flex-col-reverse"><dt className="text-mist">{k}</dt><dd className="num text-3xl">{taka(v)}</dd></div>)}</dl>
      </section>
      {s.refunds_due > 0 && <section className="mt-12"><h2 className="title text-3xl">Refunds to pay back, {taka(s.refunds_due)}</h2><p className="mt-1 text-mist">Bookings and teams that were declined or cancelled after paying.</p>
        <ul className="mt-4 border-t border-line">{data.refunds.map((p) => <li key={p.payment_id} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 border-b border-line py-4"><div className="min-w-0 flex-1 basis-56 wrap-anywhere"><p className="font-semibold">{p.customer_name}{p.customer_phone && <a className="link ml-3 inline-block py-1 font-normal" href={`tel:${p.customer_phone}`}>{p.customer_phone}</a>}</p><p className="text-mist">{place(p)}, {day(p.play_date)}</p></div><p className="num text-2xl text-amber">{taka(p.amount)}</p></li>)}</ul></section>}
      <section className="mt-12"><h2 className="title mb-6 text-3xl">Last six months</h2><BarChart label="Money earned each month" data={months(data.monthly, 'amount')} format={taka} /></section>
      <section className="mt-20"><h2 className="title text-3xl">Latest payments</h2>
        {!data.recent.length ? <p className="mt-3 text-mist">Payments show up here after your first booking.</p>
          : <ul className="mt-4 border-t border-line">{data.recent.map((p) => (
            <li key={p.payment_id} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 border-b border-line py-4">
              <div className="min-w-0 flex-1 basis-56 wrap-anywhere"><p className="font-semibold">{p.customer_name}</p><p className="text-mist">{place(p)}</p></div>
              <div className="text-right"><p className="num text-2xl">{taka(p.amount)}</p><p className="text-[0.95rem] text-mist">{p.purpose === 'advance' ? 'Advance' : METHODS[p.method] ?? 'At the venue'}, {stamp(p.completed_at)}</p></div></li>))}</ul>}
      </section>
    </>
  );
}
