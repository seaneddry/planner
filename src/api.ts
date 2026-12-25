// Every Supabase call the app makes lives here.
import { supabase } from './supabase';
import { write } from './lib/outbox';
import { addDays, todayKL } from './lib/dates';
import type {
  Brief,
  CalEvent,
  CalendarFeed,
  DayPage,
  DayPhoto,
  Habit,
  HabitLog,
  Holiday,
  Item,
  ItemInput,
  Leave,
  ListEntry,
  Milestone,
  Note,
  Payment,
  Person,
  PlannerList,
  Project,
  Review,
  Settings,
  Space,
  Subtask,
  TaskLink,
} from './types';

function check<T>(res: { data: T | null; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message);
  return res.data as T;
}

export function newId(): string {
  return crypto.randomUUID();
}

// --------------------------------------------------------------------- settings

export async function getSettings(): Promise<Settings> {
  const existing = check(await supabase.from('planner_settings').select('*').maybeSingle());
  if (existing) return existing as Settings;
  // First run: create the settings row (defaults come from the database).
  const created = await supabase.from('planner_settings').insert({}).select('*').single();
  if (created.error) {
    // Another tab created it at the same moment.
    return check(await supabase.from('planner_settings').select('*').single()) as Settings;
  }
  return created.data as Settings;
}

export async function updateSettings(patch: Partial<Settings>): Promise<void> {
  const { data: auth } = await supabase.auth.getUser();
  check(await supabase.from('planner_settings').update(patch).eq('user_id', auth.user?.id ?? ''));
}

export async function regenerateIcsToken(): Promise<void> {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const token = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  await updateSettings({ ics_token: token });
}

// ------------------------------------------------------------------------ items

export const ITEM_SELECT =
  '*, project:planner_projects(id,name,tag,rag,space), person:planner_people(id,name,handle), subtasks:planner_subtasks(id,done)';

export async function listOpenItems(): Promise<Item[]> {
  return check(
    await supabase
      .from('planner_items')
      .select(ITEM_SELECT)
      .eq('status', 'open')
      .order('due_on', { ascending: true, nullsFirst: false })
      .order('due_time', { ascending: true, nullsFirst: false })
      .order('priority', { ascending: false })
      .order('created_at', { ascending: true })
      .limit(3000),
  ) as Item[];
}

/** Items completed between two Malaysia dates (inclusive). */
export async function listDoneBetween(from: string, to: string): Promise<Item[]> {
  return check(
    await supabase
      .from('planner_items')
      .select(ITEM_SELECT)
      .eq('status', 'done')
      .gte('done_at', `${from}T00:00:00+08:00`)
      .lt('done_at', `${addDays(to, 1)}T00:00:00+08:00`)
      .order('done_at', { ascending: false })
      .limit(1000),
  ) as Item[];
}

export async function listProjectItems(projectId: string): Promise<Item[]> {
  return check(
    await supabase
      .from('planner_items')
      .select(ITEM_SELECT)
      .eq('project_id', projectId)
      .neq('status', 'dropped')
      .order('status', { ascending: false })
      .order('due_on', { ascending: true, nullsFirst: false })
      .limit(500),
  ) as Item[];
}

export async function listNoteItems(noteId: string): Promise<Item[]> {
  return check(await supabase.from('planner_items').select(ITEM_SELECT).eq('note_id', noteId).order('created_at')) as Item[];
}

export async function getItem(id: string): Promise<Item | null> {
  return check(await supabase.from('planner_items').select(ITEM_SELECT).eq('id', id).maybeSingle()) as Item | null;
}

export async function searchItems(q: string): Promise<Item[]> {
  const term = q.replace(/[%_,()]/g, ' ').trim();
  if (!term) return [];
  return check(
    await supabase
      .from('planner_items')
      .select(ITEM_SELECT)
      .or(`title.ilike.%${term}%,notes.ilike.%${term}%,place.ilike.%${term}%`)
      .neq('status', 'dropped')
      .order('updated_at', { ascending: false })
      .limit(60),
  ) as Item[];
}

