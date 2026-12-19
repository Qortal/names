import { InputAdornment, TextField } from '@mui/material';
import SearchIcon from '@mui/icons-material/Search';
import { useRef } from 'react';
import { useSearchShortcut } from '../../hooks/useSearchShortcut';

/**
 * The search over a page's names: the same field on every page, in
 * PageHeader's search slot, and on My names under the primary name. "/"
 * anywhere on the page puts the focus in it.
 */
export function PageSearch({
  label,
  value,
  onChange,
  placeholder = label,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  /** A shorter hint where the field is narrow; the label still names it. */
  placeholder?: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  useSearchShortcut(inputRef);
  return (
    <TextField
      inputRef={inputRef}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      size="small"
      type="search"
      autoComplete="off"
      fullWidth
      slotProps={{
        htmlInput: {
          'aria-label': label,
          spellCheck: false,
          enterKeyHint: 'search',
        },
        input: {
          startAdornment: (
            <InputAdornment position="start">
              <SearchIcon fontSize="small" />
            </InputAdornment>
          ),
        },
      }}
    />
  );
}
