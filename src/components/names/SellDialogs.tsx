import {
  Alert,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  InputAdornment,
  Stack,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from '@mui/material';
import { Spacer } from 'qapp-core';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type {
  ModalFunctions,
  ModalFunctionsSellName,
} from '../../hooks/useModal';
import { useAmountProblem } from '../../hooks/useAmountProblem';
import { useUnitFee } from '../../hooks/useNamesApi';
import { useNow } from '../../hooks/useNow';
import { useOpenOffer } from '../../hooks/useOpenOffer';
import { usePhoneLayout } from '../../hooks/usePhoneLayout';
import {
  auctionFromForm,
  defaultAuctionValues,
  type AuctionFormValues,
  type SaleChoice,
} from '../../utils/auctionForm';
import { MAX_AUCTION_DAYS, MAX_BID } from '../../utils/auctionRules';
import { formatDateTime, formatQort, shortAddress } from '../../utils/format';
import { priceOf, readTypedPrice } from '../../utils/hubPrice';
import { TX_EXPIRY_MS } from '../../utils/sellNameTx';
import { amountOf } from '../../utils/typedAmount';
import { AuctionFields } from './AuctionFields';
import { DialogSection, SendsLine } from './DialogParts';
import { strikeNames } from '../../utils/strikeNames';

interface PrimaryNameWarningProps {
  modalFunctions: ModalFunctions<{ name: string }>;
  /** It is given away, not sold. */
  giving?: boolean;
}

/**
 * Selling or giving the primary name, which is then the account's only one:
 * first, what goes with it, what stays and what no longer opens (a password
 * opens an account, not a name), and what it means for private groups.
 */
export const PrimaryNameWarning = ({
  modalFunctions,
  giving = false,
}: PrimaryNameWarningProps) => {
  const { t } = useTranslation();
  const cap = { postProcess: 'capitalizeFirstChar' };
  const phone = usePhoneLayout();
  const name = modalFunctions?.data?.name;
  const text = giving
    ? 'core:warnings.primary_name_give'
    : 'core:warnings.primary_name_sell';
  return (
    <Dialog
      open={modalFunctions?.isShow}
      fullScreen={phone}
      aria-labelledby="alert-dialog-title"
      aria-describedby="alert-dialog-description"
    >
      <DialogTitle id="alert-dialog-title">
        {t('core:warnings.warning', cap)}
      </DialogTitle>
      {/* Nothing in it can be focused: this lets keys scroll it. */}
      <DialogContent tabIndex={0}>
        <Stack spacing={2.5}>
          <DialogContentText id="alert-dialog-description">
            {t(`${text}_caution`, cap)}
          </DialogContentText>
          <DialogContentText color="text.primary">
            {strikeNames(t(text, { name, ...cap }), [name])}
          </DialogContentText>
          {(['goes', 'stays', 'lost'] as const).map((part) => (
            <DialogSection
              key={part}
              id={`primary-name-${part}`}
              title={t(`core:warnings.${part}_title`, cap)}
            >
              <Typography variant="body2" color="text.secondary">
                {strikeNames(t(`core:warnings.${part}`, { name, ...cap }), [
                  name,
                ])}
              </Typography>
            </DialogSection>
          ))}
          <Alert severity="warning">
            {t(`${text}_groups`, cap)}
            <Typography variant="inherit" component="p" sx={{ mt: 1 }}>
              {t('core:warnings.only_admin', cap)}
            </Typography>
          </Alert>
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button
          color="warning"
          variant="contained"
          onClick={() => modalFunctions.onOk(undefined)}
          autoFocus
        >
          {t('core:actions.continue', {
            postProcess: 'capitalizeFirstChar',
          })}
        </Button>
        <Button variant="contained" onClick={modalFunctions.onCancel}>
          {t('core:actions.cancel', {
            postProcess: 'capitalizeFirstChar',
          })}
        </Button>
      </DialogActions>
    </Dialog>
  );
};

interface SellNameModalProps {
  modalFunctionsSellName: ModalFunctionsSellName;
}

/**
 * How to sell a name: at a price on chain (SELL_NAME), or by auction (a
 * listing published under the name, api/auctions.ts). Resolves with a
 * SaleChoice.
 */
export const SellNameModal = ({
  modalFunctionsSellName,
}: SellNameModalProps) => {
  const { t } = useTranslation();
  const cap = { postProcess: 'capitalizeFirstChar' };
  const [how, setHow] = useState<SaleChoice['kind']>('price');
  const [price, setPrice] = useState('');
  const [auction, setAuction] = useState<AuctionFormValues>(() =>
    defaultAuctionValues(Date.now())
  );
  // What's wrong with the auction shows once Start has been pressed.
  const [tried, setTried] = useState(false);
  const sellFee = useUnitFee('SELL_NAME');
  const problemOf = useAmountProblem();
  const now = useNow(60_000);
  const isOpen = modalFunctionsSellName?.isShow;
  const name = String(modalFunctionsSellName?.data ?? '');
  // Whoever a gift is offered to can take the name while people bid on it.
  const byAuction = how === 'auction';
  const { offer, again } = useOpenOffer(name, Boolean(isOpen) && byAuction);
  const gift = byAuction && offer.kind === 'offered' ? offer.gift : null;
  const offeredTo =
    gift?.pkg.transferee.name ??
    shortAddress(gift?.pkg.transferee.address ?? '');
  useEffect(() => {
    if (!isOpen) return;
    setHow('price');
    setPrice('');
    setAuction(defaultAuctionValues(Date.now()));
    setTried(false);
  }, [isOpen]);
  const typed = readTypedPrice(price);
  const priceProblem = problemOf(typed);
  const isValid = typed.kind === 'amount';
  const built = byAuction ? auctionFromForm(auction, now) : null;
  const problem = tried && built && 'problem' in built ? built.problem : null;

  // What the button sends, said beside it.
  const amounts: Array<[label: string, amount: number | null]> =
    how === 'price'
      ? [['core:market.price', priceOf(price)]]
      : [
          ['core:market.starting_bid', priceOf(auction.startingBid)],
          ['core:market.reserve', amountOf(auction.reserve)],
          ['core:auction.buy_now', priceOf(auction.buyNow)],
        ];
  const sends = amounts
    .filter(([, amount]) => amount !== null)
    .map(([label, amount]) =>
      t('core:amount.named', {
        what: t(label, cap),
        price: formatQort(amount),
      })
    )
    .join(' · ');
  const beside =
    byAuction && offer.kind === 'checking'
      ? t('core:auction.steps.checking', cap)
      : gift
        ? ''
        : sends;

  const submit = () => {
    if (how === 'price') {
      if (typed.kind === 'amount')
        modalFunctionsSellName.onOk({
          kind: 'price',
          price: typed.value,
        } satisfies SaleChoice);
      return;
    }
    // The terms as of now: the end must still be ahead when it's sent.
    const checked = auctionFromForm(auction, Date.now());
    setTried(true);
    if ('terms' in checked)
      modalFunctionsSellName.onOk({
        kind: 'auction',
        terms: checked.terms,
      } satisfies SaleChoice);
  };

  return (
    <Dialog
      open={modalFunctionsSellName?.isShow}
      fullWidth
      maxWidth="sm"
      aria-labelledby="sell-name-title"
    >
      <DialogTitle id="sell-name-title">
        {t('core:sell_name.title', cap)}
      </DialogTitle>
      <DialogContent>
        <Typography
          id="sell-name-how"
          variant="body2"
          color="text.secondary"
          sx={{ mb: 1 }}
        >
          {t('core:auction.form.how', cap)}
        </Typography>
        <ToggleButtonGroup
          exclusive
          value={how}
          onChange={(_, next: SaleChoice['kind'] | null) =>
            next && setHow(next)
          }
          aria-labelledby="sell-name-how"
          sx={{
            mb: 2.5,
            '& .MuiToggleButton-root': { px: 2.5, textTransform: 'none' },
          }}
        >
          <ToggleButton value="price">
            {t('core:auction.form.at_price', cap)}
          </ToggleButton>
          <ToggleButton value="auction">
            {t('core:auction.form.auction', cap)}
          </ToggleButton>
        </ToggleButtonGroup>
        {how === 'price' ? (
          <>
            <DialogContentText>
              {t('core:sell_name.choose_price', cap)}
            </DialogContentText>
            <Spacer height="20px" />
            <TextField
              autoComplete="off"
              autoFocus
              fullWidth
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              error={priceProblem !== null}
              helperText={priceProblem ?? t('core:sell_name.price_hint', cap)}
              placeholder={t('core:sell_name.choose_price', cap)}
              slotProps={{
                htmlInput: { inputMode: 'decimal' },
                input: {
                  endAdornment: (
                    <InputAdornment position="end">QORT</InputAdornment>
                  ),
                },
              }}
            />
            {sellFee !== null ? (
              <Typography
                variant="body2"
                color="text.secondary"
                sx={{ mt: 1.5 }}
              >
                {t('core:sell_name.fee', {
                  fee: formatQort(sellFee),
                  ...cap,
                })}
              </Typography>
            ) : null}
          </>
        ) : gift ? (
          <Alert severity="info">
            {strikeNames(
              t('core:auction.form.offered', {
                name,
                recipient: offeredTo,
                until: formatDateTime(gift.tx.timestamp + TX_EXPIRY_MS),
              }),
              [name, offeredTo]
            )}
          </Alert>
        ) : (
          <>
            {offer.kind === 'unknown' ? (
              <Alert
                severity="warning"
                sx={{ mb: 2 }}
                action={
                  <Button color="inherit" size="small" onClick={again}>
                    {t('core:actions.check_again', cap)}
                  </Button>
                }
              >
                {strikeNames(
                  t('core:auction.form.offer_unchecked', { name, ...cap }),
                  [name]
                )}
              </Alert>
            ) : null}
            <AuctionFields
              name={name}
              value={auction}
              onChange={setAuction}
              now={now}
            />
          </>
        )}
        {problem ? (
          <Alert severity="error" role="alert" sx={{ mt: 2 }}>
            {t(`core:auction.problem.${problem}`, {
              max: formatQort(MAX_BID),
              days: MAX_AUCTION_DAYS,
              ...cap,
            })}
          </Alert>
        ) : null}
      </DialogContent>
      <DialogActions sx={{ flexWrap: 'wrap', rowGap: 1 }}>
        {beside ? <SendsLine id="sell-name-sends">{beside}</SendsLine> : null}
        <Button
          color="primary"
          variant="contained"
          disabled={byAuction ? offer.kind !== 'none' : !isValid}
          aria-describedby={beside ? 'sell-name-sends' : undefined}
          onClick={submit}
        >
          {how === 'price'
            ? t('core:actions.continue', cap)
            : t('core:auction.form.start', cap)}
        </Button>
        <Button
          color="secondary"
          variant="contained"
          onClick={modalFunctionsSellName.onCancel}
        >
          {t('core:actions.cancel', cap)}
        </Button>
      </DialogActions>
    </Dialog>
  );
};
