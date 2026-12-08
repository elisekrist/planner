begin;

-- Capability-protected lists are only accessible through the Edge Function.
-- The raw random token lives in the user's URL fragment, never in this table.
create table public.planner_link_state (
  token_hash text primary key check (token_hash ~ '^[a-f0-9]{64}$'),
  data jsonb not null default '{"version":2,"talks":[],"titles":[]}'::jsonb,
  revision integer not null default 1 check (revision > 0),
  updated_at timestamptz not null default now(),
  constraint planner_link_data_shape check (
    jsonb_typeof(data) = 'object'
    and data ?& array['version', 'talks', 'titles']
    and data -> 'version' = '2'::jsonb
    and jsonb_typeof(data -> 'talks') = 'array'
    and jsonb_typeof(data -> 'titles') = 'array'
  )
);

create trigger planner_link_revision
before update on public.planner_link_state
for each row execute function public.planner_bump_revision();

alter table public.planner_link_state enable row level security;
revoke all on public.planner_link_state from public, anon, authenticated, service_role;
grant select, insert, update on public.planner_link_state to service_role;
-- No browser-role policies: the function checks the link on every read/write.

commit;
