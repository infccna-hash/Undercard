"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { FighterAvatar } from "@/components/game-ui";
import { commentOnPost, reactOnPost, wallAction } from "@/app/actions/wall";
import { useT } from "@/lib/i18n/client";
import { localizeMessage } from "@/lib/i18n/messages";
import { orbitSlots, POST_MAX, REACTION_FACE, WALL_REACTIONS, type WallReaction } from "@/lib/game/wall-rules";

export interface OrbitPerson { handle: string; name: string; face: number | null }
export type OrbitTally = Record<WallReaction, number>;
export interface OrbitComment { id: string; author: OrbitPerson; body: string; ago: string; tally: OrbitTally; mine: WallReaction | null; own: boolean }
export interface OrbitMark { href: string; caption: string; turn: number; opponent: string; answers: number; answered: string | null; isAuthor: boolean; carved: boolean }

/** Dots on the ring before the rest fold into "+N". */
const MAX_DOTS = 11;
/** How long a hovered comment stays open after the pointer leaves it. */
const LINGER_MS = 250;

/**
 * A post on the wall: the post is the circle in the middle, each comment is
 * a dot orbiting it. With a mouse, hovering a dot opens the comment and it
 * closes a moment after the pointer leaves the dot and the bubble. On a
 * touch screen there is no hover: tap a dot to open it, tap anywhere else
 * (or the same dot) to close. The "+" dot writes a comment.
 */
