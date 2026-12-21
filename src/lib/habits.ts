import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { clearHabitDay, listHabitLogs, listHabits, newId, setHabitDay } from '../api';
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

export function indexLogs(logs: HabitLog[] | undefined, overrides?: Map<string, Pending>): LogIndex {
  const m: LogIndex = new Map();
  const put = (l: HabitLog) => {
    let d = m.get(l.habit_id);
    if (!d) m.set(l.habit_id, (d = new Map()));
    d.set(l.day, l);
  };
  for (const l of logs ?? []) put(l);
  for (const [key, p] of overrides ?? []) {
    if (p.log) put(p.log);
    else {
      const [habitId, day] = key.split('|');
      m.get(habitId)?.delete(day);
    }
  }
  return m;
}

/* ------------------------------------------------------------------ instant taps
   A tap changes the box at once: the new state is kept here while it saves, and
   saves for the same box run one after another, so quick taps can't clash. */

interface Pending {
  log: HabitLog | null;
  saving: number;
}

let pending = new Map<string, Pending>();
const listeners = new Set<() => void>();
const queues = new Map<string, Promise<void>>();

function emit() {
  pending = new Map(pending);
  listeners.forEach((l) => l());
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** The logs index with any taps that are still saving already applied. */
export function useLogIndex(logs: HabitLog[] | undefined): LogIndex {
  const overrides = useSyncExternalStore(subscribe, () => pending);
  // Fresh data from the server replaces taps that have finished saving.
  useEffect(() => {
    let changed = false;
    for (const [k, p] of pending) if (p.saving === 0) (pending.delete(k), (changed = true));
    if (changed) emit();
  }, [logs]);
  return useMemo(() => indexLogs(logs, overrides), [logs, overrides]);
}

/**
 * Sets a habit's day to an option (or done, with null), or clears it with `undefined`.
 * The box updates straight away; the save runs in the background.
 */
export function logHabitDay(
  habitId: string,
  day: string,
  current: HabitLog | undefined,
  optionId: string | null | undefined,
  onSaved: () => void,
  onError: (e: unknown) => void,
): void {
  const key = `${habitId}|${day}`;
  const next: HabitLog | null =
    optionId === undefined ? null : current ? { ...current, option_id: optionId } : { id: newId(), habit_id: habitId, day, option_id: optionId };
  const p = pending.get(key);
  pending.set(key, { log: next, saving: (p?.saving ?? 0) + 1 });
  emit();

  const run = async () => {
    if (next === null) {
      if (current) await clearHabitDay(current);
    } else await setHabitDay(current, habitId, day, next.option_id, next.id);
  };
  const prev = queues.get(key) ?? Promise.resolve();
  const job = prev.then(run).then(
    () => {
      const q = pending.get(key);
      if (q) q.saving--;
      onSaved();
    },
    (e) => {
      pending.delete(key);
      emit();
      onError(e);
    },
  );
  queues.set(key, job);
  void job.finally(() => {
    if (queues.get(key) === job) queues.delete(key);
  });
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
