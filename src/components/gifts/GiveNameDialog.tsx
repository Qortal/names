import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  InputAdornment,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import { useGlobal } from 'qapp-core';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  giveName,
  lookupRecipient,
  type Gift,
  type Recipient,
} from '../../api/gifts';
import { useBalance } from '../../hooks/useBalance';
import { useAmountProblem } from '../../hooks/useAmountProblem';
import { useUnitFee } from '../../hooks/useNamesApi';
import { usePhoneLayout } from '../../hooks/usePhoneLayout';
import { roundQort } from '../../utils/auctionRules';
import { formatDateTime, formatQort, shortAddress } from '../../utils/format';
import { readTypedPrice } from '../../utils/hubPrice';
import { SendsLine } from '../names/DialogParts';
import { NameAvatar } from '../names/NameAvatar';
import { strikeNames } from '../../utils/strikeNames';
import { NameText } from '../names/NameText';

/** Prices up to here stay exact to 8 decimals in a number. */
export const MAX_GIFT_PRICE = 1_000_000;
const LOOKUP_DELAY_MS = 500;

type Lookup =
  | { kind: 'idle' | 'checking' | 'unknown' | 'error' | 'self' | 'no_key' }
  | { kind: 'found'; recipient: Recipient & { publicKey: string } };

export interface GiveNameDialogProps {
  /** The name to give; the dialog shows while it is set. */
  name: string | null;
  primaryName: string;
  onClose: () => void;
  onSent: (gift: Gift) => void;
}

/**
 * Gives a name: the giver picks the recipient and a price, Hub signs a sale
 * of the name at that price, and the sale is published for the recipient
 * (api/gifts.ts).
 */
