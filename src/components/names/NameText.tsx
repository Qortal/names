import { Box } from '@mui/material';
import type { SxProps, Theme } from '@mui/material/styles';
import type { ElementType } from 'react';
import { useTranslation } from 'react-i18next';
import { hasInvisibleCharacters } from '../../utils/invisibleCharacters';

/** MUI's visuallyHidden: read by screen readers, not shown. */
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
  textDecoration: 'none',
} as const;

interface NameTextProps {
  name: string;
  sx?: SxProps<Theme>;
  component?: ElementType;
  id?: string;
}

/**
 * A Qortal name shown as text. A name that hides invisible characters is
 * an impostor's copy of a real one, so it is struck through in the error
 * colour, as Qortal Hub does, with a tooltip and a note for screen readers.
 * It stays an inline span, so the parent's truncation keeps working. Any
 * other name is the bare text, and the page stays exactly as before.
 * Only for names, never addresses. The name itself is never changed.
 */
export function NameText({ name, sx, component = 'span', id }: NameTextProps) {
  const { t } = useTranslation(['core']);
  const sxList = Array.isArray(sx) ? sx : sx ? [sx] : [];
  if (!hasInvisibleCharacters(name)) {
    if (!sx && !id && component === 'span') return <>{name}</>;
    return (
      <Box component={component} id={id} sx={sxList as SxProps<Theme>}>
        {name}
      </Box>
    );
  }
  return (
    <Box
      component={component}
      id={id}
      title={t('core:names.hidden_characters', {
        postProcess: 'capitalizeFirstChar',
      })}
      data-hidden-characters=""
      sx={
        [
          (theme: Theme) => ({
            textDecorationLine: 'line-through',
            textDecorationThickness: '2px',
            textDecorationColor: theme.palette.error.main,
          }),
          ...sxList,
        ] as SxProps<Theme>
      }
    >
      {name}
      <Box component="span" sx={srOnly}>
        {`, ${t('core:names.hidden_characters_note')}`}
      </Box>
    </Box>
  );
}
