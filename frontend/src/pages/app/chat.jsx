import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, SendHorizontal } from 'lucide-react';
import { Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Count } from '../../components/bell.jsx';
import { Avatar, Empty, Problem, useTitle } from '../../components/ui.jsx';
import { api, post } from '../../lib/api.js';
import { ago, clock, stamp } from '../../lib/format.js';

const PAGE = 100;   // how many messages the server sends at once
const merge = (a, b) => [...new Map([...a, ...b].map((m) => [m.chat_id, m])).values()].sort((x, y) => x.chat_id - y.chat_id);

function Conversation({ id, name, back }) {
  const qc = useQueryClient(), key = ['chat', id];
  const box = useRef(null), atEnd = useRef(true), height = useRef(null), input = useRef(null);
  const [text, setText] = useState(''), [more, setMore] = useState(true);
  const put = (rows) => qc.setQueryData(key, (old = []) => merge(old, rows));
  // The first load brings the latest messages; after that only newer ones are fetched.
  const { data, error, refetch } = useQuery({
    queryKey: key, refetchInterval: (q) => (q.state.error?.status === 403 ? false : 3000), staleTime: 0,
    queryFn: async ({ signal }) => {
      const old = qc.getQueryData(key) ?? [];
      const rows = await api(`/chats/${id}?after=${old.at(-1)?.chat_id ?? 0}`, { signal });
      if (rows.some((m) => !m.mine)) for (const k of ['chats', 'badges']) qc.invalidateQueries({ queryKey: [k] });
      return merge(qc.getQueryData(key) ?? [], rows);
    },
  });
  const earlier = useMutation({ mutationFn: () => api(`/chats/${id}?before=${data[0].chat_id}`), onSuccess: (rows) => { height.current = box.current.scrollHeight - box.current.scrollTop; atEnd.current = false; if (rows.length < PAGE) setMore(false); put(rows); } });
  const send = useMutation({ mutationFn: (message) => post(`/chats/${id}`, { message }), onSuccess: (m) => { atEnd.current = true; put([m]); setText((t) => (t.trim() === send.variables ? '' : t)); qc.invalidateQueries({ queryKey: ['chats'] }); input.current?.focus(); } });
  const submit = () => { const t = text.trim(); if (t && !send.isPending) send.mutate(t); };
  useLayoutEffect(() => {
    if (!box.current) return;
    if (height.current !== null) { box.current.scrollTop = box.current.scrollHeight - height.current; height.current = null; }
    else if (atEnd.current) box.current.scrollTop = box.current.scrollHeight;
  }, [data]);
  if (error?.status === 403) return <div className="p-6"><button className="btn btn-line btn-small lg:hidden" onClick={back}><ArrowLeft className="size-4" />All chats</button><Empty title="Not in your friends" action={<Link className="btn btn-main" to="/app/friends?tab=find">Find players</Link>}>You can only chat with friends.</Empty></div>;
  return (
    <>
      <header className="flex items-center gap-3 border-b border-line px-4 py-3">
        <button className="-ml-2 grid size-11 place-items-center rounded-full hover:bg-night-3 lg:hidden" onClick={back} aria-label="All chats"><ArrowLeft /></button>
        {name && <><Avatar id={id} name={name} className="size-10 text-base" /><h2 className="title pt-1 text-2xl wrap-anywhere">{name}</h2></>}
      </header>
      <div ref={box} data-lenis-prevent role="log" aria-label="Messages" tabIndex={0} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-5" onScroll={(e) => { const b = e.currentTarget; atEnd.current = b.scrollHeight - b.scrollTop - b.clientHeight < 60; }}>
        {error && !data && <Problem error={error} retry={refetch} />}
        {data && data.length >= PAGE && more && <button className="btn btn-line btn-small mx-auto mb-4 !flex" disabled={earlier.isPending} onClick={() => earlier.mutate()}>Show earlier messages</button>}
        {data?.length === 0 && <p className="py-10 text-center text-mist">No messages yet. Say hello and plan a game.</p>}
        {data?.map((m, i) => {
          const prev = data[i - 1], date = stamp(m.sent_at), fresh = !prev || stamp(prev.sent_at) !== date;
          return <Fragment key={m.chat_id}>{fresh && <p className="my-4 text-center text-[0.9rem] text-mist">{date === stamp(new Date()) ? 'Today' : date}</p>}
            <div className={`flex ${m.mine ? 'justify-end' : ''} ${!fresh && prev?.mine === m.mine ? 'mt-1' : 'mt-3'}`}><div className={`max-w-[80%] rounded-2xl px-4 py-2 ${m.mine ? 'rounded-br-md bg-turf text-white' : 'rounded-bl-md bg-night-3'}`}><span className="sr-only">{m.mine ? 'You: ' : `${name}: `}</span><span className="whitespace-pre-wrap wrap-anywhere">{m.message}</span><time className="mt-0.5 block text-right text-[0.8rem] opacity-80" dateTime={m.sent_at}>{clock(m.sent_at)}</time></div></div></Fragment>;
        })}
      </div>
      <form className="border-t border-line p-3" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        {send.error && <div className="mb-2"><Problem error={send.error} /></div>}
        <div className="flex items-end gap-2"><textarea ref={input} rows={1} className="field field-sizing-content max-h-36 resize-none" aria-label={`Message ${name ?? ''}`} placeholder="Write a message" maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit(); } }} />
          <button className="btn btn-main !min-h-[50px] !px-4" aria-label="Send" disabled={!text.trim() || send.isPending}><SendHorizontal className="size-5" /></button></div>
      </form>
    </>
  );
}

