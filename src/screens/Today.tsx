import { Link } from 'react-router-dom';
import { Screen } from '../components/Screen';
import { ItemRow } from '../components/ItemRow';
import { BriefCard } from '../components/Glance';
import { CappedSection, EmptyLine, OfflineBanner, PaymentRow, Section, SpaceSwitch } from '../components/Bits';
import { ErrorNotice } from '../components/States';
import { Icon } from '../components/Icon';
import { EventRow } from '../components/EventRow';
import { WrapCard } from '../components/WrapCard';
import { HabitsToday } from '../components/HabitsToday';
import { eventIsPast, eventsByDay, useEvents } from '../lib/events';
import { listDoneBetween, listHolidays, listLeave, listPayments } from '../api';
import { bucketToday, inSpace, useOpenItems } from '../lib/items';
import { useRefs, useWide } from '../lib/refs';
import { useQuery } from '../lib/useQuery';
import { addDays, dateRange, fullDate, isoWeekday, relativeDay, shortDate, startOfWeek, todayKL } from '../lib/dates';
import type { Item, Payment } from '../types';

type TodoRow = { key: string; item?: Item; pay?: Payment; overdue?: boolean };

const LEAVE_KIND: Record<string, string> = { annual: 'Annual', medical: 'Medical', training: 'Training', other: 'Leave' };

