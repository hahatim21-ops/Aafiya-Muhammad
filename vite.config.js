import { defineConfig } from 'vite';
import { readFileSync } from 'node:fs';

const meta = JSON.parse(readFileSync(new URL('./src/generated/meta.json', import.meta.url), 'utf8'));

export default defineConfig({
  // relative base so dist/ works on Netlify, Vercel and GitHub Pages sub-paths alike
  base: './',
  server: { host: true },
  build: { target: 'es2020', assetsInlineLimit: 0, chunkSizeWarningLimit: 800 },
  plugins: [
    {
      name: 'theme-color',
      transformIndexHtml: (html) => html.replace('%THEME_COLOR%', meta.themeColor || '#e9c6d3'),
    },
  ],
});
