import { useMediaQuery, useTheme } from '@mui/material';

/** True below 600 px: phones, GO, and narrow Hub panes. */
export function usePhoneLayout(): boolean {
  const theme = useTheme();
  return useMediaQuery(theme.breakpoints.down('sm'));
}

/** True below 900 px: the rail collapses to icons only. */
export function useCompactRail(): boolean {
  const theme = useTheme();
  return useMediaQuery(theme.breakpoints.down('md'));
}

/** True from 1200 px: room for New name's label beside the account's name. */
export function useWideLayout(): boolean {
  const theme = useTheme();
  return useMediaQuery(theme.breakpoints.up('lg'));
}
