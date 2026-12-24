import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { createHash } from 'node:crypto';
import { copyFileSync, readFileSync } from 'node:fs';
import { defineConfig } from 'vite';

let base = '/';
/** Tells the browser about the two main fonts straight away, so text does not change shape a moment after it appears. */
const fonts = {
  name: 'preload-fonts',
  configResolved: (c) => { base = c.base; },
  transformIndexHtml: { order: 'post', handler: (_, { bundle }) => Object.keys(bundle ?? {}).filter((f) => /(anek-bangla-latin-standard|hanken-grotesk-latin-wght).*\.woff2$/.test(f))
    .map((f) => ({ tag: 'link', attrs: { rel: 'preload', as: 'font', type: 'font/woff2', href: `${base}${f}`, crossorigin: '' }, injectTo: 'head-prepend' })) },
};

/** The security rules in vercel.json only let the small script in index.html run if its fingerprint matches. */
const fingerprint = {
  name: 'check-script-fingerprint',
  apply: 'build',
  transformIndexHtml: { order: 'post', handler: (html) => {
    const rules = readFileSync(new URL('../vercel.json', import.meta.url), 'utf8');
    for (const [, code] of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) {
      const sum = createHash('sha256').update(code).digest('base64');
      if (!rules.includes(`'sha256-${sum}'`)) throw new Error(`index.html changed. Put 'sha256-${sum}' in script-src in vercel.json.`);
    }
  } },
};

/** `--mode pages` builds the preview for GitHub Pages, which lives in a folder such as /BookMyTurf_BD/ and has no server. */
const preview = (base) => ({
  name: 'github-pages', enforce: 'pre',
  transform: (code, id) => (/[\\/]src[\\/].*\.(jsx?|json)$/.test(id) ? { code: code.replaceAll('/img/', `${base}img/`).replaceAll('\\/img\\/', `${base}img/`.replaceAll('/', '\\/')), map: null } : undefined),
  // GitHub shows 404.html for addresses that are not files, so a copy of the app opens the right page.
  writeBundle: ({ dir }) => copyFileSync(`${dir}/index.html`, `${dir}/404.html`),
});

export default defineConfig(({ mode }) => {
  const base = mode === 'pages' ? process.env.BASE_PATH ?? '/BookMyTurf_BD/' : '/';
  return {
  base, build: { outDir: mode === 'pages' ? 'dist-preview' : 'dist' },
  plugins: [react(), tailwindcss(), fonts, fingerprint, mode === 'pages' && preview(base)],
  // The API is always same-origin, in development through this proxy and in production through Vercel.
  server: { port: 5173, strictPort: true, proxy: { '/api': process.env.API_URL ?? 'http://127.0.0.1:8000' } },
  };
});
