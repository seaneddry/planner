-- Habits: things tracked once a day and shown as a grid of coloured boxes (week, month, year).
-- A habit is either "check" (done / not done, one colour) or "options" (pick one of several
-- options a day, each with its own colour, e.g. Mood: Happy / Sad / Stressed).
-- A day with no log row is "not done". Archived habits keep their history.

create table public.planner_habits (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name         text not null check (length(trim(name)) > 0),
  kind         text not null default 'check' check (kind in ('check', 'options')),
  color        text not null default '#2f9e6b' check (color ~ '^#[0-9a-fA-F]{6}$'),
  sort         int not null default 0,
  archived_at  timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index planner_habits_user_idx on public.planner_habits (user_id, sort);

create table public.planner_habit_options (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  habit_id    uuid not null references public.planner_habits (id) on delete cascade,
  label       text not null check (length(trim(label)) > 0),
  color       text not null check (color ~ '^#[0-9a-fA-F]{6}$'),
  sort        int not null default 0,
  created_at  timestamptz not null default now()
);
create index planner_habit_options_habit_idx on public.planner_habit_options (habit_id, sort);
create index planner_habit_options_user_idx on public.planner_habit_options (user_id);

create table public.planner_habit_logs (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  habit_id    uuid not null references public.planner_habits (id) on delete cascade,
  day         date not null,
  -- Set for "options" habits; null for "check" habits (the row itself means done).
  -- Deleting an option clears the days that used it unless they were moved first.
  option_id   uuid references public.planner_habit_options (id) on delete cascade,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create unique index planner_habit_logs_day_key on public.planner_habit_logs (habit_id, day);
create index planner_habit_logs_user_day_idx on public.planner_habit_logs (user_id, day);
create index planner_habit_logs_option_idx on public.planner_habit_logs (option_id);

create trigger planner_habits_updated before update on public.planner_habits
  for each row execute function public.set_updated_at();
create trigger planner_habit_logs_updated before update on public.planner_habit_logs
  for each row execute function public.set_updated_at();

alter table public.planner_habits enable row level security;
alter table public.planner_habit_options enable row level security;
alter table public.planner_habit_logs enable row level security;

create policy "owner access" on public.planner_habits for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "owner access" on public.planner_habit_options for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "owner access" on public.planner_habit_logs for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

revoke all on public.planner_habits from anon;
revoke all on public.planner_habit_options from anon;
revoke all on public.planner_habit_logs from anon;
