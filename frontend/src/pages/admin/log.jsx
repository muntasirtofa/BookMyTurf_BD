import { Empty, Problem, useTitle } from '../../components/ui.jsx';
import { clock, stamp } from '../../lib/format.js';
import { Head } from '../app/shell.jsx';
import { useAdmin } from './shell.jsx';

export default function Log() {
  useTitle('Activity log');
  const { data, error, refetch } = useAdmin('log', { staleTime: 0 });
  return (
    <>
      <Head title="Activity log">Every change made by an admin. Nothing here can be edited or erased from the site.</Head>
      {error && !data ? <Problem error={error} retry={refetch} /> : !data ? <div className="skeleton h-72" /> : !data.length ? <Empty title="Nothing yet">Removals, warnings, suspensions and announcements show up here.</Empty>
        : <ol className="border-t border-line">{data.map((l) => <li key={l.log_id} className="grid gap-x-8 gap-y-1 border-b border-line py-4 sm:grid-cols-[1fr_auto]"><div className="min-w-0 wrap-anywhere"><h2 className="font-semibold">{l.action}</h2><p>{l.detail}</p></div><p className="text-mist sm:text-right">{l.admin_name}<br />{stamp(l.created_at)}, {clock(l.created_at)}</p></li>)}</ol>}
    </>
  );
}
