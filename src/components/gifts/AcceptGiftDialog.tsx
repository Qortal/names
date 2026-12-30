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
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  giftId,
  listGift,
  type ListFailure,
  type ListStep,
} from '../../api/gifts';
import type { GiftView } from '../../hooks/useGifts';
import { useBalance } from '../../hooks/useBalance';
import { useNameSale } from '../../hooks/useNameSale';
import { useUnitFee } from '../../hooks/useNamesApi';
import { usePhoneLayout } from '../../hooks/usePhoneLayout';
import { useSellerName } from '../../hooks/useSellerName';
import { namesAtom, type NameTransactions } from '../../state/global/names';
import { roundQort } from '../../utils/auctionRules';
import { formatDateTime, formatQort, shortAddress } from '../../utils/format';
import { fromAtomic } from '../../utils/sellNameTx';
import { DialogSection, Facts } from '../names/DialogParts';
import { NameAvatar } from '../names/NameAvatar';
import { PublishedSummary } from '../names/PublishedSummary';
import { strikeNames } from '../../utils/strikeNames';
import { NameText } from '../names/NameText';
import { OnlyNameOffered } from './OnlyNameOffered';

type Phase =
  | { kind: 'idle' }
  | { kind: 'running'; step: ListStep | 'buying' }
  | { kind: 'failed'; reason: ListFailure; detail?: string }
  | { kind: 'buy_failed' };

export interface AcceptGiftDialogProps {
  /** The gift; the dialog shows while it is set. */
  view: GiftView | null;
  /** The account's primary name is for sale: Core refuses its purchases. */
  primaryForSale: boolean;
  /** The account's purchase of the name, until a block has it. */
  purchase: NameTransactions | null;
  onClose: () => void;
  /** Something changed on the chain: read the gifts again. */
  onChanged: () => void;
}

/**
 * The recipient takes a gift: the giver's signed sale goes to Core, and once
 * it is in a block Hub buys the name at its price (api/gifts.ts listGift,
 * then the Buy button's BUY_NAME).
 */
