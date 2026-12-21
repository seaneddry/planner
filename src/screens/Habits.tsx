import { Fragment, useState } from 'react';
import { Link } from 'react-router-dom';
import { Screen } from '../components/Screen';
import { Icon } from '../components/Icon';
import { OfflineBanner, Section } from '../components/Bits';
import { ErrorNotice } from '../components/States';
import { DayPanel, DaySheet, useDayPhotos } from '../components/DayPage';
import { HabitDayPicker, HabitDaySheet, dayTitle, useToggleCheck } from '../components/HabitDay';
import { useWide } from '../lib/refs';
import {
  activeHabits,
  bestStreak,
  cellColor,
  countLogged,
  currentStreak,
  habitSwatches,
  indexLogs,
  useHabitLogs,
  useHabits,
} from '../lib/habits';
import type { LogIndex } from '../lib/habits';
import { addDays, addMonths, daysBetween, isoWeekday, monthLabel, monthStart, startOfWeek, todayKL } from '../lib/dates';
import type { Habit } from '../types';

type View = 'week' | 'month' | 'year';
const VIEW_KEY = 'planner:habits-view';
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function monthEnd(iso: string): string {
  return addDays(addMonths(monthStart(iso), 1), -1);
}

function range(view: View, anchor: string): { from: string; to: string; label: string } {
  if (view === 'week') {
    const from = startOfWeek(anchor);
    const to = addDays(from, 6);
    const f = new Date(`${from}T00:00:00Z`);
    const t = new Date(`${to}T00:00:00Z`);
    const fd = f.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
    const td = t.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
    return { from, to, label: `${fd} – ${td}` };
  }
  if (view === 'month') return { from: monthStart(anchor), to: monthEnd(anchor), label: monthLabel(anchor) };
  const y = anchor.slice(0, 4);
  return { from: `${y}-01-01`, to: `${y}-12-31`, label: y };
}

function step(view: View, anchor: string, dir: 1 | -1): string {
  if (view === 'week') return addDays(anchor, 7 * dir);
  if (view === 'month') return addMonths(monthStart(anchor), dir);
  return `${Number(anchor.slice(0, 4)) + dir}-01-01`;
}

