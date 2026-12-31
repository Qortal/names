import {
  Box,
  Button,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  IconButton,
  ListItemIcon,
  ListItemText,
  Menu,
  MenuItem,
  Tooltip,
  Typography,
} from '@mui/material';
import { useAtom, useAtomValue } from 'jotai';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { styled } from '@mui/material/styles';
import {
  forSaleAtom,
  comingNamesAtom,
  isNamePendingTx,
  nameBusyAtom,
  Names,
  pendingTxsAtom,
} from '../../state/global/names';
import PersonIcon from '@mui/icons-material/Person';
import { AvatarDialog } from '../names/AvatarDialog';
import { NameAvatar } from '../names/NameAvatar';
import { useBalance } from '../../hooks/useBalance';
import { useModal } from '../../hooks/useModal';
import { showError, Spacer, useGlobal } from 'qapp-core';
import { useNameAction } from '../../hooks/useNameAction';
import { useNameSale } from '../../hooks/useNameSale';
import { Availability } from '../../interfaces';
import { useNameAvailability } from '../../hooks/useNameAvailability';
import { useAvatarStatuses, useUnitFee } from '../../hooks/useNamesApi';
import { NameField } from '../names/NameField';
import { CostSummary } from '../names/CostSummary';
import { useTranslation } from 'react-i18next';
import { Virtuoso } from 'react-virtuoso';
import type { MouseEvent, ReactElement, ReactNode } from 'react';
import MoreVertIcon from '@mui/icons-material/MoreVert';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import SellOutlinedIcon from '@mui/icons-material/SellOutlined';
import RemoveShoppingCartOutlinedIcon from '@mui/icons-material/RemoveShoppingCartOutlined';
import AccountCircleOutlinedIcon from '@mui/icons-material/AccountCircleOutlined';
import BadgeOutlinedIcon from '@mui/icons-material/BadgeOutlined';
import CardGiftcardOutlinedIcon from '@mui/icons-material/CardGiftcardOutlined';
import GavelOutlinedIcon from '@mui/icons-material/GavelOutlined';
import { GiveNameDialog } from '../gifts/GiveNameDialog';
import type { ListStatus } from '../../state/global/names';
import type { NameAuction } from '../../api/auctions';
import { useAuctionTimeText } from '../../hooks/useAuctionStanding';
import { useMyAuctions } from '../../hooks/useMyAuctions';
import { useNow } from '../../hooks/useNow';
import { usePhoneLayout } from '../../hooks/usePhoneLayout';
import { usePrimaryForSale } from '../../hooks/usePrimaryForSale';
import { scheduledPhase } from '../../utils/auctionRules';
import { sortMyNames, type MyNamesSort } from '../../utils/myNamesSort';
import { formatQort } from '../../utils/format';
import { SaleDialog } from '../market/SaleDialog';
import { Fold } from '../names/Fold';
import { STICKY_CARD_HEIGHT } from '../../hooks/useStickyHeights';
import {
  EmptyState,
  ErrorState,
  ListCard,
  Row,
  RowActions,
  RowMain,
  RowMeta,
  RowSkeletons,
  RowTitle,
} from '../names/ListStates';
import { PrimaryNameWarning } from '../names/SellDialogs';
import { SignInButton } from '../SignInButton';
import { strikeNames } from '../../utils/strikeNames';
import { NameText } from '../names/NameText';

interface NameRow {
  name: string;
  isPrimary: boolean;
  isSelling: boolean;
  salePrice?: number;
  /** A transaction from this session for this name is waiting for a block. */
  pending: boolean;
  /** undefined while the batched avatar check is still running. */
  hasAvatar: boolean | undefined;
  /** The account's auction of the name, running or ended within a week. */
  auction: NameAuction | null;
}

/**
 * The primary name and the toolbar: they stay at the top while the page
 * scrolls, just under the account card, and the names scroll under them.
 */
