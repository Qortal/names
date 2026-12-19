import { describe, expect, it } from 'vitest';
import { MY_NAMES_SORTS, sortMyNames, type MyNamesSort } from './myNamesSort';

// In Core's order: oldest registration first.
const NAMES = ['delta', 'Alpha', 'charlie2', 'bravo', 'charlie10', 'ox'].map(
  (name) => ({ name })
);

const sorted = (
  sort: MyNamesSort,
  context: Partial<Parameters<typeof sortMyNames>[2]> = {}
) =>
  sortMyNames(NAMES, sort, {
    avatars: {},
    forSale: new Set(),
    ...context,
  }).map((item) => item.name);

describe('sortMyNames', () => {
  it("keeps Core's order for the oldest registration first", () => {
    expect(sorted('oldest')).toEqual(NAMES.map((item) => item.name));
  });

  it('reverses it for the newest first', () => {
    expect(sorted('newest')).toEqual(NAMES.map((item) => item.name).reverse());
  });

  it('sorts by name either way, ignoring case and reading numbers whole', () => {
    expect(sorted('name')).toEqual([
      'Alpha',
      'bravo',
      'charlie2',
      'charlie10',
      'delta',
      'ox',
    ]);
    expect(sorted('name_desc')).toEqual([
      'ox',
      'delta',
      'charlie10',
      'charlie2',
      'bravo',
      'Alpha',
    ]);
  });

  it('puts names with an avatar first, or those without one', () => {
    const avatars = { bravo: true, ox: true, delta: false, Alpha: false };
    // charlie2 and charlie10 are still being checked: they go in between.
    expect(sorted('avatar', { avatars })).toEqual([
      'bravo',
      'ox',
      'charlie2',
      'charlie10',
      'delta',
      'Alpha',
    ]);
    expect(sorted('no_avatar', { avatars })).toEqual([
      'delta',
      'Alpha',
      'charlie2',
      'charlie10',
      'bravo',
      'ox',
    ]);
  });

  it('puts the shortest first, counting an emoji once', () => {
    const names = ['abcd', '🐉🐉', 'abc', 'ab'].map((name) => ({ name }));
    expect(
      sortMyNames(names, 'shortest', { avatars: {}, forSale: new Set() }).map(
        (item) => item.name
      )
    ).toEqual(['🐉🐉', 'ab', 'abc', 'abcd']);
  });

  it('puts the names on sale first', () => {
    expect(sorted('for_sale', { forSale: new Set(['ox', 'bravo']) })).toEqual([
      'bravo',
      'ox',
      'delta',
      'Alpha',
      'charlie2',
      'charlie10',
    ]);
  });

  it('never changes the list it is given', () => {
    const copy = [...NAMES];
    for (const sort of MY_NAMES_SORTS) sorted(sort);
    expect(NAMES).toEqual(copy);
  });
});
