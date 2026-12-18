import {
  Box,
  Button,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Typography,
} from '@mui/material';
import { styled } from '@mui/material/styles';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import { showError, showSuccess, useGlobal } from 'qapp-core';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import {
  fetchPublished,
  NameInfo,
  PUBLISHED_LIMIT,
  PublishedResource,
} from '../../api/names';
import { formatDate, formatQort, shortAddress } from '../../utils/format';
import { openQortalLink } from '../../utils/openQortalLink';
import { countByService } from '../../utils/published';
import { CopyAddressButton } from './CopyAddressButton';
import { NameAvatar } from './NameAvatar';

const Details = styled('dl')(({ theme }) => ({
  margin: 0,
  display: 'grid',
  gridTemplateColumns: 'max-content minmax(0, 1fr)',
  columnGap: theme.spacing(2),
  rowGap: theme.spacing(0.75),
  alignItems: 'center',
  '& dt': { ...theme.typography.body2, color: theme.palette.text.secondary },
  '& dd': { ...theme.typography.body2, margin: 0, minWidth: 0 },
}));

/** Services a Hub tab can open as `qortal://SERVICE/name`. */
const OPENABLE = ['WEBSITE', 'APP'] as const;

type Published =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; items: PublishedResource[] };

function usePublished(name: string) {
  const [state, setState] = useState<Published>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let cancelled = false;
    setState({ status: 'loading' });
    fetchPublished(name)
      .then((items) => {
        if (!cancelled) setState({ status: 'ready', items });
      })
      .catch((error) => {
        console.error(error);
        if (!cancelled) setState({ status: 'error' });
      });
    return () => {
      cancelled = true;
    };
  }, [name, attempt]);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return { published: state, retry };
}

interface NamePreviewProps {
  info: NameInfo;
  onClose: () => void;
}

