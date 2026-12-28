import { Button, type ButtonProps } from '@mui/material';
import { useGlobal } from 'qapp-core';
import { useTranslation } from 'react-i18next';

/**
 * Asks Qortal for the account again. The app asks once, on opening, and that
 * question is easily declined or missed.
 */
export function SignInButton({ size, sx }: Pick<ButtonProps, 'size' | 'sx'>) {
  const { t } = useTranslation(['core']);
  const { auth } = useGlobal();
  return (
    <Button
      variant="contained"
      size={size}
      disabled={auth.isLoadingUser}
      onClick={() => void auth.authenticateUser()}
      sx={{ flexShrink: 0, ...sx }}
    >
      {t('core:actions.sign_in', { postProcess: 'capitalizeFirstChar' })}
    </Button>
  );
}
