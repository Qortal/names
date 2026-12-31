import {
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Typography,
} from '@mui/material';
import ContentCopyRoundedIcon from '@mui/icons-material/ContentCopyRounded';
import { showSuccess } from 'qapp-core';
import { useTranslation } from 'react-i18next';
import QRCode from 'react-qr-code';
import { copyText } from '../../utils/openQortalLink';

/** An account's address as a QR code, to scan from a phone, with the address to copy. */
export function AddressQrDialog({
  address,
  name,
  onClose,
}: {
  address: string;
  name: string | null;
  onClose: () => void;
}) {
  const { t } = useTranslation(['core']);
  const cap = { postProcess: 'capitalizeFirstChar' };

  const copy = async () => {
    if (await copyText(address)) showSuccess(t('core:settings.copied', cap));
  };

  return (
    <Dialog
      open
      onClose={onClose}
      fullWidth
      maxWidth="xs"
      aria-labelledby="address-qr-title"
    >
      <DialogTitle id="address-qr-title" sx={{ overflowWrap: 'anywhere' }}>
        {name || t('core:overview.qr_title', cap)}
      </DialogTitle>
      <DialogContent
        sx={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 2,
        }}
      >
        {/* Dark on white in every theme, so any phone can read it. */}
        <Box
          role="img"
          aria-label={t('core:overview.qr_label', { address, ...cap })}
          sx={{ p: 2, bgcolor: '#FFFFFF', borderRadius: 2, lineHeight: 0 }}
        >
          <QRCode
            value={address}
            size={208}
            level="M"
            bgColor="#FFFFFF"
            fgColor="#000000"
            aria-hidden
          />
        </Box>
        <Typography
          sx={{
            fontFamily: 'ui-monospace, monospace',
            fontSize: 14,
            overflowWrap: 'anywhere',
            textAlign: 'center',
          }}
        >
          {address}
        </Typography>
        <Typography
          variant="body2"
          color="text.secondary"
          sx={{ textAlign: 'center' }}
        >
          {t('core:overview.qr_hint', cap)}
        </Typography>
      </DialogContent>
      <DialogActions>
        <Button startIcon={<ContentCopyRoundedIcon />} onClick={copy}>
          {t('core:settings.copy_address', cap)}
        </Button>
        <Button variant="contained" onClick={onClose}>
          {t('core:actions.close', cap)}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
