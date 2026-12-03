import Link from "next/link";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { FighterAvatar } from "@/components/game-ui";
import { challenge } from "@/app/actions/fights";
import { quickFight } from "@/app/actions/social";
import { isOnline } from "@/lib/game/presence";
import { name } from "@/lib/format";
import type { Profile } from "@/lib/types";

/** Your regulars: the people you fight often, one tap from the next one. */
export function RegularsPanel({ regulars, now = Date.now() }: { regulars: Profile[]; now?: number }) {
  return (
    <section aria-labelledby="regulars">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="regulars" className="panel">Your regulars</h2>
        <Link href="/fighters" className="text-sm font-bold underline underline-offset-4 hover:text-p2">Find fighters</Link>
      </div>
      {regulars.length ? (
        <ul className="mt-3 flex gap-3 overflow-x-auto pb-2 [scrollbar-width:thin]">
          {regulars.map((p) => {
            const online = isOnline(p, now);
            return (
              <li key={p.id} className="card-game flex w-36 shrink-0 flex-col items-center gap-1.5 p-3 text-center">
                <Link href={`/fighters/${p.handle}`} className="relative">
                  <FighterAvatar handle={p.handle} face={p.avatar_style} size={48} />
                  {online ? <span title="Around now" className="absolute -bottom-1 -right-1 size-3.5 rounded-full border-2 border-ink" style={{ background: "#12a150" }} /> : null}
                </Link>
                <Link href={`/fighters/${p.handle}`} className="w-full truncate text-sm font-bold hover:text-p2">{name(p)}</Link>
                <ActionForm action={online ? quickFight : challenge} className="w-full">
                  <input type="hidden" name="handle" value={p.handle} />
                  <SubmitButton className="w-full px-2 py-1 text-xs" pending="…">{online ? "Quick fight" : "Challenge"}</SubmitButton>
                </ActionForm>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="card-game mt-3 p-4 text-sm font-medium">
          Fight someone you&apos;d fight again? Tap <strong>Add to your regulars</strong> on their profile and they&apos;ll wait for you here.
        </p>
      )}
    </section>
  );
}
