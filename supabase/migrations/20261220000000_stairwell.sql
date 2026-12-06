-- Undercard: the Stairwell, the club's wall.
--
-- A mark is one turn of a fight its author played, frozen before they acted:
-- the board, both fighters' skills and styles, the week's rule, and what they
-- actually played. It carries one caption from a fixed list (no free text).
-- Others answer with what they would have played; the server grades it.
-- Marks fade after 7 days unless five different fighters answer them, which
-- carves them (carved_at) onto the author's profile for good.
--
-- Everything is written by the server (service role). Signed-in players read
-- marks, as they read fights; anon reads nothing. An answer's row is readable
-- only by the fighter who gave it, the mark's author, and fighters who have
-- answered the same mark: nobody can look up the others' moves first. Counts
-- and grades for everyone else come from the server, without plans.

create table public.marks (
  id          uuid primary key default gen_random_uuid(),
  author_id   uuid not null references public.profiles (id) on delete cascade,
  fight_id    uuid not null references public.fights (id) on delete cascade,
  turn        integer not null check (turn >= 1),
  side        text not null check (side in ('a', 'b')),
  board       jsonb not null,
  setup       jsonb not null,
  played      text[] not null,
  caption     text not null check (char_length(caption) <= 40),
  chapter_id  uuid references public.chapters (id) on delete set null,
  carved_at   timestamptz,
  created_at  timestamptz not null default now(),
  unique (fight_id, turn)
);
create index marks_recent_idx on public.marks (created_at desc);
create index marks_author_idx on public.marks (author_id, created_at desc);
create index marks_chapter_idx on public.marks (chapter_id, created_at desc);

create table public.mark_answers (
  mark_id    uuid not null references public.marks (id) on delete cascade,
  fighter_id uuid not null references public.profiles (id) on delete cascade,
  plan       text[] not null,
  grade      text not null check (grade in ('best', 'sharp', 'solid', 'off')),
  counts     boolean not null default true,
  created_at timestamptz not null default now(),
  primary key (mark_id, fighter_id)
);
create index mark_answers_fighter_idx on public.mark_answers (fighter_id, created_at desc);

alter table public.marks enable row level security;
alter table public.mark_answers enable row level security;
create policy "marks are visible to fighters" on public.marks for select to authenticated using (true);

-- True when the signed-in fighter wrote this mark or has answered it. Security
-- definer so the policy below can look at mark_answers without recursing.
create function public.can_see_mark_answers(p_mark uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.marks m where m.id = p_mark and m.author_id = auth.uid())
      or exists (select 1 from public.mark_answers a where a.mark_id = p_mark and a.fighter_id = auth.uid());
$$;
revoke all on function public.can_see_mark_answers(uuid) from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    grant execute on function public.can_see_mark_answers(uuid) to authenticated;
  end if;
end $$;

create policy "mark answers are visible once you have answered" on public.mark_answers for select to authenticated
  using (fighter_id = auth.uid() or public.can_see_mark_answers(mark_id));

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on public.marks, public.mark_answers from anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    revoke insert, update, delete on public.marks, public.mark_answers from authenticated;
  end if;
end $$;

-- Proof, not intent.
do $$
begin
  if to_regclass('public.marks') is null or to_regclass('public.mark_answers') is null then
    raise exception 'stairwell tables are missing';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated')
     and (has_table_privilege('authenticated', 'public.marks', 'insert')
       or has_table_privilege('authenticated', 'public.mark_answers', 'insert')
       or has_table_privilege('authenticated', 'public.marks', 'update')) then
    raise exception 'signed-in players can still write the stairwell';
  end if;
  if exists (select 1 from pg_roles where rolname = 'anon')
     and has_table_privilege('anon', 'public.marks', 'select') then
    raise exception 'anon can still read marks';
  end if;
  if exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'mark_answers' and qual = 'true') then
    raise exception 'mark answers are still open to every fighter';
  end if;
end $$;
