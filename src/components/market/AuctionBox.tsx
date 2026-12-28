import {
  Alert,
  Box,
  Button,
  Chip,
  InputAdornment,
  TextField,
  Typography,
} from '@mui/material';
import GavelOutlinedIcon from '@mui/icons-material/GavelOutlined';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import { useAtomValue, useSetAtom } from 'jotai';
import { showError, showSuccess, useGlobal } from 'qapp-core';
import { useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { endAuction, placeBid, type NameAuction } from '../../api/auctions';
import type { NameState } from '../../api/names';
import { useBalance } from '../../hooks/useBalance';
import { useAmountProblem } from '../../hooks/useAmountProblem';
import {
  useAuctionResult,
  useAuctionTimeText,
} from '../../hooks/useAuctionStanding';
import { usePublishName } from '../../hooks/usePublishName';
import { useSellerName } from '../../hooks/useSellerName';
import {
  auctionsVersionAtom,
  comingNamesAtom,
  namesAtom,
  primaryNameAtom,
  type NameTransactions,
} from '../../state/global/names';
import { MAX_BID, scheduledPhase } from '../../utils/auctionRules';
import {
  formatDateTime,
  formatQort,
  formatQortPlain,
  shortAddress,
} from '../../utils/format';
import { nextKeptPrice, readTypedPrice } from '../../utils/hubPrice';
import { openQortalLink, qShopNameLink } from '../../utils/openQortalLink';
import { DialogSection as Section, Facts } from '../names/DialogParts';
import { NameAvatar } from '../names/NameAvatar';
import { SignInButton } from '../SignInButton';
import { AuctionEnd } from './AuctionEnd';
import { Amount } from './parts';
import { strikeNames } from '../../utils/strikeNames';
import { NameText } from '../names/NameText';

const EPSILON = 1e-9;

type Notice = {
  severity: 'success' | 'info' | 'warning' | 'error';
  text: string;
};

export interface AuctionBoxProps {
  auction: NameAuction;
  /** The account owns the name: it is the seller. */
  mine: boolean;
  /** Core's answer for the name now (null while unknown). */
  nameState: NameState | null;
  /** A transaction from this session for the name waits for a block. */
  pending: boolean;
  /** A purchase of it from this session that no block has yet. */
  purchase: NameTransactions | null;
  /** The account's primary name is for sale: Core refuses its purchases. */
  primaryForSale: boolean;
  onBuy: (name: string) => Promise<boolean>;
  onList: (name: string, price: number) => Promise<boolean>;
  /** The seller ended the auction here: it is gone. */
  onEnded: () => void;
}

/**
 * A name's auction, as it stands and what each side can do: anyone else
 * bids (published under their primary name, in Q-Shop's format, so bids from
 * either app count in both); the seller ends one with no bids, closes one
 * that ended without a winner, and hands the name over to its winner
 * (AuctionEnd).
 */
export function AuctionBox({
  auction,
  mine,
  nameState,
  pending,
  purchase,
  primaryForSale,
  onBuy,
  onList,
  onEnded,
}: AuctionBoxProps) {
  const { t } = useTranslation(['core']);
  const cap = { postProcess: 'capitalizeFirstChar' };
  const { auth } = useGlobal();
  const address = auth?.address ?? '';
  const names = useAtomValue(namesAtom);
  const primaryName = useAtomValue(primaryNameAtom);
  const hasOthers = names.length + useAtomValue(comingNamesAtom) > 1;
  const bidder = usePublishName();
  const bump = useSetAtom(auctionsVersionAtom);
  const balance = useBalance();
  const problemOf = useAmountProblem();
  const result = useAuctionResult(auction);
  const timeText = useAuctionTimeText();
  const sellerName = useSellerName(auction.owner);
  const seller = sellerName ?? shortAddress(auction.owner);
  const [amountText, setAmountText] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const accountNames = useMemo(
    () => new Set(names.map((item) => item.name)),
    [names]
  );

  const { state, now } = result;
  const phase = state?.phase ?? scheduledPhase(auction.terms, now);
  const end = state?.end ?? auction.terms.end;
  const high = state?.high ?? null;
  const settled = !result.settling && !result.confirming && !result.unread;
  const winner = settled && !result.incomplete ? (state?.winner ?? null) : null;
  const iWon = !!winner && accountNames.has(winner.bidder);
  const iLead = !!high && accountNames.has(high.bidder);
  const minNext = state?.minNext ?? auction.terms.startingBid;
  /** The least Names bids: the rules' minimum, or the next price Hub keeps. */
  const least = nextKeptPrice(minNext);
  const typed = readTypedPrice(amountText);
  const bidProblem = problemOf(typed);
  // Nothing typed bids the least; null: what's typed can't be used.
  const amount =
    typed.kind === 'amount'
      ? typed.value
      : typed.kind === 'empty'
        ? least
        : null;
  const overBalance =
    typeof balance === 'number' && amount !== null && amount > balance;
  const qort = (value: number) => `${formatQort(value)} QORT`;

  const open = async () => {
    const outcome = await openQortalLink(qShopNameLink(auction.name));
    if (outcome === 'copied') showSuccess(t('core:find.link_copied', cap));
    if (outcome === 'failed') showError(t('core:find.link_failed', cap));
  };

  const bid = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || !state || amount === null) return;
    setNotice(null);
    if (!address)
      return setNotice({
        severity: 'info',
        text: t('core:auction.sign_in', cap),
      });
    if (!bidder)
      return setNotice({
        severity: 'info',
        text: t('core:auction.need_name', cap),
      });
    if (amount + EPSILON < minNext)
      return setNotice({
        severity: 'error',
        text: t('core:auction.bid_low', { price: formatQort(least), ...cap }),
      });
    if (amount > MAX_BID)
      return setNotice({
        severity: 'error',
        text: t('core:auction.bid_high', { max: formatQort(MAX_BID), ...cap }),
      });
    setBusy(true);
    const outcome = await placeBid({
      auction,
      bidder,
      amount,
    });
    setBusy(false);
    if (outcome.kind === 'placed') {
      setAmountText('');
      setNotice({
        severity: 'success',
        text: t('core:auction.bid_placed', {
          price: formatQort(outcome.bid.amount),
          ...cap,
        }),
      });
      bump((n) => n + 1);
    } else if (outcome.kind === 'declined') {
      setNotice({
        severity: 'info',
        text: t('core:auction.bid_declined', cap),
      });
    } else if (outcome.kind === 'outbid') {
      setNotice({
        severity: 'warning',
        text: t('core:auction.outbid', {
          price: formatQort(nextKeptPrice(outcome.state.minNext)),
          ...cap,
        }),
      });
    } else if (outcome.kind === 'closed') {
      setNotice({
        severity: 'info',
        text:
          outcome.state.phase === 'ended'
            ? t('core:auction.closed', cap)
            : t('core:auction.not_open', cap),
      });
    } else if (outcome.kind === 'too_many') {
      setNotice({ severity: 'error', text: t('core:auction.too_many', cap) });
    } else {
      setNotice({
        severity: 'error',
        text:
          outcome.reason === 'node'
            ? t('core:auction.node', cap)
            : t('core:auction.bid_failed', {
                reason: outcome.message ? `: ${outcome.message}` : '',
                ...cap,
              }),
      });
    }
    void result.refresh();
  };

  const again = async () => {
    setBusy(true);
    await result.refresh();
    setBusy(false);
  };

  const otherWinner = () => {
    setNotice({
      severity: 'warning',
      text: t('core:auction.end.winner_changed', cap),
    });
    void result.refresh();
  };

  const finish = async () => {
    if (busy) return;
    setBusy(true);
    setNotice(null);
    const outcome = await endAuction(auction);
    setBusy(false);
    if (outcome.kind === 'has_bids') {
      setNotice({
        severity: 'warning',
        text: t('core:auction.has_bids', cap),
      });
      void result.refresh();
    } else if (outcome.kind === 'unread') {
      setNotice({ severity: 'error', text: t('core:auction.node', cap) });
    } else if (outcome.kind === 'sent') {
      bump((n) => n + 1);
      showSuccess(t('core:auction.ended_sent', { name: auction.name, ...cap }));
      onEnded();
    } else if (outcome.kind === 'declined') {
      setNotice({ severity: 'info', text: t('core:auction.declined', cap) });
    } else {
      setNotice({
        severity: 'error',
        text: t('core:auction.end_failed', {
          reason: outcome.message ? `: ${outcome.message}` : '',
          ...cap,
        }),
      });
    }
  };

  let outcome: ReactNode = null;
  if (result.unread) {
    outcome = (
      <Alert
        severity="warning"
        action={
          <Button
            color="inherit"
            size="small"
            disabled={busy}
            onClick={() => void again()}
          >
            {t('core:actions.check_again', cap)}
          </Button>
        }
      >
        {t('core:auction.node', cap)}
      </Alert>
    );
  } else if (result.incomplete) {
    outcome = (
      <Alert severity="warning">{t('core:auction.incomplete', cap)}</Alert>
    );
  } else if (state && phase === 'ended' && !settled) {
    outcome = <Alert severity="info">{t('core:auction.settling', cap)}</Alert>;
  } else if (state && phase === 'ended' && !winner) {
    outcome = (
      <Alert
        severity="info"
        action={
          mine ? (
            <Button
              color="inherit"
              size="small"
              disabled={busy}
              onClick={() => void finish()}
            >
              {t('core:auction.close_it', cap)}
            </Button>
          ) : undefined
        }
      >
        {high
          ? t('core:market.no_winner_reserve', cap)
          : t('core:market.no_bids', cap)}
      </Alert>
    );
  } else if (winner && (mine || iWon)) {
    outcome = (
      <AuctionEnd
        auction={auction}
        winner={winner}
        nameState={nameState}
        mine={mine}
        seller={seller}
        primaryLocked={mine && auction.name === primaryName && hasOthers}
        pending={pending}
        purchase={purchase}
        primaryForSale={primaryForSale}
        onBuy={onBuy}
        onList={onList}
        onOtherWinner={otherWinner}
      />
    );
  } else if (winner) {
    outcome = (
      <Alert severity="info">
        {strikeNames(
          t('core:market.won_by', {
            name: winner.bidder,
            price: formatQort(winner.amount),
            ...cap,
          }),
          [winner.bidder]
        )}
      </Alert>
    );
  }

  return (
    <Section id="sale-auction" title={t('core:market.auction', cap)}>
      <Box
        sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}
      >
        <Chip
          size="small"
          variant="outlined"
          icon={<GavelOutlinedIcon />}
          label={timeText(phase, auction.terms.start, end, now)}
        />
        {phase === 'live' && end > auction.terms.end ? (
          <Typography variant="body2" color="text.secondary">
            {t('core:market.extended', cap)}
          </Typography>
        ) : null}
      </Box>
      <Box sx={{ p: 1.5, borderRadius: 1, border: 1, borderColor: 'divider' }}>
        <Facts>
          <dt>
            {winner
              ? t('core:auction.winning_bid', cap)
              : high
                ? t('core:market.leading_bid', cap)
                : t('core:market.starting_bid', cap)}
          </dt>
          <dd>
            <Amount
              value={high?.amount ?? auction.terms.startingBid}
              size={16}
            />
          </dd>
          {state ? (
            <>
              <dt>{t('core:market.bids', cap)}</dt>
              <dd>{state.accepted.length}</dd>
            </>
          ) : null}
          {high ? (
            <>
              <dt>
                {winner
                  ? t('core:auction.winner', cap)
                  : t('core:market.leader', cap)}
              </dt>
              <dd>
                {iLead && phase === 'live' ? (
                  t('core:auction.you_lead', cap)
                ) : (
                  <Box
                    component="span"
                    sx={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 0.75,
                      maxWidth: '100%',
                    }}
                  >
                    <NameAvatar name={high.bidder} size={20} />
                    <Box
                      component="span"
                      sx={{ overflowWrap: 'anywhere', textAlign: 'left' }}
                    >
                      <NameText name={high.bidder} />
                    </Box>
                  </Box>
                )}
              </dd>
            </>
          ) : null}
          {auction.terms.reserve !== undefined && high ? (
            <>
              <dt>{t('core:market.reserve', cap)}</dt>
              <dd>
                {state?.reserveMet
                  ? t('core:market.reserve_met', cap)
                  : t('core:market.reserve_not_met', cap)}
              </dd>
            </>
          ) : null}
          {auction.terms.buyNow !== undefined && phase !== 'ended' ? (
            <>
              <dt>{t('core:auction.buy_now', cap)}</dt>
              <dd>{qort(auction.terms.buyNow)}</dd>
            </>
          ) : null}
          <dt>
            {phase === 'upcoming'
              ? t('core:market.row_opens', cap)
              : phase === 'live'
                ? t('core:market.row_ends', cap)
                : t('core:market.row_ended', cap)}
          </dt>
          <dd>
            {formatDateTime(phase === 'upcoming' ? auction.terms.start : end)}
          </dd>
        </Facts>
      </Box>

      {phase === 'live' && !mine && state ? (
        <Box
          component="form"
          onSubmit={bid}
          noValidate
          sx={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: 1,
            alignItems: 'flex-start',
          }}
        >
          <TextField
            label={t('core:auction.your_bid', cap)}
            value={amountText}
            onChange={(e) => setAmountText(e.target.value)}
            placeholder={formatQortPlain(least)}
            error={bidProblem !== null}
            helperText={
              bidProblem ??
              (overBalance
                ? t('core:auction.over_balance', {
                    balance: formatQort(balance as number),
                    ...cap,
                  })
                : t('core:auction.at_least', {
                    price: formatQort(least),
                    ...cap,
                  }))
            }
            slotProps={{
              htmlInput: { inputMode: 'decimal', autoComplete: 'off' },
              input: {
                endAdornment: (
                  <InputAdornment position="end">QORT</InputAdornment>
                ),
              },
              inputLabel: { shrink: true },
            }}
            sx={{ flex: '1 1 180px' }}
          />
          <Button
            type="submit"
            variant="contained"
            disabled={busy || amount === null}
            aria-describedby={amount !== null ? 'auction-bid-sends' : undefined}
            sx={{ minHeight: 56 }}
          >
            {busy
              ? t('core:auction.placing', cap)
              : t('core:auction.place_bid', cap)}
          </Button>
          {amount !== null ? (
            <Typography
              id="auction-bid-sends"
              variant="body2"
              sx={{
                flex: '1 1 100%',
                overflowWrap: 'anywhere',
                fontVariantNumeric: 'tabular-nums',
              }}
            >
              {t('core:amount.named', {
                what: t('core:auction.your_bid', cap),
                price: formatQort(amount),
              })}
            </Typography>
          ) : null}
        </Box>
      ) : null}
      {phase === 'live' && !mine ? (
        <Typography variant="body2" color="text.secondary">
          {bidder
            ? strikeNames(
                t('core:auction.bid_note', { name: bidder, ...cap }),
                [bidder]
              )
            : address
              ? t('core:auction.need_name', cap)
              : t('core:auction.sign_in', cap)}
        </Typography>
      ) : null}
      {phase === 'live' && !mine && !address ? (
        <SignInButton size="small" sx={{ alignSelf: 'flex-start' }} />
      ) : null}

      {mine && state && phase !== 'ended' && state.accepted.length === 0 ? (
        <Button
          variant="outlined"
          color="inherit"
          disabled={busy}
          onClick={() => void finish()}
          sx={{ alignSelf: 'flex-start' }}
        >
          {t('core:auction.end_auction', cap)}
        </Button>
      ) : null}
      {mine && state && phase !== 'ended' && state.accepted.length > 0 ? (
        <Typography variant="body2" color="text.secondary">
          {t('core:auction.runs_to_end', cap)}
        </Typography>
      ) : null}

      {outcome}
      {notice ? (
        <Alert severity={notice.severity} role="status">
          {notice.text}
        </Alert>
      ) : null}
      <Box
        sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}
      >
        <Typography variant="body2" color="text.secondary">
          {t('core:market.auction_note', cap)}
        </Typography>
        <Button
          size="small"
          endIcon={<OpenInNewIcon />}
          onClick={() => void open()}
        >
          {t('core:market.open_in_qshop', cap)}
        </Button>
      </Box>
    </Section>
  );
}
