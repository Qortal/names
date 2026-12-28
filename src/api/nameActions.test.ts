import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  fetchCallsFor,
  mockFetchRoute,
  mockQortalRequest,
  qortalCalls,
} from '../test/setup';
import { findSentTx, sendNameAction, type NameAction } from './nameActions';

const ME = 'QTestAddress';
const NOW = Date.UTC(2026, 11, 28, 18);
const MINUTE = 60_000;

const ACTIONS: NameAction[] = [
  { action: 'REGISTER_NAME', name: 'spare' },
  { action: 'UPDATE_NAME', oldName: 'spare', newName: 'better' },
  { action: 'SELL_NAME', nameForSale: 'spare', salePrice: 5 },
  { action: 'CANCEL_SELL_NAME', nameForSale: 'spare' },
  { action: 'BUY_NAME', nameForSale: 'spare' },
];

const tx = (action: NameAction, extra: object = {}) => ({
  type: action.action,
  signature: `sig-${action.action}`,
  name: 'spare',
  ...(action.action === 'UPDATE_NAME' && { newName: 'better' }),
  creatorAddress: ME,
  timestamp: Date.now(),
  ...extra,
});

/** Hub answers after `ms`, as when the person takes that long to approve. */
const answersAfter = (ms: number, result: unknown) =>
  new Promise((resolve) => setTimeout(() => resolve(result), ms));

/** The outcome, with the clock moved on until there is one. */
async function outcomeOf(action: NameAction) {
  const promise = sendNameAction(action, ME);
  await vi.advanceTimersByTimeAsync(6 * MINUTE);
  return promise;
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  mockFetchRoute('/transactions/search', []);
});
afterEach(() => vi.useRealTimers());

describe.each(ACTIONS)('$action', (action) => {
  it('is sent as it is, and waits longer than the 30 seconds of the node', async () => {
    mockQortalRequest(action.action, () => answersAfter(55_000, tx(action)));
    expect(await outcomeOf(action)).toEqual({
      kind: 'sent',
      tx: expect.objectContaining({ signature: `sig-${action.action}` }),
    });
    expect(qortalCalls).toEqual([action]);
    expect(fetchCallsFor('/transactions/')).toEqual([]);
  });

  it('is looked for on the node when no answer comes at all', async () => {
    const asked = Date.now();
    mockQortalRequest(action.action, () => new Promise(() => {}));
    mockFetchRoute('/transactions/search', [
      // Other accounts' and older ones aren't it.
      tx(action, { signature: 'theirs', creatorAddress: 'QOther' }),
      tx(action, { signature: 'other', name: 'another' }),
      tx(action, { signature: 'mine', timestamp: asked + 90_000 }),
      tx(action, { signature: 'before', timestamp: asked - 10 * MINUTE }),
    ]);
    expect(await outcomeOf(action)).toEqual({
      kind: 'sent',
      tx: expect.objectContaining({ signature: 'mine' }),
    });
    expect(fetchCallsFor('/transactions/search')).toEqual([
      `/transactions/search?txType=${action.action}&confirmationStatus=BOTH&limit=20&reverse=true`,
    ]);
  });
});

describe('without an answer', () => {
  const action = ACTIONS[0];
  // What the node is asked for from now on.
  const unknown = {
    kind: 'unknown',
    tx: {
      type: 'REGISTER_NAME',
      signature: 'unanswered:REGISTER_NAME:spare',
      name: 'spare',
      creatorAddress: ME,
      timestamp: NOW,
    },
  };

  it('does not say it failed when the node has nothing yet', async () => {
    mockQortalRequest('REGISTER_NAME', () => new Promise(() => {}));
    expect(await outcomeOf(action)).toEqual(unknown);
  });

  it('nor when the answer names no transaction', async () => {
    mockQortalRequest('REGISTER_NAME', 'ok');
    expect(await outcomeOf(action)).toEqual(unknown);
  });

  it('nor when the node cannot be asked', async () => {
    mockQortalRequest('REGISTER_NAME', () => new Promise(() => {}));
    mockFetchRoute(
      '/transactions/search',
      () => new Response('', { status: 500 })
    );
    expect(await outcomeOf(action)).toEqual(unknown);
  });

  it('takes a rename to another name for another one', async () => {
    const rename = ACTIONS[1];
    mockQortalRequest('UPDATE_NAME', () => new Promise(() => {}));
    mockFetchRoute('/transactions/search', [tx(rename, { newName: 'other' })]);
    const outcome = await outcomeOf(rename);
    expect(outcome).toMatchObject({
      kind: 'unknown',
      tx: { name: 'spare', newName: 'better' },
    });
    mockFetchRoute('/transactions/search', [tx(rename)]);
    await expect(
      findSentTx((outcome as { tx: Parameters<typeof findSentTx>[0] }).tx)
    ).resolves.toMatchObject({ signature: 'sig-UPDATE_NAME' });
  });
});

describe('refused', () => {
  const action = ACTIONS[0];

  it.each([
    [new Error('User declined request')],
    ['User declined request'],
    [{ error: 'User declined request', message: 'User declined request' }],
    [{ error: 'Benutzer hat die Anfrage abgelehnt' }],
  ])('by the person: declined (%s)', async (error) => {
    mockQortalRequest('REGISTER_NAME', () => {
      throw error;
    });
    expect(await outcomeOf(action)).toEqual({ kind: 'declined' });
  });

  it.each([
    [new Error('name already registered'), 'name already registered'],
    [{ error: 'NO_BALANCE', message: 'NO_BALANCE' }, 'NO_BALANCE'],
    [{ error: {} }, ''],
  ])('by Hub or the node: failed, with the reason', async (error, message) => {
    mockQortalRequest('REGISTER_NAME', () => {
      throw error;
    });
    expect(await outcomeOf(action)).toEqual({ kind: 'failed', message });
  });
});
