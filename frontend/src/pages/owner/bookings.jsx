import { useMutation, useQuery } from '@tanstack/react-query';
import { CircleCheck, Phone, Search } from 'lucide-react';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { MatchTicket } from '../../components/booking-ticket.jsx';
import { Confirm } from '../../components/dialogs.jsx';
import { Dialog, Empty, Field, Problem, useTitle } from '../../components/ui.jsx';
import { api, post } from '../../lib/api.js';
import { day, hour, taka, today } from '../../lib/format.js';
import { Head, Tabs } from '../app/shell.jsx';
import { useBookings, useRefresh } from './shell.jsx';

export const METHODS = { cash: 'Cash', bkash: 'bKash', nagad: 'Nagad', rocket: 'Rocket', card: 'Card' };
const EMPTY = { waiting: ['Nothing to approve', 'New bookings land here once the player has paid the advance.'], upcoming: ['No upcoming matches', 'Bookings you approve show up here with their code.'], past: ['No past matches', 'Finished and cancelled bookings end up here.'], refunds: ['No refunds due', 'When a paid booking is declined or cancelled, the amount to return shows up here.'] };

const Customer = ({ b }) => <span className="block">{b.event_name ? `${b.event_name}, by ${b.customer_name}` : b.customer_name}{b.customer_phone && <> <a className="link ml-2 inline-flex min-h-11 items-center gap-1.5 whitespace-nowrap" href={`tel:${b.customer_phone}`}><Phone className="size-4" aria-hidden="true" />{b.customer_phone}</a></>}</span>;
const state = (b) => (b.refunded > 0 ? `${taka(b.refunded)} refunded` : b.refund_due > 0 ? `${taka(b.refund_due)} to refund` : b.status !== 'confirmed' ? { pending: 'Waiting for approval', cancelled: 'Cancelled', expired: 'Expired' }[b.status] : b.fully_paid ? 'Fully paid' : `${taka(b.remaining)} to collect`);

