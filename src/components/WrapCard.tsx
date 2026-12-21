import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Icon } from './Icon';
import { nowTimeKL, todayKL } from '../lib/dates';
import { activeHabits, useLogIndex, useHabitLogs, useHabits } from '../lib/habits';
import { useOpenItems } from '../lib/items';
import { useRefs } from '../lib/refs';
import { WRAP_HOUR, closeWrapUp, leftovers, wrapUpClosed } from '../lib/wrapup';

const isEvening = () => Number(nowTimeKL().slice(0, 2)) >= WRAP_HOUR;

/** On Today from 9pm: an invitation to clear what is left and tick the day's habits. */
export function WrapCard() {
  const [evening, setEvening] = useState(isEvening);
  useEffect(() => {
    const t = window.setInterval(() => setEvening(isEvening()), 60000);
    return () => window.clearInterval(t);
  }, []);
  return evening ? <Card /> : null;
}

function Card() {
  const today = todayKL();
  const { space } = useRefs();
  const items = useOpenItems();
  const habits = useHabits();
  const logs = useHabitLogs(today, today);
  const [closed, setClosed] = useState(() => wrapUpClosed(today));
  if (closed || !items.data) return null;

  const left = leftovers(items.data, space, today).length;
  const idx = useLogIndex(logs.data);
  const open = space === 'work' || !logs.data ? 0 : activeHabits(habits.data).filter((h) => !idx.get(h.id)?.has(today)).length;
  if (!left && !open) return null;
  const things = `${left} ${left === 1 ? 'thing' : 'things'} left`;
  const text = left && open ? `${things}, then your habits.` : left ? `${things} to sort.` : 'Just your habits to tick.';

  return (
    <section className="wrap-invite" aria-label="Evening wrap-up">
      <div className="wrap-invite-top">
        <Icon name="moon" size={22} />
        <div>
          <h2>Wrap up your day</h2>
          <p>{text}</p>
        </div>
      </div>
      <div className="wrap-invite-actions">
        <Link to="/wrap-up">Start</Link>
        <button
          onClick={() => {
            closeWrapUp(today);
            setClosed(true);
          }}
        >
          Not tonight
        </button>
      </div>
    </section>
  );
}
