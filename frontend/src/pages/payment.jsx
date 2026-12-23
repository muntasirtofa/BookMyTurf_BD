import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { motion } from 'motion/react';
import { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router';
import { Empty, Problem, useTitle } from '../components/ui.jsx';
import { api, post } from '../lib/api.js';
import { day, hour, taka } from '../lib/format.js';

function usePayment(tran, options) { return useQuery({ queryKey: ['payment', tran], queryFn: () => api(`/payments/${encodeURIComponent(tran)}`), staleTime: 0, ...options }); }

function Gate({ query, back, children }) {
  if (query.error?.status === 401) return <Navigate to={`/login?next=${encodeURIComponent(back)}`} replace />;
  if (query.error?.status === 404) return <div className="pt-28"><Empty title="Payment not found" action={<Link className="btn btn-main" to="/turfs">Find a turf</Link>}>Check that you are logged in to the right account.</Empty></div>;
  if (query.error && !query.data) return <div className="wrap max-w-2xl! pt-32"><Problem error={query.error} retry={query.refetch} /></div>;
  return query.data ? children(query.data) : <div className="wrap max-w-2xl! pt-32"><div className="skeleton h-96" /></div>;
}

function Ticket({ p, children }) {
  return (
    <div className="overflow-hidden rounded-3xl bg-chalk text-night">
      <div className="p-7 sm:p-9"><h2 className="title text-3xl wrap-anywhere">{p.title}</h2>{p.title !== p.turf_name && <p>{p.turf_name}</p>}
        <p className="mt-4"><span className="display text-6xl">{hour(p.start_time)}</span></p><p className="text-lg font-semibold">{day(p.play_date, { weekday: 'long', day: 'numeric', month: 'long' })}</p></div>
      <div className="relative border-t-2 border-dashed border-night/40 p-7 before:absolute before:-top-3.5 before:-left-3.5 before:size-7 before:rounded-full before:bg-night after:absolute after:-top-3.5 after:-right-3.5 after:size-7 after:rounded-full after:bg-night sm:px-9">
        <dl className="grid gap-1"><div className="flex justify-between"><dt>Advance</dt><dd className="font-semibold">{taka(p.amount)}</dd></div><div className="flex justify-between"><dt>Total</dt><dd>{taka(p.total)}</dd></div></dl>{children}</div>
    </div>
  );
}

function Countdown({ until, onEnd }) {
  const [left, setLeft] = useState(() => Math.max(0, Math.round((new Date(until) - Date.now()) / 1000)));
  useEffect(() => { const t = setInterval(() => setLeft(Math.max(0, Math.round((new Date(until) - Date.now()) / 1000))), 1000); return () => clearInterval(t); }, [until]);
  useEffect(() => { if (left === 0) onEnd?.(); }, [left === 0]);
  return left > 0 ? <p>Your slot is held for <span className="num text-2xl text-amber">{Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}</span></p> : <p className="text-bad">The hold has ended. If someone else takes the slot first, your payment is refunded.</p>;
}

export function Checkout() {
  useTitle('Checkout');
  const { tran } = useParams();
  const navigate = useNavigate(), qc = useQueryClient();
  const query = usePayment(tran);
  const act = useMutation({ mutationFn: (outcome) => post(`/payments/${tran}/demo`, { outcome }), onSuccess: (p) => { qc.setQueryData(['payment', tran], p); for (const k of ['slots', 'events', 'tournaments', 'bookings', 'teams']) qc.invalidateQueries({ queryKey: [k] }); navigate(`/payment/${tran}`, { replace: true }); } });
  return <Gate query={query} back={`/checkout/${tran}`}>{(p) => p.status !== 'initiated' ? <Navigate to={`/payment/${tran}`} replace /> : (
    <div className="wrap max-w-2xl! pt-28 pb-20"><h1 className="display text-[clamp(3rem,8vw,5rem)]">Pay the advance</h1>
      <p className="mt-4 mb-6 rounded-xl bg-amber px-4 py-3 font-medium text-night">This is a demo checkout. No real money moves, so please do not enter card details anywhere.</p>
      {p.hold_expires_at && p.kind !== 'event' && <div className="mb-5"><Countdown until={p.hold_expires_at} /></div>}
      <Ticket p={p}><div className="mt-6 grid gap-3 sm:grid-cols-2"><button className="btn bg-turf text-white hover:not-disabled:bg-turf-dark" disabled={act.isPending} onClick={() => act.mutate('success')}>{act.isPending ? 'One moment' : `Pay ${taka(p.amount)} (demo)`}</button><button className="btn btn-line" disabled={act.isPending} onClick={() => act.mutate('cancel')}>Cancel payment</button></div></Ticket>
      <div className="mt-4"><Problem error={act.error} /></div></div>)}</Gate>;
}

const NEXT = { booking: 'The owner will check your booking. Once approved, you get a booking code to show at the turf.', event: 'The owner will check your event. Everyone who joined is told once it is confirmed.', tournament: 'The organiser will check your team. Once approved, you get your registration code.' };
export function Result() {
  useTitle('Payment');
  const { tran } = useParams();
  // SSLCommerz can confirm a few seconds after sending people back, so keep checking for a while.
  const query = usePayment(tran, { refetchInterval: (q) => (q.state.data?.status === 'initiated' && q.state.dataUpdateCount < 20 ? 3000 : false) });
  return <Gate query={query} back={`/payment/${tran}`}>{(p) => {
    const [title, text] = { completed: ['Advance paid', NEXT[p.kind]], failed: ['Payment not completed', 'You have not been charged, and nothing was booked. You can try again.'], refund_due: ['Your slot was taken', 'The payment arrived too late and someone else had the slot. Your advance is marked for refund.'], initiated: ['Checking your payment', 'This can take a few seconds.'] }[p.status];
    return (
      <div className="wrap max-w-2xl! pt-28 pb-20"><h1 role="status" className="display text-[clamp(3rem,9vw,6rem)]">{title}</h1><p className="mt-4 mb-8 text-lg text-mist">{text}</p>
        {p.status === 'completed' && <motion.div initial={{ opacity: 0, y: 60, rotate: -3 }} animate={{ opacity: 1, y: 0, rotate: 0 }} transition={{ duration: 0.9, ease: [0.2, 0.9, 0.25, 1] }}><Ticket p={p} /></motion.div>}
        <div className="mt-8 flex flex-wrap gap-3">{p.status === 'initiated' ? (p.method === 'demo' ? <Link className="btn btn-main" to={`/checkout/${tran}`}>Finish paying</Link> : <button className="btn btn-main" onClick={() => query.refetch()}>Check again</button>)
          : <><Link className="btn btn-main" to={{ booking: '/turfs', event: '/events', tournament: '/events?tab=tournaments' }[p.kind]}>{p.status === 'completed' ? 'Keep browsing' : 'Try again'}</Link>{p.status !== 'failed' && <Link className="btn btn-line" to="/app/bookings">My bookings</Link>}</>}</div></div>
    );
  }}</Gate>;
}
