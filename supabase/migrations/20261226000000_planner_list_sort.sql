-- Packing lists remember how they are sorted, and the order sections were put in by hand.
-- Sections missing from section_order come after the listed ones, A to Z.
alter table public.planner_lists
  add column sort_by text not null default 'custom' check (sort_by in ('custom', 'az', 'za', 'unpacked', 'newest')),
  add column section_order text[] not null default '{}';

-- Saves a hand-made order in one go: the first id gets 0, the next 1, and so on.
-- Runs as the caller, so row-level security keeps it to their own entries.
create function public.planner_sort_entries(p_ids uuid[]) returns void
language sql security invoker set search_path = '' as $$
  update public.planner_list_entries e
  set sort = o.n - 1
  from unnest(p_ids) with ordinality as o(id, n)
  where e.id = o.id;
$$;
revoke all on function public.planner_sort_entries(uuid[]) from public, anon;
grant execute on function public.planner_sort_entries(uuid[]) to authenticated;
