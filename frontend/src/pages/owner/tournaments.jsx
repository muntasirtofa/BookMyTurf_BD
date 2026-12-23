import { useMutation } from '@tanstack/react-query';
import { ChevronLeft, Phone, Plus } from 'lucide-react';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { MatchTicket } from '../../components/booking-ticket.jsx';
import { Confirm } from '../../components/dialogs.jsx';
import { Count } from '../../components/bell.jsx';
import { Dialog, Empty, Field, Problem, unplaced, useTitle } from '../../components/ui.jsx';
import { api, post } from '../../lib/api.js';
import { addDays, day, plural, SPORTS, taka, today } from '../../lib/format.js';
import { Head } from '../app/shell.jsx';
import { useOwner, useRefresh } from './shell.jsx';

const NUMBERS = ['num_teams', 'players_per_team', 'substitutes', 'prize_pool', 'entry_fee', 'advance_fee'];
const blank = (turf) => ({ name: '', turf_id: turf?.turf_id ?? '', sport: turf?.sports[0] ?? '', play_date: addDays(today(), 21), start_time: '15:00', reg_deadline: addDays(today(), 14), num_teams: '8', players_per_team: '7', substitutes: '3', prize_pool: '0', entry_fee: '0', advance_fee: '0', description: '', image_url: '' });

function Form({ t, turfs, done }) {
  const [f, setF] = useState(() => { const b = blank(turfs[0]); return t ? Object.fromEntries(Object.keys(b).map((k) => [k, k === 'start_time' ? t[k].slice(0, 5) : NUMBERS.includes(k) ? String(Number(t[k])) : t[k] ?? ''])) : b; });
  const refresh = useRefresh();
  const save = useMutation({ mutationFn: () => api(t ? `/owner/tournaments/${t.tournament_id}` : '/owner/tournaments', { method: t ? 'PUT' : 'POST', body: { ...f, turf_id: Number(f.turf_id), ...Object.fromEntries(NUMBERS.map((k) => [k, f[k] || '0'])), image_url: f.image_url.trim() || null } }), onSuccess: () => { refresh(); done(); } });
  const sports = turfs.find((x) => x.turf_id === Number(f.turf_id))?.sports ?? Object.keys(SPORTS);
  const set = (more) => { save.reset(); setF((o) => ({ ...o, ...more })); };
  const locked = t?.team_count > 0;
  const mine = { reg_deadline: f.reg_deadline > f.play_date && 'Registration must close on or before match day.', advance_fee: Number(f.advance_fee) > Number(f.entry_fee) && 'This cannot be more than the entry fee.' };
  const bind = (k) => ({ value: f[k], error: mine[k] || save.error?.fields?.[k], onChange: (e) => set({ [k]: e.target.value }) });
  const number = (k, min, max) => ({ type: 'number', inputMode: 'numeric', min, max, required: true, ...bind(k) });
  return (
    <form className="grid max-w-3xl gap-6" onSubmit={(e) => { e.preventDefault(); if (!mine.reg_deadline && !mine.advance_fee) save.mutate(); }}>
      <Field label="Name" required minLength={3} maxLength={150} placeholder="Summer Cup" {...bind('name')} />
      <div className="grid gap-5 sm:grid-cols-2"><Field label="Turf" as="select" required {...bind('turf_id')} onChange={(e) => { const s = turfs.find((x) => x.turf_id === Number(e.target.value)).sports; set({ turf_id: e.target.value, sport: s.includes(f.sport) ? f.sport : s[0] }); }}>{t && !turfs.some((x) => x.turf_id === t.turf_id) && <option value={t.turf_id}>{t.turf_name}</option>}{turfs.map((x) => <option key={x.turf_id} value={x.turf_id}>{x.name}</option>)}</Field>
        <Field label="Sport" as="select" required {...bind('sport')}>{sports.map((s) => <option key={s} value={s}>{SPORTS[s]}</option>)}</Field></div>
      <div><div className="grid gap-5 sm:grid-cols-3"><Field label="Match day" type="date" required min={t ? undefined : addDays(today(), 1)} {...bind('play_date')} /><Field label="Starts at" type="time" required {...bind('start_time')} /><Field label="Last day to register" type="date" required min={t ? undefined : today()} {...bind('reg_deadline')} /></div><p className="mt-2 text-[0.95rem] text-mist">The whole turf is reserved for the tournament that day.</p></div>
      <div className="grid gap-5 sm:grid-cols-3"><Field label="Teams" {...number('num_teams', 2, 128)} /><Field label="Players in a team" {...number('players_per_team', 1, 30)} /><Field label="Substitutes" {...number('substitutes', 0, 15)} /></div>
      <div><div className="grid gap-5 sm:grid-cols-3"><Field label="Prize pool (৳)" {...number('prize_pool', 0, 10000000)} /><Field label="Entry fee, each team (৳)" disabled={locked} {...number('entry_fee', 0, 10000000)} /><Field label="Of that, pay online (৳)" disabled={locked} {...number('advance_fee', 0, 10000000)} /></div>{locked && <p className="mt-2 text-[0.95rem] text-mist">The fees are fixed, because teams have already registered.</p>}</div>
      <Field label="Description (optional)" as="textarea" maxLength={2000} placeholder="Format, rules, prizes" {...bind('description')} />
      <Field label="Picture link (optional)" inputMode="url" placeholder="https://" maxLength={1000} {...bind('image_url')} />
      <Problem error={unplaced(save.error, f)} />
      <div className="flex flex-wrap gap-3"><button className="btn btn-main" disabled={save.isPending}>{save.isPending ? 'Saving' : t ? 'Save changes' : 'Create tournament'}</button><button type="button" className="btn btn-line" onClick={done}>Go back</button></div>
    </form>
  );
}

