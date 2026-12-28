import {
  Box,
  Button,
  InputAdornment,
  MenuItem,
  TextField,
  Typography,
} from '@mui/material';
import { useTranslation } from 'react-i18next';
import { EXTEND_CHOICES } from '../../utils/auctionRules';
import {
  endAfterDays,
  toLocalInput,
  type AuctionFormValues,
} from '../../utils/auctionForm';
import { strikeNames } from '../../utils/strikeNames';
import { readTypedPrice } from '../../utils/hubPrice';
import { readTypedAmount } from '../../utils/typedAmount';
import { useAmountProblem } from '../../hooks/useAmountProblem';

const DURATIONS = [1, 3, 7, 14];

const qortSlot = {
  htmlInput: { inputMode: 'decimal' as const, autoComplete: 'off' },
  input: {
    endAdornment: <InputAdornment position="end">QORT</InputAdornment>,
  },
};

interface AuctionFieldsProps {
  /** The name for auction. */
  name: string;
  value: AuctionFormValues;
  onChange: (next: AuctionFormValues) => void;
  now: number;
}

/**
 * A new auction's terms, as Q-Shop asks for them: the starting bid, when it
 * ends (with quick picks), an optional reserve and buy-now price, and how
 * much a late bid extends it. Bidding opens when it is published.
 */
export function AuctionFields({
  name,
  value,
  onChange,
  now,
}: AuctionFieldsProps) {
  const { t } = useTranslation(['core']);
  const cap = { postProcess: 'capitalizeFirstChar' };
  const set = (key: keyof AuctionFormValues, next: string) =>
    onChange({ ...value, [key]: next });
  const problemOf = useAmountProblem();
  const problems = {
    startingBid: problemOf(readTypedPrice(value.startingBid)),
    // Nobody pays the reserve itself, only a bid that reaches it.
    reserve: problemOf(readTypedAmount(value.reserve)),
    buyNow: problemOf(readTypedPrice(value.buyNow)),
  };

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <TextField
        label={t('core:auction.form.starting_bid', cap)}
        value={value.startingBid}
        onChange={(e) => set('startingBid', e.target.value)}
        required
        autoFocus
        fullWidth
        error={problems.startingBid !== null}
        helperText={
          problems.startingBid ?? t('core:auction.form.starting_bid_hint', cap)
        }
        slotProps={qortSlot}
      />
      <TextField
        type="datetime-local"
        label={t('core:auction.form.ends', cap)}
        value={value.end}
        onChange={(e) => set('end', e.target.value)}
        required
        fullWidth
        helperText={t('core:auction.form.ends_hint', cap)}
        slotProps={{
          htmlInput: { min: toLocalInput(now) },
          inputLabel: { shrink: true },
        }}
      />
      <Box
        role="group"
        aria-labelledby="auction-runs-for"
        sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1 }}
      >
        <Typography
          id="auction-runs-for"
          variant="body2"
          color="text.secondary"
        >
          {t('core:auction.form.runs_for', cap)}
        </Typography>
        {DURATIONS.map((days) => (
          <Button
            key={days}
            size="small"
            variant="outlined"
            color="inherit"
            onClick={() => set('end', endAfterDays(Date.now(), days))}
          >
            {t('core:auction.form.days', { count: days })}
          </Button>
        ))}
      </Box>
      <Box
        sx={{
          display: 'grid',
          gap: 2,
          gridTemplateColumns: {
            xs: 'minmax(0, 1fr)',
            sm: 'minmax(0, 1fr) minmax(0, 1fr)',
          },
        }}
      >
        <TextField
          label={t('core:auction.form.reserve', cap)}
          value={value.reserve}
          onChange={(e) => set('reserve', e.target.value)}
          error={problems.reserve !== null}
          helperText={
            problems.reserve ?? t('core:auction.form.reserve_hint', cap)
          }
          slotProps={qortSlot}
        />
        <TextField
          label={t('core:auction.form.buy_now', cap)}
          value={value.buyNow}
          onChange={(e) => set('buyNow', e.target.value)}
          error={problems.buyNow !== null}
          helperText={
            problems.buyNow ?? t('core:auction.form.buy_now_hint', cap)
          }
          slotProps={qortSlot}
        />
      </Box>
      <TextField
        select
        label={t('core:auction.form.extend', cap)}
        value={value.extendMinutes}
        onChange={(e) => set('extendMinutes', e.target.value)}
        helperText={t('core:auction.form.extend_hint', cap)}
      >
        {EXTEND_CHOICES.map((minutes) => (
          <MenuItem key={minutes} value={String(minutes)}>
            {minutes === 0
              ? t('core:auction.form.extend_off', cap)
              : t('core:auction.form.minutes', { count: minutes })}
          </MenuItem>
        ))}
      </TextField>
      <Typography variant="body2" color="text.secondary">
        {strikeNames(t('core:auction.form.note', { name, ...cap }), [name])}
      </Typography>
    </Box>
  );
}
