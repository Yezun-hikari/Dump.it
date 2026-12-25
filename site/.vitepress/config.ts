import { existsSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { defineConfig } from 'vitepress';

const root = resolve(import.meta.dirname, '../..');
const docs = join(root, 'docs');
const repo = 'https://github.com/Yezun-hikari/Dump.it';
const demo = 'https://yezun.de/Dump.it/demo/';

const reference = [
  { text: 'Overview and tasks', link: '/API' },
  { text: 'Files, import, backups', link: '/API-CONTENT' },
  { text: 'Notifications, calendars, webhooks', link: '/API-MESSAGING' },
  { text: 'AI and MCP', link: '/API-ASSISTANT' },
  { text: 'GitHub', link: '/API-GITHUB' },
  { text: 'Commands', link: '/COMMANDS' },
];

/** The pages are the files in docs/, which must also work when somebody reads them on GitHub. */
export default defineConfig({
  title: 'Dump.it',
  description: 'Self-hosted to-do app for the browser, Windows, macOS, Android and Wear OS',
  lang: 'en',
  base: '/Dump.it/',
  srcDir: '../docs',
  srcExclude: ['README.md', 'research/**'],
  outDir: 'dist',
  cleanUrls: true,
  lastUpdated: true,
  sitemap: { hostname: 'https://yezun.de/Dump.it/' },
  head: [
    ['link', { rel: 'icon', href: '/Dump.it/logo.svg', type: 'image/svg+xml' }],
    ['meta', { name: 'theme-color', content: '#017c59' }],
    ['meta', { property: 'og:title', content: 'Dump.it' }],
    ['meta', { property: 'og:description', content: 'The to-do app that belongs to you. Self-hosted, for the browser, Windows, macOS, Android and Wear OS.' }],
  ],
  vite: {
    publicDir: resolve(import.meta.dirname, '../public'),
    // The pages are outside of site/, so Node would not find Vue from there.
    plugins: [{
      name: 'vue-for-docs',
      enforce: 'pre',
      resolveId(id, importer, { ssr }) {
        if (!/^vue(\/|$)/.test(id)) return null;
        if (ssr) return { id, external: true };
        return importer && !relative(docs, importer).startsWith('..') ? this.resolve(id, import.meta.filename, { skipSelf: true }) : null;
      },
    }],
  },
  markdown: {
    config(md) {
      // Links to files that are no page of this site lead to GitHub.
      md.core.ruler.push('repo-links', ({ tokens, env }) => {
        for (const link of tokens.flatMap((t) => t.children ?? []).filter((t) => t.type === 'link_open')) {
          const href = link.attrGet('href')!;
          if (/^([a-z]+:|#|\/)/i.test(href)) continue;
          const [path = '', hash] = href.split('#');
          const file = resolve(dirname((env as { path: string }).path), path);
          const page = relative(docs, file).replaceAll('\\', '/');
          if (path.endsWith('.md') && !page.startsWith('..') && page !== 'README.md') continue;
          if (!existsSync(file)) throw new Error(`${(env as { path: string }).path}: ${href} does not exist`);
          link.attrSet('href', `${repo}/blob/main/${relative(root, file).replaceAll('\\', '/')}${hash ? `#${hash}` : ''}`);
        }
      });
    },
  },
  themeConfig: {
    logo: '/logo.svg',
    search: { provider: 'local' },
    outline: [2, 3],
    nav: [
      { text: 'Guide', link: '/guide/getting-started', activeMatch: '/guide/' },
      { text: 'Self-hosting', link: '/SELF-HOSTING' },
      { text: 'API', link: '/API', activeMatch: '/(API|COMMANDS)' },
      { text: 'Demo', link: demo },
      { text: 'Download', link: `${repo}/releases/latest` },
    ],
    sidebar: [
      {
        text: 'Guide', items: [
          { text: 'Getting started', link: '/guide/getting-started' },
          { text: 'Tasks and dates', link: '/guide/tasks' },
          { text: 'Filters', link: '/guide/filters' },
          { text: 'Working together', link: '/guide/collaboration' },
          { text: 'GitHub', link: '/guide/github' },
          { text: 'Apps', link: '/guide/apps' },
          { text: 'Keyboard shortcuts', link: '/guide/shortcuts' },
        ],
      },
      { text: 'Server', items: [{ text: 'Self-hosting', link: '/SELF-HOSTING' }] },
      { text: 'HTTP API', items: reference },
      {
        text: 'Development', collapsed: true, items: [
          { text: 'Architecture', link: '/ARCHITECTURE' },
          { text: 'Web app', link: '/WEB' },
          { text: 'Platform interface', link: '/PLATFORM' },
        ],
      },
    ],
    socialLinks: [{ icon: 'github', link: repo }],
    editLink: { pattern: `${repo}/edit/main/docs/:path`, text: 'Edit this page on GitHub' },
    footer: { message: 'Not affiliated with Todoist or Doist.' },
  },
});
