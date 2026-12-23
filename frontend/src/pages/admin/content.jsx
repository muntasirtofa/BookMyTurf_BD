import { useMutation } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Dialog, Empty, Field, Problem, useTitle } from '../../components/ui.jsx';
import { post } from '../../lib/api.js';
import { CATEGORIES, day, GAME_TYPES, SPORTS, stamp } from '../../lib/format.js';
import { Head, Tabs } from '../app/shell.jsx';
import { useAdmin, useRefresh } from './shell.jsx';

function Remove({ item, done }) {
  const [reason, setReason] = useState(''), refresh = useRefresh();
  const send = useMutation({ mutationFn: () => post(`/admin/${item.source}/${item.id}/remove`, { reason }), onSuccess: (r) => { refresh(); done(`“${item.title}” is removed. ${r.emailed ? 'The author got an email with your reason.' : 'Your reason is in the author’s notifications.'}`); } });
  return (
    <form className="grid gap-5" onSubmit={(e) => { e.preventDefault(); send.mutate(); }}>
      <p className="text-lg">{{ event: 'The game is cancelled, its slot opens up again, and any advance is marked for refund. Everyone who joined is told.', tournament: 'The tournament is cancelled, all teams are told, and anything they paid is marked for refund.', blog: 'The article is deleted for good.' }[item.source]}</p>
      <Field label="Reason, sent to the author" as="textarea" required minLength={5} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
      <Problem error={send.error} /><button className="btn btn-bad" disabled={reason.trim().length < 5 || send.isPending}>{send.isPending ? 'Removing' : 'Remove it'}</button>
    </form>
  );
}

export default function Content() {
  useTitle('Content');
  const [params, setParams] = useSearchParams(), tab = ['tournaments', 'articles'].includes(params.get('tab')) ? params.get('tab') : 'games';
  const posts = useAdmin('posts'), blogs = useAdmin('blogs'), q = tab === 'articles' ? blogs : posts;
  const [text, setText] = useState(''), [gone, setGone] = useState(null), [note, setNote] = useState('');
  const all = tab === 'articles' ? q.data?.map((b) => ({ source: 'blog', id: b.id, title: b.title, by: b.author, info: `${CATEGORIES[b.category]}, ${stamp(b.created_at)}`, link: `/blog/${b.id}` }))
    : q.data?.filter((p) => (p.source === 'event') === (tab === 'games')).map((p) => ({ source: p.source, id: p.id, title: p.name, by: p.creator, info: [SPORTS[p.sport], p.source === 'event' && GAME_TYPES[p.type]?.toLowerCase(), p.play_date && `on ${day(p.play_date)}`].filter(Boolean).join(', '), description: p.description, picture: p.image_url }));
  const list = all?.filter((x) => `${x.title} ${x.by}`.toLowerCase().includes(text.trim().toLowerCase()));
  return (
    <>
      <Head title="Content">Everything players and owners have published. Remove what breaks the rules.</Head>
      <Tabs label="Content" value={tab} onChange={(t) => { setNote(''); setParams(t === 'games' ? {} : { tab: t }, { replace: true, preventScrollReset: true }); }} tabs={[['games', 'Games'], ['tournaments', 'Tournaments'], ['articles', 'Articles']]} />
      <label className="relative mt-4 block max-w-lg"><span className="sr-only">Search by title or author</span><Search className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-mist" aria-hidden="true" /><input type="search" className="field !pl-12" placeholder="Title or author" value={text} onChange={(e) => setText(e.target.value)} /></label>
      <p role="status" className={note ? 'mt-4 rounded-xl bg-turf/30 px-4 py-3 font-semibold wrap-anywhere' : 'sr-only'}>{note}</p>
      <div className="mt-6">{q.error && !q.data ? <Problem error={q.error} retry={q.refetch} /> : !list ? <div className="skeleton h-72" /> : !list.length ? <Empty title="Nothing here">{text ? 'Nothing matches your search.' : 'New posts show up here as soon as they are published.'}</Empty>
        : <ul className="border-t border-line">{list.map((x) => (
          <li key={x.id} className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 border-b border-line py-5">
            <div className="min-w-0 flex-1 basis-64 wrap-anywhere"><h2 className="title text-2xl">{x.title}</h2><p className="text-mist">By {x.by}. {x.info}</p>{x.description && <p className="mt-2 max-w-prose whitespace-pre-line">{x.description}</p>}{x.picture && <a className="link inline-block py-1 text-mist" href={x.picture} target="_blank" rel="noreferrer noopener">Open its picture</a>}</div>
            <div className="flex gap-2">{x.link && <Link className="btn btn-line btn-small" aria-label={`Read ${x.title}`} to={x.link}>Read</Link>}<button className="btn btn-line btn-small" aria-label={`Remove ${x.title}`} onClick={() => setGone(x)}>Remove</button></div></li>))}</ul>}</div>
      <Dialog open={!!gone} onClose={() => setGone(null)} title={`Remove ${gone?.title ?? ''}?`}>{gone && <Remove item={gone} done={(m) => { setNote(m); setGone(null); }} />}</Dialog>
    </>
  );
}
