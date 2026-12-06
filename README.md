# Undercard

An invite-only fight club you play with friends. Asynchronous, turn-based, social.

- **Fights, like chess with fists**: call someone out by handle. Fighters take turns, and nothing is random and only one thing is hidden (see traps): both stand on a ring seven squares wide, and everyone sees health, stamina, position, guards, counters and who's tied up. On your turn you take two actions (the opener gets one on their first turn) from nine: step in, step back, strike (reach 2), heavy, grapple and shove (reach 1), feint, guard, breathe. Guards soak strikes and heavies but not grapples, feints or shoves; a heavy into a guard hands them a counter and leaves you open; the ropes add damage and block your retreat; a grapple stops them stepping back. The same move from the same position always does the same thing, so the turn planner shows the exact result of every action before you commit, plus the most they can hit you back for. First to zero health loses; after 30 turns the judges go on health share. Everyone starts on 140 health; each bruise takes 6 off that (never below 84).
- **Combos and counters**: the second hit in a turn lands +3. Soak a heavy with your guard and your next hit lands 50% harder. Five secret named combos are three of your actions in a row (steps don't count), across turns, ending on a hit that lands, for +6; the planner hints that a sequence is special without naming it until you land one.
- **Styles, momentum, traps**: pick a fighting style in Settings and it adds one signature move: Outfighter (long jab, reach 3), Wrestler (throw: through the guard, swap squares), Counterpuncher (parry: strikes into it do nothing and earn a counter), Slugger (charge in from 2–3 squares and hit for 12). A fight keeps the styles it started with. Landing a hit of 12+ (or soaking a heavy, or catching a shot on a parry) builds momentum; at 3, Surge buys one extra action. Once a fight you can set a secret trap for one action at the end of your turn: if their next turn includes it, it does nothing, they take 8 and their turn ends. The board only says a trap is armed; `fight_traps` is readable by the trapper alone. House fighters have styles and set traps too.
- **Blitz** (`blitz.ts`): "Find a fight" puts you in a queue and pairs you with whoever else is waiting (never someone you've blocked); the fight starts at once with 45 seconds a turn. Run out of time and the clock covers up for you (`fight_moves.auto`); the third time-out in a row loses. Either fighter's screen triggers the clock, idempotently. Slow ranked fights are unchanged.
- **The Basement campaign** (`campaign.ts`, pure): every house fighter on three difficulties (one star is the fighter as before; two and three stars look three turns ahead and wobble less each star). Each rung has a band of how often it must beat a one-turn thinker, and `scripts/basement-gate.mts` checks that every star is harder than the one below it and every stage harder than the one before. Each win opens the next difficulty and the best one is your stars on that rung. Titles at a third, two thirds and all of the stars; two stars on every rung opens a title fight against the Keeper, outside the Hour. Worked out from `fights.tier` and wins on record, no extra state.
- **Drama and the crowd**: the replay calls out desperation (last fifth of health), comebacks and lead changes, fighters pinned on the ropes and empty tanks (`drama.ts`, pure). Anyone watching a live fight can react (🔥😱👏😂💀, 20 a minute); reactions float up live for everyone (`fight_reactions`, realtime).
- **Android app** (`android/`, `docs/ANDROID.md`): a Trusted Web Activity around the live site, built by GitHub Actions (APK to install, AAB for Google Play). The site vouches for it at `/.well-known/assetlinks.json` from `ANDROID_CERT_SHA256`.
- **Mind games** (`exchange.ts`, pure): tick the box when you call someone out and both of you lock in your turn blind (your plan is secret under RLS until both are in). Then it plays out: whoever has the initiative goes first, exactly as planned; the other's plan plays from wherever that left them, and anything that no longer reaches swings at air for free. The initiative swaps every exchange. No traps or surges: the hidden plan is the mind game.
- **Blitz rating**: blitz fights move `profiles.blitz_rating` (Elo, shown on profiles) instead of respect.
- **Fight labels and identity**: finished fights are labelled from what actually happened (comeback, dominant, untouched, survived the impossible, combo master, finished by a trap, revenge, a war; `story.ts`). Profiles show a fighting identity read from every action the fighter has taken (patient counterfighter, power puncher, clinch fighter, ring general, trickster, volume puncher, all-rounder; `personality.ts`) with their favourite actions and attack-to-defence lean.
- **Combo showcase**: a named combo gets the ring to itself in the replay (dark flash, the name slammed in, bells and the crowd), and the first person ever to land each one goes in the Chronicle.
- **Post-fight review**: a finished fight shows how you fought: every one of your turns replayed by the engine three turns deep, graded best / good / inaccuracy / mistake / blunder / missed win, with the better plan and an accuracy score. Computed once, cached in `fight_reviews`.
- **Daily puzzle** (`/puzzle`): one position a day, the same for everyone, where you can force a knockout by your second turn whatever they do. Found by the engine from seeded practice games (`puzzle.ts`). A wrong turn resets it and counts a try; solving it keeps a streak.
- **Skill decides it**: `npm run sim` plays about 130,000 fights between bots that look 1, 2 or 3 turns ahead, random players and fixed habits, under every weekly rule, plus every skill and pair, every pair of fighting styles, and which actions strong players actually use. It fails unless a one-turn thinker crushes random play (99%+), no fixed habit holds up against a thinker, looking three turns ahead beats looking one or two, and the first corner wins about half of equal fights, no style pairing is lopsided (38–62%), no style is worse than none, and strike is no more than 30% of what strong players do.
- **Arena**: the ring itself, both fighters on their squares with their status (guard, open, tied up, counter, ropes). Each turn replays action by action: footwork, lunges, damage numbers, banners, a KO screen. A turn you haven't seen plays on its own the first time; Replay runs it again. Reduced-motion settings skip straight to the result.
- **Bruises**: every fight leaves bruises (losers get more). Each bruise lowers your max health by 4 until it heals (one every 8 hours). Shown as the purple hatched part of the health bar.
- **Respect**: Elo rating, starts at 1000. Weekly assignments add a little on top.
- **Chapters**: clubs with a leader, house rules and a rotating invite code. One chapter per fighter. Ask to join any chapter from `/chapters` or its page (with an optional line to the leader, up to three open requests); the leader gets a notification and lets you in or turns you away. An invite code skips the queue.
- **Finding fighters**: `/fighters` lists everyone (who's around now, most respected, or a search by handle or name) with Challenge and Quick fight buttons. Every handle field suggests fighters as you type (`/api/fighters/search`).
- **Assignments**: one small real-world challenge per week, self-reported.
- **Live updates**: the fight page refreshes over Supabase Realtime when a round resolves. Without it the game still works; it's async by design.

### The daily loop

- **Welcome**: a first-visit pop-up sets the tone, then drops new players straight into a fight with The Wall.
- **The Basement** (`/gym`): eight house fighters with fixed styles and a readable habit each (Coin Flip, The Wall, Haymaker, The Liar, Clinch King, Mirror Man, Counterpunch, Old Timer). They answer instantly. They are clearly labelled as house fighters and never appear in the rankings.
- **Ghosts**: every player's habits are learned from the rounds they actually played. Anyone can fight your ghost while you're away; you see the results in your morning report. A ghost appears after about 8 recorded decisions.
- **Practice rules**: house and ghost fights move respect a quarter as much as live fights, only the first one per opponent per 24 hours is rated, and they don't count on your W–L record. House fights never bruise you: the Basement is where you get stronger. Ghost fights still do.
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
- **Skill balance**: most skills are trade-offs (quick jab: cheaper but lighter; heavy hands: harder but dearer; iron guard: a tighter guard that no longer gives stamina back). `npm run sim` fails if any single skill passes 60% against equal unskilled play, any pair passes 66%, or any loadout makes you worse.

### The cult (`/lore`)

- **Vows**: one line each fighter writes once, in their own words. It shows on their profile and can never be edited.
- **Standing in the order**: Stranger, Initiate, Blooded, Marked, Old hand, Legend. Earned by deeds (scars, real wins), shown next to the respect rank, never instead of it.
- **Scars on portraits**: a fighter's face carries one more mark at 1, 2, 4 and 6 scars. Legends get a gold frame and a crown.
- **The Unwritten**: 14 secret pages of club lore. Each opens when you do what its one-line hint points at (lose a fight, land a named combo, stop a combo and counter it, fight a ghost, finish a fight after midnight UTC...). Pages are private to the fighter (RLS), and a fight that opens a page says so under the result.
- **The Chronicle**: the club's history, written by the game: comebacks, upsets, finishes with a named combo, the first person ever to land each named combo, card champions, Basement clean sweeps, legends being made (with their vow). Every entry has a unique key, so a retried request never writes it twice. Filter by your chapter.
- **Legends and the Hall**: 25 wins against real fighters, 5 scars and 1150 respect make you a legend the moment your next real fight ends, once and for good. Legends' ghosts stay in the Hall for anyone to fight; the first time you beat each one goes in the Chronicle.
- **The Hour**: the last Friday of each month, 21:00 to 24:00 UTC (22:00 to 01:00 in Algiers). A ninth house fighter, the Keeper, comes down. He's the deepest thinker in the house: three turns ahead, almost no slips. The door at `/the-hour` isn't linked anywhere except one page of the Unwritten, and returns a 404 to anyone who hasn't found that page.

### Safety and the last mile

- **Rate limits** (`src/lib/game/safety.ts`, `hit_limit()` in SQL): 20 challenges an hour, 8 quick fights per 10 minutes, 10 invite-code tries an hour, 10 chapter requests a day, 60 searches a minute, 10 reports a day.
- **Farming guards (UC-07)**: the same two fighters only move respect in their first three live fights in any 24 hours (the record still counts), and an established fighter beating a brand-new account (under a week old, fewer than five real fights) takes a quarter of the respect.
- **Challenges expire (UC-09)**: unanswered challenges close after 72 hours (quick ones after 10 minutes), from the cron, the dashboard, or when someone tries to accept a stale one. The challenger is told.
- **Chapters outlive their leader (UC-10)**: a leader can hand over to any member; if the leader isn't seen for 14 days, the longest-standing active member can claim it from the chapter page.
- **Bruise healing keeps its progress (UC-11)**, and the dashboard shows when the next bruise heals.
- **Block and report**: from any profile. A block stops challenges and chapter requests both ways, calls off open challenges and hides each from the other's searches. Reports are stored for review (`reports` table) and never reveal the reporter.
- **Regulars and rematch**: add people to your regulars from their profile; they sit on the dashboard with Challenge or Quick fight. A finished fight has a Rematch (or Run it back in the Basement) button.
- **Coach**: your first Basement fights show one tip for the position in front of you (`src/lib/game/coach.ts`).
- **Faces**: pick one of twelve faces in Settings; scars and a legend's crown still show.
- **Email** (`src/lib/notify/email.ts`): with `RESEND_API_KEY` and `EMAIL_FROM` set, fighters who opt in get an email for their move, challenges, acceptances, results and chapter requests, at most one per fight per hour.
- **Installable**: a web app manifest and icons, so the site can be added to a phone's home screen; Settings has the install button.
- **Languages**: English, French and Arabic (right to left) for the menu, the whole fight screen (ring, planner, coach, narration), the Fighters page, Settings and the call-out box (`src/lib/i18n`). Other screens are still English.
- **Launch checklist**: `docs/LAUNCH.md` walks through setting it up on a real Supabase project and playing it end to end.

Stack: Next.js 16 (App Router, server actions, `proxy.ts`), Supabase (Postgres, Auth, Realtime, RLS), Tailwind CSS 4, Vitest.

### Coming back (`/inbox`, the dashboard, every fight)

- **Notifications**: your turn, a challenge, an acceptance, a result, your ghost's fights, a taunt, your intel file going around, grudge and war offers, a season finish. An inbox with a live unread bell, plus optional web push to phone or desktop (needs VAPID keys). Every notification is keyed, so nothing arrives twice.
- **Quick fights**: the dashboard shows who's in the gym right now. One tap sends a quick fight: one minute a turn, with a visible clock. A quick challenge goes cold after ten minutes.
- **Shorter clocks for newcomers**: if either fighter has fewer than five real fights, they get 12 hours a turn instead of 24.
- **Weekly rule**: one twist for everyone, rotating each Monday in a fixed order (Clinch week, Counter week, Ropes week, Footwork week, Iron week, Second wind, Liar's week, then standard). A fight keeps the rule it started under. `npm run sim` runs every check under every rule. Jab week and Flow week were replaced in the ring: extra raw damage turned fights back into races where thinking ahead mattered less.
- **Seasons**: every calendar month. Standings are respect gained in real fights that month, so everyone starts level without anyone's all-time respect being reset. The top three go in the Chronicle when the month ends.
- **Taunts**: the winner of a real fight can leave the loser one line from a fixed list.
- **Grudge matches**: after three real fights between the same two people, either can offer a best-of-three. Games start one after another, sides alternate, first to two wins takes a scar and a Chronicle entry.
- **Chapter wars**: a leader declares on another chapter; if their leader accepts, it runs 48 hours and every real fight between the two chapters scores for the winner's side. The top scorer on the winning side gets the War hero scar.
- **Watch and predict**: anyone not in a real fight can call who takes the next turn. Right calls count as reads on your profile. They never touch respect, so there's nothing to farm.
- **Shareable replays**: a finished fight has a public replay page (`/r/<id>`) with the animated final turn, every turn's moves, a link-preview image for WhatsApp and friends, and a join button. Share from the fight page: native share sheet, WhatsApp or copy link.
- **Mentors**: a fighter with ten real wins can vouch for someone who hasn't had a real fight. When the newcomer wins their first one (not against their mentor), both get a scar.
- **Sound**: fight sound effects (every move has its own hit, plus counters, combos, the crowd and the bell) are synthesised in the browser with the Web Audio API. The club's theme is one licensed track — "What is Fight Club" (The Dust Brothers) — looped from `public/music/undercard-theme.mp3` at 0.28 volume. There is no second playlist and no synthesised stand-in: if the file cannot play, the music stays off. Two toggles in the header; music is off until you turn it on.

### How results flow (and the audit fixes)

`settle_turn()` in the database is the only thing that moves a fight forward. In one transaction it logs the turn's beats, writes the fight's new state, applies both fighters' stats when the fight ends, and records an event in the `events` outbox. If any part fails, nothing changes and the turn can simply be played again; if someone else got there first, it returns false. Everything that follows from a result (scars, skills, fight cards, pages and the Chronicle, predictions, grudges, wars, mentors, notifications) runs from the outbox in `src/lib/game/outbox.ts`: straight after each request, and again from `/api/cron` for anything a crashed request left behind. Handlers are idempotent.

That fixes the audit's UC-01 to UC-04, and the audit tests are now regression tests for them:

- **UC-01**: internal stat functions are locked to the service role.
- **UC-02**: a failed turn no longer jams the fight.
- **UC-03**: settlement is all or nothing across both fighters.
- **UC-04**: a forfeit and a late move can no longer both win.

## Run it

1. **Create a Supabase project** at supabase.com (free tier is fine).
2. **Create the schema.** In the Supabase SQL editor, run the files in `supabase/migrations/` in order (`…_init.sql`, `…_daily_loop.sql`, `…_intel_skills.sql`, `…_combos.sql`, `…_cult.sql`, `…_retention.sql`, `…_ring.sql`, `…_finding.sql`, `…_safety.sql`, `…_styles.sql`, `…_blitz_campaign.sql`, `…_blitz_rating_mindgames.sql`), then `supabase/seed.sql`.
   With the Supabase CLI instead: `supabase link` then `supabase db push`, and run the seed.
3. **Configure env.** `cp .env.example .env.local` and fill in values from Project Settings > API.
   `SUPABASE_SERVICE_ROLE_KEY` is server-only. Never expose it to the browser.
   Optional: `VAPID_*` keys for push notifications (`npx web-push generate-vapid-keys`), and `CRON_SECRET` for `/api/cron`.
   `vercel.json` schedules the cron every 10 minutes; on Vercel's Hobby plan crons run at most daily, which is fine because every request already runs the outbox and wars and seasons also close when their pages load.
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
| `npm run sim` | Does thinking win? ~130,000 fights: lookahead bots vs random play and fixed habits under every weekly rule, seat fairness, every skill and pair. Exits non-zero on any failure |
| `npm run sim:quick` | The same at a tenth of the size |
| `npm run db:check` | Applies the migration to an in-memory Postgres and checks the RLS rules (hidden moves, no self-editing respect) |
| `npm run typecheck` | TypeScript |
| `npm run build` | Production build |

## How it's put together

```
src/
  lib/game/ring.ts          The ring: every combat rule. Pure, deterministic, no I/O. Tweak balance here.
  lib/game/ring-ai.ts       Lookahead search over whole turns (house fighters, ghosts, sims)
  lib/game/engine.ts        Health, bruises, respect, skills, weekly rules; re-exports the ring
  lib/game/fight-service.ts Fight state transitions (challenge, accept, lock in, resolve, forfeit, practice fights)
  lib/game/bots.ts          House fighters (depth, wobble, habit) and ghosts (a thinker leaning on a player's habits)
  lib/game/opponents.ts     Loads a player's ghost from their rounds; picks the bot's move each round
  lib/game/scars.ts         Scar rules and awarding
  lib/game/cards.ts         Weekly chapter fight cards (brackets)
  lib/game/intel.ts         Intel files and sharing
  lib/game/rumours.ts       Rumours, grading and tip records
  lib/game/skills.ts        Owning, equipping and teaching skills
  lib/game/offers.ts        Gifts and trades of files and lessons
  lib/game/outbox.ts        The outbox: every side effect of a result, retried until done
  lib/game/{grudges,wars,mentors,predictions,taunts,seasons,presence}.ts
  lib/notify/               Inbox notifications and web push
  lib/audio/                Synthesised fight sounds and the theme
  app/inbox, app/r/[id]     Inbox; public shareable replays
  app/api/cron              Housekeeping (outbox retries, wars, seasons)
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

**Security model.** The browser only ever *reads*, through row level security. Every write goes through a server action that checks the signed-in user and then writes with the service role. That keeps the rules in one TypeScript file instead of half in SQL. The only secret in a fight is a trap (`fight_traps`, readable by its setter alone). The whole board lives on the `fights` row, and every action is logged in `fight_rounds` with the board after it.

**Concurrency.** A move and a forfeit, or two tabs, can land at the same moment. `fight_rounds` is keyed on `(fight_id, round)` and `settle_turn()` only moves a fight whose `status` and `current_round` still match, all inside one transaction, so a turn resolves exactly once and stats are applied exactly once.

## Tuning

Combat lives in `RING` and `ACTION_INFO` in `src/lib/game/ring.ts` (squares, damage, costs, reach, regen, turn limit, bonuses); bruises, forfeit window and Elo in `RULES` in `engine.ts`. The bruise healing rate is mirrored in the `apply_fight_stats` SQL function; change both together. Run `npm test` and `npm run sim` after tweaking.

## Good next steps

- Translate the remaining screens (lore, intel, chapters, dashboard panels) into French and Arabic.
- A small admin page for reading reports.
- A video export of a replay (the public replay page and link preview cover sharing today).
