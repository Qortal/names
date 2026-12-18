import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Availability } from '../interfaces';
import { fetchCalls, fetchCallsFor, mockFetchRoute } from '../test/setup';
import { checkName, useNameAvailability } from './useNameAvailability';

const unknown = () =>
  new Response(JSON.stringify({ error: 401, message: 'Name unbekannt' }), {
    status: 404,
    headers: { 'Content-Type': 'application/json' },
  });

const registered = (name: string) => ({
  name,
  reducedName: name.toLowerCase(),
  owner: 'QOwner',
  registered: 1,
  isForSale: false,
});

describe('checkName', () => {
  it('counts error 401 as free, whatever language the message is in', async () => {
    mockFetchRoute('/names/', unknown);
    await expect(checkName('quiet harbor')).resolves.toMatchObject({
      status: Availability.AVAILABLE,
    });
    expect(fetchCalls).toEqual(['/names/quiet%20harbor']);
  });

  it('encodes the name in the URL', async () => {
    mockFetchRoute('/names/', unknown);
    await checkName('Animal puzzle #2');
    await checkName('What?e');
    expect(fetchCalls).toEqual([
      '/names/Animal%20puzzle%20%232',
      '/names/What%3Fe',
    ]);
  });

  it('reports a look-alike with the name it matches', async () => {
    mockFetchRoute('/names/', registered('Names'));
    await expect(checkName('námes')).resolves.toMatchObject({
      status: Availability.NOT_AVAILABLE,
      takenBy: 'Names',
    });
  });

  it('allows a rename that only changes the spelling', async () => {
    mockFetchRoute('/names/', registered('Q-Websites'));
    await expect(checkName('q-websites', 'Q-Websites')).resolves.toMatchObject({
      status: Availability.AVAILABLE,
    });
    await expect(checkName('q-websites', 'Other')).resolves.toMatchObject({
      status: Availability.NOT_AVAILABLE,
    });
  });

  it('refuses a valid address and asks the node only for address-shaped names', async () => {
    mockFetchRoute('/addresses/validate/', 'true');
    mockFetchRoute('/names/', unknown);
    await expect(
      checkName('QZGLwjvRhNtd2PLx5UCzKipq7gRM4uGxT6')
    ).resolves.toMatchObject({
      status: Availability.INVALID,
      problem: 'address',
    });
    await checkName('Names2');
    expect(fetchCallsFor('/addresses/validate/')).toHaveLength(1);
  });

  it('throws on any other answer, so a failed check is not "free"', async () => {
    mockFetchRoute(
      '/names/',
      () =>
        new Response(
          JSON.stringify({ error: 1000, message: 'repository issue' }),
          {
            status: 500,
          }
        )
    );
    await expect(checkName('quiet harbor')).rejects.toThrow();
  });
});

describe('useNameAvailability', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('marks names Core would refuse without asking the node', () => {
    const { result, rerender } = renderHook(
      ({ name }) => useNameAvailability(name),
      { initialProps: { name: 'ab' } }
    );
    expect(result.current).toMatchObject({
      status: Availability.INVALID,
      problem: 'short',
    });
    rerender({ name: 'Tester  Hub' });
    expect(result.current).toMatchObject({
      status: Availability.INVALID,
      problem: 'form',
      suggestion: 'Tester Hub',
    });
    expect(fetchCalls).toEqual([]);
  });

  it('drops an answer that arrives after the name changed', async () => {
    const answers: Record<string, () => void> = {};
    mockFetchRoute(
      '/names/',
      (url: URL) =>
        new Promise<Response>((resolve) => {
          const name = decodeURIComponent(url.pathname.slice('/names/'.length));
          answers[name] = () =>
            resolve(
              name === 'first'
                ? new Response(JSON.stringify(registered('first')))
                : unknown()
            );
        })
    );
    const { result, rerender } = renderHook(
      ({ name }) => useNameAvailability(name, undefined, 0),
      { initialProps: { name: 'first' } }
    );
    await waitFor(() => expect(answers.first).toBeDefined());
    rerender({ name: 'second' });
    await waitFor(() => expect(answers.second).toBeDefined());
    await act(async () => answers.second());
    await waitFor(() =>
      expect(result.current.status).toBe(Availability.AVAILABLE)
    );
    await act(async () => answers.first());
    expect(result.current.status).toBe(Availability.AVAILABLE);
  });

  it('shows an error and checks again on retry', async () => {
    let fail = true;
    mockFetchRoute('/names/', () =>
      fail ? new Response('oops', { status: 500 }) : unknown()
    );
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { result } = renderHook(() =>
      useNameAvailability('quiet harbor', undefined, 0)
    );
    await waitFor(() => expect(result.current.status).toBe(Availability.ERROR));
    fail = false;
    act(() => result.current.retry());
    await waitFor(() =>
      expect(result.current.status).toBe(Availability.AVAILABLE)
    );
  });
});
