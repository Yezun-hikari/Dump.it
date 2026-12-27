import { useSyncExternalStore } from 'react';

/**
 * Hash routes ("/#/project/<id>?task=<id>") work without server support on the web, in Electron and in Capacitor.
 * The path selects the view. Overlays that deserve a link live in the query: `task`, `settings`, `issue`.
 */
export type RouteName =
  | 'inbox' | 'today' | 'upcoming' | 'assigned' | 'filters-labels' | 'project' | 'label' | 'filter' | 'projects' | 'workspace'
  | 'reporting' | 'productivity' | 'notifications' | 'templates' | 'search' | 'browse' | 'github'
  | 'login' | 'register' | 'forgot' | 'reset' | 'confirm-email' | 'invite' | 'join' | 'public' | 'server' | 'quick-add' | 'not-found';
export interface Route { name: RouteName; id: string; query: Record<string, string> }

const NAMES = new Set<string>([
  'inbox', 'today', 'upcoming', 'assigned', 'filters-labels', 'project', 'label', 'filter', 'projects', 'workspace',
  'reporting', 'productivity', 'notifications', 'templates', 'search', 'browse', 'github',
  'login', 'register', 'forgot', 'reset', 'confirm-email', 'invite', 'join', 'public', 'server', 'quick-add',
]);
const NEEDS_ID = new Set(['project', 'label', 'filter', 'workspace', 'invite', 'public']);

function decode(text: string): string {
  try { return decodeURIComponent(text); } catch { return text; }
}

/** An empty path has the name `home`, resolved by the shell to the user's home view. */
export function parseRoute(path: string): Route | { name: 'home'; id: ''; query: Record<string, string> } {
  const [pathname = '', search = ''] = path.replace(/^#/, '').split(/\?(.*)/s);
  const [name = '', id = ''] = pathname.split('/').filter(Boolean).map(decode);
  const query = Object.fromEntries(new URLSearchParams(search));
  if (!name) return { name: 'home', id: '', query };
  if (name === 'task' && id) return { name: 'home', id: '', query: { ...query, task: id } };
  if (!NAMES.has(name) || (NEEDS_ID.has(name) && !id)) return { name: 'not-found', id: '', query };
  return { name: name as RouteName, id, query };
}

export function routePath(name: string, id = '', query: Record<string, string | undefined> = {}): string {
  const params = new URLSearchParams(Object.entries(query).filter((e): e is [string, string] => e[1] !== undefined));
  return `/${name === 'home' ? '' : name}${id && `/${encodeURIComponent(id)}`}${params.size ? `?${params}` : ''}`;
}

/** View keys are those of `ViewOptions.view`, plus `inbox` and the names of the other pages. */
export function viewPath(view: string): string {
  const i = view.indexOf(':');
  return i < 0 ? routePath(view) : routePath(view.slice(0, i), view.slice(i + 1));
}
export function routeView(route: { name: string; id: string }): string {
  return route.id ? `${route.name}:${route.id}` : route.name;
}

const current = () => location.hash.replace(/^#/, '') || '/';
const subscribe = (l: () => void) => { window.addEventListener('hashchange', l); return () => window.removeEventListener('hashchange', l); };

let cachedPath: string | undefined;
let cached: ReturnType<typeof parseRoute>;
export function getRoute() {
  const path = current();
  if (path !== cachedPath) { cachedPath = path; cached = parseRoute(path); }
  return cached;
}
export function useRoute() { return useSyncExternalStore(subscribe, getRoute); }

export function navigate(path: string, options: { replace?: boolean } = {}): void {
  if (options.replace) location.replace(`#${path}`);
  else location.hash = path;
}
/** Changes the query of the current page; undefined removes a key. */
export function setQuery(patch: Record<string, string | undefined>, options?: { replace?: boolean }): void {
  const { name, id, query } = getRoute();
  navigate(routePath(name, id, { ...query, ...patch }), options);
}

/** Links from the server have normal paths with the secret behind "#" ("/invite/<id>#<secret>"): becomes `query.token`. */
export function hashRouteOf({ pathname, search, hash }: { pathname: string; search: string; hash: string }): string | null {
  if (pathname === '/' || pathname === '/index.html') return null;
  const query = new URLSearchParams(search);
  if (hash.length > 1) query.set('token', decode(hash.slice(1)));
  return `/#${pathname}${query.size ? `?${query}` : ''}`;
}
export function normalizeLocation(): void {
  const target = hashRouteOf(location);
  if (target) history.replaceState(null, '', target);
}

export interface QuickAddPrefill { content?: string; description?: string; date?: string; priority?: string }
/** `dumpit://…` as described in docs/PLATFORM.md. Never changes data, only opens or prefills. */
export function parseDeepLink(link: string): { path?: string; quickAdd?: QuickAddPrefill } | null {
  const match = /^dumpit:\/*([^/?#]*)\/?([^?#]*)(?:\?([^#]*))?/i.exec(link);
  if (!match) return link.startsWith('/') ? { path: link } : null;
  const [, host = '', rest = '', search = ''] = match;
  const q = Object.fromEntries(new URLSearchParams(search));
  switch (host.toLowerCase()) {
    case '': return { path: '/' };
    case 'addtask': case 'openquickadd':
      return { quickAdd: { content: q.content, description: q.description, date: q.date, priority: q.priority } };
    case 'task': return q.id || rest ? { path: routePath('task', q.id || decode(rest)) } : null;
    case 'project': case 'filter': return q.id || rest ? { path: routePath(host.toLowerCase(), q.id || decode(rest)) } : null;
    case 'label': return q.name || rest ? { path: routePath('label', q.name || decode(rest)) } : null;
    case 'search': return { path: routePath('search', '', { q: q.query }) };
    case 'labels': case 'filters': return { path: '/filters-labels' };
    case 'settings': return { path: routePath('home', '', { settings: q.page || 'account' }) };
    default: return parseRoute(host).name === 'not-found' ? null : { path: `/${host.toLowerCase()}` };
  }
}
