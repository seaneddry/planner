import { useEffect, useRef, useState } from 'react';
import type { PointerEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { clearHabitDay, completeItem, setHabitDay, updateItem } from '../api';
import { SpaceSwitch } from '../components/Bits';
import { Icon } from '../components/Icon';
import { Screen } from '../components/Screen';
import { snoozeTo } from '../components/SnoozeSheet';
import { ErrorNotice, Loading } from '../components/States';
import { useToast } from '../components/Toast';
import { nextFreeDay } from '../lib/clash';
import { addDays, daysBetween, fullDate, isoWeekday, klParts, shortDate, timeLabel, todayKL } from '../lib/dates';
import { eventsByDay, useEvents } from '../lib/events';
import { activeHabits, indexLogs, useHabitLogs, useHabits } from '../lib/habits';
import type { LogIndex } from '../lib/habits';
import { inSpace, sortItems, useOpenItems } from '../lib/items';
import { KINDS } from '../lib/labels';
import { useRefs, useWide } from '../lib/refs';
import { useDaysOff } from '../lib/useClash';
import { errorMessage, useBump } from '../lib/useQuery';
import { closeWrapUp, leftovers, nextRepeat, tally } from '../lib/wrapup';
import type { Decision } from '../lib/wrapup';
import type { Habit, Item } from '../types';

const ICON = { done: 'check', later: 'clock', drop: 'trash' };

async function apply(item: Item, d: Decision, today: string): Promise<void> {
  if (d.do === 'done') await completeItem(item.id);
  else if (d.do === 'move') await snoozeTo(item, d.to);
  else if (d.do === 'drop') {
    // Dropping a repeating item skips tonight's one; it does not end the series.
    if (item.repeat && item.due_on) await snoozeTo(item, nextRepeat(item.due_on, item.repeat, item.repeat_every, today));
    else await updateItem(item.id, { status: 'dropped' });
  }
}

/**
 * Decisions are held until they can no longer be undone, then saved: on the phone the latest one
 * waits for the next; on a laptop they wait for Finish. Leaving or hiding the app saves them all.
 */
function useDecisions(today: string) {
  const bump = useBump();
  const toast = useToast();
  const [made, setMade] = useState<Record<string, Decision>>({});
  const [saved, setSaved] = useState<Record<string, true>>({});
  const waiting = useRef(new Map<string, { item: Item; d: Decision }>());

  function flush(exceptId?: string) {
    const batch = [...waiting.current].filter(([id]) => id !== exceptId);
    if (!batch.length) return;
    for (const [id] of batch) waiting.current.delete(id);
    setSaved((s) => ({ ...s, ...Object.fromEntries(batch.map(([id]) => [id, true as const])) }));
    void Promise.allSettled(batch.map(([, x]) => apply(x.item, x.d, today))).then((res) => {
      const bad = res.find((r) => r.status === 'rejected');
      if (bad) toast(`One task was not saved: ${errorMessage((bad as PromiseRejectedResult).reason)}`);
      bump();
    });
  }
  const flushRef = useRef(flush);
  flushRef.current = flush;

  useEffect(() => {
    const onHide = () => document.visibilityState === 'hidden' && flushRef.current();
    document.addEventListener('visibilitychange', onHide);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      flushRef.current();
    };
  }, []);

  return {
    made,
    saved,
    flush,
    decide(item: Item, d: Decision | null) {
      if (d) waiting.current.set(item.id, { item, d });
      else waiting.current.delete(item.id);
      setMade((m) => {
        const next = { ...m };
        if (d) next[item.id] = d;
        else delete next[item.id];
        return next;
      });
    },
  };
}
type Decisions = ReturnType<typeof useDecisions>;

function meta(i: Item, today: string): string {
  const late = i.due_on ? daysBetween(i.due_on, today) : 0;
  const due = !i.due_on ? 'No date' : late === 0 ? `Due today${i.due_time ? `, ${timeLabel(i.due_time)}` : ''}` : late === 1 ? 'Due yesterday' : `Due ${late} days ago`;
  return [KINDS[i.kind].label, i.project?.name, due].filter(Boolean).join(' · ');
}