const Head = styled('div')(({ theme }) => ({
  position: 'sticky',
  top: `var(${STICKY_CARD_HEIGHT}, 0px)`,
  zIndex: 2,
  backgroundColor: theme.palette.background.paper,
}));

/** How long the reason stays after a tap: long enough to read it. */
const WHY_TOUCH_MS = 6_000;

/** Why the button inside is off, on hover or on a tap. */
function Reason({
  reason,
  children,
}: {
  reason: string;
  children: ReactElement;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Tooltip
      title={reason}
      arrow
      open={open}
      onOpen={() => setOpen(true)}
      onClose={() => setOpen(false)}
      leaveTouchDelay={WHY_TOUCH_MS}
    >
      {/* A button that is off has no events of its own. The tooltip's own
          touch handling needs a long press; a tap ends in a click. */}
      <Box
        component="span"
        onClick={() => setOpen(true)}
        sx={{ display: 'inline-flex' }}
      >
        {children}
      </Box>
    </Tooltip>
  );
}

/** A row's button, with the reason while there is one why it is off. */
function WhyOff({
  reason,
  children,
}: {
  /** Null when the row itself tells, or the button is on. */
  reason: string | null;
  children: ReactElement;
}) {
  return reason === null ? (
    children
  ) : (
    <Reason reason={reason}>{children}</Reason>
  );
}

const MENU_WHY_ID = 'name-menu-why';

interface NameTableProps {
  names: Names[];
  primaryName: string;
  // Every name the account owns. `names` may be filtered, and the guards on
  // the primary name depend on how many names the account really has.
  totalNames: number;
  status: ListStatus;
  filter: string;
  signedIn: boolean;
  onRetry: () => void;
  registerAction?: ReactNode;
  /** Shown under the primary name, above the other names. */
  toolbar?: ReactNode;
  /** The order of the names under the primary one. */
  sort?: MyNamesSort;
  /**
   * The element the page scrolls in, which scrolls the names too: null when
   * the window scrolls, undefined while the page hasn't found it yet.
   */
  scrollParent?: HTMLElement | null;
  /**
   * Given the head (the primary name and the toolbar), which stays at the
   * top, under the account card, while the names scroll under it.
   */
  headRef?: (el: HTMLDivElement | null) => void;
  /**
   * The account card above is folded to its slim bar, which shows the
   * primary name: its row folds away too, until the names are back at the top.
   */
  compact?: boolean;
  /** Names offered to someone (open or on sale for them), by who it's for. */
  giftOffers?: Record<string, string>;
  onGiftSent?: () => void;
}