export default function Chat() {
  useTitle('Chat');
  const [params, setParams] = useSearchParams();
  const id = Number(params.get('with')) || null;
  const [q, setQ] = useState('');
  const { data, error, refetch } = useQuery({ queryKey: ['chats'], queryFn: () => api('/chats'), staleTime: 0, refetchInterval: 10_000 });
  const list = data?.filter((c) => c.name.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <div className={`overflow-hidden lg:grid lg:h-[calc(100dvh-10rem)] lg:min-h-[420px] lg:grid-cols-[320px_minmax(0,1fr)] lg:rounded-3xl lg:border lg:border-line ${id ? 'max-lg:fixed max-lg:inset-x-0 max-lg:top-18 max-lg:bottom-0 max-lg:z-20 max-lg:bg-night' : ''}`}>
      <section aria-label="Chats" className={`flex min-h-0 flex-col lg:border-r lg:border-line lg:p-5 ${id ? 'max-lg:hidden' : ''}`}>
        <h1 className="display mb-4 text-5xl">Chat</h1>
        {data?.length > 5 && <input type="search" className="field mb-3" placeholder="Search chats" aria-label="Search chats" value={q} onChange={(e) => setQ(e.target.value)} />}
        {error && !data ? <Problem error={error} retry={refetch} /> : !data ? <div className="skeleton h-48" /> : !data.length ? <div className="grid justify-items-start gap-4"><p className="text-mist">Your friends show up here once you add some.</p><Link className="btn btn-main" to="/app/friends?tab=find">Find players</Link></div>
          : <ul data-lenis-prevent className="-mx-2 min-h-0 flex-1 overflow-y-auto">{list.map((c) => (
            <li key={c.user_id}><button aria-current={c.user_id === id ? 'true' : undefined} className="flex w-full items-center gap-3 rounded-2xl px-2 py-3 text-left transition-colors hover:bg-night-3 aria-[current=true]:bg-night-3" onClick={() => setParams({ with: c.user_id }, { replace: !!id })}>
              <Avatar id={c.user_id} name={c.name} />
              <span className="min-w-0 flex-1"><span className="flex justify-between gap-2"><span className="truncate font-semibold">{c.name}</span>{c.last_time && <span className="flex-none text-[0.85rem] text-mist">{ago(c.last_time)}</span>}</span>
                <span className="flex items-center justify-between gap-2"><span className={`truncate ${c.unread ? 'font-medium' : 'text-mist'}`}>{c.last_message ? `${c.last_from_me ? 'You: ' : ''}${c.last_message}` : 'Say hello'}</span><Count n={c.unread} /></span></span></button></li>))}</ul>}
      </section>
      <section aria-label="Conversation" className={`min-h-0 min-w-0 flex-col ${id ? 'flex h-full' : 'hidden lg:flex'}`}>
        {id ? <Conversation key={id} id={id} name={data?.find((c) => c.user_id === id)?.name} back={() => setParams({}, { replace: true })} /> : <div className="m-auto"><Empty title="Pick a chat">Plan the next match with your friends.</Empty></div>}
      </section>
    </div>
  );
}
