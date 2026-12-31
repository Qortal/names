import { useCallback, useEffect, useRef, useState } from 'react';
import { giftId } from '../api/gifts';
import {
  fetchNameEvents,
  hasNameTrades,
  isGiftEvent,
  type HistoryFilter,
  type NameEvent,
} from '../api/history';
import type { GiftView } from './useGifts';

export interface NameHistoryState {
  status: 'idle' | 'loading' | 'ready' | 'error';
  events: NameEvent[];
  /** Core has older ones: `loadMore` reads the next page. */
  more: boolean;
}

const START: NameHistoryState = { status: 'idle', events: [], more: false };

/**
 * The account's name transactions for the filter, newest first, a page at a
 * time; read again from the start whenever the filter changes. `loadMore`
 * also retries a page that failed.
 */
export function useNameHistory(address: string | null, filter: HistoryFilter) {
  const [state, setState] = useState<NameHistoryState>(START);
  const pages = useRef(0);
  const generation = useRef(0);

  const load = useCallback(
    async (page: number) => {
      const mine = generation.current;
      if (!address || filter === 'gifts') {
        setState({ status: 'ready', events: [], more: false });
        return;
      }
      setState((prev) => ({ ...prev, status: 'loading' }));
      try {
        const { events, more } = await fetchNameEvents(address, filter, page);
        if (mine !== generation.current) return;
        pages.current = page + 1;
        setState((prev) => {
          // A transaction made meanwhile moves the pages along by one.
          const seen = new Set(prev.events.map((event) => event.signature));
          const fresh = events.filter((event) => !seen.has(event.signature));
          return {
            status: 'ready',
            events: page === 0 ? events : [...prev.events, ...fresh],
            more,
          };
        });
      } catch {
        if (mine !== generation.current) return;
        setState((prev) => ({ ...prev, status: 'error' }));
      }
    },
    [address, filter]
  );

  useEffect(() => {
    generation.current += 1;
    pages.current = 0;
    setState(START);
    void load(0);
  }, [load]);

  const loadMore = useCallback(() => void load(pages.current), [load]);

  return { ...state, loadMore };
}

/**
 * Whether the account ever bought or sold a name. Asked again when `recheck`
 * changes (the number of names it owns, say) until the answer is yes.
 */
export function useHasNameTrades(
  address: string | null,
  recheck?: unknown
): boolean {
  const [found, setFound] = useState<string | null>(null);
  useEffect(() => {
    if (!address || found === address) return;
    let alive = true;
    hasNameTrades(address)
      .then((has) => {
        if (alive && has) setFound(address);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [address, found, recheck]);
  return address !== null && found === address;
}

export type HistoryEntry =
  | { type: 'event'; key: string; time: number; event: NameEvent }
  | {
      type: 'gift';
      key: string;
      time: number;
      view: GiftView;
      incoming: boolean;
    };

/**
 * The history's lines, newest first: the name transactions read so far, and
 * the gifts made and received, each at the time it was offered. A gift's
 * own sale and purchase show as the gift, not again as a sale. While Core
 * has older transactions to read, gifts older than those read wait for them.
 */
export function historyEntries(args: {
  filter: HistoryFilter;
  events: readonly NameEvent[];
  more: boolean;
  /** Every gift known, both ways, with where each stands. */
  gifts: { incoming: readonly GiftView[]; outgoing: readonly GiftView[] };
  address: string;
}): HistoryEntry[] {
  const { filter, events, more, gifts, address } = args;
  const known = [...gifts.incoming, ...gifts.outgoing].map((view) => view.gift);
  const entries: HistoryEntry[] = [];
  if (filter !== 'gifts') {
    for (const event of events) {
      if (isGiftEvent(event, known, address)) continue;
      entries.push({
        type: 'event',
        key: event.signature,
        time: event.timestamp,
        event,
      });
    }
  }
  if (filter === 'all' || filter === 'gifts') {
    const oldest =
      filter === 'all' && more
        ? Math.min(...events.map((event) => event.timestamp))
        : -Infinity;
    const add = (views: readonly GiftView[], incoming: boolean) => {
      for (const view of views) {
        const time = view.gift.tx.timestamp;
        if (time < oldest) continue;
        entries.push({
          type: 'gift',
          key: giftId(view.gift),
          time,
          view,
          incoming,
        });
      }
    };
    add(gifts.incoming, true);
    add(gifts.outgoing, false);
  }
  return entries.sort((a, b) => b.time - a.time);
}
