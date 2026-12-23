import { Star, X } from 'lucide-react';
import { motion } from 'motion/react';
import { useEffect, useId, useRef } from 'react';

export function useTitle(title) {
  useEffect(() => { document.title = title ? `${title} | BookMyTurf BD` : 'BookMyTurf BD: book football and cricket turfs in Dhaka'; }, [title]);
}

export function Mark({ className = 'size-8' }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
      <circle cx="16" cy="16" r="16" fill="#1a7a3a" /><circle cx="16" cy="16" r="10.5" fill="none" stroke="#fff" strokeWidth="2.6" /><circle cx="16" cy="16" r="4.4" fill="#f5a623" />
    </svg>
  );
}

/** Slides content up the first time it is seen. Used once per section at most. */
export function Reveal({ children, className, delay = 0 }) {
  return (
    <motion.div className={className} initial={{ opacity: 0, y: 36 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, margin: '0px 0px -12% 0px' }}
      transition={{ duration: 0.8, delay, ease: [0.2, 0.9, 0.25, 1] }}>{children}</motion.div>
  );
}

export function Rating({ value, count, className = '' }) {
  if (!count) return <span className={`text-mist ${className}`}>No reviews yet</span>;
  return (
    <span className={`inline-flex items-center gap-1.5 ${className}`}>
      <Star className="size-4 fill-amber text-amber" aria-hidden="true" /><span className="font-semibold">{Number(value).toFixed(1)}</span>
      <span className="opacity-75">({count})</span><span className="sr-only">out of 5 stars</span>
    </span>
  );
}

export function StarPicker({ value, onChange }) {
  return (
    <div className="flex" role="radiogroup" aria-label="Your rating">
      {[1, 2, 3, 4, 5].map((n) => (
        <label key={n} className="grid size-11 cursor-pointer place-items-center rounded-lg has-focus-visible:outline-3 has-focus-visible:outline-amber">
          <input type="radio" name="rating" className="sr-only" checked={value === n} onChange={() => onChange(n)} aria-label={`${n} star${n > 1 ? 's' : ''}`} />
          <Star className={`size-7 transition-colors ${n <= value ? 'fill-amber text-amber' : 'text-line'}`} aria-hidden="true" />
        </label>
      ))}
    </div>
  );
}

export function Field({ label, hint, error, as: Tag = 'input', children, className = '', ...props }) {
  const id = useId();
  const note = error || hint;
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1.5 block font-semibold">{label}</label>
      <Tag id={id} className={`field ${Tag === 'textarea' ? 'min-h-32 resize-y' : ''}`} aria-invalid={error ? true : undefined} aria-describedby={note ? `${id}-note` : undefined} {...props}>{children}</Tag>
      {note && <p id={`${id}-note`} className={`mt-1.5 text-[0.95rem] ${error ? 'text-bad' : 'text-mist'}`}>{note}</p>}
    </div>
  );
}

/** The error, unless it is already shown under one of the form's own fields. */
export const unplaced = (error, form) => (Object.keys(error?.fields ?? {}).some((k) => k in form) ? null : error);

export function Problem({ error, retry }) {
  if (!error) return null;
  return (
    <div role="alert" className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl bg-bad/12 px-4 py-3 text-bad">
      <span className="flex-1 basis-60">{error.message ?? error}</span>
      {retry && <button className="btn btn-line btn-small" onClick={() => retry()}>Try again</button>}
    </div>
  );
}

export function Empty({ title, children, action }) {
  return (
    <div className="grid justify-items-center gap-3 py-20 text-center">
      <svg viewBox="0 0 120 70" className="w-40 text-line" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <rect x="1" y="1" width="118" height="68" rx="3" /><path d="M60 1v68M1 20h16v30H1M119 20h-16v30h16" /><circle cx="60" cy="35" r="13" /><circle cx="60" cy="35" r="3" fill="var(--color-amber)" stroke="none" />
      </svg>
      <h2 className="title mt-2 text-3xl">{title}</h2>
      <p className="max-w-md text-mist">{children}</p>
      {action}
    </div>
  );
}

export function Dialog({ open, onClose, title, side, children }) {
  const ref = useRef(null);
  const id = useId();
  useEffect(() => {
    const d = ref.current;
    if (open && !d.open) { d.showModal(); document.documentElement.style.overflow = 'hidden'; }
    if (!open && d.open) d.close();
    return () => { document.documentElement.style.overflow = ''; };
  }, [open]);
  return (
    <dialog ref={ref} className={side ? 'side' : undefined} aria-labelledby={id} data-lenis-prevent onClose={onClose} onMouseDown={(e) => e.target === ref.current && ref.current.close()}>
      {open && (
        <div className="p-6 sm:p-8">
          <div className="mb-5 flex items-start justify-between gap-4">
            <h2 id={id} className="title text-3xl">{title}</h2>
            <button className="-mt-1 -mr-2 grid size-11 flex-none place-items-center rounded-full hover:bg-night-3" onClick={() => ref.current.close()} aria-label="Close"><X /></button>
          </div>
          {children}
        </div>
      )}
    </dialog>
  );
}

/** Initials on a disc, coloured the same way for the same person every time. */
const DISCS = ['#1a7a3a', '#7a5a12', '#23607a', '#7a3a2a', '#4a5f1c', '#5c4580'];
export function Avatar({ id, name, className = 'size-12 text-xl' }) {
  const words = name.trim().split(/\s+/);
  const letters = [words[0], words.length > 1 && words.at(-1)].filter(Boolean).map((w) => [...w][0]).join('').toUpperCase();
  return <span aria-hidden="true" className={`num grid flex-none place-items-center rounded-full pt-0.5 text-white ${className}`} style={{ background: DISCS[id % DISCS.length] }}>{letters}</span>;
}

export function PageHead({ title, children, aside }) {
  return (
    <header className="wrap grid gap-6 pt-28 pb-8 sm:pt-40 sm:pb-10 lg:grid-cols-[1fr_auto] lg:items-end">
      <div>
        <h1 className="display text-[clamp(3.2rem,9vw,7rem)]">{title}</h1>
        {children && <p className="mt-4 max-w-xl text-lg text-mist">{children}</p>}
      </div>
      {aside}
    </header>
  );
}
