import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { BellRing, QrCode, UsersRound, X } from 'lucide-react';
import { BOOKING_STATUS, MatchTicket } from '../../components/booking-ticket.jsx';
import { Confirm, ReviewDialog } from '../../components/dialogs.jsx';
import { MatchPass } from '../../components/match-pass.jsx';
import { SplitDialog } from '../../components/split.jsx';
import { Empty, Problem, useTitle } from '../../components/ui.jsx';
import { api, goToPayment, post } from '../../lib/api.js';
import { day, hour, taka } from '../../lib/format.js';
import { Head, Tabs } from './shell.jsx';

const TEAM_STATUS = { awaiting_payment: 'Waiting for payment', pending: 'Waiting for approval', confirmed: 'Confirmed', cancelled: 'Cancelled', expired: 'Not paid in time' };
const label = (b) => (b.status === 'reserved' && b.event_full ? 'Full, waiting for your payment' : b.status === 'confirmed' && !b.upcoming ? 'Played' : BOOKING_STATUS[b.status]);

function Money({ b, total }) {
  if (b.refunded > 0) return <p>{taka(b.refunded)} refunded</p>;
  if (b.refund_due > 0) return <p>{taka(b.refund_due)} refund due</p>;
  if (b.status === 'cancelled' || b.status === 'expired') return b.paid > 0 ? <p>{taka(b.paid)} kept by the venue</p> : null;
  if (b.fully_paid) return <p>{taka(total)}, fully paid</p>;
  return <p>{taka(b.paid)} of {taka(total)} paid{b.paid > 0 && total > b.paid && `, ${taka(total - b.paid)} at the venue`}</p>;
}
const Code = ({ children }) => children && <p className="mt-3">Your code <span className="num block text-5xl tracking-wider">{children}</span></p>;

const LOSS = (b) => ({ awaiting_payment: 'You have not paid yet, so there is nothing to refund. The slot opens up for others.', reserved: 'Everyone who joined is told, and the slot opens up for others.', pending: `Your advance of ${taka(b.paid)} is marked for refund.`, confirmed: `The owner has already approved this booking, so the venue keeps your advance of ${taka(b.paid)}.` })[b.status];

function Watching() {
  const qc = useQueryClient(), { data } = useQuery({ queryKey: ['alerts'], queryFn: () => api('/players/me/alerts') });
  const drop = useMutation({ mutationFn: (a) => api(`/players/me/alerts/${a.slot_id}?day=${a.play_date}`, { method: 'DELETE' }), onSettled: () => qc.invalidateQueries({ queryKey: ['alerts'] }) });
  if (!data?.length) return null;
  return (
    <section className="mt-6"><h2 className="title flex items-center gap-2 text-2xl"><BellRing className="size-5 text-amber" aria-hidden="true" />Waiting for a free slot</h2>
      <ul className="mt-2 border-t border-line">{data.map((a) => <li key={`${a.slot_id}${a.play_date}`} className="flex items-center justify-between gap-4 border-b border-line py-2"><Link className="link min-w-0 py-2 wrap-anywhere" to={`/turfs/${a.turf_id}?day=${a.play_date}`}>{a.turf_name}, {day(a.play_date)} at {hour(a.start_time)}</Link><button className="grid size-11 flex-none place-items-center rounded-full hover:bg-night-3" aria-label={`Stop waiting for ${a.turf_name}, ${day(a.play_date)} at ${hour(a.start_time)}`} onClick={() => drop.mutate(a)}><X className="size-5" /></button></li>)}</ul></section>
  );
}

