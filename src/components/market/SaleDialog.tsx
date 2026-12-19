import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Stack,
  Typography,
} from '@mui/material';
import { styled } from '@mui/material/styles';
import GavelOutlinedIcon from '@mui/icons-material/GavelOutlined';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import { showError, showSuccess, useQortBalance } from 'qapp-core';
import { useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { NameAuction } from '../../api/auctions';
import { fetchNameState, type NameState } from '../../api/names';
import {
  useAuctionStanding,
  useAuctionTimeText,
} from '../../hooks/useAuctionStanding';
import { useUnitFee } from '../../hooks/useNamesApi';
import { useNow } from '../../hooks/useNow';
import { usePhoneLayout } from '../../hooks/usePhoneLayout';
import { scheduledPhase } from '../../utils/auctionRules';
import { formatDate, formatDateTime, formatQort } from '../../utils/format';
import type { MarketItem } from '../../utils/market';
import { openQortalLink, qShopNameLink } from '../../utils/openQortalLink';
import { NameAvatar } from '../names/NameAvatar';
import { PublishedSummary } from '../names/PublishedSummary';
import { Amount, SellerLine } from './parts';

const Facts = styled('dl')(({ theme }) => ({
  margin: 0,
  display: 'grid',
  gridTemplateColumns: 'minmax(0, 1fr) auto',
  columnGap: theme.spacing(2),
  rowGap: theme.spacing(0.75),
  alignItems: 'center',
  '& dt': { ...theme.typography.body2, color: theme.palette.text.secondary },
  '& dd': {
    ...theme.typography.body2,
    margin: 0,
    textAlign: 'right',
    fontWeight: 600,
    fontVariantNumeric: 'tabular-nums',
  },
}));

const Section = ({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children: ReactNode;
}) => (
  <Box
    component="section"
    aria-labelledby={id}
    sx={{ display: 'flex', flexDirection: 'column', gap: 1.25 }}
  >
    <Typography id={id} component="h3" sx={{ fontWeight: 700, fontSize: 16 }}>
      {title}
    </Typography>
    {children}
  </Box>
);

export interface SaleDialogProps {
  item: MarketItem;
  /** The account owns the name. */
  mine: boolean;
  /** The account's primary name is for sale (or a sale of it is pending). */
  primaryForSale: boolean;
  /** A transaction from this session for the name waits for a block. */
  pending: boolean;
  /** A purchase of the name from this session waits for a block. */
  buying: boolean;
  onBuy: (name: string) => Promise<boolean>;
  onCancelSale: (name: string) => Promise<boolean>;
  onClose: () => void;
}

/**
 * A name for sale, opened: who sells it, what comes with it, and its price
 * or its auction. The name is read again from Core on opening, so a name
 * sold or repriced meanwhile isn't offered at the old price.
 */
export function SaleDialog({
  item,
  mine,
  primaryForSale,
  pending,
  buying,
  onBuy,
  onCancelSale,
  onClose,
}: SaleDialogProps) {
  const { t } = useTranslation(['core']);
  const cap = { postProcess: 'capitalizeFirstChar' };
  const phone = usePhoneLayout();
  const [live, setLive] = useState<NameState | null | 'loading'>('loading');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    setLive('loading');
    fetchNameState(item.name).then((state) => alive && setLive(state));
    return () => {
      alive = false;
    };
    // A confirmed transaction (pending turning false) is worth a new read.
  }, [item.name, pending]);

  const known = live !== 'loading' && live !== null ? live : null;
  const changedHands =
    known !== null && item.owner !== '' && known.owner !== item.owner;
  const price = known ? (known.forSale ? known.price : null) : item.price;

  const run = async (action: () => Promise<boolean>) => {
    if (busy) return;
    setBusy(true);
    try {
      await action();
    } finally {
      setBusy(false);
    }
  };

  let priceBox: ReactNode = null;
  if (changedHands) {
    priceBox = (
      <Alert severity="info">{t('core:market.changed_hands', cap)}</Alert>
    );
  } else if (price === null) {
    // An auction without a price on chain needs no word about it.
    if (!item.auction)
      priceBox =
        live === 'loading' ? (
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            <CircularProgress size={16} aria-hidden />
            <Typography variant="body2" color="text.secondary">
              {t('core:market.checking', cap)}
            </Typography>
          </Box>
        ) : (
          <Alert severity="info">{t('core:market.not_for_sale', cap)}</Alert>
        );
  } else if (mine) {
    priceBox = (
      <Section id="sale-price" title={t('core:market.price', cap)}>
        <Typography variant="body2">
          {t('core:market.yours_for', { price: formatQort(price), ...cap })}
        </Typography>
        <Button
          variant="outlined"
          disabled={busy || pending}
          onClick={() => run(() => onCancelSale(item.name))}
          sx={{ alignSelf: 'flex-start' }}
        >
          {pending
            ? t('core:market.waiting', cap)
            : t('core:actions.cancel_sell', cap)}
        </Button>
      </Section>
    );
  } else {
    priceBox = (
      <BuyBox
        price={price}
        checking={live === 'loading'}
        auctioned={item.auction !== null}
        primaryForSale={primaryForSale}
        buying={buying}
        disabled={busy || pending}
        onBuy={() => run(() => onBuy(item.name))}
      />
    );
  }

  return (
    <Dialog
      open
      onClose={busy ? undefined : onClose}
      fullWidth
      maxWidth="sm"
      fullScreen={phone}
      aria-labelledby="sale-dialog-title"
    >
      {/* Its own id, so the dialog is labelled by the name alone. */}
      <DialogTitle
        component="div"
        id="sale-dialog-header"
        sx={{ display: 'flex', alignItems: 'center', gap: 2 }}
      >
        <NameAvatar name={item.name} size={72} />
        <Box sx={{ minWidth: 0 }}>
          <Typography
            id="sale-dialog-title"
            component="h2"
            sx={{ fontWeight: 700, fontSize: 22, overflowWrap: 'anywhere' }}
          >
            {item.name}
          </Typography>
          {mine ? (
            <Typography variant="body2" color="text.secondary">
              {t('core:find.yours', cap)}
            </Typography>
          ) : (
            <SellerLine owner={item.owner} />
          )}
          {item.registered ? (
            <Typography variant="body2" color="text.secondary">
              {t('core:find.registered_on', {
                date: formatDate(item.registered),
                ...cap,
              })}
            </Typography>
          ) : null}
        </Box>
      </DialogTitle>
      <DialogContent dividers>
        <Stack spacing={3}>
          <Section
            id="sale-comes-with"
            title={t('core:market.comes_with', cap)}
          >
            <Typography variant="body2" color="text.secondary">
              {t('core:market.comes_with_hint', { name: item.name, ...cap })}
            </Typography>
            <PublishedSummary name={item.name} />
          </Section>
          {item.auction && !changedHands ? (
            <AuctionBox auction={item.auction} />
          ) : null}
          {priceBox}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button variant="contained" onClick={onClose} disabled={busy}>
          {t('core:actions.close', cap)}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

interface BuyBoxProps {
  price: number;
  /** Core's answer for the name is still on its way. */
  checking: boolean;
  /** The name is also in an auction. */
  auctioned: boolean;
  primaryForSale: boolean;
  buying: boolean;
  disabled: boolean;
  onBuy: () => void;
}

/** Price, fee, total and balance, with Buy once they add up. */
function BuyBox({
  price,
  checking,
  auctioned,
  primaryForSale,
  buying,
  disabled,
  onBuy,
}: BuyBoxProps) {
  const { t } = useTranslation(['core']);
  const cap = { postProcess: 'capitalizeFirstChar' };
  const fee = useUnitFee('BUY_NAME');
  const { value: balance } = useQortBalance();
  const total = fee === null ? null : price + fee;
  const short =
    typeof balance === 'number' && total !== null && balance < total;
  const qort = (value: number | null | undefined) =>
    value === null || value === undefined ? '…' : `${formatQort(value)} QORT`;

  return (
    <Section id="sale-price" title={t('core:market.buy_title', cap)}>
      {auctioned ? (
        <Typography variant="body2" color="text.secondary">
          {t('core:market.also_for_sale', { price: formatQort(price), ...cap })}
        </Typography>
      ) : null}
      <Box sx={{ p: 1.5, borderRadius: 1, border: 1, borderColor: 'divider' }}>
        <Facts>
          <dt>{t('core:market.price', cap)}</dt>
          <dd>{qort(price)}</dd>
          <dt>{t('core:market.fee', cap)}</dt>
          <dd>{qort(fee)}</dd>
          <dt>{t('core:market.total', cap)}</dt>
          <dd>{qort(total)}</dd>
          <dt>{t('core:market.balance', cap)}</dt>
          <dd>{qort(typeof balance === 'number' ? balance : null)}</dd>
        </Facts>
      </Box>
      {buying ? (
        <Alert severity="info">{t('core:market.buy_pending', cap)}</Alert>
      ) : primaryForSale ? (
        <Alert severity="info">{t('core:market.primary_for_sale', cap)}</Alert>
      ) : short ? (
        <Alert severity="warning">{t('core:market.insufficient', cap)}</Alert>
      ) : (
        <Typography variant="body2" color="text.secondary">
          {t('core:market.buy_confirm', cap)}. {t('core:market.cant_undo', cap)}
          .
        </Typography>
      )}
      <Button
        variant="contained"
        size="large"
        disabled={disabled || checking || buying || primaryForSale || short}
        onClick={onBuy}
        sx={{ alignSelf: 'flex-start' }}
      >
        {buying
          ? t('core:market.waiting', cap)
          : t('core:actions.confirm_buy', { price: formatQort(price), ...cap })}
      </Button>
    </Section>
  );
}

/** A Q-Shop auction of the name, as it stands; bids are placed in Q-Shop. */
function AuctionBox({ auction }: { auction: NameAuction }) {
  const { t } = useTranslation(['core']);
  const cap = { postProcess: 'capitalizeFirstChar' };
  const now = useNow(10_000);
  const standing = useAuctionStanding(auction, now, true);
  const timeText = useAuctionTimeText();
  const phase = standing?.phase ?? scheduledPhase(auction.terms, now);
  const end = standing?.end ?? auction.terms.end;
  const high = standing?.high ?? null;

  const open = async () => {
    const outcome = await openQortalLink(qShopNameLink(auction.name));
    if (outcome === 'copied') showSuccess(t('core:find.link_copied', cap));
    if (outcome === 'failed') showError(t('core:find.link_failed', cap));
  };

  let result: ReactNode = null;
  if (standing && phase === 'ended') {
    result = standing.winner ? (
      <Alert severity="info">
        {t('core:market.won_by', {
          name: standing.winner.bidder,
          price: formatQort(standing.winner.amount),
          ...cap,
        })}
      </Alert>
    ) : (
      <Alert severity="info">
        {high
          ? t('core:market.no_winner_reserve', cap)
          : t('core:market.no_bids', cap)}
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
            {high
              ? t('core:market.leading_bid', cap)
              : t('core:market.starting_bid', cap)}
          </dt>
          <dd>
            <Amount
              value={high?.amount ?? auction.terms.startingBid}
              size={16}
            />
          </dd>
          {standing ? (
            <>
              <dt>{t('core:market.bids', cap)}</dt>
              <dd>{standing.accepted.length}</dd>
            </>
          ) : null}
          {high ? (
            <>
              <dt>{t('core:market.leader', cap)}</dt>
              <dd>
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
                    {high.bidder}
                  </Box>
                </Box>
              </dd>
            </>
          ) : null}
          {auction.terms.reserve !== undefined && high ? (
            <>
              <dt>{t('core:market.reserve', cap)}</dt>
              <dd>
                {standing?.reserveMet
                  ? t('core:market.reserve_met', cap)
                  : t('core:market.reserve_not_met', cap)}
              </dd>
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
      {result}
      <Typography variant="body2" color="text.secondary">
        {t('core:market.auction_note', cap)}
      </Typography>
      <Button
        variant="outlined"
        endIcon={<OpenInNewIcon />}
        onClick={open}
        sx={{ alignSelf: 'flex-start' }}
      >
        {phase === 'ended'
          ? t('core:market.open_in_qshop', cap)
          : t('core:market.bid_in_qshop', cap)}
      </Button>
    </Section>
  );
}
