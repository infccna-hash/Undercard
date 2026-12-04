-- Rack pieces, part 4: a database identity for the minter.
--
-- The minter is a separate OS user that holds the only copy of the mint key, so
-- it needs a database identity of its own — one that cannot do anything except
-- read the pieces waiting to be minted and record the tx that minted one. The
-- queue is not a new table: the truth is already in items and profiles, and a
-- second row to trust would be a second thing to verify.
--
-- roles:
--   racks_minter  LOGIN, no attributes, one view and one function. The password
--                 is set on the box (see ~undercard-minter/db.env), never here.
--
-- Runs as supabase_admin, the owner of items, so the security definer function
-- actually has the privilege it needs.

-- 1. the two columns the minter writes -----------------------------------------
alter table public.items add column if not exists mint_tx text;
alter table public.items add column if not exists minted_to text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'items_mint_tx_shape') then
    alter table public.items add constraint items_mint_tx_shape
      check (mint_tx is null or mint_tx ~ '^0x[0-9a-f]{64}$');
  end if;
  if not exists (select 1 from pg_constraint where conname = 'items_minted_to_shape') then
    alter table public.items add constraint items_minted_to_shape
      check (minted_to is null or minted_to ~ '^0x[0-9a-f]{40}$');
  end if;
  -- a piece is minted to an owner and to nobody else
  if not exists (select 1 from pg_constraint where conname = 'items_minted_needs_owner') then
    alter table public.items add constraint items_minted_needs_owner
      check (mint_tx is null or owner_id is not null);
  end if;
end $$;

-- the queue view reads un-minted, earned pieces, so this is the index it wants
create index if not exists items_racks_to_mint_idx
  on public.items (token_id)
  where earned_at is not null and mint_tx is null;

-- 2. the role ------------------------------------------------------------------
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'racks_minter') then
    create role racks_minter login;
  end if;
end $$;

alter role racks_minter nosuperuser nocreatedb nocreaterole noreplication nobypassrls inherit;

-- 3. the one thing it can read -------------------------------------------------
create or replace view public.racks_to_mint as
  select i.token_id, i.slug, p.wallet_address
  from public.items i
  join public.profiles p on p.id = i.owner_id
  where i.earned_at is not null
    and p.wallet_address is not null
    and i.mint_tx is null
  order by i.token_id;

revoke all on public.racks_to_mint from public, anon, authenticated, service_role;
grant select on public.racks_to_mint to racks_minter;

-- 4. the one thing it can write ------------------------------------------------
-- It records a tx into an empty slot. It cannot change an owner, cannot pick a
-- different wallet, cannot overwrite a tx that is already there, and cannot
-- touch any other table.
create or replace function public.record_mint(p_token_id smallint, p_tx text, p_to text)
returns boolean
language sql
security definer
set search_path = public
as $$
  update items
     set mint_tx = p_tx,
         minted_to = lower(p_to)
   where token_id = p_token_id
     and mint_tx is null
  returning true
$$;

revoke execute on function public.record_mint(smallint, text, text) from public, anon, authenticated, service_role;
grant execute on function public.record_mint(smallint, text, text) to racks_minter;

-- 5. verification: the migration fails if the minter is wider than this ---------
do $$
declare
  wider text;
  vdef text;
  fn pg_catalog.pg_proc%rowtype;
