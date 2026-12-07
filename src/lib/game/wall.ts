import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Profile } from "@/lib/types";
import { allow, hiddenFrom, SLOW_DOWN } from "./safety";
import { isModerator, logAction } from "./moderation";
import { isWallReaction, wallTextProblem, WALL_HIDE_AT, WALL_PAGE, WALL_REACTIONS, type WallReaction } from "./wall-rules";
import type { Mark } from "./stairwell";
import type { Grade } from "./stairwell-rules";

type Fail = { ok: false; error: string };
type Result = { ok: true } | Fail;
const fail = (error: string): Fail => ({ ok: false, error });

export type WallKind = "post" | "comment";

export interface Post {
  id: string;
  author_id: string;
  body: string | null;
  mark_id: string | null;
  chapter_id: string | null;
  hidden_at: string | null;
  hidden_by: string | null;
  created_at: string;
}

export interface PostComment {
  id: string;
  post_id: string;
  author_id: string;
  body: string;
  hidden_at: string | null;
  hidden_by: string | null;
  created_at: string;
}

interface ReactionRow { post_id: string; comment_id: string | null; user_id: string; reaction: WallReaction }

export type Tally = Record<WallReaction, number>;
const emptyTally = (): Tally => Object.fromEntries(WALL_REACTIONS.map((r) => [r, 0])) as Tally;

async function chapterOf(userId: string) {
  const { data } = await createAdminClient().from("chapter_members").select("chapter_id").eq("user_id", userId).maybeSingle();
  return (data?.chapter_id as string | undefined) ?? null;
}

async function loadPost(id: string) {
  const { data } = await createAdminClient().from("posts").select("*").eq("id", id).maybeSingle<Post>();
  return data;
}
async function loadComment(id: string) {
  const { data } = await createAdminClient().from("post_comments").select("*").eq("id", id).maybeSingle<PostComment>();
  return data;
}

/** Say something to the club. */
export async function createPost(user: Profile, raw: string): Promise<{ ok: true; id: string } | Fail> {
  const why = wallTextProblem(raw);
  if (why) return fail(why);
  if (!(await allow("post", user.id))) return fail(SLOW_DOWN.post);
  if (!(await allow("post_day", user.id))) return fail(SLOW_DOWN.post_day);
  const { data, error } = await createAdminClient()
    .from("posts")
    .insert({ author_id: user.id, body: raw.trim(), chapter_id: await chapterOf(user.id) })
    .select("id")
    .single();
  if (error || !data) return fail("Couldn't post it. Try again.");
  return { ok: true, id: data.id as string };
}

/** A mark goes on the wall as a post of its own (called when the mark is left). */
export async function postForMark(mark: Pick<Mark, "id" | "author_id" | "chapter_id">) {
  await createAdminClient().from("posts").insert({ author_id: mark.author_id, mark_id: mark.id, chapter_id: mark.chapter_id });
}

/** Comment on any post nobody has hidden, unless one of you blocked the other. */
export async function commentOn(user: Profile, postId: string, raw: string): Promise<{ ok: true; id: string } | Fail> {
  const post = await loadPost(postId);
  if (!post || post.hidden_at) return fail("That post is gone.");
  const why = wallTextProblem(raw);
  if (why) return fail(why);
  if ((await hiddenFrom(user.id)).has(post.author_id)) return fail("You can't comment there.");
  if (!(await allow("comment", user.id))) return fail(SLOW_DOWN.comment);
  if (!(await allow("comment_day", user.id))) return fail(SLOW_DOWN.comment_day);
  const { data, error } = await createAdminClient()
    .from("post_comments")
    .insert({ post_id: post.id, author_id: user.id, body: raw.trim() })
    .select("id")
    .single();
  if (error || !data) return fail("Couldn't send it. Try again.");
  return { ok: true, id: data.id as string };
}

/**
 * One face per fighter per post or comment. The same face again takes it
 * back; another face replaces it.
 */
export async function reactOnWall(user: Profile, target: { kind: WallKind; id: string }, reaction: string): Promise<{ ok: true; mine: WallReaction | null } | Fail> {
  if (!isWallReaction(reaction)) return fail("Pick a reaction.");
  const db = createAdminClient();
  let postId: string;
  let commentId: string | null = null;
  if (target.kind === "comment") {
    const c = await loadComment(target.id);
    if (!c || c.hidden_at) return fail("That comment is gone.");
    postId = c.post_id;
    commentId = c.id;
  } else {
    postId = target.id;
  }
  const post = await loadPost(postId);
  if (!post || post.hidden_at) return fail("That post is gone.");
  if (!(await allow("reaction", user.id))) return fail(SLOW_DOWN.reaction);
  let q = db.from("post_reactions").select("id, reaction").eq("post_id", postId).eq("user_id", user.id);
  q = commentId ? q.eq("comment_id", commentId) : q.is("comment_id", null);
  const { data: had } = await q.maybeSingle();
  if (had && had.reaction === reaction) {
    await db.from("post_reactions").delete().eq("id", had.id);
    return { ok: true, mine: null };
  }
  if (had) {
    await db.from("post_reactions").update({ reaction }).eq("id", had.id);
    return { ok: true, mine: reaction };
  }
  const { error } = await db.from("post_reactions").insert({ post_id: postId, comment_id: commentId, user_id: user.id, reaction });
  return error ? fail("Couldn't send that.") : { ok: true, mine: reaction };
}

