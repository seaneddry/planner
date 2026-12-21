import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ConfirmSheet } from './ConfirmSheet';
import { Icon } from './Icon';
import { useToast } from './Toast';
import { MAX_DAY_PHOTOS, addDayPhoto, dayPhotoUrls, deleteDayPhoto, getDayPage, listDayPhotos, listDoneBetween, saveDayNote, summariseDay } from '../api';
import { addDays, daysBetween, longDate, shortDate } from '../lib/dates';
import { eventTimes, eventsByDay, useEvents } from '../lib/events';
import { logColor } from '../lib/habits';
import type { LogIndex } from '../lib/habits';
import { shrinkPhoto } from '../lib/photo';
import { errorMessage, useBump, useQuery } from '../lib/useQuery';
import type { DayPhoto, Habit } from '../types';

export function useDayPhotos(from: string, to: string, on = true) {
  return useQuery(async () => (on ? listDayPhotos(from, to) : []), [from, to, on], on ? `day-photos-${from}` : undefined);
}

interface DayProps {
  day: string;
  today: string;
  habits: Habit[];
  logs: LogIndex;
  onGo: (day: string) => void;
}

function agoLabel(day: string, today: string): string {
  const n = daysBetween(day, today);
  if (n === 0) return 'Today';
  if (n === 1) return 'Yesterday';
  if (n < 14) return `${n} days ago`;
  if (n < 60) return `${Math.floor(n / 7)} weeks ago`;
  if (n < 365) return `${Math.floor(n / 30.4)} months ago`;
  return `${Math.floor(n / 365)} ${n < 730 ? 'year' : 'years'} ago`;
}

function DayHead({ day, today, onGo, onClose }: Pick<DayProps, 'day' | 'today' | 'onGo'> & { onClose?: () => void }) {
  return (
    <div className="day-head">
      <div className="day-head-title">
        <span className="muted">{agoLabel(day, today)}</span>
        <h2>{day.slice(0, 4) === today.slice(0, 4) ? shortDate(day) : longDate(day)}</h2>
      </div>
      <button className="icon-circle" onClick={() => onGo(addDays(day, -1))} aria-label="Previous day">
        <Icon name="chevron-left" size={18} />
      </button>
      <button className="icon-circle" onClick={() => onGo(addDays(day, 1))} disabled={day >= today} aria-label="Next day">
        <Icon name="chevron-right" size={18} />
      </button>
      {onClose ? (
        <button className="icon-circle" onClick={onClose} aria-label="Close">
          <Icon name="x" size={18} />
        </button>
      ) : null}
    </div>
  );
}

function Photos({ day }: { day: string }) {
  const bump = useBump();
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState<DayPhoto | null>(null);
  const [confirm, setConfirm] = useState(false);
  const photos = useQuery(() => listDayPhotos(day, day), [day]);
  const list = photos.data ?? [];
  const paths = list.map((p) => p.path);
  const urls = useQuery(() => dayPhotoUrls(paths), [paths.join()]).data ?? {};
  const room = MAX_DAY_PHOTOS - list.length;

  async function add(files: File[]) {
    if (!files.length) return;
    setBusy(true);
    try {
      for (const f of files.slice(0, room)) await addDayPhoto(day, await shrinkPhoto(f));
      if (files.length > room) toast(`Only ${MAX_DAY_PHOTOS} photos fit in a day, so ${files.length - room} ${files.length - room === 1 ? 'was' : 'were'} left out.`);
    } catch (e) {
      toast(errorMessage(e));
    } finally {
      setBusy(false);
      bump();
    }
  }

  async function remove(p: DayPhoto) {
    setConfirm(false);
    setView(null);
    try {
      await deleteDayPhoto(p);
    } catch (e) {
      toast(errorMessage(e));
    }
    bump();
  }

  return (
    <>
      {list.length ? (
        <div className={`day-photos day-photos-${list.length}`}>
          {list.map((p, i) => (
            <button key={p.id} className="day-photo" onClick={() => setView(p)} aria-label={`Open photo ${i + 1} of ${list.length}`}>
              {urls[p.path] ? <img src={urls[p.path]} alt="" /> : null}
            </button>
          ))}
        </div>
      ) : null}
      {photos.data && room > 0 ? (
        <button className={`day-add ${list.length ? 'is-small' : ''}`} onClick={() => input.current?.click()} disabled={busy}>
          <Icon name="plus" size={16} strokeWidth={2.4} />
          {busy ? 'Adding…' : list.length ? `Add another photo (${list.length} of ${MAX_DAY_PHOTOS})` : 'Add photos'}
        </button>
      ) : null}
      <input
        ref={input}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = '';
          void add(files);
        }}
      />
      {/* Drawn over the whole page: inside the glass sheet it would only cover the sheet. */}
      {view
        ? createPortal(
        <div className="day-viewer" role="dialog" aria-modal="true" aria-label="Photo" onClick={() => setView(null)}>
          <img src={urls[view.path]} alt="" />
          <div className="day-viewer-bar" onClick={(e) => e.stopPropagation()}>
            <button className="day-viewer-button" onClick={() => setConfirm(true)}>
              <Icon name="trash" size={18} /> Remove
            </button>
            <button className="day-viewer-button" onClick={() => setView(null)}>
              <Icon name="x" size={18} /> Close
            </button>
          </div>
        </div>,
            document.body,
          )
        : null}
      {view && confirm
        ? createPortal(<ConfirmSheet title="Remove this photo? It can't be undone." confirmLabel="Remove photo" danger onConfirm={() => void remove(view)} onCancel={() => setConfirm(false)} />, document.body)
        : null}
    </>
  );
}