function Collect({ b, done }) {
  const [method, setMethod] = useState('cash');
  const refresh = useRefresh();
  const send = useMutation({ mutationFn: () => post(`/owner/bookings/${b.booking_id}/collect`, { method }), onSuccess: (r) => { refresh(); done(`${taka(r.collected)} recorded. ${b.customer_name} has paid in full.`); } });
  return (
    <form className="grid gap-5" onSubmit={(e) => { e.preventDefault(); send.mutate(); }}>
      <div><p className="display text-6xl">{taka(b.remaining)}</p><p className="mt-1 text-mist">from {b.customer_name}, {taka(b.paid)} of {taka(b.total_price)} is already paid</p></div>
      <Field label="Paid with" as="select" value={method} onChange={(e) => setMethod(e.target.value)}>{Object.entries(METHODS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Field>
      <Problem error={send.error} /><button className="btn btn-main" disabled={send.isPending}>{send.isPending ? 'Saving' : 'I have received the money'}</button>
    </form>
  );
}

export default function OwnerBookings() {
  useTitle('Bookings');
  const [params, setParams] = useSearchParams(), q = params.get('q') ?? '';
  const { data, error, refetch } = useBookings(), refresh = useRefresh();
  const [collect, setCollect] = useState(null), [no, setNo] = useState(null), [note, setNote] = useState('');
  const approve = useMutation({
    mutationFn: (b) => post(`/owner/bookings/${b.booking_id}/approve`),
    onSuccess: (r, b) => setNote(`Approved. ${b.customer_name}'s code is ${r.booking_code}. ${r.emailed ? 'We sent it by email and in their notifications.' : 'It is in their notifications.'}`),
    onMutate: () => setNote(''), onSettled: refresh,
  });
  const arrive = useMutation({ mutationFn: (b) => post(`/owner/bookings/${b.booking_id}/checkin`), onMutate: () => setNote(''), onSuccess: (_, b) => setNote(`${b.customer_name} is checked in.${b.remaining > 0 ? ` ${taka(b.remaining)} is still to collect.` : ' Everything is paid.'}`), onSettled: refresh });
  const needle = q.trim().toLowerCase();
  // The list holds the latest 300 bookings. A code that is not among them is looked up on the server.
  const near = needle && data ? data.filter((b) => [b.booking_code, b.customer_name, b.customer_phone, b.turf_name, b.event_name].some((v) => v?.toLowerCase().includes(needle))) : null;
  const older = useQuery({ queryKey: ['owner', 'code', needle], queryFn: () => api(`/owner/bookings?code=${encodeURIComponent(needle)}`), enabled: near?.length === 0 && /^[a-z0-9]{6}$/.test(needle) });
  const now = today(), soon = data?.filter((b) => b.status === 'confirmed' && b.play_date >= now).reverse();
  const lists = data && { waiting: data.filter((b) => b.status === 'pending').reverse(), upcoming: soon, past: data.filter((b) => b.status !== 'pending' && !(b.status === 'confirmed' && b.play_date >= now)), refunds: data.filter((b) => b.refund_due > 0) };
  const tab = lists && (params.get('tab') in lists ? params.get('tab') : lists.waiting.length ? 'waiting' : 'upcoming');
  const list = near ? (near.length ? near : older.data ?? []) : lists?.[tab];
  const set = (k, v) => setParams((p) => { v ? p.set(k, v) : p.delete(k); return p; }, { replace: true, preventScrollReset: true });
  const actions = (b) => b.status === 'pending' ? (
    <div className="flex flex-wrap gap-2"><button className="btn btn-main" disabled={approve.isPending} onClick={() => approve.mutate(b)}>Approve</button><button className="btn btn-line" disabled={approve.isPending} onClick={() => setNo(b)}>Decline</button></div>
  ) : b.refund_due > 0 ? <Link className="btn btn-line btn-small" to="/owner/money">Record the refund</Link> : b.status === 'confirmed' && <div className="flex flex-wrap gap-2">
    {b.checked_in ? <span className="flex min-h-11 items-center gap-1.5 font-semibold text-lit"><CircleCheck className="size-5" aria-hidden="true" />Checked in</span> : b.play_date === now && <button className="btn btn-line btn-small" disabled={arrive.isPending} onClick={() => arrive.mutate(b)}>Check in</button>}
    {!b.fully_paid && <button className="btn btn-main btn-small" onClick={() => setCollect(b)}>Collect payment</button>}</div>;
  return (
    <>
      <Head title="Bookings">Approve new bookings. At the gate, scan the player's match pass with your phone camera to open their booking.</Head>
      <label className="relative mb-4 block max-w-lg"><span className="sr-only">Search by code, name or phone</span><Search className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-mist" aria-hidden="true" /><input type="search" className="field !pl-12" placeholder="Booking code, name or phone" maxLength={100} value={q} onChange={(e) => set('q', e.target.value)} /></label>
      {lists && !near && <Tabs label="Bookings" value={tab} onChange={(t) => set('tab', t)} tabs={[['waiting', 'To approve', lists.waiting.length], ['upcoming', 'Upcoming'], ['past', 'Past and cancelled'], ['refunds', 'Refunds due', lists.refunds.length]]} />}
      <div className="mt-6 grid gap-5">
        <p role="status" className={note ? 'rounded-xl bg-turf/30 px-4 py-3 font-semibold' : 'sr-only'}>{note}</p><Problem error={approve.error ?? arrive.error} />
        {error && !data ? <Problem error={error} retry={refetch} /> : !list || older.isLoading ? <><div className="skeleton h-40" /><div className="skeleton h-40" /></>
          : !list.length ? <Empty title={near ? 'No booking found' : EMPTY[tab][0]}>{near ? 'Check the code or the name and try again.' : EMPTY[tab][1]}</Empty>
          : tab === 'waiting' && !near ? list.map((b) => (
            <MatchTicket key={b.booking_id} date={b.play_date} time={b.start_time} title={b.turf_name} venue={<Customer b={b} />}>
              <div className="mt-4 flex flex-wrap items-end justify-between gap-4"><p className="font-semibold">{taka(b.paid)} of {taka(b.total_price)} paid</p>
                <div className="flex flex-wrap gap-2"><button className="btn bg-night text-chalk hover:bg-night-3" disabled={approve.isPending} onClick={() => approve.mutate(b)}>Approve</button><button className="btn btn-line" disabled={approve.isPending} onClick={() => setNo(b)}>Decline</button></div></div>
            </MatchTicket>))
          : <ul className="border-t border-line">{list.map((b) => (
            <li key={b.booking_id} className="grid gap-x-6 gap-y-3 border-b border-line py-5 sm:grid-cols-[7.5rem_1fr_auto] sm:items-center">
              <div className="flex items-baseline gap-3 sm:block"><p className="num text-3xl">{hour(b.start_time)}</p><p className="text-mist">{day(b.play_date)}</p></div>
              <div className="min-w-0 wrap-anywhere"><h2 className="text-lg font-semibold">{b.turf_name}</h2><Customer b={b} /><p className={b.refund_due > 0 || b.remaining > 0 ? 'text-amber' : 'text-mist'}>{state(b)}</p></div>
              <div className="flex flex-wrap items-center gap-4 sm:justify-end">{b.booking_code && b.status === 'confirmed' && <p className="num text-3xl tracking-wider"><span className="sr-only">Code </span>{b.booking_code}</p>}{actions(b)}</div>
            </li>))}</ul>}
      </div>
      <Dialog open={!!collect} onClose={() => setCollect(null)} title="Collect payment">{collect && <Collect b={collect} done={(m) => { setNote(m); setCollect(null); }} />}</Dialog>
      <Confirm open={!!no} onClose={() => setNo(null)} title="Decline this booking?" yes="Decline booking" run={async () => { try { await post(`/owner/bookings/${no.booking_id}/decline`); } finally { refresh(); } }}>
        {no && <>{no.customer_name} loses the slot on {day(no.play_date)} at {hour(no.start_time)}, and you owe them a refund of {taka(no.paid)}.</>}</Confirm>
    </>
  );
}
