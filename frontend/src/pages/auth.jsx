import { useMutation } from '@tanstack/react-query';
import { ArrowRight, Eye, EyeOff, Store, Volleyball } from 'lucide-react';
import { useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router';
import { ConfirmCode } from '../components/confirm-code.jsx';
import { Field, Problem, unplaced, useTitle } from '../components/ui.jsx';
import { pic } from '../lib/pictures.js';
import { post, safeNext, PREVIEW } from '../lib/api.js';
import { homeFor, useAuthActions, useUser } from '../lib/auth.js';
import { SPORTS } from '../lib/format.js';

function Frame({ title, intro, children, photo = '/img/pitch-dusk.webp' }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-2">
      <div className="mx-auto w-full max-w-xl px-5 pt-28 pb-14 sm:px-10"><h1 className="display text-[clamp(3rem,6vw,4.6rem)]">{title}</h1>{intro && <div className="mt-3 text-lg text-mist">{intro}</div>}<div className="mt-8">{children}</div></div>
      <div className="relative hidden lg:block"><img {...pic(photo, '50vw')} alt="" loading="lazy" className="absolute inset-0 size-full object-cover" /><div className="absolute inset-x-0 top-0 h-40 bg-[linear-gradient(var(--color-night),transparent)]" /></div>
    </div>
  );
}

function PasswordField({ error, ...props }) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative"><Field type={show ? 'text' : 'password'} maxLength={128} required error={error} {...props} />
      <button type="button" onClick={() => setShow(!show)} aria-label={show ? 'Hide password' : 'Show password'} className="absolute top-[34px] right-1.5 grid size-11 place-items-center rounded-lg text-mist hover:text-chalk">{show ? <EyeOff className="size-5" /> : <Eye className="size-5" />}</button></div>
  );
}

function useForm(initial) {
  const [f, setF] = useState(initial);
  return [f, (k) => ({ value: f[k], onChange: (e) => setF((o) => ({ ...o, [k]: e.target.value })) })];
}
const submit = (m) => (e) => { e.preventDefault(); if (!m.isPending) m.mutate(); };

const KINDS = [[false, Volleyball, 'I want to play', 'Book turfs, join games and add friends.'], [true, Store, 'I own a turf', 'List your turf and manage its bookings.']];
const signupLink = (owner, next) => { const q = new URLSearchParams(); if (owner) q.set('as', 'owner'); else if (next) q.set('next', next); return `/signup${q.size ? `?${q}` : ''}`; };

/** Shown instead of the forms in the preview, which has no accounts. */
function Soon({ title }) {
  useTitle(title);
  return (
    <Frame title="Opening soon" photo="/img/training.webp" intro="This is a preview of BookMyTurf BD. Accounts and online booking open when the site launches.">
      <div className="grid gap-3 sm:grid-cols-2"><Link className="btn btn-main" to="/turfs">Look at the turfs</Link><Link className="btn btn-line" to="/contact">Contact us</Link></div>
    </Frame>
  );
}

function LoginPage() {
  useTitle('Log in');
  const [params] = useSearchParams();
  const next = safeNext(params.get('next')), navigate = useNavigate();
  const { user } = useUser(), { login } = useAuthActions();
  const [f, bind] = useForm({ email: '', password: '' });
  const go = useMutation({ mutationFn: () => login(f), onSuccess: (u) => navigate(next ?? homeFor(u), { replace: true }) });
  if (user && !go.isPending && !go.isSuccess) return <Navigate to={next ?? homeFor(user)} replace />;
  return (
    <Frame title="Welcome back" intro="Players and turf owners log in here. We take you straight to your own page.">
      {params.get('ended') && !go.error && <p role="status" className="mb-6 rounded-xl bg-turf/30 px-4 py-3 font-semibold">You were logged out. Log in to carry on where you left off.</p>}
      <form className="grid gap-5" onSubmit={submit(go)}>
        <Field label="Email" type="email" autoComplete="email" required {...bind('email')} /><PasswordField label="Password" autoComplete="current-password" {...bind('password')} />
        <Problem error={go.error} /><button className="btn btn-main" disabled={go.isPending}>{go.isPending ? 'Logging in' : 'Log in'}</button>
        <Link to="/forgot" className="link w-fit py-2">Forgot password?</Link>
      </form>
      <h2 className="title mt-8 border-t border-line pt-8 text-2xl">New here? Create an account</h2>
      <ul className="mt-4 grid gap-3">{KINDS.map(([owner, Icon, name, text]) => (
        <li key={name}><Link to={signupLink(owner, next)} className="group flex items-center gap-4 rounded-2xl border-[1.5px] border-line p-4 transition-colors hover:border-edge">
          <Icon className="size-7 flex-none text-gold" aria-hidden="true" /><span className="flex-1"><span className="block font-semibold">{name}</span><span className="block text-[0.97rem] text-mist">{text}</span></span>
          <ArrowRight className="size-5 flex-none transition-transform group-hover:translate-x-1" aria-hidden="true" /></Link></li>))}</ul>
    </Frame>
  );
}

