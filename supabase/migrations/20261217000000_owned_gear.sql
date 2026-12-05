-- Undercard: gear a player owns (weapons and dirty tricks).
--
-- Gear is not a skill: it can't be taught, it has no cooldown and no teacher,
-- and revoking a piece must never touch the player's skills. So it gets its own
-- table instead of new values in fighter_skills.
--
-- Gear takes one of the two existing loadout slots: it is equipped by putting
-- its key ('knife', 'stick', 'sand_pocket') in profiles.equipped_skills, so the
-- existing check (cardinality(equipped_skills) <= 2) still caps the loadout at
-- two. No new slot, no change to fights, settle_turn, claims or expected_round.
--
-- Rules this migration enforces in the database, not only in app code:
--   1. Nobody but the server writes owned_gear (no write policies; writes
--      revoked from anon and authenticated by name).
--   2. Players see only their own gear; anon sees nothing.
--   3. A player's profile can't carry gear they don't own (trigger on
--      profiles). House fighters are exempt: their loadouts are seeded.
--   4. Revoking a piece takes it off the player's loadout in the same
--      statement, so rule 3 can never be left broken by a delete.
--
-- Apply as the owner of public.profiles (supabase_admin), with ON_ERROR_STOP=1.

create table public.owned_gear (
  user_id     uuid not null references public.profiles (id) on delete cascade,
  gear        text not null check (gear in ('knife', 'stick', 'sand_pocket')),
  source      text not null check (source in ('house', 'admin')),
  acquired_at timestamptz not null default now(),
  primary key (user_id, gear)
);

alter table public.owned_gear enable row level security;

create policy owned_gear_read_own on public.owned_gear
  for select to authenticated using (user_id = (select auth.uid()));

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on public.owned_gear from anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    revoke insert, update, delete, truncate, references, trigger on public.owned_gear from authenticated;
  end if;
end $$;

-- Rule 3: equipped gear must be owned.
create or replace function public.equipped_gear_is_owned()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  missing text;
begin
  if new.is_house then
    return new;
  end if;
  select g into missing
    from unnest(new.equipped_skills) as g
   where g in ('knife', 'stick', 'sand_pocket')
     and not exists (select 1 from public.owned_gear o where o.user_id = new.id and o.gear = g)
   limit 1;
  if missing is not null then
    raise exception 'gear % is not owned by %', missing, new.id using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create trigger profiles_equipped_gear_owned
  before insert or update of equipped_skills, is_house on public.profiles
  for each row execute function public.equipped_gear_is_owned();

-- Rule 4: losing a piece unequips it, and only it.
create or replace function public.unequip_revoked_gear()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.profiles
     set equipped_skills = array_remove(equipped_skills, old.gear)
   where id = old.user_id
     and not is_house
     and old.gear = any (equipped_skills);
  return old;
end;
$$;

create trigger owned_gear_unequip_on_delete
  after delete on public.owned_gear
  for each row execute function public.unequip_revoked_gear();

-- Trigger functions are not meant to be called; keep them off the API.
revoke execute on function public.equipped_gear_is_owned() from public;
revoke execute on function public.unequip_revoked_gear() from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke execute on function public.equipped_gear_is_owned() from anon;
    revoke execute on function public.unequip_revoked_gear() from anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    revoke execute on function public.equipped_gear_is_owned() from authenticated;
    revoke execute on function public.unequip_revoked_gear() from authenticated;
  end if;
end $$;

-- Proof, not intent.
do $$
declare
  r text;
  p text;
  pid uuid;
  blocked boolean := false;
begin
  -- 1 + 2: privileges.
  foreach r in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      foreach p in array array['insert', 'update', 'delete', 'truncate'] loop
        if has_table_privilege(r, 'public.owned_gear', p) then
          raise exception '% can still % owned_gear: apply this migration as the table''s owner', r, p;
        end if;
      end loop;
      if has_function_privilege(r, 'public.equipped_gear_is_owned()', 'execute')
         or has_function_privilege(r, 'public.unequip_revoked_gear()', 'execute') then
        raise exception '% can still execute the gear trigger functions', r;
      end if;
    end if;
  end loop;
  if exists (select 1 from pg_roles where rolname = 'anon')
     and has_table_privilege('anon', 'public.owned_gear', 'select') then
    raise exception 'anon can still select owned_gear';
  end if;

  -- 3: equipping gear nobody owns must fail. The table is brand new, so no one
  -- owns anything yet; if the update goes through, this block raises and the
  -- whole migration (and the update) rolls back.
  select id into pid from public.profiles where not is_house limit 1;
  if pid is not null then
    begin
      update public.profiles set equipped_skills = array['knife'] where id = pid;
    exception when check_violation then
      blocked := true;
    end;
    if not blocked then
      raise exception 'a player could equip a knife they do not own';
    end if;
  end if;
end $$;
