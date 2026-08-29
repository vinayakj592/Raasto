import type { Item } from '@raasto/shared';

/**
 * The feed's grouping model: multi-file drops share a groupId and collapse
 * into one entry. The current route view renders items flat and only uses
 * dayLabel; the grouped shape is what a group card (and the server's ZIP
 * endpoint) will consume — see ROADMAP.md.
 */

export type Filter = 'all' | 'file' | 'image' | 'link' | 'text';

export type FeedEntry =
  | { kind: 'item'; item: Item }
  | { kind: 'group'; groupId: string; items: Item[] };

export function buildFeed(items: Item[], filter: Filter): FeedEntry[] {
  const filtered = filter === 'all' ? items : items.filter((i) => i.type === filter);
  const groups = new Map<string, Item[]>();
  for (const item of filtered) {
    if (item.groupId) {
      const list = groups.get(item.groupId) ?? [];
      list.push(item);
      groups.set(item.groupId, list);
    }
  }
  const entries: FeedEntry[] = [];
  const emitted = new Set<string>();
  for (const item of filtered) {
    const group = item.groupId ? groups.get(item.groupId) : undefined;
    if (item.groupId && group && group.length >= 2) {
      if (!emitted.has(item.groupId)) {
        emitted.add(item.groupId);
        entries.push({ kind: 'group', groupId: item.groupId, items: group });
      }
    } else {
      entries.push({ kind: 'item', item });
    }
  }
  return entries;
}

export function dayLabel(timestamp: number, now = Date.now()): string {
  const startOfDay = (t: number) => {
    const d = new Date(t);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  };
  const days = Math.round((startOfDay(now) - startOfDay(timestamp)) / 86_400_000);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  return new Date(timestamp).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}
