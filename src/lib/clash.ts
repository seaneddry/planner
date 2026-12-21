import { addDays, isWeekend, shortDate } from './dates.ts';
import type { Holiday, Leave, Space } from '../types';

export interface ClashInput {
  day: string;
  time?: string | null;
  space: Space;
  /** The person the item is for, or waiting on. */
  person?: { id: string; name: string } | null;
  leave: Leave[];
  /** date -> holiday name */
  holidays: Map<string, string>;
}

export interface Clash {
  kind: 'leave' | 'half' | 'holiday' | 'weekend';
  title: string;
  text: string;
}

const SEARCH_DAYS = 90;

export function holidayMap(list: Holiday[] | undefined): Map<string, string> {
  return new Map((list ?? []).map((h) => [h.holiday_on, h.name]));
}

function leaveOn(i: ClashInput, day: string): Leave | undefined {
  const mine = i.leave.filter((l) => l.person_id === i.person?.id && l.starts_on <= day && l.ends_on >= day);
  return mine.find((l) => l.part === 'full') ?? mine[0];
}

/** True when a half-day leave does not touch the time the item is set for. */
function halfIsFine(l: Leave, time: string | null | undefined): boolean {
  if (!time) return false;
  return l.part === 'am' ? time >= '12:00' : time < '12:00';
}

/** What a day is for this item. Weekends and holidays only matter for work; leave always does. */
export function dayState(i: ClashInput, day: string): 'free' | 'leave' | 'half' | 'holiday' | 'weekend' {
  const l = leaveOn(i, day);
  if (l?.part === 'full') return 'leave';
  if (i.space === 'work') {
    if (i.holidays.has(day)) return 'holiday';
    if (isWeekend(day)) return 'weekend';
  }
  return l ? 'half' : 'free';
}

const blocked = (s: string) => s === 'leave' || s === 'holiday' || s === 'weekend';

/** The next day (after `day`) that works, or null when none is found in three months. */
export function nextFreeDay(i: ClashInput, day = i.day): string | null {
  for (let n = 1, d = addDays(day, 1); n <= SEARCH_DAYS; n++, d = addDays(d, 1)) if (!blocked(dayState(i, d))) return d;
  return null;
}

/** The closest earlier day that works, not before `min`. */
export function previousFreeDay(i: ClashInput, min: string): string | null {
  for (let d = addDays(i.day, -1); d >= min; d = addDays(d, -1)) if (!blocked(dayState(i, d))) return d;
  return null;
}

export function findClash(i: ClashInput): Clash | null {
  const state = dayState(i, i.day);
  if (state === 'free') return null;
  const next = nextFreeDay(i);
  const nextText = next ? `The next working day is ${shortDate(next)}.` : '';
  if (state === 'weekend') return { kind: state, title: `${shortDate(i.day)} is a weekend`, text: nextText };
  if (state === 'holiday') return { kind: state, title: `${shortDate(i.day)} is ${i.holidays.get(i.day)}`, text: `Public holiday. ${nextText}`.trim() };
  const l = leaveOn(i, i.day)!;
  const name = i.person!.name;
  if (state === 'half') {
    if (halfIsFine(l, i.time)) return null;
    return {
      kind: state,
      title: `${name} is off in the ${l.part === 'am' ? 'morning' : 'afternoon'}`,
      text: `Half day on ${shortDate(i.day)}. The ${l.part === 'am' ? 'afternoon' : 'morning'} still works.`,
    };
  }
  const span = l.starts_on === l.ends_on ? `Away ${shortDate(l.starts_on)}.` : `Away ${shortDate(l.starts_on)} to ${shortDate(l.ends_on)}.`;
  return { kind: 'leave', title: `${name} is on leave that day`, text: next ? `${span} Back ${shortDate(next)}.` : span };
}

/** A few words for a list of dates, such as "Farid on leave" or "Christmas Day". */
export function clashLabel(i: ClashInput): string | null {
  const s = dayState(i, i.day);
  if (s === 'leave') return `${i.person!.name} on leave`;
  if (s === 'half') return `${i.person!.name} half day`;
  if (s === 'holiday') return i.holidays.get(i.day) ?? 'Holiday';
  return s === 'weekend' ? 'Weekend' : null;
}
