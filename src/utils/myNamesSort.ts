/** The orders My names offers for the names under the primary one. */
export type MyNamesSort =
  | 'oldest'
  | 'newest'
  | 'name'
  | 'name_desc'
  | 'avatar'
  | 'no_avatar'
  | 'shortest'
  | 'for_sale';

export const MY_NAMES_SORTS: MyNamesSort[] = [
  'oldest',
  'newest',
  'name',
  'name_desc',
  'avatar',
  'no_avatar',
  'shortest',
  'for_sale',
];

export interface MyNamesSortContext {
  /** Whether each name has an avatar; undefined while it is checked. */
  avatars: Record<string, boolean | undefined>;
  /** The names the account has on sale. */
  forSale: ReadonlySet<string>;
}

const byName = (a: string, b: string) =>
  a.localeCompare(b, undefined, { sensitivity: 'base', numeric: true });

/** Characters as people count them, so an emoji counts once. */
const length = (name: string) => [...name].length;

/**
 * The account's names in the chosen order. They come in Core's order, which
 * lists an account's names oldest registration first (GET_ACCOUNT_NAMES
 * gives no dates of its own), so that order is "registered: oldest first",
 * its reverse is "newest first", and every other sort falls back on it.
 */
export function sortMyNames<T extends { name: string }>(
  names: readonly T[],
  sort: MyNamesSort,
  { avatars, forSale }: MyNamesSortContext
): T[] {
  const position = new Map(names.map((item, index) => [item.name, index]));
  const registered = (a: T, b: T) =>
    (position.get(a.name) ?? 0) - (position.get(b.name) ?? 0);
  // A name whose avatar is still being checked sits between the two groups.
  const avatarRank = (item: T, wanted: boolean) => {
    const has = avatars[item.name];
    if (has === undefined) return 1;
    return has === wanted ? 0 : 2;
  };
  const list = [...names];
  switch (sort) {
    case 'newest':
      return list.sort((a, b) => registered(b, a));
    case 'name':
      return list.sort((a, b) => byName(a.name, b.name) || registered(a, b));
    case 'name_desc':
      return list.sort((a, b) => byName(b.name, a.name) || registered(a, b));
    case 'avatar':
    case 'no_avatar': {
      const wanted = sort === 'avatar';
      return list.sort(
        (a, b) =>
          avatarRank(a, wanted) - avatarRank(b, wanted) || registered(a, b)
      );
    }
    case 'shortest':
      return list.sort(
        (a, b) => length(a.name) - length(b.name) || byName(a.name, b.name)
      );
    case 'for_sale':
      return list.sort(
        (a, b) =>
          Number(forSale.has(b.name)) - Number(forSale.has(a.name)) ||
          registered(a, b)
      );
    default:
      return list;
  }
}
