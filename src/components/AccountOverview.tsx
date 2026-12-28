import { Avatar, Box, ButtonBase, Tooltip, Typography } from '@mui/material';
import {
  alpha,
  darken,
  lighten,
  styled,
  type Theme,
} from '@mui/material/styles';
import { keyframes } from '@emotion/react';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import ContentCopyRoundedIcon from '@mui/icons-material/ContentCopyRounded';
import HistoryRoundedIcon from '@mui/icons-material/HistoryRounded';
import PersonIcon from '@mui/icons-material/Person';
import PhotoCameraRoundedIcon from '@mui/icons-material/PhotoCameraRounded';
import QrCode2RoundedIcon from '@mui/icons-material/QrCode2Rounded';
import SettingsRoundedIcon from '@mui/icons-material/SettingsRounded';
import { useAtomValue } from 'jotai';
import { showSuccess, useGlobal } from 'qapp-core';
import {
  useMemo,
  useRef,
  useState,
  type PointerEvent,
  type ReactNode,
} from 'react';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink } from 'react-router-dom';
import { useBalance } from '../hooks/useBalance';
import { useModal } from '../hooks/useModal';
import { useAvatarStatus } from '../hooks/useNamesApi';
import { usePhoneLayout, useWideLayout } from '../hooks/usePhoneLayout';
import { useReducedMotion } from '../hooks/useReducedMotion';
import {
  allSortedPendingTxsAtom,
  forSaleAtom,
  isNamePendingTx,
  namesAtom,
  namesStatusAtom,
  pendingTxsAtom,
  primaryNameAtom,
} from '../state/global/names';
import { FOLD_MS } from '../utils/fold';
import { formatQort } from '../utils/format';
import { copyText } from '../utils/openQortalLink';
import { AddressQrDialog } from './names/AddressQrDialog';
import { AvatarDialog } from './names/AvatarDialog';
import { Fold } from './names/Fold';
import { NameAvatar } from './names/NameAvatar';
import { ScrambleText } from './names/ScrambleText';
import { NameText } from './names/NameText';
import RegisterName from './RegisterName';
import { useSpokenName } from '../hooks/useSpokenName';
import { strikeNames } from '../utils/strikeNames';

/** How far the avatar leans towards the pointer, in degrees. */
const TILT_DEG = 18;

const isDark = (theme: Theme) => theme.palette.mode === 'dark';

const panelFill = (theme: Theme) =>
  theme.palette.background.elevated ?? theme.palette.background.paper;

/** The sunken fill of the name pill and the figures, as in Hub's card. */
const insetFill = (theme: Theme, hover = false) =>
  isDark(theme)
    ? alpha(theme.palette.common.black, hover ? 0.3 : 0.24)
    : alpha(theme.palette.text.primary, hover ? 0.085 : 0.06);

const insetBorder = (theme: Theme) =>
  isDark(theme)
    ? alpha(theme.palette.common.white, 0.05)
    : alpha(theme.palette.text.primary, 0.07);

/** The widest address fits one line of 0.8rem in this many pixels. */
const ADDRESS_LINE = 320;
/** And two lines of 0.68rem in this many. */
const ADDRESS_TWO_LINES = 144;

/**
 * The address in the pill, whole at every width: on one line where the pill
 * has room for any address, otherwise on two smaller ones, which fit the
 * pill's height. The slim card can't grow, so where even two lines would be
 * too narrow (a phone) it shows the address's start; the pill copies it all.
 */
const addressLines = (compact: boolean) => ({
  fontSize: '0.8rem',
  [`@container ${compact ? `(min-width: ${ADDRESS_TWO_LINES}px) and ` : ''}(max-width: ${ADDRESS_LINE - 0.02}px)`]:
    {
      whiteSpace: 'normal',
      overflowWrap: 'anywhere',
      fontSize: '0.68rem',
      lineHeight: 1.3,
    },
});

