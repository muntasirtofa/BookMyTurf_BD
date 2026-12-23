import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { Confirm } from '../../components/dialogs.jsx';
import { Dialog, Empty, Field, Problem, useTitle } from '../../components/ui.jsx';
import { api, post } from '../../lib/api.js';
import { stamp } from '../../lib/format.js';
import { Head } from '../app/shell.jsx';
import { useAdmin, useRefresh } from './shell.jsx';

function Reply({ m, done }) {
  const [message, setMessage] = useState(''), refresh = useRefresh();
  const send = useMutation({ mutationFn: () => post(`/admin/queries/${m.query_id}/reply`, { message }), onSuccess: () => { refresh(); done(`Your reply to ${m.name} is on its way.`); } });
  return (
    <form className="grid gap-5" onSubmit={(e) => { e.preventDefault(); send.mutate(); }}>
      <p className="text-mist wrap-anywhere">Sent by email to {m.email}</p>
      <Field label="Your reply" as="textarea" rows={7} required minLength={5} maxLength={2000} value={message} onChange={(e) => setMessage(e.target.value)} />
      <Problem error={send.error} /><button className="btn btn-main" disabled={message.trim().length < 5 || send.isPending}>{send.isPending ? 'Sending' : 'Send reply'}</button>
    </form>
  );
}

export default function Messages() {
  useTitle('Messages');
  const { data, error, refetch } = useAdmin('queries'), refresh = useRefresh();
  const [reply, setReply] = useState(null), [gone, setGone] = useState(null), [note, setNote] = useState('');
  return (
    <>
      <Head title="Messages">Questions from the contact page.</Head>
      <p role="status" className={note ? 'mb-4 rounded-xl bg-turf/30 px-4 py-3 font-semibold wrap-anywhere' : 'sr-only'}>{note}</p>
      {error && !data ? <Problem error={error} retry={refetch} /> : !data ? <div className="skeleton h-72" /> : !data.length ? <Empty title="No messages">When someone writes to you from the contact page, it lands here.</Empty>
        : <ul className="border-t border-line">{data.map((m) => (
          <li key={m.query_id} className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 border-b border-line py-5">
            <div className="min-w-0 flex-1 basis-64 wrap-anywhere"><h2 className="text-lg font-semibold">{m.name}</h2><p className="text-mist">{m.email}{m.phone && `, ${m.phone}`}, {stamp(m.created_at)}</p><p className="mt-2 max-w-prose whitespace-pre-line">{m.message}</p>{m.replied_at && <p className="mt-2 text-lit">Answered {stamp(m.replied_at)}</p>}</div>
            <div className="flex gap-2"><button className={`btn btn-small ${m.replied_at ? 'btn-line' : 'btn-main'}`} aria-label={`Reply to ${m.name}`} onClick={() => setReply(m)}>{m.replied_at ? 'Reply again' : 'Reply'}</button><button className="btn btn-line btn-small" aria-label={`Delete the message from ${m.name}`} onClick={() => setGone(m)}>Delete</button></div></li>))}</ul>}
      <Dialog open={!!reply} onClose={() => setReply(null)} title={`Reply to ${reply?.name ?? ''}`}>{reply && <Reply m={reply} done={(t) => { setNote(t); setReply(null); }} />}</Dialog>
      <Confirm open={!!gone} onClose={() => setGone(null)} title="Delete this message?" yes="Delete message" no="Keep it" run={async () => { await api(`/admin/queries/${gone.query_id}`, { method: 'DELETE' }); refresh(); }}>The message from {gone?.name} is deleted for good.</Confirm>
    </>
  );
}
