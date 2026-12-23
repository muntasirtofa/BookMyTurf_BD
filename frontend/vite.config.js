import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

/** Tells the browser about the two main fonts straight away, so text does not change shape a moment after it appears. */
const fonts = {
  name: 'preload-fonts',
  transformIndexHtml: { order: 'post', handler: (_, { bundle }) => Object.keys(bundle ?? {}).filter((f) => /(anek-bangla-latin-standard|hanken-grotesk-latin-wght).*\.woff2$/.test(f))
    .map((f) => ({ tag: 'link', attrs: { rel: 'preload', as: 'font', type: 'font/woff2', href: `/${f}`, crossorigin: '' }, injectTo: 'head-prepend' })) },
};

export default defineConfig({
  plugins: [react(), tailwindcss(), fonts],
  // The API is always same-origin, in development through this proxy and in production through Vercel.
  server: { port: 5173, strictPort: true, proxy: { '/api': process.env.API_URL ?? 'http://127.0.0.1:8000' } },
});
