import { useAtomValue } from 'jotai';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { bidsOnChain, CONFIRM_GRACE_MS } from '../api/auctionConfirm';
import {
  fetchNameBids,
  type BidsRead,
  type NameAuction,
  type NameBid,
} from '../api/auctions';
import { auctionsVersionAtom } from '../state/global/names';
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
/** In its last five minutes, and until its result is final, this often. */
export const NEAR_END_BIDS_MS = 10_000;
export const NEAR_END_MS = 5 * 60_000;
/** A bid placed in the last seconds can take this long to be listed. */
export const SETTLE_MS = 3 * 60_000;

/**
 * An auction's standing from its bids, read when it shows and again after
 * this session bids (they are kept a minute). Null until the bids are in: a
 * read that fails is tried again, as unknown isn't "no bids".
 */
export function useAuctionStanding(
  auction: NameAuction | null,
  now: number
): AuctionState | null {
  const version = useAtomValue(auctionsVersionAtom);
  const [read, setRead] = useState<{ uid: string; bids: Bid[] } | null>(null);
  const uid = auction?.uid ?? '';
  const name = auction?.name ?? '';

  useEffect(() => {
    if (!uid) return;
    let alive = true;
    let again: ReturnType<typeof setTimeout> | undefined;
    const load = () =>
      fetchNameBids({ uid, name }).then(
        (result) => alive && setRead({ uid, bids: result.bids }),
        (error) => {
          console.error(error);
          if (alive) again = setTimeout(load, LIVE_BIDS_MS);
        }
      );
    void load();
    return () => {
      alive = false;
      clearTimeout(again);
    };
  }, [uid, name, version]);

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
  /** It ended, and its last bids may not have been read, or be in a block, yet. */
  settling: boolean;
  /** It ended, and its bids are being checked against the chain. */
  confirming: boolean;
  /** More bids than can be read (over 1,000): the result can't be told here. */
  incomplete: boolean;
  /** The node couldn't give the bids, or not all it takes to tell the result. */
  unread: boolean;
  /** Reads the bids again now. */
  refresh: () => Promise<void>;
}

/**
 * An auction as its dialog shows it, as Q-Shop reads one: its bids again
 * every 30 s while it runs (every 10 s in its last 5 minutes) and until they
 * have been read 3 minutes after it ends, as a bid placed in the last seconds
 * can take that long to be listed. Then they are checked against the chain
 * (api/auctionConfirm.ts), again and again until the result can be told.
 */
export function useAuctionResult(auction: NameAuction): AuctionResult {
  const now = useNow(5_000);
  const [read, setRead] = useState<(BidsRead & { uid: string }) | null>(null);
  /** The auction whose last read failed. */
  const [failed, setFailed] = useState<string | null>(null);
  /** The bids of a read that count on the chain; null when that can't be told. */
  const [verdict, setVerdict] = useState<{
    of: BidsRead & { uid: string };
    bids: NameBid[] | null;
  } | null>(null);
  const { uid, name, terms } = auction;
  const bids = read?.uid === uid ? read : null;
  const checked = !!bids && verdict?.of === bids;
  const counted = (checked && verdict?.bids) || bids?.bids;

  const state = useMemo(
    () => (counted ? auctionState(terms, counted, now, name) : null),
    [counted, terms, now, name]
  );
  const end = state?.end ?? terms.end;
  const phase = state?.phase ?? scheduledPhase(terms, now);
  const ended = phase === 'ended';
  const settled = ended && !!bids && bids.at >= end + SETTLE_MS;
  const told = settled && bids.complete;
  // By the last read that was checked, while the next one is.
  const untold = told && verdict?.of.uid === uid && !verdict.bids;
  const watching = phase === 'upcoming' ? !bids : !settled || untold;
  const fast =
    (ended && !settled) || (phase === 'live' && end - now < NEAR_END_MS);
  const overdue = now >= end + (untold ? CONFIRM_GRACE_MS : SETTLE_MS);
  const unread =
    (failed === uid && (!bids || (ended && !settled && overdue))) ||
    (untold && overdue);

  // A failed read keeps what was read before it.
  const load = useCallback(
    (fresh: boolean) =>
      fetchNameBids({ uid, name }, { fresh }).then(
        (result) => {
          setFailed(null);
          setRead((last) =>
            last?.uid === uid && last.at > result.at ? last : { uid, ...result }
          );
        },
        (error) => {
          console.error(error);
          setFailed(uid);
        }
      ),
    [uid, name]
  );
  useEffect(() => void load(false), [load]);
  useEffect(() => {
    if (!watching) return;
    const id = setInterval(
      () => void load(true),
      fast ? NEAR_END_BIDS_MS : LIVE_BIDS_MS
    );
    return () => clearInterval(id);
  }, [watching, fast, load]);

  // Once settled, the bids are checked against the chain, once per read.
  useEffect(() => {
    if (!told || !bids || checked) return;
    let alive = true;
    void bidsOnChain(terms, bids, name, Date.now()).then(
      (onChain) => alive && setVerdict({ of: bids, bids: onChain })
    );
    return () => {
      alive = false;
    };
  }, [told, bids, checked, terms, name]);

  const refresh = useCallback(() => load(true), [load]);
  return {
    state,
    now,
    settling: ended && (!settled || (untold && !overdue)),
    confirming: told && !checked && !untold,
    incomplete: !!bids && !bids.complete,
    unread,
    refresh,
  };
}