export default function Bookings() {
  useTitle('My bookings');
  const [params, setParams] = useSearchParams();
  const tab = ['past', 'teams'].includes(params.get('tab')) ? params.get('tab') : 'upcoming';
  const qc = useQueryClient(), navigate = useNavigate();
  const bookings = useQuery({ queryKey: ['bookings'], queryFn: () => api('/bookings'), staleTime: 0, refetchInterval: 30_000 });
  const teams = useQuery({ queryKey: ['teams'], queryFn: () => api('/tournaments/registrations'), staleTime: 0 });
  const pay = useMutation({ mutationFn: (path) => post(`${path}/pay`), onSuccess: (r) => goToPayment(r.redirect_url, navigate), onError: () => { bookings.refetch(); teams.refetch(); } });
  const shared = useQuery({ queryKey: ['bookings', 'shared'], queryFn: () => api('/bookings/shared') });
  const [stop, setStop] = useState(null), [review, setReview] = useState(null), [pass, setPass] = useState(null), [split, setSplit] = useState(null);
  const q = tab === 'teams' ? teams : bookings;
  const soon = bookings.data?.filter((b) => b.upcoming).reverse(), past = bookings.data?.filter((b) => !b.upcoming);
  const list = tab === 'teams' ? teams.data : tab === 'past' ? past : soon;
  const empty = { upcoming: ['Nothing booked', 'Pick a turf and a free slot to get playing.', '/turfs', 'Find a turf'], past: ['No past matches', 'Matches you have played or cancelled end up here.'], teams: ['No teams registered', 'Join a tournament with your team and follow it here.', '/app/feed?tab=tournaments', 'See tournaments'] }[tab];
  return (
    <>
      <Head title="My bookings" />
      <Tabs label="Bookings" value={tab} onChange={(t) => setParams(t === 'upcoming' ? {} : { tab: t }, { replace: true, preventScrollReset: true })} tabs={[['upcoming', 'Upcoming'], ['past', 'Past'], ['teams', 'Tournament teams']]} />
      <div className="mt-6 grid gap-5"><Problem error={pay.error} />
        {q.error && !q.data ? <Problem error={q.error} retry={q.refetch} /> : !list ? <><div className="skeleton h-44" /><div className="skeleton h-44" /></>
          : !list.length && !(tab === 'upcoming' && shared.data?.length) ? <Empty title={empty[0]} action={empty[2] && <Link to={empty[2]} className="btn btn-main">{empty[3]}</Link>}>{empty[1]}</Empty>
          : tab === 'teams' ? list.map((r) => (
            <MatchTicket key={r.reg_id} date={r.play_date} time={r.start_time} title={r.team_name} venue={`${r.tournament_name} at ${r.turf_name}`} faded={!['awaiting_payment', 'pending', 'confirmed'].includes(r.status)}>
              <div className="mt-4 flex flex-wrap items-end justify-between gap-4"><div><p className="font-semibold">{TEAM_STATUS[r.status] ?? r.status}</p><Money b={r} total={r.entry_fee} />{r.status === 'confirmed' && <Code>{r.reg_code}</Code>}</div>
                {r.status === 'awaiting_payment' && <button className="btn btn-main" disabled={pay.isPending} onClick={() => pay.mutate(`/tournaments/registrations/${r.reg_id}`)}>Pay now</button>}</div>
            </MatchTicket>))
          : list.map((b) => (
            <MatchTicket key={b.booking_id} date={b.play_date} time={b.start_time} title={b.event_name ?? b.turf_name} venue={b.event_name ? b.turf_name : b.location} faded={!b.upcoming}>
              <div className="mt-4 flex flex-wrap items-end justify-between gap-4">
                <div><p className="font-semibold">{label(b)}</p><Money b={b} total={b.total_price} />{b.upcoming && b.status === 'confirmed' && <Code>{b.booking_code}</Code>}{b.guests.length > 0 && <p className="mt-3">With {b.guests.map((g) => g.name.split(' ')[0]).join(', ')}{b.upcoming && `. ${b.guests.filter((g) => g.paid).length} of ${b.guests.length} paid you back`}</p>}</div>
                <div className="flex flex-wrap gap-2">
                  {b.status === 'awaiting_payment' && <button className="btn btn-main" disabled={pay.isPending} onClick={() => pay.mutate(`/bookings/${b.booking_id}`)}>Pay now</button>}
                  {b.event_id && b.upcoming && <Link className="btn bg-night text-chalk hover:bg-night-3" to={`/app/feed?event=${b.event_id}`}>Open game</Link>}
                  {b.upcoming && b.status === 'confirmed' && <button className="btn bg-night text-chalk hover:bg-night-3" onClick={() => setPass(b)}><QrCode className="size-5" aria-hidden="true" />Match pass</button>}
                  {b.upcoming && !b.event_id && ['pending', 'confirmed'].includes(b.status) && <button className="btn btn-line" onClick={() => setSplit(b)}><UsersRound className="size-5" aria-hidden="true" />Split the cost</button>}
                  {b.upcoming && <button className="btn btn-line" onClick={() => setStop(b)}>Cancel</button>}
                  {!b.upcoming && b.status === 'confirmed' && !b.reviewed && <button className="btn btn-line" onClick={() => setReview(b)}>Review turf</button>}
                  {!b.upcoming && !b.event_id && <Link className="btn btn-line" to={`/turfs/${b.turf_id}`}>Book again</Link>}
                </div>
              </div>
            </MatchTicket>))}
        {tab === 'upcoming' && shared.data?.map((m) => (
          <MatchTicket key={`s${m.booking_id}`} date={m.play_date} time={m.start_time} title={m.turf_name} venue={`${m.host_name} booked this`}>
            <p className="mt-4 font-semibold">{m.status === 'confirmed' ? 'Confirmed' : 'Waiting for approval'}</p><p>{m.paid ? `You paid your ${taka(m.share)} share` : `Your share is ${taka(m.share)}. Pay it to ${m.host_name.split(' ')[0]}.`}</p>
          </MatchTicket>))}
      </div>
      {tab === 'upcoming' && <Watching />}
      <Confirm open={!!stop} onClose={() => setStop(null)} title="Cancel this booking?" yes="Yes, cancel it" no="Keep it" run={async () => { try { await post(`/bookings/${stop.booking_id}/cancel`); } finally { for (const k of ['bookings', 'events', 'slots']) qc.invalidateQueries({ queryKey: [k] }); } }}>{stop && LOSS(stop)}</Confirm>
      <MatchPass match={pass} onClose={() => setPass(null)} />
      <SplitDialog booking={split && (bookings.data?.find((b) => b.booking_id === split.booking_id) ?? split)} onClose={() => setSplit(null)} />
      <ReviewDialog name={review?.turf_name ?? ''} path={`/turfs/${review?.turf_id}/reviews`} open={!!review} onClose={() => setReview(null)} />
    </>
  );
}
