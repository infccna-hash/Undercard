# Undercard

An invite-only fight club you play with friends. Asynchronous, turn-based, social.

- **Fights**: call someone out by handle. Each turn both fighters secretly build a three-move combo from five moves (strike, heavy, block, grapple, feint), then the two combos play out beat by beat. Every move beats two and loses to two. Moves cost stamina; a move you can't afford becomes a stumble. First to zero health loses; after 5 turns it goes to a decision.
- **Combos and counters**: landing beats in a row builds flow (+3, then +6 damage). Win a beat with a block or a feint and you earn a counter: your next beat hits 50% harder if it lands, even across turns, so a combo you stuff sets up your answer. Five secret named combos (e.g. strike, strike, heavy) add +6 when the whole thing lands; their names stay hidden until you pull one off. `npm run sim:combos` checks that no fixed combo is safe to spam and that mixing it up beats random play without being unbeatable.
- **Arena**: every resolved turn replays in a full-width ring, beat by beat: lunges, hit sparks, damage numbers, combo and counter banners, a KO screen. A turn you haven't seen plays on its own the first time; Replay runs it again. Reduced-motion settings skip straight to the result.
- **Bruises**: every fight leaves bruises (losers get more). Each bruise lowers your max health by 4 until it heals (one every 8 hours). Shown as the purple hatched part of the health bar.
- **Respect**: Elo rating, starts at 1000. Weekly assignments add a little on top.
- **Chapters**: invite-only clubs with a leader, house rules and a rotating invite code. One chapter per fighter.
- **Assignments**: one small real-world challenge per week, self-reported.
- **Live updates**: the fight page refreshes over Supabase Realtime when a round resolves. Without it the game still works; it's async by design.

### The daily loop

- **Welcome**: a first-visit pop-up sets the tone, then drops new players straight into a fight with The Wall.
- **The Basement** (`/gym`): eight house fighters with fixed styles and a readable habit each (Coin Flip, The Wall, Haymaker, The Liar, Clinch King, Mirror Man, Counterpunch, Old Timer). They answer instantly. They are clearly labelled as house fighters and never appear in the rankings.
- **Ghosts**: every player's habits are learned from the rounds they actually played. Anyone can fight your ghost while you're away; you see the results in your morning report. A ghost appears after about 8 recorded decisions.
- **Practice rules**: house and ghost fights move respect a quarter as much as live fights, only the first one per opponent per 24 hours is rated, and they don't count on your W–L record. You still take bruises, which is what stops endless grinding.
- **Tonight's card**: one featured fight a day, either your rival's ghost or the next house fighter you haven't beaten.
- **Morning report**: what your ghost did, fights that finished, bruises healed and scars earned since you last looked.
- **Rival**: the real fighter you've met most this month (or the closest in respect), with your head-to-head record.
- **Scars**: eight permanent marks for fights that mattered (first blood, comeback, giant slayer, full distance, house cleaner, card champion and more).
- **Weekly fight card**: a chapter leader starts a knockout bracket of the top 4 or 8 members. Bracket fights start live and count on everyone's record.

### Intel, rumours and skills (`/intel`, `/loadout`)

- **Intel files**: every opponent you've fought in the last 14 days leaves a file of their habits, built from the rounds you saw (fights against your ghost count too). Quality grows with what you saw: rough, solid, sharp.
- **Passing files on**: hand a file to anyone as a gift or in a trade. The game builds the snapshot itself, so a shared file carries a Verified stamp nobody can fake. The fighter it's about only learns that their file is circulating, never who passed it.
- **Rumours**: claims built from fixed pieces (opens with, answers X with, throws X whenever they can, folds to X). They can be bluffs. After 72 hours each is graded against how the subject really fights, and the author's tip record shows it. Five a day. Told to one fighter or to your whole chapter.
- **Skills**: eight small edges, two equipped at a time. Each house fighter teaches one the first time you beat them. Teaching another fighter gives them the skill for good and benches your copy for 24 hours. A fight locks in both sides' skills when it starts.
- **Deals**: offer a file or a lesson, and optionally ask for a file or a lesson back. Gifts go through at once; trades wait for the other fighter, and both sides are checked again when they accept.
- **Skill balance**: `npm run sim:skills` plays 296,000 fights of every skill and every pair against equal, unskilled play. Against the turn-based combo engine with several opponent strategies, the script fails if any single skill passes 58% or any pair passes 65%.

### The cult (`/lore`)

- **Vows**: one line each fighter writes once, in their own words. It shows on their profile and can never be edited.
- **Standing in the order**: Stranger, Initiate, Blooded, Marked, Old hand, Legend. Earned by deeds (scars, real wins), shown next to the respect rank, never instead of it.
- **Scars on portraits**: a fighter's face carries one more mark at 1, 2, 4 and 6 scars. Legends get a gold frame and a crown.
- **The Unwritten**: 14 secret pages of club lore. Each opens when you do what its one-line hint points at (lose a fight, land a named combo, stop a combo and counter it, fight a ghost, finish a fight after midnight UTC...). Pages are private to the fighter (RLS), and a fight that opens a page says so under the result.
- **The Chronicle**: the club's history, written by the game: comebacks, upsets, finishes with a named combo, the first person ever to land each named combo, card champions, Basement clean sweeps, legends being made (with their vow). Every entry has a unique key, so a retried request never writes it twice. Filter by your chapter.
- **Legends and the Hall**: 25 wins against real fighters, 5 scars and 1150 respect make you a legend the moment your next real fight ends, once and for good. Legends' ghosts stay in the Hall for anyone to fight; the first time you beat each one goes in the Chronicle.
- **The Hour**: the last Friday of each month, 21:00 to 24:00 UTC (22:00 to 01:00 in Algiers). A ninth house fighter, the Keeper, comes down. He reads the shape of your combos slot by slot. The door at `/the-hour` isn't linked anywhere except one page of the Unwritten, and returns a 404 to anyone who hasn't found that page.

