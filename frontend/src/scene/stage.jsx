import { useReducedMotion, useScroll, useMotionValueEvent } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import { saving } from '../lib/ahead.js';
import { pic } from '../lib/pictures.js';
import { theme } from '../lib/theme.js';

/** The 3D pitch, tied to how far `track` has been scrolled. Falls back to a photo without WebGL. */
export function Stage({ track }) {
  const canvas = useRef(null), scene = useRef(null);
  const still = useReducedMotion();
  const [state, setState] = useState('loading');
  const { scrollYProgress } = useScroll({ target: track, offset: ['start start', 'end end'] });
  useMotionValueEvent(scrollYProgress, 'change', (v) => { if (!still) scene.current?.setProgress(v); });

  useEffect(() => {
    let gone = false, bad = false, cleanup = () => {};
    const boot = async () => {
      const { createPitch } = await import('./pitch.js');
      if (gone) return;
      const s = createPitch(canvas.current, { still, day: theme.get() === 'light', paused: theme.busy, onFail: () => { bad = true; setState('failed'); } });
      scene.current = s;
      if (!still) s.setProgress(scrollYProgress.get());
      const move = (e) => e.pointerType === 'mouse' && s.setPointer((e.clientX / innerWidth) * 2 - 1, (e.clientY / innerHeight) * 2 - 1);
      const size = new ResizeObserver(() => s.resize());
      const seen = new IntersectionObserver(([e]) => (e.isIntersecting ? s.start() : s.stop()));
      const lost = (e) => { e.preventDefault(); s.stop(); setState('failed'); };
      size.observe(canvas.current); seen.observe(canvas.current);
      canvas.current.addEventListener('webglcontextlost', lost);
      addEventListener('pointermove', move, { passive: true });
      const el = canvas.current, off = theme.subscribe(() => s.setDay(theme.get() === 'light'));
      cleanup = () => { off(); size.disconnect(); seen.disconnect(); removeEventListener('pointermove', move); el.removeEventListener('webglcontextlost', lost); s.dispose(); scene.current = null; };
      if (!bad) setState('ready');
    };
    if (saving()) { setState('failed'); return undefined; }   // the visitor asked to use less data
    // The words, buttons and turfs come first. The 3D code is large, so it waits until the browser has a free moment.
    const start = () => boot().catch((e) => { console.warn('3D scene unavailable:', e.message); if (!gone) setState('failed'); });
    const wait = window.requestIdleCallback ? requestIdleCallback(start, { timeout: 600 }) : setTimeout(start, 300);
    return () => { gone = true; (window.cancelIdleCallback ?? clearTimeout)(wait); cleanup(); };
  }, [still]);

  return (
    <div className="absolute inset-0 bg-[image:var(--stage)]" aria-hidden="true">
      {state === 'failed' ? <img {...pic('/img/sports-grill.webp', '100vw')} alt="" className="size-full object-cover opacity-70" />
        : <canvas ref={canvas} className={`size-full transition-opacity duration-700 ${state === 'ready' ? 'opacity-100' : 'opacity-0'}`} />}
    </div>
  );
}