// Phones often reload this page while someone looks up the code in their mail app. The password is never kept.
const WAITING = 'bmt-confirm';
const waiting = () => { try { const w = JSON.parse(sessionStorage.getItem(WAITING)); return Date.now() - w.at < 30 * 60_000 ? w : null; } catch { return null; } };
const keep = (w) => { try { w ? sessionStorage.setItem(WAITING, JSON.stringify(w)) : sessionStorage.removeItem(WAITING); } catch { /* private window */ } };

function SignupPage() {
  const [params, setParams] = useSearchParams();
  const owner = params.get('as') === 'owner', next = safeNext(params.get('next')), navigate = useNavigate();
  useTitle(owner ? 'List your turf' : 'Create an account');
  const { user } = useUser(), { signup, confirm } = useAuthActions();
  const [code, setCode] = useState(waiting);
  const [f, bind] = useForm({ first_name: '', last_name: '', email: '', phone: '', gender: '', favorite_sport: '', business_name: '', password: '', again: '' });
  const go = useMutation({
    mutationFn: () => {
      const { again, business_name, gender, favorite_sport, ...body } = f;
      return signup({ ...body, role: owner ? 'owner' : 'player', ...(owner ? { business_name } : { gender: gender || null, favorite_sport: favorite_sport || null }) });
    },
    onSuccess: (r) => { if (!r.confirm) { enter(r); return; } const w = { token: r.confirm, email: r.email, at: Date.now() }; keep(w); setCode(w); scrollTo(0, 0); },
  });
  const [done, setDone] = useState(false);
  const enter = (u) => { setDone(true); keep(null); navigate(next && u.role === 'player' ? next : homeFor(u), { replace: true }); };
  if (user && !go.isPending && !go.isSuccess && !done) return <Navigate to={homeFor(user)} replace />;
  if (code) return (
    <Frame title="Check your email" photo={owner ? '/img/sports-grill.webp' : '/img/training.webp'} intro={<>We sent a 6-digit code to <strong className="text-chalk wrap-anywhere">{code.email}</strong>. Type it here to open your account. It works for 30 minutes.</>}>
      <ConfirmCode key={code.token} token={code.token} autoFocus button="Open my account" backLabel="Use another email" back={() => { keep(null); go.reset(); setCode(null); }}
        send={async (otp) => enter(await confirm({ token: code.token, otp }))} />
    </Frame>
  );
  const err = go.error?.fields ?? {}, differ = f.again && f.again !== f.password;
  const role = (o) => setParams((p) => { o ? p.set('as', 'owner') : p.delete('as'); return p; }, { replace: true, preventScrollReset: true });
  return (
    <Frame title={owner ? 'List your turf' : 'Join the game'} photo={owner ? '/img/sports-grill.webp' : '/img/training.webp'} intro={<>Already have an account? <Link className="link text-chalk" to={`/login${next ? `?next=${encodeURIComponent(next)}` : ''}`}>Log in</Link></>}>
      <div className="mb-7 grid gap-3 sm:grid-cols-2" role="group" aria-label="Account type">{KINDS.map(([o, Icon, name, text]) => (
        <button key={name} type="button" aria-pressed={o === owner} onClick={() => role(o)} className={`flex items-start gap-3 rounded-2xl border-2 p-4 text-left transition-colors ${o === owner ? 'border-amber bg-night-2' : 'border-line hover:border-edge'}`}>
          <Icon className={`mt-0.5 size-6 flex-none ${o === owner ? 'text-gold' : 'text-mist'}`} aria-hidden="true" /><span><span className="block font-semibold">{name}</span><span className="block text-[0.95rem] leading-snug text-mist">{text}</span></span></button>))}</div>
      <form className="grid gap-5" onSubmit={(e) => { e.preventDefault(); if (!differ && !go.isPending) go.mutate(); }}>
        <div className="grid gap-5 sm:grid-cols-2"><Field label="First name" autoComplete="given-name" required maxLength={49} error={err.first_name} {...bind('first_name')} /><Field label="Last name" autoComplete="family-name" required maxLength={49} error={err.last_name} {...bind('last_name')} /></div>
        {owner && <Field label="Business or turf name" autoComplete="organization" required minLength={2} maxLength={150} error={err.business_name} {...bind('business_name')} />}
        <Field label="Email" type="email" autoComplete="email" required error={err.email} {...bind('email')} />
        <Field label="Phone number" type="tel" autoComplete="tel" placeholder="01XXXXXXXXX" required error={err.phone} {...bind('phone')} />
        {!owner && <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Favourite sport (optional)" as="select" {...bind('favorite_sport')}><option value="">Choose a sport</option>{Object.entries(SPORTS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Field>
          <Field label="Gender (optional)" as="select" {...bind('gender')}><option value="">Prefer not to say</option><option value="male">Male</option><option value="female">Female</option><option value="other">Other</option></Field></div>}
        <PasswordField label="Password" autoComplete="new-password" minLength={8} hint="At least 8 characters. A few unrelated words work well." error={err.password} {...bind('password')} />
        <PasswordField label="Repeat password" autoComplete="new-password" error={differ && 'The passwords do not match.'} {...bind('again')} />
        <Problem error={unplaced(go.error, f)} /><button className="btn btn-main" disabled={go.isPending || differ}>{go.isPending ? 'Creating your account' : owner ? 'Create owner account' : 'Create player account'}</button>
      </form>
    </Frame>
  );
}

