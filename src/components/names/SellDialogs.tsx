import {
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  InputAdornment,
  TextField,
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
import { formatQort } from '../../utils/format';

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
          {t('core:warnings.primary_name_sell', {
            name: modalFunctions?.data?.name,
          })}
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

export const SellNameModal = ({
  modalFunctionsSellName,
}: SellNameModalProps) => {
  const { t } = useTranslation();
  const [price, setPrice] = useState('');
  const sellFee = useUnitFee('SELL_NAME');
  const isOpen = modalFunctionsSellName?.isShow;
  useEffect(() => {
    if (isOpen) setPrice('');
  }, [isOpen]);
  // Core amounts have 8 decimals, and a sale price must be above 0.
  const trimmed = price.trim();
  const isValid =
    /^\d+(\.\d{1,8})?$|^\.\d{1,8}$/.test(trimmed) && Number(trimmed) > 0;

  return (
    <Dialog
      open={modalFunctionsSellName?.isShow}
      aria-labelledby="alert-dialog-title"
      aria-describedby="alert-dialog-description"
    >
      <DialogTitle id="alert-dialog-title">
        {t('core:sell_name.title', {
          postProcess: 'capitalizeFirstChar',
        })}
      </DialogTitle>
      <DialogContent>
        <DialogContentText id="alert-dialog-description">
          {t('core:sell_name.choose_price', {
            postProcess: 'capitalizeFirstChar',
          })}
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
              ? t('core:sell_name.price_invalid', {
                  postProcess: 'capitalizeFirstChar',
                })
              : t('core:sell_name.price_hint', {
                  postProcess: 'capitalizeFirstChar',
                })
          }
          placeholder={t('core:sell_name.choose_price', {
            postProcess: 'capitalizeFirstChar',
          })}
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
          <Typography variant="body2" color="text.secondary" sx={{ mt: 1.5 }}>
            {t('core:sell_name.fee', {
              fee: formatQort(sellFee),
              postProcess: 'capitalizeFirstChar',
            })}
          </Typography>
        ) : null}
      </DialogContent>
      <DialogActions>
        <Button
          color="primary"
          variant="contained"
          disabled={!isValid}
          onClick={() => modalFunctionsSellName.onOk(Number(trimmed))}
          autoFocus
        >
          {t('core:actions.continue', {
            postProcess: 'capitalizeFirstChar',
          })}
        </Button>
        <Button
          color="secondary"
          variant="contained"
          onClick={modalFunctionsSellName.onCancel}
        >
          {t('core:actions.cancel', {
            postProcess: 'capitalizeFirstChar',
          })}
        </Button>
      </DialogActions>
    </Dialog>
  );
};
