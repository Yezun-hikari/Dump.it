import { useEffect, useState } from 'react';
import { api } from './api.ts';
import type { ServerInfo } from './session.ts';

type Features = ServerInfo['features'];
let loading: Promise<Features | null> | undefined;
/** What the server offers. undefined = not known yet, null = not reachable. */
export function useFeatures(): Features | null | undefined {
  const [features, setFeatures] = useState<Features | null | undefined>();
  useEffect(() => {
    let active = true;
    loading ??= api.get<ServerInfo>('/info').then((r) => r.features, () => { loading = undefined; return null; });
    void loading.then((f) => { if (active) setFeatures(f); });
    return () => { active = false; };
  }, []);
  return features;
}