const srOnly = {
  border: 0,
  clip: 'rect(0 0 0 0)',
  height: '1px',
  margin: '-1px',
  overflow: 'hidden',
  padding: 0,
  position: 'absolute',
  whiteSpace: 'nowrap',
  width: '1px',
} as const;

const spin = keyframes`
  to { transform: rotate(1turn); }
`;

const Panel = styled('section', {
  shouldForwardProp: (prop) => prop !== '$compact',
})<{ $compact: boolean }>(({ theme, $compact }) => ({
  // The list below takes the remaining height; this card keeps its own.
  flexShrink: 0,
  position: 'relative',
  isolation: 'isolate',
  overflow: 'hidden',
  padding: $compact ? '6px 10px' : '22px 24px',
  transition: `padding ${FOLD_MS}ms ease`,
  borderRadius: 14,
  backgroundColor: panelFill(theme),
  backgroundImage: isDark(theme)
    ? 'linear-gradient(180deg, rgba(255,255,255,0.03) 0%, rgba(255,255,255,0) 55%)'
    : 'linear-gradient(180deg, rgba(255,255,255,0.7) 0%, rgba(255,255,255,0) 55%)',
  border: `1px solid ${
    isDark(theme)
      ? alpha(theme.palette.common.white, 0.082)
      : alpha(theme.palette.text.primary, 0.08)
  }`,
  boxShadow: isDark(theme)
    ? 'inset 0 1px 0 rgba(255,255,255,0.04), 0 10px 30px rgba(0,0,0,0.22)'
    : '0 1px 2px rgba(28,36,52,0.06), 0 8px 24px rgba(28,36,52,0.06)',
  // A soft glow of the accent colour along the top edge.
  '&::after': {
    content: '""',
    position: 'absolute',
    zIndex: -1,
    pointerEvents: 'none',
    left: '50%',
    top: -96,
    width: '72%',
    height: 180,
    transform: 'translateX(-50%)',
    background: `radial-gradient(closest-side, ${alpha(
      theme.palette.primary.main,
      isDark(theme) ? 0.16 : 0.14
    )}, transparent)`,
    filter: 'blur(12px)',
  },
  [theme.breakpoints.down('sm')]: { padding: $compact ? '5px 8px' : 16 },
  '@media (prefers-reduced-motion: reduce)': { transition: 'none' },
}));

const Tilt = styled('div')(({ theme }) => ({
  position: 'relative',
  width: 'fit-content',
  perspective: 600,
  '& > .frame': {
    position: 'relative',
    transform: 'rotateX(var(--tilt-x, 0deg)) rotateY(var(--tilt-y, 0deg))',
    transition: 'transform 220ms cubic-bezier(0.2, 0.7, 0.3, 1)',
  },
  '&:hover > .frame': {
    transform:
      'rotateX(var(--tilt-x, 0deg)) rotateY(var(--tilt-y, 0deg)) scale(1.06)',
  },
  // The glow behind the frame, in the accent colours, turning while hovered.
  '&::before': {
    content: '""',
    position: 'absolute',
    inset: -6,
    borderRadius: 28,
    background: `conic-gradient(from 0deg, ${theme.palette.primary.light}, ${theme.palette.primary.main}, ${theme.palette.secondary.main}, ${theme.palette.primary.light})`,
    filter: 'blur(14px)',
    opacity: 0,
    transition: 'opacity 260ms ease',
    pointerEvents: 'none',
  },
  '&:hover::before': {
    opacity: isDark(theme) ? 0.42 : 0.5,
    animation: `${spin} 6s linear infinite`,
  },
  '@media (prefers-reduced-motion: reduce)': {
    '& > .frame, &:hover > .frame': { transform: 'none', transition: 'none' },
    '&:hover::before': { animation: 'none' },
  },
}));

