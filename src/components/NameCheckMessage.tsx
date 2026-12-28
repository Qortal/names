import { Box, Button, Typography, useTheme } from '@mui/material';
import CheckIcon from '@mui/icons-material/Check';
import ErrorIcon from '@mui/icons-material/Error';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Availability } from '../interfaces';
import { BarSpinner } from '../common/Spinners/BarSpinner/BarSpinner';
import { NameCheck } from '../hooks/useNameAvailability';
import {
  NAME_MAX_BYTES,
  NAME_MIN_BYTES,
  nameByteLength,
} from '../utils/nameRules';
import { strikeNames } from '../utils/strikeNames';

interface NameCheckMessageProps {
  name: string;
  check: NameCheck & { retry: () => void };
  /** Locale group for the available and unavailable lines. */
  scope: 'new_name' | 'update_name';
  /** Offered when Core would only take another spelling of the name. */
  onUseSuggestion?: (suggestion: string) => void;
}

/** The line under a name field saying whether Core would take the name. */
export const NameCheckMessage = ({
  name,
  check,
  scope,
  onUseSuggestion,
}: NameCheckMessageProps) => {
  const { t } = useTranslation(['core']);
  const theme = useTheme();
  const typed = name.trim();
  const iconSx = { color: theme.palette.text.primary };
  const line = (icon: ReactNode, text: ReactNode) => (
    <Box sx={{ display: 'flex', gap: '5px', alignItems: 'center' }}>
      {icon}
      <Typography>{text}</Typography>
    </Box>
  );
  const opts = { postProcess: 'capitalizeFirstChar' };

  switch (check.status) {
    case Availability.LOADING:
      return line(
        <BarSpinner width="16px" color={theme.palette.text.primary} />,
        t('core:new_name.checking_name', opts)
      );
    case Availability.AVAILABLE:
      return line(
        <CheckIcon sx={iconSx} />,
        strikeNames(t(`core:${scope}.name_available`, { name: typed }), [typed])
      );
    case Availability.NOT_AVAILABLE:
      return line(
        <ErrorIcon sx={iconSx} />,
        strikeNames(
          check.takenBy && check.takenBy !== typed
            ? t('core:new_name.name_looks_like', {
                name: typed,
                taken: check.takenBy,
              })
            : t(`core:${scope}.name_unavailable`, { name: typed }),
          [typed, check.takenBy]
        )
      );
    case Availability.INVALID: {
      if (check.problem === 'short' || check.problem === 'long') {
        return (
          <Box>
            {line(
              <ErrorIcon sx={iconSx} />,
              check.problem === 'short'
                ? t('core:new_name.name_too_short', {
                    min: NAME_MIN_BYTES,
                    ...opts,
                  })
                : t('core:new_name.name_too_long', {
                    bytes: nameByteLength(typed),
                    max: NAME_MAX_BYTES,
                    ...opts,
                  })
            )}
            <Typography variant="body2" sx={{ mt: 0.5, opacity: 0.8 }}>
              {t('core:new_name.name_bytes_hint', opts)}
            </Typography>
          </Box>
        );
      }
      const suggestion = check.suggestion;
      if (check.problem === 'form' && suggestion && onUseSuggestion) {
        return (
          <Box>
            {line(
              <ErrorIcon sx={iconSx} />,
              t('core:new_name.name_not_normalized', { suggestion, ...opts })
            )}
            <Button
              size="small"
              sx={{ mt: 0.5 }}
              onClick={() => onUseSuggestion(suggestion)}
            >
              {t('core:new_name.use_suggestion', { suggestion, ...opts })}
            </Button>
          </Box>
        );
      }
      const text =
        check.problem === 'form'
          ? t('core:new_name.name_not_normalized', {
              suggestion: check.suggestion,
              ...opts,
            })
          : check.problem === 'address'
            ? t('core:new_name.name_is_address', opts)
            : check.problem === 'waiting'
              ? strikeNames(t('core:new_name.name_waiting', { name: typed }), [
                  typed,
                ])
              : t('core:new_name.name_unchanged', opts);
      return line(<ErrorIcon sx={iconSx} />, text);
    }
    case Availability.ERROR:
      return (
        <Box sx={{ display: 'flex', gap: '5px', alignItems: 'center' }}>
          <ErrorIcon sx={iconSx} />
          <Typography>{t('core:new_name.check_failed', opts)}</Typography>
          <Button size="small" onClick={check.retry}>
            {t('core:actions.retry', opts)}
          </Button>
        </Box>
      );
    default:
      return null;
  }
};