export const NameTable = ({
  names,
  primaryName,
  totalNames,
  status,
  filter,
  signedIn,
  onRetry,
  registerAction,
  toolbar,
  sort = 'oldest',
  scrollParent,
  headRef,
  compact = false,
  giftOffers = {},
  onGiftSent,
}: NameTableProps) => {
  const { auth } = useGlobal();
  const address = auth?.address || '';
  const [namesForSale] = useAtom(forSaleAtom);
  const [pendingTxs] = useAtom(pendingTxsAtom);
  const isBusy = useAtomValue(nameBusyAtom);
  // The names on their way count for the guards on the primary name too.
  const hasOthers = totalNames + useAtomValue(comingNamesAtom) > 1;
  const send = useNameAction();
  const { t } = useTranslation(['core']);
  const cap = { postProcess: 'capitalizeFirstChar' };
  const phone = usePhoneLayout();
  const [menu, setMenu] = useState<{
    anchor: HTMLElement;
    row: NameRow;
  } | null>(null);

  const [giving, setGiving] = useState<string | null>(null);
  const [viewing, setViewing] = useState<NameAuction | null>(null);
  const myAuctions = useMyAuctions(address);
  const now = useNow(60_000, myAuctions.size > 0, myAuctions);
  const auctionTime = useAuctionTimeText();
  const primaryForSale = usePrimaryForSale();
  const modalFunctionsUpdateName = useModal<{ name: string }>();
  const modalFunctionsAvatar = useModal<{ name: string; hasAvatar: boolean }>();
  const modalFunctionsGivePrimary = useModal<{ name: string }>();
  const sale = useNameSale();

  const nameStrings = useMemo(() => names.map((item) => item.name), [names]);
  const avatarStatuses = useAvatarStatuses(nameStrings);

  const rows = useMemo<NameRow[]>(() => {
    const priceByName = new Map(
      namesForSale.map((item) => [item.name, item.salePrice])
    );
    return names.map((item) => ({
      name: item.name,
      isPrimary: item.name === primaryName,
      isSelling: priceByName.has(item.name),
      salePrice: priceByName.get(item.name),
      pending: isBusy(item.name),
      hasAvatar: avatarStatuses[item.name],
      auction: myAuctions.get(item.name) ?? null,
    }));
  }, [names, namesForSale, primaryName, isBusy, avatarStatuses, myAuctions]);

  const head = useRef<HTMLDivElement | null>(null);
  const setHead = useCallback(
    (el: HTMLDivElement | null) => {
      head.current = el;
      headRef?.(el);
    },
    [headRef]
  );
  // A new order or search starts from the top of the list: scrolled past it,
  // the page goes back up until the first name is just under the head.
  const listStart = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const page = scrollParent ?? document.scrollingElement;
    if (!head.current || !listStart.current || !page) return;
    const hidden =
      head.current.getBoundingClientRect().bottom -
      listStart.current.getBoundingClientRect().top;
    if (hidden > 0) page.scrollTop -= hidden;
  }, [sort, filter, scrollParent]);

  // The primary name stays on top; the names under it follow the chosen sort.
  const { pinned, others } = useMemo(() => {
    const primary = rows.find((row) => row.isPrimary);
    const rest = primary ? rows.filter((row) => row !== primary) : rows;
    const onSale = new Set(
      rest.filter((row) => row.isSelling || row.auction).map((row) => row.name)
    );
    return {
      pinned: primary,
      others: sortMyNames(rest, sort, {
        avatars: avatarStatuses,
        forSale: onSale,
      }),
    };
  }, [rows, sort, avatarStatuses]);

  // The row buttons and the phone menu share these.
  const handleUpdate = async (name: string) => {
    if (name === primaryName && hasOthers) {
      showError(
        t('core:update_name.responses.error_primary', {
          postProcess: 'capitalizeFirstChar',
        })
      );
      return;
    }
    // A cancelled dialog rejects: there is nothing to do then.
    const newName = await modalFunctionsUpdateName
      .show({ name })
      .catch(() => null);
    if (typeof newName === 'string')
      await send({ action: 'UPDATE_NAME', newName, oldName: name });
  };

  // Selling and taking off sale are shared with Names for sale.
  const handleSell = (name: string) => sale.sell(name, primaryName, totalNames);
  const handleCancel = (name: string) => sale.cancel(name);

  // Giving the primary name takes the same warning as selling it.
  const handleGive = async (name: string) => {
    try {
      if (name === primaryName) await modalFunctionsGivePrimary.show({ name });
    } catch {
      // A cancelled dialog rejects: nothing went wrong.
      return;
    }
    setGiving(name);
  };

  // Closing the dialog rejects; there is nothing to do then.
  const openAvatar = (row: NameRow) =>
    modalFunctionsAvatar
      .show({ name: row.name, hasAvatar: Boolean(row.hasAvatar) })
      .catch(() => {});

  // Core refuses UPDATE_NAME and SELL_NAME for the primary name while the
  // account owns other names, and refuses to rename a name that is for sale.
  // Nothing can start on a name while one of its transactions is pending.
  // A name in an auction stays as bidders saw it until the auction is ended
  // or closed, or the winner has it.
  const primaryLocked = (row: NameRow) => row.isPrimary && hasOthers;
  const lockedReason = (row: NameRow) =>
    primaryLocked(row) ? t('core:names.primary_locked', cap) : null;
  const canUpdate = (row: NameRow) =>
    !primaryLocked(row) && !row.isSelling && !row.pending && !row.auction;
  const canSell = (row: NameRow) =>
    !row.isSelling && !primaryLocked(row) && !row.pending && !row.auction;
  const canCancel = (row: NameRow) => row.isSelling && !row.pending;
  // Giving a name takes a SELL_NAME too, so the primary one can be given only
  // when it is the account's only name. The offer is published under the
  // primary name. One offer at a time, and none while it is for sale.
  const canGive = (row: NameRow) =>
    !!primaryName &&
    !primaryLocked(row) &&
    !row.isSelling &&
    !row.pending &&
    !row.auction &&
    giftOffers[row.name] === undefined;
  const auctionText = (auction: NameAuction) => {
    const phase = scheduledPhase(auction.terms, now);
    return phase === 'ended'
      ? t('core:names.auction_ended', cap)
      : `${t('core:names.in_auction', cap)} · ${auctionTime(
          phase,
          auction.terms.start,
          auction.terms.end,
          now
        )}`;
  };
  const canAvatar = (row: NameRow) =>
    row.hasAvatar !== undefined && !row.pending;
  const avatarLabel = (row: NameRow) =>
    row.hasAvatar === undefined ? (
      <CircularProgress size={12} aria-label={t('core:names.pending', cap)} />
    ) : row.hasAvatar ? (
      t('core:actions.update_avatar', cap)
    ) : (
      t('core:actions.set_avatar', cap)
    );

  const renderRow = (row: NameRow) => (
    // Lit while its phone menu is open, as a hovered row is.
    <Row data-active={menu?.row.name === row.name ? '' : undefined}>
      <NameAvatar name={row.name} />
      <RowMain>
        <Box
          sx={{
            display: 'flex',
            alignItems: 'center',
            gap: 0.75,
            flexWrap: 'wrap',
          }}
        >
          <RowTitle>
            <NameText name={row.name} />
          </RowTitle>
          {row.isPrimary ? (
            <Tooltip title={t('core:tooltips.primary_name', cap)} arrow>
              <Chip
                size="small"
                color="success"
                variant="outlined"
                icon={<PersonIcon />}
                label={t('core:names.primary', cap)}
                // The lighter or darker green reads at 4.5:1 on every theme's
                // paper; success.main does not on Hub 2.0's dark grey.
                sx={(theme) => ({
                  color:
                    theme.palette.mode === 'dark'
                      ? theme.palette.success.light
                      : theme.palette.success.dark,
                  '& .MuiChip-icon': { color: 'inherit' },
                })}
              />
            </Tooltip>
          ) : null}
        </Box>
        {row.auction ? <RowMeta>{auctionText(row.auction)}</RowMeta> : null}
        {row.isSelling ? (
          <RowMeta>
            {t('core:names.for_sale', cap)}
            {row.salePrice !== undefined
              ? ` · ${formatQort(row.salePrice)} QORT`
              : ''}
          </RowMeta>
        ) : null}
        {row.pending ? (
          <RowMeta>{t('core:names.pending', cap)}…</RowMeta>
        ) : null}
        {giftOffers[row.name] !== undefined ? (
          <RowMeta>
            {strikeNames(
              t('core:gift.offered_to', {
                recipient: giftOffers[row.name],
                ...cap,
              }),
              [giftOffers[row.name]]
            )}
          </RowMeta>
        ) : null}
      </RowMain>
      {phone ? (
        <IconButton
          aria-label={t('core:names.more_actions', cap)}
          aria-haspopup="menu"
          onClick={(event: MouseEvent<HTMLElement>) =>
            setMenu({ anchor: event.currentTarget, row })
          }
        >
          <MoreVertIcon />
        </IconButton>
      ) : (
        <RowActions>
          <WhyOff reason={lockedReason(row)}>
            <Button
              variant="outlined"
              size="small"
              disabled={!canUpdate(row)}
              onClick={() => handleUpdate(row.name)}
            >
              {t('core:actions.update', cap)}
            </Button>
          </WhyOff>
          {row.auction ? (
            <Button
              size="small"
              variant="outlined"
              startIcon={<GavelOutlinedIcon />}
              onClick={() => setViewing(row.auction)}
              aria-haspopup="dialog"
            >
              {t('core:market.view_auction', cap)}
            </Button>
          ) : !row.isSelling ? (
            <WhyOff reason={lockedReason(row)}>
              <Button
                size="small"
                variant="outlined"
                onClick={() => handleSell(row.name)}
                disabled={!canSell(row)}
              >
                {t('core:actions.sell', cap)}
              </Button>
            </WhyOff>
          ) : (
            <Button
              color="error"
              size="small"
              onClick={() => handleCancel(row.name)}
              variant="contained"
              disabled={!canCancel(row)}
            >
              {t('core:actions.cancel_sell', cap)}
            </Button>
          )}
          <Button
            variant="outlined"
            size="small"
            disabled={!canAvatar(row)}
            onClick={() => openAvatar(row)}
          >
            {avatarLabel(row)}
          </Button>
          <WhyOff reason={lockedReason(row)}>
            <Button
              variant="outlined"
              size="small"
              disabled={!canGive(row)}
              onClick={() => void handleGive(row.name)}
              aria-haspopup="dialog"
            >
              {t('core:gift.give_short', cap)}
            </Button>
          </WhyOff>
        </RowActions>
      )}
    </Row>
  );

  let body: ReactNode;
  if (!signedIn) {
    body = (
      <EmptyState
        icon={<BadgeOutlinedIcon />}
        title={t('core:names.sign_in', cap)}
        action={<SignInButton />}
      />
    );
  } else if (status !== 'ready' && status !== 'error' && totalNames === 0) {
    body = <RowSkeletons rows={3} />;
  } else if (status === 'error' && totalNames === 0) {
    body = (
      <ErrorState
        message={t('core:names.error', cap)}
        retryLabel={t('core:actions.retry', cap)}
        onRetry={onRetry}
      />
    );
  } else if (totalNames === 0) {
    body = (
      <EmptyState
        icon={<BadgeOutlinedIcon />}
        title={t('core:names.empty_title', cap)}
        hint={t('core:names.empty_hint', cap)}
        action={registerAction}
      />
    );
  } else {
    // The primary name and the toolbar stay put; the other names scroll with
    // the page, once it is known what scrolls it.
    let list: ReactNode = null;
    if (others.length > 0 && scrollParent !== undefined) {
      list = (
        <Virtuoso
          data={others}
          customScrollParent={scrollParent ?? undefined}
          useWindowScroll={scrollParent === null}
          // The card folding above moves the names up without a scroll;
          // names already drawn below the screen fill the room at once.
          increaseViewportBy={{ top: 200, bottom: 600 }}
          computeItemKey={(_index, row) => row.name}
          itemContent={(_index, row) => renderRow(row)}
        />
      );
    } else if (filter.trim()) {
      list = (
        <EmptyState
          icon={<BadgeOutlinedIcon />}
          title={t('core:names.empty_filter', {
            filter: filter.trim(),
            ...cap,
          })}
        />
      );
    }
    body = (
      <>
        <Head ref={setHead}>
          {pinned ? <Fold open={!compact}>{renderRow(pinned)}</Fold> : null}
          {toolbar}
        </Head>
        <div ref={listStart}>{list}</div>
      </>
    );
  }

  const menuRow = menu?.row;
  const menuWhy = menuRow ? lockedReason(menuRow) : null;
  return (
    <>
      <ListCard sx={{ overflow: 'clip' }}>{body}</ListCard>
      <Menu
        open={Boolean(menu)}
        anchorEl={menu?.anchor}
        onClose={() => setMenu(null)}
        onClick={() => setMenu(null)}
        slotProps={{
          list: menuWhy === null ? {} : { 'aria-describedby': MENU_WHY_ID },
        }}
      >
        {menuRow
          ? [
              menuWhy === null ? null : (
                <Typography
                  key="why"
                  id={MENU_WHY_ID}
                  component="li"
                  role="none"
                  variant="body2"
                  color="text.secondary"
                  sx={{ px: 2, pb: 1, maxWidth: 280 }}
                >
                  {menuWhy}
                </Typography>
              ),
              <MenuItem
                key="update"
                disabled={!canUpdate(menuRow)}
                onClick={() => handleUpdate(menuRow.name)}
              >
                <ListItemIcon>
                  <EditOutlinedIcon fontSize="small" />
                </ListItemIcon>
                <ListItemText>{t('core:actions.update', cap)}</ListItemText>
              </MenuItem>,
              menuRow.auction ? (
                <MenuItem
                  key="auction"
                  onClick={() => setViewing(menuRow.auction)}
                >
                  <ListItemIcon>
                    <GavelOutlinedIcon fontSize="small" />
                  </ListItemIcon>
                  <ListItemText>
                    {t('core:market.view_auction', cap)}
                  </ListItemText>
                </MenuItem>
              ) : menuRow.isSelling ? (
                <MenuItem
                  key="cancel"
                  disabled={!canCancel(menuRow)}
                  onClick={() => handleCancel(menuRow.name)}
                >
                  <ListItemIcon>
                    <RemoveShoppingCartOutlinedIcon fontSize="small" />
                  </ListItemIcon>
                  <ListItemText>
                    {t('core:actions.cancel_sell', cap)}
                  </ListItemText>
                </MenuItem>
              ) : (
                <MenuItem
                  key="sell"
                  disabled={!canSell(menuRow)}
                  onClick={() => handleSell(menuRow.name)}
                >
                  <ListItemIcon>
                    <SellOutlinedIcon fontSize="small" />
                  </ListItemIcon>
                  <ListItemText>{t('core:actions.sell', cap)}</ListItemText>
                </MenuItem>
              ),
              <MenuItem
                key="avatar"
                disabled={!canAvatar(menuRow)}
                onClick={() => openAvatar(menuRow)}
              >
                <ListItemIcon>
                  <AccountCircleOutlinedIcon fontSize="small" />
                </ListItemIcon>
                <ListItemText>
                  {menuRow.hasAvatar
                    ? t('core:actions.update_avatar', cap)
                    : t('core:actions.set_avatar', cap)}
                </ListItemText>
              </MenuItem>,
              <MenuItem
                key="give"
                disabled={!canGive(menuRow)}
                onClick={() => void handleGive(menuRow.name)}
              >
                <ListItemIcon>
                  <CardGiftcardOutlinedIcon fontSize="small" />
                </ListItemIcon>
                <ListItemText>{t('core:gift.give_short', cap)}</ListItemText>
              </MenuItem>,
            ]
          : null}
      </Menu>
      {sale.dialogs}
      {viewing ? (
        <SaleDialog
          item={{
            name: viewing.name,
            price:
              namesForSale.find((item) => item.name === viewing.name)
                ?.salePrice ?? null,
            owner: address,
            auction: viewing,
            listedAt: viewing.created,
          }}
          mine
          primaryForSale={primaryForSale}
          pending={isNamePendingTx(viewing.name, pendingTxs)}
          purchase={null}
          onBuy={sale.buy}
          onCancelSale={sale.cancel}
          onList={(name, price) =>
            sale.listAt(name, price, primaryName, totalNames)
          }
          onClose={() => setViewing(null)}
        />
      ) : null}
      {modalFunctionsGivePrimary.isShow ? (
        <PrimaryNameWarning modalFunctions={modalFunctionsGivePrimary} giving />
      ) : null}
      {giving !== null ? (
        <GiveNameDialog
          name={giving}
          primaryName={primaryName}
          onClose={() => setGiving(null)}
          onSent={() => onGiftSent?.()}
        />
      ) : null}
      {modalFunctionsUpdateName?.isShow && (
        <UpdateNameModal modalFunctionsUpdateName={modalFunctionsUpdateName} />
      )}
      {modalFunctionsAvatar?.isShow && (
        <AvatarDialog modalFunctionsAvatar={modalFunctionsAvatar} />
      )}
    </>
  );
};

