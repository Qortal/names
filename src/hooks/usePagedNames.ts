import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchNamesPage, type NameInfo } from '../api/names';

export interface PagedNames {
  names: NameInfo[];
  status: 'loading' | 'ready' | 'error';
  /** Core sent a short page: there are no more names to load. */
  done: boolean;
  loadMore: () => void;
  retry: () => void;
}

/**
 * Every registered name, or those containing `query`, a page at a time.
 * A new query starts over, and ends what was read for the one before it.
 */
export function usePagedNames(query: string): PagedNames {
  const [names, setNames] = useState<NameInfo[]>([]);
  const [status, setStatus] = useState<PagedNames['status']>('loading');
  const [done, setDone] = useState(false);
  /** For the present query; ended by the next one, or by leaving the page. */
  const reads = useRef(new AbortController());
  const busy = useRef(false);
  const loaded = useRef<NameInfo[]>([]);
  /** Where the next page starts. */
  const next = useRef(0);

  const load = useCallback(async (q: string) => {
    const { signal } = reads.current;
    busy.current = true;
    setStatus('loading');
    try {
      const page = await fetchNamesPage(q, next.current, signal);
      next.current = page.next ?? next.current;
      // A name registered meanwhile can shift a page; keep each name once.
      const seen = new Set(loaded.current.map((item) => item.name));
      loaded.current = [
        ...loaded.current,
        ...page.names.filter((item) => !seen.has(item.name)),
      ];
      setNames(loaded.current);
      setDone(page.next === null);
      setStatus('ready');
    } catch (error) {
      if (signal.aborted) return;
      console.error(error);
      setStatus('error');
    } finally {
      if (!signal.aborted) busy.current = false;
    }
  }, []);

  useEffect(() => {
    const mine = new AbortController();
    reads.current = mine;
    loaded.current = [];
    next.current = 0;
    setNames([]);
    setDone(false);
    load(query);
    return () => mine.abort();
  }, [query, load]);

  const loadMore = useCallback(() => {
    if (busy.current || done || status === 'error') return;
    load(query);
  }, [done, status, query, load]);

  const retry = useCallback(() => {
    if (busy.current) return;
    load(query);
  }, [query, load]);

  return { names, status, done, loadMore, retry };
}
