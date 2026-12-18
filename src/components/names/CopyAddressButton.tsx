import { IconButton, Tooltip } from '@mui/material';
import ContentCopyOutlinedIcon from '@mui/icons-material/ContentCopyOutlined';
import { showSuccess } from 'qapp-core';
import { useTranslation } from 'react-i18next';

/** Copies a Qortal address and says so. */
export function CopyAddressButton({
  address,
  size = 'medium',
}: {
  address: string;
  size?: 'small' | 'medium';
}) {
  const { t } = useTranslation(['core']);
  const cap = { postProcess: 'capitalizeFirstChar' };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(address);
      showSuccess(t('core:settings.copied', cap));
    } catch {
      // The clipboard can be unavailable in some webviews; the address is still shown.
    }
  };
  return (
    <Tooltip title={t('core:settings.copy_address', cap)}>
      <IconButton
        size={size}
        aria-label={t('core:settings.copy_address', cap)}
        onClick={copy}
      >
        <ContentCopyOutlinedIcon fontSize="small" />
      </IconButton>
    </Tooltip>
  );
}
