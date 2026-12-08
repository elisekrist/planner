-- Run once in a new Supabase project. Owner access is granted separately.
begin;

-- A single owner, assigned by an administrator through the SQL editor.
create table public.planner_owner (
  singleton boolean primary key default true check (singleton),
  user_id uuid not null unique references auth.users(id) on delete cascade
);

create table public.planner_state (
  user_id uuid primary key references public.planner_owner(user_id) on delete cascade,
  data jsonb not null default '{"version":2,"talks":[],"titles":[]}'::jsonb,
  revision integer not null default 1 check (revision > 0),
  updated_at timestamptz not null default now(),
  constraint planner_data_shape check (
    jsonb_typeof(data) = 'object'
    and data ?& array['version', 'talks', 'titles']
    and data -> 'version' = '2'::jsonb
    and jsonb_typeof(data -> 'talks') = 'array'
    and jsonb_typeof(data -> 'titles') = 'array'
  )
);

create function public.planner_bump_revision()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.revision := old.revision + 1;
  new.updated_at := now();
  return new;
end;
$$;

create trigger planner_state_revision
before update on public.planner_state
for each row execute function public.planner_bump_revision();

alter table public.planner_owner enable row level security;
alter table public.planner_state enable row level security;

revoke all on public.planner_owner, public.planner_state from anon, authenticated;
grant select on public.planner_owner to authenticated;
grant select, insert, update on public.planner_state to authenticated;

create policy owner_can_read_membership on public.planner_owner
for select to authenticated
using (user_id = (select auth.uid()));

create policy owner_can_read_planner on public.planner_state
for select to authenticated
using (
  user_id = (select auth.uid())
  and exists (select 1 from public.planner_owner where user_id = (select auth.uid()))
);

create policy owner_can_create_planner on public.planner_state
for insert to authenticated
with check (
  user_id = (select auth.uid())
  and exists (select 1 from public.planner_owner where user_id = (select auth.uid()))
);

create policy owner_can_update_planner on public.planner_state
for update to authenticated
using (
  user_id = (select auth.uid())
  and exists (select 1 from public.planner_owner where user_id = (select auth.uid()))
)
with check (
  user_id = (select auth.uid())
  and exists (select 1 from public.planner_owner where user_id = (select auth.uid()))
);

commit;
