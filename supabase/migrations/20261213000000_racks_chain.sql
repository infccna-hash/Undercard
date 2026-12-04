-- Undercard: getting ready to put the racks on Kaspa (Igra).
--
--   items.token_id          the piece's id in the UndercardRacks contract, 1..24,
--                           set once here and never reassigned
--   profiles.wallet_address the fighter's linked Igra address, lowercase, one
--                           address per fighter and one fighter per address
--   link_nonces             one-use, ten-minute nonces for the sign-in-with-
--                           Ethereum (EIP-4361) message that links a wallet
--   link_wallet()           consumes a nonce and stores the address in one
--                           statement each, inside one transaction
--
-- The signature itself is checked in TypeScript (viem) before link_wallet is
-- called; the database makes sure a nonce works once, for the fighter it was
-- issued to, before it expires, and that an address can't be linked twice.

-- Token ids, in the order the pieces were seeded. Fixed forever: the contract
-- mints by id, so changing this mapping would point a token at another piece.
alter table public.items add column if not exists token_id smallint;
update public.items i set token_id = m.id
  from (values
    ('coin-flip-wraps', 1), ('coin-flip-guard', 2), ('coin-flip-note', 3),
    ('wall-tape', 4), ('wall-plate', 5), ('wall-photo', 6),
    ('haymaker-glove', 7), ('haymaker-tooth', 8), ('haymaker-signed', 9),
    ('liar-deck', 10), ('liar-ledger', 11), ('liar-ring', 12),
    ('clinch-towel', 13), ('clinch-belt', 14), ('clinch-ledger', 15),
    ('mirror-shard', 16), ('mirror-tape', 17), ('mirror-full', 18),
    ('counter-pad', 19), ('counter-notebook', 20), ('counter-scar', 21),
    ('timer-watch', 22), ('timer-gloves', 23), ('timer-letter', 24)
  ) as m(slug, id)
 where i.slug = m.slug and i.token_id is null;
do $$
begin
  if exists (select 1 from public.items where token_id is null) then
    raise exception 'an item has no token_id: the seed and this mapping disagree';
  end if;
end $$;
alter table public.items alter column token_id set not null;
alter table public.items drop constraint if exists items_token_id_range;
alter table public.items add constraint items_token_id_range check (token_id between 1 and 24);
create unique index if not exists items_token_id_key on public.items (token_id);

-- A token id never moves to another piece.
create or replace function public.items_token_id_fixed()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.token_id is distinct from old.token_id then
    raise exception 'items.token_id is fixed: % stays %', old.slug, old.token_id;
  end if;
  return new;
end $$;
drop trigger if exists items_token_id_fixed on public.items;
create trigger items_token_id_fixed before update of token_id on public.items
  for each row execute function public.items_token_id_fixed();

-- The linked wallet. Stored lowercase so 0xAbC... and 0xabc... are one address;
-- the checksummed form is for display only.
alter table public.profiles add column if not exists wallet_address text;
alter table public.profiles add column if not exists wallet_linked_at timestamptz;
alter table public.profiles drop constraint if exists profiles_wallet_address_format;
alter table public.profiles add constraint profiles_wallet_address_format
  check (wallet_address is null or wallet_address ~ '^0x[0-9a-f]{40}$');
create unique index if not exists profiles_wallet_address_key on public.profiles (wallet_address)
  where wallet_address is not null;

create table if not exists public.link_nonces (
  nonce text primary key check (nonce ~ '^[A-Za-z0-9]{8,}$'),
  user_id uuid not null references public.profiles (id) on delete cascade,
  address text not null check (address ~ '^0x[0-9a-f]{40}$'),
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists link_nonces_expires_idx on public.link_nonces (expires_at);
create index if not exists link_nonces_user_idx on public.link_nonces (user_id);
alter table public.link_nonces enable row level security;
-- No policies: only the service role reads or writes nonces.

-- Link a wallet after its signature has been checked. Returns
--   'linked'   the address is now this fighter's
--   'nonce'    no live nonce for this fighter and address (used, expired, someone else's)
--   'taken'    another fighter already linked this address
-- The nonce is consumed in every case where it existed, so a signature can't be
-- tried twice.
create or replace function public.link_wallet(p_user uuid, p_nonce text, p_address text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_address text := lower(p_address);
  v_found integer;
begin
  delete from link_nonces
   where nonce = p_nonce and user_id = p_user and address = v_address and expires_at > now();
  get diagnostics v_found = row_count;
  if v_found = 0 then
    return 'nonce';
  end if;

  if exists (select 1 from profiles where wallet_address = v_address and id <> p_user) then
    return 'taken';
  end if;

  begin
    update profiles set wallet_address = v_address, wallet_linked_at = now() where id = p_user;
  exception when unique_violation then
    return 'taken'; -- lost a race with another fighter linking the same address
  end;

  delete from link_nonces where expires_at < now() - interval '1 day';
  return 'linked';
end $$;

revoke execute on function public.link_wallet(uuid, text, text) from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    revoke execute on function public.link_wallet(uuid, text, text) from anon, authenticated;
    revoke all on public.link_nonces from anon, authenticated;
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.link_wallet(uuid, text, text) to service_role;
    grant select, insert, delete on public.link_nonces to service_role;
  end if;
end $$;

-- Proof, not intent (see 20261212): raise if a signed-in role can link a wallet.
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'authenticated') and (
       has_function_privilege('authenticated', 'public.link_wallet(uuid,text,text)', 'execute')
    or has_function_privilege('anon', 'public.link_wallet(uuid,text,text)', 'execute')) then
    raise exception 'link_wallet is executable by anon or authenticated: apply this migration as the function''s owner';
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role')
     and not has_function_privilege('service_role', 'public.link_wallet(uuid,text,text)', 'execute') then
    raise exception 'service_role cannot execute link_wallet';
  end if;
end $$;