export function Today() {
  const today = todayKL();
  const wide = useWide();
  const { space, settings } = useRefs();
  const items = useOpenItems();
  const weekStart = startOfWeek(today);
  const done = useQuery(() => listDoneBetween(weekStart, today), [weekStart, today], `done-week-${weekStart}`);
  const payments = useQuery(() => listPayments(7), [], 'payments-7');
  const events = useEvents(today, today, `events-${today}`);
  const leave = useQuery(() => listLeave(today, today), [today], `leave-${today}`);
  const scopes = settings?.holiday_scopes ?? ['national', 'selangor'];
  const holidays = useQuery(() => listHolidays(today, addDays(today, 60), scopes), [today, scopes.join()], `holidays-60-${today}`);

  const showWork = space !== 'personal';
  const showPersonal = space !== 'work';
  const b = bucketToday(items.data ?? [], space, today);

  // To-do: overdue first, then today, then payments due, then undated tasks. Reminders get their own card.
  const notReminder = (i: Item) => i.kind !== 'reminder';
  const payToday = showPersonal ? (payments.data ?? []).filter((p) => !p.paid && p.next_due <= today) : [];
  const todos: TodoRow[] = [
    ...b.overdue.filter(notReminder).map((i) => ({ key: i.id, item: i, overdue: true })),
    ...b.today.filter(notReminder).map((i) => ({ key: i.id, item: i })),
    ...payToday.map((p) => ({ key: `pay-${p.id}`, pay: p })),
    ...b.anytime.filter(notReminder).map((i) => ({ key: i.id, item: i })),
  ];
  const reminders = [...b.overdue, ...b.today, ...b.anytime].filter((i) => i.kind === 'reminder');

  // Schedule: what's still ahead first, finished events after.
  const todaysEvents = eventsByDay(events.data, today, today, space).get(today) ?? [];
  const schedule = [...todaysEvents.filter((e) => !eventIsPast(e)), ...todaysEvents.filter((e) => eventIsPast(e))];

  const onLeave = leave.data ?? [];
  const nextHoliday = (holidays.data ?? []).find((h) => h.holiday_on >= today);

  const doneWeek = (done.data ?? []).filter((i) => inSpace(i, space));
  const weekDays = dateRange(weekStart, addDays(weekStart, 6));
  const perDay = weekDays.map((d) => doneWeek.filter((i) => i.done_at && todayKL(new Date(i.done_at)) === d).length);
  const maxDay = Math.max(1, ...perDay);

  const todoCard = (
    <CappedSection
      title={
        <>
          To-do
          {todos.length ? <span className="section-count"> · {todos.length} left</span> : null}
        </>
      }
      rows={todos}
      cap={5}
      render={(r) => (r.item ? <ItemRow key={r.key} item={r.item} showSnooze={r.overdue} /> : <PaymentRow key={r.key} p={r.pay!} />)}
      empty={<EmptyLine>All clear for today.</EmptyLine>}
    />
  );

  const reminderCard = reminders.length ? (
    <CappedSection title="Reminders" rows={reminders} cap={3} render={(i) => <ItemRow key={i.id} item={i} />} />
  ) : null;

  const scheduleCard = (
    <CappedSection
      title="Schedule"
      rows={schedule}
      cap={3}
      render={(e) => <EventRow key={e.id} event={e} day={today} />}
      empty={<EmptyLine>No meetings or events today.</EmptyLine>}
    />
  );

  const leaveCard = showWork ? (
    <CappedSection
      title="On leave"
      rows={onLeave}
      cap={3}
      render={(l) => (
        <div key={l.id} className="leave-row">
          <span className="leave-avatar" aria-hidden="true">
            {(l.person?.name ?? '?')
              .split(/\s+/)
              .map((w) => w[0])
              .join('')
              .slice(0, 2)
              .toUpperCase()}
          </span>
          <span className="item-main">
            <span className="item-title">{l.person?.name ?? 'Someone'}</span>
            <span className="item-meta">
              {l.starts_on === l.ends_on ? 'Today' : `Until ${shortDate(l.ends_on)}`}
              {l.part !== 'full' ? `, ${l.part.toUpperCase()} only` : ''} · {LEAVE_KIND[l.kind] ?? 'Leave'}
            </span>
          </span>
        </div>
      )}
      empty={<EmptyLine>Everyone's in today.</EmptyLine>}
      footer={nextHoliday ? `Next holiday: ${nextHoliday.name}, ${relativeDay(nextHoliday.holiday_on, today)}` : undefined}
    />
  ) : null;

  const doneCard = (
    <Section
      title="Done this week"
      action={
        <Link to="/review" className="show-all">
          Weekly review
        </Link>
      }
    >
      <div className="done-week">
        <div className="done-week-top">
          <div className="done-week-count">
            <b>{doneWeek.length}</b>
            <span className="muted">{doneWeek.length === 1 ? 'task done' : 'tasks done'}</span>
          </div>
          <div className="done-week-bars" aria-label="Done per day">
            {weekDays.map((d, i) => (
              <span key={d} className="done-week-day">
                <span className={`done-week-bar ${d > today || perDay[i] === 0 ? 'is-future' : ''}`} style={{ height: `${Math.max(6, (perDay[i] / maxDay) * 100)}%` }} title={`${perDay[i]} done`} />
                <span className={`done-week-label ${d === today ? 'is-today' : ''}`}>{['M', 'T', 'W', 'T', 'F', 'S', 'S'][isoWeekday(d) - 1]}</span>
              </span>
            ))}
          </div>
        </div>
        {doneWeek.length ? (
          <ul className="done-week-list">
            {doneWeek.slice(0, 3).map((i) => (
              <li key={i.id}>
                <Icon name="check" size={14} strokeWidth={2.6} />
                <span>{i.title}</span>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </Section>
  );

  const habitsCard = space === 'personal' ? <HabitsToday wide={wide} /> : null;

  return (
    <Screen
      title="Today"
      sub={fullDate(today)}
      right={
        <Link to="/search" className="nav-icon-button" aria-label="Search">
          <Icon name="search" size={22} />
        </Link>
      }
    >
      <main className="page">
        <div className="toolbar">
          <SpaceSwitch />
        </div>
        <OfflineBanner show={items.offline} />
        {items.error && !items.data ? <ErrorNotice message={items.error} onRetry={items.reload} /> : null}

        {wide ? (
          <div className="stack-tight">
            <WrapCard />
            <BriefCard />
            <div className="two-col">
              <div className="col-main">
                {todoCard}
                {reminderCard}
              </div>
              <aside className="col-side">
                {scheduleCard}
                {leaveCard}
                {doneCard}
              </aside>
            </div>
            {habitsCard}
          </div>
        ) : (
          <div className="stack-tight">
            <WrapCard />
            <BriefCard />
            {scheduleCard}
            {todoCard}
            {reminderCard}
            {habitsCard}
            {leaveCard}
            {doneCard}
          </div>
        )}
      </main>
    </Screen>
  );
}
