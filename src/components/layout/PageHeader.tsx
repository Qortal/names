import type { ReactNode } from 'react';
import { styled } from '@mui/material/styles';
import { Typography } from '@mui/material';
import { headerFill } from '../../hub-theme';

/** The search's width, the same on every page. */
const SEARCH_WIDTH = 420;
/** From this header width the search fits in the middle of the title row. */
const WIDE_HEADER = 880;

const Header = styled('header', {
  shouldForwardProp: (prop) => prop !== '$sticky',
})<{ $sticky: boolean }>(({ theme, $sticky }) => ({
  // Not sticky, it still stacks above what scrolls under it.
  position: $sticky ? 'sticky' : 'relative',
  top: 0,
  zIndex: theme.zIndex.appBar - 1,
  // The layout follows the header's own width, whatever the navigation takes.
  containerType: 'inline-size',
  minHeight: 56,
  padding: theme.spacing(1, 2),
  paddingTop: `calc(${theme.spacing(1)} + var(--hub-safe-top))`,
  backgroundColor: headerFill(theme),
  backdropFilter: 'blur(12px)',
  borderBottom: `1px solid ${theme.palette.divider}`,
  [theme.breakpoints.down('sm')]: {
    padding: theme.spacing(0.75, 1.5),
    paddingTop: `calc(${theme.spacing(0.75)} + var(--hub-safe-top))`,
  },
}));

const Row = styled('div', {
  shouldForwardProp: (prop) => prop !== '$search',
})<{ $search: boolean }>(({ theme, $search }) => ({
  display: 'grid',
  alignItems: 'center',
  minHeight: 40,
  columnGap: theme.spacing(1.5),
  rowGap: theme.spacing(1),
  gridTemplateColumns: 'minmax(0, 1fr) auto',
  gridTemplateAreas: $search
    ? '"title actions" "search search"'
    : '"title actions"',
  ...($search && {
    // In the middle of the title row, the same width on every page whatever
    // its title and buttons; on a narrower header, a row of its own.
    [`@container (min-width: ${WIDE_HEADER}px)`]: {
      gridTemplateColumns: `minmax(0, 1fr) minmax(0, ${SEARCH_WIDTH}px) minmax(0, 1fr)`,
      gridTemplateAreas: '"title search actions"',
    },
  }),
}));

const Actions = styled('div')(({ theme }) => ({
  gridArea: 'actions',
  justifySelf: 'end',
  display: 'flex',
  alignItems: 'center',
  gap: theme.spacing(1),
  flexShrink: 0,
}));

interface PageHeaderProps {
  title: string;
  subtitle?: ReactNode;
  actions?: ReactNode;
  /** The page's search (PageSearch), in the same place on every page. */
  search?: ReactNode;
  /**
   * Whether it stays at the top while the page scrolls (the default), or
   * scrolls away, for a page that keeps its own bar at the top.
   */
  sticky?: boolean;
}

export function PageHeader({
  title,
  subtitle,
  actions,
  search,
  sticky = true,
}: PageHeaderProps) {
  return (
    <Header $sticky={sticky}>
      <Row $search={Boolean(search)}>
        <div style={{ gridArea: 'title', minWidth: 0 }}>
          <Typography
            component="h1"
            sx={{ fontSize: 20, fontWeight: 700, lineHeight: 1.2 }}
            noWrap
          >
            {title}
          </Typography>
          {subtitle ? (
            <Typography variant="body2" color="text.secondary" noWrap>
              {subtitle}
            </Typography>
          ) : null}
        </div>
        {search ? (
          <div data-page-search style={{ gridArea: 'search', minWidth: 0 }}>
            {search}
          </div>
        ) : null}
        {actions ? <Actions>{actions}</Actions> : null}
      </Row>
    </Header>
  );
}
