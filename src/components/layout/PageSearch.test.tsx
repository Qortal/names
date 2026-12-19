import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { PageSearch } from './PageSearch';

function Page() {
  const [value, setValue] = useState('');
  return (
    <>
      <input aria-label="Other field" />
      <PageSearch label="Search names" value={value} onChange={setValue} />
    </>
  );
}

describe('PageSearch', () => {
  it('takes the focus on "/"', async () => {
    render(<Page />);
    await userEvent.keyboard('/');
    const search = screen.getByRole('searchbox', { name: 'Search names' });
    expect(search).toHaveFocus();
    // The "/" itself is not typed into it.
    expect(search).toHaveValue('');
  });

  it('leaves a "/" typed in another field alone', async () => {
    render(<Page />);
    const other = screen.getByRole('textbox', { name: 'Other field' });
    await userEvent.type(other, 'a/b');
    expect(other).toHaveValue('a/b');
    expect(other).toHaveFocus();
  });
});
