import { Box, TextField, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { Availability } from '../../interfaces';
import type { NameCheck } from '../../hooks/useNameAvailability';
import {
  NAME_MAX_BYTES,
  NAME_MIN_BYTES,
  nameByteLength,
} from '../../utils/nameRules';
import { NameCheckMessage } from '../NameCheckMessage';

interface NameFieldProps {
  value: string;
  onChange: (value: string) => void;
  onBlur?: (value: string) => void;
  check: NameCheck & { retry: () => void };
  /** Locale group for the available and unavailable lines. */
  scope: 'new_name' | 'update_name';
  label: string;
  autoFocus?: boolean;
}

/**
 * A name input that shows Core's rules before anything is typed, counts the
 * bytes Core counts, and says as you type whether Core would take the name.
 */
export function NameField({
  value,
  onChange,
  onBlur,
  check,
  scope,
  label,
  autoFocus,
}: NameFieldProps) {
  const { t } = useTranslation(['core']);
  const cap = { postProcess: 'capitalizeFirstChar' };
  const typed = value.trim();
  const bytes = nameByteLength(typed);
  // Letters like é or 中 take more than one byte, so the count can run ahead
  // of the characters; say why once it does.
  const multiByte = bytes > [...typed].length;
  const refused =
    check.status === Availability.INVALID ||
    check.status === Availability.NOT_AVAILABLE;

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
      <TextField
        fullWidth
        autoComplete="off"
        autoFocus={autoFocus}
        label={label}
        value={value}
        error={refused}
        onChange={(e) => onChange(e.target.value)}
        onBlur={onBlur ? (e) => onBlur(e.target.value) : undefined}
        slotProps={{
          htmlInput: {
            spellCheck: false,
            autoCapitalize: 'none',
            autoCorrect: 'off',
          },
        }}
        helperText={
          <Box
            component="span"
            sx={{ display: 'flex', justifyContent: 'space-between', gap: 2 }}
          >
            <span>
              {t('core:new_name.rules_hint', {
                min: NAME_MIN_BYTES,
                max: NAME_MAX_BYTES,
                ...cap,
              })}
            </span>
            <Box
              component="span"
              data-testid="name-bytes"
              sx={{ flexShrink: 0, fontVariantNumeric: 'tabular-nums' }}
            >
              {bytes}/{NAME_MAX_BYTES}
            </Box>
          </Box>
        }
      />
      <Box aria-live="polite" sx={{ minHeight: 24 }}>
        <NameCheckMessage
          name={value}
          check={check}
          scope={scope}
          onUseSuggestion={onChange}
        />
      </Box>
      {multiByte && check.problem !== 'short' && check.problem !== 'long' ? (
        <Typography variant="body2" color="text.secondary">
          {t('core:new_name.name_bytes_hint', cap)}
        </Typography>
      ) : null}
    </Box>
  );
}
