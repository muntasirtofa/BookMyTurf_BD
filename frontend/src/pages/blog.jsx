import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ArrowLeft, Search } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { Empty, PageHead, Problem, useTitle } from '../components/ui.jsx';
import { pic } from '../lib/pictures.js';
import { api } from '../lib/api.js';
import { useUser } from '../lib/auth.js';
import { CATEGORIES, stamp } from '../lib/format.js';

const FALLBACK = '/img/chalk-line.webp';
const Picture = ({ src, className }) => <div className={`photo overflow-hidden rounded-2xl bg-night-2 ${className}`}><img {...pic(src || FALLBACK, '(min-width: 1024px) 620px, 92vw')} alt="" loading="lazy" className="size-full object-cover" onError={(e) => { if (!e.target.src.endsWith(FALLBACK)) { e.target.removeAttribute('srcset'); e.target.src = FALLBACK; } }} /></div>;
const Meta = ({ b }) => <p className="text-[0.97rem] text-mist">{CATEGORIES[b.category]}, {stamp(b.created_at)}, {b.read_minutes} min read</p>;

export default function Blog() {
  useTitle('Blog');
  const [params, setParams] = useSearchParams();
  const category = params.get('category') in CATEGORIES ? params.get('category') : '', q = (params.get('q') ?? '').slice(0, 100);
  const [text, setText] = useState(q);
  const set = (k, v) => setParams((p) => { v ? p.set(k, v) : p.delete(k); return p; }, { replace: true, preventScrollReset: true });
  useEffect(() => { if (text === q) return; const t = setTimeout(() => set('q', text.trim()), 300); return () => clearTimeout(t); }, [text]);
  const { data, error, refetch } = useQuery({ queryKey: ['blogs', q, category], placeholderData: keepPreviousData, queryFn: () => api(`/blogs?${new URLSearchParams({ q, ...(category && { category }) })}`) });
  const { user } = useUser();
  const [lead, ...rest] = data ?? [];
  return (
    <>
      <PageHead title="From the touchline" aside={user?.role === 'player' && <Link className="btn btn-main" to="/app/posts?new=1">Write an article</Link>}>Tips, guides and insights on sport and turfs in Dhaka.</PageHead>
      <section className="wrap pb-28">
        <div className="flex flex-col gap-3 sm:flex-row">
          <label className="relative flex-1"><span className="sr-only">Search articles</span><Search className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-mist" aria-hidden="true" /><input type="search" className="field !pl-12" placeholder="Search articles" value={text} maxLength={100} onChange={(e) => setText(e.target.value)} /></label>
          <select className="field sm:!w-56" aria-label="Category" value={category} onChange={(e) => set('category', e.target.value)}><option value="">All categories</option>{Object.entries(CATEGORIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        </div>
        <div className="mt-10">
          {error && !data ? <Problem error={error} retry={refetch} /> : !data ? <div className="skeleton h-96" /> : !lead ? <Empty title="No articles found">Try another word or category.</Empty> : (
            <>
              <Link to={`/blog/${lead.blog_id}`} className="group grid items-center gap-6 rounded-2xl lg:grid-cols-2 lg:gap-12"><Picture src={lead.image_url} className="aspect-[3/2]" /><div><h2 className="display text-[clamp(2.4rem,4.5vw,4.2rem)] transition-colors group-hover:text-lit">{lead.title}</h2><p className="mt-4 mb-3 text-lg">{lead.excerpt}</p><Meta b={lead} /></div></Link>
              <ul className="mt-16 grid gap-x-6 gap-y-12 sm:grid-cols-2 lg:grid-cols-4">{rest.map((b) => <li key={b.blog_id}><Link to={`/blog/${b.blog_id}`} className="group block rounded-2xl"><Picture src={b.image_url} className="aspect-[3/2]" /><h2 className="title mt-4 mb-2 text-2xl transition-colors group-hover:text-lit">{b.title}</h2><Meta b={b} /></Link></li>)}</ul>
            </>)}
        </div>
      </section>
    </>
  );
}

export function Article() {
  const { id } = useParams();
  const { data: b, error, refetch } = useQuery({ queryKey: ['blog', id], queryFn: () => api(`/blogs/${Number(id) || 0}`) });
  useTitle(b?.title ?? 'Article');
  if (error?.status === 404) return <div className="pt-28"><Empty title="Article not found" action={<Link className="btn btn-main" to="/blog">All articles</Link>}>It may have been removed.</Empty></div>;
  if (error) return <div className="wrap pt-32"><Problem error={error} retry={refetch} /></div>;
  if (!b) return <div className="wrap pt-32"><div className="skeleton h-[60vh]" /></div>;
  return (
    <article className="wrap max-w-4xl! pt-28 pb-28 sm:pt-36">
      <Link to="/blog" className="inline-flex items-center gap-2 py-2 text-mist hover:text-chalk"><ArrowLeft className="size-4" />All articles</Link>
      <h1 className="display mt-4 text-[clamp(2.8rem,7vw,5.6rem)] wrap-anywhere">{b.title}</h1>
      <div className="mt-4"><Meta b={b} /><p className="text-[0.97rem] text-mist">By {b.author}</p></div>
      <Picture src={b.image_url} className="mt-8 aspect-[2/1]" />
      <div className="mx-auto mt-10 max-w-[65ch] text-lg leading-relaxed whitespace-pre-line wrap-anywhere">{b.content}</div>
    </article>
  );
}
