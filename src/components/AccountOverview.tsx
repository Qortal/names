import { Avatar, Box, Button, Chip, Typography } from '@mui/material';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import ExpandLessIcon from '@mui/icons-material/ExpandLess';
import { styled } from '@mui/material/styles';
import PersonIcon from '@mui/icons-material/Person';
import { useAtomValue } from 'jotai';
import { useGlobal, useQortBalance } from 'qapp-core';
import type { ReactNode } from 'react';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useUnitFee } from '../hooks/useNamesApi';
import { usePhoneLayout } from '../hooks/usePhoneLayout';
import {
  allSortedPendingTxsAtom,
  forSaleAtom,
  namesAtom,
  namesStatusAtom,
  primaryNameAtom,
} from '../state/global/names';
import { formatQort, shortAddress } from '../utils/format';
import { CopyAddressButton } from './names/CopyAddressButton';

const Card = styled('section')(({ theme }) => ({
  // The list below takes the remaining height; this card keeps its own.
  flexShrink: 0,
  backgroundColor: theme.palette.background.paper,
  border: `1px solid ${theme.palette.divider}`,
  borderRadius: theme.shape.borderRadius,
  overflow: 'hidden',
}));

const Part = styled('div')(({ theme }) => ({
  padding: theme.spacing(1.5, 2),
  '& + &': { borderTop: `1px solid ${theme.palette.divider}` },
}));

const Label = styled('dt')(({ theme }) => ({
  ...theme.typography.body2,
  color: theme.palette.text.secondary,
}));

const Value = styled('dd')(({ theme }) => ({
  margin: 0,
  fontWeight: 700,
  fontSize: 18,
  lineHeight: 1.3,
  fontVariantNumeric: 'tabular-nums',
  color: theme.palette.text.primary,
}));

/** At most `max` names, then how many more there are. */
function nameList(names: string[], more: (count: number) => string, max = 3) {
  if (names.length <= max) return names.join(' · ');
  return `${names.slice(0, max).join(' · ')} ${more(names.length - max)}`;
}

function Stat({
  label,
  value,
  names,
}: {
  label: string;
  value: ReactNode;
  names?: string;
}) {
  return (
    <Box sx={{ minWidth: 0 }}>
      <Label>{label}</Label>
      <Value>{value}</Value>
      {names ? (
        <Typography
          component="dd"
          variant="body2"
          color="text.secondary"
          noWrap
          title={names}
          sx={{ m: 0 }}
        >
          {names}
        </Typography>
      ) : null}
    </Box>
  );
}

