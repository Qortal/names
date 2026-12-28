import {
  Alert,
  Avatar,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Typography,
} from '@mui/material';
import AddPhotoAlternateOutlinedIcon from '@mui/icons-material/AddPhotoAlternateOutlined';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import { useSetAtom } from 'jotai';
import {
  dismissToast,
  ImagePicker,
  showError,
  showLoading,
  showSuccess,
} from 'qapp-core';
import { useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useBalance } from '../../hooks/useBalance';
import { usePendingTxs } from '../../hooks/useHandlePendingTxs';
import type { ModalFunctionsAvatar } from '../../hooks/useModal';
import { useUnitFee } from '../../hooks/useNamesApi';
import { avatarVersionsAtom, forceRefreshAtom } from '../../state/global/names';
import {
  MAX_AVATAR_BYTES,
  pictureProblem,
  pictureSrc,
  type PickedPicture,
} from '../../utils/avatar';
import { hubMessage, isHubDecline } from '../../utils/hubErrors';
import { CostSummary } from './CostSummary';
import { NameAvatar } from './NameAvatar';
import { strikeNames } from '../../utils/strikeNames';
import { NameText } from './NameText';

/**
 * Sets or replaces a name's avatar: THUMBNAIL `qortal_avatar` under the
 * name, the picture Hub and other apps show with it. The current one and
 * the picked one side by side, the fee and the balance, then one publish.
 */
interface AvatarDialogProps {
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

export const AvatarDialog = ({ modalFunctionsAvatar }: AvatarDialogProps) => {
  const { t } = useTranslation();
  const cap = { postProcess: 'capitalizeFirstChar' };
  const { setHasAvatar } = usePendingTxs();
  const forceRefresh = useSetAtom(forceRefreshAtom);
  const setAvatarVersions = useSetAtom(avatarVersionsAtom);
  const fee = useUnitFee('ARBITRARY');
  const balance = useBalance();

  const [pickedAvatar, setPickedAvatar] = useState<null | PickedPicture>(null);
  /** Why the last picture picked can't be used. */
  const [problem, setProblem] = useState<'too_big' | 'unreadable' | null>(null);
  const picks = useRef(0);
  const [isLoadingPublish, setIsLoadingPublish] = useState(false);
  const name = modalFunctionsAvatar?.data?.name ?? '';
  const hasAvatar = Boolean(modalFunctionsAvatar?.data?.hasAvatar);
  const pickedSrc = pickedAvatar?.base64 ? pictureSrc(pickedAvatar) : undefined;
  const notEnough =
    fee !== null && balance !== null && balance !== undefined && balance < fee;

  const pick = async (picture: PickedPicture) => {
    const turn = ++picks.current;
    const found = await pictureProblem(picture);
    // Another one was picked meanwhile.
    if (turn !== picks.current) return;
    setProblem(found);
    setPickedAvatar(found ? null : picture);
  };
  // The picker leaves out a GIF over the limit without telling.
  const checkFile = (files: FileList | null) => {
    const file = files?.[0];
    if (file?.type !== 'image/gif' || file.size <= MAX_AVATAR_BYTES) return;
    picks.current += 1;
    setProblem('too_big');
    setPickedAvatar(null);
  };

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
      // They said no in Qortal: nothing went wrong.
      if (isHubDecline(error)) return;
      showError(
        [t('core:avatar.responses.error2', cap), hubMessage(error)]
          .filter(Boolean)
          .join(': ')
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
        {strikeNames(t('core:avatar.title_for', { name, ...cap }), [name])}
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
                <NameText name={name} />
              </Typography>
              <Avatar src={pickedSrc} alt="" sx={{ width: 24, height: 24 }} />
            </Box>
          </Box>
        ) : null}
        <Box
          onChange={(event) =>
            checkFile((event.target as HTMLInputElement).files)
          }
          onDrop={(event) => checkFile(event.dataTransfer.files)}
        >
          <ImagePicker onPick={(file) => void pick(file)} mode="single">
            <Button
              variant="outlined"
              startIcon={<AddPhotoAlternateOutlinedIcon />}
            >
              {pickedSrc
                ? t('core:avatar.choose_other', cap)
                : t('core:actions.choose_image', cap)}
            </Button>
          </ImagePicker>
        </Box>
        {problem ? (
          <Alert severity="warning" sx={{ width: '100%' }}>
            {t(`core:avatar.${problem}`, cap)}
          </Alert>
        ) : null}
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
          {strikeNames(t('core:avatar.public', { name, ...cap }), [name])}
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
