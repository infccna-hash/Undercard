-- Undercard: the stable. A player runs up to five fighters; bruises belong to
-- the fighter who took them, so a beaten fighter rests and another steps in.
--
-- How it fits the existing game without touching every screen:
--   profiles.bruises, bruises_at, avatar_style and style stay, and always hold
--   the ACTIVE fighter's values. Every rule and screen that reads them (health,
--   cards, grudges, the HUD) keeps working unchanged.
--   stable_fighters holds every fighter. The active fighter's row is written
--   back from the profile when the player switches away from it.
--   switch_fighter() swaps the two, and refuses while the player has any open
--   fight: a result that lands after a switch would bruise the wrong fighter.
--
--   fights.a_fighter_id / b_fighter_id record who fought, for each fighter's
--   record.

create table if not exists public.stable_fighters (
  id           uuid primary key default gen_random_uuid(),
  owner_id     uuid not null references public.profiles (id) on delete cascade,
  name         text not null check (char_length(btrim(name)) between 2 and 24),
  avatar_style smallint not null default 0 check (avatar_style between 0 and 11),
  style        text check (style in ('outfighter', 'wrestler', 'counterpuncher', 'brawler')),
  bruises      integer not null default 0 check (bruises between 0 and 10),
  bruises_at   timestamptz not null default now(),
  created_at   timestamptz not null default now(),
  retired_at   timestamptz
);
create index if not exists stable_fighters_owner_idx on public.stable_fighters (owner_id) where retired_at is null;

alter table public.profiles add column if not exists active_fighter_id uuid references public.stable_fighters (id) on delete set null;
alter table public.fights add column if not exists a_fighter_id uuid references public.stable_fighters (id) on delete set null;
alter table public.fights add column if not exists b_fighter_id uuid references public.stable_fighters (id) on delete set null;

alter table public.stable_fighters enable row level security;
drop policy if exists stable_fighters_read on public.stable_fighters;
create policy stable_fighters_read on public.stable_fighters for select using (true);
-- No write policies: fighters are created and switched by the functions below only.

-- Every existing player's current fighter becomes stable fighter #1, with their
-- bruises and healing clock exactly as they are.
insert into public.stable_fighters (owner_id, name, avatar_style, style, bruises, bruises_at)
select p.id,
       case when char_length(btrim(coalesce(p.display_name, ''))) >= 2 then left(btrim(p.display_name), 24) else p.handle end,
       p.avatar_style, p.style, p.bruises, p.bruises_at
  from public.profiles p
 where not p.is_house and p.active_fighter_id is null;
update public.profiles p set active_fighter_id = f.id
  from public.stable_fighters f
 where f.owner_id = p.id and p.active_fighter_id is null and not p.is_house;

-- A fighter belongs to its owner, always.
create or replace function public.stable_owner_fixed()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.owner_id is distinct from old.owner_id then
    raise exception 'stable_fighters.owner_id is fixed';
  end if;
  return new;
end $$;
drop trigger if exists stable_owner_fixed on public.stable_fighters;
create trigger stable_owner_fixed before update of owner_id on public.stable_fighters
  for each row execute function public.stable_owner_fixed();

-- Sign a fighter. p_max is the player's slot count (decided in TypeScript from
-- what they've earned); the profile row lock makes two signings at once count
-- against the same cap. The first fighter becomes active.
create or replace function public.sign_fighter(p_user uuid, p_name text, p_face smallint, p_style text, p_max integer)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  v_count integer;
  v_id uuid;
  v_active uuid;
begin
  select active_fighter_id into v_active from profiles where id = p_user and not is_house for update;
  if not found then
    return null;
  end if;
  select count(*) into v_count from stable_fighters where owner_id = p_user and retired_at is null;
  if v_count >= least(p_max, 5) then
    return null;
  end if;
  if v_active is null then
    -- The player's first fighter is the one they already have: same bruises,
    -- same healing clock. Signing must never be a free heal.
    insert into stable_fighters (owner_id, name, avatar_style, style, bruises, bruises_at)
    select p_user, btrim(p_name), p_face, p_style, bruises, bruises_at from profiles where id = p_user
    returning id into v_id;
    update profiles set active_fighter_id = v_id, avatar_style = p_face, style = p_style where id = p_user;
  else
    insert into stable_fighters (owner_id, name, avatar_style, style)
    values (p_user, btrim(p_name), p_face, p_style)
    returning id into v_id;
  end if;
  return v_id;
end $$;

-- Send another fighter in. Returns
--   'switched'  done
--   'same'      already active
--   'busy'      the player has an open fight (pending or active)
--   'missing'   not this player's fighter, or retired
create or replace function public.switch_fighter(p_user uuid, p_fighter uuid)
returns text
language plpgsql security definer set search_path = public
as $$
declare
  p profiles%rowtype;
  f stable_fighters%rowtype;
begin
  select * into p from profiles where id = p_user and not is_house for update;
  if not found then
    return 'missing';
  end if;
  select * into f from stable_fighters where id = p_fighter and owner_id = p_user and retired_at is null for update;
  if not found then
    return 'missing';
  end if;
  if p.active_fighter_id = f.id then
    return 'same';
  end if;
  if exists (select 1 from fights
              where (challenger_id = p_user or opponent_id = p_user)
                and status in ('pending', 'active')) then
    return 'busy';
  end if;

  -- write the outgoing fighter back, exactly as the profile holds it
  update stable_fighters
     set bruises = p.bruises, bruises_at = p.bruises_at, avatar_style = p.avatar_style, style = p.style
   where id = p.active_fighter_id;
  -- and bring the new one in
  update profiles
     set active_fighter_id = f.id, bruises = f.bruises, bruises_at = f.bruises_at,
         avatar_style = f.avatar_style, style = f.style
   where id = p_user;
  return 'switched';
end $$;

revoke execute on function public.sign_fighter(uuid, text, smallint, text, integer) from public;
revoke execute on function public.switch_fighter(uuid, uuid) from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    revoke execute on function public.sign_fighter(uuid, text, smallint, text, integer) from anon, authenticated;
    revoke execute on function public.switch_fighter(uuid, uuid) from anon, authenticated;
    revoke insert, update, delete on public.stable_fighters from anon, authenticated;
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.sign_fighter(uuid, text, smallint, text, integer) to service_role;
    grant execute on function public.switch_fighter(uuid, uuid) to service_role;
    grant select, insert, update on public.stable_fighters to service_role;
  end if;
end $$;

-- Proof, not intent (20261212): raise if a signed-in role can reach either function.
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'authenticated') and (
       has_function_privilege('authenticated', 'public.switch_fighter(uuid,uuid)', 'execute')
    or has_function_privilege('anon', 'public.switch_fighter(uuid,uuid)', 'execute')
    or has_function_privilege('authenticated', 'public.sign_fighter(uuid,text,smallint,text,integer)', 'execute')
    or has_function_privilege('anon', 'public.sign_fighter(uuid,text,smallint,text,integer)', 'execute')) then
    raise exception 'stable functions are executable by anon or authenticated: apply this migration as the functions'' owner';
  end if;
end $$;
