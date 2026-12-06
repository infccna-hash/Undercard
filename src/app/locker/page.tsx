import Link from "next/link";
import type { Metadata } from "next";
import { requireFighter } from "@/lib/auth";
import { profilesById } from "@/lib/queries";
import { name, timeAgo } from "@/lib/format";
import { FighterAvatar } from "@/components/game-ui";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { LockerLive } from "@/components/locker-live";
import { messageAction, sendMessageAction } from "@/app/actions/locker";
import { roomFor } from "@/lib/game/locker";
import { MESSAGE_DAYS, MESSAGE_MAX } from "@/lib/game/locker-rules";

export const metadata: Metadata = { title: "Locker Room" };

/** Your chapter's room. Members only; it forgets after two weeks. */
export default async function Locker() {
  const { supabase, profile: me } = await requireFighter();
  const room = await roomFor(me);
  if (!room) {
    return (
      <div className="mx-auto max-w-xl space-y-4">
        <h1 className="display-pop text-5xl">Locker Room</h1>
        <p className="card-game p-4 font-medium">Every chapter has a locker room, and only its members get in. Join one, or start your own.</p>
        <Link href="/chapters" className="btn inline-block">Find a chapter</Link>
      </div>
    );
  }
  const { data: chapter } = await supabase.from("chapters").select("name, slug").eq("id", room.chapterId).maybeSingle();
  const people = await profilesById(supabase, room.messages.map((m) => m.author_id));

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <LockerLive chapterId={room.chapterId} />
      <header>
        <h1 className="display-pop text-5xl">Locker Room</h1>
        <p className="mt-2 font-medium text-muted">
          <Link href={`/chapters/${chapter?.slug ?? ""}`} className="font-bold text-ink hover:text-p2">{chapter?.name ?? "Your chapter"}</Link>, members only.
          Messages go after {MESSAGE_DAYS} days. No links, numbers or deals.
        </p>
      </header>

      <ol className="space-y-2" aria-label="Messages">
        {room.messages.length ? (
          room.messages.map((m) => {
            const p = people.get(m.author_id);
            const mine = m.author_id === me.id;
            return (
              <li key={m.id} className={`card-game flex gap-3 p-3 ${mine ? "bg-volt-soft" : ""}`}>
                <FighterAvatar handle={p?.handle ?? "?"} face={p?.avatar_style} size={34} />
                <div className="min-w-0 flex-1">
                  <p className="text-sm">
                    <Link href={`/fighters/${p?.handle}`} className="font-bold hover:text-p2">{name(p)}</Link>{" "}
                    <span className="text-xs font-bold text-muted">{timeAgo(m.created_at)}</span>
                  </p>
                  <p className="whitespace-pre-wrap break-words font-medium">{m.body}</p>
                  {!mine ? (
                    <div className="mt-1 flex flex-wrap gap-3 text-xs font-bold text-muted">
                      <MessageButton id={m.id} what="report" label="Report" />
                      {room.leader ? <MessageButton id={m.id} what="hide" label="Hide" /> : null}
                      {room.leader ? <MessageButton id={m.id} what="mute" label="Mute for a day" userId={m.author_id} /> : null}
                    </div>
                  ) : null}
                </div>
              </li>
            );
          })
        ) : (
          <li className="card-game p-4 font-medium text-muted">Quiet in here. Say something.</li>
        )}
      </ol>

      {room.mutedUntil ? (
        <p className="card-game p-3 font-bold">Your leader muted you until {new Date(room.mutedUntil).toUTCString().slice(17, 22)} UTC. You can still read.</p>
      ) : (
        <ActionForm action={sendMessageAction} className="card-game space-y-2 p-3">
          <label htmlFor="body" className="label">Say something</label>
          <textarea id="body" name="body" required maxLength={MESSAGE_MAX} rows={2} className="field w-full" />
          <SubmitButton pending="Sending…">Send</SubmitButton>
        </ActionForm>
      )}
    </div>
  );
}

function MessageButton({ id, what, label, userId }: { id: string; what: string; label: string; userId?: string }) {
  return (
    <ActionForm action={messageAction}>
      <input type="hidden" name="message_id" value={id} />
      <input type="hidden" name="what" value={what} />
      {userId ? <input type="hidden" name="user_id" value={userId} /> : null}
      <button className="hover:text-p2">{label}</button>
    </ActionForm>
  );
}
