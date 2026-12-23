import { useQuery, useQueryClient } from '@tanstack/react-query';
import { BadgePercent, CalendarCheck, CalendarDays, ChartNoAxesColumn, ContactRound, Goal, Trophy, UserRound, Wallet } from 'lucide-react';
import { useUser } from '../../lib/auth.js';
import { api } from '../../lib/api.js';
import { Panel } from '../app/shell.jsx';

/** Every owner query lives under ['owner'], so one call refreshes the whole panel after a change. */
export const useOwner = (key, path = `/owner/${key}`, more) => useQuery({ queryKey: ['owner', key], queryFn: () => api(path), ...more });
export function useRefresh() {
  const qc = useQueryClient();
  return () => Promise.all(['owner', 'turfs', 'turf', 'tournaments', 'slots', 'me'].map((k) => qc.invalidateQueries({ queryKey: [k] })));
}
export const useBookings = (more) => useOwner('bookings', undefined, { staleTime: 5000, refetchInterval: 60_000, ...more });

export default function OwnerShell() {
  const { user } = useUser();
  const { data } = useBookings({ enabled: user?.role === 'owner' });
  const waiting = data?.filter((b) => b.status === 'pending').length;
  return <Panel role="owner" base="/owner" nav={[
    ['bookings', 'Bookings', CalendarCheck, undefined, waiting], ['calendar', 'Calendar', CalendarDays], ['turfs', 'Turfs', Goal], ['money', 'Money', Wallet],
    ['tournaments', 'Tournaments', Trophy, null], ['coupons', 'Coupons', BadgePercent, null], ['customers', 'Customers', ContactRound, null], ['stats', 'Ratings and stats', ChartNoAxesColumn, null], ['account', 'Account', UserRound]]} />;
}