begin
  -- 5.1 no table, view or sequence in public is reachable, except the one view
  select string_agg(c.relname || ' [' || string_agg_grant || ']', ', ')
    into wider
  from (
    select c.relname,
           concat_ws(',',
             case when has_table_privilege('racks_minter', c.oid, 'SELECT') then 'select' end,
             case when has_table_privilege('racks_minter', c.oid, 'INSERT') then 'insert' end,
             case when has_table_privilege('racks_minter', c.oid, 'UPDATE') then 'update' end,
             case when has_table_privilege('racks_minter', c.oid, 'DELETE') then 'delete' end,
             case when has_table_privilege('racks_minter', c.oid, 'TRUNCATE') then 'truncate' end,
             case when has_table_privilege('racks_minter', c.oid, 'REFERENCES') then 'references' end,
             case when has_table_privilege('racks_minter', c.oid, 'TRIGGER') then 'trigger' end) as string_agg_grant,
           c.oid
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relkind in ('r', 'v', 'm', 'p', 'f')
      and c.relname <> 'racks_to_mint'
  ) c
  where string_agg_grant <> '';
  if wider is not null then
    raise exception 'racks_minter can reach % outside racks_to_mint', wider;
  end if;

  -- 5.1b same for sequences: a minter has no business touching one
  select string_agg(c.relname, ', ') into wider
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind = 'S'
    and (has_sequence_privilege('racks_minter', c.oid, 'USAGE')
      or has_sequence_privilege('racks_minter', c.oid, 'SELECT')
      or has_sequence_privilege('racks_minter', c.oid, 'UPDATE'));
  if wider is not null then
    raise exception 'racks_minter can reach sequence(s) %', wider;
  end if;

  -- 5.2 the view itself is read-only for the minter
  if exists (
    select 1 from (
      select has_table_privilege('racks_minter', 'public.racks_to_mint', 'SELECT') as can_read,
             has_table_privilege('racks_minter', 'public.racks_to_mint', 'INSERT') as can_insert,
             has_table_privilege('racks_minter', 'public.racks_to_mint', 'UPDATE') as can_update,
             has_table_privilege('racks_minter', 'public.racks_to_mint', 'DELETE') as can_delete
    ) v
    where not can_read or can_insert or can_update or can_delete
  ) then
    raise exception 'racks_minter''s rights on racks_to_mint are not exactly select';
  end if;

  -- 5.3 the API roles cannot see the queue, and cannot call the writer
  if has_table_privilege('anon', 'public.racks_to_mint', 'SELECT')
     or has_table_privilege('authenticated', 'public.racks_to_mint', 'SELECT') then
    raise exception 'racks_to_mint is readable by an API role';
  end if;
  if has_function_privilege('anon', 'public.record_mint(smallint,text,text)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.record_mint(smallint,text,text)', 'EXECUTE')
     or has_function_privilege('service_role', 'public.record_mint(smallint,text,text)', 'EXECUTE') then
    raise exception 'record_mint is callable by an API role or by service_role';
  end if;

  -- 5.4 the role carries no admin attributes and cannot build anything
  if exists (
    select 1 from pg_roles
    where rolname = 'racks_minter'
      and (rolsuper or rolcreaterole or rolcreatedb or rolbypassrls or rolreplication)
  ) then
    raise exception 'racks_minter carries admin attributes';
  end if;
  if has_schema_privilege('racks_minter', 'public', 'CREATE') then
    raise exception 'racks_minter can create objects in public';
  end if;

  -- 5.5 the writer is a definer function with a pinned search_path
  select * into fn from pg_proc where oid = 'public.record_mint(smallint,text,text)'::regprocedure;
  if fn.prosecdef is not true then
    raise exception 'record_mint is not security definer';
  end if;
  if not ('search_path=public' = any (fn.proconfig)) then
    raise exception 'record_mint does not pin search_path';
  end if;

  -- 5.6 the queue really filters un-minted pieces
  vdef := upper(pg_get_viewdef('public.racks_to_mint'::regclass));
  if position('MINT_TX IS NULL' in vdef) = 0 then
    raise exception 'racks_to_mint does not filter on mint_tx is null';
  end if;
  if position('WALLET_ADDRESS IS NOT NULL' in vdef) = 0 then
    raise exception 'racks_to_mint does not filter on a linked wallet';
  end if;
  if position('EARNED_AT IS NOT NULL' in vdef) = 0 then
    raise exception 'racks_to_mint does not filter on earned_at';
  end if;
end $$;
