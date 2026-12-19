import {
  Avatar,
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
import { useAtom, useSetAtom } from 'jotai';
import { useMemo, useState } from 'react';
import {
  forceRefreshAtom,
  forSaleAtom,
  isNamePendingTx,
  Names,
  namesAtom,
  pendingTxsAtom,
  avatarVersionsAtom,
} from '../../state/global/names';
import PersonIcon from '@mui/icons-material/Person';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import AddPhotoAlternateOutlinedIcon from '@mui/icons-material/AddPhotoAlternateOutlined';
import { NameAvatar } from '../names/NameAvatar';
import { ModalFunctionsAvatar, useModal } from '../../hooks/useModal';
import {
  dismissToast,
  ImagePicker,
  showError,
  showLoading,
  showSuccess,
  Spacer,
  useGlobal,
  useQortBalance,
} from 'qapp-core';
import { usePendingTxs } from '../../hooks/useHandlePendingTxs';
import { useNameSale } from '../../hooks/useNameSale';
import { useFetchNames } from '../../hooks/useFetchNames';
import { Availability } from '../../interfaces';
import { useNameAvailability } from '../../hooks/useNameAvailability';
import { useAvatarStatuses, useUnitFee } from '../../hooks/useNamesApi';
import { NameField } from '../names/NameField';
import { CostSummary } from '../names/CostSummary';
import { useTranslation } from 'react-i18next';
import { Virtuoso } from 'react-virtuoso';
import type { MouseEvent, ReactNode } from 'react';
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
import { formatQort } from '../../utils/format';
import { SaleDialog } from '../market/SaleDialog';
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
  giftOffers = {},
  onGiftSent,
}: NameTableProps) => {
  const setNames = useSetAtom(namesAtom);
  const { auth } = useGlobal();
  const address = auth?.address || '';
  const [namesForSale] = useAtom(forSaleAtom);
  const [pendingTxs] = useAtom(pendingTxsAtom);
  const setPendingTxs = useSetAtom(pendingTxsAtom);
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
  const { fetchPrimaryName } = useFetchNames();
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
      pending: isNamePendingTx(item.name, pendingTxs),
      hasAvatar: avatarStatuses[item.name],
      auction: myAuctions.get(item.name) ?? null,
    }));
  }, [
    names,
    namesForSale,
    primaryName,
    pendingTxs,
    avatarStatuses,
    myAuctions,
  ]);

  // The flows are unchanged; the row buttons and the phone menu share them.
  const handleUpdate = async (name: string) => {
    if (name === primaryName && totalNames > 1) {
      showError(
        t('core:update_name.responses.error_primary', {
          postProcess: 'capitalizeFirstChar',
        })
      );
      return;
    }
    let loadId = null;

    try {
      const response = await modalFunctionsUpdateName.show({ name });
      loadId = showLoading(
        t('core:update_name.responses.loading', {
          postProcess: 'capitalizeFirstChar',
        })
      );
      if (typeof response !== 'string') throw new Error('Invalid name');

      const res = await qortalRequest({
        action: 'UPDATE_NAME',
        newName: response,
        oldName: name,
      });
      showSuccess(
        t('core:update_name.responses.success', {
          postProcess: 'capitalizeFirstChar',
        })
      );
      setPendingTxs((prev) => {
        return {
          ...prev, // preserve existing categories
          ['UPDATE_NAME']: {
            ...(prev['UPDATE_NAME'] || {}), // preserve existing transactions in this category
            [res.signature]: {
              ...res,
              status: 'PENDING',
              callback: () => {
                setNames((prev) => {
                  const copyArray = [...prev];
                  const findIndex = copyArray.findIndex(
                    (item) => item.name === res.name
                  );
                  if (findIndex === -1) return copyArray;
                  copyArray[findIndex] = {
                    name: res.newName,
                    owner: res.creatorAddress,
                  };
                  return copyArray;
                });
                fetchPrimaryName(address);
              },
            }, // add or overwrite this transaction
          },
        };
      });
    } catch (error) {
      // A cancelled dialog rejects with no value: nothing went wrong.
      if (error === undefined) return;
      if (error instanceof Error) {
        showError(error?.message);
        return;
      }
      showError(
        t('core:update_name.responses.error', {
          postProcess: 'capitalizeFirstChar',
        })
      );
      console.log('error', error);
    } finally {
      if (loadId) {
        dismissToast(loadId);
      }
    }

    // Your logic here
  };

  // Selling and taking off sale are shared with Names for sale.
  const handleSell = (name: string) => sale.sell(name, primaryName, totalNames);
  const handleCancel = (name: string) => sale.cancel(name);

  const openAvatar = (row: NameRow) =>
    modalFunctionsAvatar.show({
      name: row.name,
      hasAvatar: Boolean(row.hasAvatar),
    });

  // Core refuses UPDATE_NAME and SELL_NAME for the primary name while the
  // account owns other names, and refuses to rename a name that is for sale.
  // Nothing can start on a name while one of its transactions is pending.
  // A name in an auction stays as bidders saw it until the auction is ended
  // or closed, or the winner has it.
  const primaryLocked = (row: NameRow) => row.isPrimary && totalNames > 1;
  const canUpdate = (row: NameRow) =>
    !primaryLocked(row) && !row.isSelling && !row.pending && !row.auction;
  const canSell = (row: NameRow) =>
    !row.isSelling && !primaryLocked(row) && !row.pending && !row.auction;
  const canCancel = (row: NameRow) => row.isSelling && !row.pending;
  // Only a secondary name can be given: its offer is published under the
  // primary one. One offer at a time, and none while it is for sale.
  const canGive = (row: NameRow) =>
    !!primaryName &&
    !row.isPrimary &&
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
    <Row>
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
          <RowTitle>{row.name}</RowTitle>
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
            {t('core:gift.offered_to', {
              recipient: giftOffers[row.name],
              ...cap,
            })}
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
          <Button
            variant="outlined"
            size="small"
            disabled={!canUpdate(row)}
            onClick={() => handleUpdate(row.name)}
          >
            {t('core:actions.update', cap)}
          </Button>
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
            <Button
              size="small"
              variant="outlined"
              onClick={() => handleSell(row.name)}
              disabled={!canSell(row)}
            >
              {t('core:actions.sell', cap)}
            </Button>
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
          <Button
            variant="outlined"
            size="small"
            disabled={!canGive(row)}
            onClick={() => setGiving(row.name)}
            aria-haspopup="dialog"
          >
            {t('core:gift.give_short', cap)}
          </Button>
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
      />
    );
  } else if (status !== 'ready' && status !== 'error' && rows.length === 0) {
    body = <RowSkeletons rows={3} />;
  } else if (status === 'error' && rows.length === 0) {
    body = (
      <ErrorState
        message={t('core:names.error', cap)}
        retryLabel={t('core:actions.retry', cap)}
        onRetry={onRetry}
      />
    );
  } else if (rows.length === 0) {
    body = filter.trim() ? (
      <EmptyState
        icon={<BadgeOutlinedIcon />}
        title={t('core:names.empty_filter', { filter: filter.trim(), ...cap })}
      />
    ) : (
      <EmptyState
        icon={<BadgeOutlinedIcon />}
        title={t('core:names.empty_title', cap)}
        hint={t('core:names.empty_hint', cap)}
        action={registerAction}
      />
    );
  } else {
    body = (
      <Virtuoso
        data={rows}
        style={{ flex: 1 }}
        computeItemKey={(_index, row) => row.name}
        itemContent={(_index, row) => renderRow(row)}
      />
    );
  }

  const menuRow = menu?.row;
  return (
    <>
      <ListCard>{body}</ListCard>
      <Menu
        open={Boolean(menu)}
        anchorEl={menu?.anchor}
        onClose={() => setMenu(null)}
        onClick={() => setMenu(null)}
      >
        {menuRow
          ? [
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
                onClick={() => setGiving(menuRow.name)}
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
          buying={false}
          onBuy={sale.buy}
          onCancelSale={sale.cancel}
          onList={(name, price) =>
            sale.listAt(name, price, primaryName, totalNames)
          }
          onClose={() => setViewing(null)}
        />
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
        <AvatarModal modalFunctionsAvatar={modalFunctionsAvatar} />
      )}
    </>
  );
};

