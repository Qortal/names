import { useCallback, useEffect, useRef, useState } from 'react';
import {
  findGiftPurchase,
  findPayback,
  giftStatus,
  loadGifts,
  SETTLED_SHOWN_MS,
  type ChainTx,
  type Gift,
  type GiftStatus,
} from '../api/gifts';
import { fetchNameState } from '../api/names';
import { useVisiblePolling } from './useVisiblePolling';

/** How often the gifts are read again while the page shows. */
export const GIFTS_POLL_MS = 60_000;
/** An outgoing gift nobody settles drops out of the list after this long. */
const UNSETTLED_SHOWN_MS = 30 * 24 * 60 * 60_000;

export interface GiftView {
  gift: Gift;
  status: GiftStatus;
  /** The recipient's purchase, for a gift they took (outgoing only). */
  purchase: ChainTx | null;
  /** The giver's payment of the price back since then (outgoing only). */
  payback: ChainTx | null;
}

export interface GiftsState {
  status: 'idle' | 'loading' | 'ready' | 'error';
  incoming: GiftView[];
  outgoing: GiftView[];
}

const EMPTY: GiftsState = { status: 'idle', incoming: [], outgoing: [] };

/** Whether nothing more can happen to it from this app. */
function settled(view: GiftView, incoming: boolean): boolean {
  if (view.status === 'expired' || view.status === 'taken') return true;
  return view.status === 'given' && (incoming || view.payback !== null);
}

function shown(view: GiftView, incoming: boolean, now: number): boolean {
  const age = now - view.gift.pkg.createdAt;
  return settled(view, incoming)
    ? age < SETTLED_SHOWN_MS
    : incoming || age < UNSETTLED_SHOWN_MS;
}

async function viewOf(gift: Gift, now: number, outgoing: boolean) {
  const state = await fetchNameState(gift.pkg.transferName);
  const status = giftStatus(gift, state, now);
  let purchase: ChainTx | null = null;
  let payback: ChainTx | null = null;
  if (outgoing && status === 'given') {
    purchase = await findGiftPurchase(gift).catch(() => null);
    if (purchase) {
      payback = await findPayback(gift, purchase.timestamp).catch(() => null);
    }
  }
  return { gift, status, purchase, payback };
}

/**
 * The account's name gifts, both ways, with where each stands; read on load,
 * every minute while the page shows, and on `reload`.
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
      const { incoming, outgoing } = await loadGifts(address);
      const now = Date.now();
      const [inViews, outViews] = await Promise.all([
        Promise.all(incoming.map((gift) => viewOf(gift, now, false))),
        Promise.all(outgoing.map((gift) => viewOf(gift, now, true))),
      ]);
      if (mine !== generation.current) return;
      setState({
        status: 'ready',
        incoming: inViews.filter((view) => shown(view, true, now)),
        outgoing: outViews.filter((view) => shown(view, false, now)),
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