function dateOptions(today: string) {
  const to = (target: number) => addDays(today, (target - isoWeekday(today) + 7) % 7 || 7);
  return [
    { l: isoWeekday(today) >= 6 ? 'Next weekend' : 'This weekend', d: to(6) },
    { l: 'Next week', d: to(1) },
    { l: 'In 2 weeks', d: addDays(today, 14) },
  ];
}

export function WrapUp() {
  const today = useState(todayKL)[0];
  const wide = useWide();
  const navigate = useNavigate();
  const { space } = useRefs();
  const items = useOpenItems();
  const habits = useHabits();
  const logs = useHabitLogs(today, today);
  const off = useDaysOff(today, today);
  const decisions = useDecisions(today);
  const [finished, setFinished] = useState(false);
  const [list, setList] = useState<{ space: string; items: Item[] } | null>(null);

  // The list is fixed when the wrap-up opens, so saving a task does not shuffle what is on screen.
  const settled = !!items.data && !items.loading;
  useEffect(() => {
    if (settled && list?.space !== space) {
      decisions.flush();
      setList({ space, items: leftovers(items.data!, space, today) });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settled, space]);

  const exit = () => navigate('/', { replace: true });
  const finish = () => {
    decisions.flush();
    closeWrapUp(today);
    setFinished(true);
    window.scrollTo(0, 0);
  };

  /** "Tomorrow", or for work the next working day. */
  const nextDay = (i: Item) => {
    const tomorrow = addDays(today, 1);
    const d = i.space === 'work' ? (nextFreeDay({ day: today, space: 'work', leave: [], holidays: off.holidays }) ?? tomorrow) : tomorrow;
    return { d, l: d === tomorrow ? 'Tomorrow' : shortDate(d).replace(/^(\w+),? .*/, '$1') + ' ' + Number(d.slice(8)) };
  };

  const shownHabits = space === 'work' ? [] : activeHabits(habits.data);
  const idx = indexLogs(logs.data);
  const ready = !!list && list.space === space && (space === 'work' || (!!habits.data && !!logs.data));
  if (!ready) {
    const error = items.error ?? habits.error ?? logs.error;
    return (
      <Screen title="Wrap up" compact className="screen-form" left={<button className="nav-button" onClick={exit}>Close</button>}>
        <main className="page">{error ? <ErrorNotice message={error} onRetry={() => { items.reload(); habits.reload(); logs.reload(); }} /> : <Loading />}</main>
      </Screen>
    );
  }

  const props = { today, tasks: list.items, habits: shownHabits, idx, decisions, nextDay, onFinish: finish, onExit: exit };
  if (finished) return <Finished today={today} tasks={list.items} decisions={decisions} onExit={exit} />;
  return wide ? <Desk {...props} /> : <Cards key={space} {...props} />;
}

interface StepProps {
  today: string;
  tasks: Item[];
  habits: Habit[];
  idx: LogIndex;
  decisions: Decisions;
  nextDay: (i: Item) => { d: string; l: string };
  onFinish: () => void;
  onExit: () => void;
}

// ----------------------------------------------------------------------- phone

function Cards({ today, tasks, habits, idx, decisions, nextDay, onFinish, onExit }: StepProps) {
  const [at, setAt] = useState(0);
  const [picking, setPicking] = useState(false);
  const [custom, setCustom] = useState('');
  const [dx, setDx] = useState(0);
  const [fly, setFly] = useState<'' | 'left' | 'right' | 'fade'>('');
  const start = useRef<number | null>(null);
  const task = tasks[at];
  const steps = tasks.length + (habits.length ? 1 : 0);

  // Nothing left and no habits to tick: go straight to the end.
  const nothing = steps === 0;
  useEffect(() => {
    if (nothing) onFinish();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nothing]);
  if (nothing) return null;

  function decide(d: Decision, way: typeof fly) {
    if (fly || !task) return;
    decisions.flush();
    decisions.decide(task, d);
    setPicking(false);
    setCustom('');
    setFly(way);
    window.setTimeout(() => {
      setFly('');
      setDx(0);
      if (at + 1 >= tasks.length && !habits.length) onFinish();
      else setAt(at + 1);
    }, 200);
  }
  function undo() {
    decisions.decide(tasks[at - 1], null);
    setPicking(false);
    setAt(at - 1);
  }
  const last = at > 0 ? tasks[at - 1] : undefined;
  const canUndo = !!last && !!decisions.made[last.id] && !decisions.saved[last.id];
  const next = task ? nextDay(task) : null;
  const later = (d: string) => decide({ do: 'move', to: d, label: 'later' }, 'left');
  const tomorrow = () => decide({ do: 'move', to: next!.d, label: 'tomorrow' }, 'right');

  const drag = {
    onPointerDown: (e: PointerEvent<HTMLDivElement>) => {
      if (picking || fly || e.button) return;
      start.current = e.clientX;
      e.currentTarget.setPointerCapture(e.pointerId);
    },
    onPointerMove: (e: PointerEvent<HTMLDivElement>) => {
      if (start.current !== null) setDx(e.clientX - start.current);
    },
    onPointerUp: () => {
      if (start.current === null) return;
      start.current = null;
      if (dx > 90) tomorrow();
      else {
        if (dx < -90) setPicking(true);
        setDx(0);
      }
    },
    onPointerCancel: () => {
      start.current = null;
      setDx(0);
    },
  };
  const cardStyle = fly ? undefined : { transform: `translateX(${dx}px) rotate(${dx / 28}deg)`, transition: start.current === null ? undefined : 'none' };

  return (
    <div className="wrap">
      <div className="wrap-top">
        <div className="wrap-progress">
          <span className="muted">{task ? `Task ${at + 1} of ${tasks.length}` : tasks.length ? 'Last step' : 'Habits'}</span>
          <div className="wrap-bar">
            <span style={{ width: `${(at / steps) * 100}%` }} />
          </div>
        </div>
        <button className="icon-circle wrap-round" onClick={onExit} aria-label="Close wrap-up">
          <Icon name="x" size={18} />
        </button>
      </div>

      {task ? (
        <>
          <div className="wrap-deck">
            {at + 1 < tasks.length ? <div className="wrap-under" aria-hidden="true" /> : null}
            <div key={task.id} className={`wrap-card ${fly ? `fly-${fly}` : ''}`} style={cardStyle} {...drag}>
              <div className="wrap-hints" aria-hidden="true">
                <b style={{ opacity: Math.min(1, Math.max(0, dx / 90)) }}>{next!.l}</b>
                <b style={{ opacity: Math.min(1, Math.max(0, -dx / 90)) }}>Later</b>
              </div>
              <div>
                <div className="muted">{meta(task, today)}</div>
                <h1>{task.title}</h1>
                {task.repeat ? <div className="muted wrap-repeat">Repeats. Skip moves it to the next one.</div> : null}
              </div>
              <div className="wrap-hints muted" aria-hidden="true">
                <span>← later</span>
                <span>{next!.l.toLowerCase() === 'tomorrow' ? 'tomorrow' : next!.l} →</span>
              </div>
            </div>
          </div>
          {picking ? (
            <div className="group-body wrap-dates">
              <div className="wrap-dates-head">
                <b>Later, when?</b>
                <button className="show-all" onClick={() => setPicking(false)}>
                  Back
                </button>
              </div>
              {dateOptions(today).map((o) => (
                <button key={o.l} className="row" onClick={() => later(o.d)}>
                  <span className="row-label">{o.l}</span>
                  <span className="row-value">{shortDate(o.d)}</span>
                </button>
              ))}
              {!task.due_on ? (
                <button className="row" onClick={() => decide({ do: 'keep' }, 'left')}>
                  <span className="row-label">Keep it without a date</span>
                </button>
              ) : null}
              <div className="row-input">
                <span className="row-label">Pick a date</span>
                <input type="date" min={addDays(today, 1)} value={custom} onChange={(e) => setCustom(e.target.value)} aria-label="Pick a date" />
                {custom > today ? (
                  <button className="show-all" onClick={() => later(custom)}>
                    Move
                  </button>
                ) : null}
              </div>
            </div>
          ) : (
            <div className="wrap-foot">
              <div className="wrap-actions">
                <button onClick={() => setPicking(true)}>
                  <Icon name={ICON.later} size={20} /> Later
                </button>
                <button onClick={() => decide({ do: 'drop', skip: !!task.repeat }, 'fade')}>
                  <Icon name={ICON.drop} size={20} /> {task.repeat ? 'Skip' : 'Drop'}
                </button>
                <button onClick={() => decide({ do: 'done' }, 'fade')}>
                  <Icon name={ICON.done} size={20} /> Did it
                </button>
                <button onClick={tomorrow}>
                  <Icon name="chevron-right" size={20} /> {next!.l}
                </button>
              </div>
              <Undo show={canUndo} onUndo={undo} text={tasks[at + 1] ? `Next: ${tasks[at + 1].title}` : habits.length ? 'Next: your habits' : 'Last one'} />
            </div>
          )}
        </>
      ) : (
        <>
          <div className="wrap-title">
            <h1>How was today?</h1>
            <p className="muted">Tap what you did. Skip anything you like.</p>
          </div>
          <HabitChips habits={habits} idx={idx} day={today} />
          <div className="wrap-foot wrap-end">
            {canUndo ? <Undo show onUndo={undo} text="" /> : null}
            <button className="button button-primary button-block" onClick={onFinish}>
              Finish
            </button>
          </div>
        </>
      )}
    </div>
  );
}

function Undo({ show, onUndo, text }: { show: boolean; onUndo: () => void; text: string }) {
  return (
    <div className="wrap-next">
      <span className="muted">{text}</span>
      {show ? (
        <button className="show-all" onClick={onUndo}>
          Undo last
        </button>
      ) : null}
    </div>
  );
}

function HabitChips({ habits, idx, day }: { habits: Habit[]; idx: LogIndex; day: string }) {
  const bump = useBump();
  const toast = useToast();
  const busy = useRef(false);
  async function pick(h: Habit, optionId: string | null) {
    if (busy.current) return;
    busy.current = true;
    const log = idx.get(h.id)?.get(day);
    try {
      if (log && log.option_id === optionId) await clearHabitDay(log);
      else await setHabitDay(log, h.id, day, optionId);
      bump();
    } catch (e) {
      toast(errorMessage(e));
    } finally {
      busy.current = false;
    }
  }
  return (
    <div className="group-body">
      {habits.map((h) => {
        const log = idx.get(h.id)?.get(day);
        const opts = h.kind === 'check' ? [{ id: null, label: 'Done', color: h.color }] : h.options;
        return (
          <div key={h.id} className="wrap-habit" role="group" aria-label={h.name}>
            <b>{h.name}</b>
            <div>
              {opts.map((o) => {
                const on = !!log && log.option_id === o.id;
                return (
                  <button key={o.id ?? 'done'} className={`wrap-chip ${on ? 'is-on' : ''}`} aria-pressed={on} onClick={() => void pick(h, o.id)}>
                    <span className="habit-swatch" style={{ background: o.color }} /> {o.label}
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------------- laptop

function Desk({ today, tasks, habits, idx, decisions, nextDay, onFinish }: StepProps) {
  const week = dateOptions(today)[1].d;
  const left = tasks.filter((t) => !decisions.made[t.id]).length;
  return (
    <Screen
      title="Wrap up your day"
      sub={fullDate(today)}
      right={
        <button className="button button-primary button-small" onClick={onFinish}>
          Finish
        </button>
      }
    >
      <main className="page">
        <div className="toolbar">
          <SpaceSwitch />
        </div>
        <div className={habits.length ? 'two-col' : ''}>
          <div className="group">
            <div className="group-header">Left over · {left ? `${left} to sort` : 'all sorted'}</div>
            <div className="group-body">
              {tasks.map((t) => {
                const next = nextDay(t);
                const d = decisions.made[t.id];
                const options: { l: string; on: boolean; d: Decision }[] = [
                  { l: 'Did it', on: d?.do === 'done', d: { do: 'done' } },
                  { l: next.l, on: d?.do === 'move' && d.label === 'tomorrow', d: { do: 'move', to: next.d, label: 'tomorrow' } },
                  { l: 'Next week', on: d?.do === 'move' && d.label === 'later', d: { do: 'move', to: week, label: 'later' } },
                  { l: t.repeat ? 'Skip' : 'Drop', on: d?.do === 'drop', d: { do: 'drop', skip: !!t.repeat } },
                ];
                return (
                  <div key={t.id} className="wrap-row" role="group" aria-label={t.title}>
                    <div className="item-main">
                      <span className="item-title">{t.title}</span>
                      <span className="item-meta">{meta(t, today)}</span>
                    </div>
                    <div className="wrap-row-actions">
                      {options.map((o) => (
                        <button
                          key={o.l}
                          className={`chip chip-small ${o.on ? 'chip-on' : ''}`}
                          aria-pressed={o.on}
                          disabled={!!decisions.saved[t.id]}
                          onClick={() => decisions.decide(t, o.on ? null : o.d)}
                        >
                          {o.l}
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })}
              {!tasks.length ? <div className="empty-line">Nothing left over today.</div> : null}
            </div>
          </div>
          {habits.length ? (
            <div className="group">
              <div className="group-header">Habits today</div>
              <HabitChips habits={habits} idx={idx} day={today} />
            </div>
          ) : null}
        </div>
      </main>
    </Screen>
  );
}

// ------------------------------------------------------------------------- end

function Finished({ today, tasks, decisions, onExit }: { today: string; tasks: Item[]; decisions: Decisions; onExit: () => void }) {
  const { space } = useRefs();
  const items = useOpenItems();
  const tomorrow = addDays(today, 1);
  const events = useEvents(tomorrow, tomorrow);
  const left = tasks.filter((t) => !decisions.made[t.id]).length;
  const lines = tally(Object.values(decisions.made));
  const ev = (eventsByDay(events.data, tomorrow, tomorrow, space).get(tomorrow) ?? []).slice(0, 2);
  const due = (items.data ?? []).filter((i) => inSpace(i, space) && i.due_on === tomorrow).sort(sortItems);
  return (
    <div className="wrap">
      <div className="wrap-finish">
        <Icon name="moon" size={36} />
        <h1>{left ? `${left} still on your list.` : 'Today is clear.'}</h1>
        {lines.length ? (
          <ul>
            {lines.map((x) => (
              <li key={x.l}>
                <b>{x.n}</b> {x.l}
              </li>
            ))}
          </ul>
        ) : null}
        {ev.length || due.length ? (
          <div className="card wrap-tomorrow">
            <div className="day-label">Tomorrow starts with</div>
            {ev.map((e) => (
              <div key={e.id}>
                <span className="muted">{e.all_day ? 'All day' : timeLabel(klParts(e.starts_at).time)}</span> {e.title}
              </div>
            ))}
            {due.slice(0, 3).map((i) => (
              <div key={i.id}>{i.title}</div>
            ))}
            {due.length > 3 ? <div className="muted">and {due.length - 3} more</div> : null}
          </div>
        ) : null}
      </div>
      <button className="button button-primary button-block" onClick={onExit}>
        Good night
      </button>
    </div>
  );
}
