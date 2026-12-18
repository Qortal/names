import {
  Box,
  ButtonBase,
  Chip,
  CircularProgress,
  TextField,
} from '@mui/material';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import TravelExploreOutlinedIcon from '@mui/icons-material/TravelExploreOutlined';
import { useGlobal } from 'qapp-core';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Virtuoso } from 'react-virtuoso';
import type { NameInfo } from '../api/names';
import { PageBody } from '../components/layout/PageBody';
import { PageHeader } from '../components/layout/PageHeader';
import {
  EmptyState,
  ErrorState,
  ListCard,
  Row,
  RowMain,
  RowMeta,
  RowSkeletons,
  RowTitle,
} from '../components/names/ListStates';
import { NameAvatar } from '../components/names/NameAvatar';
import { NamePreview } from '../components/names/NamePreview';
import { usePagedNames } from '../hooks/usePagedNames';
import { formatDate, formatQort, shortAddress } from '../utils/format';

export const FindName = () => {
  const { t } = useTranslation(['core']);
  const cap = { postProcess: 'capitalizeFirstChar' };
  const { auth } = useGlobal();
  const [value, setValue] = useState('');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<NameInfo | null>(null);
  const list = usePagedNames(query);

  useEffect(() => {
    const handle = setTimeout(() => setQuery(value.trim()), 300);
    return () => clearTimeout(handle);
  }, [value]);

  const row = (info: NameInfo) => {
    const mine = Boolean(auth?.address) && info.owner === auth?.address;
    const meta = [
      shortAddress(info.owner),
      info.registered
        ? t('core:find.registered_on', {
            date: formatDate(info.registered),
          })
        : '',
    ]
      .filter(Boolean)
      .join(' · ');
    return (
      <Row sx={{ position: 'relative' }}>
        <NameAvatar name={info.name} />
        <RowMain>
          <Box
            sx={{
              display: 'flex',
              alignItems: 'center',
              gap: 0.75,
              flexWrap: 'wrap',
            }}
          >
            <RowTitle>
              {/* The button covers the whole row, so the row opens the preview. */}
              <ButtonBase
                onClick={() => setSelected(info)}
                aria-haspopup="dialog"
                sx={{
                  font: 'inherit',
                  color: 'inherit',
                  textAlign: 'left',
                  '&::after': { content: '""', position: 'absolute', inset: 0 },
                  '&.Mui-focusVisible::after': {
                    outline: '2px solid',
                    outlineColor: 'primary.main',
                    outlineOffset: -2,
                  },
                }}
              >
                {info.name}
              </ButtonBase>
            </RowTitle>
            {mine ? (
              <Chip size="small" label={t('core:find.yours', cap)} />
            ) : null}
            {info.isForSale ? (
              <Chip
                size="small"
                variant="outlined"
                label={t('core:find.for_sale_price', {
                  price: formatQort(info.salePrice),
                  ...cap,
                })}
              />
            ) : null}
          </Box>
          <RowMeta>{meta}</RowMeta>
        </RowMain>
        <ChevronRightIcon aria-hidden sx={{ color: 'text.secondary' }} />
      </Row>
    );
  };

  let body;
  if (list.names.length === 0 && list.status === 'loading') {
    body = <RowSkeletons rows={6} />;
  } else if (list.names.length === 0 && list.status === 'error') {
    body = (
      <ErrorState
        message={t('core:find.error', cap)}
        retryLabel={t('core:actions.retry', cap)}
        onRetry={list.retry}
      />
    );
  } else if (list.names.length === 0) {
    body = (
      <EmptyState
        icon={<TravelExploreOutlinedIcon />}
        title={t('core:find.empty', { query, ...cap })}
      />
    );
  } else {
    body = (
      <Virtuoso
        data={list.names}
        style={{ flex: 1 }}
        computeItemKey={(_index, info) => info.name}
        itemContent={(_index, info) => row(info)}
        endReached={list.loadMore}
        increaseViewportBy={400}
        components={{
          Footer: () =>
            list.status === 'loading' ? (
              <Box sx={{ display: 'flex', justifyContent: 'center', p: 2 }}>
                <CircularProgress
                  size={20}
                  aria-label={t('core:find.loading_more', cap)}
                />
              </Box>
            ) : list.status === 'error' ? (
              <ErrorState
                message={t('core:find.error', cap)}
                retryLabel={t('core:actions.retry', cap)}
                onRetry={list.retry}
              />
            ) : null,
        }}
      />
    );
  }

  return (
    <>
      <PageHeader
        title={t('core:header.find', cap)}
        subtitle={t('core:find.subtitle', cap)}
      >
        <TextField
          placeholder={t('core:find.search', cap)}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          size="small"
          type="search"
          autoComplete="off"
          slotProps={{
            htmlInput: {
              'aria-label': t('core:find.search', cap),
              spellCheck: false,
            },
          }}
          sx={{
            ml: 'auto',
            minWidth: 0,
            order: { xs: 3, sm: 0 },
            flexBasis: { xs: '100%', sm: 280 },
            maxWidth: { xs: 'none', sm: 320 },
          }}
        />
      </PageHeader>
      <PageBody $maxWidth={880} sx={{ flex: 1, minHeight: 0 }}>
        <ListCard aria-busy={list.status === 'loading'}>{body}</ListCard>
      </PageBody>
      {selected ? (
        <NamePreview info={selected} onClose={() => setSelected(null)} />
      ) : null}
    </>
  );
};

export default FindName;
