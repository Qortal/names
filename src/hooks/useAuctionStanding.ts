import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { lateWinningBids } from '../api/auctionConfirm';
import { fetchNameBids, type NameAuction } from '../api/auctions';
import {
  auctionState,
  scheduledPhase,
  type AuctionPhase,
  type AuctionState,
  type Bid,
} from '../utils/auctionRules';
import { formatTimeLeft } from '../utils/format';
import { useNow } from './useNow';

export const LIVE_BIDS_MS = 30_000;
/** In its last five minutes, and while it settles, bids are read this often. */
export const NEAR_END_BIDS_MS = 10_000;
export const NEAR_END_MS = 5 * 60_000;
/** A bid placed in the last seconds can take this long to be listed. */
export const SETTLE_MS = 3 * 60_000;

/**
 * An auction's standing from its bids: read once (bids are kept a minute),
 * or, with `live`, again every 30 s while shown. Null until the bids are in.
 */
export function useAuctionStanding(
  auction: NameAuction | null,
  now: number,
  live = false
): AuctionState | null {
  const [read, setRead] = useState<{ uid: string; bids: Bid[] } | null>(null);
  const uid = auction?.uid ?? '';
  const name = auction?.name ?? '';

  useEffect(() => {
    if (!uid) return;
    let alive = true;
    const load = (fresh: boolean) =>
      fetchNameBids({ uid, name }, { fresh }).then(
        (result) => alive && setRead({ uid, bids: result.bids }),
        (error) => {
          console.error(error);
          // Keep what was read; with nothing yet, show the starting bid.
          if (alive)
            setRead((prev) => (prev?.uid === uid ? prev : { uid, bids: [] }));
        }
      );
    load(false);
    const id = live ? setInterval(() => load(true), LIVE_BIDS_MS) : undefined;
    return () => {
      alive = false;
      if (id) clearInterval(id);
    };
  }, [uid, name, live]);

  if (!auction || read?.uid !== auction.uid) return null;
  // The name itself is the seller: a bid published under it never counts.
  return auctionState(auction.terms, read.bids, now, auction.name);
}

/** "Ends in 2 days", "Opens in 3 hours", "Ended". */
export function useAuctionTimeText() {
  const { t, i18n } = useTranslation(['core']);
  const cap = { postProcess: 'capitalizeFirstChar' };
  return (phase: AuctionPhase, start: number, end: number, now: number) => {
    if (phase === 'upcoming')
      return t('core:market.opens', {
        when: formatTimeLeft(start - now, i18n.language),
        ...cap,
      });
    if (phase === 'live')
      return t('core:market.ends', {
        when: formatTimeLeft(end - now, i18n.language),
        ...cap,
      });
    return t('core:market.ended', cap);
  };
}

export interface AuctionResult {
  /** How it stands; null until the bids are in. */
  state: AuctionState | null;
  now: number;
  /** It ended under 3 minutes ago: late bids may still be listed. */
  settling: boolean;
  /** It has ended, and its winner is being checked against the chain. */
  confirming: boolean;
  /** More bids than can be read (over 1,000): the result can't be told here. */
  incomplete: boolean;
  /** Reads the bids again now. */
  refresh: () => void;
}

const NO_LATE: string[] = [];

/**
 * An auction as its dialog shows it, as Q-Shop reads one: its bids again
 * every 30 s while it runs (every 10 s in its last 5 minutes) and for 3
 * minutes after it ends, as a bid placed in the last seconds can take that
 * long to be listed. Once it has settled, its winner is checked against the
 * chain (api/auctionConfirm.ts): a bid Core confirmed later than it claims
 * is left out, and the next one is checked.
 */
export function useAuctionResult(auction: NameAuction): AuctionResult {
  const now = useNow(5_000);
  const [read, setRead] = useState<{
    uid: string;
    bids: Bid[];
    complete: boolean;
  } | null>(null);
  const [nonce, setNonce] = useState(0);
  const [late, setLate] = useState<{ key: Bid[]; ids: string[] } | null>(null);
  const { uid, name, terms } = auction;
  const bids = read?.uid === uid ? read : null;

  const rough = bids ? auctionState(terms, bids.bids, now, name) : null;
  const end = rough?.end ?? terms.end;
  const phase = rough?.phase ?? scheduledPhase(terms, now);
  const settling = phase === 'ended' && now - end < SETTLE_MS;
  const watching = phase === 'live' || settling;
  const fast = settling || (phase === 'live' && end - now < NEAR_END_MS);

  useEffect(() => {
    let alive = true;
    fetchNameBids({ uid, name }, { fresh: nonce > 0 }).then(
      (result) =>
        alive && setRead({ uid, bids: result.bids, complete: result.complete }),
      (error) => {
        console.error(error);
        // Keep what was read; with nothing yet, show the starting bid.
        if (alive)
          setRead((prev) =>
            prev?.uid === uid ? prev : { uid, bids: [], complete: true }
          );
      }
    );
    return () => {
      alive = false;
    };
  }, [uid, name, nonce]);

  useEffect(() => {
    if (!watching) return;
    const id = setInterval(
      () => setNonce((n) => n + 1),
      fast ? NEAR_END_BIDS_MS : LIVE_BIDS_MS
    );
    return () => clearInterval(id);
  }, [watching, fast]);

  // Once settled, the winner is checked against the chain, once per read.
  const settled = phase === 'ended' && !settling && !!bids?.complete;
  const checked = settled && late?.key === bids?.bids;
  useEffect(() => {
    if (!settled || !bids || late?.key === bids.bids) return;
    let alive = true;
    const key = bids.bids;
    lateWinningBids(terms, key, name, Date.now()).then(
      (ids) => alive && setLate({ key, ids }),
      () => alive && setLate({ key, ids: [] })
    );
    return () => {
      alive = false;
    };
  }, [settled, bids, late, terms, name]);

  const lateIds = checked ? (late?.ids ?? NO_LATE) : NO_LATE;
  const state = useMemo(
    () =>
      bids
        ? auctionState(
            lateIds.length
              ? { ...terms, voided: [...(terms.voided ?? []), ...lateIds] }
              : terms,
            bids.bids,
            now,
            name
          )
        : null,
    [bids, terms, now, name, lateIds]
  );
  const refresh = useCallback(() => setNonce((n) => n + 1), []);
  return {
    state,
    now,
    settling,
    confirming: settled && !checked,
    incomplete: !!bids && !bids.complete,
    refresh,
  };
}
