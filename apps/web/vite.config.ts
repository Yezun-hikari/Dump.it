import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

/** Writes the list of built files into the service worker, which caches them for offline starts. */
function precache(): Plugin {
  let dir = '';
  return {
    name: 'dumpit-precache',
    apply: 'build',
    configResolved(config) { dir = resolve(config.root, config.build.outDir); },
    closeBundle() {
      const files = readdirSync(dir, { recursive: true, withFileTypes: true })
        .filter((f) => f.isFile() && f.name !== 'sw.js' && !f.name.endsWith('.map'))
        .map((f) => join(f.parentPath, f.name).slice(dir.length).replaceAll('\\', '/')).sort();
      const hash = createHash('sha256');
      for (const f of files) hash.update(f).update(readFileSync(join(dir, f)));
      const sw = join(dir, 'sw.js');
      writeFileSync(sw, readFileSync(sw, 'utf8')
        .replace("'__VERSION__'", JSON.stringify(hash.digest('hex').slice(0, 12)))
        .replace("['__ASSETS__']", JSON.stringify(files.map((f) => (f === '/index.html' ? '/' : f)))));
    },
  };
}

/** `--mode demo`: another entry that simulates the server, and no manifest, because the demo is not meant to be installed. */
const demo = (): Plugin => ({
  name: 'dumpit-demo',
  transformIndexHtml: { order: 'pre', handler: (html) => html.replace('/src/main.tsx', '/src/demo/main.ts').replace(/\s*<link rel="manifest"[^>]*>/, '') },
});

export default defineConfig(({ mode }) => ({
  test: { css: { include: /theme\.css/ } },
  plugins: [react(), ...(mode === 'demo' ? [demo()] : [precache()])],
  server: { port: 5173, strictPort: true, proxy: { '/api': { target: process.env.DUMPIT_SERVER ?? 'http://localhost:8080', ws: true } } },
}));
