import { fold } from '@dumpit/shared';
import { hashRouteOf, parseDeepLink, parseRoute } from '../../lib/router.ts';

const plain = (text: string) => fold(text).normalize('NFD').replace(/\p{M}/gu, '');
/** 0 = best, null = no match. All words have to appear. */
export function score(text: string, query: string): number | null {
  const [x, q] = [plain(text), plain(query.trim())];
  if (!q) return 0;
  if (x === q) return 0;
  if (x.startsWith(q)) return 1;
  const words = q.split(/\s+/);
  if (!words.every((w) => x.includes(w))) return null;
  const starts = x.split(/[^\p{L}\p{N}]+/u);
  if (words.every((w) => starts.some((s) => s.startsWith(w)))) return 2;
  return x.includes(q) ? 3 : 4;
}
/** Best first; rows with the same score keep their order. */
export function rank<T>(rows: T[], text: (row: T) => string, query: string, max: number): T[] {
  return rows.flatMap((row) => { const s = score(text(row), query); return s === null ? [] : [{ row, s }]; })
    .sort((a, b) => a.s - b.s).slice(0, max).map((x) => x.row);
}

const ID = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
/** Route of a pasted link to this app (web address or `dumpit://`) or of a bare id, which `find` looks up. */
export function linkPath(text: string, origin: string, find: (id: string) => string | null): string | null {
  const link = text.trim();
  if (ID.test(link)) return find(link);
  if (/^dumpit:/i.test(link)) return parseDeepLink(link)?.path ?? null;
  if (!link.startsWith(`${origin}/`)) return null;
  const url = new URL(link);
  // The address behind a proxy can have a folder of its own, which is not part of the route.
  const pathname = `/${link.slice(origin.length + 1).split(/[?#]/, 1)[0]}`;
  const path = url.hash.startsWith('#/') ? url.hash.slice(1) : hashRouteOf({ pathname, search: url.search, hash: url.hash })?.slice(2) ?? null;
  return path && parseRoute(path).name !== 'not-found' ? path : null;
}
