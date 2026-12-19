import { Box, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { useSellerName } from '../../hooks/useSellerName';
import { formatQort, shortAddress } from '../../utils/format';
import { NameAvatar } from '../names/NameAvatar';
import { strikeNames } from '../../utils/strikeNames';

/** "by Alice", with Alice's avatar; the address while the name loads. */
export function SellerLine({ owner }: { owner: string }) {
  const { t } = useTranslation(['core']);
  const name = useSellerName(owner);
  if (!owner) return null;
  const seller = name ?? shortAddress(owner);
  return (
    <Typography
      component="span"
      variant="body2"
      color="text.secondary"
      sx={{
        display: 'flex',
        alignItems: 'center',
        gap: 0.75,
        minWidth: 0,
        maxWidth: '100%',
      }}
    >
      {name ? <NameAvatar name={name} size={20} /> : null}
      <Box
        component="span"
        title={name ?? owner}
        sx={{
          minWidth: 0,
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
        }}
      >
        {strikeNames(
          t('core:market.by', { seller, postProcess: 'capitalizeFirstChar' }),
          [seller]
        )}
      </Box>
    </Typography>
  );
}

/** An amount in QORT, the unit smaller. */
export function Amount({
  value,
  size = 20,
}: {
  value: number | null | undefined;
  size?: number;
}) {
  return (
    <Typography
      component="span"
      sx={{
        fontWeight: 700,
        fontSize: size,
        lineHeight: 1.2,
        fontVariantNumeric: 'tabular-nums',
        overflowWrap: 'anywhere',
      }}
    >
      {formatQort(value)}{' '}
      <Box component="span" sx={{ fontSize: '0.7em', fontWeight: 600 }}>
        QORT
      </Box>
    </Typography>
  );
}