function ForgotPage() {
  useTitle('Reset password');
  const [step, setStep] = useState(0);
  const [f, bind] = useForm({ email: '', otp: '', password: '' });
  const send = useMutation({ mutationFn: () => post('/auth/forgot', { email: f.email }), onSuccess: () => setStep(1) });
  const verify = useMutation({ mutationFn: () => post('/auth/verify-otp', { email: f.email, otp: f.otp }), onSuccess: () => setStep(2) });
  const reset = useMutation({ mutationFn: () => post('/auth/reset', { email: f.email, otp: f.otp, new_password: f.password }), onSuccess: () => setStep(3) });
  return (
    <Frame title="Reset password" photo="/img/boots.webp" intro={['We will email you a 6-digit code.', <>If <strong className="text-chalk">{f.email}</strong> has an account, the code is on its way. It works for 10 minutes.</>, 'Code accepted. Choose a new password.', 'Your password is updated, and you are logged out on every device.'][step]}>
      {step === 0 && <form className="grid gap-5" onSubmit={submit(send)}><Field label="Email" type="email" autoComplete="email" required {...bind('email')} /><Problem error={send.error} /><button className="btn btn-main" disabled={send.isPending}>{send.isPending ? 'Sending' : 'Send code'}</button></form>}
      {step === 1 && <form className="grid gap-5" onSubmit={submit(verify)}><Field label="6-digit code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required {...bind('otp')} /><Problem error={verify.error} /><button className="btn btn-main" disabled={verify.isPending || f.otp.length !== 6}>Check code</button><button type="button" className="link w-fit py-2" onClick={() => { verify.reset(); setStep(0); }}>Send a new code</button></form>}
      {step === 2 && <form className="grid gap-5" onSubmit={submit(reset)}><PasswordField label="New password" autoComplete="new-password" minLength={8} hint="At least 8 characters." {...bind('password')} /><Problem error={reset.error} /><button className="btn btn-main" disabled={reset.isPending}>Save new password</button></form>}
      {step === 3 && <Link to="/login" className="btn btn-main">Log in</Link>}
    </Frame>
  );
}

export const Login = () => (PREVIEW ? <Soon title="Log in" /> : <LoginPage />);
export const Signup = () => (PREVIEW ? <Soon title="Create an account" /> : <SignupPage />);
export const Forgot = () => (PREVIEW ? <Soon title="Reset password" /> : <ForgotPage />);