function Teams({ t }) {
  const { data, error, refetch } = useOwner(`teams${t.tournament_id}`, `/owner/tournaments/${t.tournament_id}/teams`, { staleTime: 0 });
  const refresh = useRefresh(), [no, setNo] = useState(null);
  const act = useMutation({ mutationFn: ({ r, what }) => post(`/owner/teams/${r.reg_id}/${what}`), onSettled: refresh, onSuccess: () => setNo(null) });
  if (error && !data) return <Problem error={error} retry={refetch} />;
  if (!data) return <div className="skeleton h-40" />;
  if (!data.length) return <p className="text-mist">No team has registered yet.</p>;
  return (
    <><Problem error={act.error} />
      <ul className="border-t border-line">{data.map((r) => (
        <li key={r.reg_id} className="border-b border-line py-4 wrap-anywhere"><div className="flex items-start justify-between gap-4"><h3 className="text-lg font-semibold">{r.team_name}</h3>{r.reg_code && <p className="num pt-1 text-2xl tracking-wider"><span className="sr-only">Code </span>{r.reg_code}</p>}</div>
          <p>{r.captain_name} <a className="link ml-2 inline-flex min-h-11 items-center gap-1.5" href={`tel:${r.captain_phone}`}><Phone className="size-4" aria-hidden="true" />{r.captain_phone}</a></p>
          <p className="text-mist">{taka(r.paid)} of {taka(t.entry_fee)} paid</p>
          {r.status === 'pending' && (no === r.reg_id
            ? <div className="mt-3 flex flex-wrap items-center gap-2"><p className="w-full">Turn this team away?{r.paid > 0 && ` You owe them a refund of ${taka(r.paid)}.`}</p><button className="btn btn-bad btn-small" disabled={act.isPending} onClick={() => act.mutate({ r, what: 'decline' })}>Decline team</button><button className="btn btn-line btn-small" onClick={() => setNo(null)}>Go back</button></div>
            : <div className="mt-3 flex gap-2"><button className="btn btn-main btn-small" disabled={act.isPending} onClick={() => act.mutate({ r, what: 'approve' })}>Approve</button><button className="btn btn-line btn-small" disabled={act.isPending} onClick={() => setNo(r.reg_id)}>Decline</button></div>)}
        </li>))}</ul></>
  );
}

function Invite({ t }) {
  const { data, error, refetch } = useOwner('customers');
  const [ids, setIds] = useState([]), [message, setMessage] = useState('Bring your team and join us!');
  const send = useMutation({ mutationFn: () => post(`/owner/tournaments/${t.tournament_id}/invite`, { user_ids: ids, message }) });
  if (send.isSuccess) return <p role="status" className="text-lg">Invitation sent to {plural(send.data.invited, 'customer')}.</p>;
  if (error && !data) return <Problem error={error} retry={refetch} />;
  if (!data) return <div className="skeleton h-40" />;
  if (!data.length) return <p className="text-mist">You can invite people once they have a confirmed booking with you.</p>;
  const some = data.slice(0, 200), all = ids.length === some.length;   // the server accepts 200 at a time
  return (
    <form className="grid gap-5" onSubmit={(e) => { e.preventDefault(); send.mutate(); }}>
      <fieldset><legend className="font-semibold">Your customers</legend><button type="button" className="link py-2 text-mist" onClick={() => setIds(all ? [] : some.map((c) => c.user_id))}>{all ? 'Choose no one' : 'Choose everyone'}</button>
        <ul className="max-h-64 overflow-y-auto rounded-xl border-[1.5px] border-line">{some.map((c) => <li key={c.user_id}><label className="flex min-h-12 cursor-pointer items-center gap-3 px-4 hover:bg-night-3"><input type="checkbox" className="size-5 flex-none accent-amber" checked={ids.includes(c.user_id)} onChange={() => setIds(ids.includes(c.user_id) ? ids.filter((x) => x !== c.user_id) : [...ids, c.user_id])} /><span className="wrap-anywhere">{c.name}</span></label></li>)}</ul></fieldset>
      <Field label="Message" as="textarea" required minLength={3} maxLength={500} value={message} onChange={(e) => setMessage(e.target.value)} />
      <Problem error={send.error} /><button className="btn btn-main" disabled={!ids.length || message.trim().length < 3 || send.isPending}>{ids.length ? `Invite ${plural(ids.length, 'customer')}` : 'Choose who to invite'}</button>
    </form>
  );
}

