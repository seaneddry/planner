import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Section } from './Bits';
import { HabitDaySheet, useToggleCheck } from './HabitDay';
import { activeHabits, cellColor, indexLogs, useHabitLogs, useHabits } from '../lib/habits';
import { addDays, daysBetween, monthLabel, monthStart, todayKL } from '../lib/dates';
import type { Habit } from '../types';

/** Habits on the Today screen (Personal only): the last 7 days on a phone, this month on a laptop. */
export function HabitsToday({ wide }: { wide: boolean }) {
  const today = todayKL();
  const from = wide ? monthStart(today) : addDays(today, -6);
  const habits = useHabits();
  const logs = useHabitLogs(from, today);
  const list = activeHabits(habits.data);
  const idx = indexLogs(logs.data);
  const [pick, setPick] = useState<{ habit: Habit; day: string } | null>(null);
  const toggleCheck = useToggleCheck();
  const tap = (h: Habit, d: string) => (h.kind === 'check' ? void toggleCheck(h, d, idx.get(h.id)?.get(d)) : setPick({ habit: h, day: d }));

  if (habits.data && list.length === 0) {
    return (
      <Section title="Habits today" action={<Link to="/habits/new" className="show-all">Add a habit</Link>}>
        <div className="empty-line">Track gym, journaling, mood and more as a grid of coloured boxes.</div>
      </Section>
    );
  }
  if (!list.length) return null;

  const monthEndDay = addDays(monthStart(addDays(monthStart(today), 32)), -1);
  const days: string[] = [];
  for (let d = from; d <= (wide ? monthEndDay : today); d = addDays(d, 1)) days.push(d);

  const state = (h: Habit) => {
    const log = idx.get(h.id)?.get(today);
    if (!log) return 'Not yet today';
    if (h.kind === 'check') return 'Done today';
    return h.options.find((o) => o.id === log.option_id)?.label ?? 'Logged';
  };

  const cell = (h: Habit, d: string, cls = '') => {
    const log = idx.get(h.id)?.get(d);
    const style = { background: cellColor(h, log, d, today) };
    const c = `habit-cell ${cls} ${d === today ? 'is-today' : ''}`;
    if (d > today) return <span key={d} className={c} style={style} aria-hidden="true" />;
    return <button key={d} className={c} style={style} onClick={() => tap(h, d)} aria-label={`${h.name}, ${d}`} />;
  };

  const elapsed = daysBetween(from, today) + 1;

  return (
    <>
      <Section
        title={wide ? `Habits · ${monthLabel(today).split(' ')[0]}` : 'Habits today'}
        plain={wide}
        action={
          <Link to="/habits" className="show-all">
            {wide ? 'Week · Month · Year' : 'Open grid'}
          </Link>
        }
      >
        {wide ? (
          <div className="card habit-card">
            <div className="habit-scroll">
              <div className="habit-month" style={{ gridTemplateColumns: `160px repeat(${days.length}, minmax(14px, 1fr)) 48px` }}>
                <span />
                {days.map((d) => (
                  <span key={d} className={`habit-head ${d === today ? 'is-today' : ''}`}>
                    {Number(d.slice(8))}
                  </span>
                ))}
                <span />
                {list.map((h) => {
                  const n = [...(idx.get(h.id)?.keys() ?? [])].filter((d) => d >= from && d <= today).length;
                  return (
                    <HabitMonthRow key={h.id} name={h.name} pct={`${Math.round((n / elapsed) * 100)}%`}>
                      {days.map((d) => cell(h, d))}
                    </HabitMonthRow>
                  );
                })}
              </div>
            </div>
          </div>
        ) : (
          list.map((h) => (
            <div key={h.id} className="habit-today-row">
              <button className="habit-today-main" onClick={() => setPick({ habit: h, day: today })}>
                <span className="item-title">{h.name}</span>
                <span className="item-meta">{state(h)}</span>
              </button>
              <span className="habit-strip" aria-label="Last 7 days">
                {days.map((d) => cell(h, d, 'habit-cell-sm'))}
              </span>
            </div>
          ))
        )}
      </Section>
      {pick ? <HabitDaySheet habit={pick.habit} day={pick.day} today={today} log={idx.get(pick.habit.id)?.get(pick.day)} onClose={() => setPick(null)} /> : null}
    </>
  );
}

function HabitMonthRow({ name, pct, children }: { name: string; pct: string; children: React.ReactNode }) {
  return (
    <>
      <span className="habit-name">{name}</span>
      {children}
      <span className="habit-count">{pct}</span>
    </>
  );
}
