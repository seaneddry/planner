import type { ListEntry, ListSort } from '../types';

export const LIST_SORTS: { value: ListSort; label: string }[] = [
  { value: 'custom', label: 'Custom' },
  { value: 'az', label: 'A to Z' },
  { value: 'za', label: 'Z to A' },
  { value: 'unpacked', label: 'Not packed first' },
  { value: 'newest', label: 'Newest first' },
];

const byName = (a: string, b: string) => a.localeCompare(b, 'en', { numeric: true, sensitivity: 'base' });

/** Groups entries by section and puts both in the chosen order. Entries without a section have the key ''. */
export function arrange(rows: ListEntry[], sortBy: ListSort, sectionOrder: string[]): [string, ListEntry[]][] {
  const groups = new Map<string, ListEntry[]>();
  for (const r of rows) {
    const key = r.section ?? '';
    const group = groups.get(key);
    if (group) group.push(r);
    else groups.set(key, [r]);
  }

  const place = (s: string) => {
    const i = sectionOrder.indexOf(s);
    return i < 0 ? sectionOrder.length : i;
  };
  const sections = [...groups.entries()].sort(([a], [b]) => {
    if (sortBy === 'az') return byName(a, b);
    if (sortBy === 'za') return byName(b, a);
    return place(a) - place(b) || byName(a, b);
  });

  const compare = (a: ListEntry, b: ListEntry): number => {
    if (sortBy === 'az') return byName(a.text, b.text);
    if (sortBy === 'za') return byName(b.text, a.text);
    if (sortBy === 'unpacked') return Number(a.done) - Number(b.done) || a.sort - b.sort;
    if (sortBy === 'newest') return (b.created_at ?? '').localeCompare(a.created_at ?? '') || a.sort - b.sort;
    return a.sort - b.sort;
  };
  return sections.map(([key, list]) => [key, [...list].sort(compare)]);
}

/** Moves one element of a list to another position. */
export function moveTo<T>(list: T[], from: number, to: number): T[] {
  const next = [...list];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}
