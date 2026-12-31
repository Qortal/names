import { describe, expect, it } from 'vitest';
import { mockQortalRequest, qortalCallsFor } from '../test/setup';
import {
  explorerNameLink,
  openQortalLink,
  qShopNameLink,
} from './openQortalLink';

describe('links to other apps', () => {
  it("opens a name in Q-Mintership's explorer, encoded as a path segment", () => {
    expect(explorerNameLink('Nora Nominator')).toBe(
      'qortal://APP/Q-Mintership/explorer/account/Nora%20Nominator'
    );
    expect(explorerNameLink('a/b?c#d')).toBe(
      'qortal://APP/Q-Mintership/explorer/account/a%2Fb%3Fc%23d'
    );
    expect(qShopNameLink('$ARRR')).toBe('qortal://APP/Q-Shop/names/%24ARRR');
  });

  it('opens a link in a new Hub tab', async () => {
    mockQortalRequest('OPEN_NEW_TAB', true);
    expect(await openQortalLink(explorerNameLink('bob'))).toBe('opened');
    expect(qortalCallsFor('OPEN_NEW_TAB')).toEqual([
      {
        action: 'OPEN_NEW_TAB',
        qortalLink: 'qortal://APP/Q-Mintership/explorer/account/bob',
      },
    ]);
  });
});