/** Saves a new item. Works offline: it is queued and sent later. */
export async function createItem(input: ItemInput & { title: string }): Promise<string> {
  const id = input.id ?? newId();
  const now = new Date().toISOString();
  const row = {
    space: 'work',
    kind: 'task',
    priority: 0,
    repeat_every: 1,
    links: [],
    status: 'open',
    sort: 0,
    created_at: now,
    updated_at: now,
    ...input,
    id,
  };
  await write({ type: 'insert', table: 'planner_items', row });
  return id;
}

export async function updateItem(id: string, patch: ItemInput): Promise<void> {
  await write({ type: 'update', table: 'planner_items', id, patch: { ...patch, updated_at: new Date().toISOString() } });
}

/** Marks done. Repeating items get their next occurrence created by the database. */
export async function completeItem(id: string): Promise<void> {
  await write({ type: 'rpc', fn: 'planner_complete', args: { p_id: id } });
}

export async function reopenItem(id: string): Promise<void> {
  await updateItem(id, { status: 'open', done_at: null });
}

export async function deleteItem(id: string): Promise<void> {
  await write({ type: 'delete', table: 'planner_items', id });
}

// --------------------------------------------------------------------- subtasks

export async function listSubtasks(itemId: string): Promise<Subtask[]> {
  return check(await supabase.from('planner_subtasks').select('*').eq('item_id', itemId).order('sort').order('created_at')) as Subtask[];
}

export async function addSubtask(itemId: string, title: string, sort: number): Promise<void> {
  await write({ type: 'insert', table: 'planner_subtasks', row: { id: newId(), item_id: itemId, title, sort } });
}

export async function setSubtask(id: string, patch: Partial<Subtask>): Promise<void> {
  await write({ type: 'update', table: 'planner_subtasks', id, patch });
}

export async function deleteSubtask(id: string): Promise<void> {
  await write({ type: 'delete', table: 'planner_subtasks', id });
}

// --------------------------------------------------------------------- projects

export async function listProjects(): Promise<Project[]> {
  return check(await supabase.from('planner_projects').select('*').order('sort').order('name')) as Project[];
}

export async function getProject(id: string): Promise<Project | null> {
  return check(await supabase.from('planner_projects').select('*').eq('id', id).maybeSingle()) as Project | null;
}

export async function saveProject(p: Partial<Project> & { name: string }): Promise<string> {
  const id = p.id ?? newId();
  if (p.id) {
    check(await supabase.from('planner_projects').update(p).eq('id', p.id));
  } else {
    await write({ type: 'insert', table: 'planner_projects', row: { ...p, id } });
  }
  return id;
}

export async function deleteProject(id: string): Promise<void> {
  check(await supabase.from('planner_projects').delete().eq('id', id));
}

export async function listMilestones(projectId?: string): Promise<Milestone[]> {
  let q = supabase.from('planner_milestones').select('*');
  if (projectId) q = q.eq('project_id', projectId);
  return check(await q.order('due_on', { ascending: true, nullsFirst: false }).order('sort')) as Milestone[];
}

export async function saveMilestone(m: Partial<Milestone> & { project_id: string; name: string }): Promise<void> {
  if (m.id) check(await supabase.from('planner_milestones').update(m).eq('id', m.id));
  else check(await supabase.from('planner_milestones').insert({ ...m, id: newId() }));
}

export async function deleteMilestone(id: string): Promise<void> {
  check(await supabase.from('planner_milestones').delete().eq('id', id));
}

// ----------------------------------------------------------------------- people

export async function listPeople(): Promise<Person[]> {
  return check(await supabase.from('planner_people').select('*').order('name')) as Person[];
}

export async function savePerson(p: Partial<Person> & { name: string }): Promise<string> {
  const id = p.id ?? newId();
  if (p.id) check(await supabase.from('planner_people').update(p).eq('id', p.id));
  else await write({ type: 'insert', table: 'planner_people', row: { ...p, id } });
  return id;
}

export async function deletePerson(id: string): Promise<void> {
  check(await supabase.from('planner_people').delete().eq('id', id));
}

// ------------------------------------------------------------------------ notes

export async function listNotes(projectId?: string): Promise<Note[]> {
  let q = supabase.from('planner_notes').select('*');
  if (projectId) q = q.eq('project_id', projectId);
  return check(await q.order('met_on', { ascending: false }).order('created_at', { ascending: false }).limit(300)) as Note[];
}

