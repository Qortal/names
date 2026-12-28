import { useAtomValue } from 'jotai';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { lateWinningBids } from '../api/auctionConfirm';
import {
  fetchNameBids,
  type BidsRead,
  type NameAuction,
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
  /** It ended, and the last bids may not have been read yet. */
  settling: boolean;
  /** It has ended, and its winner is being checked against the chain. */
  confirming: boolean;
  /** More bids than can be read (over 1,000): the result can't be told here. */
  incomplete: boolean;
  /** The node couldn't give the bids, or not the last ones of an ended auction. */
  unread: boolean;
  /** Reads the bids again now. */
  refresh: () => Promise<void>;
}

const NO_LATE: string[] = [];

/**
 * An auction as its dialog shows it, as Q-Shop reads one: its bids again
 * every 30 s while it runs (every 10 s in its last 5 minutes) and until they
 * have been read 3 minutes after it ends, as a bid placed in the last seconds
 * can take that long to be listed. Then its winner is checked against the
 * chain (api/auctionConfirm.ts): a bid Core confirmed later than it claims
 * is left out, and the next one is checked.
 */
export function useAuctionResult(auction: NameAuction): AuctionResult {
  const now = useNow(5_000);
  const [read, setRead] = useState<(BidsRead & { uid: string }) | null>(null);
  /** The auction whose last read failed. */
  const [failed, setFailed] = useState<string | null>(null);
  const [late, setLate] = useState<{ key: Bid[]; ids: string[] } | null>(null);
  const { uid, name, terms } = auction;
  const bids = read?.uid === uid ? read : null;

  const rough = bids ? auctionState(terms, bids.bids, now, name) : null;
  const end = rough?.end ?? terms.end;
  const phase = rough?.phase ?? scheduledPhase(terms, now);
  const ended = phase === 'ended';
  const settled = ended && !!bids && bids.at >= end + SETTLE_MS;
  const watching = phase === 'upcoming' ? !bids : !settled;
  const fast = ended || (phase === 'live' && end - now < NEAR_END_MS);
  const unread =
    failed === uid && (!bids || (ended && !settled && now >= end + SETTLE_MS));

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

  // Once settled, the winner is checked against the chain, once per read.
  const told = settled && !!bids?.complete;
  const checked = told && late?.key === bids?.bids;
  useEffect(() => {
    if (!told || !bids || late?.key === bids.bids) return;
    let alive = true;
    const key = bids.bids;
    lateWinningBids(terms, key, name, Date.now()).then(
      (ids) => alive && setLate({ key, ids }),
      () => alive && setLate({ key, ids: [] })
    );
    return () => {
      alive = false;
    };
  }, [told, bids, late, terms, name]);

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
  const refresh = useCallback(() => load(true), [load]);
  return {
    state,
    now,
    settling: ended && !settled,
    confirming: told && !checked,
    incomplete: !!bids && !bids.complete,
    unread,
    refresh,
  };
}
