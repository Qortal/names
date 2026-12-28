import { useCallback, useEffect, useRef, useState } from 'react';
import {
  giftStatus,
  loadGifts,
  type Gift,
  type GiftStatus,
} from '../api/gifts';
import { fetchNameState } from '../api/names';
import { fetchPaybacks, type Payback } from '../api/paybacks';
import { useVisiblePolling } from './useVisiblePolling';

/** How often the gifts are read again while the page shows. */
export const GIFTS_POLL_MS = 60_000;
/** An outgoing gift nobody settles leaves My names for the history after this long. */
const UNSETTLED_SHOWN_MS = 30 * 24 * 60 * 60_000;

export interface GiftView {
  gift: Gift;
  status: GiftStatus;
  /** What became of the price they paid; only the giver's gifts have one. */
  payback: Payback | null;
}

export interface GiftsState {
  status: 'idle' | 'loading' | 'ready' | 'error';
  /** Gifts something can still happen to, for My names. */
  incoming: GiftView[];
  outgoing: GiftView[];
  /** The rest, for the history: settled, or outgoing and left for 30 days. */
  past: { incoming: GiftView[]; outgoing: GiftView[] };
}

const EMPTY: GiftsState = {
  status: 'idle',
  incoming: [],
  outgoing: [],
  past: { incoming: [], outgoing: [] },
};

/** Whether nothing more can happen to it from this app. */
function settled({ status, payback }: GiftView): boolean {
  // Once they paid, only the payment back counts, wherever the name is now.
  if (payback === 'due' || payback === 'unknown') return false;
  if (payback === 'sent') return true;
  return ['given', 'taken', 'gone', 'expired'].includes(status);
}

/** Whether it belongs on My names rather than in the history. */
function current(view: GiftView, incoming: boolean, now: number): boolean {
  if (settled(view)) return false;
  return incoming || now - view.gift.pkg.createdAt < UNSETTLED_SHOWN_MS;
}

/** Where each gift stands; the payments are read after the names they follow. */
async function viewsOf(
  gifts: Gift[],
  now: number,
  readPaybacks?: () => Promise<Map<Gift, Payback>>
): Promise<GiftView[]> {
  const states = await Promise.all(
    gifts.map((gift) => fetchNameState(gift.pkg.transferName))
  );
  const paybacks = await readPaybacks?.();
  return gifts.map((gift, i) => ({
    gift,
    status: giftStatus(gift, states[i], now),
    payback: paybacks?.get(gift) ?? null,
  }));
}

/**
 * The account's name gifts, both ways, with where each stands, split into
 * those for My names and those for the history; read on load, every minute
 * while the page shows, and on `reload`.
 */
export function useGifts(address: string | null) {
  const [state, setState] = useState<GiftsState>(EMPTY);
  const generation = useRef(0);

  const load = useCallback(async () => {
    const mine = ++generation.current;
    if (!address) {
      setState(EMPTY);
      return;
    }
    setState((prev) => ({
      ...prev,
      status: prev.status === 'ready' ? 'ready' : 'loading',
    }));
    try {
      const { incoming, outgoing, unopened } = await loadGifts(address);
      const now = Date.now();
      const [inViews, outViews] = await Promise.all([
        viewsOf(incoming, now),
        viewsOf(outgoing, now, () => fetchPaybacks(outgoing, unopened)),
      ]);
      if (mine !== generation.current) return;
      setState({
        status: 'ready',
        incoming: inViews.filter((view) => current(view, true, now)),
        outgoing: outViews.filter((view) => current(view, false, now)),
        past: {
          incoming: inViews.filter((view) => !current(view, true, now)),
          outgoing: outViews.filter((view) => !current(view, false, now)),
        },
      });
    } catch {
      if (mine !== generation.current) return;
      setState((prev) => ({ ...prev, status: 'error' }));
      throw new Error('gifts');
    }
  }, [address]);

  const reload = useCallback(() => load().catch(() => undefined), [load]);

  useEffect(() => {
    void reload();
  }, [reload]);

  useVisiblePolling(load, GIFTS_POLL_MS, Boolean(address), {
    immediate: false,
  });

  return { ...state, reload };
}
