import { keepPreviousData, useMutation } from '@tanstack/react-query';
import { ArrowDownRight, ArrowUpRight, CalendarCheck, Download, Gamepad2, Star, UserPlus } from 'lucide-react';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { BarList } from '../../components/bar-chart.jsx';
import { busiest, Heatmap, slotName } from '../../components/heatmap.jsx';
import { TrendChart } from '../../components/trend-chart.jsx';
import { Problem, useTitle } from '../../components/ui.jsx';
import { api } from '../../lib/api.js';
import { saveCsv } from '../../lib/files.js';
import { ago, day, plural, SPORTS, taka, today } from '../../lib/format.js';
import { Head, Tabs } from '../app/shell.jsx';
import { METHODS } from '../owner/bookings.jsx';
import { useAdmin } from './shell.jsx';

const RANGES = [['7', '7 days'], ['30', '30 days'], ['90', '90 days'], ['365', '1 year']];
const short = (n) => (n >= 1e6 ? `${+(n / 1e6).toFixed(1)}M` : n >= 1000 ? `${+(n / 1000).toFixed(1)}k` : String(+n.toFixed(1)));
const METRICS = { collected: ['Money collected', taka, (n) => `৳${short(n)}`], bookings: ['Bookings', String, short], players: ['New players', String, short] };
const pct = (a, b) => (b > 0 ? Math.round((100 * a) / b) : 0);

/** How a figure moved against the period before. `flip` is for figures that are better when they fall. */
function Change({ now, before, flip }) {
  const a = Number(now), b = Number(before);
  if (a === b) return <span className="text-mist">same as before</span>;
  if (!b) return <span className="text-mist">nothing before</span>;
  const up = a > b, Icon = up ? ArrowUpRight : ArrowDownRight;
  return <span className={`inline-flex items-center gap-0.5 font-semibold ${up !== !!flip ? 'text-lit' : 'text-bad'}`}><Icon className="size-4" aria-hidden="true" />{Math.abs(Math.round((100 * (a - b)) / b))}%<span className="sr-only"> {up ? 'more' : 'less'} than the period before</span></span>;
}

function ToDo() {
  const { data: a, error, refetch } = useAdmin('attention');
  if (error) return <Problem error={error} retry={refetch} />;
  if (!a) return <div className="skeleton h-14" />;
  const list = [
    [a.reports, plural(a.reports, 'open report'), '/admin/reports'], [a.messages, plural(a.messages, 'unanswered message'), '/admin/messages'],
    [a.slow_approvals, `${plural(a.slow_approvals, 'booking')} waiting over a day for approval`], [a.refunds, `${taka(a.refund_amount)} in refunds not sent back yet`], [a.low_rated, `${plural(a.low_rated, 'turf')} rated below 3 stars`],
  ].filter(([n]) => n > 0);
  if (!list.length) return <p className="rounded-2xl bg-turf/30 px-5 py-3.5 font-semibold">Nothing needs you right now.</p>;
  return <section aria-label="Needs attention" className="rounded-2xl border-[1.5px] border-amber px-5 py-3"><ul className="flex flex-wrap gap-x-8">{list.map(([, text, to]) => <li key={text} className="py-1.5">{to ? <Link className="link font-semibold" to={to}>{text}</Link> : text}</li>)}</ul></section>;
}

function highlights(d) {
  const out = [], best = busiest(d.heat), top = d.turfs[0], money = Number(d.now.collected), all = d.now.bookings;
  if (best) out.push(`${slotName(best)} is the busiest time, with ${plural(best.used, 'match', 'matches')}.`);
  if (money > 0 && Number(top?.collected) > 0) out.push(`${top.name} brought in ${pct(top.collected, money)}% of all the money.`);
  const last = d.ahead.filter((a) => a.days <= 1).reduce((n, a) => n + a.count, 0), known = d.ahead.reduce((n, a) => n + a.count, 0);
  if (known) out.push(`${pct(last, known)}% of bookings are made on the same day or the day before.`);
  if (d.loyal.customers) out.push(`${pct(d.loyal.returning_customers, d.loyal.customers)}% of customers booked more than once.`);
  if (all && d.now.cancel_rate > 10) out.push(`${d.now.cancel_rate}% of paid bookings were cancelled, which is high.`);
  return out;
}

