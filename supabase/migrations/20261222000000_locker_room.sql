-- Undercard: the Locker Room, a chat room for each chapter.
--
-- Only members of a chapter can read its messages (RLS), and only while a
-- message isn't hidden. Messages older than 14 days are deleted by the cron.
-- Everything is written by the server: sending (rate-limited, filtered for
-- contact details and links), hiding (the chapter's leader or a moderator),
-- muting (leader, 24 hours) and reporting (three different members hide a
-- message until a moderator looks at it).

create table public.messages (
  id          uuid primary key default gen_random_uuid(),
  chapter_id  uuid not null references public.chapters (id) on delete cascade,
  author_id   uuid not null references public.profiles (id) on delete cascade,
  body        text not null check (char_length(body) between 1 and 300),
  hidden_at   timestamptz,
  hidden_by   uuid references public.profiles (id) on delete set null,
  created_at  timestamptz not null default now()
);
create index messages_room_idx on public.messages (chapter_id, created_at desc);
create index messages_hidden_idx on public.messages (hidden_at desc) where hidden_at is not null;

create table public.message_reports (
  message_id  uuid not null references public.messages (id) on delete cascade,
  reporter_id uuid not null references public.profiles (id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (message_id, reporter_id)
);

create table public.chapter_mutes (
  chapter_id uuid not null references public.chapters (id) on delete cascade,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  until      timestamptz not null,
  by_id      uuid references public.profiles (id) on delete set null,
  primary key (chapter_id, user_id)
);

alter table public.messages enable row level security;
alter table public.message_reports enable row level security;
alter table public.chapter_mutes enable row level security;

create policy "members read their chapter's room" on public.messages for select to authenticated
  using (
    hidden_at is null
    and exists (select 1 from public.chapter_members m where m.chapter_id = messages.chapter_id and m.user_id = auth.uid())
  );
-- message_reports and chapter_mutes: no policies, the server only.

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on public.messages, public.message_reports, public.chapter_mutes from anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    revoke insert, update, delete on public.messages from authenticated;
    revoke all on public.message_reports, public.chapter_mutes from authenticated;
  end if;
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.messages;
  end if;
end $$;

-- Proof, not intent.
do $$
begin
  if to_regclass('public.messages') is null then
    raise exception 'messages is missing';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated')
     and (has_table_privilege('authenticated', 'public.messages', 'insert')
       or has_table_privilege('authenticated', 'public.messages', 'update')
       or has_table_privilege('authenticated', 'public.message_reports', 'select')
       or has_table_privilege('authenticated', 'public.chapter_mutes', 'select')) then
    raise exception 'signed-in players can still write messages or read reports and mutes';
  end if;
  if exists (select 1 from pg_roles where rolname = 'anon')
     and has_table_privilege('anon', 'public.messages', 'select') then
    raise exception 'anon can still read messages';
  end if;
end $$;
