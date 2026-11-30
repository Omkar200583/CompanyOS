import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Generic async collection loader used by application pages: calls `loader()`,
 * normalises the response to an array (bare array, {items}, or wrapped keys
 * via `pick`), and exposes items/error/loading plus a manual reload.
 */
export function useCollection(loader, { pick, deps = [], immediate = true } = {}) {
  const [items, setItems] = useState([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(!!immediate);
  const loaderRef = useRef(loader);
  loaderRef.current = loader;
  const mounted = useRef(true);

  useEffect(() => () => { mounted.current = false; }, []);

  const reload = useCallback(async (...args) => {
    setLoading(true);
    setError('');
    try {
      const r = await loaderRef.current(...args);
      if (!mounted.current) return [];
      const list = Array.isArray(r)
        ? r
        : pick
          ? (r?.[pick] || [])
          : (r?.items || r?.data || (Array.isArray(r) ? r : []));
      setItems(list);
      return list;
    } catch (e) {
      if (mounted.current) setError(e.message || 'Request unavailable');
      return [];
    } finally {
      if (mounted.current) setLoading(false);
    }
  }, deps);

  useEffect(() => {
    // React 18 StrictMode double-mounts effects in dev: reset the mounted
    // flag on every (re)mount, otherwise the second mount's loader result is
    // discarded and the page stays in the loading state forever.
    mounted.current = true;
    if (immediate) reload();
    return () => { mounted.current = false; };
  }, [reload, immediate]);

  return { items, error, loading, reload, setItems };
}
