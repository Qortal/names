import {
  Box,
  Button,
  Chip,
  InputAdornment,
  MenuItem,
  Skeleton,
  TextField,
  Typography,
} from '@mui/material';
import SearchIcon from '@mui/icons-material/Search';
import SellOutlinedIcon from '@mui/icons-material/SellOutlined';
import StorefrontOutlinedIcon from '@mui/icons-material/StorefrontOutlined';
import { useAtomValue } from 'jotai';
import { useGlobal } from 'qapp-core';
import {
  forwardRef,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentPropsWithRef,
  type ReactNode,
} from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import { VirtuosoGrid } from 'react-virtuoso';
import { PageBody } from '../components/layout/PageBody';
import { PageHeader } from '../components/layout/PageHeader';
import { SaleCard } from '../components/market/SaleCard';
import { SaleDialog } from '../components/market/SaleDialog';
import { SellPicker } from '../components/market/SellPicker';
import { EmptyState, ErrorState } from '../components/names/ListStates';
import { PendingTxsList } from '../components/PendingTxsList';
import { useMarket } from '../hooks/useMarket';
import { useNameData } from '../hooks/useNameData';
import { useNameSale } from '../hooks/useNameSale';
import { usePrimaryForSale } from '../hooks/usePrimaryForSale';
import { useNow } from '../hooks/useNow';
import {
  forSaleAtom,
  forSaleStatusAtom,
  isNamePendingTx,
  namesAtom,
  pendingTxsAtom,
  primaryNameAtom,
} from '../state/global/names';
import {
  filterAndSortMarket,
  MARKET_SORTS,
  type MarketItem,
  type MarketKind,
  type MarketSort,
} from '../utils/market';

const gridColumns = 'repeat(auto-fill, minmax(min(100%, 260px), 1fr))';

const GridList = forwardRef<HTMLDivElement, ComponentPropsWithRef<'div'>>(
  ({ style, children, ...props }, ref) => (
    <div
      ref={ref}
      {...props}
      role="list"
      style={{
        display: 'grid',
        gridTemplateColumns: gridColumns,
        gap: 16,
        paddingBottom: 16,
        ...style,
      }}
    >
      {children}
    </div>
  )
);
GridList.displayName = 'GridList';

const GridItem = ({ children, ...props }: ComponentPropsWithRef<'div'>) => (
  <div {...props} role="listitem" style={{ minWidth: 0 }}>
    {children}
  </div>
);

const KINDS: MarketKind[] = ['all', 'price', 'auction'];