const Frame = styled('div', {
  shouldForwardProp: (prop) => prop !== '$compact',
})<{ $compact: boolean }>(({ theme, $compact }) => ({
  display: 'inline-flex',
  padding: 3,
  borderRadius: $compact ? 11 : 22,
  transition: `border-radius ${FOLD_MS}ms ease`,
  [theme.breakpoints.down('sm')]: { borderRadius: $compact ? 11 : 17 },
  background: isDark(theme)
    ? 'linear-gradient(180deg, rgba(255,255,255,0.062) 0%, rgba(255,255,255,0.02) 100%)'
    : 'linear-gradient(180deg, rgba(255,255,255,0.82) 0%, rgba(255,255,255,0.36) 100%)',
  backgroundColor: panelFill(theme),
  border: `1px solid ${
    isDark(theme)
      ? alpha(theme.palette.common.white, 0.08)
      : alpha(theme.palette.common.white, 0.54)
  }`,
  boxShadow: isDark(theme)
    ? '0 1px 4px rgba(0,0,0,0.16), inset 0 1px 0 rgba(255,255,255,0.05), inset 0 -1px 0 rgba(0,0,0,0.18)'
    : '0 1px 3px rgba(28,36,52,0.08), inset 0 1px 0 rgba(255,255,255,0.42)',
}));

const Pill = styled('div')(({ theme }) => ({
  display: 'flex',
  alignItems: 'center',
  gap: 2,
  flex: '1 1 auto',
  minWidth: 0,
  minHeight: 40,
  padding: 3,
  borderRadius: 11,
  backgroundColor: insetFill(theme),
  border: `1px solid ${insetBorder(theme)}`,
  boxShadow: isDark(theme)
    ? 'inset 0 1px 0 rgba(255,255,255,0.018)'
    : 'inset 0 1px 0 rgba(255,255,255,0.12)',
  transition: 'background-color 160ms ease',
  '&:hover': { backgroundColor: insetFill(theme, true) },
}));

const Tile = styled('div')(({ theme }) => ({
  minWidth: 0,
  padding: '10px 12px',
  borderRadius: 11,
  backgroundColor: insetFill(theme),
  border: `1px solid ${insetBorder(theme)}`,
  [theme.breakpoints.down('sm')]: { padding: '8px 10px' },
}));

const smallCaps = {
  fontSize: '0.66rem',
  letterSpacing: '0.05em',
  textTransform: 'uppercase',
} as const;

const iconButtonSx = (theme: Theme) => ({
  flexShrink: 0,
  width: 30,
  height: 30,
  borderRadius: '8px',
  color: theme.palette.text.secondary,
  transition: 'background-color 140ms ease, color 140ms ease',
  '&:hover, &.Mui-focusVisible': {
    color: theme.palette.text.primary,
    backgroundColor: alpha(theme.palette.text.primary, 0.08),
  },
  '&.Mui-focusVisible': {
    outline: `2px solid ${theme.palette.primary.main}`,
    outlineOffset: 1,
  },
});

/** The raised buttons beside the pill: Settings, the name history and New name. */
const squareButtonSx = (theme: Theme) => ({
  flexShrink: 0,
  position: 'relative' as const,
  width: 40,
  height: 40,
  borderRadius: '12px',
  color: theme.palette.text.primary,
  background: isDark(theme)
    ? lighten(panelFill(theme), 0.07)
    : darken(panelFill(theme), 0.035),
  border: `1px solid ${insetBorder(theme)}`,
  boxShadow: isDark(theme)
    ? 'inset 0 1px 0 rgba(255,255,255,0.075), inset 0 -1px 0 rgba(0,0,0,0.44), 0 4px 8px rgba(0,0,0,0.17)'
    : 'inset 0 1px 0 rgba(255,255,255,0.86), inset 0 -1px 0 rgba(104,116,140,0.22), 0 4px 8px rgba(94,108,132,0.11)',
  transition: 'transform 90ms ease, filter 120ms ease, box-shadow 140ms ease',
  '&:hover': { filter: 'brightness(1.08)' },
  '&:active': { transform: 'scale(0.97)' },
  '&.Mui-focusVisible': {
    outline: `2px solid ${theme.palette.primary.main}`,
    outlineOffset: 2,
  },
});

