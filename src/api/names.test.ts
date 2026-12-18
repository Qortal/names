import { describe, expect, it, vi } from 'vitest';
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
  FOR_SALE_MAX_PAGES,
  FOR_SALE_PAGE,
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

  it('throws rather than report no names when the answer is not a list', async () => {
    mockQortalRequest('GET_ACCOUNT_NAMES', { error: 'node offline' });
    await expect(fetchAccountNames('Q1')).rejects.toThrow(/unexpected/);
  });
});
