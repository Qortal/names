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
