# THE BASEMENT — RACKS (24 unique pieces)

Brief for Claude. Written 2026-12-04. Owner: Yassine.

## Repo / runtime

- Live app directory: `/home/yassine/undercard-work/release` (Next.js App Router, TypeScript)
- Runs as systemd user unit `undercard.service` on `0.0.0.0:3100`
- Database: self-hosted Supabase in docker. DB container name `supabase-db`, psql as `postgres`.
  `docker exec supabase-db psql -U postgres -tAc "<sql>"`
- Migrations: `supabase/migrations/*.sql`, timestamp-named, applied in order.
- UI is light by default. Do not introduce dark mode.
- All new UI strings go through `src/lib/i18n/dict.ts` in **en / fr / ar**. No hardcoded English in JSX.

## The idea, in one paragraph

The Gym is now **The Basement**. Every house fighter hangs one piece of gear in his corner — a rack. There are exactly **24 pieces in the world**: 8 house fighters x 3 tiers (1 = worn, 2 = clean, 3 = signed). Beat a house fighter at a given tier and you take his piece at that tier — **once, forever**. The first fighter to take a tier owns it permanently: it never re-drops, never duplicates, and the owner's name is effectively written on it. Pieces are things, not currency, and nothing about them is random: you can see exactly what you will get before you fight.

## What is ALREADY DONE (do not redo)

1. **Rename**: `nav.gym` is `Basement` / `Le Sous-sol` / `القبو` in `src/lib/i18n/dict.ts`; page metadata on `/gym` is "The Basement". Route stays `/gym`.
2. **Schema + data**: `supabase/migrations/20261210000000_racks.sql` is written AND applied. It creates:
   - `public.items(id, slug unique, fighter_handle, tier 1..3, name, blurb, unique(fighter_handle, tier), owner_id, fight_id, earned_at, price_cents)`
   - 24 seeded rows (3 per house fighter), `fighter_handle` lowercase.
   - `public.claim_item(p_handle text, p_tier int, p_owner uuid, p_fight uuid) returns text` — `security definer`, granted only to `service_role`. It performs a single guarded `update ... where owner_id is null` and returns the slug, or NULL when somebody already took it. **The race is resolved by the write itself, not by a read-then-write.**
   - RLS: `items_read` = everyone may select; only the service role writes.
   Verified live: `select count(*) from public.items` returns 24.
3. **Claim hook**: `src/lib/game/fight-service.ts` (~line 683) already calls `claim_item` when `fight.mode === "house" && winner === "a" && pb.is_house`, and puts the returned slug in the settle payload as `claimed_item`.

## VERIFIED STATE — 2026-12-04 12:20, read live (not from memory)

```
$ docker exec supabase-db psql -U postgres -tAc "select count(*) filter (where owner_id is null) as free, count(*) filter (where owner_id is not null) as owned from public.items"
24|0
$ docker exec supabase-db psql -U postgres -tAc "select (pg_get_functiondef(oid) like '%claimed_item%') from pg_proc where proname='settle_turn'"
f
$ cd ~/undercard-work/release && git status --porcelain
 M src/components/site-header.tsx
 M src/lib/game/fight-service.ts
 M src/lib/i18n/dict.ts
?? src/app/racks/
?? supabase/migrations/20261210000000_racks.sql
```

So: the migration is WRITTEN AND APPLIED (24 rows, `claim_item` live and matching the file byte for byte in behaviour), `fight-service.ts` calls it, the Basement rename is in, and a `/racks` page plus its nav link exist (uncommitted, never pushed).

`settle_turn` does NOT reference `claimed_item` — so the slug is produced and then thrown away. That is item 1 below, and it is real work.

Still missing, verified by grep: nothing in `src/app/fights/` reads `claimed`; `/gym` houses no piece list; `/dashboard` has no rack strip.

## What is LEFT — your job

### 1. Persist the claimed piece (verify + fix if needed)
`claimed_item` is passed into `createAdminClient().rpc("settle_turn", {...})`. Check the CURRENT definition of `settle_turn` (latest version: `supabase/migrations/20261209000000_blitz_rating_mindgames.sql`) and determine whether it reads `p->'finish'->>'claimed_item'` at all.
- If it does not, add a new migration (do NOT edit an applied one) that redefines `settle_turn` and, in the same transaction, records the drop on the fight row — e.g. `fights.claimed_item text` — so the client can read it back after settling without re-deriving it. Keep the existing behaviour identical in every other respect: same return shape, same idempotency on `expected_round`, same respect/bruise/blitz handling.
- The DB row is the source of truth. Never trust a client-side claim.

