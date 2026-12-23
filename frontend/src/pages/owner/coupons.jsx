import { useMutation } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { Confirm } from '../../components/dialogs.jsx';
import { Dialog, Empty, Field, Problem, unplaced, useTitle } from '../../components/ui.jsx';
import { api } from '../../lib/api.js';
import { addDays, day, today } from '../../lib/format.js';
import { Head } from '../app/shell.jsx';
import { useOwner, useRefresh } from './shell.jsx';
import { Choices } from './turfs.jsx';

const full = { day: 'numeric', month: 'short', year: 'numeric' };

function Form({ c, turfs, done }) {
  const [f, setF] = useState(c ? { code: c.code, percentage: String(Number(c.percentage)), expires_on: c.expires_on, max_uses: String(c.max_uses), turf_ids: c.turf_ids.filter((id) => turfs.some((t) => t.turf_id === id)) } : { code: '', percentage: '10', expires_on: addDays(today(), 30), max_uses: '50', turf_ids: [] });
  const refresh = useRefresh();
  const save = useMutation({ mutationFn: () => api(c ? `/owner/discounts/${c.discount_id}` : '/owner/discounts', { method: c ? 'PUT' : 'POST', body: f }), onSuccess: () => { refresh(); done(); } });
  const bind = (k) => ({ value: f[k], error: save.error?.fields?.[k], onChange: (e) => { save.reset(); setF({ ...f, [k]: k === 'code' ? e.target.value.toUpperCase() : e.target.value }); } });
  return (
    <form className="grid gap-5" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      <Field label="Code" required minLength={3} maxLength={30} placeholder="SUMMER10" autoComplete="off" hint="Letters, numbers, - and _. Players type this when they book." {...bind('code')} />
      <div className="grid gap-5 sm:grid-cols-2"><Field label="Discount in %" type="number" inputMode="decimal" min={0.01} max={90} step="0.01" required {...bind('percentage')} /><Field label="How many bookings" type="number" inputMode="numeric" min={1} max={100000} required {...bind('max_uses')} /></div>
      <Field label="Last day" type="date" required min={c ? undefined : today()} {...bind('expires_on')} />
      {turfs.length > 1 && <Choices legend={f.turf_ids.length ? 'Works at' : 'Works at all your turfs, or choose some'} options={turfs.map((t) => [t.turf_id, t.name])} value={f.turf_ids} onChange={(turf_ids) => { save.reset(); setF({ ...f, turf_ids }); }} />}
      <Problem error={unplaced(save.error, f)} /><button className="btn btn-main" disabled={save.isPending}>{save.isPending ? 'Saving' : c ? 'Save changes' : 'Create coupon'}</button>
    </form>
  );
}

export default function Coupons() {
  useTitle('Coupons');
  const { data, error, refetch } = useOwner('discounts'), turfs = useOwner('turfs'), refresh = useRefresh();
  const [edit, setEdit] = useState(null), [gone, setGone] = useState(null);
  const over = (c) => c.expired || c.current_uses >= c.max_uses;
  const where = (c) => { const names = c.turf_ids.map((id) => turfs.data?.find((t) => t.turf_id === id)?.name).filter(Boolean); return c.turf_ids.length ? names.join(', ') || 'Only at a turf you removed' : 'All your turfs'; };
  const row = (c) => (
    <li key={c.discount_id} className={`grid gap-x-6 gap-y-3 border-b border-line py-6 sm:grid-cols-[7rem_1fr_auto] sm:items-center ${over(c) ? 'text-mist' : ''}`}>
      <p className="display text-5xl">{Number(c.percentage)}%</p>
      <div className="min-w-0 wrap-anywhere"><h3 className="num text-2xl tracking-wide">{c.code}</h3><p className="text-mist">{where(c)}</p><p>{c.current_uses} of {c.max_uses} used, {c.expired ? 'ended' : 'ends'} {day(c.expires_on, full)}</p></div>
      <div className="flex gap-2"><button className="btn btn-line btn-small" aria-label={`Edit ${c.code}`} onClick={() => setEdit(c)}>Edit</button><button className="btn btn-small text-mist hover:text-white" aria-label={`Delete ${c.code}`} onClick={() => setGone(c)}>Delete</button></div>
    </li>);
  const live = data?.filter((c) => !over(c)), old = data?.filter(over);
  return (
    <>
      <Head title="Coupons" action={<button className="btn btn-main" disabled={!turfs.data} onClick={() => setEdit('new')}><Plus className="size-5" />New coupon</button>}>Give players a reason to fill your quiet hours.</Head>
      {error && !data ? <Problem error={error} retry={refetch} /> : !data ? <div className="skeleton h-48" /> : !data.length ? <Empty title="No coupons yet">Create a code and share it with your players.</Empty> : <>
        {live.length > 0 && <ul className="border-t border-line">{live.map(row)}</ul>}
        {old.length > 0 && <section className="mt-12"><h2 className="title mb-4 text-3xl">Ended or used up</h2><ul className="border-t border-line">{old.map(row)}</ul></section>}</>}
      <Dialog open={!!edit} onClose={() => setEdit(null)} title={edit === 'new' ? 'New coupon' : `Edit ${edit?.code ?? ''}`}>{edit && turfs.data && <Form c={edit === 'new' ? null : edit} turfs={turfs.data} done={() => setEdit(null)} />}</Dialog>
      <Confirm open={!!gone} onClose={() => setGone(null)} title={`Delete ${gone?.code ?? ''}?`} yes="Delete coupon" no="Keep it" run={async () => { await api(`/owner/discounts/${gone.discount_id}`, { method: 'DELETE' }); refresh(); }}>Players can no longer use it. Bookings already made keep their lower price.</Confirm>
    </>
  );
}
