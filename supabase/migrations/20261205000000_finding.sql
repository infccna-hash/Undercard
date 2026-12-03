-- Undercard: finding people.
--   chapter_requests  ask to join a chapter; its leader accepts or declines.
--                     Invite codes still work and skip the queue.

create table public.chapter_requests (
  id          uuid primary key default gen_random_uuid(),
  chapter_id  uuid not null references public.chapters (id) on delete cascade,
  user_id     uuid not null references public.profiles (id) on delete cascade,
  message     text check (char_length(message) <= 140),
  status      text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'withdrawn')),
  created_at  timestamptz not null default now(),
  decided_at  timestamptz
);
-- One open request per fighter per chapter.
create unique index chapter_requests_one_open on public.chapter_requests (chapter_id, user_id) where status = 'pending';
create index chapter_requests_by_chapter on public.chapter_requests (chapter_id, status);

alter table public.chapter_requests enable row level security;
-- You see your own requests; a leader sees the requests to their chapter. Writes go through the server.
create policy "requests are visible to the asker and the leader" on public.chapter_requests for select to authenticated
  using (
    user_id = auth.uid()
    or exists (select 1 from public.chapters c where c.id = chapter_id and c.leader_id = auth.uid())
  );

-- Searching fighters by handle and name.
create index if not exists profiles_handle_lower on public.profiles (lower(handle));
