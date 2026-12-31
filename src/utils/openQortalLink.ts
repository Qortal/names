/**
 * Opens a qortal:// link in a new Hub tab. Outside Hub, or when Hub refuses,
 * the link is copied instead, so it can be pasted in Hub's address bar.
 */
export type OpenOutcome = 'opened' | 'copied' | 'failed';

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export async function openQortalLink(href: string): Promise<OpenOutcome> {
  // Hub reads spaces as %20, as its own Copy link writes them.
  const qortalLink = href.trim().replace(/ /g, '%20');
  try {
    if (typeof qortalRequest !== 'function') throw new Error('Not in Hub');
    await qortalRequest({ action: 'OPEN_NEW_TAB', qortalLink });
    return 'opened';
  } catch {
    return (await copyText(qortalLink)) ? 'copied' : 'failed';
  }
}

/**
 * A name in Q-Mintership's Explorer. It takes a name in place of an address
 * and opens the account that owns it, saying which name it came from.
 */
export function explorerNameLink(name: string): string {
  return `qortal://APP/Q-Mintership/explorer/account/${encodeURIComponent(name)}`;
}

/** Q-Shop's page for a name, where its auction takes bids. */
export function qShopNameLink(name: string): string {
  return `qortal://APP/Q-Shop/names/${encodeURIComponent(name)}`;
}
