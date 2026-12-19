import { Box, Button, Chip, Paper, Typography } from '@mui/material';
import GavelOutlinedIcon from '@mui/icons-material/GavelOutlined';
import { useTranslation } from 'react-i18next';
import {
  useAuctionStanding,
  useAuctionTimeText,
} from '../../hooks/useAuctionStanding';
import { scheduledPhase } from '../../utils/auctionRules';
import type { MarketItem } from '../../utils/market';
import { NameAvatar } from '../names/NameAvatar';
import { Amount, SellerLine } from './parts';
import { NameText } from '../names/NameText';
import { useSpokenName } from '../../hooks/useSpokenName';

interface SaleCardProps {
  item: MarketItem;
  now: number;
  /** The account owns it. */
  mine: boolean;
  /** A transaction from this session for it waits for a block. */
  pending: boolean;
  onOpen: (item: MarketItem) => void;
}

/** One name for sale: avatar, name, seller, and its price or auction. */
export function SaleCard({ item, now, mine, pending, onOpen }: SaleCardProps) {
  const { t } = useTranslation(['core']);
  const spoken = useSpokenName();
  const cap = { postProcess: 'capitalizeFirstChar' };
  const auction = item.auction;
  const standing = useAuctionStanding(auction, now);
  const timeText = useAuctionTimeText();

  const label = mine
    ? t('core:market.manage', cap)
    : pending
      ? t('core:names.pending', cap)
      : auction
        ? t('core:market.view_auction', cap)
        : t('core:actions.buy', cap);

  return (
    <Paper
      component="article"
      variant="outlined"
      aria-label={spoken(item.name)}
      sx={{
        p: 2,
        borderRadius: 2,
        display: 'flex',
        flexDirection: 'column',
        gap: 1.5,
        height: '100%',
        boxSizing: 'border-box',
        minWidth: 0,
      }}
    >
      <Box
        sx={{ display: 'flex', alignItems: 'center', gap: 1.5, minWidth: 0 }}
      >
        <NameAvatar name={item.name} size={56} />
        <Box sx={{ minWidth: 0, flex: 1 }}>
          <Typography
            component="h3"
            sx={{
              fontWeight: 700,
              fontSize: 18,
              lineHeight: 1.3,
              overflowWrap: 'anywhere',
            }}
          >
            <NameText name={item.name} />
          </Typography>
          {mine ? (
            <Typography variant="body2" color="text.secondary">
              {t('core:find.yours', cap)}
            </Typography>
          ) : (
            <SellerLine owner={item.owner} />
          )}
        </Box>
      </Box>
      <Box
        sx={{
          mt: 'auto',
          display: 'flex',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 1,
        }}
      >
        {auction ? (
          <Box
            sx={{
              display: 'flex',
              flexDirection: 'column',
              gap: 0.25,
              minWidth: 0,
              flex: '1 1 auto',
            }}
          >
            <Box
              sx={{
                display: 'flex',
                alignItems: 'center',
                gap: 1,
                flexWrap: 'wrap',
              }}
            >
              <Chip
                size="small"
                variant="outlined"
                icon={<GavelOutlinedIcon />}
                label={t('core:market.auction', cap)}
              />
              <Amount
                value={standing?.high?.amount ?? auction.terms.startingBid}
                size={18}
              />
            </Box>
            <Typography variant="body2" color="text.secondary">
              {standing?.high
                ? t('core:market.leading_bid', cap)
                : t('core:market.starting_bid', cap)}
              {' · '}
              {timeText(
                standing?.phase ?? scheduledPhase(auction.terms, now),
                auction.terms.start,
                standing?.end ?? auction.terms.end,
                now
              )}
            </Typography>
          </Box>
        ) : (
          <Box sx={{ flex: '1 1 auto', minWidth: 0 }}>
            <Amount value={item.price} />
          </Box>
        )}
        <Button
          variant={mine || pending ? 'outlined' : 'contained'}
          onClick={() => onOpen(item)}
          aria-haspopup="dialog"
          aria-label={`${label}: ${spoken(item.name)}`}
          sx={{ minHeight: 40, flexShrink: 0, ml: 'auto' }}
        >
          {label}
        </Button>
      </Box>
    </Paper>
  );
}
