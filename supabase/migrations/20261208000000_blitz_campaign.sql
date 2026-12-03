-- Undercard: blitz fights, the Basement campaign and the crowd.
--
--   fight_moves.auto     a turn the clock played for someone who ran out of time
--   blitz_queue          people looking for a live blitz fight right now
--   fights.tier          campaign difficulty for a house fight (1-3 stars, 4 = the championship)
--   fight_reactions      the crowd: quick reactions from anyone watching a fight

alter table public.fight_moves add column if not exists auto boolean not null default false;

create table if not exists public.blitz_queue (
  user_id   uuid primary key references public.profiles (id) on delete cascade,
  joined_at timestamptz not null default now(),
  seen_at   timestamptz not null default now()
);
alter table public.blitz_queue enable row level security;
create policy "you can see your own place in the blitz queue" on public.blitz_queue for select to authenticated using (user_id = auth.uid());
-- Writes go through the server (service role).

alter table public.fights add column if not exists tier smallint not null default 1 check (tier between 1 and 4);

create table if not exists public.fight_reactions (
  id         bigint generated always as identity primary key,
  fight_id   uuid not null references public.fights (id) on delete cascade,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  reaction   text not null check (reaction in ('fire', 'wow', 'clap', 'laugh', 'skull')),
  created_at timestamptz not null default now()
);
create index if not exists fight_reactions_fight on public.fight_reactions (fight_id, created_at desc);
alter table public.fight_reactions enable row level security;
-- Fights are public to signed-in fighters, so their crowd is too.
create policy "the crowd is visible to fighters" on public.fight_reactions for select to authenticated using (true);
-- Writes go through the server (service role), rate limited.

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.fight_reactions;
  end if;
end $$;