/** Everything public about one registered name. */
export function NamePreview({ info, onClose }: NamePreviewProps) {
  const { t } = useTranslation(['core']);
  const cap = { postProcess: 'capitalizeFirstChar' };
  const { auth } = useGlobal();
  const navigate = useNavigate();
  const mine = Boolean(auth?.address) && info.owner === auth?.address;
  const { published, retry } = usePublished(info.name);

  const items = useMemo(
    () => (published.status === 'ready' ? published.items : []),
    [published]
  );
  const services = useMemo(() => countByService(items), [items]);
  const openable = OPENABLE.filter((service) =>
    items.some((item) => item.service === service)
  );
  // Private resources are encrypted; their identifiers say nothing useful.
  const listed = items
    .filter((item) => !item.service.endsWith('_PRIVATE'))
    .slice(0, 8);

  const open = async (service: string) => {
    const outcome = await openQortalLink(`qortal://${service}/${info.name}`);
    if (outcome === 'copied') showSuccess(t('core:find.link_copied', cap));
    if (outcome === 'failed') showError(t('core:find.link_failed', cap));
  };

  return (
    <Dialog
      open
      onClose={onClose}
      fullWidth
      maxWidth="sm"
      aria-labelledby="name-preview-title"
    >
      {/* Its own id, so the dialog is labelled by the name alone. */}
      <DialogTitle
        component="div"
        id="name-preview-header"
        sx={{ display: 'flex', alignItems: 'center', gap: 2 }}
      >
        <NameAvatar name={info.name} size={64} />
        <Box sx={{ minWidth: 0 }}>
          <Typography
            id="name-preview-title"
            component="h2"
            sx={{ fontWeight: 700, fontSize: 20, overflowWrap: 'anywhere' }}
          >
            {info.name}
          </Typography>
          <Box sx={{ display: 'flex', gap: 0.75, flexWrap: 'wrap', mt: 0.5 }}>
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
        </Box>
      </DialogTitle>
      <DialogContent dividers>
        <Details>
          <dt>{t('core:find.owner', cap)}</dt>
          <dd>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.25 }}>
              <Box
                component="span"
                sx={{ fontFamily: 'ui-monospace, monospace' }}
                title={info.owner}
              >
                {shortAddress(info.owner)}
              </Box>
              <CopyAddressButton address={info.owner} size="small" />
            </Box>
          </dd>
          <dt>{t('core:find.registered', cap)}</dt>
          <dd>{formatDate(info.registered) || '–'}</dd>
          <dt>{t('core:find.updated', cap)}</dt>
          <dd>{formatDate(info.updated) || '–'}</dd>
          <dt>{t('core:names.for_sale', cap)}</dt>
          <dd>
            {info.isForSale
              ? `${formatQort(info.salePrice)} QORT`
              : t('core:find.not_for_sale', cap)}
          </dd>
        </Details>

        <Typography
          component="h3"
          sx={{ fontWeight: 700, fontSize: 15, mt: 3, mb: 1 }}
        >
          {t('core:find.published', cap)}
        </Typography>
        {published.status === 'loading' ? (
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            <CircularProgress size={16} aria-hidden />
            <Typography variant="body2" color="text.secondary">
              {t('core:find.published_loading', cap)}
            </Typography>
          </Box>
        ) : published.status === 'error' ? (
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            <Typography variant="body2" color="text.secondary">
              {t('core:find.published_error', cap)}
            </Typography>
            <Button size="small" onClick={retry}>
              {t('core:actions.retry', cap)}
            </Button>
          </Box>
        ) : items.length === 0 ? (
          <Typography variant="body2" color="text.secondary">
            {t('core:find.published_none', cap)}
          </Typography>
        ) : (
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
            <Box
              component="ul"
              aria-label={t('core:find.services', cap)}
              sx={{
                display: 'flex',
                flexWrap: 'wrap',
                gap: 0.75,
                listStyle: 'none',
                m: 0,
                p: 0,
              }}
            >
              {services.map(([service, count]) => (
                <li key={service}>
                  <Chip size="small" label={`${service} · ${count}`} />
                </li>
              ))}
            </Box>
            {openable.length > 0 ? (
              <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
                {openable.map((service) => (
                  <Button
                    key={service}
                    size="small"
                    variant="outlined"
                    endIcon={<OpenInNewIcon />}
                    onClick={() => open(service)}
                  >
                    {service === 'WEBSITE'
                      ? t('core:find.open_website', cap)
                      : t('core:find.open_app', cap)}
                  </Button>
                ))}
              </Box>
            ) : null}
            {listed.length > 0 ? (
              <Box
                component="ul"
                aria-label={t('core:find.newest', cap)}
                sx={{ listStyle: 'none', m: 0, p: 0 }}
              >
                {listed.map((item) => (
                  <Box
                    component="li"
                    key={`${item.service}/${item.identifier ?? ''}`}
                    sx={{
                      display: 'flex',
                      gap: 1,
                      py: 0.5,
                      borderTop: 1,
                      borderColor: 'divider',
                    }}
                  >
                    <Typography
                      variant="body2"
                      sx={{ fontWeight: 600, flexShrink: 0 }}
                    >
                      {item.service}
                    </Typography>
                    <Typography
                      variant="body2"
                      color="text.secondary"
                      noWrap
                      sx={{ flex: 1, minWidth: 0 }}
                      title={item.identifier}
                    >
                      {item.identifier || 'default'}
                    </Typography>
                    <Typography
                      variant="body2"
                      color="text.secondary"
                      sx={{ flexShrink: 0 }}
                    >
                      {formatDate(item.updated ?? item.created)}
                    </Typography>
                  </Box>
                ))}
              </Box>
            ) : null}
            {items.length >= PUBLISHED_LIMIT ? (
              <Typography variant="body2" color="text.secondary">
                {t('core:find.published_more', {
                  count: PUBLISHED_LIMIT,
                  ...cap,
                })}
              </Typography>
            ) : null}
          </Box>
        )}
      </DialogContent>
      <DialogActions>
        {info.isForSale && !mine ? (
          <Button
            onClick={() =>
              navigate(`/market?name=${encodeURIComponent(info.name)}`)
            }
          >
            {t('core:find.view_sale', cap)}
          </Button>
        ) : null}
        <Button variant="contained" onClick={onClose}>
          {t('core:actions.close', cap)}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
