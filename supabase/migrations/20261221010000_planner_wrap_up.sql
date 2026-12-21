-- Evening wrap-up: one notification at 9pm Malaysia time, only for people who left it on, have a
-- device subscribed, and still have something open today or a habit not logged.
alter table public.planner_settings add column wrap_push boolean not null default true;

create function public.planner_wrap_due() returns table (user_id uuid)
language sql stable security definer set search_path = '' as $$
  select s.user_id
  from public.planner_settings s
  where s.wrap_push
    and exists (select 1 from public.planner_push_subscriptions p where p.user_id = s.user_id)
    and (
      exists (
        select 1 from public.planner_items i
        where i.user_id = s.user_id and i.status = 'open' and i.kind <> 'follow_up'
          and (i.due_on <= public.kl_today() or (i.due_on is null and i.kind in ('task', 'reminder')))
      )
      or exists (
        select 1 from public.planner_habits h
        where h.user_id = s.user_id and h.archived_at is null
          and not exists (select 1 from public.planner_habit_logs l where l.habit_id = h.id and l.day = public.kl_today())
      )
    );
$$;
revoke all on function public.planner_wrap_due() from public, anon, authenticated;
grant execute on function public.planner_wrap_due() to service_role;

-- Same call as the reminders job, with its own action. 13:00 UTC is 21:00 in Malaysia.
select cron.schedule(
  'planner-wrap-up',
  '0 13 * * *',
  (select replace(command, '''action'', ''run''', '''action'', ''wrap-up''') from cron.job where jobname = 'planner-reminders')
);
