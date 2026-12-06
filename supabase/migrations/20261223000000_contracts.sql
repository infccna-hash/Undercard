-- Undercard: Contracts, phase 1 (no money).
--
-- A contract is a job one fighter (the client) posts for another (the hand):
-- a fixed kind of work the game can check by itself, a count, a deadline and
-- a fixed price paid in an intel file or a lesson. The price never depends on
-- who wins any fight: sparring is paid for fights played, whatever the result.
-- Only the client pays; the hand puts nothing in. No money moves in this phase.
--
-- Everything is written by the server; signed-in players can read contracts
-- (it's a public job board) and the event log of contracts they're part of.

create table public.contracts (
  id            uuid primary key default gen_random_uuid(),
  client_id     uuid not null references public.profiles (id) on delete cascade,
  named_hand_id uuid references public.profiles (id) on delete cascade,
  hand_id       uuid references public.profiles (id) on delete set null,
  kind          text not null check (kind in ('sparring', 'ghost_work', 'study')),
  count         integer not null check (count between 1 and 5),
  price_kind    text not null check (price_kind in ('intel', 'skill')),
  price_target  uuid references public.profiles (id) on delete cascade,
  price_skill   text,
  days          integer not null check (days between 1 and 7),
  status        text not null default 'open' check (status in ('open', 'taken', 'paid', 'cancelled', 'expired', 'failed')),
  taken_at      timestamptz,
  due_at        timestamptz,
  settled_at    timestamptz,
  created_at    timestamptz not null default now(),
  check ((price_kind = 'intel') = (price_target is not null)),
  check ((price_kind = 'skill') = (price_skill is not null)),
  check (client_id <> hand_id),
  check (client_id <> named_hand_id)
);
create index contracts_open_idx on public.contracts (status, created_at desc);
create index contracts_client_idx on public.contracts (client_id, status);
create index contracts_hand_idx on public.contracts (hand_id, status);

create table public.contract_events (
  id          bigserial primary key,
  contract_id uuid not null references public.contracts (id) on delete cascade,
  actor_id    uuid references public.profiles (id) on delete set null,
  kind        text not null check (kind in ('posted', 'taken', 'delivered', 'paid', 'cancelled', 'expired', 'failed')),
  detail      text check (char_length(detail) <= 300),
  created_at  timestamptz not null default now()
);
create index contract_events_contract_idx on public.contract_events (contract_id, created_at);

alter table public.contracts enable row level security;
alter table public.contract_events enable row level security;
create policy "contracts are visible to fighters" on public.contracts for select to authenticated using (true);
create policy "contract events are visible to the two sides" on public.contract_events for select to authenticated
  using (exists (select 1 from public.contracts c where c.id = contract_events.contract_id and auth.uid() in (c.client_id, c.hand_id)));

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on public.contracts, public.contract_events from anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    revoke insert, update, delete on public.contracts, public.contract_events from authenticated;
  end if;
end $$;

-- Proof, not intent.
do $$
begin
  if to_regclass('public.contracts') is null or to_regclass('public.contract_events') is null then
    raise exception 'contract tables are missing';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated')
     and (has_table_privilege('authenticated', 'public.contracts', 'insert')
       or has_table_privilege('authenticated', 'public.contracts', 'update')
       or has_table_privilege('authenticated', 'public.contract_events', 'insert')) then
    raise exception 'signed-in players can still write contracts';
  end if;
  if exists (select 1 from pg_roles where rolname = 'anon')
     and has_table_privilege('anon', 'public.contracts', 'select') then
    raise exception 'anon can still read contracts';
  end if;
end $$;
