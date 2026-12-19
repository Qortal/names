import { Avatar, ButtonBase } from '@mui/material';
import type { SxProps, Theme } from '@mui/material/styles';
import { useAtomValue } from 'jotai';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAvatarStatus } from '../../hooks/useNamesApi';
import { avatarVersionsAtom } from '../../state/global/names';
import { avatarUrl, nameInitial } from '../../utils/avatar';
import { AvatarViewer } from './AvatarViewer';
import { useSpokenName } from '../../hooks/useSpokenName';

interface NameAvatarProps {
  name: string;
  size?: number;
  sx?: SxProps<Theme>;
  /**
   * A click shows the avatar full screen (only once the name has one).
   * Off where the avatar sits inside another control, such as a list
   * button or a dialog's labelled title.
   */
  viewable?: boolean;
}

/**
 * A name's avatar, or its first letter. The image is only requested once the
 * batched check says the name has one: asking Core for an avatar that does
 * not exist costs a lookup and returns an error, for every name on screen.
 * It always sits next to the name, so screen readers skip the picture: the
 * letter would otherwise be read as part of a button's or a title's name.
 * An avatar that can be viewed is a button of its own, named for that.
 */
export function NameAvatar({
  name,
  size = 40,
  sx,
  viewable = true,
}: NameAvatarProps) {
  const { t } = useTranslation(['core']);
  const hasAvatar = useAvatarStatus(name);
  const version = useAtomValue(avatarVersionsAtom)[name] ?? 0;
  const [viewing, setViewing] = useState(false);
  const spoken = useSpokenName();
  const avatar = (
    <Avatar
      aria-hidden
      src={hasAvatar ? avatarUrl(name, version) : undefined}
      alt=""
      slotProps={{ img: { loading: 'lazy' } }}
      sx={[
        { width: size, height: size, fontSize: Math.round(size * 0.42) },
        ...(Array.isArray(sx) ? sx : [sx]),
      ]}
    >
      {nameInitial(name)}
    </Avatar>
  );
  if (!viewable || !hasAvatar) return avatar;
  return (
    <>
      <ButtonBase
        aria-label={spoken(
          t('core:avatar.view', { name, postProcess: 'capitalizeFirstChar' }),
          [name]
        )}
        aria-haspopup="dialog"
        onClick={(event) => {
          // It may sit in something clickable of its own, such as a card.
          event.stopPropagation();
          setViewing(true);
        }}
        sx={(theme) => ({
          // Above a row's own button, which covers the rest of the row.
          position: 'relative',
          zIndex: 1,
          flexShrink: 0,
          borderRadius: '50%',
          cursor: 'zoom-in',
          // A small avatar still gets a target of at least 32 px.
          '&::before': {
            content: '""',
            position: 'absolute',
            inset: Math.min(0, (size - 32) / 2),
            borderRadius: '50%',
          },
          '&.Mui-focusVisible': {
            outline: `2px solid ${theme.palette.primary.main}`,
            outlineOffset: 2,
          },
        })}
      >
        {avatar}
      </ButtonBase>
      {viewing ? (
        <AvatarViewer
          name={name}
          version={version}
          onClose={() => setViewing(false)}
        />
      ) : null}
    </>
  );
}
