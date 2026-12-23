import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { Confirm } from '../../components/dialogs.jsx';
import { Dialog, Empty, Field, Problem, useTitle } from '../../components/ui.jsx';
import { api, post } from '../../lib/api.js';
import { plural, stamp } from '../../lib/format.js';
import { Head, Tabs } from '../app/shell.jsx';
import { open, useAdmin, useRefresh } from './shell.jsx';

function Warn({ r, turf, done }) {
  const [message, setMessage] = useState(''), refresh = useRefresh();
  const send = useMutation({ mutationFn: () => post(`/admin/reports/${r.report_id}/warn`, { message }), onSuccess: (x) => { refresh(); done(`Warning sent about ${r.reported_name}, ${x.emailed ? 'by email and in their notifications' : 'in their notifications'}.`); } });
  return (
    <form className="grid gap-5" onSubmit={(e) => { e.preventDefault(); send.mutate(); }}>
      <p className="text-mist wrap-anywhere">Goes to {turf ? 'the owner, ' : ''}{r.reported_email}</p>
      <Field label="Your message" as="textarea" required minLength={5} maxLength={2000} value={message} onChange={(e) => setMessage(e.target.value)} />
      <Problem error={send.error} /><button className="btn btn-main" disabled={message.trim().length < 5 || send.isPending}>{send.isPending ? 'Sending' : 'Send warning'}</button>
    </form>
  );
}

export default function Reports() {
  useTitle('Reports');
  const [params, setParams] = useSearchParams(), turf = params.get('type') === 'turf';
  const players = useAdmin('reports?type=user'), turfs = useAdmin('reports?type=turf'), { data, error, refetch } = turf ? turfs : players;
  const [warn, setWarn] = useState(null), [gone, setGone] = useState(null), [note, setNote] = useState(''), refresh = useRefresh();
  return (
    <>
      <Head title="Reports">What players told us about other players and turfs.</Head>
      <Tabs label="Reports" value={turf ? 'turf' : 'user'} onChange={(t) => setParams(t === 'turf' ? { type: t } : {}, { replace: true, preventScrollReset: true })} tabs={[['user', 'Players', open(players.data)], ['turf', 'Turfs', open(turfs.data)]]} />
      <p role="status" className={note ? 'mt-4 rounded-xl bg-turf/30 px-4 py-3 font-semibold wrap-anywhere' : 'sr-only'}>{note}</p>
      <div className="mt-6">{error && !data ? <Problem error={error} retry={refetch} /> : !data ? <div className="skeleton h-72" /> : !data.length ? <Empty title="No reports">All quiet on the pitch.</Empty>
        : <ul className="border-t border-line">{data.map((r) => (
          <li key={r.report_id} className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 border-b border-line py-5">
            <div className="min-w-0 flex-1 basis-64 wrap-anywhere"><h2 className="title text-2xl">{r.reported_name}</h2><p className={r.status === 'pending' ? 'text-amber' : 'text-mist'}>{r.status === 'pending' ? 'New' : 'Warned'}, {plural(r.report_count, 'report')} in total</p>
              <p className="mt-2 max-w-prose whitespace-pre-line">{r.description}</p><p className="mt-2 text-[0.95rem] text-mist">Reported by {r.reporter_name} ({r.reporter_email}), {stamp(r.created_at)}</p></div>
            <div className="flex gap-2"><button className="btn btn-main btn-small" aria-label={`Warn about ${r.reported_name}`} onClick={() => setWarn(r)}>{r.status === 'pending' ? 'Warn' : 'Warn again'}</button><button className="btn btn-line btn-small" aria-label={`Delete the report about ${r.reported_name}`} onClick={() => setGone(r)}>Delete</button></div></li>))}</ul>}</div>
      <Dialog open={!!warn} onClose={() => setWarn(null)} title={`Warn about ${warn?.reported_name ?? ''}`}>{warn && <Warn r={warn} turf={turf} done={(m) => { setNote(m); setWarn(null); }} />}</Dialog>
      <Confirm open={!!gone} onClose={() => setGone(null)} title="Delete this report?" yes="Delete report" no="Keep it" run={async () => { await api(`/admin/reports/${gone.report_id}`, { method: 'DELETE' }); refresh(); }}>The report about {gone?.reported_name} is deleted for good. No one is told.</Confirm>
    </>
  );
}
