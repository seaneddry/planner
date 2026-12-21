-- Year in boxes: one page per day, with a short note, an AI summary and up to 3 photos.
-- Habits, events and finished tasks are read from their own tables; only what has nowhere
-- else to live is kept here. The diary covers personal things only, never work.

create table public.planner_days (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  day           date not null,
  note          text check (length(note) <= 200),
  summary       text check (length(summary) <= 400),
  -- Fingerprint of the facts the summary was written from: it is rewritten only when they change.
  summary_hash  text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (user_id, day)
);

create table public.planner_day_photos (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  day         date not null,
  path        text not null unique,
  created_at  timestamptz not null default now()
);
create index planner_day_photos_user_day_idx on public.planner_day_photos (user_id, day);

create trigger planner_days_updated before update on public.planner_days
  for each row execute function public.set_updated_at();

-- At most 3 photos a day, also when two devices add one at the same moment.
create function public.planner_day_photos_limit() returns trigger
language plpgsql set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(new.user_id::text || new.day::text, 0));
  if (select count(*) from public.planner_day_photos p where p.user_id = new.user_id and p.day = new.day) >= 3 then
    raise exception 'A day can have up to 3 photos.';
  end if;
  return new;
end $$;
revoke all on function public.planner_day_photos_limit() from public, anon, authenticated;
create trigger planner_day_photos_max before insert on public.planner_day_photos
  for each row execute function public.planner_day_photos_limit();

alter table public.planner_days enable row level security;
alter table public.planner_day_photos enable row level security;
create policy "owner access" on public.planner_days for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "owner access" on public.planner_day_photos for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and split_part(path, '/', 1) = (select auth.uid())::text);
revoke all on public.planner_days from anon;
revoke all on public.planner_day_photos from anon;

-- Private photo storage, one folder per user. The app shrinks photos before uploading.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('planner-days', 'planner-days', false, 2097152, '{image/jpeg}');
create policy "planner day photos read" on storage.objects for select to authenticated
  using (bucket_id = 'planner-days' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "planner day photos insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'planner-days' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "planner day photos delete" on storage.objects for delete to authenticated
  using (bucket_id = 'planner-days' and (storage.foldername(name))[1] = (select auth.uid())::text);
