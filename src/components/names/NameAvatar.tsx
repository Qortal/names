import { Avatar } from '@mui/material';
import type { SxProps, Theme } from '@mui/material/styles';
import { useAtomValue } from 'jotai';
import { useAvatarStatus } from '../../hooks/useNamesApi';
import { avatarVersionsAtom } from '../../state/global/names';
import { avatarUrl, nameInitial } from '../../utils/avatar';

interface NameAvatarProps {
  name: string;
  size?: number;
  sx?: SxProps<Theme>;
}

/**
 * A name's avatar, or its first letter. The image is only requested once the
 * batched check says the name has one: asking Core for an avatar that does
 * not exist costs a lookup and returns an error, for every name on screen.
 */
export function NameAvatar({ name, size = 40, sx }: NameAvatarProps) {
  const hasAvatar = useAvatarStatus(name);
  const version = useAtomValue(avatarVersionsAtom)[name] ?? 0;
  return (
    <Avatar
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
}
