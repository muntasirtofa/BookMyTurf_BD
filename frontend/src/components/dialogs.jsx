import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { post } from '../lib/api.js';
import { useUser } from '../lib/auth.js';
import { Dialog, Field, Problem, StarPicker } from './ui.jsx';

export function ReviewDialog({ name, path, open, onClose }) {
  const [rating, setRating] = useState(0), [comment, setComment] = useState('');
  const qc = useQueryClient();
  const close = () => { setRating(0); setComment(''); send.reset(); onClose(); };
  const send = useMutation({ mutationFn: () => post(path, { rating, comment }), onSuccess: () => { for (const k of ['turf', 'turfs', 'bookings', 'friends']) qc.invalidateQueries({ queryKey: [k] }); close(); } });
  return <Dialog open={open} onClose={close} title={`Review ${name}`}><form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); send.mutate(); }}>
    <StarPicker value={rating} onChange={setRating} /><Field label="Your review" as="textarea" required maxLength={1000} value={comment} onChange={(e) => setComment(e.target.value)} />
    <Problem error={send.error} /><button className="btn btn-main" disabled={!rating || !comment.trim() || send.isPending}>Post review</button></form></Dialog>;
}

export function ReportDialog({ title, path, next, open, onClose }) {
  const [reason, setReason] = useState('');
  const { user } = useUser();
  const send = useMutation({ mutationFn: () => post(path, { reason }) });
  return <Dialog open={open} onClose={() => { onClose(); send.reset(); setReason(''); }} title={title}>
    {!user ? <><p className="mb-5 text-mist">Please log in first, so our team can follow up with you.</p><Link className="btn btn-main" to={`/login?next=${encodeURIComponent(next)}`}>Log in</Link></>
      : send.isSuccess ? <p role="status">Thank you. Our team will look into it.</p>
      : <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); send.mutate(); }}><Field label="What is wrong?" as="textarea" required minLength={5} maxLength={2000} value={reason} onChange={(e) => setReason(e.target.value)} /><Problem error={send.error} /><button className="btn btn-main" disabled={reason.trim().length < 5 || send.isPending}>Send report</button></form>}
  </Dialog>;
}

/** Asks before something that cannot be undone. `run` returns a promise. */
export function Confirm({ open, onClose, title, children, yes, no = 'Go back', run }) {
  const act = useMutation({ mutationFn: run, onSuccess: () => { act.reset(); onClose(); } });
  return <Dialog open={open} onClose={() => { act.reset(); onClose(); }} title={title}>
    <div className="mb-6 text-lg">{children}</div><Problem error={act.error} />
    <div className="mt-4 grid gap-3 sm:grid-cols-2"><button className="btn btn-bad" disabled={act.isPending} onClick={() => act.mutate()}>{act.isPending ? 'One moment' : yes}</button><button className="btn btn-line" disabled={act.isPending} onClick={onClose}>{no}</button></div>
  </Dialog>;
}
