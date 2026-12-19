import {
  Box,
  ButtonBase,
  Chip,
  CircularProgress,
  IconButton,
  Tooltip,
} from '@mui/material';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import OpenInNewRoundedIcon from '@mui/icons-material/OpenInNewRounded';
import TravelExploreOutlinedIcon from '@mui/icons-material/TravelExploreOutlined';
import { useGlobal } from 'qapp-core';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Virtuoso } from 'react-virtuoso';
import type { NameInfo } from '../api/names';
import { PageBody } from '../components/layout/PageBody';
import { PageHeader } from '../components/layout/PageHeader';
import { PageSearch } from '../components/layout/PageSearch';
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
import { useOpenLink } from '../hooks/useOpenLink';
import { usePagedNames } from '../hooks/usePagedNames';
import { formatDate, formatQort } from '../utils/format';
import { explorerNameLink } from '../utils/openQortalLink';
import { NameText } from '../components/names/NameText';

export const FindName = () => {
  const { t } = useTranslation(['core']);
  const cap = { postProcess: 'capitalizeFirstChar' };
  const { auth } = useGlobal();
  const [value, setValue] = useState('');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<NameInfo | null>(null);
  const list = usePagedNames(query);
  const openLink = useOpenLink();

  useEffect(() => {
    const handle = setTimeout(() => setQuery(value.trim()), 300);
    return () => clearTimeout(handle);
  }, [value]);

  const row = (info: NameInfo) => {
    const mine = Boolean(auth?.address) && info.owner === auth?.address;
    const registered = info.registered
      ? t('core:find.registered_on', { date: formatDate(info.registered) })
      : '';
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
                <NameText name={info.name} />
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
          {/* The owner's whole address: a shortened one can't be told from
              a look-alike. On a phone it has a line of its own. */}
          <RowMeta>
            <Box
              component="span"
              sx={{
                display: { xs: 'block', sm: 'inline' },
                fontSize: { xs: 12, sm: 'inherit' },
              }}
            >
              {info.owner}
            </Box>
            {registered ? (
              <Box
                component="span"
                sx={{ display: { xs: 'block', sm: 'inline' } }}
              >
                <Box
                  component="span"
                  sx={{ display: { xs: 'none', sm: 'inline' } }}
                >
                  {' · '}
                </Box>
                {registered}
              </Box>
            ) : null}
          </RowMeta>
        </RowMain>
        {/* Above the row's button, which covers the rest of the row. */}
        <Tooltip title={t('core:find.open_explorer', cap)}>
          <IconButton
            aria-label={t('core:find.open_explorer_for', {
              name: info.name,
              ...cap,
            })}
            onClick={() => openLink(explorerNameLink(info.name))}
            sx={{ position: 'relative', zIndex: 1, color: 'text.secondary' }}
          >
            <OpenInNewRoundedIcon fontSize="small" />
          </IconButton>
        </Tooltip>
        <ChevronRightIcon
          aria-hidden
          sx={{ color: 'text.secondary', display: { xs: 'none', sm: 'block' } }}
        />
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
        search={
          <PageSearch
            label={t('core:search.all', cap)}
            value={value}
            onChange={setValue}
          />
        }
      />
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
