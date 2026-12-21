import { addDays, addMonths } from './dates.ts';
import type { Item, Repeat, SpaceFilter } from '../types';

export const WRAP_HOUR = 21;

export type Decision = { do: 'done' } | { do: 'drop'; skip?: boolean } | { do: 'move'; to: string; label: 'tomorrow' | 'later' } | { do: 'keep' };

/** What is still open tonight: overdue, due today, and to-dos without a date. The same list as Today's to-do card. */
export function leftovers(items: Item[], space: SpaceFilter, today: string): Item[] {
  const rank = (i: Item) => (i.due_on ? (i.due_on < today ? 0 : 1) : 2);
  return items
    .filter((i) => i.status === 'open' && (space === 'all' || i.space === space) && i.kind !== 'follow_up')
    .filter((i) => (i.due_on ? i.due_on <= today : i.kind === 'task' || i.kind === 'reminder'))
    .sort((a, b) => rank(a) - rank(b) || (a.due_on ?? '').localeCompare(b.due_on ?? '') || b.priority - a.priority || a.created_at.localeCompare(b.created_at));
}

/** The next date of a repeating item after today. Matches planner_next_date in the database. */
export function nextRepeat(due: string, repeat: Repeat, every: number, today: string): string {
  const n = Math.max(1, every);
  const step = (d: string) => {
    if (repeat === 'daily') return addDays(d, n);
    if (repeat === 'weekly') return addDays(d, 7 * n);
    if (repeat === 'monthly') return addMonths(d, n);
    if (repeat === 'yearly') return addMonths(d, 12 * n);
    const wd = new Date(`${d}T00:00:00Z`).getUTCDay();
    return addDays(d, wd === 5 ? 3 : wd === 6 ? 2 : 1);
  };
  let d = step(due);
  while (d <= today) d = step(d);
  return d;
}

export function tally(ds: Decision[]) {
  const n = (f: (d: Decision) => boolean) => ds.filter(f).length;
  return [
    { n: n((d) => d.do === 'done'), l: 'finished' },
    { n: n((d) => d.do === 'move' && d.label === 'tomorrow'), l: 'moved to the next day' },
    { n: n((d) => d.do === 'move' && d.label === 'later'), l: 'saved for later' },
    { n: n((d) => d.do === 'keep'), l: 'kept without a date' },
    { n: n((d) => d.do === 'drop' && !!d.skip), l: 'skipped until next time' },
    { n: n((d) => d.do === 'drop' && !d.skip), l: 'dropped' },
  ].filter((x) => x.n);
}

const KEY = 'planner:wrap-closed';

/** Finished, or "Not tonight": the card stays away until tomorrow evening. Kept on this device. */
export function closeWrapUp(day: string): void {
  try {
    localStorage.setItem(KEY, day);
  } catch {
    /* ignore */
  }
}
export function wrapUpClosed(day: string): boolean {
  try {
    return localStorage.getItem(KEY) === day;
  } catch {
    return false;
  }
}
