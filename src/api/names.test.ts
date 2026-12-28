import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  fetchCalls,
  fetchCallsFor,
  mockFetchRoute,
  mockQortalRequest,
  qortalCallsFor,
} from '../test/setup';
import {
  ACCOUNT_NAMES_PAGE,
  fetchAccountNames,
  fetchNamesForSale,
  fetchPrimaryName,
  FOR_SALE_MAX_PAGES,
  FOR_SALE_PAGE,
  AVATAR_BATCH,
  checkAvatars,
  fetchNameState,
  forgetAvatar,
  getUnitFee,
  knownAvatar,
  rememberAvatar,
  resetNamesApiCaches,
} from './names';

const row = (i: number) => ({ name: `name${i}`, salePrice: i });

describe('names for sale', () => {
  it('loads page by page, never with limit=0, and reports each page', async () => {
    const total = FOR_SALE_PAGE * 2 + 30;
    mockFetchRoute('/names/forsale', (url: URL) => {
      const limit = Number(url.searchParams.get('limit'));
      const offset = Number(url.searchParams.get('offset'));
      expect(limit).toBe(FOR_SALE_PAGE);
      return Array.from(
        { length: Math.max(0, Math.min(limit, total - offset)) },
        (_, i) => row(offset + i)
      );
    });
    const pages: Array<[number, boolean]> = [];
    const rows = await fetchNamesForSale({
      onPage: (r, done) => pages.push([r.length, done]),
    });
    expect(rows).toHaveLength(total);
    expect(fetchCallsFor('/names/forsale')).toHaveLength(3);
    expect(fetchCalls.some((path) => /limit=0(&|$)/.test(path))).toBe(false);
    expect(pages).toEqual([
      [FOR_SALE_PAGE, false],
      [FOR_SALE_PAGE * 2, false],
      [total, true],
    ]);
  });

  it('stops after one short page', async () => {
    mockFetchRoute('/names/forsale', [row(1), row(2)]);
    await expect(fetchNamesForSale()).resolves.toHaveLength(2);
    expect(fetchCallsFor('/names/forsale')).toHaveLength(1);
  });

  it('keeps a name once when it shows up on two pages', async () => {
    mockFetchRoute('/names/forsale', (url: URL) => {
      const offset = Number(url.searchParams.get('offset'));
      // A sale ended between the two requests: name99 moves to page 2.
      return offset === 0
        ? Array.from({ length: FOR_SALE_PAGE }, (_, i) => row(i))
        : [row(99), row(100)];
    });
    const rows = await fetchNamesForSale();
    expect(rows).toHaveLength(FOR_SALE_PAGE + 1);
    expect(rows.filter((r) => r.name === 'name99')).toHaveLength(1);
  });

  it('returns what it has at the page ceiling', async () => {
    mockFetchRoute('/names/forsale', (url: URL) => {
      const offset = Number(url.searchParams.get('offset'));
      return Array.from({ length: FOR_SALE_PAGE }, (_, i) => row(offset + i));
    });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const rows = await fetchNamesForSale();
    expect(rows).toHaveLength(FOR_SALE_PAGE * FOR_SALE_MAX_PAGES);
    expect(warn).toHaveBeenCalledOnce();
  });

  it('throws on a node error instead of storing garbage', async () => {
    mockFetchRoute(
      '/names/forsale',
      () => new Response('nope', { status: 500 })
    );
    await expect(fetchNamesForSale()).rejects.toThrow(/500/);
    mockFetchRoute('/names/forsale', { error: 1000 });
    await expect(fetchNamesForSale()).rejects.toThrow(/unexpected/);
  });
});