Stack: Next.js 16 (App Router, server actions, `proxy.ts`), Supabase (Postgres, Auth, Realtime, RLS), Tailwind CSS 4, Vitest.

## Run it

1. **Create a Supabase project** at supabase.com (free tier is fine).
2. **Create the schema.** In the Supabase SQL editor, run the files in `supabase/migrations/` in order (`…_init.sql`, `…_daily_loop.sql`, `…_intel_skills.sql`, `…_combos.sql`, `…_cult.sql`), then `supabase/seed.sql`.
   With the Supabase CLI instead: `supabase link` then `supabase db push`, and run the seed.
3. **Configure env.** `cp .env.example .env.local` and fill in values from Project Settings > API.
   `SUPABASE_SERVICE_ROLE_KEY` is server-only. Never expose it to the browser.
4. **Auth settings.** In Authentication > URL Configuration set the Site URL to your app URL and add
   `http://localhost:3000/auth/callback` (and your production equivalent) to Redirect URLs.
   For quick local testing you can turn off "Confirm email" so sign-up logs you straight in.
5. **Run.**
   ```bash
   npm install
   npm run dev
   ```
   Open two browsers (or one normal + one private window), create two accounts, and fight yourself.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Dev server on :3000 |
| `npm test` | All tests: engine, house fighters and ghosts, the daily loop against an in-memory Supabase, and the audit suite |
| `npm run audit` | The security and gameplay audit tests only |
| `npm run sim` | Combat balance simulation (152,100 fights) |
| `npm run sim:combos` | Combo balance: fixed combos must be exploitable, mixed play capped vs random, seats even |
| `npm run sim:skills` | Skill balance check (296,000 fights); exits non-zero if a skill or pair is too strong |
| `npm run db:check` | Applies the migration to an in-memory Postgres and checks the RLS rules (hidden moves, no self-editing respect) |
| `npm run typecheck` | TypeScript |
| `npm run build` | Production build |

## How it's put together

```
src/
  lib/game/engine.ts        All combat rules. Pure functions, no I/O. Tweak balance here.
  lib/game/fight-service.ts Fight state transitions (challenge, accept, lock in, resolve, forfeit, practice fights)
  lib/game/bots.ts          House fighter styles and the ghost habit model. Pure, seeded, tested.
  lib/game/opponents.ts     Loads a player's ghost from their rounds; picks the bot's move each round
  lib/game/scars.ts         Scar rules and awarding
  lib/game/cards.ts         Weekly chapter fight cards (brackets)
  lib/game/intel.ts         Intel files and sharing
  lib/game/rumours.ts       Rumours, grading and tip records
  lib/game/skills.ts        Owning, equipping and teaching skills
  lib/game/offers.ts        Gifts and trades of files and lessons
  app/intel, app/loadout    The street: files, rumours, deals; your skills
  lib/daily.ts              Rival, tonight's card, morning report
  app/gym                   The Basement
  app/actions/*.ts          Server actions: verify the session, then call the services
  app/fights/[id]           The fight screen
  app/dashboard             Your fights, incoming challenges, call-out form
  app/chapters              Create / join / manage chapters
  app/leaderboard           Fighter and chapter rankings
  app/assignments           This week's assignment
  proxy.ts                  Refreshes the Supabase session, gates private pages
supabase/
  migrations/               Schema, RLS policies, atomic stat function
  seed.sql                  Six weeks of assignments anchored to the current week
```

**Security model.** The browser only ever *reads*, through row level security. Every write goes through a server action that checks the signed-in user and then writes with the service role. That keeps the rules in one TypeScript file instead of half in SQL. The one secret in the game, your opponent's move, is protected by an RLS policy on `fight_moves` that only returns your own rows; moves become public in `fight_rounds` once both are in.

**Concurrency.** Both players can lock in at the same moment. `fight_rounds` is keyed on `(fight_id, round)` so a round resolves exactly once, and every state change is a conditional update on `status` / `current_round`, so stats are applied once per fight.

## Tuning

Everything lives in `RULES`, `MOVE_INFO`, `FLOW_BONUS`, `COUNTER_MULTIPLIER` and `NAMED_COMBOS` in `src/lib/game/engine.ts`: damage, stamina costs, regen, round limit, bruise penalty, forfeit window, Elo K-factor. The bruise healing rate is mirrored in the `apply_fight_stats` SQL function; change both together. Run `npm test` after tweaking.

## Good next steps

- Fix the audit's critical findings first (atomic settlement, locked-down internal functions). Practice fights and fight cards settle through the same code path.
- Push / email notifications when it's your turn, a ghost fight lands, or a fight card match opens (outbox pattern, see the audit).
- Fighter styles: small passive perks unlocked by respect (e.g. cheaper feints).
- Spectator reactions on finished fights.
- Rate limiting on challenges and practice fights.
