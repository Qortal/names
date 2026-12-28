import {
  Alert,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  InputAdornment,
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
import {
  auctionFromForm,
  defaultAuctionValues,
  type AuctionFormValues,
  type SaleChoice,
} from '../../utils/auctionForm';
import { MAX_AUCTION_DAYS, MAX_BID } from '../../utils/auctionRules';
import { formatDateTime, formatQort, shortAddress } from '../../utils/format';
import { priceOf, readTypedPrice } from '../../utils/hubPrice';
import { amountOf } from '../../utils/typedAmount';
import { AuctionFields } from './AuctionFields';
import { SendsLine } from './DialogParts';
import { strikeNames } from '../../utils/strikeNames';

interface PrimarySellWarningProps {
  modalFunctions: ModalFunctions<{ name: string }>;
}

/** Selling the primary name: what it means for private groups, first. */
export const PrimarySellWarning = ({
  modalFunctions,
}: PrimarySellWarningProps) => {
  const { t } = useTranslation();
  return (
    <Dialog
      open={modalFunctions?.isShow}
      aria-labelledby="alert-dialog-title"
      aria-describedby="alert-dialog-description"
    >
      <DialogTitle id="alert-dialog-title">
        {t('core:warnings.warning', {
          postProcess: 'capitalizeFirstChar',
        })}
      </DialogTitle>
      <DialogContent>
        <DialogContentText id="alert-dialog-description">
          {t('core:warnings.primary_name_sell_caution', {
            postProcess: 'capitalizeFirstChar',
          })}
        </DialogContentText>
        <Spacer height="20px" />
        <DialogContentText id="alert-dialog-description2">
          {strikeNames(
            t('core:warnings.primary_name_sell', {
              name: modalFunctions?.data?.name,
            }),
            [modalFunctions?.data?.name]
          )}
        </DialogContentText>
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
  const offer = useOpenOffer(name, Boolean(isOpen) && how === 'auction');
  const offeredTo =
    offer?.pkg.transferee.name ??
    shortAddress(offer?.pkg.transferee.address ?? '');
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
  const built = how === 'auction' ? auctionFromForm(auction, now) : null;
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
        what: t(label),
        price: formatQort(amount),
        ...cap,
      })
    )
    .join(' · ');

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
        ) : offer ? (
          <Alert severity="info">
            {strikeNames(
              t('core:auction.form.offered', {
                name,
                recipient: offeredTo,
                until: formatDateTime(offer.until),
              }),
              [name, offeredTo]
            )}
          </Alert>
        ) : (
          <AuctionFields
            name={name}
            value={auction}
            onChange={setAuction}
            now={now}
          />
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
        {sends && !offer ? (
          <SendsLine id="sell-name-sends">{sends}</SendsLine>
        ) : null}
        <Button
          color="primary"
          variant="contained"
          disabled={how === 'price' ? !isValid : offer !== null}
          aria-describedby={sends ? 'sell-name-sends' : undefined}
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
