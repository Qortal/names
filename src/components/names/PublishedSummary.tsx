import { Box, Button, Chip, CircularProgress, Typography } from '@mui/material';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import { showError, showSuccess } from 'qapp-core';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  fetchPublished,
  PUBLISHED_LIMIT,
  PublishedResource,
} from '../../api/names';
import { formatDate } from '../../utils/format';
import { openQortalLink } from '../../utils/openQortalLink';
import { countByService } from '../../utils/published';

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

/**
 * What a name published on QDN: the newest resources counted by service, the
 * newest public ones listed (private ones are only counted), and buttons that
 * open its website or app in a new Hub tab.
 */
export function PublishedSummary({ name }: { name: string }) {
  const { t } = useTranslation(['core']);
  const cap = { postProcess: 'capitalizeFirstChar' };
  const { published, retry } = usePublished(name);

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
    const outcome = await openQortalLink(`qortal://${service}/${name}`);
    if (outcome === 'copied') showSuccess(t('core:find.link_copied', cap));
    if (outcome === 'failed') showError(t('core:find.link_failed', cap));
  };

  return (
    <>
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
    </>
  );
}
