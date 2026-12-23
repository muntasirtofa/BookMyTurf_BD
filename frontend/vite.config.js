import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';

/** Tells the browser about the two main fonts straight away, so text does not change shape a moment after it appears. */
const fonts = {
  name: 'preload-fonts',
  transformIndexHtml: { order: 'post', handler: (_, { bundle }) => Object.keys(bundle ?? {}).filter((f) => /(anek-bangla-latin-standard|hanken-grotesk-latin-wght).*\.woff2$/.test(f))
    .map((f) => ({ tag: 'link', attrs: { rel: 'preload', as: 'font', type: 'font/woff2', href: `/${f}`, crossorigin: '' }, injectTo: 'head-prepend' })) },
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

export default defineConfig({
  plugins: [react(), tailwindcss(), fonts, fingerprint],
  // The API is always same-origin, in development through this proxy and in production through Vercel.
  server: { port: 5173, strictPort: true, proxy: { '/api': process.env.API_URL ?? 'http://127.0.0.1:8000' } },
});
