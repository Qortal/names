import {
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Tooltip,
} from '@mui/material';
import { useGlobal, useQortBalance } from 'qapp-core';
import { useMemo, useState, type ReactElement } from 'react';
import { useAtom } from 'jotai';
import {
  forSaleAtom,
  pendingTxsAtom,
  primaryNameAtom,
} from '../state/global/names';
import { Availability } from '../interfaces';
import { useNameAction } from '../hooks/useNameAction';
import { useNameAvailability } from '../hooks/useNameAvailability';
import { useUnitFee } from '../hooks/useNamesApi';
import { NameField } from './names/NameField';
import { CostSummary } from './names/CostSummary';
import { useTranslation } from 'react-i18next';

interface RegisterNameProps {
  /**
   * Draws the button that opens the dialog; the outlined New name button
   * when left out.
   */
  renderButton?: (props: {
    onClick: () => void;
    disabled: boolean;
  }) => ReactElement;
  /** The button is only an icon: its name shows as a tooltip. */
  iconOnly?: boolean;
}

/** New name: the button and the dialog that registers a name. */
const RegisterName = ({
  renderButton,
  iconOnly = false,
}: RegisterNameProps) => {
  const { t } = useTranslation(['core']);

  const [isOpen, setIsOpen] = useState(false);
  const { value: balance } = useQortBalance();
  const [namesForSale] = useAtom(forSaleAtom);
  const [primaryName] = useAtom(primaryNameAtom);
  const [pendingTxs] = useAtom(pendingTxsAtom);
  const address = useGlobal().auth.address;
  const [nameValue, setNameValue] = useState('');
  const nameCheck = useNameAvailability(nameValue);
  const send = useNameAction();

  const [isLoadingRegisterName, setIsLoadingRegisterName] = useState(false);
  const nameFee = useUnitFee('REGISTER_NAME');
  const isPrimaryNameForSale = useMemo(() => {
    if (!primaryName) return false;
    const findPendingNameSellTx = pendingTxs?.['SELL_NAME'];
    let isOnSale = false;
    if (findPendingNameSellTx) {
      Object.values(findPendingNameSellTx).forEach((value) => {
        if (value?.name === primaryName) {
          isOnSale = true;
          return;
        }
      });
    }
    if (isOnSale) return true;
    const findNameIndex = namesForSale?.findIndex(
      (item) => item?.name === primaryName
    );
    if (findNameIndex === -1) return false;
    return true;
  }, [namesForSale, primaryName, pendingTxs]);
  const registerNameFunc = async () => {
    if (!address) return;
    // Enter submits without leaving the field, so trim here as blur does.
    const name = nameValue.trim();
    setIsLoadingRegisterName(true);
    const sent = await send({ action: 'REGISTER_NAME', name });
    setIsLoadingRegisterName(false);
    if (sent) close();
  };

  const cap = { postProcess: 'capitalizeFirstChar' };
  const cannotRegister = Boolean(
    !nameValue.trim() ||
      isLoadingRegisterName ||
      nameCheck.status !== Availability.AVAILABLE ||
      !balance ||
      (balance && nameFee && +balance < +nameFee)
  );
  const close = () => {
    setIsOpen(false);
    setNameValue('');
  };

  const open = () => setIsOpen(true);
  const newNameButton = renderButton ? (
    renderButton({ onClick: open, disabled: isPrimaryNameForSale })
  ) : (
    <Button
      disabled={isPrimaryNameForSale}
      onClick={open}
      variant="outlined"
      sx={{
        flexShrink: 0,
      }}
    >
      {t('core:actions.new_name', cap)}
    </Button>
  );

  return (
    <>
      {isPrimaryNameForSale ? (
        // Core refuses REGISTER_NAME while the primary name is for sale.
        <Tooltip title={t('core:new_name.primary_for_sale', cap)} arrow>
          <Box component="span" sx={{ display: 'inline-flex', flexShrink: 0 }}>
            {newNameButton}
          </Box>
        </Tooltip>
      ) : iconOnly ? (
        <Tooltip title={t('core:actions.new_name', cap)}>
          {newNameButton}
        </Tooltip>
      ) : (
        newNameButton
      )}
      <Dialog
        open={isOpen}
        onClose={isLoadingRegisterName ? undefined : close}
        fullWidth
        maxWidth="xs"
        aria-labelledby="register-name-title"
      >
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            if (!cannotRegister) registerNameFunc();
          }}
        >
          <DialogTitle id="register-name-title">
            {t('core:actions.register_name', cap)}
          </DialogTitle>
          <DialogContent
            sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}
          >
            <Box sx={{ pt: 1 }}>
              <NameField
                value={nameValue}
                // Keeps from starting with white space
                onChange={(value) => setNameValue(value.trimStart())}
                // Trims trailing white space when focus leaves the field
                onBlur={(value) => setNameValue(value.trim())}
                check={nameCheck}
                scope="new_name"
                label={t('core:new_name.choose_name', cap)}
                autoFocus
              />
            </Box>
            <CostSummary fee={nameFee} balance={balance} />
          </DialogContent>
          <DialogActions>
            <Button disabled={isLoadingRegisterName} onClick={close}>
              {t('core:actions.close', cap)}
            </Button>
            <Button type="submit" variant="contained" disabled={cannotRegister}>
              {t('core:actions.register_name', cap)}
            </Button>
          </DialogActions>
        </form>
      </Dialog>
    </>
  );
};

export default RegisterName;
