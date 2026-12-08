"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { FighterAvatar } from "@/components/game-ui";
import { useT } from "@/lib/i18n/client";

export interface DockPerson { handle: string; name: string; face: number | null; doing: string }
export type DockRegular = DockPerson & { here: boolean };

/** Screens that need every pixel on a phone: the rail folds to a tab there. */
const TIGHT = [/^\/fights\/[^/]+/, /^\/stairwell\/[^/]+/, /^\/puzzle/];

function Row({ p, online }: { p: DockPerson; online: boolean }) {
  const t = useT();
  return (
    <li className={`flex items-center gap-2.5 ${online ? "" : "opacity-80"}`}>
      <Link href={`/fighters/${p.handle}`} className="relative shrink-0" aria-label={p.name}>
        <FighterAvatar handle={p.handle} face={p.face} size={36} />
        {online ? <span aria-hidden className="absolute -bottom-0.5 -right-0.5 size-3 rounded-full border-2 border-card bg-win" /> : null}
      </Link>
      <Link href={`/fighters/${p.handle}`} className="min-w-0 flex-1 leading-tight hover:text-p2">
        <span className="block truncate text-sm font-bold">{p.name}</span>
        <span className="block truncate text-xs font-medium text-muted">{p.doing}</span>
      </Link>
      {online ? (
        <Link href={`/fighters/${p.handle}`} className="shrink-0 rounded-lg border-2 border-ink bg-volt px-2 py-1 text-xs font-black hover:bg-p2 hover:text-white">
          {t("dock.fight")}
        </Link>
      ) : null}
    </li>
  );
}

function List({ online, recent, regulars }: { online: DockPerson[]; recent: DockPerson[]; regulars: DockRegular[] }) {
  const t = useT();
  return (
    <>
      {regulars.length ? (
        <>
          <h3 className="text-xs font-bold text-muted">{t("dock.regulars")}</h3>
          <ul className="space-y-2.5">{regulars.map((p) => <Row key={p.handle} p={p} online={p.here} />)}</ul>
        </>
      ) : null}
      <h3 className="text-xs font-bold text-muted">{t("dock.here")}</h3>
      {online.length ? (
        <ul className="space-y-2.5">{online.map((p) => <Row key={p.handle} p={p} online />)}</ul>
      ) : (
        <p className="text-sm font-medium text-muted">{t("dock.nobody")}</p>
      )}
      {recent.length ? (
        <>
          <h3 className="pt-1 text-xs font-bold text-muted">{t("dock.earlier")}</h3>
          <ul className="space-y-2.5">{recent.map((p) => <Row key={p.handle} p={p} online={false} />)}</ul>
        </>
      ) : null}
      <Link href="/fighters" className="btn-link block pt-1 text-sm font-bold">{t("dock.find")}</Link>
    </>
  );
}