describe('account names', () => {
  it('pages GET_ACCOUNT_NAMES and merges duplicates', async () => {
    mockQortalRequest('GET_ACCOUNT_NAMES', (request) => {
      expect(request.limit).toBe(ACCOUNT_NAMES_PAGE);
      const offset = Number(request.offset);
      if (offset === 0) {
        return Array.from({ length: ACCOUNT_NAMES_PAGE }, (_, i) => ({
          name: `n${i}`,
          owner: 'Q1',
        }));
      }
      return [
        { name: 'n0', owner: 'Q1' },
        { name: 'last', owner: 'Q1' },
      ];
    });
    const names = await fetchAccountNames('Q1');
    expect(names).toHaveLength(ACCOUNT_NAMES_PAGE + 1);
    expect(qortalCallsFor('GET_ACCOUNT_NAMES')).toHaveLength(2);
  });

  it.each([
    [ACCOUNT_NAMES_PAGE, 2],
    [ACCOUNT_NAMES_PAGE + 50, 1],
  ])(
    'are read no further when an answer has all %i of them',
    async (count, reads) => {
      // The node's q-apps.js leaves out the limit and the offset.
      mockQortalRequest(
        'GET_ACCOUNT_NAMES',
        Array.from({ length: count }, (_, i) => ({
          name: `n${i}`,
          owner: 'Q1',
        }))
      );
      expect(await fetchAccountNames('Q1')).toHaveLength(count);
      expect(qortalCallsFor('GET_ACCOUNT_NAMES')).toHaveLength(reads);
    }
  );

  it('throws rather than report no names when the answer is not a list', async () => {
    mockQortalRequest('GET_ACCOUNT_NAMES', { error: 'node offline' });
    await expect(fetchAccountNames('Q1')).rejects.toThrow(/unexpected/);
  });
});

describe('the primary name', () => {
  it("is '' only when the node says that there is none", async () => {
    mockFetchRoute('/names/primary/', { owner: 'Q1' });
    expect(await fetchPrimaryName('Q1')).toBe('');
    mockFetchRoute('/names/primary/', { error: 1, message: 'try later' });
    await expect(fetchPrimaryName('Q1')).rejects.toThrow(/names\/primary/);
  });
});

describe("a name's state", () => {
  it('tells a name nobody has from one the node could not check', async () => {
    mockFetchRoute(
      '/names/',
      () =>
        new Response(JSON.stringify({ error: 401, message: 'name unknown' }), {
          status: 404,
        })
    );
    expect(await fetchNameState('renamed')).toEqual({
      name: 'renamed',
      owner: '',
      forSale: false,
      price: null,
    });
    mockFetchRoute('/names/', () => new Response('busy', { status: 503 }));
    expect(await fetchNameState('renamed')).toBeNull();
    mockFetchRoute('/names/', () => {
      throw new Error('Failed to fetch');
    });
    expect(await fetchNameState('renamed')).toBeNull();
  });
});

describe('unit fee', () => {
  beforeEach(() => resetNamesApiCaches());

  it('converts from QORT satoshis and fetches once per type', async () => {
    mockFetchRoute('/transactions/unitfee', '125000000');
    await expect(getUnitFee('REGISTER_NAME')).resolves.toBe(1.25);
    await expect(getUnitFee('REGISTER_NAME')).resolves.toBe(1.25);
    await getUnitFee('UPDATE_NAME');
    expect(fetchCallsFor('/transactions/unitfee')).toEqual([
      '/transactions/unitfee?txType=REGISTER_NAME',
      '/transactions/unitfee?txType=UPDATE_NAME',
    ]);
  });

  it('forgets a failed lookup so the next call retries', async () => {
    mockFetchRoute(
      '/transactions/unitfee',
      () => new Response('', { status: 503 })
    );
    await expect(getUnitFee('BUY_NAME')).rejects.toThrow(/503/);
    mockFetchRoute('/transactions/unitfee', '1000000');
    await expect(getUnitFee('BUY_NAME')).resolves.toBe(0.01);
  });

  it('refuses an answer that is not a number', async () => {
    mockFetchRoute('/transactions/unitfee', 'oops');
    await expect(getUnitFee('SELL_NAME')).rejects.toThrow(/not a number/);
  });
});