/** At most `max` names, then how many more there are. */
function nameList(names: string[], more: (count: number) => string, max = 3) {
  if (names.length <= max) return names.join(' · ');
  return `${names.slice(0, max).join(' · ')} ${more(names.length - max)}`;
}

function Stat({
  label,
  value,
  names,
  listed = [],
  wide = false,
}: {
  label: string;
  value: ReactNode;
  names?: string;
  /** The names in `names`, each struck if it hides characters. */
  listed?: string[];
  /** A row of its own on a phone (the balance's eight decimals need it). */
  wide?: boolean;
}) {
  return (
    <Tile sx={wide ? { gridColumn: { xs: '1 / -1', sm: 'auto' } } : undefined}>
      <Typography
        component="dt"
        color="text.secondary"
        sx={{ ...smallCaps, lineHeight: 1.6 }}
      >
        {label}
      </Typography>
      <Typography
        component="dd"
        sx={{
          m: 0,
          fontWeight: 700,
          fontSize: 18,
          lineHeight: 1.3,
          fontVariantNumeric: 'tabular-nums',
          whiteSpace: 'nowrap',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
        }}
      >
        {value}
      </Typography>
      {names ? (
        <Typography
          component="dd"
          variant="body2"
          color="text.secondary"
          noWrap
          title={names}
          sx={{ m: 0 }}
        >
          {strikeNames(names, listed)}
        </Typography>
      ) : null}
    </Tile>
  );
}

/** The mark on the avatar's corner that says a click changes it. */
function CameraBadge() {
  return (
    <Box
      component="span"
      aria-hidden
      sx={(theme) => ({
        position: 'absolute',
        right: -6,
        bottom: -6,
        width: 26,
        height: 26,
        borderRadius: '50%',
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: theme.palette.primary.main,
        color: theme.palette.primary.contrastText,
        border: `2px solid ${panelFill(theme)}`,
        boxShadow: '0 2px 6px rgba(0,0,0,0.25)',
        pointerEvents: 'none',
      })}
    >
      <PhotoCameraRoundedIcon sx={{ fontSize: 14 }} />
    </Box>
  );
}

/** The avatar in a rounded frame that leans towards the pointer, glowing while hovered. */
function AvatarFrame({
  children,
  compact,
}: {
  children: ReactNode;
  compact: boolean;
}) {
  const reduce = useReducedMotion();
  const ref = useRef<HTMLDivElement>(null);
  const lean = (event: PointerEvent<HTMLDivElement>) => {
    const box = ref.current;
    if (!box || reduce || event.pointerType !== 'mouse') return;
    const rect = box.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const x = (event.clientX - rect.left) / rect.width - 0.5;
    const y = (event.clientY - rect.top) / rect.height - 0.5;
    box.style.setProperty('--tilt-x', `${(-y * TILT_DEG).toFixed(2)}deg`);
    box.style.setProperty('--tilt-y', `${(x * TILT_DEG).toFixed(2)}deg`);
  };
  const settle = () => {
    ref.current?.style.removeProperty('--tilt-x');
    ref.current?.style.removeProperty('--tilt-y');
  };
  return (
    <Tilt ref={ref} onPointerMove={lean} onPointerLeave={settle}>
      <Frame className="frame" $compact={compact}>
        {children}
      </Frame>
    </Tilt>
  );
}

/**
 * The account at a glance, in the look of Hub's own account card: the
 * primary name's avatar, the name in a pill that turns into the address
 * while hovered or focused (it copies the address), the address as a QR
 * code, Settings, a way to the name history and New name, and what the
 * account holds.
 */
