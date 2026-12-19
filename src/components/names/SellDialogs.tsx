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
import { useUnitFee } from '../../hooks/useNamesApi';
import { useNow } from '../../hooks/useNow';
import {
  auctionFromForm,
  defaultAuctionValues,
  type AuctionFormValues,
  type SaleChoice,
} from '../../utils/auctionForm';
import { MAX_AUCTION_DAYS, MAX_BID } from '../../utils/auctionRules';
import { formatQort } from '../../utils/format';
import { AuctionFields } from './AuctionFields';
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
  const now = useNow(60_000);
  const isOpen = modalFunctionsSellName?.isShow;
  const name = String(modalFunctionsSellName?.data ?? '');
  useEffect(() => {
    if (!isOpen) return;
    setHow('price');
    setPrice('');
    setAuction(defaultAuctionValues(Date.now()));
    setTried(false);
  }, [isOpen]);
  // Core amounts have 8 decimals, and a sale price must be above 0.
  const trimmed = price.trim();
  const isValid =
    /^\d+(\.\d{1,8})?$|^\.\d{1,8}$/.test(trimmed) && Number(trimmed) > 0;
  const built = how === 'auction' ? auctionFromForm(auction, now) : null;
  const problem = tried && built && 'problem' in built ? built.problem : null;

  const submit = () => {
    if (how === 'price') {
      if (isValid)
        modalFunctionsSellName.onOk({
          kind: 'price',
          price: Number(trimmed),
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
              onChange={(e) => setPrice(e.target.value.replace(',', '.'))}
              error={trimmed !== '' && !isValid}
              helperText={
                trimmed !== '' && !isValid
                  ? t('core:sell_name.price_invalid', cap)
                  : t('core:sell_name.price_hint', cap)
              }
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
      <DialogActions>
        <Button
          color="primary"
          variant="contained"
          disabled={how === 'price' && !isValid}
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