describe('avatar check', () => {
  beforeEach(() => resetNamesApiCaches());

  it('asks for every name in one exact-match search and caches both answers', async () => {
    const search = vi.fn((url: URL) => {
      expect(url.searchParams.get('service')).toBe('THUMBNAIL');
      expect(url.searchParams.get('identifier')).toBe('qortal_avatar');
      expect(url.searchParams.get('prefix')).toBeNull();
      expect(url.searchParams.getAll('name')).toEqual([
        'alice',
        'bob smith',
        'carol',
      ]);
      expect(url.searchParams.get('limit')).toBe('3');
      return [
        { name: 'alice', service: 'THUMBNAIL', identifier: 'qortal_avatar' },
      ];
    });
    mockFetchRoute('/arbitrary/resources/searchsimple', search);

    const first = await checkAvatars(['alice', 'bob smith', 'carol', 'alice']);
    expect([...first.entries()]).toEqual([
      ['alice', true],
      ['bob smith', false],
      ['carol', false],
    ]);
    expect(search).toHaveBeenCalledTimes(1);
    expect(fetchCalls[0]).toContain('name=bob%20smith');

    // Cached: no second request, not even for the names without an avatar.
    await checkAvatars(['carol', 'alice']);
    expect(search).toHaveBeenCalledTimes(1);
    expect(knownAvatar('carol')).toBe(false);

    // Forgetting one name asks again for that name only.
    forgetAvatar('carol');
    mockFetchRoute('/arbitrary/resources/searchsimple', (url: URL) => {
      expect(url.searchParams.getAll('name')).toEqual(['carol']);
      return [{ name: 'carol' }];
    });
    await expect(checkAvatars(['alice', 'carol'])).resolves.toEqual(
      new Map([
        ['alice', true],
        ['carol', true],
      ])
    );
  });

  it('splits long lists into batches of 50', async () => {
    const names = Array.from(
      { length: AVATAR_BATCH * 2 + 1 },
      (_, i) => `n${i}`
    );
    const sizes: number[] = [];
    mockFetchRoute('/arbitrary/resources/searchsimple', (url: URL) => {
      sizes.push(url.searchParams.getAll('name').length);
      return [{ name: 'n100' }];
    });
    const result = await checkAvatars(names);
    expect(sizes).toEqual([AVATAR_BATCH, AVATAR_BATCH, 1]);
    expect(result.get('n100')).toBe(true);
    expect(result.get('n0')).toBe(false);
  });

  it('merges concurrent callers into one request', async () => {
    const search = vi.fn(() => [{ name: 'alice' }]);
    mockFetchRoute('/arbitrary/resources/searchsimple', search);
    const [a, b] = await Promise.all([
      checkAvatars(['alice', 'bob']),
      checkAvatars(['bob']),
    ]);
    expect(a.get('alice')).toBe(true);
    expect(b.get('bob')).toBe(false);
    expect(search).toHaveBeenCalledTimes(1);
  });

  it('gathers names asked for separately within a moment into one search', async () => {
    const search = vi.fn(() => [{ name: 'carol' }]);
    mockFetchRoute('/arbitrary/resources/searchsimple', search);
    const first = checkAvatars(['alice']);
    await Promise.resolve();
    const second = checkAvatars(['carol']);
    await expect(first).resolves.toEqual(new Map([['alice', false]]));
    await expect(second).resolves.toEqual(new Map([['carol', true]]));
    expect(search).toHaveBeenCalledTimes(1);
    const query = fetchCallsFor('/arbitrary/resources/searchsimple')[0];
    expect(query).toContain('name=alice');
    expect(query).toContain('name=carol');
  });

  it('caches nothing when the search fails, so the next check asks again', async () => {
    mockFetchRoute(
      '/arbitrary/resources/searchsimple',
      () => new Response('', { status: 500 })
    );
    await expect(checkAvatars(['alice'])).rejects.toThrow(/500/);
    expect(knownAvatar('alice')).toBeNull();
    mockFetchRoute('/arbitrary/resources/searchsimple', [{ name: 'alice' }]);
    await expect(checkAvatars(['alice'])).resolves.toEqual(
      new Map([['alice', true]])
    );
  });

  it('forgets an answer after 5 minutes', async () => {
    vi.useFakeTimers();
    try {
      rememberAvatar('alice', false);
      expect(knownAvatar('alice')).toBe(false);
      vi.advanceTimersByTime(5 * 60_000 + 1);
      expect(knownAvatar('alice')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});
