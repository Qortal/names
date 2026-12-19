import type { ReactNode } from 'react';
import { styled, type SxProps, type Theme } from '@mui/material/styles';
import { FOLD_MS } from '../../utils/fold';

const FoldBox = styled('div', {
  shouldForwardProp: (prop) => prop !== '$open' && prop !== '$axis',
})<{ $open: boolean; $axis: 'x' | 'y' }>(({ $open, $axis }) => {
  const track = $axis === 'x' ? 'grid-template-columns' : 'grid-template-rows';
  return {
    display: 'grid',
    [$axis === 'x' ? 'gridTemplateColumns' : 'gridTemplateRows']: $open
      ? '1fr'
      : '0fr',
    opacity: $open ? 1 : 0,
    visibility: $open ? 'visible' : 'hidden',
    transition: $open
      ? `${track} ${FOLD_MS}ms ease, margin ${FOLD_MS}ms ease, opacity 200ms ease 60ms, visibility 0s`
      : `${track} ${FOLD_MS}ms ease, margin ${FOLD_MS}ms ease, opacity 120ms ease, visibility 0s ${FOLD_MS}ms`,
    '& > *': {
      minWidth: 0,
      minHeight: 0,
      overflow: 'hidden',
      ...($axis === 'x' && { display: 'flex', alignItems: 'center' }),
    },
    '@media (prefers-reduced-motion: reduce)': { transition: 'none' },
  };
});

/**
 * Something that folds away to nothing, smoothly, down (`y`) or across
 * (`x`). Folded, it is hidden and inert, so it also leaves the tab order and
 * what screen readers read.
 */
export function Fold({
  open,
  axis = 'y',
  sx,
  children,
}: {
  open: boolean;
  axis?: 'x' | 'y';
  sx?: SxProps<Theme>;
  children?: ReactNode;
}) {
  return (
    <FoldBox $open={open} $axis={axis} sx={sx} inert={!open}>
      <div>{children}</div>
    </FoldBox>
  );
}
