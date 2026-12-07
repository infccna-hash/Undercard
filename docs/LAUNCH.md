# Launch checklist: Undercard on a real Supabase project

Everything has been tested against an in-memory Postgres (PGlite) that runs the
same migrations. Do this once on the real thing before inviting strangers.

## 1. Database
- [ ] New Supabase project (or a fresh branch of yours).
- [ ] SQL editor: run every file in `supabase/migrations/` **in filename order** (the newest are `20261207000000_styles.sql` for styles, traps, reviews and the daily puzzle, `20261208000000_blitz_campaign.sql` for blitz, the campaign and the crowd, and `20261209000000_blitz_rating_mindgames.sql` for the blitz rating and mind-games fights), then `supabase/seed.sql`.
      The last four are `…_ring.sql`, `…_finding.sql`, `…_safety.sql` (after `…_retention.sql`).
- [ ] Table editor: `profiles` has `avatar_style`, `email_opt_in`, `locale`; tables `rate_limits`, `blocks`, `reports`, `regulars`, `chapter_requests` exist.
- [ ] Database > Functions: `settle_turn`, `hit_limit`, `apply_fight_stats` exist. In the SQL editor, as the `authenticated` role, `select hit_limit('x', 60, 1);` must fail with *permission denied*.
- [ ] Database > Replication: `fights`, `fight_rounds`, `notifications` are in the `supabase_realtime` publication.

## 2. App settings
- [ ] `.env.local` (or the server's service environment): `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `NEXT_PUBLIC_SITE_URL`, `CRON_SECRET`, `SIGNUP_INVITE_CODE` (and `ANDROID_CERT_SHA256` once the Android app is signed: docs/ANDROID.md).
- [ ] Turn off public sign-ups at the auth server too: `GOTRUE_DISABLE_SIGNUP=true` (self-hosted: `DISABLE_SIGNUP=true` in the stack env). With `SIGNUP_INVITE_CODE` set, the app creates accounts with the service role after checking the code, so the door stays shut to everyone else.
- [ ] Optional push: `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (`npx web-push generate-vapid-keys`).
- [ ] Optional email: `RESEND_API_KEY`, `EMAIL_FROM` (a sender on a domain verified in Resend).
- [ ] Auth > URL configuration: Site URL and `/auth/callback` redirect for your domain.

## 3. Play it for real (two browsers, two accounts)
- [ ] Sign up twice; pick handles; one account changes face, name and language in **Settings**.
- [ ] Account A: **Fighters** page finds B by typing two letters; challenge from the list.
- [ ] Account B accepts; play a whole fight. After each move the other browser updates by itself (Realtime) and the replay shows the mover's actions, then the answer.
- [ ] Inbox bell shows "Your move" for whoever is up. With push on, the phone buzzes.
- [ ] Finish the fight: respect, record and bruises change once; the bruise timer appears on the dashboard; Rematch works.
- [ ] Play a Basement fight with a new account: the coach strip shows tips.
- [ ] Ask to join a chapter from B; A (leader) lets them in from the chapter page.
- [ ] Block B from A's profile: B can no longer challenge A or find A in search. Unblock.
- [ ] Send 21 challenges quickly from one account: the 21st is refused.
- [ ] Leave a challenge unanswered; hit `/api/cron` with `Authorization: Bearer $CRON_SECRET` after changing its `created_at` to 4 days ago: it closes and the challenger is told.
- [ ] Phone: open the site, **Settings > Add Undercard to your home screen** (Android/Chrome) or Share > Add to Home Screen (iPhone).
- [ ] Switch language to العربية: the menu, fight screen and Fighters page read right to left; the ring stays left to right.

## 4. Watch for a week
- [ ] Supabase logs: no `settle_turn failed` or `hit_limit failed` errors.
- [ ] `select kind, count(*) from reports where status = 'open' group by 1;` — someone needs to read these.
- [ ] `select count(*) from events where processed_at is null;` stays near zero (cron is running).
