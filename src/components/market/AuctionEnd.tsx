import { Alert, Box, Button } from '@mui/material';
import { useAtomValue, useSetAtom } from 'jotai';
import { useGlobal } from 'qapp-core';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useTranslation } from 'react-i18next';
import { isSameBid } from '../../api/auctionConfirm';
import {
  fetchNameSale,
  isLiveSale,
  listAuctionSale,
  signSaleFor,
  type NameSaleNote,
  type SaleStep,
} from '../../api/auctionSale';
import {
  auctionKey,
  freshStanding,
  type NameAuction,
} from '../../api/auctions';
import type { NameState } from '../../api/names';
import { useNow } from '../../hooks/useNow';
import { usePublishName } from '../../hooks/usePublishName';
import {
  auctionsVersionAtom,
  pendingTxsAtom,
  waitingTx,
  type NameTransactions,
} from '../../state/global/names';
import type { Bid } from '../../utils/auctionRules';
import { formatDateTime, formatQort } from '../../utils/format';
import {
  hubKeepsPrice,
  isPriceAsHubLists,
  priceHubLists,
} from '../../utils/hubPrice';
import { toAtomic } from '../../utils/sellNameTx';
import { strikeNames } from '../../utils/strikeNames';

/** While the winner waits for the seller to sign, the sale is looked for again this often. */
const NAME_SALE_POLL_MS = 60_000;

type Notice = {
  severity: 'success' | 'info' | 'warning' | 'error';
  text: ReactNode;
};

/** The auction's signed sale as its search row says: read once, then every minute while `poll`. */
function useSignedSale(auction: NameAuction, enabled: boolean, poll: boolean) {
  const [nonce, setNonce] = useState(0);
  const [read, setRead] = useState<{
    of: string;
    note: NameSaleNote | null;
  } | null>(null);
  const key = auctionKey(auction);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    fetchNameSale(auction).then(
      (note) => alive && setRead({ of: key, note }),
      () =>
        alive &&
        setRead((last) => (last?.of === key ? last : { of: key, note: null }))
    );
    return () => {
      alive = false;
    };
  }, [auction, key, enabled, nonce]);
  useEffect(() => {
    if (!enabled || !poll) return;
    const id = setInterval(() => setNonce((n) => n + 1), NAME_SALE_POLL_MS);
    return () => clearInterval(id);
  }, [enabled, poll]);
  const refresh = useCallback(() => setNonce((n) => n + 1), []);
  const mine = read?.of === key ? read : null;
  return { note: mine?.note ?? null, loading: enabled && !mine, refresh };
}

interface AuctionEndProps {
  auction: NameAuction;
  winner: Bid;
  /** Core's answer for the name now. */
  nameState: NameState | null;
  /** The account is the seller (otherwise the winner). */
  mine: boolean;
  /** The seller as shown: their name, or a short address. */
  seller: string;
  /** The seller's primary name can't be sold while they own other names. */
  primaryLocked: boolean;
  /** A transaction from this session for the name waits for a block. */
  pending: boolean;
  /** A purchase of it from this session that no block has yet. */
  purchase: NameTransactions | null;
  /** The winner's primary name is for sale: Core refuses their purchase. */
  primaryForSale: boolean;
  onBuy: (name: string) => Promise<boolean>;
  onList: (name: string, price: number) => Promise<boolean>;
  /** By the latest bids somebody else won, or nobody. */
  onOtherWinner: () => void;
}

/**
 * An auction's next step once it has a winner, for the seller and the
 * winner, as in Q-Shop (api/auctionSale.ts). The seller signs the sale for
 * the winner: it goes to them privately, and goes on sale only when they
 * buy it. Listing it publicly at the winning bid stays as the other way.
 * The winner buys a signed sale in one press: Names puts it on sale with
 * the seller's signature, waits for the next block, then Qortal asks them
 * to buy it. A name on sale at the winning bid is bought as any listed name
 * (the Buy box below).
 */
