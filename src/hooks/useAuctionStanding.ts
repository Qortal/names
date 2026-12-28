import { useAtomValue } from 'jotai';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CONFIRM_GRACE_MS } from '../api/auctionConfirm';
import {
  auctionKey,
  fetchNameBids,
  standingBy,
  type BidsRead,
  type NameAuction,
} from '../api/auctions';
import { auctionsVersionAtom } from '../state/global/names';
import {
  scheduledPhase,
  type AuctionPhase,
  type AuctionState,
} from '../utils/auctionRules';
import { formatTimeLeft } from '../utils/format';
import { useNow } from './useNow';

export const LIVE_BIDS_MS = 30_000;
/** In its last five minutes and the three after its end, this often. */
export const NEAR_END_BIDS_MS = 10_000;
export const NEAR_END_MS = 5 * 60_000;
export const PAST_END_MS = 3 * 60_000;

/** The bids of one auction, by its key. */
type Read = { of: string; read: BidsRead };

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
  const [last, setLast] = useState<Read | null>(null);

  useEffect(() => {
    if (!auction) return;
    let alive = true;
    let again: ReturnType<typeof setTimeout> | undefined;
    const load = () =>
      fetchNameBids(auction).then(
        (read) => alive && setLast({ of: auctionKey(auction), read }),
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
  }, [auction, version]);

  if (!auction || last?.of !== auctionKey(auction)) return null;
  return standingBy(auction, last.read, now);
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
  /** It ended, and nothing can change who won (or that nobody did). */
  final: boolean;
  /** More bids than can be read (over 1,000): the result can't be told here. */
  incomplete: boolean;
  /** The node couldn't give the bids. */
  unread: boolean;
  /** It ended a while ago, and the node still can't tell the result. */
  untold: boolean;
  /** Reads the bids again now. */
  refresh: () => Promise<void>;
}

/**
 * An auction as its dialog shows it, as Q-Shop reads one: its bids again
 * every 30 s (every 10 s around its end) while it runs, and after its end
 * until the result is final (api/auctionConfirm.ts): about ten minutes, as a
 * bid placed in the last seconds counts when a block has it by then.
 */
export function useAuctionResult(auction: NameAuction): AuctionResult {
  const now = useNow(5_000);
  const key = auctionKey(auction);
  const [last, setLast] = useState<Read | null>(null);
  /** The auction whose last read failed. */
  const [failed, setFailed] = useState<string | null>(null);
  const read = last?.of === key ? last.read : null;

  const state = useMemo(
    () => (read ? standingBy(auction, read, now) : null),
    [auction, read, now]
  );
  const end = state?.end ?? auction.terms.end;
  const phase = state?.phase ?? scheduledPhase(auction.terms, now);
  const ended = phase === 'ended';
  const final = ended && !!read?.final;
  const incomplete = !!read && !read.complete;
  const watching =
    phase === 'upcoming' ? !read : !final && !(ended && incomplete);
  const fast =
    phase !== 'upcoming' && now > end - NEAR_END_MS && now < end + PAST_END_MS;

  // A failed read keeps what was read before it.
  const load = useCallback(
    (fresh: boolean) =>
      fetchNameBids(auction, { fresh }).then(
        (read) => {
          setFailed(null);
          setLast((last) =>
            last?.of === key && last.read.at > read.at
              ? last
              : { of: key, read }
          );
        },
        (error) => {
          console.error(error);
          setFailed(key);
        }
      ),
    [auction, key]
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

  const refresh = useCallback(() => load(true), [load]);
  return {
    state,
    now,
    final,
    incomplete,
    unread: failed === key && !read,
    untold:
      ended &&
      !!read &&
      !final &&
      !incomplete &&
      now >= end + CONFIRM_GRACE_MS + PAST_END_MS,
    refresh,
  };
}
