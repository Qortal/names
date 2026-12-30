import { useMemo, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  Typography,
} from '@mui/material';
import { styled } from '@mui/material/styles';
import type { SvgIconComponent } from '@mui/icons-material';
import AppRegistrationRoundedIcon from '@mui/icons-material/AppRegistrationRounded';
import CardGiftcardRoundedIcon from '@mui/icons-material/CardGiftcardRounded';
import DriveFileRenameOutlineRoundedIcon from '@mui/icons-material/DriveFileRenameOutlineRounded';
import EditRoundedIcon from '@mui/icons-material/EditRounded';
import PaidRoundedIcon from '@mui/icons-material/PaidRounded';
import RemoveShoppingCartRoundedIcon from '@mui/icons-material/RemoveShoppingCartRounded';
import SellRoundedIcon from '@mui/icons-material/SellRounded';
import ShoppingCartRoundedIcon from '@mui/icons-material/ShoppingCartRounded';
import { useAtomValue } from 'jotai';
import { useGlobal } from 'qapp-core';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
  HISTORY_FILTERS,
  type HistoryFilter,
  type NameEvent,
  type NameEventKind,
} from '../api/history';
import { giftStateKey } from '../components/gifts/giftState';
import { EmptyState } from '../components/names/ListStates';
import { SignInButton } from '../components/SignInButton';
import { PageBody } from '../components/layout/PageBody';
import { PageHeader } from '../components/layout/PageHeader';
import { NameAvatar } from '../components/names/NameAvatar';
import { useGifts, type GiftView } from '../hooks/useGifts';
import { historyEntries, useNameHistory } from '../hooks/useNameHistory';
import { useSellerName } from '../hooks/useSellerName';
import { primaryNameAtom } from '../state/global/names';
import { formatDateTime, formatQort, shortAddress } from '../utils/format';
import { fromAtomic } from '../utils/sellNameTx';
import { strikeNames } from '../utils/strikeNames';

const ICONS: Record<NameEventKind | 'gift', SvgIconComponent> = {
  registered: AppRegistrationRoundedIcon,
  renamed: DriveFileRenameOutlineRoundedIcon,
  updated: EditRoundedIcon,
  listed: SellRoundedIcon,
  unlisted: RemoveShoppingCartRoundedIcon,
  sold: PaidRoundedIcon,
  bought: ShoppingCartRoundedIcon,
  gift: CardGiftcardRoundedIcon,
};

const List = styled('ul')(({ theme }) => ({
  listStyle: 'none',
  margin: 0,
  padding: 0,
  backgroundColor: theme.palette.background.paper,
  border: `1px solid ${theme.palette.divider}`,
  borderRadius: theme.shape.borderRadius,
  overflow: 'hidden',
}));

const Line = styled('li')(({ theme }) => ({
  display: 'flex',
  alignItems: 'center',
  gap: theme.spacing(1.5),
  minHeight: 60,
  padding: theme.spacing(1.25, 2),
  '& + &': { borderTop: `1px solid ${theme.palette.divider}` },
  [theme.breakpoints.down('sm')]: { padding: theme.spacing(1.25, 1.5) },
}));

/**
 * The other party by their primary name, else as given, else their address.
 * Never by `name` itself, the name that went from one to the other.
 */
function useParty(
  name: string,
  address: string | undefined,
  given?: string | null
) {
  const known = useSellerName(address ?? '', name);
  return known ?? given ?? (address ? shortAddress(address) : '');
}

function HistoryLine({
  avatar,
  icon: Icon,
  title,
  details,
}: {
  avatar: string;
  icon: SvgIconComponent;
  title: ReactNode;
  details: string;
}) {
  return (
    <Line>
      <NameAvatar name={avatar} size={36} />
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography
          variant="body2"
          sx={{ fontWeight: 600, overflowWrap: 'anywhere' }}
        >
          {title}
        </Typography>
        <Typography variant="body2" color="text.secondary">
          {details}
        </Typography>
      </Box>
      <Icon
        aria-hidden
        sx={{ flexShrink: 0, fontSize: 20, color: 'text.secondary' }}
      />
    </Line>
  );
}

function EventLine({ event }: { event: NameEvent }) {
  const { t } = useTranslation(['core']);
  const party = useParty(event.name, event.party || undefined);
  const title = t(`core:history.${event.kind}`, {
    name: event.name,
    newName: event.newName,
    party,
    postProcess: 'capitalizeFirstChar',
  });
  // The date first, on every line, so the dates line up.
  const details = [
    formatDateTime(event.timestamp),
    event.price !== undefined ? `${formatQort(event.price)} QORT` : '',
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <HistoryLine
      avatar={event.newName ?? event.name}
      icon={ICONS[event.kind]}
      title={strikeNames(title, [event.name, event.newName, party])}
      details={details}
    />
  );
}

