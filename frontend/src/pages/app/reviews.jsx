import { useQuery } from '@tanstack/react-query';
import { Star } from 'lucide-react';
import { Link } from 'react-router';
import { Empty, Problem, useTitle } from '../../components/ui.jsx';
import { api } from '../../lib/api.js';
import { plural, stamp } from '../../lib/format.js';
import { Head } from './shell.jsx';

const Stars = ({ n }) => <span className="flex" role="img" aria-label={`${n} of 5 stars`}>{[1, 2, 3, 4, 5].map((i) => <Star key={i} className={`size-5 ${i <= n ? 'fill-amber text-amber' : 'text-line'}`} aria-hidden="true" />)}</span>;

export default function Reviews() {
  useTitle('My reviews');
  const { data, error, refetch } = useQuery({ queryKey: ['reviews'], queryFn: () => api('/me/reviews') });
  return (
    <>
      <Head title="My reviews">What your friends say about playing with you.</Head>
      {error && !data ? <Problem error={error} retry={refetch} /> : !data ? <div className="skeleton h-72" /> : !data.reviews.length ? <Empty title="No reviews yet" action={<Link className="btn btn-main" to="/app/friends">Go to friends</Link>}>Friends can review you after a game. You can review them too.</Empty> : (
        <>
          <div className="grid items-center gap-8 rounded-3xl bg-night-2 p-7 sm:grid-cols-[auto_1fr] sm:gap-12 sm:p-9">
            <div><p className="display text-8xl">{Number(data.average).toFixed(1)}</p><Stars n={Math.round(data.average)} /><p className="mt-2 text-mist">{plural(data.reviews.length, 'review')}</p></div>
            <dl className="grid gap-2">{[5, 4, 3, 2, 1].map((n) => { const c = data.reviews.filter((r) => r.rating === n).length; return <div key={n} className="grid grid-cols-[4rem_1fr_2rem] items-center gap-3"><dt>{plural(n, 'star')}</dt><dd aria-hidden="true" className="h-3 overflow-hidden rounded-full bg-night-3"><div className="h-full rounded-full bg-amber" style={{ width: `${(c / data.reviews.length) * 100}%` }} /></dd><dd className="num text-right text-lg">{c}</dd></div>; })}</dl>
          </div>
          <ul className="mt-6">{data.reviews.map((r) => <li key={r.player_review_id} className="border-b border-line py-5"><div className="flex flex-wrap items-center justify-between gap-2"><span className="text-lg font-semibold">{r.reviewer_name}</span><Stars n={r.rating} /></div><p className="mt-1.5 max-w-prose wrap-anywhere whitespace-pre-line">{r.comment}</p><p className="mt-1 text-[0.95rem] text-mist">{stamp(r.created_at)}</p></li>)}</ul>
        </>)}
    </>
  );
}