export function GiveNameDialog({
  name,
  primaryName,
  onClose,
  onSent,
}: GiveNameDialogProps) {
  const { t } = useTranslation(['core']);
  const cap = { postProcess: 'capitalizeFirstChar' };
  const phone = usePhoneLayout();
  const { auth } = useGlobal();
  const balance = useBalance();
  const sellFee = useUnitFee('SELL_NAME');
  const publishFee = useUnitFee('ARBITRARY');
  const problemOf = useAmountProblem();
  const [to, setTo] = useState('');
  const [price, setPrice] = useState('');
  const [lookup, setLookup] = useState<Lookup>({ kind: 'idle' });
  const [busy, setBusy] = useState<'sign' | null>(null);
  const [error, setError] = useState('');
  const [sent, setSent] = useState<Gift | null>(null);
  const open = name !== null;

  useEffect(() => {
    if (!open) return;
    setTo('');
    setPrice('');
    setLookup({ kind: 'idle' });
    setBusy(null);
    setError('');
    setSent(null);
  }, [open, name]);

  useEffect(() => {
    const text = to.trim();
    if (!text) {
      setLookup({ kind: 'idle' });
      return;
    }
    setLookup({ kind: 'checking' });
    let cancelled = false;
    const timer = setTimeout(async () => {
      const result = await lookupRecipient(text);
      if (cancelled) return;
      if (result.kind !== 'found') {
        setLookup({ kind: result.kind });
      } else if (result.recipient.address === auth?.address) {
        setLookup({ kind: 'self' });
      } else if (!result.recipient.publicKey) {
        setLookup({ kind: 'no_key' });
      } else {
        setLookup({
          kind: 'found',
          recipient: {
            ...result.recipient,
            publicKey: result.recipient.publicKey,
          },
        });
      }
    }, LOOKUP_DELAY_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [to, auth?.address]);

  const typed = readTypedPrice(price);
  const tooHigh = typed.kind === 'amount' && typed.value > MAX_GIFT_PRICE;
  const amount = typed.kind === 'amount' && !tooHigh ? typed.value : null;
  const priceProblem = problemOf(
    tooHigh ? { kind: 'invalid' } : typed,
    t('core:gift.give.price_invalid', {
      max: formatQort(MAX_GIFT_PRICE),
      ...cap,
    })
  );
  const fees =
    sellFee !== null && publishFee !== null
      ? roundQort(sellFee + publishFee)
      : null;
  const short = typeof balance === 'number' && fees !== null && balance < fees;
  const ready =
    lookup.kind === 'found' &&
    amount !== null &&
    !short &&
    fees !== null &&
    !!auth?.address &&
    !!auth?.publicKey;

  const submit = async () => {
    if (
      !name ||
      amount === null ||
      lookup.kind !== 'found' ||
      !auth?.address ||
      !auth.publicKey
    )
      return;
    setBusy('sign');
    setError('');
    const result = await giveName({
      name,
      amount,
      giver: {
        address: auth.address,
        publicKey: auth.publicKey,
        primaryName,
      },
      recipient: lookup.recipient,
    });
    setBusy(null);
    if (result.kind === 'sent') {
      setSent(result.gift);
      onSent(result.gift);
      return;
    }
    const reason = result.message ? ` (${result.message})` : '';
    setError(
      result.step === 'publish'
        ? t('core:gift.give.publish_failed', { reason, ...cap })
        : t('core:gift.give.sign_failed', { reason, ...cap })
    );
  };

  const recipientLine = () => {
    switch (lookup.kind) {
      case 'checking':
        return (
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
            <CircularProgress size={14} aria-hidden />
            <span>{t('core:gift.give.looking', cap)}</span>
          </Stack>
        );
      case 'found':
        return (
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
            {lookup.recipient.name ? (
              <NameAvatar name={lookup.recipient.name} size={20} />
            ) : null}
            <span>
              {lookup.recipient.name ? (
                <>
                  <NameText name={lookup.recipient.name} />
                  {` · ${shortAddress(lookup.recipient.address)}`}
                </>
              ) : (
                lookup.recipient.address
              )}
            </span>
          </Stack>
        );
      case 'unknown':
        return t('core:gift.give.unknown', cap);
      case 'error':
        return t('core:gift.give.lookup_error', cap);
      case 'self':
        return t('core:gift.give.self', cap);
      case 'no_key':
        return t('core:gift.give.no_key', cap);
      default:
        return t('core:gift.give.to_hint', cap);
    }
  };
  const recipientError = ['unknown', 'error', 'self', 'no_key'].includes(
    lookup.kind
  );
  const recipientLabel =
    lookup.kind === 'found'
      ? (lookup.recipient.name ?? shortAddress(lookup.recipient.address))
      : '';

  return (
    <Dialog
      open={open}
      onClose={busy ? undefined : onClose}
      fullScreen={phone}
      fullWidth
      maxWidth="sm"
      aria-labelledby="give-name-title"
    >
      <DialogTitle sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
        {name ? <NameAvatar name={name} size={40} /> : null}
        {/* The dialog is named by the title's words, not the avatar's button. */}
        <span id="give-name-title">
          {strikeNames(
            t('core:gift.give.title', { name: name ?? '', ...cap }),
            [name]
          )}
        </span>
      </DialogTitle>
      <DialogContent>
        {sent ? (
          <Alert severity="success" role="status">
            {strikeNames(
              t('core:gift.give.sent', {
                name,
                recipient:
                  sent.pkg.transferee.name ??
                  shortAddress(sent.pkg.transferee.address),
                until: formatDateTime(sent.until),
                ...cap,
              }),
              [name, sent.pkg.transferee.name]
            )}
          </Alert>
        ) : (
          <Stack spacing={2}>
            <Typography variant="body2" color="text.secondary">
              {strikeNames(t('core:gift.give.intro', { name, ...cap }), [name])}
            </Typography>
            <TextField
              label={t('core:gift.give.to', cap)}
              value={to}
              onChange={(event) => setTo(event.target.value)}
              autoComplete="off"
              autoFocus
              fullWidth
              disabled={busy !== null}
              error={recipientError}
              helperText={recipientLine()}
              slotProps={{
                formHelperText: { component: 'div' } as object,
              }}
            />
            <TextField
              label={t('core:gift.give.price', cap)}
              value={price}
              onChange={(event) => setPrice(event.target.value)}
              autoComplete="off"
              fullWidth
              disabled={busy !== null}
              error={priceProblem !== null}
              helperText={priceProblem ?? t('core:gift.give.price_hint', cap)}
              slotProps={{
                htmlInput: { inputMode: 'decimal' },
                input: {
                  endAdornment: (
                    <InputAdornment position="end">QORT</InputAdornment>
                  ),
                },
              }}
            />
            <Alert severity="warning">
              {strikeNames(t('core:gift.give.open_sale', { name, ...cap }), [
                name,
              ])}
            </Alert>
            <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
              <Typography component="li" variant="body2">
                {strikeNames(
                  t('core:gift.give.step_pay', {
                    recipient: recipientLabel || '…',
                    ...cap,
                  }),
                  [recipientLabel]
                )}
              </Typography>
              <Typography component="li" variant="body2">
                {t('core:gift.give.step_until', cap)}
              </Typography>
              {name === primaryName ? (
                // The account's only name: beside another one, Core refuses
                // the signed sale.
                <Typography component="li" variant="body2">
                  {strikeNames(
                    t('core:gift.give.step_only', { name, ...cap }),
                    [name]
                  )}
                </Typography>
              ) : null}
              <Typography component="li" variant="body2">
                {t('core:gift.give.step_hub', {
                  primary: primaryName,
                  ...cap,
                })}
              </Typography>
              <Typography component="li" variant="body2">
                {t('core:gift.give.fees', {
                  publish: publishFee === null ? '…' : formatQort(publishFee),
                  sale: sellFee === null ? '…' : formatQort(sellFee),
                  ...cap,
                })}
              </Typography>
            </Box>
            {short ? (
              <Alert severity="warning">
                {t('core:gift.give.short', {
                  fees: formatQort(fees ?? 0),
                  ...cap,
                })}
              </Alert>
            ) : null}
            {error ? <Alert severity="error">{error}</Alert> : null}
          </Stack>
        )}
      </DialogContent>
      <DialogActions sx={{ flexWrap: 'wrap', rowGap: 1 }}>
        {sent ? (
          <Button variant="contained" onClick={onClose}>
            {t('core:actions.close', cap)}
          </Button>
        ) : (
          <>
            {amount !== null ? (
              <SendsLine id="give-name-sends">
                {t('core:amount.named', {
                  what: t('core:gift.give.price', cap),
                  price: formatQort(amount),
                })}
              </SendsLine>
            ) : null}
            <Button
              color="secondary"
              variant="contained"
              disabled={busy !== null}
              onClick={onClose}
            >
              {t('core:actions.cancel', cap)}
            </Button>
            <Button
              variant="contained"
              disabled={!ready || busy !== null}
              aria-describedby={amount !== null ? 'give-name-sends' : undefined}
              onClick={() => void submit()}
            >
              {busy
                ? t('core:gift.give.signing', cap)
                : t('core:gift.give.submit', cap)}
            </Button>
          </>
        )}
      </DialogActions>
    </Dialog>
  );
}