async function loadTarget(kind: WallKind, id: string) {
  return kind === "post" ? await loadPost(id) : await loadComment(id);
}
const tableOf = (kind: WallKind) => (kind === "post" ? "posts" : "post_comments");

/** Take back your own post or comment. */
export async function deleteOwn(user: Profile, kind: WallKind, id: string): Promise<Result> {
  const row = await loadTarget(kind, id);
  if (!row) return fail("It's already gone.");
  if (row.author_id !== user.id) return fail("That isn't yours.");
  if (kind === "post" && (row as Post).mark_id) {
    // A fight turn stays with its answers; take it off the wall by hiding the post.
    await createAdminClient().from("posts").update({ hidden_at: new Date().toISOString(), hidden_by: user.id }).eq("id", id);
    return { ok: true };
  }
  await createAdminClient().from(tableOf(kind)).delete().eq("id", id);
  return { ok: true };
}

/**
 * Report a post or comment. It goes to the moderators' reports without
 * saying who sent it, and three different fighters hide it.
 */
export async function reportOnWall(user: Profile, kind: WallKind, id: string): Promise<Result> {
  const row = await loadTarget(kind, id);
  if (!row || row.hidden_at) return fail("It's already gone.");
  if (row.author_id === user.id) return fail("That's your own.");
  if (!(await allow("wall_report", user.id))) return fail(SLOW_DOWN.wall_report);
  const db = createAdminClient();
  const { error } = await db.from("wall_reports").insert({ target_kind: kind, target_id: id, reporter_id: user.id });
  if (error?.code === "23505") return fail("You've already reported it.");
  if (error) return fail("Couldn't send the report. Try again.");
  const text = row.body ?? "(a fight turn)";
  await db.from("reports").insert({ reporter_id: user.id, subject_id: row.author_id, kind: "post", detail: `Wall ${kind} ${id}: ${text}`.slice(0, 500) });
  const { count } = await db.from("wall_reports").select("reporter_id", { count: "exact", head: true }).eq("target_kind", kind).eq("target_id", id);
  if ((count ?? 0) >= WALL_HIDE_AT) await db.from(tableOf(kind)).update({ hidden_at: new Date().toISOString() }).eq("id", id).is("hidden_at", null);
  return { ok: true };
}

export async function hideOnWall(mod: Profile, kind: WallKind, id: string): Promise<Result> {
  if (!isModerator(mod)) return fail("Moderators only.");
  const row = await loadTarget(kind, id);
  if (!row) return fail("It's already gone.");
  if (!row.hidden_at) await createAdminClient().from(tableOf(kind)).update({ hidden_at: new Date().toISOString(), hidden_by: mod.id }).eq("id", id);
  await logAction(mod, "post_hidden", kind, id);
  return { ok: true };
}

export async function restoreOnWall(mod: Profile, kind: WallKind, id: string): Promise<Result> {
  if (!isModerator(mod)) return fail("Moderators only.");
  const row = await loadTarget(kind, id);
  if (!row) return fail("It's already gone.");
  const db = createAdminClient();
  await db.from(tableOf(kind)).update({ hidden_at: null, hidden_by: null }).eq("id", id);
  await db.from("wall_reports").delete().eq("target_kind", kind).eq("target_id", id);
  await logAction(mod, "post_restored", kind, id);
  return { ok: true };
}

/** Moderators: what's hidden on the wall, newest first. Authors taking down their own fight turn aren't listed. */
export async function hiddenOnWall(mod: Profile, limit = 20) {
  if (!isModerator(mod)) return [];
  const db = createAdminClient();
  const [{ data: posts }, { data: comments }] = await Promise.all([
    db.from("posts").select("*").not("hidden_at", "is", null).order("hidden_at", { ascending: false }).limit(limit),
    db.from("post_comments").select("*").not("hidden_at", "is", null).order("hidden_at", { ascending: false }).limit(limit),
  ]);
  const items = [
    ...((posts ?? []) as Post[]).filter((p) => p.hidden_by !== p.author_id).map((p) => ({ kind: "post" as const, id: p.id, author_id: p.author_id, body: p.body ?? "(a fight turn)", hidden_at: p.hidden_at!, hidden_by: p.hidden_by, created_at: p.created_at })),
    ...((comments ?? []) as PostComment[]).map((c) => ({ kind: "comment" as const, id: c.id, author_id: c.author_id, body: c.body, hidden_at: c.hidden_at!, hidden_by: c.hidden_by, created_at: c.created_at })),
  ];
  return items.sort((a, b) => Date.parse(b.hidden_at) - Date.parse(a.hidden_at)).slice(0, limit);
}

