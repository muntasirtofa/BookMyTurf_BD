import { Moon, Sun } from 'lucide-react';
import { useEffect } from 'react';
import { saving } from '../lib/ahead.js';
import { prepare, setTheme, theme, useWanted } from '../lib/theme.js';

export function ThemeSwitch({ className = '' }) {
  const light = useWanted() === 'light', next = light ? 'dark' : 'light';
  useEffect(() => { if (saving()) return undefined; const t = setTimeout(prepare, 3500); return () => clearTimeout(t); }, []);
  return (
    <button type="button" className={`grid size-12 max-[359px]:size-10 flex-none place-items-center rounded-full hover:bg-chalk/10 ${className}`} aria-label={`Switch to ${next} mode`} title={`Switch to ${next} mode`}
      onPointerEnter={prepare} onFocus={prepare} onClick={() => setTheme(next)}>
      <span key={next} className={theme.busy() ? 'animate-[turn_.5s_var(--ease-kick)]' : ''}>{light ? <Moon className="size-5.5" aria-hidden="true" /> : <Sun className="size-5.5" aria-hidden="true" />}</span>
    </button>
  );
}
