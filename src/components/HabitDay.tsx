import { useRef } from 'react';
import { useToast } from './Toast';
import { Icon } from './Icon';
import { clearHabitDay, setHabitDay } from '../api';
import { errorMessage, useBump } from '../lib/useQuery';
import { relativeDay, shortDate } from '../lib/dates';
import type { Habit, HabitLog } from '../types';

interface Choice {
  key: string;
  label: string;
  color: string;
  optionId: string | null;
}

function choices(habit: Habit): Choice[] {
  if (habit.kind === 'check') return [{ key: 'done', label: 'Done', color: habit.color, optionId: null }];
  return habit.options.map((o) => ({ key: o.id, label: o.label, color: o.color, optionId: o.id }));
}

/** Picks or clears what a habit was on one day. Used in a sheet on the phone and a panel on a laptop. */
export function HabitDayPicker({ habit, day, log, onDone }: { habit: Habit; day: string; log: HabitLog | undefined; onDone?: () => void }) {
  const bump = useBump();
  const toast = useToast();

  async function pick(c: Choice) {
    try {
      const same = log && (habit.kind === 'check' || log.option_id === c.optionId);
      if (same) await clearHabitDay(log);
      else await setHabitDay(log, habit.id, day, c.optionId);
      bump();
      onDone?.();
    } catch (e) {
      toast(errorMessage(e));
    }
  }

  async function clear() {
    if (!log) return onDone?.();
    try {
      await clearHabitDay(log);
      bump();
      onDone?.();
    } catch (e) {
      toast(errorMessage(e));
    }
  }

  return (
    <div className="habit-picker">
      {choices(habit).map((c) => {
        const on = !!log && (habit.kind === 'check' || log.option_id === c.optionId);
        return (
          <button key={c.key} className={`habit-choice ${on ? 'is-on' : ''}`} onClick={() => void pick(c)} aria-pressed={on}>
            <span className="habit-swatch" style={{ background: c.color }} aria-hidden="true" />
            <span className="habit-choice-label">{c.label}</span>
            {on ? <Icon name="check" size={18} strokeWidth={2.6} /> : null}
          </button>
        );
      })}
      {log ? (
        <button className="habit-clear" onClick={() => void clear()}>
          {habit.kind === 'check' ? 'Mark as not done' : 'Clear this day'}
        </button>
      ) : null}
    </div>
  );
}

/** Done / not done habits flip straight away when a box is tapped; only option habits ask which option. */
export function useToggleCheck() {
  const bump = useBump();
  const toast = useToast();
  const busy = useRef(new Set<string>());
  return async (habit: Habit, day: string, log: HabitLog | undefined) => {
    const key = `${habit.id}:${day}`;
    if (busy.current.has(key)) return; // ignore a quick double tap while the first one saves
    busy.current.add(key);
    try {
      if (log) await clearHabitDay(log);
      else await setHabitDay(undefined, habit.id, day, null);
      bump();
    } catch (e) {
      toast(errorMessage(e));
    } finally {
      busy.current.delete(key);
    }
  };
}

export function dayTitle(day: string, today: string): string {
  const r = relativeDay(day, today);
  return r === 'Today' || r === 'Yesterday' ? `${r} · ${shortDate(day)}` : shortDate(day);
}

export function HabitDaySheet({ habit, day, today, log, onClose }: { habit: Habit; day: string; today: string; log: HabitLog | undefined; onClose: () => void }) {
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label={habit.name} onClick={(e) => e.stopPropagation()}>
        <div className="sheet-grabber" />
        <div className="habit-sheet-head">
          <div>
            <h2>{habit.name}</h2>
            <div className="muted">{dayTitle(day, today)}</div>
          </div>
          <button className="icon-circle" onClick={onClose} aria-label="Close">
            <Icon name="x" size={18} />
          </button>
        </div>
        <div className="sheet-body">
          <HabitDayPicker habit={habit} day={day} log={log} onDone={onClose} />
        </div>
      </div>
    </div>
  );
}