export default function OwnerTournaments() {
  const [params, setParams] = useSearchParams(), edit = params.get('edit');
  useTitle(edit === 'new' ? 'New tournament' : 'Tournaments');
  const { data, error, refetch } = useOwner('tournaments', undefined, { staleTime: 5000 }), turfs = useOwner('turfs'), refresh = useRefresh();
  const [ask, setAsk] = useState({}), close = () => setAsk((a) => ({ t: a.t }));
  const t = data?.find((x) => String(x.tournament_id) === edit && x.play_date >= today());
  if ((edit === 'new' || t) && turfs.data?.length) return <><button className="link mb-4 flex min-h-11 items-center gap-1 text-mist" onClick={() => setParams({})}><ChevronLeft className="size-5" aria-hidden="true" />All tournaments</button><Head title={t ? `Edit ${t.name}` : 'New tournament'} /><Form key={edit} t={t} turfs={turfs.data} done={() => setParams({})} /></>;
  const soon = data?.filter((x) => x.play_date >= today()).reverse(), past = data?.filter((x) => x.play_date < today());
  const ticket = (x, over) => (
    <MatchTicket key={x.tournament_id} date={x.play_date} time={x.start_time} title={x.name} venue={`${SPORTS[x.sport]} at ${x.turf_name}`} faded={over}>
      <p className="mt-4 font-semibold">{x.team_count} of {x.num_teams} teams{x.prize_pool > 0 && `, ${taka(x.prize_pool)} prize pool`}</p>{!over && <p>{x.reg_deadline < today() ? 'Registration has closed' : `Register until ${day(x.reg_deadline)}`}, {x.entry_fee > 0 ? `${taka(x.entry_fee)} entry fee` : 'free entry'}</p>}
      <div className="mt-5 flex flex-wrap gap-2"><button className={`btn btn-small ${over ? 'btn-line' : 'bg-night text-chalk hover:bg-night-3'}`} onClick={() => setAsk({ kind: 'teams', t: x })}>Teams<Count n={over ? 0 : x.pending_count} /></button>
        {!over && <>{x.reg_deadline >= today() && <button className="btn btn-line btn-small" onClick={() => setAsk({ kind: 'invite', t: x })}>Invite customers</button>}<button className="btn btn-line btn-small" onClick={() => setParams({ edit: String(x.tournament_id) })}>Edit</button><button className="btn btn-small" onClick={() => setAsk({ kind: 'cancel', t: x })}>Cancel</button></>}</div>
    </MatchTicket>);
  return (
    <>
      <Head title="Tournaments" action={turfs.data?.length > 0 && <button className="btn btn-main" onClick={() => setParams({ edit: 'new' })}><Plus className="size-5" />New tournament</button>} />
      {error && !data ? <Problem error={error} retry={refetch} /> : !data ? <div className="skeleton h-60" /> : !data.length ? <Empty title="No tournaments yet">{turfs.data?.length === 0 ? 'Add a turf first, then you can host a tournament on it.' : 'Host one on your turf, and teams can register online.'}</Empty> : <>
        <div className="grid gap-5">{soon.length ? soon.map((x) => ticket(x, false)) : <p className="text-mist">Nothing planned at the moment.</p>}</div>
        {past.length > 0 && <section className="mt-14"><h2 className="title mb-5 text-3xl">Past tournaments</h2><div className="grid gap-5">{past.map((x) => ticket(x, true))}</div></section>}</>}
      <Dialog open={ask.kind === 'teams'} onClose={close} title={`Teams in ${ask.t?.name ?? ''}`}>{ask.kind === 'teams' && <Teams t={ask.t} />}</Dialog>
      <Dialog open={ask.kind === 'invite'} onClose={close} title={`Invite to ${ask.t?.name ?? ''}`}>{ask.kind === 'invite' && <Invite t={ask.t} />}</Dialog>
      <Confirm open={ask.kind === 'cancel'} onClose={close} title={`Cancel ${ask.t?.name ?? ''}?`} yes="Cancel tournament" no="Keep it" run={async () => { await api(`/owner/tournaments/${ask.t.tournament_id}`, { method: 'DELETE' }); refresh(); }}>{ask.t?.team_count > 0 ? `${plural(ask.t.team_count, 'team')} will be told, and you owe them a refund for anything they paid.` : 'No team has registered yet.'} This cannot be undone.</Confirm>
    </>
  );
}
