-- Undercard: safety and the last gaps before strangers join.
--
--   rate_limits       fixed-window counters (hit_limit) for anything spammable
--   blocks            a fighter you block can't challenge you, ask into your
--                     chapter, or show up in your searches
--   reports           a report about a fighter or what they wrote; kept for review
--   regulars          your short list of people you fight often
--   profiles          avatar_style (pick your face), email_opt_in, locale
--   apply_fight_stats keeps partial bruise healing (audit UC-11)

create table public.rate_limits (
  key     text not null,
  bucket  timestamptz not null,
  count   integer not null default 0,
  primary key (key, bucket)
);
alter table public.rate_limits enable row level security; -- no policies: server only

-- True if this hit is within the limit. Fixed windows; old buckets are swept as it goes.
create or replace function public.hit_limit(p_key text, p_window_seconds integer, p_max integer)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_bucket timestamptz := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);
  v_count integer;
begin
  insert into rate_limits (key, bucket, count) values (p_key, v_bucket, 1)
  on conflict (key, bucket) do update set count = rate_limits.count + 1
  returning count into v_count;
  if random() < 0.01 then
    delete from rate_limits where bucket < now() - interval '2 days';
  end if;
  return v_count <= p_max;
end;
$$;
revoke execute on function public.hit_limit(text, integer, integer) from public;

create table public.blocks (
  blocker_id uuid not null references public.profiles (id) on delete cascade,
  blocked_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);
alter table public.blocks enable row level security;
create policy "you see who you blocked" on public.blocks for select to authenticated using (blocker_id = auth.uid());

create table public.reports (
  id          uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.profiles (id) on delete cascade,
  subject_id  uuid not null references public.profiles (id) on delete cascade,
  kind        text not null check (kind in ('vow', 'name', 'chapter', 'message', 'cheating', 'other')),
  detail      text check (char_length(detail) <= 500),
  status      text not null default 'open' check (status in ('open', 'reviewed', 'dismissed')),
  created_at  timestamptz not null default now()
);
create index reports_open on public.reports (status, created_at);
alter table public.reports enable row level security;
create policy "you see your own reports" on public.reports for select to authenticated using (reporter_id = auth.uid());

create table public.regulars (
  user_id    uuid not null references public.profiles (id) on delete cascade,
  fighter_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, fighter_id),
  check (user_id <> fighter_id)
);
alter table public.regulars enable row level security;
create policy "your regulars are yours" on public.regulars for select to authenticated using (user_id = auth.uid());

alter table public.profiles
  add column avatar_style smallint not null default 0 check (avatar_style between 0 and 11),
  add column email_opt_in boolean not null default false,
  add column locale text not null default 'en' check (locale in ('en', 'fr', 'ar'));

-- Challenges that nobody answered close after a while (see expireChallenges). Mark why.
alter table public.fights drop constraint fights_end_reason_check;
alter table public.fights add constraint fights_end_reason_check
  check (end_reason in ('knockout', 'decision', 'double_knockout', 'forfeit', 'towel', 'expired'));

-- UC-11: a fight used to reset the healing clock, throwing away hours of
-- progress towards the next bruise. Now only whole healed bruises are taken
-- off the clock; the part-way progress carries over.
create or replace function public.apply_fight_stats(
  p_user_id uuid,
  p_respect_delta integer,
  p_win integer,
  p_loss integer,
  p_draw integer,
  p_bruises_gained integer
) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_bruises integer;
  v_at timestamptz;
  v_healed integer;
  v_left integer;
begin
  select bruises, bruises_at into v_bruises, v_at from profiles where id = p_user_id for update;
  v_healed := least(v_bruises, floor(extract(epoch from (now() - v_at)) / 3600 / 8)::int);
  v_left := v_bruises - v_healed;

  update profiles set
    respect  = respect + p_respect_delta,
    wins     = wins + p_win,
    losses   = losses + p_loss,
    draws    = draws + p_draw,
    bruises  = least(10, v_left + p_bruises_gained),
    -- Still healing: keep the progress. Fully healed before this fight: the clock starts now.
    bruises_at = case when v_left > 0 then v_at + make_interval(hours => 8 * v_healed) else now() end
  where id = p_user_id;
end;
$$;
revoke all on function public.apply_fight_stats(uuid, integer, integer, integer, integer, integer) from public;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    revoke execute on function public.hit_limit(text, integer, integer) from anon, authenticated;
    revoke execute on function public.apply_fight_stats(uuid, integer, integer, integer, integer, integer) from anon, authenticated;
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.hit_limit(text, integer, integer) to service_role;
    grant execute on function public.apply_fight_stats(uuid, integer, integer, integer, integer, integer) to service_role;
  end if;
end $$;
