-- Fixes to 20261211000000_rack_claim.sql, which had already been applied.
--
-- Editing an applied migration is how a database and its history drift apart,
-- so that file is left exactly as it shipped and these corrections land here.

-- 1. The revoke in 20261211 only works for the role that owns claim_item. On the
--    live database it was created by supabase_admin, so revoking from anon and
--    authenticated as postgres printed "no privileges could be revoked" and
--    changed nothing while the migration exited 0 — any signed-in fighter could
--    still call rpc/claim_item with any owner and take all 24 pieces.
--    Converge the owner first, then revoke, then prove it at the bottom.
do $$
declare v_owner text;
begin
  select pg_get_userbyid(p.proowner) into v_owner
    from pg_proc p
   where p.oid = 'public.claim_item(text,int,uuid,uuid)'::regprocedure;
  if v_owner is not null and v_owner <> current_user then
    execute format('alter function public.claim_item(text,int,uuid,uuid) owner to %I', current_user);
  end if;
exception when insufficient_privilege then
  raise exception 'claim_item is owned by %, so % cannot take its grants back. Apply this migration as % (supabase_admin).',
    v_owner, current_user, v_owner;
end $$;

revoke execute on function public.claim_item(text, int, uuid, uuid) from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    revoke execute on function public.claim_item(text, int, uuid, uuid) from anon, authenticated;
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.claim_item(text, int, uuid, uuid) to service_role;
  end if;
end $$;

-- 2. A piece leaves the pool exactly once. `owner_id ... on delete set null`
--    hands the row back with owner_id null when a profile is deleted, so
--    owner_id alone is not enough to make a piece winnable. earned_at is the
--    second lock: once a piece has been earned it is never claimable again,
--    whoever it was taken from.
create or replace function public.claim_item(p_handle text, p_tier int, p_owner uuid, p_fight uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_slug text;
begin
  update public.items
     set owner_id = p_owner,
         fight_id = p_fight,
         earned_at = now()
   where fighter_handle = lower(p_handle)
     and tier = p_tier
     and owner_id is null
     and earned_at is null
  returning slug into v_slug;
  return v_slug; -- null means somebody else got there first
end $$;

revoke execute on function public.claim_item(text, int, uuid, uuid) from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    revoke execute on function public.claim_item(text, int, uuid, uuid) from anon, authenticated;
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.claim_item(text, int, uuid, uuid) to service_role;
  end if;
end $$;

-- 3. Proof, not intent. A revoke that cannot run prints a warning and the
--    migration still exits 0 — that is exactly how the hole survived a green
--    run, and PGlite can never catch it because there the runner owns
--    everything. These checks raise, so the wrong role stops the migration.
do $$
begin
  if has_function_privilege('authenticated', 'public.claim_item(text,int,uuid,uuid)', 'execute')
     or has_function_privilege('anon', 'public.claim_item(text,int,uuid,uuid)', 'execute')
     or has_function_privilege('authenticated', 'public.settle_turn(jsonb)', 'execute')
     or has_function_privilege('anon', 'public.settle_turn(jsonb)', 'execute') then
    raise exception 'claim_item/settle_turn are still executable by anon or authenticated';
  end if;
  if not has_function_privilege('service_role', 'public.claim_item(text,int,uuid,uuid)', 'execute')
     or not has_function_privilege('service_role', 'public.settle_turn(jsonb)', 'execute') then
    raise exception 'service_role lost execute on claim_item/settle_turn — the game could not settle a fight';
  end if;
end $$;
