import { useMutation } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { post } from '../lib/api.js';
import { Field, Problem } from './ui.jsx';

/** Asks for the code we emailed. `send` gets the code; `back` returns to the form before it. */
export function ConfirmCode({ token, send, back, backLabel, button, autoFocus }) {
  const [otp, setOtp] = useState(''), [wait, setWait] = useState(30);
  const check = useMutation({ mutationFn: () => send(otp), onError: () => setOtp('') });
  const again = useMutation({ mutationFn: () => post('/auth/resend', { token }), onSuccess: () => { check.reset(); setOtp(''); setWait(30); } });
  useEffect(() => { if (wait <= 0) return undefined; const t = setTimeout(() => setWait(wait - 1), 1000); return () => clearTimeout(t); }, [wait]);
  return (
    <form className="grid gap-5" onSubmit={(e) => { e.preventDefault(); if (!check.isPending) check.mutate(); }}>
      <Field label="6-digit code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" required autoFocus={autoFocus} hint="Nothing there after a minute? Look in your spam folder too." value={otp}
        onChange={(e) => { check.reset(); setOtp(e.target.value.replace(/\D/g, '').slice(0, 6)); }} />
      <Problem error={check.error ?? again.error} />
      <button className="btn btn-main" disabled={check.isPending || otp.length !== 6}>{check.isPending ? 'Checking' : button}</button>
      <div className="flex flex-wrap items-center gap-x-6">
        <button type="button" className="link min-h-11 disabled:no-underline disabled:opacity-60" disabled={wait > 0 || again.isPending} onClick={() => again.mutate()}>{again.isPending ? 'Sending' : wait > 0 ? `Send a new code in ${wait}s` : 'Send a new code'}</button>
        <button type="button" className="link min-h-11 text-mist" onClick={back}>{backLabel}</button>
      </div>
      <p role="status" className="empty:hidden">{again.isSuccess && wait > 0 ? 'We sent a new code. The old one no longer works.' : ''}</p>
    </form>
  );
}
