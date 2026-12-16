import { listHabitLogs, listHabits } from '../api';
import { useQuery } from './useQuery';
import { addDays } from './dates';
import type { Habit, HabitLog } from '../types';

/** Colours offered for habits and options. Chosen to stay readable on light and dark backgrounds. */
export const HABIT_COLORS = ['#2f9e6b', '#3b6fd8', '#e07b39', '#7a5af8', '#d08a00', '#d6455d', '#0f9aa8', '#6b7280'];

export const EMPTY_CELL = 'var(--habit-empty)';
export const FUTURE_CELL = 'var(--habit-future)';

export function useHabits() {
  return useQuery(listHabits, [], 'habits');
}

export function useHabitLogs(from: string, to: string) {
  return useQuery(() => listHabitLogs(from, to), [from, to], `habit-logs-${from}-${to}`);
}

export function activeHabits(habits: Habit[] | undefined): Habit[] {
  return (habits ?? []).filter((h) => !h.archived_at);
}

/** habit id -> day -> log */
export type LogIndex = Map<string, Map<string, HabitLog>>;

export function indexLogs(logs: HabitLog[] | undefined): LogIndex {
  const m: LogIndex = new Map();
  for (const l of logs ?? []) {
    let d = m.get(l.habit_id);
    if (!d) m.set(l.habit_id, (d = new Map()));
    d.set(l.day, l);
  }
  return m;
}

/** The colour a day's box shows, or null when nothing is logged. */
export function logColor(habit: Habit, log: HabitLog | undefined): string | null {
  if (!log) return null;
  if (habit.kind === 'check') return habit.color;
  return habit.options.find((o) => o.id === log.option_id)?.color ?? null;
}

export function cellColor(habit: Habit, log: HabitLog | undefined, day: string, today: string): string {
  if (day > today) return FUTURE_CELL;
  return logColor(habit, log) ?? EMPTY_CELL;
}

/** Days in a row with something logged, ending today (or yesterday if today is still open). */
export function currentStreak(days: Map<string, HabitLog> | undefined, today: string): number {
  if (!days) return 0;
  let d = days.has(today) ? today : addDays(today, -1);
  let n = 0;
  while (days.has(d)) {
    n++;
    d = addDays(d, -1);
  }
  return n;
}

export function bestStreak(days: Map<string, HabitLog> | undefined, from: string, to: string): number {
  if (!days) return 0;
  let best = 0;
  let run = 0;
  for (let d = from; d <= to; d = addDays(d, 1)) {
    if (days.has(d)) best = Math.max(best, ++run);
    else run = 0;
  }
  return best;
}

export function countLogged(days: Map<string, HabitLog> | undefined, from: string, to: string): number {
  if (!days) return 0;
  let n = 0;
  for (const d of days.keys()) if (d >= from && d <= to) n++;
  return n;
}

/** One colour swatch per option, or the habit's colour, for lists and legends. */
export function habitSwatches(h: Habit): string[] {
  return h.kind === 'options' ? h.options.map((o) => o.color) : [h.color];
}
