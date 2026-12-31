import {
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Typography,
} from '@mui/material';
import { styled } from '@mui/material/styles';
import OpenInNewRoundedIcon from '@mui/icons-material/OpenInNewRounded';
import { useGlobal } from 'qapp-core';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import type { NameInfo } from '../../api/names';
import { useOpenLink } from '../../hooks/useOpenLink';
import { formatDate, formatQort } from '../../utils/format';
import { explorerNameLink } from '../../utils/openQortalLink';
import { CopyAddressButton } from './CopyAddressButton';
import { NameAvatar } from './NameAvatar';
import { PublishedSummary } from './PublishedSummary';
import { NameText } from './NameText';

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
  const openLink = useOpenLink();
  const mine = Boolean(auth?.address) && info.owner === auth?.address;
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
            <NameText name={info.name} />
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
                sx={{
                  fontFamily: 'ui-monospace, monospace',
                  overflowWrap: 'anywhere',
                  minWidth: 0,
                }}
              >
                {info.owner}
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
        <PublishedSummary name={info.name} />
      </DialogContent>
      <DialogActions disableSpacing sx={{ flexWrap: 'wrap', gap: 1 }}>
        <Button
          endIcon={<OpenInNewRoundedIcon />}
          onClick={() => openLink(explorerNameLink(info.name))}
          sx={{ mr: 'auto' }}
        >
          {t('core:find.open_explorer', cap)}
        </Button>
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
