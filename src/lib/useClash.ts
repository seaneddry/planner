import { listHolidays, listLeave } from '../api';
import { addDays } from './dates';
import { holidayMap } from './clash';
import { useRefs } from './refs';
import { useQuery } from './useQuery';

/** Everyone's leave and the public holidays around a period, for checking dates against. */
export function useDaysOff(from: string, to: string) {
  const { settings } = useRefs();
  const scopes = settings?.holiday_scopes ?? ['national', 'selangor'];
  const a = addDays(from, -31);
  const b = addDays(to, 92);
  const leave = useQuery(() => listLeave(a, b), [a, b], 'days-off-leave');
  const holidays = useQuery(() => listHolidays(a, b, scopes), [a, b, scopes.join()], 'days-off-holidays');
  return { ready: leave.data !== undefined && holidays.data !== undefined, leave: leave.data ?? [], holidays: holidayMap(holidays.data) };
}
