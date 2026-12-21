import { useState } from 'react';
import { Icon } from './Icon';
import { dayState, findClash, nextFreeDay, previousFreeDay } from '../lib/clash';
import type { ClashInput } from '../lib/clash';
import { addDays, dateRange, shortDate, todayKL, weekdayShort } from '../lib/dates';
import { useDaysOff } from '../lib/useClash';
import type { Space } from '../types';

interface Props {
  day: string;
  time: string;
  space: Space;
  person: { id: string; name: string } | null;
  onPick: (day: string) => void;
}

/** Shown under a due date when the person is away, or a work item lands on a holiday or weekend. Never blocks saving. */
export function ClashNote({ day, time, space, person, onPick }: Props) {
  const today = todayKL();
  const off = useDaysOff(day, day);
  const key = `${day}|${time}|${space}|${person?.id ?? ''}`;
  const [kept, setKept] = useState('');
  if (!off.ready || day < today || kept === key) return null;
  const input: ClashInput = { day, time: time || null, space, person, leave: off.leave, holidays: off.holidays };
  const clash = findClash(input);
  if (!clash) return null;

  const from = addDays(day, -3) < today ? today : addDays(day, -3);
  const strip = dateRange(from, addDays(from, 8));
  const next = nextFreeDay(input);
  const before = previousFreeDay(input, today);
  const states = strip.map((d) => dayState(input, d));
  const showLeave = states.some((s) => s === 'leave' || s === 'half');
  const showOff = states.some((s) => s === 'holiday' || s === 'weekend');
  const SAY: Record<string, string> = { leave: ', on leave', half: ', half day', holiday: ', holiday', weekend: ', weekend', free: '' };

  return (
    <div className="clash" role="status">
      <div className="clash-top">
        <Icon name="alert" size={20} />
        <div>
          <b>{clash.title}</b>
          {clash.text ? <p>{clash.text}</p> : null}
        </div>
      </div>
      <div className="clash-days">
        {strip.map((d, i) => (
          <button key={d} type="button" className={`clash-day is-${states[i]} ${d === day ? 'is-on' : ''}`} onClick={() => onPick(d)} aria-label={`${shortDate(d)}${SAY[states[i]]}`} aria-pressed={d === day}>
            <span>{weekdayShort(d).charAt(0)}</span>
            {Number(d.slice(8))}
          </button>
        ))}
      </div>
      <div className="clash-key">
        {showLeave ? (
          <span>
            <i className="is-leave" /> On leave
          </span>
        ) : null}
        {showOff ? (
          <span>
            <i className="is-holiday" /> Holiday or weekend
          </span>
        ) : null}
      </div>
      <div className="clash-actions">
        {next ? (
          <button type="button" className="clash-main" onClick={() => onPick(next)}>
            Move to {shortDate(next)}
          </button>
        ) : null}
        {before ? (
          <button type="button" onClick={() => onPick(before)}>
            {shortDate(before)}
          </button>
        ) : null}
        <button type="button" className="clash-keep" onClick={() => setKept(key)}>
          Keep it
        </button>
      </div>
    </div>
  );
}