export async function getNote(id: string): Promise<Note | null> {
  return check(await supabase.from('planner_notes').select('*').eq('id', id).maybeSingle()) as Note | null;
}

export async function saveNote(n: Partial<Note> & { title: string }): Promise<string> {
  const id = n.id ?? newId();
  // Upsert: the editor gives a new note its id up front, so the first save inserts it.
  check(await supabase.from('planner_notes').upsert({ ...n, id }, { onConflict: 'id' }));
  return id;
}

export async function deleteNote(id: string): Promise<void> {
  check(await supabase.from('planner_notes').delete().eq('id', id));
}

// ------------------------------------------------------------- leave & holidays

export async function listLeave(from: string, to: string): Promise<Leave[]> {
  return check(
    await supabase
      .from('planner_leave')
      .select('*, person:planner_people(name)')
      .lte('starts_on', to)
      .gte('ends_on', from)
      .order('starts_on'),
  ) as Leave[];
}

export async function saveLeave(l: Partial<Leave> & { person_id: string; starts_on: string; ends_on: string }): Promise<void> {
  const { person: _p, ...row } = l;
  if (row.id) check(await supabase.from('planner_leave').update(row).eq('id', row.id));
  else check(await supabase.from('planner_leave').insert({ ...row, id: newId() }));
}

export async function deleteLeave(id: string): Promise<void> {
  check(await supabase.from('planner_leave').delete().eq('id', id));
}

export async function listHolidays(from: string, to: string, scopes: string[]): Promise<Holiday[]> {
  const rows = check(
    await supabase.from('planner_holidays').select('*').gte('holiday_on', from).lte('holiday_on', to).order('holiday_on'),
  ) as Holiday[];
  return rows.filter((h) => h.user_id !== null || scopes.includes(h.scope));
}

export async function addHoliday(holiday_on: string, name: string): Promise<void> {
  check(await supabase.from('planner_holidays').insert({ holiday_on, name, scope: 'own' }));
}

export async function deleteHoliday(id: string): Promise<void> {
  check(await supabase.from('planner_holidays').delete().eq('id', id));
}

// ----------------------------------------------------------------------- lists

export async function listLists(): Promise<PlannerList[]> {
  return check(await supabase.from('planner_lists').select('*').order('is_template').order('starts_on', { ascending: false }).order('created_at', { ascending: false })) as PlannerList[];
}

export async function getList(id: string): Promise<PlannerList | null> {
  return check(await supabase.from('planner_lists').select('*').eq('id', id).maybeSingle()) as PlannerList | null;
}

export async function saveList(l: Partial<PlannerList> & { name: string }): Promise<string> {
  const id = l.id ?? newId();
  if (l.id) check(await supabase.from('planner_lists').update(l).eq('id', l.id));
  else check(await supabase.from('planner_lists').insert({ ...l, id }));
  return id;
}

export async function deleteList(id: string): Promise<void> {
  check(await supabase.from('planner_lists').delete().eq('id', id));
}

export async function listEntries(listId: string): Promise<ListEntry[]> {
  return check(await supabase.from('planner_list_entries').select('*').eq('list_id', listId).order('section', { nullsFirst: true }).order('sort').order('created_at')) as ListEntry[];
}

export async function addEntry(entry: ListEntry): Promise<void> {
  await write({ type: 'insert', table: 'planner_list_entries', row: { ...entry } });
}

export async function setEntry(id: string, patch: Partial<ListEntry>): Promise<void> {
  await write({ type: 'update', table: 'planner_list_entries', id, patch });
}

/** Saves a hand-made order: the entries of one section, first to last. */
export async function sortEntries(ids: string[]): Promise<void> {
  await write({ type: 'rpc', fn: 'planner_sort_entries', args: { p_ids: ids } });
}

export async function setListOrder(id: string, patch: Partial<Pick<PlannerList, 'sort_by' | 'section_order'>>): Promise<void> {
  await write({ type: 'update', table: 'planner_lists', id, patch });
}

export async function deleteEntry(id: string): Promise<void> {
  await write({ type: 'delete', table: 'planner_list_entries', id });
}

