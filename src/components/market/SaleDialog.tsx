import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Stack,
  Typography,
} from '@mui/material';
import { useAtomValue } from 'jotai';
import { useGlobal } from 'qapp-core';
import { useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { fetchNameState, type NameState } from '../../api/names';
import { useBalance } from '../../hooks/useBalance';
import { useUnitFee } from '../../hooks/useNamesApi';
import { usePhoneLayout } from '../../hooks/usePhoneLayout';
import {
  auctionsVersionAtom,
  type NameTransactions,
} from '../../state/global/names';
import { roundQort } from '../../utils/auctionRules';
import { formatDate, formatQort } from '../../utils/format';
import { hubKeepsPrice } from '../../utils/hubPrice';
import type { MarketItem } from '../../utils/market';
import { OnlyNameOffered } from '../gifts/OnlyNameOffered';
import { SignInButton } from '../SignInButton';
import { NameAvatar } from '../names/NameAvatar';
import { DialogSection as Section, Facts } from '../names/DialogParts';
import { PublishedSummary } from '../names/PublishedSummary';
import { AuctionBox } from './AuctionBox';
import { SellerLine } from './parts';
import { strikeNames } from '../../utils/strikeNames';
import { NameText } from '../names/NameText';

export interface SaleDialogProps {
  item: MarketItem;
  /** The account owns the name. */
  mine: boolean;
  /** The account's primary name is for sale (or a sale of it is pending). */
  primaryForSale: boolean;
  /** A transaction from this session for the name waits for a block. */
  pending: boolean;
  /** A purchase of the name from this session that no block has yet. */
  purchase: NameTransactions | null;
  onBuy: (name: string) => Promise<boolean>;
  onCancelSale: (name: string) => Promise<boolean>;
  /** Lists it at a set price: an auction's winning bid, for its winner. */
  onList: (name: string, price: number) => Promise<boolean>;
  onClose: () => void;
}

/**
 * A name for sale, opened: who sells it, what comes with it, and its price
 * or its auction. The name is read again from Core on opening, after each
 * change from this session, and right before it is bought, so a name sold or
 * repriced meanwhile isn't offered, or bought, at another price than shown.
 */
export function SaleDialog({
  item,
  mine,
  primaryForSale,
  pending,
  purchase,
  onBuy,
  onCancelSale,
  onList,
  onClose,
}: SaleDialogProps) {
  const { t } = useTranslation(['core']);
  const cap = { postProcess: 'capitalizeFirstChar' };
  const phone = usePhoneLayout();
  const address = useGlobal().auth?.address;
  const [live, setLive] = useState<NameState | null | 'loading'>('loading');
  const [busy, setBusy] = useState(false);
  /** Why the last press on Buy bought nothing. */
  const [stopped, setStopped] = useState<'changed' | 'unchecked' | null>(null);
  const version = useAtomValue(auctionsVersionAtom);

  useEffect(() => {
    let alive = true;
    fetchNameState(item.name).then((state) => alive && setLive(state));
    return () => {
      alive = false;
    };
    // A confirmed transaction (pending turning false), or a change from this
    // session (an auction's sale put on sale for its winner), is worth a new
    // read.
  }, [item.name, pending, version]);

  const known = live !== 'loading' && live !== null ? live : null;
  const changedHands =
    known !== null && item.owner !== '' && known.owner !== item.owner;
  const price = known ? (known.forSale ? known.price : null) : item.price;

  const run = async (action: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    try {
      await action();
    } finally {
      setBusy(false);
    }
  };

  // Hub would ask to pay whatever the name costs by then.
  const buy = async () => {
    const seller = known?.owner ?? item.owner;
    const state = await fetchNameState(item.name);
    if (state) setLive(state);
    const same =
      !!state?.forSale &&
      state.price === price &&
      (!seller || state.owner === seller);
    setStopped(same ? null : state ? 'changed' : 'unchecked');
    if (same) await onBuy(item.name);
  };

  let priceBox: ReactNode = null;
  if (changedHands) {
    priceBox =
      known.owner === address ? (
        <Alert severity="success">
          {t('core:gift.accept.status.given', cap)}
        </Alert>
      ) : (
        <Alert severity="info">{t('core:market.changed_hands', cap)}</Alert>
      );
  } else if (price === null) {
    // An auction without a price on chain needs no word about it.
    if (!item.auction || stopped)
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
        purchase={purchase}
        disabled={busy || pending}
        stopped={
          stopped === 'changed'
            ? t('core:market.price_changed', {
                price: formatQort(price),
                ...cap,
              })
            : stopped === 'unchecked'
              ? t('core:market.buy_unchecked', cap)
              : null
        }
        onBuy={() => run(buy)}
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
            <NameText name={item.name} />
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
              {strikeNames(
                t('core:market.comes_with_hint', { name: item.name, ...cap }),
                [item.name]
              )}
            </Typography>
            <PublishedSummary name={item.name} />
          </Section>
          {item.auction && !changedHands ? (
            <AuctionBox
              auction={item.auction}
              mine={mine}
              nameState={known}
              pending={pending}
              purchase={purchase}
              primaryForSale={primaryForSale}
              onBuy={onBuy}
              onList={onList}
              onEnded={onClose}
            />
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
  purchase: NameTransactions | null;
  disabled: boolean;
  /** Why the last press on Buy bought nothing. */
  stopped: string | null;
  onBuy: () => void;
}

/** Price, fee, total and balance, with Buy once they add up; first of all, sign in. */
function BuyBox({
  price,
  checking,
  auctioned,
  primaryForSale,
  purchase,
  disabled,
  stopped,
  onBuy,
}: BuyBoxProps) {
  const { t } = useTranslation(['core']);
  const cap = { postProcess: 'capitalizeFirstChar' };
  const fee = useUnitFee('BUY_NAME');
  const signedIn = Boolean(useGlobal().auth?.address);
  const balance = useBalance();
  const total = fee === null ? null : roundQort(price + fee);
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
          {signedIn ? (
            <>
              <dt>{t('core:market.balance', cap)}</dt>
              <dd>{qort(typeof balance === 'number' ? balance : null)}</dd>
            </>
          ) : null}
        </Facts>
      </Box>
      {stopped ? (
        <Alert severity="warning" role="status">
          {stopped}
        </Alert>
      ) : null}
      <OnlyNameOffered />
      {purchase ? (
        <Alert severity="info">
          {purchase.status === 'UNANSWERED'
            ? t('core:pending.no_answer', cap)
            : t('core:market.buy_pending', cap)}
        </Alert>
      ) : primaryForSale ? (
        <Alert severity="info">{t('core:market.primary_for_sale', cap)}</Alert>
      ) : short ? (
        <Alert severity="warning">{t('core:market.insufficient', cap)}</Alert>
      ) : !hubKeepsPrice(price) ? (
        // Buying stays possible: with a Hub that rounds, it works.
        <Alert severity="warning">
          {t('core:market.hub_cuts', { price: formatQort(price), ...cap })}
        </Alert>
      ) : (
        <Typography variant="body2" color="text.secondary">
          {t('core:market.buy_note', cap)}
        </Typography>
      )}
      {signedIn ? (
        <Button
          variant="contained"
          size="large"
          disabled={
            disabled || checking || purchase !== null || primaryForSale || short
          }
          onClick={onBuy}
          sx={{ alignSelf: 'flex-start' }}
        >
          {purchase
            ? t('core:market.waiting', cap)
            : t('core:actions.confirm_buy', {
                price: formatQort(price),
                ...cap,
              })}
        </Button>
      ) : (
        <SignInButton size="large" sx={{ alignSelf: 'flex-start' }} />
      )}
    </Section>
  );
}
