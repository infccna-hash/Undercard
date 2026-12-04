-- The racks: one unique piece per house fighter per tier, earned once.
--
-- 8 fighters x 3 tiers = 24 pieces in the world. The first fighter to take a
-- tier owns it for good: it never re-drops and never duplicates, so the piece
-- is a record of who got there first rather than a reward anybody can farm.
--
-- Nothing here is random and nothing is bought sight-unseen: a piece is either
-- won at a named tier or sold at a named price. No loot boxes, no rolls.

create table if not exists public.items (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  fighter_handle text not null,
  tier smallint not null check (tier between 1 and 3),
  name text not null,
  blurb text not null,
  -- one piece per rack: a fighter cannot hold two "tier 2" pieces
  unique (fighter_handle, tier),
  owner_id uuid references public.profiles(id) on delete set null,
  fight_id uuid references public.fights(id) on delete set null,
  earned_at timestamptz,
  -- what the club asks for it while nobody has taken it; 0 = not for sale
  price_cents integer not null default 0
);

create index if not exists items_owner_idx on public.items (owner_id);

-- Claiming is a race by nature: two fighters can finish the same tier at the
-- same time. The guard lives inside the write itself — the update only matches
-- while the piece is unowned, so the loser of the race gets null instead of
-- overwriting the winner.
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
  returning slug into v_slug;
  return v_slug; -- null means somebody else got there first
end $$;

revoke all on function public.claim_item(text, int, uuid, uuid) from public;
grant execute on function public.claim_item(text, int, uuid, uuid) to service_role;

-- Everyone can see who holds what. Only the club writes.
alter table public.items enable row level security;
drop policy if exists items_read on public.items;
create policy items_read on public.items for select using (true);

insert into public.items (slug, fighter_handle, tier, name, blurb, price_cents) values
  ('coin-flip-wraps',      'coin_flip',  1, 'Coin Flip''s hand wraps',   'Worn grey, the left one frayed where he tapes it twice.', 0),
  ('coin-flip-guard',      'coin_flip',  2, 'Coin Flip''s mouthguard',   'Clear, chewed flat on the right side. He never noticed.', 0),
  ('coin-flip-note',       'coin_flip',  3, 'The coin',                  'The actual coin he flips at the start. Bent, unspendable.', 0),
  ('wall-tape',            'the_wall',   1, 'The Wall''s wrist tape',    'Three metres of it, still holding the shape of his hands.', 0),
  ('wall-plate',           'the_wall',   2, 'The Wall''s shin guard',    'Scored down the front by every kick he ever blocked.', 0),
  ('wall-photo',           'the_wall',   3, 'The Wall, undefeated',      'A photo from the year nobody could put him down.', 0),
  ('haymaker-glove',       'haymaker',   1, 'Haymaker''s right glove',   'Split across the knuckles. He kept wearing it anyway.', 0),
  ('haymaker-tooth',       'haymaker',   2, 'Haymaker''s tooth',         'He spat it out mid-round and finished the fight. Set in resin.', 0),
  ('haymaker-signed',      'haymaker',   3, 'Signed glove, fight night', 'Inked on the palm, in his bad handwriting.', 0),
  ('liar-deck',            'the_liar',   1, 'The Liar''s deck',          'Fifty-one cards. He says the missing one was the ace.', 0),
  ('liar-ledger',          'the_liar',   2, 'The Liar''s ledger',        'Sums that never add up, in a hand that never shakes.', 0),
  ('liar-ring',            'the_liar',   3, 'The Liar''s ring',          'Worn smooth. He swears it is not a wedding ring.', 0),
  ('clinch-towel',         'clinch_king',1, 'Clinch King''s towel',      'Blood, chalk, and one clean corner still folded.', 0),
  ('clinch-belt',          'clinch_king',2, 'Clinch King''s belt',        'Cheap leather, expensive buckle. It has been repaired twice.', 0),
  ('clinch-ledger',        'clinch_king',3, 'The clinch book',            'Every grip he ever taught, in one spiral notebook.', 0),
  ('mirror-shard',         'mirror_man', 1, 'A shard of the mirror',      'He broke it himself. He keeps the pieces.', 0),
  ('mirror-tape',          'mirror_man', 2, 'Mirror Man''s fight tape',   'Your own style, played back at you, on VHS.', 0),
  ('mirror-full',          'mirror_man', 3, 'The whole mirror',           'Reassembled. It still shows you losing.', 0),
  ('counter-pad',          'counterpunch',1,'Counterpunch''s pad',        'The one his coach held. It caught more than hands.', 0),
  ('counter-notebook',     'counterpunch',2,'The counter notebook',       'Each page: what they threw, what he did back. No names.', 0),
  ('counter-scar',         'counterpunch',3,'The scar cast',              'A plaster cast from the night he stopped blocking.', 0),
  ('timer-watch',          'old_timer',  1, 'The Old Timer''s watch',     'Stopped at 11:40. He says that was the best round of his life.', 0),
  ('timer-gloves',         'old_timer',  2, 'The Old Timer''s gloves',    'Twenty years old, no padding left, still in the bag.', 0),
  ('timer-letter',         'old_timer',  3, 'The letter he never sent',   'Unopened. The Old Timer will not say to whom.', 0)
on conflict (slug) do nothing;