/** Starts a new list (a trip) from a template, copying its entries unticked. */
export async function startFromTemplate(templateId: string, name: string, startsOn: string | null): Promise<string> {
  const template = await getList(templateId);
  const id = await saveList({
    name,
    kind: template?.kind ?? 'packing',
    is_template: false,
    starts_on: startsOn,
    ...(template ? { sort_by: template.sort_by, section_order: template.section_order } : {}),
  });
  const entries = await listEntries(templateId);
  if (entries.length) {
    check(
      await supabase
        .from('planner_list_entries')
        .insert(entries.map((e) => ({ id: newId(), list_id: id, text: e.text, section: e.section, sort: e.sort, done: false }))),
    );
  }
  return id;
}

// --------------------------------------------------------------------- reviews

export async function getReview(weekStart: string): Promise<Review | null> {
  return check(await supabase.from('planner_reviews').select('*').eq('week_start', weekStart).maybeSingle()) as Review | null;
}

export async function saveReview(weekStart: string, patch: Partial<Review>): Promise<void> {
  check(await supabase.from('planner_reviews').upsert({ week_start: weekStart, ...patch }, { onConflict: 'user_id,week_start' }));
}

// ---------------------------------------------------------------------- briefs

export async function getBrief(date: string): Promise<Brief | null> {
  return check(await supabase.from('planner_briefs').select('*').eq('brief_on', date).maybeSingle()) as Brief | null;
}

export async function listBriefs(): Promise<Brief[]> {
  return check(await supabase.from('planner_briefs').select('*').order('brief_on', { ascending: false }).limit(14)) as Brief[];
}

export async function generateBrief(): Promise<Brief> {
  const { data, error } = await supabase.functions.invoke('planner-brief', { body: { action: 'generate' } });
  if (error) throw new Error(await functionError(error));
  const d = data as { content: string; source: 'ai' | 'fallback'; brief_on: string; error?: string };
  if (d.error) throw new Error(d.error);
  return { id: d.brief_on, brief_on: d.brief_on, content: d.content, source: d.source, created_at: new Date().toISOString() };
}

async function functionError(error: { message: string; context?: unknown }): Promise<string> {
  const ctx = error.context as Response | undefined;
  try {
    const body = (await ctx?.json()) as { error?: string } | undefined;
    if (body?.error) return body.error;
  } catch {
    /* ignore */
  }
  return error.message;
}

// -------------------------------------------------------------------- payments

/** Upcoming recurring payments from the expense tracker. Read-only. */
export async function listPayments(days: number): Promise<Payment[]> {
  const to = addDays(todayKL(), days);
  return check(
    await supabase
      .from('recurring_overview')
      .select('id,name,kind,amount,next_due,days_until,paid,in_trial')
      .eq('status', 'active')
      .not('next_due', 'is', null)
      .lte('next_due', to)
      .order('next_due'),
  ) as Payment[];
}

// -------------------------------------------------------------- linked calendars

export async function listCalendars(): Promise<CalendarFeed[]> {
  return check(await supabase.from('planner_calendars').select('*').order('created_at')) as CalendarFeed[];
}

export async function addCalendar(c: { name: string; url: string; space: Space }): Promise<string> {
  const id = newId();
  check(await supabase.from('planner_calendars').insert({ ...c, id, url: c.url.trim() }));
  return id;
}

/** A calendar filled by an Apps Script running in that Google account. Returns its id. */
export async function addPushCalendar(c: { name: string; space: Space; push_key: string }): Promise<string> {
  const id = newId();
  check(await supabase.from('planner_calendars').insert({ ...c, id, source: 'push' }));
  return id;
}

export async function updateCalendar(id: string, patch: Partial<CalendarFeed>): Promise<void> {
  check(await supabase.from('planner_calendars').update(patch).eq('id', id));
}

export async function deleteCalendar(id: string): Promise<void> {
  check(await supabase.from('planner_calendars').delete().eq('id', id));
}

export interface SyncResult {
  id: string;
  name: string;
  events?: number;
  error?: string;
}

