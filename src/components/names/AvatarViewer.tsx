import {
  Box,
  CircularProgress,
  Dialog,
  IconButton,
  Typography,
} from '@mui/material';
import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { avatarUrl } from '../../utils/avatar';
import { useSpokenName } from '../../hooks/useSpokenName';
import { strikeNames } from '../../utils/strikeNames';

interface AvatarViewerProps {
  name: string;
  /** This session's publishes of the avatar, so a new one isn't cached. */
  version: number;
  onClose: () => void;
}

/**
 * A name's avatar over the whole screen, as large as the screen allows. A
 * click or tap anywhere, the close button or Escape closes it.
 */
export function AvatarViewer({ name, version, onClose }: AvatarViewerProps) {
  const { t } = useTranslation(['core']);
  const cap = { postProcess: 'capitalizeFirstChar' };
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const spoken = useSpokenName();
  // It starts with the name, which keeps its case.
  const label = t('core:avatar.of', { name });
  const titleId = useId();
  return (
    <Dialog
      open
      fullScreen
      onClose={onClose}
      aria-labelledby={titleId}
      slotProps={{
        paper: {
          sx: {
            // A dark stage in every theme, as for any picture shown alone,
            // with nothing of the page showing through behind the title.
            bgcolor: '#060709',
            backgroundImage: 'none',
            color: '#fff',
          },
        },
      }}
    >
      <Box
        onClick={onClose}
        sx={{
          position: 'relative',
          flex: 1,
          minHeight: 0,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          px: { xs: 1.5, sm: 4 },
          pb: { xs: 1.5, sm: 4 },
          pt: 'calc(64px + var(--hub-safe-top, 0px))',
        }}
      >
        <Typography
          id={titleId}
          component="h2"
          sx={{
            position: 'absolute',
            top: 'calc(18px + var(--hub-safe-top, 0px))',
            left: 20,
            right: 72,
            fontWeight: 700,
            fontSize: 18,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          {strikeNames(label, [name])}
        </Typography>
        <IconButton
          aria-label={t('core:actions.close', cap)}
          onClick={onClose}
          sx={{
            position: 'absolute',
            top: 'calc(8px + var(--hub-safe-top, 0px))',
            right: 8,
            color: '#fff',
            bgcolor: 'rgba(255, 255, 255, 0.08)',
            '&:hover': { bgcolor: 'rgba(255, 255, 255, 0.16)' },
          }}
        >
          <CloseRoundedIcon />
        </IconButton>
        {state === 'loading' ? (
          <CircularProgress
            aria-label={t('core:avatar.loading', cap)}
            sx={{ position: 'absolute', color: '#fff' }}
          />
        ) : null}
        {state === 'error' ? (
          <Typography role="alert">
            {t('core:avatar.load_failed', cap)}
          </Typography>
        ) : (
          <Box
            component="img"
            src={avatarUrl(name, version)}
            alt={spoken(label, [name])}
            onLoad={() => setState('ready')}
            onError={() => setState('error')}
            sx={{
              display: 'block',
              width: '100%',
              height: '100%',
              objectFit: 'contain',
              visibility: state === 'ready' ? 'visible' : 'hidden',
            }}
          />
        )}
      </Box>
    </Dialog>
  );
}