interface UpdateNameModalProps {
  modalFunctionsUpdateName: ReturnType<typeof useModal<{ name: string }>>;
}

const UpdateNameModal = ({
  modalFunctionsUpdateName,
}: UpdateNameModalProps) => {
  const [step, setStep] = useState(1);
  const [newName, setNewName] = useState('');
  const nameCheck = useNameAvailability(
    newName,
    modalFunctionsUpdateName.data?.name
  );
  const { t } = useTranslation();
  const nameFee = useUnitFee('UPDATE_NAME');
  const balance = useBalance();
  const cannotUpdate = Boolean(
    !newName?.trim() ||
      nameCheck.status !== Availability.AVAILABLE ||
      !balance ||
      (balance && nameFee && +balance < +nameFee)
  );

  return (
    <Dialog
      open={modalFunctionsUpdateName?.isShow}
      aria-labelledby="alert-dialog-title"
      aria-describedby="alert-dialog-description"
    >
      {step === 1 && (
        <>
          <DialogTitle id="alert-dialog-title">
            {t('core:warnings.warning', {
              postProcess: 'capitalizeFirstChar',
            })}
          </DialogTitle>
          <DialogContent>
            <DialogContentText id="alert-dialog-description">
              {t('core:update_name.title', {
                postProcess: 'capitalizeFirstChar',
              })}
            </DialogContentText>
            <Spacer height="20px" />
            <DialogContentText id="alert-dialog-description2">
              {t('core:warnings.update_name1', {
                postProcess: 'capitalizeFirstChar',
              })}
            </DialogContentText>
          </DialogContent>
          <DialogActions>
            <Button
              color="warning"
              variant="contained"
              onClick={() => setStep(2)}
              autoFocus
            >
              {t('core:actions.continue', {
                postProcess: 'capitalizeFirstChar',
              })}
            </Button>
            <Button
              variant="contained"
              onClick={modalFunctionsUpdateName.onCancel}
            >
              {t('core:actions.cancel', {
                postProcess: 'capitalizeFirstChar',
              })}
            </Button>
          </DialogActions>
        </>
      )}
      {step === 2 && (
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            if (!cannotUpdate) modalFunctionsUpdateName.onOk(newName.trim());
          }}
        >
          <DialogTitle id="alert-dialog-title">
            {strikeNames(
              t('core:update_name.new_title', {
                name: modalFunctionsUpdateName.data?.name,
                postProcess: 'capitalizeFirstChar',
              }),
              [modalFunctionsUpdateName.data?.name]
            )}
          </DialogTitle>
          <DialogContent
            sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}
          >
            <Box sx={{ pt: 1 }}>
              <NameField
                value={newName}
                onChange={setNewName}
                check={nameCheck}
                scope="update_name"
                label={t('core:update_name.choose_name', {
                  postProcess: 'capitalizeFirstChar',
                })}
                autoFocus
              />
            </Box>
            <CostSummary fee={nameFee} balance={balance} />
          </DialogContent>
          <DialogActions>
            <Button
              color="primary"
              variant="contained"
              type="submit"
              disabled={cannotUpdate}
            >
              {t('core:actions.continue', {
                postProcess: 'capitalizeFirstChar',
              })}
            </Button>
            <Button
              color="secondary"
              variant="contained"
              onClick={modalFunctionsUpdateName.onCancel}
            >
              {t('core:actions.cancel', {
                postProcess: 'capitalizeFirstChar',
              })}
            </Button>
          </DialogActions>
        </form>
      )}
    </Dialog>
  );
};
