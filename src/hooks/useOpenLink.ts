import { showError, showSuccess } from 'qapp-core';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { openQortalLink } from '../utils/openQortalLink';

/**
 * Opens a qortal:// link in a new Hub tab, saying so when it could only be
 * copied (outside Hub, or when Hub refused) or not even that.
 */
export function useOpenLink(): (link: string) => Promise<void> {
  const { t } = useTranslation(['core']);
  return useCallback(
    async (link: string) => {
      const cap = { postProcess: 'capitalizeFirstChar' };
      const outcome = await openQortalLink(link);
      if (outcome === 'copied') showSuccess(t('core:find.link_copied', cap));
      if (outcome === 'failed') showError(t('core:find.link_failed', cap));
    },
    [t]
  );
}
