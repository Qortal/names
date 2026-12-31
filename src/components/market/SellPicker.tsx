import {
  Box,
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
  InputAdornment,
  TextField,
} from '@mui/material';
import SearchIcon from '@mui/icons-material/Search';
import { useAtomValue } from 'jotai';
import { useRef, useState, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { usePhoneLayout } from '../../hooks/usePhoneLayout';
import { comingNamesAtom, type Names } from '../../state/global/names';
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

/** From this many names the picker has a search. */
const SEARCH_FROM = 21;

/**
 * "Sell a name" from Names for sale: one of the account's names, with the
 * same guards as My names (each name's own reason when it can't be sold).
 * Over 20 names, a search finds one: Enter picks the first match that can
 * be sold, and the arrow keys move between the search and the names.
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
  const phone = usePhoneLayout();
  const [query, setQuery] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const searchable = names.length >= SEARCH_FROM;

  // Core refuses SELL_NAME for the primary name while the account owns others,
  // the ones on their way included once a block has them.
  const hasOthers = names.length + useAtomValue(comingNamesAtom) > 1;
  const reason = (name: string): string | null => {
    if (isPending(name)) return t('core:names.pending', cap);
    if (forSale.has(name)) return t('core:names.for_sale', cap);
    if (inAuction.has(name)) return t('core:names.in_auction', cap);
    if (name === primaryName && hasOthers)
      return t('core:sell_name.responses.error1', cap);
    return null;
  };

  const needle = searchable ? query.trim().toLowerCase() : '';
  const shown = needle
    ? names.filter(({ name }) => name.toLowerCase().includes(needle))
    : names;
  // What Enter picks: the first match that can be sold, marked in the list.
  const firstPick = needle
    ? shown.find(({ name }) => reason(name) === null)?.name
    : undefined;

  const items = () =>
    Array.from(
      listRef.current?.querySelectorAll<HTMLElement>(
        '[role="button"]:not([aria-disabled="true"])'
      ) ?? []
    );
  const onSearchKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter' && firstPick) {
      event.preventDefault();
      onPick(firstPick);
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      items()[0]?.focus();
    }
  };
  const onListKey = (event: KeyboardEvent<HTMLUListElement>) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    const list = items();
    const at = list.indexOf(document.activeElement as HTMLElement);
    if (event.key === 'ArrowDown')
      list[Math.min(at + 1, list.length - 1)]?.focus();
    else if (at > 0) list[at - 1].focus();
    else searchRef.current?.focus();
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
      {searchable ? (
        // Above the list, so it stays in view while the names scroll.
        <Box sx={{ px: 3, pb: 2 }}>
          <TextField
            inputRef={searchRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={onSearchKey}
            placeholder={t('core:search.my_names', cap)}
            // Not on a phone, where the keyboard would cover the list.
            autoFocus={!phone}
            size="small"
            type="search"
            autoComplete="off"
            fullWidth
            slotProps={{
              htmlInput: {
                'aria-label': t('core:search.my_names', cap),
                spellCheck: false,
                enterKeyHint: 'go',
              },
              input: {
                startAdornment: (
                  <InputAdornment position="start">
                    <SearchIcon fontSize="small" />
                  </InputAdornment>
                ),
              },
            }}
          />
        </Box>
      ) : null}
      <DialogContent dividers>
        <DialogContentText sx={{ mb: 1 }}>
          {names.length > 0
            ? t('core:market.sell_pick', cap)
            : t('core:market.no_names', cap)}
        </DialogContentText>
        {needle && shown.length === 0 ? (
          <DialogContentText>
            {t('core:names.empty_filter', { filter: query.trim(), ...cap })}
          </DialogContentText>
        ) : null}
        {shown.length > 0 ? (
          <List dense disablePadding ref={listRef} onKeyDown={onListKey}>
            {shown.map(({ name }) => {
              const why = reason(name);
              return (
                <ListItem key={name} disablePadding>
                  <ListItemButton
                    disabled={why !== null}
                    selected={name === firstPick}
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