### 2. Show the racks in the Basement (`src/app/gym/page.tsx`)
- Each house fighter card gets its three pieces: tier 1/2/3, with name, blurb, and state:
  - **unclaimed** — visible, available, shown as the thing you win by beating this fighter at this star count
  - **yours** — highlighted, with the date it was earned
  - **someone else's** — held by another fighter; show the holder's display name (the piece is a record of who got there first)
- The piece must be visible BEFORE the fight, not only after. That is the whole point: you know exactly what you are fighting for.
- Do not show a piece as winnable while `owner_id is not null`.
- Keep the existing house-fighter card layout and the campaign/star logic intact. This is additive.

### 3. Surface the drop at the end of the fight (`src/app/fights/[id]/page.tsx`)
When a house fight is won and `claim_item` returned a slug, the result panel announces it: the piece's name, the fighter it came from, and "yours for good" / "quelqu'un l'a pris avant toi" (French/English/Arabic as appropriate) when the claim returned NULL (lost the race) — losing the race must be shown honestly, not hidden.

### 4. Owner-facing view
On the fighter's own dashboard (`src/app/dashboard/page.tsx`) add a compact "Rack" strip: the pieces this fighter owns, most recent first. Empty state: one line, no fake placeholders.

### 5. The Keeper
`the_keeper` (the champion, `CHAMPION_HANDLE`) has **no** items — 8 fighters x 3 = 24 is by design. Do not invent a piece for him. If you want a champion trophy, that is a separate decision and it belongs to Yassine, not to you: leave it out.

## Non-negotiables (product/legal constraints — these are hard)

1. **No randomness.** No loot boxes, no rolls, no "chance to drop". Every piece is won at a named tier or sold at a named price. Random-with-payment is gharar/qimar and we do not ship it.
2. **One piece in the world.** `unique(fighter_handle, tier)` plus the guarded claim. Never add a reset, never re-drop a claimed piece, never let an admin cheaply re-assign one.
3. **Ownership means the right to dispose.** A buyer owns what he buys. Do not build code that pretends the game retains control of a sold item; any marketplace restriction must live in the marketplace's terms (price known, item known, instant delivery, the club charges a service fee — never interest, never a cut of a wager).
4. **Pieces are items, not currency.** Never give a piece a cash value inside the game, never let it be staked, never convert it into KASPA. The KASPA prize is funded by real sales of things the game owns, not by new players' money.
5. **No paid entry, ever.** The fight itself stays free to play.

## Quality bar

- Migrations: new file, never edit an applied one. `security definer` + `set search_path = public` on any new function. Grant execute to `service_role` only.
- Types: regenerate/extend `src/lib/types.ts` for `items` and any new fight column. No `any`.
- Tests: a unit test that the claim is a no-op the second time (simulate two calls with the same handle+tier, assert one slug and one NULL), plus a test that a piece already owned is not offered in the Basement's select.
- Run `npx tsc --noEmit` and the existing vitest suite before you call it done. Note: `vitest.config.ts` sets `fileParallelism: false` on purpose — do not change it.
- Report what you actually ran and the raw output. Do not report "should work".

## Corrections after review (owner, 2026-12-04)

- `vitest.config.ts` does NOT set `fileParallelism: false` in this repo. That line in the brief came from another project and is wrong. The full suite is slow (~4.5 min on this box) and `bots.test.ts` can exceed the 60s per-test timeout when all 22 files run; the file passes on its own in 29s. Treat a single `bots.test.ts` timeout in a full run as host load, and re-run that file alone before calling it a regression.
- `claim_item` was created by `supabase_admin` on the live database, so the revoke in 20261211000000 was a no-op there: it printed "no privileges could be revoked", the migration exited 0, and `authenticated` could still execute it. The migration now converges the owner, revokes, and then RAISES if either role still has execute. A revoke that cannot run must never be a warning.
- `owner_id ... on delete set null` gives a piece back when a profile is deleted. `earned_at` is now the second lock: a piece with `earned_at` set is never winnable again, and the UI shows it as `retired`.