interface PickedAvatar {
  base64: string;
  name: string;
}

interface AvatarModalProps {
  modalFunctionsAvatar: ModalFunctionsAvatar;
}

/** One avatar with a caption under it, as shown side by side in the dialog. */
const AvatarFigure = ({
  caption,
  children,
}: {
  caption: string;
  children: ReactNode;
}) => (
  <Box
    component="figure"
    sx={{
      m: 0,
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      gap: 0.75,
    }}
  >
    {children}
    <Typography component="figcaption" variant="body2" color="text.secondary">
      {caption}
    </Typography>
  </Box>
);

const AvatarModal = ({ modalFunctionsAvatar }: AvatarModalProps) => {
  const { t } = useTranslation();
  const cap = { postProcess: 'capitalizeFirstChar' };
  const { setHasAvatar } = usePendingTxs();
  const forceRefresh = useSetAtom(forceRefreshAtom);
  const setAvatarVersions = useSetAtom(avatarVersionsAtom);
  const fee = useUnitFee('ARBITRARY');
  const { value: balance } = useQortBalance();

  const [pickedAvatar, setPickedAvatar] = useState<null | PickedAvatar>(null);
  const [isLoadingPublish, setIsLoadingPublish] = useState(false);
  const name = modalFunctionsAvatar?.data?.name ?? '';
  const hasAvatar = Boolean(modalFunctionsAvatar?.data?.hasAvatar);
  // qapp-core keeps GIFs as they are and turns other pictures into WebP.
  const pickedSrc = pickedAvatar?.base64
    ? `data:image/${pickedAvatar.name.toLowerCase().endsWith('.gif') ? 'gif' : 'webp'};base64,${pickedAvatar.base64}`
    : undefined;
  const notEnough =
    fee !== null && balance !== null && balance !== undefined && balance < fee;

  const publishAvatar = async () => {
    const loadId = showLoading(
      t('core:avatar.responses.loading', {
        postProcess: 'capitalizeFirstChar',
      })
    );
    try {
      if (!modalFunctionsAvatar?.data || !pickedAvatar?.base64)
        throw new Error(
          t('core:avatar.responses.error1', {
            postProcess: 'capitalizeFirstChar',
          })
        );
      setIsLoadingPublish(true);
      await qortalRequest({
        action: 'PUBLISH_QDN_RESOURCE',
        base64: pickedAvatar?.base64,
        service: 'THUMBNAIL',
        identifier: 'qortal_avatar',
        name: modalFunctionsAvatar?.data?.name,
      });
      const name = modalFunctionsAvatar.data.name;
      setHasAvatar(name, true);
      forceRefresh();

      showSuccess(
        t('core:avatar.responses.success', {
          postProcess: 'capitalizeFirstChar',
        })
      );
      // Every image of this avatar loads the new one.
      setAvatarVersions((versions) => ({
        ...versions,
        [name]: (versions[name] ?? 0) + 1,
      }));
      modalFunctionsAvatar.onOk(undefined);
    } catch (error) {
      if (error instanceof Error) {
        showError(error?.message);
        return;
      }
      showError(
        t('core:avatar.responses.error2', {
          postProcess: 'capitalizeFirstChar',
        })
      );
    } finally {
      dismissToast(loadId);
      setIsLoadingPublish(false);
    }
  };

  return (
    <Dialog
      open={modalFunctionsAvatar?.isShow}
      onClose={isLoadingPublish ? undefined : modalFunctionsAvatar.onCancel}
      fullWidth
      maxWidth="xs"
      aria-labelledby="avatar-dialog-title"
    >
      <DialogTitle id="avatar-dialog-title">
        {t('core:avatar.title_for', { name, ...cap })}
      </DialogTitle>
      <DialogContent
        sx={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 2,
        }}
      >
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, pt: 1 }}>
          <AvatarFigure
            caption={
              hasAvatar
                ? t('core:avatar.current', cap)
                : t('core:avatar.none', cap)
            }
          >
            <NameAvatar name={name} size={96} />
          </AvatarFigure>
          <ArrowForwardIcon aria-hidden sx={{ color: 'text.secondary' }} />
          <AvatarFigure caption={t('core:avatar.new', cap)}>
            <Avatar
              src={pickedSrc}
              alt=""
              sx={(theme) => ({
                width: 96,
                height: 96,
                ...(pickedSrc
                  ? {}
                  : {
                      bgcolor: 'transparent',
                      color: 'text.secondary',
                      border: `2px dashed ${theme.palette.divider}`,
                    }),
              })}
            >
              <AddPhotoAlternateOutlinedIcon />
            </Avatar>
          </AvatarFigure>
        </Box>
        {pickedSrc ? (
          <Box sx={{ width: '100%' }}>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
              {t('core:avatar.preview', cap)}
            </Typography>
            <Box
              sx={{
                display: 'flex',
                alignItems: 'center',
                gap: 1.5,
                p: 1.5,
                border: 1,
                borderColor: 'divider',
                borderRadius: 1,
              }}
            >
              <Avatar src={pickedSrc} alt="" sx={{ width: 40, height: 40 }} />
              <Typography sx={{ fontWeight: 600, flex: 1, minWidth: 0 }} noWrap>
                {name}
              </Typography>
              <Avatar src={pickedSrc} alt="" sx={{ width: 24, height: 24 }} />
            </Box>
          </Box>
        ) : null}
        <ImagePicker onPick={(file) => setPickedAvatar(file)} mode="single">
          <Button
            variant="outlined"
            startIcon={<AddPhotoAlternateOutlinedIcon />}
          >
            {pickedSrc
              ? t('core:avatar.choose_other', cap)
              : t('core:actions.choose_image', cap)}
          </Button>
        </ImagePicker>
        <Typography
          variant="body2"
          color="text.secondary"
          sx={{ textAlign: 'center' }}
        >
          {t('core:avatar.hint', cap)}
        </Typography>
        <Typography
          variant="body2"
          color="text.secondary"
          sx={{ textAlign: 'center' }}
        >
          {t('core:avatar.public', { name, ...cap })}
        </Typography>
        <Box sx={{ width: '100%' }}>
          <CostSummary fee={fee} balance={balance} />
        </Box>
      </DialogContent>
      <DialogActions>
        <Button
          disabled={isLoadingPublish}
          onClick={modalFunctionsAvatar.onCancel}
        >
          {t('core:actions.cancel', cap)}
        </Button>
        <Button
          disabled={!pickedAvatar?.base64 || isLoadingPublish || notEnough}
          variant="contained"
          onClick={publishAvatar}
        >
          {t('core:actions.publish', cap)}
        </Button>
      </DialogActions>
    </Dialog>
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
  const { value: balance } = useQortBalance();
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
            {t('core:update_name.new_title', {
              name: modalFunctionsUpdateName.data?.name,
              postProcess: 'capitalizeFirstChar',
            })}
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
