import { Search } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { Avatar, Empty, Problem, useTitle } from '../../components/ui.jsx';
import { day, plural, taka } from '../../lib/format.js';
import { Head, Tabs } from '../app/shell.jsx';
import { useOwner } from './shell.jsx';

const SORTS = { bookings: (a, b) => b.total_bookings - a.total_bookings, spent: (a, b) => b.total_spent - a.total_spent, recent: (a, b) => b.last_booking.localeCompare(a.last_booking) };

export default function Customers() {
  useTitle('Customers');
  const { data, error, refetch } = useOwner('customers');
  const [q, setQ] = useState(''), [sort, setSort] = useState('bookings');
  const needle = q.trim().toLowerCase();
  const list = data?.filter((c) => `${c.name} ${c.email}`.toLowerCase().includes(needle)).sort(SORTS[sort]);
  return (
    <>
      <Head title="Customers">Everyone with a confirmed booking at your turfs.</Head>
      {error && !data ? <Problem error={error} retry={refetch} /> : !data ? <div className="skeleton h-72" /> : !data.length ? <Empty title="No customers yet">People show up here once you approve their first booking.</Empty> : <>
        <label className="relative mb-4 block max-w-lg"><span className="sr-only">Search customers</span><Search className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-mist" aria-hidden="true" /><input type="search" className="field !pl-12" placeholder="Name or email" value={q} onChange={(e) => setQ(e.target.value)} /></label>
        <Tabs label="Sort customers" value={sort} onChange={setSort} tabs={[['bookings', 'Most bookings'], ['spent', 'Most spent'], ['recent', 'Latest match']]} />
        {!list.length ? <Empty title="No one found">Check the spelling and try again.</Empty> : <ul className="mt-6 border-t border-line">{list.map((c) => (
          <li key={c.user_id} className="flex flex-wrap items-center gap-x-5 gap-y-3 border-b border-line py-4">
            <Avatar id={c.user_id} name={c.name} />
            <div className="min-w-0 flex-1 basis-48 wrap-anywhere"><h2 className="text-lg font-semibold">{c.name}</h2><a className="link inline-flex min-h-11 items-center text-mist" href={`mailto:${c.email}`}>{c.email}</a></div>
            <div className="sm:text-right"><p><span className="num text-2xl">{taka(c.total_spent)}</span> for {plural(c.total_bookings, 'booking')}</p><p className="text-mist">Latest match {day(c.last_booking, { day: 'numeric', month: 'short', year: 'numeric' })}</p></div>
            <Link className="btn btn-line btn-small" aria-label={`Bookings by ${c.name}`} to={`/owner/bookings?q=${encodeURIComponent(c.name)}`}>Bookings</Link></li>))}</ul>}</>}
    </>
  );
}