export function AcceptGiftDialog({
  view,
  primaryForSale,
  purchase,
  onClose,
  onChanged,
}: AcceptGiftDialogProps) {
  const { t } = useTranslation(['core']);
  const cap = { postProcess: 'capitalizeFirstChar' };
  const phone = usePhoneLayout();
  const { auth } = useGlobal();
  const balance = useBalance();
  const fee = useUnitFee('BUY_NAME');
  const sale = useNameSale();
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' });
  /** The accept under way. Closing the dialog or leaving it ends that for good. */
  const run = useRef<{ ended: boolean } | null>(null);
  const gift = view?.gift ?? null;
  const id = gift && giftId(gift);
  const owned = useAtomValue(namesAtom).some(
    (item) => item.name === gift?.pkg.transferName
  );
  const giverName = useSellerName(
    gift?.pkg.transferor.address ?? '',
    gift?.pkg.transferName
  );

  useEffect(() => {
    setPhase({ kind: 'idle' });
    return () => {
      if (run.current) run.current.ended = true;
    };
  }, [id]);

  if (!view || !gift) return null;
  const name = gift.pkg.transferName;
  const price = fromAtomic(gift.tx.amount);
  const total = fee === null ? null : roundQort(price + fee);
  const short =
    typeof balance === 'number' && total !== null && balance < total;
  const giver = giverName ?? shortAddress(gift.pkg.transferor.address);
  const running = phase.kind === 'running';
  // The node is sending the sale, or Hub is asking about the purchase.
  const locked =
    running && (phase.step === 'listing' || phase.step === 'buying');
  const qort = (value: number | null | undefined) =>
    value === null || value === undefined ? '…' : `${formatQort(value)} QORT`;

  const close = () => {
    if (locked) return;
    if (run.current) run.current.ended = true;
    onClose();
  };

  const buy = async () => {
    setPhase({ kind: 'running', step: 'buying' });
    // What becomes of one that was sent is in the waiting list (`purchase`).
    const sent = await sale.buy(name);
    setPhase({ kind: sent ? 'idle' : 'buy_failed' });
    onChanged();
  };

  const accept = async () => {
    if (!auth?.address || !auth.publicKey) return;
    const mine = { ended: false };
    run.current = mine;
    // One already on sale is checked too: its price may have changed.
    setPhase({ kind: 'running', step: 'checking' });
    const result = await listGift({
      gift,
      buyer: { address: auth.address, publicKey: auth.publicKey },
      onStep: (step) => {
        if (!mine.ended) setPhase({ kind: 'running', step });
      },
      isAlive: () => !mine.ended,
    });
    if (mine.ended || result.kind === 'stopped') {
      onChanged();
      return;
    }
    if (result.kind === 'failed') {
      setPhase({
        kind: 'failed',
        reason: result.reason,
        detail: result.detail,
      });
      onChanged();
      return;
    }
    await buy();
  };

  const offerOpen =
    (view.status === 'open' || view.status === 'listed') && !purchase && !owned;
  // After a refused purchase the name is on sale at the price: buy it again,
  // unless someone else was faster, or it is off sale again.
  const buyAgain =
    phase.kind === 'buy_failed' &&
    !purchase &&
    !owned &&
    (offerOpen || view.status === 'unknown');
  const showButton = offerOpen || buyAgain;
  const canAct =
    showButton && !primaryForSale && !short && fee !== null && !!auth?.address;

  let state = null;
  if (purchase) {
    state =
      purchase.status === 'UNANSWERED' ? (
        <Alert severity="info" role="status">
          {t('core:pending.no_answer', cap)}
        </Alert>
      ) : (
        <Alert severity="success" role="status">
          {strikeNames(t('core:gift.accept.bought', { name, giver, ...cap }), [
            name,
            giver,
          ])}
        </Alert>
      );
  } else if (owned) {
    state = (
      <Alert severity="success" role="status">
        {t('core:gift.accept.status.given', cap)}
      </Alert>
    );
  } else if (phase.kind === 'running') {
    state = (
      <Alert
        severity="info"
        role="status"
        icon={<CircularProgress size={20} aria-hidden />}
      >
        {t(`core:gift.accept.steps.${phase.step}`, cap)}
      </Alert>
    );
  } else if (phase.kind === 'failed') {
    state = (
      <Alert severity="error">
        {strikeNames(
          t(
            phase.reason === 'primary_for_sale'
              ? 'core:market.primary_for_sale'
              : `core:gift.accept.errors.${phase.reason}`,
            {
              name,
              giver,
              price: formatQort(price),
              ...cap,
            }
          ),
          [name, giver]
        )}
        {phase.detail ? ` (${phase.detail})` : ''}
      </Alert>
    );
  } else if (buyAgain) {
    state = (
      <Alert severity="warning">
        {strikeNames(
          t('core:gift.accept.buy_failed', {
            name,
            price: formatQort(price),
            ...cap,
          }),
          [name]
        )}
      </Alert>
    );
  } else if (!offerOpen) {
    state = (
      <Alert severity={view.status === 'given' ? 'success' : 'info'}>
        {strikeNames(
          t(`core:gift.accept.status.${view.status}`, { name, giver, ...cap }),
          [name, giver]
        )}
      </Alert>
    );
  } else if (primaryForSale) {
    state = (
      <Alert severity="info">{t('core:market.primary_for_sale', cap)}</Alert>
    );
  } else if (short) {
    state = (
      <Alert severity="warning">{t('core:market.insufficient', cap)}</Alert>
    );
  }

  return (
    <Dialog
      open
      onClose={close}
      fullScreen={phone}
      fullWidth
      maxWidth="sm"
      aria-labelledby="accept-gift-title"
    >
      {/* Its own id, so the dialog is labelled by the name alone. */}
      <DialogTitle
        component="div"
        id="accept-gift-header"
        sx={{ display: 'flex', alignItems: 'center', gap: 2 }}
      >
        <NameAvatar name={name} size={56} />
        <Box sx={{ minWidth: 0 }}>
          <Typography
            id="accept-gift-title"
            component="h2"
            sx={{ fontWeight: 700, fontSize: 20, overflowWrap: 'anywhere' }}
          >
            <NameText name={name} />
          </Typography>
          <Typography variant="body2" color="text.secondary">
            {strikeNames(
              t('core:gift.accept.offered_by', {
                giver,
                until: formatDateTime(gift.until),
                ...cap,
              }),
              [giver]
            )}
          </Typography>
        </Box>
      </DialogTitle>
      {/* Nothing in it can be focused while it waits: this lets keys scroll it. */}
      <DialogContent dividers tabIndex={0}>
        <Stack spacing={3}>
          <DialogSection
            id="accept-gift-comes"
            title={t('core:market.comes_with', cap)}
          >
            <Typography variant="body2" color="text.secondary">
              {strikeNames(t('core:market.comes_with_hint', { name, ...cap }), [
                name,
              ])}
            </Typography>
            <PublishedSummary name={name} />
          </DialogSection>
          <DialogSection
            id="accept-gift-price"
            title={t('core:gift.accept.how_title', cap)}
          >
            <Typography variant="body2" color="text.secondary">
              {strikeNames(t('core:gift.accept.how', { name, giver, ...cap }), [
                name,
                giver,
              ])}
            </Typography>
            <Box
              sx={{
                p: 1.5,
                borderRadius: 1,
                border: 1,
                borderColor: 'divider',
              }}
            >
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
            {offerOpen ? (
              <Alert severity="warning">
                {strikeNames(
                  t('core:gift.accept.open_sale', {
                    name,
                    price: formatQort(price),
                    ...cap,
                  }),
                  [name]
                )}
              </Alert>
            ) : null}
            {offerOpen ? <OnlyNameOffered /> : null}
            {state}
            {showButton ? (
              <Button
                variant="contained"
                size="large"
                disabled={running || !canAct}
                onClick={() => void accept()}
                sx={{ alignSelf: 'flex-start' }}
              >
                {view.status === 'listed' || phase.kind === 'buy_failed'
                  ? t('core:actions.confirm_buy', {
                      price: formatQort(price),
                      ...cap,
                    })
                  : t('core:gift.accept.submit', {
                      price: formatQort(price),
                      ...cap,
                    })}
              </Button>
            ) : null}
          </DialogSection>
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button variant="contained" onClick={close} disabled={locked}>
          {running
            ? t('core:gift.accept.stop', cap)
            : t('core:actions.close', cap)}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
