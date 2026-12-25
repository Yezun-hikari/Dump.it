import { useEffect, useState } from 'react';
import { api, apiUrl } from './api.ts';

/** Images and downloads cannot send the bearer token, so the server gives out a short-lived one per file. */
const cache = new Map<string, { until: number; url: Promise<string> }>();
export function fileUrl(id: string): Promise<string> {
  const known = cache.get(id);
  if (known && known.until > Date.now()) return known.url;
  const url = api.get<{ token: string }>(`/files/${encodeURIComponent(id)}/token`).then((r) => apiUrl(`/files/${encodeURIComponent(id)}`, { token: r.token }));
  cache.set(id, { until: Date.now() + 5 * 60_000, url });
  url.catch(() => cache.delete(id));
  return url;
}
export function useFileUrl(id: string | null | undefined): string | null {
  const [state, setState] = useState<{ id: string; url: string } | null>(null);
  useEffect(() => {
    if (!id) return;
    let active = true;
    fileUrl(id).then((url) => { if (active) setState({ id, url }); }, () => {}); // offline: callers show a fallback
    return () => { active = false; };
  }, [id]);
  return id && state?.id === id ? state.url : null;
}
