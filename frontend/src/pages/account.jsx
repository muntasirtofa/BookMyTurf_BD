// A small holding page. The full dashboards replace this in the next steps of the rebuild.
import { useMutation, useQuery } from '@tanstack/react-query';
import { Link, Navigate, useLocation, useNavigate } from 'react-router';
import { Problem, useTitle } from '../components/ui.jsx';
import { api, goToPayment, post } from '../lib/api.js';
import { useAuthActions, useUser } from '../lib/auth.js';
import { day, hour, taka } from '../lib/format.js';

const STATUS = { reserved: 'Waiting for players', awaiting_payment: 'Waiting for payment', pending: 'Waiting for approval', confirmed: 'Confirmed', cancelled: 'Cancelled', expired: 'Not paid in time' };

function Bookings() {
  const navigate = useNavigate();
  const { data, error, refetch } = useQuery({ queryKey: ['bookings'], queryFn: () => api('/bookings'), staleTime: 0 });
  const pay = useMutation({ mutationFn: (id) => post(`/bookings/${id}/pay`), onSuccess: (r) => goToPayment(r.redirect_url, navigate), onError: () => refetch() });
  if (error) return <Problem error={error} retry={refetch} />;
  if (!data) return <div className="skeleton h-40" />;
  if (!data.length) return <p className="text-mist">No bookings yet. <Link to="/turfs" className="link text-chalk">Find a turf</Link></p>;
  return <><Problem error={pay.error} /><ul className="border-t border-line">{data.map((b) => (
    <li key={b.booking_id} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-b border-line py-5">
      <div><p className="title text-2xl">{b.event_name ?? b.turf_name}</p><p className="text-mist">{b.event_name && `${b.turf_name}, `}{day(b.play_date)}, {hour(b.start_time)}</p></div>
      <div className="flex items-center gap-4"><div className="sm:text-right"><p className="font-semibold">{STATUS[b.status]}{b.booking_code && b.status === 'confirmed' && `, code ${b.booking_code}`}</p><p className="text-mist">{b.refund_due > 0 ? `${taka(b.refund_due)} refund due` : `${taka(b.paid)} of ${taka(b.total_price)} paid`}</p></div>
        {b.status === 'awaiting_payment' && <button className="btn btn-main btn-small" disabled={pay.isPending} onClick={() => pay.mutate(b.booking_id)}>Pay</button>}</div>
    </li>))}</ul></>;
}

export default function Account() {
  useTitle('My account');
  const { user, loading } = useUser(), { logout } = useAuthActions();
  const { pathname, search } = useLocation(), navigate = useNavigate();
  const out = useMutation({ mutationFn: logout, onSuccess: () => navigate('/') });
  if (loading) return null;
  if (!user) return out.isPending || out.isSuccess ? null : <Navigate to={`/login?next=${encodeURIComponent(pathname + search)}`} replace />;
  return (
    <div className="wrap max-w-4xl! pt-32 pb-28">
      <div className="flex flex-wrap items-end justify-between gap-4"><h1 className="display text-[clamp(3rem,8vw,5.5rem)]">Hello, {user.name.split(' ')[0]}</h1><button className="btn btn-line btn-small" disabled={out.isPending} onClick={() => out.mutate()}>Log out</button></div>
      <div className="mt-4"><Problem error={out.error} /></div>
      {user.role === 'player' ? <section className="mt-12"><h2 className="title mb-5 text-3xl">My bookings</h2><Bookings /></section>
        : <p className="mt-6 max-w-lg text-lg text-mist">Your {user.role === 'owner' ? 'owner' : 'admin'} panel is still being built. Your account is ready and will work with it.</p>}
    </div>
  );
}
