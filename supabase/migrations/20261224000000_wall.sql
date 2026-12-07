-- Undercard: the Wall, the club's home page.
--
-- A post is either a few words a fighter wrote (body) or one of their marks
-- from the Stairwell (mark_id), so a frozen fight turn sits on the same wall
-- and takes comments and reactions like any other post. Every existing mark
-- gets its post here. Comments hang off a post; reactions are one of the
-- crowd's five faces, one per fighter per post or comment.
--
-- Everything is written by the server (service role): posting and commenting
-- are rate-limited and filtered for links, contact details and payment
-- handles (lib/game/locker-rules.ts), and a post or comment that three
-- different fighters report is hidden until a moderator looks. Signed-in
-- players read what isn't hidden; anon reads nothing. Who reported what is
-- server-only.

create table public.posts (
  id          uuid primary key default gen_random_uuid(),
  author_id   uuid not null references public.profiles (id) on delete cascade,
  body        text check (char_length(body) between 1 and 300),
  mark_id     uuid unique references public.marks (id) on delete cascade,
  chapter_id  uuid references public.chapters (id) on delete set null,
  hidden_at   timestamptz,
  hidden_by   uuid references public.profiles (id) on delete set null,
  created_at  timestamptz not null default now(),
  check (body is not null or mark_id is not null)
);
create index posts_recent_idx on public.posts (created_at desc);
create index posts_chapter_idx on public.posts (chapter_id, created_at desc);
create index posts_author_idx on public.posts (author_id, created_at desc);
create index posts_hidden_idx on public.posts (hidden_at desc) where hidden_at is not null;

create table public.post_comments (
  id          uuid primary key default gen_random_uuid(),
  post_id     uuid not null references public.posts (id) on delete cascade,
  author_id   uuid not null references public.profiles (id) on delete cascade,
  body        text not null check (char_length(body) between 1 and 300),
  hidden_at   timestamptz,
  hidden_by   uuid references public.profiles (id) on delete set null,
  created_at  timestamptz not null default now()
);
create index post_comments_post_idx on public.post_comments (post_id, created_at);
create index post_comments_hidden_idx on public.post_comments (hidden_at desc) where hidden_at is not null;

create table public.post_reactions (
  id          bigserial primary key,
  post_id     uuid not null references public.posts (id) on delete cascade,
  comment_id  uuid references public.post_comments (id) on delete cascade,
  user_id     uuid not null references public.profiles (id) on delete cascade,
  reaction    text not null check (reaction in ('fire', 'wow', 'clap', 'laugh', 'skull')),
  created_at  timestamptz not null default now()
);
create unique index post_reactions_one_per_post on public.post_reactions (post_id, user_id) where comment_id is null;
create unique index post_reactions_one_per_comment on public.post_reactions (comment_id, user_id) where comment_id is not null;
create index post_reactions_post_idx on public.post_reactions (post_id);

create table public.wall_reports (
  target_kind text not null check (target_kind in ('post', 'comment')),
  target_id   uuid not null,
  reporter_id uuid not null references public.profiles (id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (target_kind, target_id, reporter_id)
);

-- Every mark already on the Stairwell becomes a post.
insert into public.posts (author_id, mark_id, chapter_id, created_at)
select m.author_id, m.id, m.chapter_id, m.created_at from public.marks m
on conflict (mark_id) do nothing;

-- Reports and the moderator log learn about posts and comments.
alter table public.reports drop constraint if exists reports_kind_check;
alter table public.reports add constraint reports_kind_check
  check (kind in ('vow', 'name', 'chapter', 'message', 'post', 'cheating', 'other'));
alter table public.mod_actions drop constraint if exists mod_actions_action_check;
alter table public.mod_actions add constraint mod_actions_action_check
  check (action in ('report_reviewed', 'report_dismissed', 'message_hidden', 'message_restored', 'muted', 'unmuted', 'post_hidden', 'post_restored'));
alter table public.mod_actions drop constraint if exists mod_actions_target_kind_check;
alter table public.mod_actions add constraint mod_actions_target_kind_check
  check (target_kind in ('report', 'message', 'profile', 'post', 'comment'));

alter table public.posts enable row level security;
alter table public.post_comments enable row level security;
alter table public.post_reactions enable row level security;
alter table public.wall_reports enable row level security;

create policy "fighters read the wall" on public.posts for select to authenticated using (hidden_at is null);
-- Comments on a frozen fight turn can give the answer away, so they stay
-- closed to a fighter until they have answered it (or wrote it), the same
-- rule as the answers themselves. Security definer so the policy can look at
-- posts and mark_answers.
create function public.can_read_post_comments(p_post uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.posts p
    where p.id = p_post and p.hidden_at is null
      and (p.mark_id is null or public.can_see_mark_answers(p.mark_id))
  );
$$;
revoke all on function public.can_read_post_comments(uuid) from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    grant execute on function public.can_read_post_comments(uuid) to authenticated;
  end if;
end $$;

create policy "fighters read comments" on public.post_comments for select to authenticated
  using (hidden_at is null and (author_id = auth.uid() or public.can_read_post_comments(post_id)));
create policy "fighters see the crowd on the wall" on public.post_reactions for select to authenticated using (true);
-- wall_reports: no policies, the server only.

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on public.posts, public.post_comments, public.post_reactions, public.wall_reports from anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    revoke insert, update, delete on public.posts, public.post_comments, public.post_reactions from authenticated;
    revoke all on public.wall_reports from authenticated;
  end if;
end $$;

-- Proof, not intent.
do $$
begin
  if to_regclass('public.posts') is null or to_regclass('public.post_comments') is null
     or to_regclass('public.post_reactions') is null or to_regclass('public.wall_reports') is null then
    raise exception 'wall tables are missing';
  end if;
  if exists (select 1 from public.marks m where not exists (select 1 from public.posts p where p.mark_id = m.id)) then
    raise exception 'some marks have no post on the wall';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated')
     and (has_table_privilege('authenticated', 'public.posts', 'insert')
       or has_table_privilege('authenticated', 'public.post_comments', 'insert')
       or has_table_privilege('authenticated', 'public.post_reactions', 'insert')
       or has_table_privilege('authenticated', 'public.posts', 'update')
       or has_table_privilege('authenticated', 'public.wall_reports', 'select')) then
    raise exception 'signed-in players can still write the wall or read reports';
  end if;
  if exists (select 1 from pg_roles where rolname = 'anon')
     and has_table_privilege('anon', 'public.posts', 'select') then
    raise exception 'anon can still read the wall';
  end if;
end $$;