export interface WallComment {
  id: string;
  author_id: string;
  /** Empty when the viewer can't read it yet (a fight turn they haven't answered). */
  body: string;
  created_at: string;
  tally: Tally;
  mine: WallReaction | null;
}

export interface WallPost {
  post: Post;
  mark: Mark | null;
  comments: WallComment[];
  /** False on a fight turn the viewer hasn't answered: the comments may give it away. */
  commentsOpen: boolean;
  answered: boolean;
  /** How the viewer's answer to this fight turn was graded, if they answered it. */
  myGrade: Grade | null;
  answers: number;
  tally: Tally;
  mine: WallReaction | null;
}

/**
 * The wall as one fighter sees it: newest first, nothing hidden, nobody
 * either of them blocked. `before` pages back through older posts.
 */
export async function wallFor(viewer: Profile, opts: { chapterId?: string | null; before?: string | null } = {}): Promise<{ posts: WallPost[]; older: string | null }> {
  const db = createAdminClient();
  let q = db.from("posts").select("*").is("hidden_at", null).order("created_at", { ascending: false }).limit(WALL_PAGE + 1);
  if (opts.chapterId) q = q.eq("chapter_id", opts.chapterId);
  if (opts.before) q = q.lt("created_at", opts.before);
  const [{ data: rows }, blocked] = await Promise.all([q, hiddenFrom(viewer.id)]);
  const page = ((rows ?? []) as Post[]);
  const older = page.length > WALL_PAGE ? page[WALL_PAGE - 1].created_at : null;
  const posts = page.slice(0, WALL_PAGE).filter((p) => !blocked.has(p.author_id));
  if (!posts.length) return { posts: [], older };

  const ids = posts.map((p) => p.id);
  const markIds = posts.map((p) => p.mark_id).filter((x): x is string => !!x);
  const [{ data: commentRows }, { data: reactionRows }, { data: markRows }, { data: answerRows }] = await Promise.all([
    db.from("post_comments").select("*").in("post_id", ids).is("hidden_at", null).order("created_at", { ascending: true }),
    db.from("post_reactions").select("post_id, comment_id, user_id, reaction").in("post_id", ids),
    markIds.length ? db.from("marks").select("*").in("id", markIds) : Promise.resolve({ data: [] }),
    markIds.length ? db.from("mark_answers").select("mark_id, fighter_id, grade").in("mark_id", markIds) : Promise.resolve({ data: [] }),
  ]);
  const marks = new Map(((markRows ?? []) as Mark[]).map((m) => [m.id, m]));
  const answers = (answerRows ?? []) as { mark_id: string; fighter_id: string; grade: Grade }[];
  const reactions = (reactionRows ?? []) as ReactionRow[];
  const comments = ((commentRows ?? []) as PostComment[]).filter((c) => !blocked.has(c.author_id));

  const tallyOf = (match: (r: ReactionRow) => boolean) => {
    const t = emptyTally();
    let mine: WallReaction | null = null;
    for (const r of reactions) if (match(r)) {
      t[r.reaction]++;
      if (r.user_id === viewer.id) mine = r.reaction;
    }
    return { tally: t, mine };
  };

  return {
    older,
    posts: posts.map((post) => {
      const mark = post.mark_id ? marks.get(post.mark_id) ?? null : null;
      const theirs = mark ? answers.filter((a) => a.mark_id === mark.id) : [];
      const myGrade = theirs.find((a) => a.fighter_id === viewer.id)?.grade ?? null;
      const answered = !!myGrade;
      const commentsOpen = !mark || mark.author_id === viewer.id || answered;
      const own = tallyOf((r) => r.post_id === post.id && !r.comment_id);
      return {
        post, mark, answered, myGrade, commentsOpen, answers: theirs.length, ...own,
        comments: comments.filter((c) => c.post_id === post.id).map((c) => ({
          id: c.id, author_id: c.author_id, created_at: c.created_at,
          body: commentsOpen || c.author_id === viewer.id ? c.body : "",
          ...tallyOf((r) => r.comment_id === c.id),
        })),
      };
    }),
  };
}

