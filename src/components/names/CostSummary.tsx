import { Box, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { formatQort } from '../../utils/format';

interface CostSummaryProps {
  /** The transaction's fee in QORT; null while it loads or if it failed. */
  fee: number | null;
  /** The account's QORT balance; null or undefined while it loads. */
  balance: number | null | undefined;
}

/** What a transaction costs next to what the account holds. */
export function CostSummary({ fee, balance }: CostSummaryProps) {
  const { t } = useTranslation(['core']);
  const cap = { postProcess: 'capitalizeFirstChar' };
  const amount = (value: number | null | undefined) =>
    value === null || value === undefined ? '…' : `${formatQort(value)} QORT`;
  const notEnough =
    fee !== null && balance !== null && balance !== undefined && balance < fee;

  return (
    <Box
      sx={{
        p: 1.5,
        borderRadius: 1,
        border: 1,
        borderColor: 'divider',
      }}
    >
      <Box
        component="dl"
        sx={{
          m: 0,
          display: 'grid',
          gridTemplateColumns: '1fr auto',
          columnGap: 2,
          rowGap: 0.5,
        }}
      >
        <Typography component="dt" variant="body2" color="text.secondary">
          {t('core:costs.fee', cap)}
        </Typography>
        <Typography
          component="dd"
          variant="body2"
          sx={{ m: 0, textAlign: 'right', fontWeight: 600 }}
        >
          {amount(fee)}
        </Typography>
        <Typography component="dt" variant="body2" color="text.secondary">
          {t('core:costs.balance', cap)}
        </Typography>
        <Typography
          component="dd"
          variant="body2"
          sx={{ m: 0, textAlign: 'right', fontWeight: 600 }}
        >
          {amount(balance)}
        </Typography>
      </Box>
      {notEnough ? (
        <Typography role="alert" variant="body2" color="error" sx={{ mt: 1 }}>
          {t('core:costs.not_enough', cap)}
        </Typography>
      ) : null}
    </Box>
  );
}
