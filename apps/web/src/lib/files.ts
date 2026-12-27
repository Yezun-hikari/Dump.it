import { useEffect, useState } from 'react';
import { api, ApiError, apiUrl } from './api.ts';
import { platform } from './platform.ts';

const KEEP = 5 * 60_000;

/** Images and downloads cannot send the bearer token, so the server gives out a short-lived one per file. */
const cache = new Map<string, { until: number; url: Promise<string> }>();
export function fileUrl(id: string): Promise<string> {
  const known = cache.get(id);
  if (known && known.until > Date.now()) return known.url;
  const url = api.get<{ token: string }>(`/files/${encodeURIComponent(id)}/token`).then((r) => apiUrl(`/files/${encodeURIComponent(id)}`, { token: r.token }));
  cache.set(id, { until: Date.now() + KEEP, url });
  url.catch(() => cache.delete(id));
  return url;
}

/** Pictures as blobs. They are shared, and freed some time after the last use so that going back shows them at once. */
interface Picture { users: number; url: Promise<string>; timer?: ReturnType<typeof setTimeout> }
const pictures = new Map<string, Picture>();
function hold(id: string): Picture {
  let picture = pictures.get(id);
  if (!picture) {
    picture = { users: 0, url: api.blob(`/files/${encodeURIComponent(id)}`).then((blob) => URL.createObjectURL(blob)) };
    pictures.set(id, picture);
    picture.url.catch(() => { if (pictures.get(id) === picture) pictures.delete(id); });
  }
  clearTimeout(picture.timer);
  picture.users++;
  return picture;
}
function release(id: string, picture: Picture): void {
  if (--picture.users) return;
  picture.timer = setTimeout(() => {
    if (pictures.get(id) === picture) pictures.delete(id);
    picture.url.then((url) => URL.revokeObjectURL(url), () => {});
  }, KEEP);
}

/** Reports the address as soon as there is one and keeps trying while the server cannot be reached. Returns a function that stops it. */
export function watchFile(id: string, asBlob: boolean, onUrl: (url: string) => void): () => void {
  let active = true;
  let held: Picture | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const load = (attempt: number) => {
    held = asBlob ? hold(id) : undefined;
    (held?.url ?? fileUrl(id)).then((url) => { if (active) onUrl(url); }, (e: unknown) => {
      held = undefined;
      const temporary = e instanceof ApiError && (e.status === 0 || e.status === 429 || e.status >= 500);
      if (active && temporary) timer = setTimeout(load, Math.min(30_000, 1000 * 2 ** attempt), attempt + 1);
    });
  };
  load(0);
  return () => {
    active = false;
    clearTimeout(timer);
    if (held) release(id, held);
  };
}

/** Null while there is no address: callers show a fallback. */
function useUrl(id: string | null | undefined, asBlob: boolean): string | null {
  const [state, setState] = useState<{ id: string; asBlob: boolean; url: string } | null>(null);
  useEffect(() => (id ? watchFile(id, asBlob, (url) => setState({ id, asBlob, url })) : undefined), [id, asBlob]);
  return id && state?.id === id && state.asBlob === asBlob ? state.url : null;
}
/** An address of the server, also for other programs. */
export const useFileUrl = (id: string | null | undefined) => useUrl(id, false);
/** Only for <img>. The page of the Android app is https, and there Chromium blocks <img> from http://<IP address>, whatever the web view allows; fetch works. */
export const usePictureUrl = (id: string | null | undefined) => useUrl(id, platform.kind === 'android');
