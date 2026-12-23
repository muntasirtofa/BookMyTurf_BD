import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { Confirm } from '../../components/dialogs.jsx';
import { Field, Problem, unplaced, useTitle } from '../../components/ui.jsx';
import { api, post } from '../../lib/api.js';
import { addDays, day, plural, today } from '../../lib/format.js';
import { Head } from '../app/shell.jsx';
import { useAdmin, useRefresh } from './shell.jsx';

const WHO = { all: 'Everyone', player: 'Players', owner: 'Turf owners' };

export default function Announcements() {
  useTitle('Announcements');
  const blank = { audience: 'all', message: '', ends_on: addDays(today(), 7) };
  const [f, setF] = useState(blank), [gone, setGone] = useState(null);
  const { data, error, refetch } = useAdmin('announcements'), refresh = useRefresh();
  const send = useMutation({ mutationFn: () => post('/admin/announcements', f), onSuccess: () => { refresh(); setF(blank); } });
  const bind = (k) => ({ value: f[k], error: send.error?.fields?.[k], onChange: (e) => { send.reset(); setF({ ...f, [k]: e.target.value }); } });
  return (
    <>
      <Head title="Announcements">Goes to everyone's notifications and stays at the top of their panel until the last day.</Head>
      <form className="grid max-w-3xl gap-5 rounded-3xl bg-night-2 p-5 sm:p-8" onSubmit={(e) => { e.preventDefault(); send.mutate(); }}>
        <Field label="Message" as="textarea" required minLength={5} maxLength={500} placeholder="Eid Mubarak! Please check your venue's hours before you book." {...bind('message')} />
        <div className="grid gap-5 sm:grid-cols-2"><Field label="Who sees it" as="select" {...bind('audience')}>{Object.entries(WHO).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Field><Field label="Last day" type="date" required min={today()} {...bind('ends_on')} /></div>
        <Problem error={unplaced(send.error, f)} />
        <div className="flex flex-wrap items-center gap-4"><button className="btn btn-main" disabled={f.message.trim().length < 5 || send.isPending}>{send.isPending ? 'Sending' : 'Send announcement'}</button>{send.isSuccess && <p role="status" className="font-semibold text-lit">Sent to {plural(send.data.sent_to, 'person', 'people')}</p>}</div>
      </form>
      <section className="mt-14"><h2 className="title text-3xl">Sent before</h2>
        {error && !data ? <Problem error={error} retry={refetch} /> : !data ? <div className="skeleton mt-4 h-40" /> : !data.length ? <p className="mt-3 text-mist">Nothing sent yet.</p>
          : <ul className="mt-4 border-t border-line">{data.map((a) => <li key={a.announcement_id} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-b border-line py-4"><div className="min-w-0 flex-1 basis-64 wrap-anywhere"><p className="font-semibold">{a.message}</p><p className="text-mist">{WHO[a.audience]}, {a.live ? `showing until ${day(a.ends_on)}` : `ended ${day(a.ends_on)}`}</p></div><button className="btn btn-line btn-small" onClick={() => setGone(a)}>{a.live ? 'Take down' : 'Delete'}</button></li>)}</ul>}</section>
      <Confirm open={!!gone} onClose={() => setGone(null)} title={gone?.live ? 'Take this down?' : 'Delete this announcement?'} yes={gone?.live ? 'Take it down' : 'Delete'} no="Keep it" run={async () => { await api(`/admin/announcements/${gone.announcement_id}`, { method: 'DELETE' }); refresh(); }}>It disappears from the panels. The copy in people's notifications stays.</Confirm>
    </>
  );
}