/** Reads the calendars now instead of waiting for the half-hourly sync. */
export async function syncCalendars(calendarId?: string): Promise<SyncResult[]> {
  const { data, error } = await supabase.functions.invoke('planner-calsync', { body: { action: 'sync', calendar_id: calendarId } });
  if (error) throw new Error(await functionError(error));
  const d = data as { results?: SyncResult[]; error?: string };
  if (d.error) throw new Error(d.error);
  return d.results ?? [];
}

/** Events that touch any day from `from` to `to` (inclusive), from enabled calendars. */
export async function listEvents(from: string, to: string): Promise<CalEvent[]> {
  const rows = check(
    await supabase
      .from('planner_events')
      .select('id,calendar_id,title,location,all_day,starts_at,ends_at,start_date,end_date,calendar:planner_calendars(name,space,enabled)')
      .lte('start_date', to)
      .gte('end_date', from)
      .order('all_day', { ascending: false })
      .order('starts_at')
      .limit(2000),
  ) as unknown as (CalEvent & { calendar: { name: string; space: Space; enabled: boolean } | null })[];
  return rows.filter((e) => e.calendar?.enabled !== false);
}

// ------------------------------------------------------------- google tasks links

export async function listTaskLinks(): Promise<TaskLink[]> {
  return check(await supabase.from('planner_task_links').select('*').order('created_at')) as TaskLink[];
}

/** A Google Tasks link filled by an Apps Script in that Google account. Returns its id. */
export async function addTaskLink(t: { name: string; space: Space; push_key: string }): Promise<string> {
  const id = newId();
  check(await supabase.from('planner_task_links').insert({ ...t, id }));
  return id;
}

export async function updateTaskLink(id: string, patch: Partial<TaskLink>): Promise<void> {
  check(await supabase.from('planner_task_links').update(patch).eq('id', id));
}

/** Removes the link. Tasks already imported stay as ordinary planner items. */
export async function deleteTaskLink(id: string): Promise<void> {
  check(await supabase.from('planner_task_links').delete().eq('id', id));
}