export const Market = () => {
  const { t } = useTranslation(['core']);
  const cap = { postProcess: 'capitalizeFirstChar' };
  const { auth } = useGlobal();
  const address = auth?.address ?? '';
  const names = useAtomValue(namesAtom);
  const namesForSale = useAtomValue(forSaleAtom);
  const pendingTxs = useAtomValue(pendingTxsAtom);
  const primaryName = useAtomValue(primaryNameAtom);
  const status = useAtomValue(forSaleStatusAtom);
  // Missing only outside Layout's outlet (tests); then retrying does nothing.
  const nameData = useNameData() as ReturnType<typeof useNameData> | undefined;
  const market = useMarket();
  const sale = useNameSale();
  const now = useNow(30_000, market.auctions > 0, market.items);

  // A link such as /market?name=Alice (from a name's preview) opens the
  // market filtered to that name, and opens the name once it is listed.
  const [searchParams] = useSearchParams();
  const linkedName = searchParams.get('name') ?? '';
  const [text, setText] = useState(linkedName);
  const [kind, setKind] = useState<MarketKind>('all');
  const [sort, setSort] = useState<MarketSort>('newest');
  const [openItem, setOpenItem] = useState<MarketItem | null>(null);
  const [picking, setPicking] = useState(false);
  const linkOpened = useRef(false);
  const query = useDeferredValue(text);

  useEffect(() => {
    if (linkOpened.current || !linkedName) return;
    const linked = market.items.find((item) => item.name === linkedName);
    if (linked) {
      linkOpened.current = true;
      setOpenItem(linked);
    }
  }, [linkedName, market.items]);

  const myNames = useMemo(
    () => new Set(names.map((item) => item.name)),
    [names]
  );
  const forSaleNames = useMemo(
    () => new Set(namesForSale.map((item) => item.name)),
    [namesForSale]
  );
  const isMine = (item: MarketItem) =>
    myNames.has(item.name) || (address !== '' && item.owner === address);
  // The account's own auctions: those names can't be sold or listed meanwhile.
  const auctioned = useMemo(
    () =>
      new Set(
        market.items
          .filter((item) => item.auction && item.owner === address)
          .map((item) => item.name)
      ),
    [market.items, address]
  );

  const listed = useMemo(
    () => filterAndSortMarket(market.items, { text: query, kind, sort }),
    [market.items, query, kind, sort]
  );

  // Core refuses BUY_NAME while the buyer's primary name is for sale.
  const isPrimaryNameForSale = usePrimaryForSale();

  const buying = useMemo(
    () =>
      new Set(
        Object.values(pendingTxs?.['BUY_NAME'] ?? {}).map((tx) => tx.name)
      ),
    [pendingTxs]
  );

  const filtered = query.trim() !== '' || kind !== 'all';

  let body: ReactNode;
  if (status === 'error' && market.items.length === 0) {
    body = (
      <ErrorState
        message={t('core:market.error', cap)}
        retryLabel={t('core:actions.retry', cap)}
        onRetry={() => nameData?.reloadNamesForSale()}
      />
    );
  } else if (market.items.length === 0 && status !== 'ready') {
    body = (
      <Box
        aria-hidden
        sx={{ display: 'grid', gridTemplateColumns: gridColumns, gap: 2 }}
      >
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} variant="rounded" height={140} />
        ))}
      </Box>
    );
  } else if (market.items.length === 0) {
    body = (
      <EmptyState
        icon={<StorefrontOutlinedIcon />}
        title={t('core:market.empty', cap)}
      />
    );
  } else if (listed.length === 0) {
    body = (
      <EmptyState
        icon={<SearchIcon />}
        title={
          query.trim()
            ? t('core:market.empty_filter', { filter: query.trim(), ...cap })
            : t('core:market.no_match', cap)
        }
        action={
          <Button
            variant="outlined"
            onClick={() => {
              setText('');
              setKind('all');
            }}
          >
            {t('core:market.show_all', cap)}
          </Button>
        }
      />
    );
  } else {
    body = (
      <VirtuosoGrid
        data={listed}
        style={{ flex: 1, minHeight: 0 }}
        aria-label={t('core:header.market', cap)}
        computeItemKey={(_index, item) => item.name}
        increaseViewportBy={300}
        components={{ List: GridList, Item: GridItem }}
        itemContent={(_index, item) => (
          <SaleCard
            item={item}
            now={now}
            mine={isMine(item)}
            pending={isNamePendingTx(item.name, pendingTxs)}
            onOpen={setOpenItem}
          />
        )}
      />
    );
  }

  return (
    <>
      <PageHeader
        title={t('core:header.market', cap)}
        subtitle={
          status === 'ready' || market.items.length > 0
            ? filtered
              ? t('core:market.showing', {
                  shown: listed.length.toLocaleString(),
                  total: market.items.length.toLocaleString(),
                  ...cap,
                })
              : t('core:market.count', {
                  count: market.items.length,
                  ...cap,
                })
            : undefined
        }
        actions={
          address ? (
            <Button
              variant="contained"
              startIcon={<SellOutlinedIcon />}
              onClick={() => setPicking(true)}
            >
              {t('core:market.sell_a_name', cap)}
            </Button>
          ) : undefined
        }
      >
        <TextField
          placeholder={t('core:inputs.filter_names', cap)}
          value={text}
          onChange={(e) => setText(e.target.value)}
          size="small"
          type="search"
          autoComplete="off"
          slotProps={{
            htmlInput: {
              'aria-label': t('core:inputs.filter_names', cap),
              spellCheck: false,
            },
            input: {
              startAdornment: (
                <InputAdornment position="start">
                  <SearchIcon fontSize="small" />
                </InputAdornment>
              ),
            },
          }}
          sx={{
            ml: { sm: 'auto' },
            minWidth: 0,
            order: { xs: 3, sm: 0 },
            flexBasis: { xs: '100%', sm: 260 },
            maxWidth: { xs: 'none', sm: 300 },
          }}
        />
      </PageHeader>
      <PageBody $maxWidth={1200} sx={{ flex: 1, minHeight: 0, gap: 2 }}>
        <Box
          sx={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: 1,
            flexShrink: 0,
          }}
        >
          <Box
            role="group"
            aria-label={t('core:market.kind.label', cap)}
            sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}
          >
            {KINDS.map((value) => (
              <Chip
                key={value}
                label={
                  value === 'auction' && market.auctions > 0
                    ? `${t('core:market.kind.auction', cap)} (${market.auctions})`
                    : t(`core:market.kind.${value}`, cap)
                }
                color={kind === value ? 'primary' : 'default'}
                variant={kind === value ? 'filled' : 'outlined'}
                onClick={() => setKind(value)}
                aria-pressed={kind === value}
              />
            ))}
          </Box>
          <TextField
            select
            size="small"
            label={t('core:market.sort_by', cap)}
            value={sort}
            onChange={(e) => setSort(e.target.value as MarketSort)}
            sx={{ ml: 'auto', minWidth: 190 }}
          >
            {MARKET_SORTS.map((value) => (
              <MenuItem key={value} value={value}>
                {t(`core:market.sort.${value}`, cap)}
              </MenuItem>
            ))}
          </TextField>
        </Box>
        <PendingTxsList />
        <Box
          sx={{
            flex: 1,
            minHeight: 0,
            display: 'flex',
            flexDirection: 'column',
          }}
        >
          {body}
        </Box>
        {!address ? (
          <Typography variant="body2" color="text.secondary">
            {t('core:names.sign_in', cap)}
          </Typography>
        ) : null}
      </PageBody>
      {openItem ? (
        <SaleDialog
          item={openItem}
          mine={isMine(openItem)}
          primaryForSale={isPrimaryNameForSale}
          pending={isNamePendingTx(openItem.name, pendingTxs)}
          buying={buying.has(openItem.name)}
          onBuy={sale.buy}
          onCancelSale={sale.cancel}
          onList={(name, price) =>
            sale.listAt(name, price, primaryName, names.length)
          }
          onClose={() => setOpenItem(null)}
        />
      ) : null}
      {picking ? (
        <SellPicker
          names={names}
          primaryName={primaryName}
          forSale={forSaleNames}
          inAuction={auctioned}
          isPending={(name) => isNamePendingTx(name, pendingTxs)}
          onPick={(name) => {
            setPicking(false);
            sale.sell(name, primaryName, names.length);
          }}
          onClose={() => setPicking(false)}
        />
      ) : null}
      {sale.dialogs}
    </>
  );
};
