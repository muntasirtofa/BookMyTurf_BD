import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { Confirm } from '../../components/dialogs.jsx';
import { Empty, Field, Problem, unplaced, useTitle } from '../../components/ui.jsx';
import { api, post } from '../../lib/api.js';
import { useUser } from '../../lib/auth.js';
import { CATEGORIES, stamp } from '../../lib/format.js';
import { Head } from './shell.jsx';

function Editor({ done }) {
  const qc = useQueryClient(), navigate = useNavigate();
  const [f, setF] = useState({ title: '', category: '', content: '', image_url: '' });
  const send = useMutation({ mutationFn: () => post('/blogs', { ...f, image_url: f.image_url.trim() || null }), onSuccess: (r) => { qc.invalidateQueries({ queryKey: ['blogs'] }); navigate(`/blog/${r.blog_id}`, { replace: true }); } });
  const bind = (k) => ({ value: f[k], error: send.error?.fields?.[k], onChange: (e) => { send.reset(); setF({ ...f, [k]: e.target.value }); } });
  return (
    <form className="grid max-w-3xl gap-5" onSubmit={(e) => { e.preventDefault(); send.mutate(); }}>
      <Field label="Title" required minLength={3} maxLength={255} {...bind('title')} />
      <Field label="Category" as="select" required {...bind('category')}><option value="" disabled>Choose a category</option>{Object.entries(CATEGORIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Field>
      <Field label="Article" as="textarea" rows={14} required minLength={20} maxLength={20000} hint="Leave an empty line between paragraphs." {...bind('content')} />
      <Field label="Picture link (optional)" type="url" placeholder="https://" maxLength={1000} {...bind('image_url')} />
      <Problem error={unplaced(send.error, f)} />
      <div className="flex flex-wrap items-center gap-3"><button className="btn btn-main" disabled={send.isPending}>{send.isPending ? 'Publishing' : 'Publish article'}</button><button type="button" className="btn btn-line" onClick={done}>Go back</button><p className="text-[0.95rem] text-mist">Everyone can read it, with your name on it.</p></div>
    </form>
  );
}

export default function Posts() {
  const { user } = useUser(), qc = useQueryClient();
  const [params, setParams] = useSearchParams(), writing = params.has('new');
  useTitle(writing ? 'Write an article' : 'My articles');
  const [gone, setGone] = useState(null);
  const { data, error, refetch } = useQuery({ queryKey: ['blogs', 'mine'], queryFn: () => api(`/blogs?author=${user.user_id}`) });
  const write = () => setParams({ new: '1' });
  if (writing) return <><Head title="Write an article" /><Editor done={() => setParams({}, { replace: true })} /></>;
  return (
    <>
      <Head title="My articles" action={<button className="btn btn-main" onClick={write}><Plus className="size-5" />Write an article</button>}>Share tips and stories on the <Link className="link text-chalk" to="/blog">blog</Link>.</Head>
      {error && !data ? <Problem error={error} retry={refetch} /> : !data ? <div className="skeleton h-48" /> : !data.length ? <Empty title="Nothing published yet">Know a good drill or a great pitch? Write about it.</Empty>
        : <ul>{data.map((b) => <li key={b.blog_id} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-b border-line py-5"><div className="min-w-0 flex-1 basis-72"><Link to={`/blog/${b.blog_id}`} className="title text-2xl wrap-anywhere hover:text-lit">{b.title}</Link><p className="mt-1 text-mist">{CATEGORIES[b.category]}, {stamp(b.created_at)}</p></div><button className="btn btn-line btn-small" onClick={() => setGone(b)}>Delete</button></li>)}</ul>}
      <Confirm open={!!gone} onClose={() => setGone(null)} title="Delete this article?" yes="Delete it" no="Keep it" run={async () => { await api(`/blogs/${gone.blog_id}`, { method: 'DELETE' }); qc.removeQueries({ queryKey: ['blog', String(gone.blog_id)] }); await qc.invalidateQueries({ queryKey: ['blogs'] }); }}>“{gone?.title}” disappears from the blog. This cannot be undone.</Confirm>
    </>
  );
}
