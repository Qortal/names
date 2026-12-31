import { Box, Typography } from '@mui/material';
import { styled } from '@mui/material/styles';
import type { ReactNode } from 'react';

/** Label and value pairs, values right-aligned: prices, fees, dates. */
export const Facts = styled('dl')(({ theme }) => ({
  margin: 0,
  display: 'grid',
  gridTemplateColumns: 'minmax(0, 1fr) auto',
  columnGap: theme.spacing(2),
  rowGap: theme.spacing(0.75),
  alignItems: 'center',
  '& dt': { ...theme.typography.body2, color: theme.palette.text.secondary },
  '& dd': {
    ...theme.typography.body2,
    margin: 0,
    textAlign: 'right',
    fontWeight: 600,
    fontVariantNumeric: 'tabular-nums',
  },
}));

/**
 * What a dialog is about to send, in its actions row (which has to wrap):
 * beside the buttons, or above them on a phone. The button that sends it
 * names this line as its description.
 */
export const SendsLine = ({
  id,
  children,
}: {
  id: string;
  children: ReactNode;
}) => (
  <Typography
    id={id}
    variant="body2"
    sx={{
      flex: { xs: '1 1 100%', sm: '1 1 160px' },
      minWidth: 0,
      px: 1,
      overflowWrap: 'anywhere',
      fontVariantNumeric: 'tabular-nums',
    }}
  >
    {children}
  </Typography>
);

/** A dialog's titled part, labelled by its heading. */
export const DialogSection = ({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children: ReactNode;
}) => (
  <Box
    component="section"
    aria-labelledby={id}
    sx={{ display: 'flex', flexDirection: 'column', gap: 1.25 }}
  >
    <Typography id={id} component="h3" sx={{ fontWeight: 700, fontSize: 16 }}>
      {title}
    </Typography>
    {children}
  </Box>
);
