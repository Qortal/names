import type { PublishedResource } from '../api/names';

/** Each service published, with how many resources, the most used first. */
export function countByService(
  items: PublishedResource[]
): Array<[string, number]> {
  const counts = new Map<string, number>();
  for (const item of items) {
    counts.set(item.service, (counts.get(item.service) ?? 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}