export function OrbitPost(props: {
  postId: string;
  author: OrbitPerson;
  body: string | null;
  ago: string;
  mark: OrbitMark | null;
  comments: OrbitComment[];
  commentsOpen: boolean;
  tally: OrbitTally;
  mine: WallReaction | null;
  own: boolean;
  moderator: boolean;
}) {
  const { postId, author, body, ago, mark, comments, commentsOpen, own, moderator } = props;
  const router = useRouter();
  const [open, setOpen] = useState<string | null>(null); // comment id, "new", "more" or "body"
  const [tally, setTally] = useState(props.tally);
  const [mine, setMine] = useState(props.mine);
  const [note, setNote] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [pending, start] = useTransition();
  const t = useT();
  const box = useRef<HTMLDivElement>(null);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => setTally(props.tally), [props.tally]);
  useEffect(() => setMine(props.mine), [props.mine]);

  // Tap or click outside the orbit closes whatever is open; so does Escape.
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(null);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(null);
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const hold = () => window.clearTimeout(timer.current);
  const linger = (e: React.PointerEvent) => {
    if (e.pointerType !== "mouse" || open === "new") return;
    hold();
    timer.current = window.setTimeout(() => setOpen(null), LINGER_MS);
  };
  const hover = (id: string) => (e: React.PointerEvent) => {
    if (e.pointerType !== "mouse" || open === "new") return;
    hold();
    setOpen(id);
  };
  const toggle = (id: string) => () => {
    hold();
    setOpen((o) => (o === id ? null : id));
  };

  const shown = comments.slice(0, MAX_DOTS);
  const extra = comments.length - shown.length;
  const slots = orbitSlots(shown.length + 1 + (extra > 0 ? 1 : 0));
  const at = (k: number) => ({ left: `${slots[k].x * 100}%`, top: `${slots[k].y * 100}%` });
  const openIndex = shown.findIndex((c) => c.id === open);
  const anchor = openIndex >= 0 ? slots[openIndex] : open === "new" ? slots[shown.length] : open === "more" && extra > 0 ? slots[shown.length + 1] : { x: 0.5, y: 0.5 };
  const bubblePlace: React.CSSProperties = {
    left: `clamp(0px, calc(${anchor.x * 100}% - 7.5rem), calc(100% - 15rem))`,
    ...(anchor.y < 0.5 ? { top: `calc(${anchor.y * 100}% + 1.5rem)` } : { bottom: `calc(${(1 - anchor.y) * 100}% + 1.5rem)` }),
  };

  const react = (kind: "post" | "comment", id: string, r: WallReaction) =>
    start(async () => {
      if (kind === "post") {
        // Show it at once; the server's answer settles it.
        const before = { tally, mine };
        const next = { ...tally };
        if (mine) next[mine]--;
        if (mine !== r) next[r]++;
        setTally(next);
        setMine(mine === r ? null : r);
        const res = await reactOnPost(kind, id, r);
        if (!res.ok) {
          setTally(before.tally);
          setMine(before.mine);
          setNote(res.error ?? t("post.couldntSend"));
        }
      } else {
        const res = await reactOnPost(kind, id, r);
        if (!res.ok) setNote(res.error ?? t("post.couldntSend"));
        router.refresh();
      }
    });

  const act = (what: string, kind: "post" | "comment", id: string) =>
    start(async () => {
      const res = await wallAction(what, kind, id);
      setNote(res.ok ? res.note ?? null : res.error ?? t("post.couldntDo"));
      setOpen(null);
      router.refresh();
    });

  const send = () =>
    start(async () => {
      const res = await commentOnPost(postId, draft);
      if (!res.ok) return setNote(res.error ?? t("post.couldntSendIt"));
      setDraft("");
      setNote(null);
      setOpen(null);
      router.refresh();
    });

  const long = (body?.length ?? 0) > 80;
  // Sized to the orbit (container units), so the circle holds its text on a 320px phone and a laptop alike.
  const textSize = !body ? "" : body.length < 30 ? "text-[clamp(0.9rem,5.4cqw,1.125rem)]" : body.length < 60 ? "text-[clamp(0.8rem,4.6cqw,1rem)]" : "text-[clamp(0.75rem,4cqw,0.875rem)]";
  const openComment = openIndex >= 0 ? shown[openIndex] : null;
  const total = WALL_REACTIONS.reduce((n, r) => n + tally[r], 0);

  return (
    <article className="card-game flex flex-col items-center gap-2.5 p-3" aria-label={t("post.by", { name: author.name })}>
      <div ref={box} className="@container relative aspect-square w-full max-w-[380px]">
        <div aria-hidden className="absolute inset-[5%] rounded-full border-2 border-dashed border-line" />

        <div
          className={`absolute inset-[18%] flex flex-col items-center justify-center gap-1.5 overflow-hidden rounded-full border-[3px] border-ink p-[7%] text-center ${mark ? "border-dashed bg-volt-soft" : "bg-card"}`}
          style={{ boxShadow: "5px 5px 0 #000" }}
        >
          <Link href={`/fighters/${author.handle}`} className="flex items-center gap-1.5 hover:text-p2">
            <FighterAvatar handle={author.handle} face={author.face} size={26} />
            <span className="min-w-0 text-start leading-tight">
              <span className="block max-w-[34cqw] truncate text-[clamp(0.75rem,3.8cqw,0.875rem)] font-bold">{author.name}</span>
              <span className="block text-xs font-medium text-muted">{ago}</span>
            </span>
          </Link>
          {mark ? (
            <>
              <p className="game text-[clamp(0.75rem,4cqw,0.875rem)] leading-tight">&ldquo;{mark.caption}&rdquo;</p>
              <p className="line-clamp-1 text-xs font-medium text-muted">{t("post.turnVs", { turn: mark.turn, name: mark.opponent })}</p>
              <Link href={mark.href} className={`chip whitespace-nowrap px-2 py-0.5 text-xs ${mark.answered || mark.isAuthor ? "bg-ink text-paper" : "bg-p2 text-white"}`}>
                {mark.isAuthor ? (mark.answers === 1 ? t("post.answers.one") : t("post.answers", { n: mark.answers })) : mark.answered ? t("post.youAnswered", { grade: mark.answered }) : t("post.answer")}
              </Link>
            </>
          ) : (
            <>
              <p className={`line-clamp-3 @[340px]:line-clamp-4 whitespace-pre-wrap break-words font-medium leading-snug [text-wrap:balance] ${textSize}`}>{body}</p>
              {long ? (
                <button type="button" onClick={toggle("body")} className="text-xs font-bold underline">{t("post.readAll")}</button>
              ) : null}
            </>
          )}
        </div>

        {shown.map((c, k) => {
          const on = open === c.id;
          const locked = !c.body;
          return (
            <button
              key={c.id}
              type="button"
              aria-label={t("post.commentFrom", { name: c.author.name })}
              aria-expanded={on}
              onPointerEnter={hover(c.id)}
              onPointerLeave={linger}
              onClick={toggle(c.id)}
              className={`absolute flex size-9 -translate-x-1/2 -translate-y-1/2 items-center justify-center overflow-hidden rounded-full border-2 bg-volt-soft transition-transform hover:scale-125 focus-visible:scale-125 motion-reduce:transition-none ${on ? "z-10 scale-125 border-[3px] border-volt ring-[3px] ring-ink" : "border-ink"} ${locked ? "opacity-60 grayscale" : ""}`}
              style={{ ...at(k), boxShadow: on ? undefined : "2px 2px 0 #000" }}
            >
              <FighterAvatar handle={c.author.handle} face={c.author.face} size={34} bare />
            </button>
          );
        })}
        <button
          type="button"
          aria-label={t("post.write")}
          aria-expanded={open === "new"}
          onClick={toggle("new")}
          className="absolute flex size-9 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 border-dashed border-ink bg-volt-soft text-lg font-black hover:scale-125 hover:bg-volt"
          style={at(shown.length)}
        >
          +
        </button>
        {extra > 0 ? (
          <button
            type="button"
            aria-label={t("post.moreComments", { n: extra })}
            aria-expanded={open === "more"}
            onClick={toggle("more")}
            className="absolute flex size-9 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 border-ink bg-card text-xs font-black hover:scale-125"
            style={{ ...at(shown.length + 1), boxShadow: "2px 2px 0 #000" }}
          >
            +{extra}
          </button>
        ) : null}

        {open ? (
          <div
            role="dialog"
            aria-label={open === "new" ? t("post.write") : t("post.comment")}
            onPointerEnter={hold}
            onPointerLeave={linger}
            className="absolute z-20 w-60 rounded-2xl border-[3px] border-ink bg-card p-3 text-start motion-safe:animate-[pop_.14s_ease-out]"
            style={{ ...bubblePlace, boxShadow: "4px 4px 0 #000" }}
          >
            {openComment ? (
              <CommentBody c={openComment} commentsOpen={commentsOpen} pending={pending} moderator={moderator}
                onReact={(r) => react("comment", openComment.id, r)} onAct={(what) => act(what, "comment", openComment.id)} />
            ) : open === "new" ? (
              <form onSubmit={(e) => { e.preventDefault(); send(); }} className="space-y-2">
                <label htmlFor={`c-${postId}`} className="text-sm font-bold">{t("post.yourComment")}</label>
                <textarea id={`c-${postId}`} autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={POST_MAX} rows={3}
                  className="field w-full resize-none text-base" placeholder={mark && !commentsOpen ? t("post.placeholderLocked") : t("post.placeholder")} />
                <div className="flex items-center gap-2">
                  <span className="flex-1 text-xs font-medium text-muted">{draft.length}/{POST_MAX}</span>
                  <button type="button" onClick={() => setOpen(null)} className="btn-quiet px-3 py-1.5 text-sm">{t("post.cancel")}</button>
                  <button type="submit" disabled={pending || !draft.trim()} className="btn px-3 py-1.5 text-sm">{pending ? "…" : t("post.send")}</button>
                </div>
              </form>
            ) : open === "more" ? (
              <ul className="max-h-64 space-y-2 overflow-y-auto">
                {comments.slice(MAX_DOTS).map((c) => (
                  <li key={c.id} className="border-b border-line pb-2 last:border-0">
                    <CommentBody c={c} commentsOpen={commentsOpen} pending={pending} moderator={moderator}
                      onReact={(r) => react("comment", c.id, r)} onAct={(what) => act(what, "comment", c.id)} />
                  </li>
                ))}
              </ul>
            ) : open === "body" ? (
              <p className="max-h-64 overflow-y-auto whitespace-pre-wrap break-words font-medium">{body}</p>
            ) : null}
          </div>
        ) : null}
      </div>

      <div className="flex flex-wrap justify-center gap-1 sm:gap-1.5" role="group" aria-label={t("post.react")}>
        {WALL_REACTIONS.map((r) => (
          <button key={r} type="button" disabled={pending} onClick={() => react("post", postId, r)} aria-pressed={mine === r}
            className={`min-h-9 rounded-full border-2 border-ink px-2 py-1 text-xs font-bold sm:px-2.5 sm:text-sm ${mine === r ? "bg-volt" : "bg-card hover:bg-volt-soft"}`}>
            <span aria-hidden>{REACTION_FACE[r]}</span> <span className="tabular-nums">{tally[r]}</span>
            <span className="sr-only">{r}</span>
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-xs font-medium text-muted">
        <span>
          {comments.length ? (comments.length === 1 ? t("post.comments.one") : t("post.comments", { n: comments.length })) : t("post.noComments")}
          {total ? (total === 1 ? t("post.reactions.one") : t("post.reactions", { n: total })) : ""}
        </span>
        {mark && !commentsOpen && comments.length ? <span>{t("post.openOnAnswer")}</span> : null}
        {own ? <button type="button" onClick={() => act("delete", "post", postId)} className="underline hover:text-ink">{mark ? t("post.takeDown") : t("post.delete")}</button> : null}
        {!own ? <button type="button" onClick={() => act("report", "post", postId)} className="underline hover:text-ink">{t("post.report")}</button> : null}
        {moderator && !own ? <button type="button" onClick={() => act("hide", "post", postId)} className="underline hover:text-ink">{t("post.hide")}</button> : null}
      </div>
      {note ? <p role="status" className="text-sm font-medium text-blood">{localizeMessage(t.locale, note)}</p> : null}
    </article>
  );
}

function CommentBody({ c, commentsOpen, pending, moderator, onReact, onAct }: {
  c: OrbitComment; commentsOpen: boolean; pending: boolean; moderator: boolean;
  onReact: (r: WallReaction) => void; onAct: (what: string) => void;
}) {
  const t = useT();
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <FighterAvatar handle={c.author.handle} face={c.author.face} size={26} />
        <Link href={`/fighters/${c.author.handle}`} className="min-w-0 flex-1 truncate text-sm font-bold hover:text-p2">{c.author.name}</Link>
        <span className="shrink-0 text-xs font-medium text-muted">{c.ago}</span>
      </div>
      {c.body ? (
        <p className="whitespace-pre-wrap break-words text-[15px] font-medium leading-snug">{c.body}</p>
      ) : (
        <p className="text-sm font-medium text-muted">{commentsOpen ? "" : t("post.answerFirst")}</p>
      )}
      {c.body ? (
        <div className="flex flex-wrap items-center gap-1">
          {WALL_REACTIONS.map((r) => (
            <button key={r} type="button" disabled={pending} onClick={() => onReact(r)} aria-pressed={c.mine === r}
              className={`min-h-8 rounded-full border-2 border-ink px-1.5 text-xs font-bold ${c.mine === r ? "bg-volt" : "bg-card hover:bg-volt-soft"}`}>
              <span aria-hidden>{REACTION_FACE[r]}</span>{c.tally[r] ? ` ${c.tally[r]}` : ""}
              <span className="sr-only">{r}</span>
            </button>
          ))}
        </div>
      ) : null}
      <div className="flex gap-3 text-xs font-medium text-muted">
        {c.own ? <button type="button" onClick={() => onAct("delete")} className="underline hover:text-ink">{t("post.delete")}</button> : <button type="button" onClick={() => onAct("report")} className="underline hover:text-ink">{t("post.report")}</button>}
        {moderator && !c.own ? <button type="button" onClick={() => onAct("hide")} className="underline hover:text-ink">{t("post.hide")}</button> : null}
      </div>
    </div>
  );
}