const SORTS = { collected: 'Money', bookings: 'Bookings', occupancy: 'Slots used', avg_rating: 'Rating' };
function Turfs({ turfs }) {
  const [sort, setSort] = useState('collected'), [all, setAll] = useState(false);
  const list = [...turfs].sort((a, b) => Number(b[sort]) - Number(a[sort])), top = Math.max(...turfs.map((t) => Number(t[sort])), 1);
  return (
    <section className="mt-20"><div className="flex flex-wrap items-end justify-between gap-4"><h2 className="title text-3xl">How each turf is doing</h2><Tabs label="Sort turfs by" value={sort} onChange={setSort} tabs={Object.entries(SORTS)} /></div>
      <div className="mt-5 overflow-x-auto" tabIndex={0} role="region" aria-label="Turfs"><table className="w-full min-w-[720px] text-left"><thead><tr className="text-mist">{['Turf', 'Money', 'Bookings', 'Cancelled', 'Slots used', 'Rating'].map((h, i) => <th key={h} className={`border-b border-line py-2 font-medium ${i ? 'pl-5 text-right' : ''}`}>{h}</th>)}</tr></thead>
        <tbody>{list.slice(0, all ? undefined : 8).map((t) => (
          <tr key={t.turf_id} className="border-b border-line"><td className="py-3.5"><Link className="font-semibold hover:underline" to={`/turfs/${t.turf_id}`}>{t.name}</Link><span className="block text-[0.95rem] text-mist">{t.business_name}</span><span aria-hidden="true" className="mt-1.5 block h-1.5 max-w-64 rounded-full bg-night-3"><span className="block h-full rounded-full bg-lit" style={{ width: `${(Number(t[sort]) / top) * 100}%` }} /></span></td>
            {[taka(t.collected), t.bookings, t.cancelled, `${t.occupancy}%`, t.review_count ? `${Number(t.avg_rating).toFixed(1)} (${t.review_count})` : 'None'].map((v, i) => <td key={i} className="num pl-5 text-right text-xl whitespace-nowrap">{v}</td>)}</tr>))}</tbody></table></div>
      {list.length > 8 && <button className="btn btn-line btn-small mt-5" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${list.length}`}</button>}</section>
  );
}

const ICONS = { signup: UserPlus, payment: CalendarCheck, review: Star, game: Gamepad2 };
function Activity() {
  const { data, error, refetch } = useAdmin('activity', { refetchInterval: 60_000 });
  return (
    <section><h2 className="title text-3xl">Happening now</h2>{error && !data ? <Problem error={error} retry={refetch} /> : !data ? <div className="skeleton mt-4 h-80" /> : !data.length ? <p className="mt-3 text-mist">Sign-ups, payments, games and reviews show up here.</p>
      : <ol className="mt-4 border-t border-line">{data.map((a, i) => { const Icon = ICONS[a.kind]; return <li key={i} className="flex gap-3 border-b border-line py-3"><Icon className="mt-1 size-4.5 flex-none text-mist" aria-hidden="true" /><p className="min-w-0 flex-1 wrap-anywhere"><strong>{a.who}</strong> {a.what}</p><span className="flex-none text-[0.95rem] text-mist">{ago(a.at)}</span></li>; })}</ol>}</section>
  );
}

function Export() {
  const file = useMutation({ mutationFn: (kind) => api(`/admin/export/${kind}`), onSuccess: (rows, kind) => saveCsv(`bookmyturf-${kind}-${today()}.csv`, rows) });
  return <section className="mt-20 flex flex-wrap items-center gap-3 border-t border-line pt-6"><p className="mr-2 font-semibold">Download for Excel</p>{['bookings', 'payments', 'users'].map((k) => <button key={k} className="btn btn-line btn-small" disabled={file.isPending} onClick={() => file.mutate(k)}><Download className="size-4" aria-hidden="true" />{k[0].toUpperCase() + k.slice(1)}</button>)}<p role="status" className="text-mist">{file.isSuccess && !file.data.length && 'There is nothing to download yet.'}</p><Problem error={file.error} /></section>;
}

export default function Overview() {
  useTitle('Overview');
  const [params, setParams] = useSearchParams(), days = RANGES.some(([k]) => k === params.get('days')) ? params.get('days') : '30';
  const [metric, setMetric] = useState('collected');
  const { data: d, error, refetch, isPlaceholderData } = useAdmin(`analytics?days=${days}`, { placeholderData: keepPreviousData });
  const head = <Head title="Overview" action={<Tabs label="Period" value={days} onChange={(k) => setParams(k === '30' ? {} : { days: k }, { replace: true, preventScrollReset: true })} tabs={RANGES} />} />;
  if (!d) return <>{head}{error ? <Problem error={error} retry={refetch} /> : <div className="skeleton h-[40rem]" />}</>;
  const { now, before, funnel: f } = d, [name, format, axis] = METRICS[metric];
  const trend = d.trend.map((t, i) => {
    const long = { day: 'numeric', month: 'long', year: 'numeric' }, last = i === d.trend.length - 1 && d.step !== 'day';
    return { value: Number(t[metric]), name: day(t.at, d.step === 'month' ? { month: 'short' } : { day: 'numeric', month: 'short' }),
      full: (d.step === 'month' ? day(t.at, { month: 'long', year: 'numeric' }) : d.step === 'week' ? `Week of ${day(t.at, long)}` : day(t.at, { weekday: 'long', ...long })) + (last ? ', so far' : '') };
  });
  const figures = [['Bookings', now.bookings, now.bookings, before.bookings], ['Value of bookings', taka(now.booked_value), now.booked_value, before.booked_value], ['Average booking', taka(now.average_value), now.average_value, before.average_value], ['Cancelled', `${now.cancel_rate}%`, now.cancel_rate, before.cancel_rate, true],
    ['Players who booked', now.active_players, now.active_players, before.active_players], ['New players', now.new_players, now.new_players, before.new_players], ['New owners', now.new_owners, now.new_owners, before.new_owners], ['Slots used', `${now.occupancy}%`]];
  const steps = [['Started', f.started], ['Paid', f.paid], ['Approved', f.approved], ['Played', f.played]];
  const notes = highlights(d);
  return (
    <>
      {head}<ToDo />
      <div className={`transition-opacity ${isPlaceholderData ? 'opacity-50' : ''}`}>
        <section className="mt-6 rounded-3xl bg-night-2 p-5 sm:p-8">
          <div className="mb-8 flex flex-wrap items-end justify-between gap-x-8 gap-y-5"><div><p className="text-mist">Collected in {RANGES.find(([k]) => k === days)[1].replace('1 year', 'the last year')}</p><p className="display mt-2 text-[clamp(2.6rem,12vw,6rem)]">{taka(now.collected)}</p><p className="mt-2 text-mist">{Number(before.collected) > 0 ? <><Change now={now.collected} before={before.collected} /> against the {days} days before</> : 'There is nothing earlier to compare with yet.'}</p></div>
            <Tabs label="Chart shows" value={metric} onChange={setMetric} tabs={Object.entries(METRICS).map(([k, [n]]) => [k, n])} /></div>
          <TrendChart key={`${metric}${days}`} label={name} data={trend} format={format} axis={axis} />
        </section>
        <dl className="mt-10 grid grid-cols-2 gap-x-6 gap-y-7 lg:grid-cols-4">{figures.map(([k, v, a, b, flip]) => <div key={k} className="border-t border-line pt-4"><dt className="text-mist">{k}</dt><dd><span className="num mt-1 block text-[clamp(1.6rem,9vw,2.4rem)]">{v}</span><span className="text-[0.95rem]">{b === undefined ? <span className="text-mist">across all turfs</span> : <Change now={a} before={b} flip={flip} />}</span></dd></div>)}</dl>
        {notes.length > 0 && <section className="mown mt-14 rounded-3xl p-6 sm:p-8"><h2 className="title text-3xl">What stands out</h2><ul className="mt-4 grid gap-x-12 gap-y-3 text-lg md:grid-cols-2">{notes.map((n) => <li key={n}>{n}</li>)}</ul></section>}
        <section className="mt-16"><h2 className="title mb-5 text-3xl">When Dhaka plays</h2><Heatmap heat={d.heat} hours={Array.from({ length: 18 }, (_, i) => i + 6).concat([...new Set(d.heat.map((c) => c.hour))].filter((h) => h < 6)).sort((a, b) => a - b)} /></section>
        <div className="mt-16 grid gap-14 xl:grid-cols-2">
          <section><h2 className="title text-3xl">From click to match</h2><p className="mt-1 mb-5 text-mist">{f.started ? `${pct(f.paid, f.started)}% of started bookings are paid, ${pct(f.approved, f.paid)}% of those are approved.` : 'No bookings in this period.'}</p><BarList wide label="Bookings at each step" data={steps.map(([name, value]) => ({ name, value }))} /></section>
          <section><h2 className="title text-3xl">How far ahead people book</h2><p className="mt-1 mb-5 text-mist">{plural(d.next_week.bookings, 'match', 'matches')} worth {taka(d.next_week.value)} are booked for the next 7 days.</p><BarList wide label="Bookings by days ahead" data={['Same day', 'Day before', '2 days', '3 days', '4 or more'].map((name, i) => ({ name, value: d.ahead.find((a) => a.days === i)?.count ?? 0 }))} /></section>
          <section><h2 className="title mb-5 text-3xl">How people pay</h2>{d.methods.length ? <BarList wide label="Money by payment method" format={taka} data={d.methods.map((m) => ({ name: METHODS[m.name] ?? 'Online', value: Number(m.amount) }))} /> : <p className="text-mist">No payments in this period.</p>}</section>
          <section><h2 className="title mb-5 text-3xl">Games and tournaments started</h2>{d.sports.length ? <BarList wide label="Games by sport" data={d.sports.map((s) => ({ name: SPORTS[s.name], value: s.count }))} /> : <p className="text-mist">No games in this period.</p>}</section>
        </div>
        <Turfs turfs={d.turfs} />
        <div className="mt-20 grid gap-14 xl:grid-cols-[1.4fr_1fr]"><Activity />
          <section><h2 className="title text-3xl">All time</h2><dl className="mt-4 grid grid-cols-2 gap-6 border-t border-line pt-5">{[['Players', d.totals.players], ['Turf owners', d.totals.owners], ['Turfs', d.totals.turfs], ['Confirmed bookings', d.totals.matches]].map(([k, v]) => <div key={k} className="flex flex-col-reverse justify-end"><dt className="text-mist">{k}</dt><dd className="num text-5xl">{v.toLocaleString('en-US')}</dd></div>)}</dl></section></div>
        <Export />
      </div>
    </>
  );
}