function days(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

interface CellProps {
  habit: Habit;
  day: string;
  today: string;
  idx: LogIndex;
  selected?: boolean;
  onPick?: (habit: Habit, day: string) => void;
  className?: string;
}

function Cell({ habit, day, today, idx, selected, onPick, className }: CellProps) {
  const log = idx.get(habit.id)?.get(day);
  const future = day > today;
  const style = { background: cellColor(habit, log, day, today) };
  const cls = `habit-cell ${className ?? ''} ${day === today ? 'is-today' : ''} ${selected ? 'is-selected' : ''}`;
  if (!onPick || future) return <span className={cls} style={style} aria-hidden="true" />;
  const what = log ? (habit.kind === 'check' ? 'done' : habit.options.find((o) => o.id === log.option_id)?.label ?? 'logged') : 'not logged';
  return <button className={cls} style={style} onClick={() => onPick(habit, day)} aria-label={`${habit.name}, ${dayTitle(day, today)}: ${what}`} />;
}

function Legend({ habits, photos }: { habits: Habit[]; photos?: boolean }) {
  return (
    <div className="habit-legend">
      {habits.map((h) => (
        <span key={h.id} className="habit-legend-item">
          <span className="habit-legend-swatches">
            {habitSwatches(h).map((c, i) => (
              <span key={i} className="habit-swatch habit-swatch-sm" style={{ background: c }} />
            ))}
          </span>
          {h.kind === 'options' ? `${h.name}: ${h.options.map((o) => o.label).join(' · ')}` : h.name}
        </span>
      ))}
      <span className="habit-legend-item">
        <span className="habit-swatch habit-swatch-sm" style={{ background: 'var(--habit-empty)' }} />
        Not logged
      </span>
      {photos ? (
        <span className="habit-legend-item">
          <span className="habit-swatch habit-swatch-sm year-dot-key" />
          Has photos
        </span>
      ) : null}
    </div>
  );
}

export function Habits() {
  const today = todayKL();
  const wide = useWide();
  const [view, setViewState] = useState<View>(() => {
    try {
      const v = localStorage.getItem(VIEW_KEY);
      return v === 'month' || v === 'year' ? v : 'week';
    } catch {
      return 'week';
    }
  });
  const [anchor, setAnchor] = useState(today);
  const [pick, setPick] = useState<{ habitId: string; day: string } | null>(null);
  const [yearHabit, setYearHabit] = useState<string | null>(null);
  const [openDay, setOpenDay] = useState<string | null>(null);

  const r = range(view, anchor);
  // Load the visible range plus the last 400 days, so streaks are right whatever is on screen.
  const from = r.from < addDays(today, -400) ? r.from : addDays(today, -400);
  const to = r.to > today ? r.to : today;
  const habits = useHabits();
  const logs = useHabitLogs(from, to);
  const list = activeHabits(habits.data);
  const idx = indexLogs(logs.data);

  function setView(v: View) {
    setViewState(v);
    setAnchor(today);
    setPick(null);
    setOpenDay(null);
    try {
      localStorage.setItem(VIEW_KEY, v);
    } catch {
      /* ignore */
    }
  }

  const toggleCheck = useToggleCheck();
  const onPick = (h: Habit, day: string) => {
    if (h.kind === 'check') {
      setPick(null);
      void toggleCheck(h, day, idx.get(h.id)?.get(day));
    } else setPick({ habitId: h.id, day });
  };
  const picked = pick ? list.find((h) => h.id === pick.habitId) : undefined;
  const pickedLog = picked && pick ? idx.get(picked.id)?.get(pick.day) : undefined;
  const isSel = (h: Habit, d: string) => !!pick && pick.habitId === h.id && pick.day === d;

  const moveTo = (d: string) => {
    setAnchor(d);
    setOpenDay(null);
  };
  const nav = (
    <div className="habit-period">
      <button className="icon-circle" onClick={() => moveTo(step(view, anchor, -1))} aria-label="Previous">
        <Icon name="chevron-left" size={18} />
      </button>
      <span className="habit-period-label">{r.label}</span>
      <button className="icon-circle" onClick={() => moveTo(step(view, anchor, 1))} aria-label="Next">
        <Icon name="chevron-right" size={18} />
      </button>
      {today < r.from || today > r.to ? (
        <button className="section-link" onClick={() => moveTo(today)}>
          Today
        </button>
      ) : null}
    </div>
  );

  // ------------------------------------------------------------------ week
  const weekDays = days(r.from, r.to);
  const week = (
    <div className="card habit-card">
      {nav}
      <div className="habit-week" style={{ gridTemplateColumns: `${wide ? 180 : 92}px repeat(7, ${wide ? '36px' : 'minmax(0, 1fr)'}) ${wide ? '48px' : ''}` }}>
        <span />
        {weekDays.map((d) => (
          <span key={d} className={`habit-head ${d === today ? 'is-today' : ''}`}>
            {['M', 'T', 'W', 'T', 'F', 'S', 'S'][isoWeekday(d) - 1]}
            <br />
            {Number(d.slice(8))}
          </span>
        ))}
        {wide ? <span className="habit-head">Week</span> : null}
        {list.map((h) => (
          <WeekRow key={h.id} h={h} weekDays={weekDays} today={today} idx={idx} wide={wide} onPick={onPick} isSel={isSel} />
        ))}
      </div>
    </div>
  );

  // ----------------------------------------------------------------- month
  const monthDays = days(r.from, r.to);
  const elapsed = Math.max(0, Math.min(daysBetween(r.from, today) + 1, monthDays.length));
  const month = wide ? (
    <div className="card habit-card">
      {nav}
      <div className="habit-scroll">
        <div className="habit-month" style={{ gridTemplateColumns: `160px repeat(${monthDays.length}, minmax(14px, 1fr)) 48px` }}>
          <span />
          {monthDays.map((d) => (
            <span key={d} className={`habit-head ${d === today ? 'is-today' : ''}`}>
              {Number(d.slice(8))}
            </span>
          ))}
          <span />
          {list.map((h) => (
            <MonthRow key={h.id} h={h} monthDays={monthDays} today={today} idx={idx} elapsed={elapsed} onPick={onPick} isSel={isSel} r={r} />
          ))}
        </div>
      </div>
    </div>
  ) : (
    <>
      <div className="card habit-card habit-card-slim">{nav}</div>
      <div className="habit-month-cards">
        {list.map((h) => {
          const n = countLogged(idx.get(h.id), r.from, r.to < today ? r.to : today);
          const lead = isoWeekday(r.from) - 1;
          return (
            <div key={h.id} className="card habit-mini">
              <div className="habit-mini-head">
                <b>{h.name}</b>
                <span className="muted">{elapsed ? `${Math.round((n / elapsed) * 100)}%` : ''}</span>
              </div>
              <div className="habit-mini-grid">
                {Array.from({ length: lead }, (_, i) => (
                  <span key={`x${i}`} />
                ))}
                {monthDays.map((d) => (
                  <Cell key={d} habit={h} day={d} today={today} idx={idx} onPick={onPick} selected={isSel(h, d)} />
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </>
  );

  // ------------------------------------------------------------------ year
  const year = r.from.slice(0, 4);
  const yh = list.find((h) => h.id === yearHabit) ?? list[0];
  const yearTo = r.to < today ? r.to : today;
  const photoDays = new Set((useDayPhotos(`${year}-01-01`, `${year}-12-31`, view === 'year').data ?? []).map((p) => p.day));
  // On a laptop a day is always open beside the grid: the one picked, or the latest day of the year shown.
  const shownDay = openDay ?? (wide && view === 'year' && r.from <= today ? yearTo : null);
  const goDay = (d: string) => {
    if (d > today) return;
    setOpenDay(d);
    if (d.slice(0, 4) !== year) setAnchor(d);
  };
  const yearCell = (month: number, date: number) => {
    const d = `${year}-${String(month).padStart(2, '0')}-${String(date).padStart(2, '0')}`;
    if (date > 28 && d > monthEnd(`${d.slice(0, 7)}-01`)) return <span key={d} />;
    const log = yh ? idx.get(yh.id)?.get(d) : undefined;
    const color = yh ? cellColor(yh, log, d, today) : d > today ? 'var(--habit-future)' : 'var(--habit-empty)';
    const cls = `habit-cell year-box ${d === today ? 'is-today' : ''} ${d === shownDay ? 'is-selected' : ''} ${log ? 'is-logged' : ''}`;
    if (d > today) return <span key={d} className={cls} style={{ background: color }} aria-hidden="true" />;
    const what = !yh || !log ? 'not logged' : yh.kind === 'check' ? 'done' : (yh.options.find((o) => o.id === log.option_id)?.label ?? 'logged');
    const pic = photoDays.has(d);
    return (
      <button
        key={d}
        className={cls}
        style={{ background: color }}
        onClick={() => setOpenDay(d)}
        aria-label={`${dayTitle(d, today)}${yh ? `, ${yh.name}: ${what}` : ''}${pic ? ', has photos' : ''}`}
      >
        {pic ? <span className="year-dot" aria-hidden="true" /> : null}
      </button>
    );
  };
  const dates = Array.from({ length: 31 }, (_, i) => i + 1);
  const yearChips =
    list.length > 1 ? (
      <div className="habit-chips" role="radiogroup" aria-label="Habit">
        {list.map((h) => (
          <button key={h.id} role="radio" aria-checked={h.id === yh?.id} className={`chip chip-small ${h.id === yh?.id ? 'chip-on' : ''}`} onClick={() => setYearHabit(h.id)}>
            {h.name}
          </button>
        ))}
      </div>
    ) : null;
  const yearView = (
    <>
      {yearChips}
      <div className="card habit-card">
        {nav}
        <div className="muted habit-year-pct">{wide ? 'Click a day to open it' : 'Tap a day to open it'}</div>
        {wide ? (
          <div className="year-grid year-grid-wide">
            <span />
            {dates.map((n) => (
              <span key={n} className="habit-head">
                {n}
              </span>
            ))}
            {MONTHS.map((m, mi) => (
              <Fragment key={m}>
                <span className="habit-year-month">{m}</span>
                {dates.map((n) => yearCell(mi + 1, n))}
              </Fragment>
            ))}
          </div>
        ) : (
          <div className="year-grid year-grid-tall">
            <span />
            {MONTHS.map((m) => (
              <span key={m} className="habit-head" aria-label={m}>
                {m[0]}
              </span>
            ))}
            {dates.map((n) => (
              <Fragment key={n}>
                <span className="habit-head year-date">{n}</span>
                {MONTHS.map((_, mi) => yearCell(mi + 1, n))}
              </Fragment>
            ))}
          </div>
        )}
      </div>
      {yh ? (
        <div className="habit-stats">
          <div className="card habit-stat">
            <b>{currentStreak(idx.get(yh.id), today)}</b>
            <span>Current streak</span>
          </div>
          <div className="card habit-stat">
            <b>{bestStreak(idx.get(yh.id), r.from, yearTo)}</b>
            <span>Best streak</span>
          </div>
          <div className="card habit-stat">
            <b>{countLogged(idx.get(yh.id), r.from, yearTo)}</b>
            <span>Days logged</span>
          </div>
        </div>
      ) : null}
    </>
  );

  // --------------------------------------------------------------- summary
  const sumFrom = view === 'week' ? r.from : monthStart(view === 'month' ? r.from : today);
  const sumTo = (view === 'week' ? r.to : view === 'month' ? r.to : monthEnd(today)) < today ? (view === 'week' ? r.to : view === 'month' ? r.to : monthEnd(today)) : today;
  const sumDays = Math.max(1, daysBetween(sumFrom, sumTo) + 1);
  const summary = (
    <Section title={view === 'week' ? 'This week' : view === 'month' ? `${monthLabel(r.from).split(' ')[0]} so far` : `${monthLabel(today).split(' ')[0]} so far`}>
      {list.map((h) => {
        const dmap = idx.get(h.id);
        const counts = new Map<string, number>();
        let n = 0;
        for (const [d, l] of dmap ?? []) {
          if (d < sumFrom || d > sumTo) continue;
          n++;
          const k = l.option_id ?? 'done';
          counts.set(k, (counts.get(k) ?? 0) + 1);
        }
        const parts = h.kind === 'check' ? [{ c: h.color, n, label: `${n} of ${sumDays} ${sumDays === 1 ? 'day' : 'days'}` }] : h.options.map((o) => ({ c: o.color, n: counts.get(o.id) ?? 0, label: `${counts.get(o.id) ?? 0} ${o.label.toLowerCase()}` }));
        const streak = currentStreak(dmap, today);
        return (
          <div key={h.id} className="habit-sum">
            <div className="habit-sum-head">
              <b>{h.name}</b>
              <span className="muted">{streak ? `${streak}-day streak` : ''}</span>
            </div>
            <div className="habit-bar">
              {parts.map((p, i) => (
                <span key={i} style={{ width: `${(p.n / sumDays) * 100}%`, background: p.c }} />
              ))}
            </div>
            <div className="muted habit-sum-detail">{parts.map((p) => p.label).join(' · ')}</div>
          </div>
        );
      })}
    </Section>
  );

  const empty = habits.data && list.length === 0;
  const main = empty ? (
    <div className="card habit-empty">
      <p>Track things you do daily and see them as a grid of coloured boxes.</p>
      <Link to="/habits/new" className="button button-primary">
        Add your first habit
      </Link>
    </div>
  ) : (
    <>
      {view === 'week' ? week : view === 'month' ? month : yearView}
      <Legend habits={view === 'year' && yh ? [yh] : list} photos={view === 'year'} />
    </>
  );

  return (
    <Screen
      title="Habits"
      sub="Personal"
      right={
        <Link to="/habits/manage" className="nav-button nav-button-strong">
          Manage
        </Link>
      }
    >
      <main className="page">
        <div className="toolbar">
          <div className="segmented" role="radiogroup" aria-label="View">
            {(['week', 'month', 'year'] as View[]).map((v) => (
              <button key={v} role="radio" aria-checked={view === v} className={view === v ? 'on' : ''} onClick={() => setView(v)}>
                {v[0].toUpperCase() + v.slice(1)}
              </button>
            ))}
          </div>
        </div>
        <OfflineBanner show={logs.offline} />
        {habits.error && !habits.data ? <ErrorNotice message={habits.error} onRetry={habits.reload} /> : null}
        {logs.error && !logs.data ? <ErrorNotice message={logs.error} onRetry={logs.reload} /> : null}

        {wide ? (
          <div className="two-col">
            <div className="col-main">
              {!empty && view !== 'year' ? <div className="habit-hint muted">Click a box to tick it off, or pick an option</div> : null}
              {main}
            </div>
            <aside className="col-side">
              {view === 'year' && shownDay && !empty ? <DayPanel key={shownDay} day={shownDay} today={today} habits={list} logs={idx} onGo={goDay} /> : null}
              {picked && pick ? (
                <Section
                  title="Log"
                  action={
                    <button className="icon-circle" onClick={() => setPick(null)} aria-label="Close">
                      <Icon name="x" size={16} />
                    </button>
                  }
                >
                  <div className="habit-panel">
                    <div className="habit-panel-title">
                      <b>{picked.name}</b>
                      <span className="muted">{dayTitle(pick.day, today)}</span>
                    </div>
                    <HabitDayPicker habit={picked} day={pick.day} log={pickedLog} />
                  </div>
                </Section>
              ) : null}
              {list.length && view !== 'year' ? summary : null}
            </aside>
          </div>
        ) : (
          <div className="stack-tight">
            {main}
            {view === 'week' && list.length ? summary : null}
          </div>
        )}
      </main>
      {!wide && view === 'year' && openDay ? <DaySheet day={openDay} today={today} habits={list} logs={idx} onGo={goDay} onClose={() => setOpenDay(null)} /> : null}
      {!wide && picked && pick ? <HabitDaySheet habit={picked} day={pick.day} today={today} log={pickedLog} onClose={() => setPick(null)} /> : null}
    </Screen>
  );
}

function WeekRow({
  h,
  weekDays,
  today,
  idx,
  wide,
  onPick,
  isSel,
}: {
  h: Habit;
  weekDays: string[];
  today: string;
  idx: LogIndex;
  wide: boolean;
  onPick: (h: Habit, d: string) => void;
  isSel: (h: Habit, d: string) => boolean;
}) {
  const upto = weekDays[6] < today ? weekDays[6] : today;
  const elapsed = Math.max(0, daysBetween(weekDays[0], upto) + 1);
  return (
    <>
      <span className="habit-name">{h.name}</span>
      {weekDays.map((d) => (
        <Cell key={d} habit={h} day={d} today={today} idx={idx} onPick={onPick} selected={isSel(h, d)} className="habit-cell-lg" />
      ))}
      {wide ? <span className="habit-count">{elapsed ? `${countLogged(idx.get(h.id), weekDays[0], upto)}/${elapsed}` : ''}</span> : null}
    </>
  );
}

function MonthRow({
  h,
  monthDays,
  today,
  idx,
  elapsed,
  onPick,
  isSel,
  r,
}: {
  h: Habit;
  monthDays: string[];
  today: string;
  idx: LogIndex;
  elapsed: number;
  onPick: (h: Habit, d: string) => void;
  isSel: (h: Habit, d: string) => boolean;
  r: { from: string; to: string };
}) {
  const n = countLogged(idx.get(h.id), r.from, r.to < today ? r.to : today);
  return (
    <>
      <span className="habit-name">{h.name}</span>
      {monthDays.map((d) => (
        <Cell key={d} habit={h} day={d} today={today} idx={idx} onPick={onPick} selected={isSel(h, d)} />
      ))}
      <span className="habit-count">{elapsed ? `${Math.round((n / elapsed) * 100)}%` : ''}</span>
    </>
  );
}
