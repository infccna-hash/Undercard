"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useT } from "@/lib/i18n/client";
import { FighterAvatar } from "@/components/game-ui";

interface Hit {
  handle: string;
  name: string;
  respect: number;
  wins: number;
  losses: number;
  online: boolean;
  avatar_style?: number;
}

/**
 * A handle field that suggests fighters as you type: by handle or by name,
 * best matches first, with who's around right now. Arrow keys and Enter pick;
 * typing a full handle still works without picking.
 */
export function FighterPicker({
  name = "handle",
  id,
  placeholder,
  required = true,
  defaultValue = "",
  onPick,
  goToProfile = false,
}: {
  name?: string;
  id?: string;
  placeholder?: string;
  required?: boolean;
  defaultValue?: string;
  onPick?: (handle: string) => void;
  /** Picking a suggestion opens that fighter's page instead of filling the field. */
  goToProfile?: boolean;
}) {
  const router = useRouter();
  const t = useT();
  const auto = useId();
  const inputId = id ?? auto;
  const listId = `${inputId}-list`;
  const [value, setValue] = useState(defaultValue);
  const [hits, setHits] = useState<Hit[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [loading, setLoading] = useState(false);
  const seq = useRef(0);
  const wrap = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const q = value.trim().replace(/^@/, "");
    const mine = ++seq.current;
    setLoading(true);
    const t = window.setTimeout(async () => {
      try {
        const res = await fetch(`/api/fighters/search?q=${encodeURIComponent(q)}`);
        const json = (await res.json()) as { fighters?: Hit[] };
        if (mine === seq.current) {
          setHits(json.fighters ?? []);
          setActive(-1);
        }
      } catch {
        if (mine === seq.current) setHits([]);
      } finally {
        if (mine === seq.current) setLoading(false);
      }
    }, 140);
    return () => window.clearTimeout(t);
  }, [value, open]);

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  const pick = (h: Hit) => {
    setValue(`@${h.handle}`);
    setOpen(false);
    onPick?.(h.handle);
    if (goToProfile) router.push(`/fighters/${h.handle}`);
  };

  return (
    <div ref={wrap} className="relative">
      <input
        id={inputId}
        name={name}
        value={value}
        required={required}
        placeholder={placeholder ?? t("callout.placeholder")}
        autoCapitalize="off"
        autoComplete="off"
        spellCheck={false}
        role="combobox"
        aria-expanded={open && hits.length > 0}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
        className="field"
        onFocus={() => setOpen(true)}
        onChange={(e) => {
          setValue(e.target.value);
          setOpen(true);
        }}
        onKeyDown={(e) => {
          if (!open || !hits.length) return;
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setActive((a) => (a + 1) % hits.length);
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((a) => (a <= 0 ? hits.length - 1 : a - 1));
          } else if (e.key === "Enter" && active >= 0) {
            e.preventDefault();
            pick(hits[active]);
          } else if (e.key === "Escape") {
            setOpen(false);
          }
        }}
      />
      {open && (hits.length > 0 || (!loading && value.trim().length > 1)) ? (
        <ul
          id={listId}
          role="listbox"
          className="absolute inset-x-0 top-full z-30 mt-1 max-h-80 overflow-auto rounded-xl border-[3px] border-ink bg-card py-1"
          style={{ boxShadow: "4px 4px 0 #000" }}
        >
          {hits.length ? (
            hits.map((h, i) => (
              <li
                key={h.handle}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === active}
                onMouseDown={(e) => {
                  e.preventDefault();
                  pick(h);
                }}
                onMouseEnter={() => setActive(i)}
                className={`flex cursor-pointer items-center gap-2.5 px-2.5 py-1.5 ${i === active ? "bg-volt-soft" : ""}`}
              >
                <span className="relative shrink-0">
                  <FighterAvatar handle={h.handle} face={h.avatar_style} size={32} />
                  {h.online ? <span aria-label="around now" className="absolute -bottom-0.5 -right-0.5 size-3 rounded-full border-2 border-ink" style={{ background: "#12a150" }} /> : null}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-bold leading-tight">{h.name}</span>
                  <span className="block truncate text-xs font-semibold text-muted">@{h.handle}</span>
                </span>
                <span className="shrink-0 text-right text-xs font-bold tabular-nums">
                  {h.respect}
                  <span className="block font-semibold text-muted">{h.wins}–{h.losses}</span>
                </span>
              </li>
            ))
          ) : (
            <li className="px-3 py-2 text-sm font-medium text-muted">{t("fighters.noOne")}</li>
          )}
        </ul>
      ) : null}
    </div>
  );
}
