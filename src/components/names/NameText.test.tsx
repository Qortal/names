import { render, screen } from '@testing-library/react';
import { useTheme } from '@mui/material/styles';
import type { ReactElement } from 'react';
import { describe, expect, it } from 'vitest';
import '../../i18n/i18n';
import { HubThemeProvider } from '../../hub-theme';
import { themeConfig, THEME_STORAGE_KEY } from '../../theme/hubThemeConfig';
import { strikeNames } from '../../utils/strikeNames';
import { NameText } from './NameText';

const BLANK = String.fromCodePoint(0x2800);
const IMPOSTOR = `alice${BLANK}`;

let errorColour = '';
function ErrorColour() {
  errorColour = useTheme().palette.error.main;
  return null;
}

const wrap = (ui: ReactElement) =>
  render(
    <HubThemeProvider storageKey={THEME_STORAGE_KEY} config={themeConfig}>
      <ErrorColour />
      <p data-testid="p">{ui}</p>
    </HubThemeProvider>
  );

const struck = () =>
  screen.getByTestId('p').querySelector('[data-hidden-characters]');

describe('NameText', () => {
  it('strikes a name with a hidden character through in red', () => {
    wrap(<NameText name={IMPOSTOR} />);
    const name = struck()!;
    expect(name.tagName).toBe('SPAN');
    const style = getComputedStyle(name);
    expect(style.textDecorationLine).toBe('line-through');
    expect(style.textDecorationColor).toBe(errorColour);
    expect(name).toHaveAttribute(
      'title',
      'This name has hidden characters and may imitate another name'
    );
    // The name is kept as it is, and screen readers hear why it is struck.
    expect(name.textContent).toBe(`${IMPOSTOR}, name has hidden characters`);
  });

  it('leaves an ordinary name as bare text', () => {
    wrap(
      <>
        by <NameText name="alice" />
      </>
    );
    expect(struck()).toBeNull();
    expect(screen.getByTestId('p').innerHTML).toBe('by alice');
  });
});

describe('strikeNames', () => {
  it('returns the sentence itself when no name hides a character', () => {
    const text = 'alice won at 5 QORT';
    expect(strikeNames(text, ['alice', undefined, null])).toBe(text);
  });

  it('strikes only the impostor in a sentence', () => {
    wrap(<>{strikeNames(`${IMPOSTOR} outbid bob`, [IMPOSTOR, 'bob'])}</>);
    expect(struck()!.textContent).toBe(
      `${IMPOSTOR}, name has hidden characters`
    );
    expect(screen.getByTestId('p')).toHaveTextContent(
      `${IMPOSTOR}, name has hidden characters outbid bob`
    );
  });

  it('finds a name the sentence capitalized', () => {
    wrap(<>{strikeNames(`Alice${BLANK} won`, [IMPOSTOR])}</>);
    expect(struck()!.textContent).toMatch(new RegExp(`^Alice${BLANK},`));
  });

  it('looks only at the names it is given', () => {
    // A date in another script can hold a direction mark.
    const date = `19${String.fromCodePoint(0x200f)}/12`;
    expect(strikeNames(`alice until ${date}`, ['alice'])).toBe(
      `alice until ${date}`
    );
  });
});
