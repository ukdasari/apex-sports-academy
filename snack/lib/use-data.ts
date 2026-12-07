import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';

import { useAuth } from './auth';

/** Loads data when the screen comes into focus (and on pull-to-refresh). Skips the call when signed out if `needsAuth`. */
export function useData<T>(fetcher: () => Promise<T>, needsAuth = true) {
  const { session } = useAuth();
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const f = useRef(fetcher);
  useEffect(() => { f.current = fetcher; });
  const uid = session?.user?.id;
  const refresh = useCallback(async () => {
    if (needsAuth && !uid) { setData(null); return; }
    setLoading(true);
    try {
      setData(await f.current());
      setError(null);
    } catch (e: any) {
      setError(e?.message || 'Could not load. Check your connection.');
    } finally {
      setLoading(false);
    }
  }, [uid, needsAuth]);
  useFocusEffect(useCallback(() => { refresh(); }, [refresh]));
  return { data, error, loading, refresh };
}
