import {
  Box,
  IconButton,
  ListItemIcon,
  Menu,
  MenuItem,
  TextField,
  Tooltip,
} from '@mui/material';
import CheckRoundedIcon from '@mui/icons-material/CheckRounded';
import SortRoundedIcon from '@mui/icons-material/SortRounded';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { usePhoneLayout } from '../../hooks/usePhoneLayout';
import { MY_NAMES_SORTS, type MyNamesSort } from '../../utils/myNamesSort';
import { PageSearch } from '../layout/PageSearch';

interface NamesToolbarProps {
  search: string;
  onSearch: (value: string) => void;
  sort: MyNamesSort;
  onSort: (sort: MyNamesSort) => void;
  /** Search and sort only help once there are names besides the primary one. */
  tools: boolean;
  /** The New name button. */
  action: ReactNode;
  /** Told when the search gains or loses the focus. */
  onSearchFocus?: (focused: boolean) => void;
}

/**
 * The row under the primary name: a search over the other names, their
 * order and New name. On a phone it stays one row, the order behind an icon.
 */
export function NamesToolbar({
  search,
  onSearch,
  sort,
  onSort,
  tools,
  action,
  onSearchFocus,
}: NamesToolbarProps) {
  const { t } = useTranslation(['core']);
  const cap = { postProcess: 'capitalizeFirstChar' };
  const phone = usePhoneLayout();
  const [menu, setMenu] = useState<HTMLElement | null>(null);
  const label = (value: MyNamesSort) => t(`core:names.sort.${value}`, cap);
  const sortBy = t('core:names.sort_by', cap);

  let order: ReactNode = null;
  if (tools && phone) {
    const current = `${sortBy}: ${label(sort)}`;
    order = (
      <>
        <Tooltip title={current}>
          <IconButton
            aria-label={current}
            aria-haspopup="menu"
            aria-expanded={menu ? true : undefined}
            onClick={(event) => setMenu(event.currentTarget)}
            sx={{
              flexShrink: 0,
              width: 40,
              height: 40,
              border: 1,
              borderColor: 'divider',
              borderRadius: 1,
            }}
          >
            <SortRoundedIcon />
          </IconButton>
        </Tooltip>
        <Menu
          anchorEl={menu}
          open={Boolean(menu)}
          onClose={() => setMenu(null)}
          slotProps={{ list: { 'aria-label': sortBy } }}
        >
          {MY_NAMES_SORTS.map((value) => (
            <MenuItem
              key={value}
              role="menuitemradio"
              aria-checked={value === sort}
              selected={value === sort}
              onClick={() => {
                onSort(value);
                setMenu(null);
              }}
              sx={{ minHeight: 44 }}
            >
              <ListItemIcon>
                {value === sort ? <CheckRoundedIcon fontSize="small" /> : null}
              </ListItemIcon>
              {label(value)}
            </MenuItem>
          ))}
        </Menu>
      </>
    );
  } else if (tools) {
    order = (
      <TextField
        select
        size="small"
        label={sortBy}
        value={sort}
        onChange={(event) => onSort(event.target.value as MyNamesSort)}
        sx={{ flexShrink: 0, width: 240 }}
      >
        {MY_NAMES_SORTS.map((value) => (
          <MenuItem key={value} value={value}>
            {label(value)}
          </MenuItem>
        ))}
      </TextField>
    );
  }

  return (
    <Box
      sx={{
        display: 'flex',
        alignItems: 'center',
        gap: 1,
        flexShrink: 0,
        px: { xs: 1.5, sm: 2 },
        py: 1,
        borderBottom: 1,
        borderColor: 'divider',
      }}
    >
      <Box
        sx={{ flex: 1, minWidth: 0 }}
        onFocus={() => onSearchFocus?.(true)}
        onBlur={() => onSearchFocus?.(false)}
      >
        {tools ? (
          <PageSearch
            label={t('core:search.my_names', cap)}
            placeholder={phone ? t('core:search.short', cap) : undefined}
            value={search}
            onChange={onSearch}
          />
        ) : null}
      </Box>
      {order}
      <Box sx={{ flexShrink: 0, display: 'flex' }}>{action}</Box>
    </Box>
  );
}