function GiftHistoryLine({
  view,
  incoming,
}: {
  view: GiftView;
  incoming: boolean;
}) {
  const { t } = useTranslation(['core']);
  const cap = { postProcess: 'capitalizeFirstChar' };
  const { gift } = view;
  const other = incoming ? gift.pkg.transferor : gift.pkg.transferee;
  const name = gift.pkg.transferName;
  const party = useParty(name, other.address, incoming ? null : other.name);
  const title = t(`core:history.gift_${incoming ? 'in' : 'out'}`, {
    name,
    party,
    ...cap,
  });
  const state = t(
    `core:gift.${incoming ? 'in' : 'out'}.${giftStateKey(view)}`,
    {
      price: formatQort(fromAtomic(gift.tx.amount)),
      until: formatDateTime(gift.until),
      ...cap,
    }
  );
  return (
    <HistoryLine
      avatar={name}
      icon={ICONS.gift}
      title={strikeNames(title, [name, party])}
      details={`${formatDateTime(gift.tx.timestamp)} · ${state}`}
    />
  );
}

/**
 * What the account did with names: registered, renamed, put on sale, sold,
 * bought, given and received.
 */
export const History = () => {
  const { t } = useTranslation(['core']);
  const cap = { postProcess: 'capitalizeFirstChar' };
  const { auth } = useGlobal();
  const address = auth?.address ?? null;
  const primaryName = useAtomValue(primaryNameAtom);
  const [filter, setFilter] = useState<HistoryFilter>('all');
  const gifts = useGifts(address);
  const chain = useNameHistory(address, filter);

  const entries = useMemo(() => {
    if (!address) return [];
    return historyEntries({
      filter,
      events: chain.events,
      more: chain.more,
      // Those that still need something too: My names shows only those.
      gifts: {
        incoming: [...gifts.incoming, ...gifts.past.incoming],
        outgoing: [...gifts.outgoing, ...gifts.past.outgoing],
      },
      address,
    });
  }, [
    address,
    filter,
    chain.events,
    chain.more,
    gifts.incoming,
    gifts.outgoing,
    gifts.past,
  ]);

  const loadingChain = chain.status === 'loading' || chain.status === 'idle';
  const withGifts = filter === 'all' || filter === 'gifts';
  // Only the first read: later ones keep the gifts 'ready' while they run.
  const loadingGifts =
    withGifts && (gifts.status === 'loading' || gifts.status === 'idle');
  const failed =
    chain.status === 'error' || (withGifts && gifts.status === 'error');
  const retry = () => {
    if (chain.status === 'error') chain.loadMore();
    if (withGifts && gifts.status === 'error') void gifts.reload();
  };
  // Nothing is shown until both are in, so lines don't jump about.
  const firstLoad =
    (filter !== 'gifts' && loadingChain && chain.events.length === 0) ||
    loadingGifts;

  let body: ReactNode;
  if (!address) {
    body = (
      <EmptyState
        title={t('core:settings.not_signed_in', cap)}
        action={<SignInButton />}
      />
    );
  } else if (firstLoad) {
    body = (
      <Box sx={{ display: 'flex', justifyContent: 'center', p: 4 }}>
        <CircularProgress
          size={28}
          aria-label={t('core:history.loading', cap)}
        />
      </Box>
    );
  } else {
    body = (
      <>
        {entries.length > 0 ? (
          <List aria-label={t('core:history.title', cap)}>
            {entries.map((entry) =>
              entry.type === 'event' ? (
                <EventLine key={entry.key} event={entry.event} />
              ) : (
                <GiftHistoryLine
                  key={entry.key}
                  view={entry.view}
                  incoming={entry.incoming}
                />
              )
            )}
          </List>
        ) : !failed ? (
          <Box sx={{ textAlign: 'center', py: 5, px: 2 }}>
            <Typography sx={{ fontWeight: 700 }}>
              {t('core:history.empty_title', cap)}
            </Typography>
            <Typography variant="body2" color="text.secondary">
              {t(
                filter === 'all'
                  ? 'core:history.empty'
                  : 'core:history.empty_filter',
                cap
              )}
            </Typography>
          </Box>
        ) : null}
        {failed ? (
          <Alert
            severity="error"
            action={
              <Button color="inherit" size="small" onClick={retry}>
                {t('core:actions.retry', cap)}
              </Button>
            }
          >
            {t('core:history.error', cap)}
          </Alert>
        ) : chain.status === 'loading' ? (
          <Box sx={{ display: 'flex', justifyContent: 'center', p: 1.5 }}>
            <CircularProgress
              size={24}
              aria-label={t('core:history.loading', cap)}
            />
          </Box>
        ) : chain.more ? (
          <Button
            variant="outlined"
            onClick={chain.loadMore}
            sx={{ alignSelf: 'center' }}
          >
            {t('core:history.more', cap)}
          </Button>
        ) : null}
      </>
    );
  }

  return (
    <>
      <PageHeader
        title={t('core:history.title', cap)}
        subtitle={
          primaryName ? strikeNames(primaryName, [primaryName]) : undefined
        }
      />
      <PageBody $maxWidth={720}>
        {address ? (
          <Box
            role="group"
            aria-label={t('core:history.filter.label', cap)}
            sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}
          >
            {HISTORY_FILTERS.map((value) => (
              <Chip
                key={value}
                label={t(`core:history.filter.${value}`, cap)}
                color={filter === value ? 'primary' : 'default'}
                variant={filter === value ? 'filled' : 'outlined'}
                onClick={() => setFilter(value)}
                aria-pressed={filter === value}
              />
            ))}
          </Box>
        ) : null}
        {body}
      </PageBody>
    </>
  );
};

export default History;