/** The one-line note. Saves when you leave the box, press Enter, or move to another day. */
function DayNote({ day, note }: { day: string; note: string }) {
  const bump = useBump();
  const toast = useToast();
  const [text, setText] = useState(note);
  const latest = useRef({ text: note, saved: note });

  async function save() {
    const l = latest.current;
    const value = l.text.trim();
    if (value === l.saved.trim()) return;
    const before = l.saved;
    l.saved = value;
    try {
      await saveDayNote(day, value);
      bump();
    } catch (e) {
      l.saved = before;
      toast(errorMessage(e));
    }
  }
  const saveRef = useRef(save);
  saveRef.current = save;
  useEffect(() => () => void saveRef.current(), []);

  return (
    <input
      className="day-note"
      aria-label="A line about this day"
      placeholder="Add a line, if you want to"
      maxLength={200}
      enterKeyHint="done"
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        latest.current.text = e.target.value;
      }}
      onBlur={() => void save()}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.currentTarget.blur();
      }}
    />
  );
}

/** Everything about one day. Personal things only: work tasks and meetings never show here. */
function DayBody({ day, habits, logs }: Pick<DayProps, 'day' | 'habits' | 'logs'>) {
  const page = useQuery(() => getDayPage(day), [day], undefined);
  const done = useQuery(() => listDoneBetween(day, day), [day], undefined);
  const ev = useEvents(day, day);
  const events = eventsByDay(ev.data, day, day, 'personal').get(day) ?? [];
  const tasks = (done.data ?? []).filter((i) => i.space === 'personal').reverse();
  const logged = habits.flatMap((h) => {
    const log = logs.get(h.id)?.get(day);
    if (!log) return [];
    const option = h.options.find((o) => o.id === log.option_id)?.label;
    return [{ id: h.id, color: logColor(h, log) ?? 'var(--habit-empty)', label: option ? `${h.name}: ${option}` : h.name }];
  });
  const ready = page.data !== undefined && done.data !== undefined && ev.data !== undefined;
  const note = page.data?.note ?? '';
  const hasAny = !!note || events.length > 0 || tasks.length > 0 || logged.length > 0;

  // Ask for a summary once the day has settled on screen, and again when its facts change.
  // The server answers from the saved copy unless something is different.
  const facts = JSON.stringify([note, logged.map((l) => l.label), events.map((e) => [e.title, e.starts_at]), tasks.map((t) => t.title)]);
  const [fresh, setFresh] = useState<string | null>(null);
  const [writing, setWriting] = useState(false);
  useEffect(() => {
    if (!ready || !hasAny) return;
    let alive = true;
    const t = window.setTimeout(() => {
      setWriting(true);
      summariseDay(day)
        .then((s) => alive && setFresh(s))
        .catch(() => {
          /* offline or busy: the saved summary, if any, stays */
        })
        .finally(() => alive && setWriting(false));
    }, 700);
    return () => {
      alive = false;
      window.clearTimeout(t);
    };
  }, [day, ready, hasAny, facts]);
  const summary = hasAny ? (fresh ?? page.data?.summary) : null;
  const error = page.error ?? done.error ?? ev.error;

  return (
    <>
      <Photos day={day} />
      {summary || (hasAny && writing) ? (
        <div className="day-block">
          <div className="day-label">Summary</div>
          <p className={`day-summary ${summary ? '' : 'muted'}`}>{summary ?? 'Writing…'}</p>
        </div>
      ) : null}
      {logged.length ? (
        <div className="day-habits">
          {logged.map((l) => (
            <span key={l.id} className="day-habit">
              <span className="habit-swatch habit-swatch-sm" style={{ background: l.color }} />
              {l.label}
            </span>
          ))}
        </div>
      ) : null}
      {events.length ? (
        <div className="day-block">
          <div className="day-label">Events</div>
          {events.map((e) => (
            <div key={e.id} className="day-line">
              <span className="day-time">{eventTimes(e, day).start}</span>
              <span>{e.title}</span>
            </div>
          ))}
        </div>
      ) : null}
      {tasks.length ? (
        <div className="day-block">
          <div className="day-label">Done</div>
          {tasks.map((t) => (
            <div key={t.id} className="day-line">
              <Icon name="check" size={16} strokeWidth={2.4} />
              <span>{t.title}</span>
            </div>
          ))}
        </div>
      ) : null}
      {error ? <div className="muted day-quiet">{error}</div> : ready && !hasAny ? <div className="muted day-quiet">Nothing was logged this day.</div> : null}
      {page.data !== undefined ? <DayNote day={day} note={note} /> : null}
    </>
  );
}

/** Laptop: the day sits beside the grid. */
export function DayPanel({ day, today, habits, logs, onGo }: DayProps) {
  return (
    <section className="card day-page day-panel" aria-label="Day">
      <DayHead day={day} today={today} onGo={onGo} />
      <DayBody key={day} day={day} habits={habits} logs={logs} />
    </section>
  );
}

/** Phone: the day slides up over the grid. */
export function DaySheet({ day, today, habits, logs, onGo, onClose }: DayProps & { onClose: () => void }) {
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet day-sheet-wrap" role="dialog" aria-modal="true" aria-label="Day" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-grabber" />
        <div className="day-page day-sheet">
          <DayHead day={day} today={today} onGo={onGo} onClose={onClose} />
          <DayBody key={day} day={day} habits={habits} logs={logs} />
        </div>
      </div>
    </div>
  );
}
