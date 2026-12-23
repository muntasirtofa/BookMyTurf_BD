// A small holding page for owners and admins until their panels are built.
import { useMutation } from '@tanstack/react-query';
import { Navigate, useLocation, useNavigate } from 'react-router';
import { Problem, useTitle } from '../components/ui.jsx';
import { homeFor, useAuthActions, useUser } from '../lib/auth.js';

export default function Account() {
  useTitle('My account');
  const { user, loading } = useUser(), { logout } = useAuthActions();
  const { pathname, search } = useLocation(), navigate = useNavigate();
  const out = useMutation({ mutationFn: logout, onSuccess: () => navigate('/') });
  if (loading) return null;
  if (!user) return out.isPending || out.isSuccess ? null : <Navigate to={`/login?next=${encodeURIComponent(pathname + search)}`} replace />;
  if (!pathname.startsWith(homeFor(user))) return <Navigate to={homeFor(user)} replace />;
  return (
    <div className="wrap max-w-4xl! pt-32 pb-28">
      <div className="flex flex-wrap items-end justify-between gap-4"><h1 className="display text-[clamp(3rem,8vw,5.5rem)]">Hello, {user.name.split(' ')[0]}</h1><button className="btn btn-line btn-small" disabled={out.isPending} onClick={() => out.mutate()}>Log out</button></div>
      <div className="mt-4"><Problem error={out.error} /></div>
      <p className="mt-6 max-w-lg text-lg text-mist">Your {user.role === 'owner' ? 'owner' : 'admin'} panel is still being built. Your account is ready and will work with it.</p>
    </div>
  );
}