export function AuctionEnd({
  auction,
  winner,
  nameState,
  mine,
  seller,
  primaryLocked,
  pending,
  purchase,
  primaryForSale,
  onBuy,
  onList,
  onOtherWinner,
}: AuctionEndProps) {
  const { t } = useTranslation(['core']);
  const cap = { postProcess: 'capitalizeFirstChar' };
  const { auth } = useGlobal();
  const publishName = usePublishName();
  const bump = useSetAtom(auctionsVersionAtom);
  const now = useNow(30_000);
  const price = formatQort(winner.amount);
  const listed =
    !!nameState?.forSale &&
    nameState.price !== null &&
    isPriceAsHubLists(nameState.price, winner.amount);
  const [running, setRunning] = useState<'sign' | 'list' | 'buy' | null>(null);
  const busy = running !== null;
  const [step, setStep] = useState<SaleStep | 'buying' | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const sale = useSignedSale(auction, !listed, !mine);
  const note = sale.note;
  const forWinner =
    !!note &&
    note.to === winner.bidder &&
    toAtomic(note.amount) === toAtomic(winner.amount);
  const live = isLiveSale(note, winner, now);
  const waiting = mine ? pending : purchase !== null;
  /** The seller's own listing, until a block has it. */
  const listing = waitingTx(
    'SELL_NAME',
    auction.name,
    useAtomValue(pendingTxsAtom)
  );
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  /** Whether they still win by the latest bids; it is said when they don't. */
  const stillWon = async () => {
    const standing = await freshStanding(auction);
    if (standing?.winner && isSameBid(standing.winner, winner)) return true;
    if (!mounted.current) return false;
    setRunning(null);
    if (standing) onOtherWinner();
    else setNotice({ severity: 'error', text: t('core:auction.node', cap) });
    return false;
  };

  const sign = async () => {
    if (busy || !auth?.address || !auth.publicKey) return;
    setRunning('sign');
    setNotice(null);
    if (!(await stillWon())) return;
    const result = await signSaleFor({
      auction,
      winner,
      seller: {
        address: auth.address,
        publicKey: auth.publicKey,
        name: publishName || null,
      },
    });
    if (!mounted.current) return;
    setRunning(null);
    if (result.kind === 'sent') {
      setNotice({
        severity: 'success',
        text: strikeNames(
          t('core:auction.end.signed_sent', { winner: winner.bidder, ...cap }),
          [winner.bidder]
        ),
      });
      sale.refresh();
      bump((n) => n + 1);
    } else if (result.kind === 'declined') {
      setNotice({ severity: 'info', text: t('core:auction.declined', cap) });
    } else {
      setNotice({
        severity: 'error',
        text: strikeNames(
          t(`core:auction.end.sign_errors.${result.reason}`, {
            winner: winner.bidder,
            reason: result.message ? `: ${result.message}` : '',
            ...cap,
          }),
          [winner.bidder]
        ),
      });
    }
  };

  const listPublicly = async () => {
    if (busy) return;
    setRunning('list');
    setNotice(null);
    if (!(await stillWon())) return;
    const sent = await onList(auction.name, winner.amount);
    if (!mounted.current) return;
    setRunning(null);
    if (sent) bump((n) => n + 1);
  };

  const buySigned = async () => {
    if (busy || !auth?.address || !auth.publicKey) return;
    setRunning('buy');
    setNotice(null);
    const result = await listAuctionSale({
      auction,
      winner,
      buyer: { address: auth.address, publicKey: auth.publicKey },
      onStep: (next) => mounted.current && setStep(next),
      isAlive: () => mounted.current,
    });
    if (!mounted.current || result.kind === 'stopped') return;
    if (result.kind === 'listed') {
      setStep('buying');
      const bought = await onBuy(auction.name);
      if (!mounted.current) return;
      if (!bought)
        setNotice({
          severity: 'warning',
          text: strikeNames(
            t('core:auction.end.buy_failed', { name: auction.name, ...cap }),
            [auction.name]
          ),
        });
    } else {
      setNotice({
        severity: 'error',
        text: strikeNames(
          t(
            result.reason === 'primary_for_sale'
              ? 'core:market.primary_for_sale'
              : `core:auction.end.errors.${result.reason}`,
            {
              name: auction.name,
              seller,
              price,
              ...cap,
            }
          ),
          [auction.name, seller]
        ),
      });
    }
    setRunning(null);
    setStep(null);
    // The name's state has changed: on sale now, or bought.
    bump((n) => n + 1);
  };

  const buyLabel = waiting
    ? t('core:market.waiting', cap)
    : t('core:actions.confirm_buy', { price, ...cap });

  const listButton = (
    <Button
      color="inherit"
      disabled={busy || waiting}
      onClick={() => void listPublicly()}
    >
      {t('core:auction.end.list_publicly', { price, ...cap })}
    </Button>
  );
  // The seller's two ways, under the text (beside it there's no room on a phone).
  const signButtons = (again: boolean) => (
    <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, mt: 1 }}>
      <Button
        color="inherit"
        variant="outlined"
        disabled={busy || waiting}
        onClick={() => void sign()}
      >
        {running === 'sign'
          ? t('core:auction.end.signing', cap)
          : waiting
            ? t('core:market.waiting', cap)
            : again
              ? t('core:auction.end.sign_again', cap)
              : t('core:auction.end.sign', cap)}
      </Button>
      {listButton}
    </Box>
  );

  let next: ReactNode;
  if (mine) {
    if (listed)
      next = (
        <Alert severity="info">
          {strikeNames(
            t('core:auction.end.listed', {
              price,
              winner: winner.bidder,
              ...cap,
            }),
            [winner.bidder]
          )}
        </Alert>
      );
    else if (primaryLocked)
      next = (
        <Alert severity="warning">
          {strikeNames(
            t('core:auction.end.primary_locked', {
              winner: winner.bidder,
              price,
              ...cap,
            }),
            [winner.bidder]
          )}
        </Alert>
      );
    else if (!hubKeepsPrice(winner.amount)) {
      // Hub can't buy at a bid like 5.1, only at what it lists for it, if that.
      const listable = hubKeepsPrice(priceHubLists(winner.amount));
      next = (
        <Alert severity="warning">
          {strikeNames(
            t(`core:auction.end.${listable ? 'hub_cuts' : 'hub_waits'}`, {
              winner: winner.bidder,
              price,
              ...cap,
            }),
            [winner.bidder]
          )}
          {listable ? <Box sx={{ mt: 1 }}>{listButton}</Box> : null}
        </Alert>
      );
    } else if (sale.loading)
      next = (
        <Alert severity="info">{t('core:auction.end.checking', cap)}</Alert>
      );
    else if (live && note)
      next = (
        <Alert severity="info">
          {strikeNames(
            t('core:auction.end.signed', {
              winner: winner.bidder,
              price,
              until: formatDateTime(note.until),
              ...cap,
            }),
            [winner.bidder]
          )}
        </Alert>
      );
    else if (forWinner)
      next = (
        <Alert severity="warning">
          {strikeNames(
            t('core:auction.end.expired', { winner: winner.bidder, ...cap }),
            [winner.bidder]
          )}
          {signButtons(true)}
        </Alert>
      );
    else
      next = (
        <Alert severity="success">
          {strikeNames(
            t('core:auction.end.won', { winner: winner.bidder, price, ...cap }),
            [winner.bidder]
          )}
          {signButtons(false)}
        </Alert>
      );
  } else if (listed && running !== 'buy') {
    // Once they've bought it, the Buy box says that the purchase waits.
    next = purchase ? null : (
      <Alert severity="success">
        {strikeNames(t('core:auction.end.you_listed', { seller, ...cap }), [
          seller,
        ])}
      </Alert>
    );
  } else if (live || running === 'buy') {
    next = (
      <Alert severity="success">
        {note
          ? strikeNames(
              t('core:auction.end.you_signed', {
                seller,
                until: formatDateTime(note.until),
                ...cap,
              }),
              [seller]
            )
          : strikeNames(
              t('core:auction.end.you_buying', { name: auction.name, ...cap }),
              [auction.name]
            )}
        {primaryForSale ? (
          <Box sx={{ mt: 1 }}>{t('core:market.primary_for_sale', cap)}</Box>
        ) : null}
        <Box sx={{ mt: 1 }}>
          <Button
            variant="contained"
            disabled={busy || waiting || primaryForSale}
            onClick={() => void buySigned()}
          >
            {step ? t(`core:auction.steps.${step}`, cap) : buyLabel}
          </Button>
        </Box>
      </Alert>
    );
  } else if (sale.loading) {
    next = (
      <Alert severity="success">
        {strikeNames(
          t('core:auction.end.you_checking', { price, seller, ...cap }),
          [seller]
        )}
      </Alert>
    );
  } else if (forWinner) {
    next = (
      <Alert severity="success">
        {strikeNames(
          t('core:auction.end.you_expired', { price, seller, ...cap }),
          [seller]
        )}
      </Alert>
    );
  } else {
    next = (
      <Alert severity="success">
        {strikeNames(
          t('core:auction.end.you_waiting', { price, seller, ...cap }),
          [seller]
        )}
      </Alert>
    );
  }

  return (
    <>
      {next}
      {listing ? (
        <Alert
          severity={listing.status === 'UNANSWERED' ? 'info' : 'success'}
          role="status"
        >
          {listing.status === 'UNANSWERED'
            ? t('core:pending.no_answer', cap)
            : strikeNames(
                t('core:auction.end.list_sent', {
                  winner: winner.bidder,
                  ...cap,
                }),
                [winner.bidder]
              )}
        </Alert>
      ) : null}
      {notice ? (
        <Alert severity={notice.severity} role="status">
          {notice.text}
        </Alert>
      ) : null}
    </>
  );
}