export function PlayersDock({ online, recent, regulars = [] }: { online: DockPerson[]; recent: DockPerson[]; regulars?: DockRegular[] }) {
  const t = useT();
  const path = usePathname();
  const tight = TIGHT.some((re) => re.test(path));
  const [drawer, setDrawer] = useState(false);
  const [folded, setFolded] = useState(tight);
  useEffect(() => { setDrawer(false); setFolded(tight); }, [path, tight]);
  useEffect(() => {
    if (!drawer) return;
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setDrawer(false);
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [drawer]);

  const count = online.length;
  return (
    <>
      {/* Laptop: a column beside the page. */}
      <aside aria-label={t("dock.inClubLabel")} className="hidden w-64 shrink-0 lg:block">
        <div className="card-game sticky top-28 max-h-[calc(100dvh-8rem)] space-y-2.5 overflow-y-auto p-3.5">
          <div className="flex items-center justify-between">
            <h2 className="game text-lg">{t("dock.inClub")}</h2>
            <span className="text-xs font-bold text-win">{t("dock.count", { n: count })}</span>
          </div>
          <List online={online} recent={recent} regulars={regulars} />
        </div>
      </aside>

      {/* Phone and tablet: faces on the right edge, or a tab where the screen is tight.
          A phone gets a slim pill that only nudges the page (24px); a tablet gets the full rail. */}
      {folded ? (
        <button
          type="button"
          onClick={() => setFolded(false)}
          aria-label={t("dock.show", { n: count })}
          className="fixed right-0 top-1/2 z-20 flex -translate-y-1/2 flex-col items-center gap-1 rounded-s-xl border-[3px] border-e-0 border-ink bg-card px-1 py-2 text-xs font-black lg:hidden"
        >
          <span aria-hidden className="size-2.5 rounded-full bg-win" />
          {count}
        </button>
      ) : (
        <>
          <nav
            aria-label={t("dock.hereLabel")}
            data-rail="pill"
            className="fixed right-0 top-1/2 z-20 flex w-10 -translate-y-1/2 flex-col items-center gap-1.5 rounded-s-2xl border-[3px] border-e-0 border-ink bg-card py-2 sm:hidden"
            style={{ boxShadow: "-2px 3px 0 #000" }}
          >
            <span className="text-center text-[11px] font-black leading-none text-win">{count}</span>
            {online.slice(0, 4).map((p) => (
              <button key={p.handle} type="button" onClick={() => setDrawer(true)} aria-label={`${p.name}, ${p.doing}`} className="relative shrink-0">
                <FighterAvatar handle={p.handle} face={p.face} size={30} />
                <span aria-hidden className="absolute -bottom-0.5 -right-0.5 size-2.5 rounded-full border-2 border-card bg-win" />
              </button>
            ))}
            <button type="button" onClick={() => setDrawer(true)} aria-label={t("dock.every")} className="flex size-7 shrink-0 items-center justify-center rounded-full border-2 border-ink bg-volt text-sm font-black">›</button>
            {tight ? (
              <button type="button" onClick={() => setFolded(true)} aria-label={t("dock.fold")} className="text-[10px] font-bold underline">{t("dock.hide")}</button>
            ) : null}
          </nav>
          <nav
            aria-label={t("dock.hereLabel")}
            data-rail="open"
            className="fixed bottom-0 right-0 top-0 z-20 hidden w-[58px] flex-col items-center gap-2.5 overflow-y-auto border-s-[3px] border-ink bg-card pb-4 pt-28 [scrollbar-width:none] sm:flex lg:hidden"
          >
            <span className="text-center text-[11px] font-black leading-tight text-win">{t("dock.count", { n: count })}</span>
            {online.map((p) => (
              <button key={p.handle} type="button" onClick={() => setDrawer(true)} aria-label={`${p.name}, ${p.doing}`} className="relative shrink-0">
                <FighterAvatar handle={p.handle} face={p.face} size={42} />
                <span aria-hidden className="absolute bottom-0.5 right-0.5 size-3 rounded-full border-2 border-card bg-win" />
              </button>
            ))}
            <button type="button" onClick={() => setDrawer(true)} aria-label={t("dock.every")} className="flex size-10 shrink-0 items-center justify-center rounded-full border-2 border-ink bg-volt font-black">›</button>
            {tight ? (
              <button type="button" onClick={() => setFolded(true)} aria-label={t("dock.fold")} className="mt-auto text-xs font-bold underline">{t("dock.hide")}</button>
            ) : null}
          </nav>
        </>
      )}

      {drawer ? (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-label={t("dock.inClubLabel")}>
          <button type="button" aria-label={t("dock.close")} onClick={() => setDrawer(false)} className="absolute inset-0 bg-ink/30" />
          <div className="absolute bottom-0 right-0 top-0 w-72 max-w-[85vw] space-y-2.5 overflow-y-auto border-s-[3px] border-ink bg-card p-4">
            <div className="flex items-center justify-between">
              <h2 className="game text-lg">{t("dock.inClub")}</h2>
              <button type="button" onClick={() => setDrawer(false)} aria-label={t("dock.close")} className="flex size-10 items-center justify-center rounded-lg border-2 border-ink font-black">×</button>
            </div>
            <List online={online} recent={recent} regulars={regulars} />
          </div>
        </div>
      ) : null}
    </>
  );
}
