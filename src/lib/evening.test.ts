import test from 'node:test';
import assert from 'node:assert/strict';
import { clashLabel, dayState, findClash, nextFreeDay, previousFreeDay } from './clash.ts';
import type { ClashInput } from './clash.ts';
import { leftovers, nextRepeat, tally } from './wrapup.ts';
import type { Item, Leave } from '../types';

const farid = { id: 'f', name: 'Farid' };
const lv = (a: string, b: string, part: Leave['part'] = 'full'): Leave => ({ id: a, person_id: 'f', starts_on: a, ends_on: b, part, kind: 'annual', note: null });
const base: ClashInput = { day: '2026-12-24', space: 'work', person: farid, leave: [lv('2026-12-23', '2026-12-24')], holidays: new Map([['2026-12-25', 'Christmas Day']]) };

test('leave, then holiday, then weekend are all skipped', () => {
  const c = findClash(base)!;
  assert.equal(c.kind, 'leave');
  assert.match(c.text, /Back Mon,? 28 Dec/);
  assert.equal(nextFreeDay(base), '2026-12-28');
  assert.equal(previousFreeDay(base, '2026-12-21'), '2026-12-22');
  assert.equal(previousFreeDay(base, '2026-12-23'), null);
});

test('back-to-back leave entries count as one absence', () => {
  assert.equal(nextFreeDay({ ...base, leave: [...base.leave, lv('2026-12-28', '2026-12-29')] }), '2026-12-30');
});

test('holidays and weekends are for work only, leave is for both', () => {
  const p = { ...base, space: 'personal' as const };
  assert.equal(findClash({ ...p, day: '2026-12-25' }), null);
  assert.equal(findClash({ ...p, day: '2026-12-26' }), null);
  assert.equal(findClash(p)!.kind, 'leave');
  assert.equal(findClash({ ...base, day: '2026-12-25', person: null })!.title.includes('Christmas Day'), true);
  assert.equal(findClash({ ...base, day: '2026-12-27', person: null })!.kind, 'weekend');
});

test('someone else being away does not matter', () => {
  assert.equal(findClash({ ...base, person: { id: 'x', name: 'Mei' } }), null);
  assert.equal(findClash({ ...base, person: null }), null);
});

test('a half day only clashes with its half', () => {
  const h = { ...base, day: '2026-12-22', leave: [lv('2026-12-22', '2026-12-22', 'pm')] };
  assert.equal(findClash(h)!.kind, 'half');
  assert.equal(findClash({ ...h, time: '10:00' }), null);
  assert.equal(findClash({ ...h, time: '15:00' })!.kind, 'half');
  assert.equal(clashLabel(h), 'Farid half day');
  assert.equal(dayState(h, '2026-12-21'), 'free');
});

const it = (o: Partial<Item>) => ({ status: 'open', space: 'personal', kind: 'task', priority: 0, created_at: '2026-01-01', due_on: null, id: o.title, ...o }) as Item;

test('leftovers: overdue, today, undated; not future, follow-ups, undated shopping or the other space', () => {
  const list = [
    it({ title: 'undated' }),
    it({ title: 'today', due_on: '2026-12-21' }),
    it({ title: 'late', due_on: '2026-12-20' }),
    it({ title: 'future', due_on: '2026-12-22' }),
    it({ title: 'milk', kind: 'shopping' }),
    it({ title: 'follow', kind: 'follow_up', due_on: '2026-12-20' }),
    it({ title: 'work', space: 'work', due_on: '2026-12-21' }),
  ];
  assert.deepEqual(leftovers(list, 'personal', '2026-12-21').map((i) => i.title), ['late', 'today', 'undated']);
  assert.equal(leftovers(list, 'all', '2026-12-21').length, 4);
});

test('skipping a repeating item lands after today', () => {
  assert.equal(nextRepeat('2026-12-10', 'daily', 1, '2026-12-21'), '2026-12-22');
  assert.equal(nextRepeat('2026-12-18', 'weekdays', 1, '2026-12-18'), '2026-12-21');
  assert.equal(nextRepeat('2026-12-21', 'weekly', 2, '2026-12-21'), '2027-01-04');
  assert.equal(nextRepeat('2026-12-21', 'yearly', 1, '2026-12-21'), '2027-12-21');
});

test('tally counts each outcome and hides zeros', () => {
  assert.deepEqual(tally([{ do: 'done' }, { do: 'done' }, { do: 'move', to: 'x', label: 'later' }]), [{ n: 2, l: 'finished' }, { n: 1, l: 'saved for later' }]);
});
