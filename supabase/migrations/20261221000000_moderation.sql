-- Undercard: moderators and their log.
--
-- Reports have been stored since 20261206000000_safety.sql with nowhere to
-- read them. This adds a moderator flag on profiles (set by hand, see below)
-- and an append-only log of every moderator action, readable by nobody but
-- the service role. The /admin page uses both through the server.
--
-- To make someone a moderator (as supabase_admin):
--   update public.profiles set moderator = true where handle = '<handle>';

alter table public.profiles
  add column if not exists moderator boolean not null default false;

create table public.mod_actions (
  id           bigserial primary key,
  moderator_id uuid not null references public.profiles (id) on delete cascade,
  action       text not null check (action in ('report_reviewed', 'report_dismissed', 'message_hidden', 'message_restored', 'muted', 'unmuted')),
  target_kind  text not null check (target_kind in ('report', 'message', 'profile')),
  target_id    text not null,
  note         text check (char_length(note) <= 500),
  created_at   timestamptz not null default now()
);
create index mod_actions_recent_idx on public.mod_actions (created_at desc);

-- No policies: RLS on with none means only the service role reads or writes it.
alter table public.mod_actions enable row level security;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on public.mod_actions from anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    revoke all on public.mod_actions from authenticated;
  end if;
end $$;

-- Proof, not intent.
do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'profiles' and column_name = 'moderator'
  ) then
    raise exception 'profiles.moderator is missing';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated')
     and has_table_privilege('authenticated', 'public.mod_actions', 'select') then
    raise exception 'signed-in players can still read the moderator log';
  end if;
  if exists (select 1 from public.profiles where moderator) then
    raise exception 'nobody should be a moderator until it is set by hand';
  end if;
end $$;