export const ICS_BASE = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/planner-ics`;
export const EXPENSE_APP_URL = 'https://seaneddry.github.io/expense-tracker/';

// ----------------------------------------------------------------------- habits

export async function listHabits(): Promise<Habit[]> {
  const rows = check(
    await supabase
      .from('planner_habits')
      .select('id,name,kind,color,sort,archived_at,created_at, options:planner_habit_options(id,habit_id,label,color,sort)')
      .order('sort')
      .order('created_at'),
  ) as Habit[];
  for (const h of rows) h.options = [...(h.options ?? [])].sort((a, b) => a.sort - b.sort);
  return rows;
}

export async function listHabitLogs(from: string, to: string): Promise<HabitLog[]> {
  return check(
    await supabase.from('planner_habit_logs').select('id,habit_id,day,option_id').gte('day', from).lte('day', to).limit(20000),
  ) as HabitLog[];
}

/** Saves a habit and its options. Options missing from the list are deleted (their days are cleared). */
export async function saveHabit(
  h: { id?: string; name: string; kind: Habit['kind']; color: string; sort: number },
  options: { id?: string; label: string; color: string }[],
  removedOptionIds: string[],
): Promise<string> {
  const id = h.id ?? newId();
  const row = { name: h.name.trim(), kind: h.kind, color: h.color, sort: h.sort };
  if (h.id) check(await supabase.from('planner_habits').update(row).eq('id', id));
  else check(await supabase.from('planner_habits').insert({ ...row, id }));
  if (removedOptionIds.length) check(await supabase.from('planner_habit_options').delete().in('id', removedOptionIds));
  if (h.kind === 'options') {
    const rows = options.map((o, i) => ({ id: o.id ?? newId(), habit_id: id, label: o.label.trim(), color: o.color, sort: i }));
    if (rows.length) check(await supabase.from('planner_habit_options').upsert(rows, { onConflict: 'id' }));
  }
  return id;
}

export async function setHabitSort(ids: string[]): Promise<void> {
  await Promise.all(ids.map((id, i) => supabase.from('planner_habits').update({ sort: i }).eq('id', id).then(check)));
}

export async function archiveHabit(id: string, archived: boolean): Promise<void> {
  check(await supabase.from('planner_habits').update({ archived_at: archived ? new Date().toISOString() : null }).eq('id', id));
}

export async function deleteHabit(id: string): Promise<void> {
  check(await supabase.from('planner_habits').delete().eq('id', id));
}

/** How many days use an option (asked before deleting it). */
export async function countOptionDays(optionId: string): Promise<number> {
  const res = await supabase.from('planner_habit_logs').select('id', { count: 'exact', head: true }).eq('option_id', optionId);
  if (res.error) throw new Error(res.error.message);
  return res.count ?? 0;
}

/** Moves every day logged with one option to another option of the same habit. */
export async function moveOptionDays(fromOptionId: string, toOptionId: string): Promise<void> {
  check(await supabase.from('planner_habit_logs').update({ option_id: toOptionId }).eq('option_id', fromOptionId));
}

/** Logs a day: option id for "options" habits, null for a done "check" habit. Works offline. */
export async function setHabitDay(existing: HabitLog | undefined, habitId: string, day: string, optionId: string | null, newLogId?: string): Promise<void> {
  if (existing) await write({ type: 'update', table: 'planner_habit_logs', id: existing.id, patch: { option_id: optionId } });
  else await write({ type: 'insert', table: 'planner_habit_logs', row: { id: newLogId ?? newId(), habit_id: habitId, day, option_id: optionId } });
}

export async function clearHabitDay(existing: HabitLog): Promise<void> {
  await write({ type: 'delete', table: 'planner_habit_logs', id: existing.id });
}


// ------------------------------------------------------------------ day pages

export const MAX_DAY_PHOTOS = 3;
const DAY_BUCKET = 'planner-days';

export async function getDayPage(day: string): Promise<DayPage | null> {
  return check(await supabase.from('planner_days').select('day,note,summary').eq('day', day).maybeSingle()) as DayPage | null;
}

export async function saveDayNote(day: string, note: string): Promise<void> {
  check(await supabase.from('planner_days').upsert({ day, note: note.trim() || null }, { onConflict: 'user_id,day' }));
}

/** Writes the summary, or returns the saved one when nothing about the day changed. Null: nothing to sum up. */
export async function summariseDay(day: string): Promise<string | null> {
  const { data, error } = await supabase.functions.invoke('planner-day', { body: { day } });
  if (error) throw new Error(await functionError(error));
  return (data as { summary: string | null }).summary;
}

export async function listDayPhotos(from: string, to: string): Promise<DayPhoto[]> {
  return check(
    await supabase.from('planner_day_photos').select('id,day,path').gte('day', from).lte('day', to).order('created_at').limit(2000),
  ) as DayPhoto[];
}

export async function addDayPhoto(day: string, photo: Blob): Promise<void> {
  const { data: auth } = await supabase.auth.getSession();
  const uid = auth.session?.user.id;
  if (!uid) throw new Error('Sign in again to add photos.');
  const id = newId();
  const path = `${uid}/${day}/${id}.jpg`;
  check(await supabase.storage.from(DAY_BUCKET).upload(path, photo, { contentType: 'image/jpeg', cacheControl: '31536000' }));
  const { error } = await supabase.from('planner_day_photos').insert({ id, day, path });
  if (error) {
    await supabase.storage.from(DAY_BUCKET).remove([path]);
    throw new Error(error.message);
  }
}

export async function deleteDayPhoto(photo: DayPhoto): Promise<void> {
  check(await supabase.storage.from(DAY_BUCKET).remove([photo.path]));
  check(await supabase.from('planner_day_photos').delete().eq('id', photo.id));
}

/** Private photos need a signed address. They are reused for most of their hour, so flicking between days is quick. */
const signed = new Map<string, { url: string; until: number }>();
export async function dayPhotoUrls(paths: string[]): Promise<Record<string, string>> {
  const now = Date.now();
  const missing = paths.filter((p) => (signed.get(p)?.until ?? 0) < now);
  if (missing.length) {
    const rows = check(await supabase.storage.from(DAY_BUCKET).createSignedUrls(missing, 3600));
    for (const r of rows) if (r.path && r.signedUrl) signed.set(r.path, { url: r.signedUrl, until: now + 50 * 60000 });
  }
  return Object.fromEntries(paths.flatMap((p) => (signed.has(p) ? [[p, signed.get(p)!.url]] : [])));
}