export function AccountOverview({
  compact = false,
  history = false,
  newName = false,
}: {
  /** Folded to one slim row (avatar, name, balance, Settings) while the list scrolls. */
  compact?: boolean;
  /** The account gave, got, sold or bought names: a way to their history. */
  history?: boolean;
  /**
   * New name, after Settings and the history: with its label from 1200 px,
   * an icon below that, and on a phone up on the title row with the others.
   */
  newName?: boolean;
}) {
  const { t } = useTranslation(['core']);
  const cap = { postProcess: 'capitalizeFirstChar' };
  const { auth } = useGlobal();
  const address = auth?.address ?? '';
  const balance = useBalance();
  const primaryName = useAtomValue(primaryNameAtom);
  const names = useAtomValue(namesAtom);
  const status = useAtomValue(namesStatusAtom);
  const forSale = useAtomValue(forSaleAtom);
  const pending = useAtomValue(allSortedPendingTxsAtom);
  const pendingTxs = useAtomValue(pendingTxsAtom);
  const hasAvatar = useAvatarStatus(primaryName || undefined);
  const avatarModal = useModal<{ name: string; hasAvatar: boolean }>();
  const spoken = useSpokenName();
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [showQr, setShowQr] = useState(false);
  const phone = usePhoneLayout();
  const labelled = useWideLayout();
  // Folded, as tall as the pill and Settings beside it (40 with its frame).
  const avatarSize = compact ? 32 : phone ? 60 : 88;
  const avatarRadius = compact ? '8px' : avatarSize > 60 ? '19px' : '14px';
  const avatarMotion = {
    transition: `width ${FOLD_MS}ms ease, height ${FOLD_MS}ms ease, border-radius ${FOLD_MS}ms ease`,
    '@media (prefers-reduced-motion: reduce)': { transition: 'none' },
  };

  const ownedForSale = useMemo(() => {
    const listed = new Set(forSale.map((item) => item.name));
    return names.map((item) => item.name).filter((name) => listed.has(name));
  }, [names, forSale]);

  const pendingNames = useMemo(
    () => [...new Set(pending.map((tx) => tx.name))],
    [pending]
  );

  if (!address) return null;

  const loaded = status === 'ready';
  const compactBalance =
    balance === null || balance === undefined
      ? '…'
      : phone
        ? Number(balance).toLocaleString(undefined, {
            maximumFractionDigits: 2,
          })
        : formatQort(balance);
  const more = (count: number) => t('core:overview.more', { count });
  // The address shows in place of the name while the pill is pointed at or focused.
  const revealed = Boolean(primaryName) && (hovered || focused);
  const showsAddress = revealed || !primaryName;
  const copy = async () => {
    if (await copyText(address)) showSuccess(t('core:settings.copied', cap));
  };
  // The avatar is the primary name's: it changes as the row's button does,
  // once the check says whether there is one, and not while the name has a
  // transaction pending.
  const canChangeAvatar =
    Boolean(primaryName) &&
    hasAvatar !== undefined &&
    !isNamePendingTx(primaryName, pendingTxs);
  const settingsButton = (
    <Tooltip title={t('core:header.settings', cap)}>
      <ButtonBase
        component={RouterLink}
        to="/settings"
        aria-label={t('core:header.settings', cap)}
        sx={squareButtonSx}
      >
        <SettingsRoundedIcon sx={{ fontSize: '1.1rem' }} />
      </ButtonBase>
    </Tooltip>
  );
  // Closed, it takes back its gap; its ring reaches 4 px out (offset 2, width 2).
  const historyButton = (open: boolean) => (
    <Fold
      axis="x"
      open={open}
      bleed={4}
      sx={{ flexShrink: 0, ml: open ? 0 : -1 }}
    >
      {history ? (
        <Tooltip title={t('core:history.title', cap)}>
          <ButtonBase
            component={RouterLink}
            to="/history"
            aria-label={t('core:history.title', cap)}
            sx={squareButtonSx}
          >
            <HistoryRoundedIcon sx={{ fontSize: '1.15rem' }} />
          </ButtonBase>
        </Tooltip>
      ) : null}
    </Fold>
  );
  const withLabel = labelled && !phone;
  // The pill keeps 410 px, room for the whole address, beside the buttons
  // after it: 40 px each and the gap, New name's label 120 px.
  const besidePill =
    48 + (history ? 48 : 0) + (newName ? (withLabel ? 128 : 48) : 0);
  const newNameButton = newName ? (
    <RegisterName
      iconOnly={!withLabel}
      renderButton={({ onClick, disabled }) => (
        <ButtonBase
          onClick={onClick}
          disabled={disabled}
          aria-label={withLabel ? undefined : t('core:actions.new_name', cap)}
          sx={(theme) => ({
            ...squareButtonSx(theme),
            color: theme.palette.primary.main,
            ...(withLabel && {
              width: 'auto',
              gap: '6px',
              padding: '0 14px 0 10px',
              fontSize: '0.86rem',
              fontWeight: 600,
              whiteSpace: 'nowrap',
            }),
            '&.Mui-disabled': { opacity: 0.45 },
          })}
        >
          <AddRoundedIcon sx={{ fontSize: '1.2rem' }} />
          {withLabel ? t('core:actions.new_name', cap) : null}
        </ButtonBase>
      )}
    />
  ) : null;

  const title = (
    <Typography
      id="overview-title"
      component="h2"
      sx={{
        flex: 1,
        minWidth: 0,
        m: 0,
        fontSize: '0.95rem',
        fontWeight: 560,
        letterSpacing: '-0.01em',
        textAlign: { xs: 'left', sm: 'center' },
      }}
    >
      {t('core:overview.title', cap)}
    </Typography>
  );

  const changeAvatar = () => {
    // Closing the dialog rejects; there is nothing to do then.
    avatarModal
      .show({ name: primaryName, hasAvatar: Boolean(hasAvatar) })
      .catch(() => {});
  };

  return (
    <Panel
      aria-labelledby="overview-title"
      $compact={compact}
      data-compact={compact ? '' : undefined}
    >
      {phone ? (
        // On a phone the title and the buttons make a row of their own over
        // the avatar, so the pill keeps its row. The history folds with it
        // too: an open fold inside would show through.
        <Fold open={!compact} bleed={4}>
          <Box
            sx={{ display: 'flex', alignItems: 'center', gap: 1, pb: '12px' }}
          >
            {title}
            {settingsButton}
            {historyButton(history && !compact)}
            {newNameButton}
          </Box>
        </Fold>
      ) : null}
      <Box
        sx={{
          display: 'grid',
          alignItems: 'center',
          gap: compact ? '10px' : { xs: '12px', sm: '16px' },
          gridTemplateColumns: compact
            ? '40px minmax(0, 1fr)'
            : { xs: '68px minmax(0, 1fr)', sm: '104px minmax(0, 1fr)' },
          transition: `grid-template-columns ${FOLD_MS}ms ease, gap ${FOLD_MS}ms ease`,
          '@media (prefers-reduced-motion: reduce)': { transition: 'none' },
        }}
      >
        <Box sx={{ justifySelf: 'center' }}>
          {primaryName ? (
            <ButtonBase
              aria-label={spoken(
                t('core:avatar.change_for', { name: primaryName, ...cap }),
                [primaryName]
              )}
              aria-haspopup="dialog"
              disabled={!canChangeAvatar}
              onClick={changeAvatar}
              sx={(theme) => ({
                borderRadius: compact ? '11px' : '22px',
                '&.Mui-focusVisible': {
                  outline: `2px solid ${theme.palette.primary.main}`,
                  outlineOffset: 3,
                },
              })}
            >
              <AvatarFrame compact={compact}>
                <NameAvatar
                  name={primaryName}
                  size={avatarSize}
                  viewable={false}
                  sx={{ borderRadius: avatarRadius, ...avatarMotion }}
                />
                {canChangeAvatar && !compact ? <CameraBadge /> : null}
              </AvatarFrame>
            </ButtonBase>
          ) : (
            <AvatarFrame compact={compact}>
              <Avatar
                aria-hidden
                variant="rounded"
                sx={(theme) => ({
                  ...avatarMotion,
                  width: avatarSize,
                  height: avatarSize,
                  borderRadius: avatarRadius,
                  bgcolor: isDark(theme) ? '#636772' : '#E7DED0',
                  color: isDark(theme) ? '#1D2126' : 'text.secondary',
                })}
              >
                <PersonIcon sx={{ fontSize: avatarSize / 2 }} />
              </Avatar>
            </AvatarFrame>
          )}
        </Box>
        <Box
          sx={{
            display: 'flex',
            justifyContent: 'center',
            minWidth: 0,
            pl: compact ? 0 : { sm: 1.5 },
            transition: `padding ${FOLD_MS}ms ease`,
            '@media (prefers-reduced-motion: reduce)': { transition: 'none' },
          }}
        >
          <Box
            sx={{
              display: 'flex',
              flexDirection: 'column',
              rowGap: compact ? 0 : 1,
              // Folded, the row runs the card's width, so the pill between
              // the avatar and the balance has room for the name and for the
              // whole address it turns into.
              transition: `row-gap ${FOLD_MS}ms ease, max-width ${FOLD_MS}ms ease`,
              '@media (prefers-reduced-motion: reduce)': { transition: 'none' },
              width: '100%',
              maxWidth: compact ? '100%' : Math.max(478, 410 + besidePill),
              minWidth: 0,
            }}
          >
            {phone ? null : <Fold open={!compact}>{title}</Fold>}
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
              <Pill
                onMouseEnter={() => setHovered(true)}
                onMouseLeave={() => setHovered(false)}
              >
                <ButtonBase
                  onClick={copy}
                  onFocus={() => setFocused(true)}
                  onBlur={() => setFocused(false)}
                  title={t('core:settings.copy_address', cap)}
                  sx={(theme) => ({
                    flex: '1 1 auto',
                    // What addressLines measures.
                    containerType: 'inline-size',
                    minWidth: 0,
                    minHeight: 32,
                    justifyContent: 'flex-start',
                    px: 1,
                    borderRadius: '8px',
                    font: 'inherit',
                    fontSize: '0.86rem',
                    fontWeight: 560,
                    color: theme.palette.text.primary,
                    textAlign: 'left',
                    '&.Mui-focusVisible': {
                      outline: `2px solid ${theme.palette.primary.main}`,
                      outlineOffset: 1,
                    },
                  })}
                >
                  <Box
                    component="span"
                    aria-hidden
                    sx={{
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                      ...(showsAddress && addressLines(compact)),
                    }}
                  >
                    {revealed ? (
                      <ScrambleText key={address} text={address} />
                    ) : primaryName ? (
                      <NameText name={primaryName} />
                    ) : (
                      address
                    )}
                  </Box>
                  <Box component="span" sx={srOnly}>
                    {primaryName
                      ? `${spoken(primaryName)}, ${address}`
                      : address}
                  </Box>
                </ButtonBase>
                {/* On a slim phone card the pill itself still copies. */}
                <Fold
                  axis="x"
                  open={!(compact && phone)}
                  bleed={3}
                  // Folded, it takes back the pill's gap before it too.
                  // Never squeezed by the address shown in the pill, which would
                  // move the buttons from under the pointer.
                  sx={{ flexShrink: 0, ml: compact && phone ? '-2px' : 0 }}
                >
                  <Tooltip title={t('core:overview.show_qr', cap)}>
                    <ButtonBase
                      aria-label={t('core:overview.show_qr', cap)}
                      aria-haspopup="dialog"
                      onClick={() => setShowQr(true)}
                      sx={iconButtonSx}
                    >
                      <QrCode2RoundedIcon sx={{ fontSize: '1.05rem' }} />
                    </ButtonBase>
                  </Tooltip>
                  <Tooltip title={t('core:settings.copy_address', cap)}>
                    <ButtonBase
                      aria-label={t('core:settings.copy_address', cap)}
                      onClick={copy}
                      sx={iconButtonSx}
                    >
                      <ContentCopyRoundedIcon sx={{ fontSize: '0.98rem' }} />
                    </ButtonBase>
                  </Tooltip>
                </Fold>
              </Pill>
              <Fold
                axis="x"
                open={compact}
                // Open only on the slim card; closed, it takes back its gap.
                sx={{ flexShrink: 0, ml: compact ? 0 : -1 }}
              >
                {/* Only while folded, or the balance would be there twice. */}
                {compact ? (
                  <Typography
                    component="span"
                    sx={{
                      px: 0.5,
                      fontWeight: 700,
                      fontSize: '0.9rem',
                      fontVariantNumeric: 'tabular-nums',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    <Box component="span" sx={srOnly}>
                      {`${t('core:overview.balance', cap)}: `}
                    </Box>
                    {compactBalance}{' '}
                    <Box
                      component="span"
                      sx={{ fontSize: 11, fontWeight: 600 }}
                    >
                      QORT
                    </Box>
                  </Typography>
                ) : null}
              </Fold>
              {phone ? (
                // Up on the title row; folded, Settings comes down here.
                <Fold
                  axis="x"
                  open={compact}
                  bleed={4}
                  sx={{ flexShrink: 0, ml: compact ? 0 : -1 }}
                >
                  {settingsButton}
                </Fold>
              ) : (
                <>
                  {settingsButton}
                  {historyButton(history && !compact)}
                  {newNameButton}
                </>
              )}
            </Box>
            <Fold open={!compact}>
              <Typography
                color="text.secondary"
                sx={{ ...smallCaps, textAlign: { xs: 'left', sm: 'center' } }}
              >
                {t('core:overview.name_and_address', cap)}
              </Typography>
            </Fold>
          </Box>
        </Box>
      </Box>
      <Fold open={!compact}>
        <Box
          component="dl"
          sx={{
            m: 0,
            mt: '18px',
            display: 'grid',
            gap: 1,
            gridTemplateColumns: {
              xs: 'repeat(3, minmax(0, 1fr))',
              sm: 'minmax(0, 1.6fr) repeat(3, minmax(0, 1fr))',
            },
          }}
        >
          <Stat
            wide
            label={t('core:overview.balance', cap)}
            value={
              <>
                {balance === null || balance === undefined
                  ? '…'
                  : formatQort(balance)}{' '}
                <Box component="span" sx={{ fontSize: 13, fontWeight: 600 }}>
                  QORT
                </Box>
              </>
            }
          />
          <Stat
            label={t('core:overview.names', cap)}
            value={loaded ? names.length : '…'}
          />
          <Stat
            label={t('core:names.for_sale', cap)}
            value={loaded ? ownedForSale.length : '…'}
            names={nameList(ownedForSale, more)}
            listed={ownedForSale}
          />
          <Stat
            label={t('core:names.pending', cap)}
            value={pending.length}
            names={nameList(pendingNames, more)}
            listed={pendingNames}
          />
        </Box>
      </Fold>
      {avatarModal.isShow ? (
        <AvatarDialog modalFunctionsAvatar={avatarModal} />
      ) : null}
      {showQr ? (
        <AddressQrDialog
          address={address}
          name={primaryName || null}
          onClose={() => setShowQr(false)}
        />
      ) : null}
    </Panel>
  );
}