/** The account at a glance: who, what it holds, and what each action costs. */
export function AccountOverview() {
  const { t } = useTranslation(['core']);
  const cap = { postProcess: 'capitalizeFirstChar' };
  const { auth } = useGlobal();
  const address = auth?.address ?? '';
  const { value: balance } = useQortBalance();
  const primaryName = useAtomValue(primaryNameAtom);
  const names = useAtomValue(namesAtom);
  const status = useAtomValue(namesStatusAtom);
  const forSale = useAtomValue(forSaleAtom);
  const pending = useAtomValue(allSortedPendingTxsAtom);
  const phone = usePhoneLayout();
  // Folded on a phone until opened, so the list keeps room on a small screen.
  const [costsChoice, setCostsChoice] = useState<boolean | null>(null);
  const costsOpen = costsChoice ?? !phone;

  const fees = {
    register: useUnitFee('REGISTER_NAME'),
    update: useUnitFee('UPDATE_NAME'),
    sell: useUnitFee('SELL_NAME'),
    cancel: useUnitFee('CANCEL_SELL_NAME'),
    buy: useUnitFee('BUY_NAME'),
    // An avatar is a QDN publish: one ARBITRARY transaction.
    avatar: useUnitFee('ARBITRARY'),
  };

  const ownedForSale = useMemo(() => {
    const listed = new Set(forSale.map((item) => item.name));
    return names.map((item) => item.name).filter((name) => listed.has(name));
  }, [names, forSale]);

  const pendingNames = useMemo(
    () => [...new Set(pending.map((tx) => tx.name))],
    [pending]
  );

  if (!address) return null;

  const loaded = status === 'ready';
  const more = (count: number) => t('core:overview.more', { count });
  const qort = (value: number | null | undefined) =>
    value === null || value === undefined ? '…' : formatQort(value);
  const costs: Array<[string, string]> = [
    [t('core:overview.cost_register', cap), qort(fees.register)],
    [t('core:overview.cost_update', cap), qort(fees.update)],
    [t('core:overview.cost_sell', cap), qort(fees.sell)],
    [t('core:overview.cost_cancel', cap), qort(fees.cancel)],
    [
      t('core:overview.cost_buy', cap),
      t('core:overview.cost_buy_value', { fee: qort(fees.buy), ...cap }),
    ],
    [t('core:overview.cost_avatar', cap), qort(fees.avatar)],
  ];

  return (
    <Card aria-label={t('core:overview.title', cap)}>
      <Part sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
        <Avatar
          sx={{ width: 48, height: 48 }}
          src={
            primaryName
              ? `/arbitrary/THUMBNAIL/${encodeURIComponent(primaryName)}/qortal_avatar`
              : undefined
          }
          alt=""
        >
          {(primaryName || address).charAt(0)}
        </Avatar>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Box
            sx={{
              display: 'flex',
              alignItems: 'center',
              gap: 0.75,
              flexWrap: 'wrap',
            }}
          >
            <Typography sx={{ fontWeight: 700 }} noWrap>
              {primaryName || t('core:settings.no_primary_name', cap)}
            </Typography>
            {primaryName ? (
              <Chip
                size="small"
                color="success"
                variant="outlined"
                icon={<PersonIcon />}
                label={t('core:names.primary', cap)}
                sx={(theme) => ({
                  color:
                    theme.palette.mode === 'dark'
                      ? theme.palette.success.light
                      : theme.palette.success.dark,
                  '& .MuiChip-icon': { color: 'inherit' },
                })}
              />
            ) : null}
          </Box>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.25 }}>
            <Typography
              variant="body2"
              color="text.secondary"
              sx={{ fontFamily: 'ui-monospace, monospace' }}
              noWrap
              title={address}
            >
              {shortAddress(address)}
            </Typography>
            <CopyAddressButton address={address} size="small" />
          </Box>
        </Box>
        <Box component="dl" sx={{ m: 0, textAlign: 'right', flexShrink: 0 }}>
          <Label>{t('core:costs.balance', cap)}</Label>
          <Value>
            {qort(balance)}{' '}
            <Box component="span" sx={{ fontSize: 14, fontWeight: 600 }}>
              QORT
            </Box>
          </Value>
        </Box>
      </Part>
      <Part>
        <Box
          component="dl"
          sx={{
            m: 0,
            display: 'grid',
            gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
            gap: 2,
          }}
        >
          <Stat
            label={t('core:overview.names', cap)}
            value={loaded ? names.length : '…'}
          />
          <Stat
            label={t('core:names.for_sale', cap)}
            value={loaded ? ownedForSale.length : '…'}
            names={nameList(ownedForSale, more)}
          />
          <Stat
            label={t('core:names.pending', cap)}
            value={pending.length}
            names={nameList(pendingNames, more)}
          />
        </Box>
      </Part>
      <Part>
        <Typography component="h3" variant="body2" sx={{ m: 0 }}>
          <Button
            size="small"
            color="inherit"
            aria-expanded={costsOpen}
            aria-controls="overview-costs"
            endIcon={costsOpen ? <ExpandLessIcon /> : <ExpandMoreIcon />}
            onClick={() => setCostsChoice(!costsOpen)}
            sx={{ ml: -1, fontWeight: 700 }}
          >
            {t('core:overview.costs', cap)}
          </Button>
        </Typography>
        <Box
          id="overview-costs"
          hidden={!costsOpen}
          component="dl"
          sx={{
            mt: 0.75,
            mb: 0,
            mx: 0,
            display: costsOpen ? 'grid' : 'none',
            gridTemplateColumns: {
              xs: 'repeat(2, minmax(0, 1fr))',
              sm: 'repeat(3, minmax(0, 1fr))',
            },
            columnGap: 2,
            rowGap: 0.75,
          }}
        >
          {costs.map(([label, value]) => (
            <Box key={label} sx={{ minWidth: 0 }}>
              <Label>{label}</Label>
              <Typography
                component="dd"
                variant="body2"
                sx={{ m: 0, fontWeight: 600 }}
              >
                {value} QORT
              </Typography>
            </Box>
          ))}
        </Box>
      </Part>
    </Card>
  );
}
