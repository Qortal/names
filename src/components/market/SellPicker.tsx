import {
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  List,
  ListItem,
  ListItemAvatar,
  ListItemButton,
  ListItemText,
} from '@mui/material';
import { useTranslation } from 'react-i18next';
import type { Names } from '../../state/global/names';
import { NameAvatar } from '../names/NameAvatar';
import { NameText } from '../names/NameText';

interface SellPickerProps {
  /** Every name the account owns. */
  names: Names[];
  primaryName: string;
  /** The names already for sale. */
  forSale: ReadonlySet<string>;
  /** The names in one of the account's auctions. */
  inAuction: ReadonlySet<string>;
  isPending: (name: string) => boolean;
  onPick: (name: string) => void;
  onClose: () => void;
}

/**
 * "Sell a name" from Names for sale: one of the account's names, with the
 * same guards as My names (each name's own reason when it can't be sold).
 */
export function SellPicker({
  names,
  primaryName,
  forSale,
  inAuction,
  isPending,
  onPick,
  onClose,
}: SellPickerProps) {
  const { t } = useTranslation(['core']);
  const cap = { postProcess: 'capitalizeFirstChar' };

  // Core refuses SELL_NAME for the primary name while the account owns others.
  const reason = (name: string): string | null => {
    if (isPending(name)) return t('core:names.pending', cap);
    if (forSale.has(name)) return t('core:names.for_sale', cap);
    if (inAuction.has(name)) return t('core:names.in_auction', cap);
    if (name === primaryName && names.length > 1)
      return t('core:sell_name.responses.error1', cap);
    return null;
  };

  return (
    <Dialog
      open
      onClose={onClose}
      fullWidth
      maxWidth="xs"
      aria-labelledby="sell-picker-title"
    >
      <DialogTitle id="sell-picker-title">
        {t('core:market.sell_a_name', cap)}
      </DialogTitle>
      <DialogContent dividers>
        <DialogContentText sx={{ mb: 1 }}>
          {names.length > 0
            ? t('core:market.sell_pick', cap)
            : t('core:market.no_names', cap)}
        </DialogContentText>
        {names.length > 0 ? (
          <List dense disablePadding>
            {names.map(({ name }) => {
              const why = reason(name);
              return (
                <ListItem key={name} disablePadding>
                  <ListItemButton
                    disabled={why !== null}
                    onClick={() => onPick(name)}
                    sx={{ borderRadius: 1 }}
                  >
                    <ListItemAvatar sx={{ minWidth: 48 }}>
                      <NameAvatar name={name} size={32} viewable={false} />
                    </ListItemAvatar>
                    <ListItemText
                      primary={<NameText name={name} />}
                      secondary={why}
                      slotProps={{
                        primary: { sx: { overflowWrap: 'anywhere' } },
                      }}
                    />
                  </ListItemButton>
                </ListItem>
              );
            })}
          </List>
        ) : null}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>{t('core:actions.cancel', cap)}</Button>
      </DialogActions>
    </Dialog>
  );
}
