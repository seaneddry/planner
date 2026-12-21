import { useState } from 'react';
import { snoozeTo } from './SnoozeSheet';
import { useToast } from './Toast';
import { nextFreeDay } from '../lib/clash';
import { shortDate, todayKL } from '../lib/dates';
import { errorMessage, useBump } from '../lib/useQuery';
import { KINDS } from '../lib/labels';
import type { Item, Leave } from '../types';

export interface LeaveClash {
  person: { id: string; name: string };
  items: Item[];
  leave: Leave[];
  holidays: Map<string, string>;
}

/** After leave is added: what is already due from that person while they are away. */
export function LeaveClashSheet({ clash, onClose }: { clash: LeaveClash; onClose: () => void }) {
  const { person, items } = clash;
  const bump = useBump();
  const toast = useToast();
  const [choosing, setChoosing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [dates, setDates] = useState<Record<string, string>>(() =>
    Object.fromEntries(items.map((i) => [i.id, nextFreeDay({ day: i.due_on!, space: i.space, person, leave: clash.leave, holidays: clash.holidays }) ?? i.due_on!])),
  );
  const one = items.length === 1;

  async function move() {
    setBusy(true);
    try {
      const moving = items.filter((i) => dates[i.id] && dates[i.id] !== i.due_on);
      for (const i of moving) await snoozeTo(i, dates[i.id]);
      bump();
      toast(moving.length === 1 ? `Moved to ${shortDate(dates[moving[0].id])}` : `Moved ${moving.length}`);
      onClose();
    } catch (e) {
      toast(errorMessage(e));
      bump();
      setBusy(false);
    }
  }

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label="Due while away" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-grabber" aria-hidden="true" />
        <div className="leave-clash">
          <div>
            <h2>
              {items.length} {one ? 'thing is' : 'things are'} due while {person.name} is away
            </h2>
            <p className="muted">Move {one ? 'it' : 'them'} to when they’re back?</p>
          </div>
          <div className="leave-clash-list">
            {items.map((i) => (
              <div key={i.id}>
                <div>
                  <b>{i.title}</b>
                  <span>
                    {KINDS[i.kind].label} · {shortDate(i.due_on!)}
                  </span>
                </div>
                {choosing ? (
                  <input type="date" min={todayKL()} value={dates[i.id]} onChange={(e) => setDates((d) => ({ ...d, [i.id]: e.target.value }))} aria-label={`New date for ${i.title}`} />
                ) : (
                  <b className="leave-clash-to">→ {shortDate(dates[i.id])}</b>
                )}
              </div>
            ))}
          </div>
          <div className="clash-actions">
            <button className="clash-main" onClick={() => void move()} disabled={busy}>
              {one ? 'Move it' : choosing ? 'Move them' : items.length === 2 ? 'Move both' : `Move all ${items.length}`}
            </button>
            {!choosing ? <button onClick={() => setChoosing(true)}>{one ? 'Choose a date' : 'Choose dates'}</button> : null}
            <button className="clash-keep" onClick={onClose}>
              {one ? 'Leave it' : 'Leave them'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
