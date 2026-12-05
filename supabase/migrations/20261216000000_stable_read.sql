-- Undercard: stable rosters are for players, not the whole internet.
--
-- 20261215000000_stable.sql made stable_fighters readable with
-- `using (true)` and no role, which with Supabase's default grants includes
-- anon: anyone without an account could read every roster. Seeing the other
-- side's fighters stays part of the game (scouting, like intel files), so
-- signed-in players keep it, the same as profiles
-- ("profiles are visible to fighters", for select to authenticated).

drop policy if exists stable_fighters_read on public.stable_fighters;
create policy stable_fighters_read on public.stable_fighters for select to authenticated using (true);

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke select on public.stable_fighters from anon;
  end if;
end $$;

-- Proof, not intent: raise if anon can still read the table.
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon')
     and has_table_privilege('anon', 'public.stable_fighters', 'select') then
    raise exception 'anon can still select stable_fighters: apply this migration as the table''s owner';
  end if;
end $$;
