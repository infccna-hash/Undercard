/**
 * Why a fight went the way it did, from its logged beats: what each side
 * dealt, where the big damage came from, the blow that ended it and any
 * head start one side had. Pure: story.test.ts.
 */
import type { Action, Side } from "./ring.ts";

export interface StoryBeat {
  turn: number | null;
  actor: Side | null;
  move_a: string;
  move_b: string;
  damage_to_a: number;
  damage_to_b: number;
  tags: { kind: string }[];
}

export type Source = "counter" | "combo" | "open" | "ropes" | "trap" | "heavy" | "grapple" | "other";

export interface SideStory {
  dealt: number;
  hits: number;
  biggest: { action: Action; damage: number; turn: number } | null;
  /** Damage dealt, split by what made it hurt. */
  bySource: Record<Source, number>;
  guarded: number; // hits that landed into this side's guard (they soaked some)
}

export interface FightStory {
  a: SideStory;
  b: SideStory;
  /** Health each side ended on, and the furthest behind each one ever was (health share, 0..1). */
  endHp: { a: number; b: number };
  worstGap: { a: number; b: number };
  combos: { a: number; b: number };
  finisher: { side: Side; action: Action; damage: number; turn: number; trap: boolean } | null;
  /** Health each side started with (bruises take it away). */
  startHp: { a: number; b: number };
  turns: number;
}

const empty = (): SideStory => ({ dealt: 0, hits: 0, biggest: null, guarded: 0, bySource: { counter: 0, combo: 0, open: 0, ropes: 0, trap: 0, heavy: 0, grapple: 0, other: 0 } });

/** What made a hit hurt, in order of how much it explains. */
function sourceOf(action: string, tags: { kind: string }[]): Source {
  const has = (k: string) => tags.some((t) => t.kind === k);
  if (has("counter")) return "counter";
  if (has("combo")) return "combo";
  if (has("open")) return "open";
  if (has("ropes")) return "ropes";
  if (action === "heavy" || action === "charge") return "heavy";
  if (action === "grapple" || action === "throw") return "grapple";
  return "other";
}

export function fightStory(beats: StoryBeat[], startHp: { a: number; b: number }): FightStory {
  const s: FightStory = { a: empty(), b: empty(), finisher: null, startHp, turns: 0, endHp: { ...startHp }, worstGap: { a: 0, b: 0 }, combos: { a: 0, b: 0 } };
  let hp = { ...startHp };
  const full = Math.max(startHp.a, startHp.b, 1);
  const track = () => {
    const share = (x: Side) => Math.max(0, hp[x]) / full;
    s.worstGap.a = Math.max(s.worstGap.a, share("b") - share("a"));
    s.worstGap.b = Math.max(s.worstGap.b, share("a") - share("b"));
    s.endHp = { a: Math.max(0, hp.a), b: Math.max(0, hp.b) };
  };
  track();
  for (const r of beats) {
    if (!r.actor) continue;
    const me = r.actor, them: Side = me === "a" ? "b" : "a";
    const action = (me === "a" ? r.move_a : r.move_b) as Action;
    const turn = r.turn ?? 0;
    s.turns = Math.max(s.turns, turn);
    const trapped = r.tags.some((t) => t.kind === "trapped");
    if (trapped) {
      // Walking into a trap: the damage is to the mover, credited to whoever set it.
      const d = me === "a" ? r.damage_to_a : r.damage_to_b;
      s[them].dealt += d;
      s[them].bySource.trap += d;
      hp = { ...hp, [me]: hp[me] - d };
      if (hp[me] <= 0) s.finisher = { side: them, action, damage: d, turn, trap: true };
      track();
      continue;
    }
    const d = them === "a" ? r.damage_to_a : r.damage_to_b;
    if (r.tags.some((t) => t.kind === "combo")) s.combos[me]++;
    if (d <= 0) continue;
    s[me].dealt += d;
    s[me].hits++;
    s[me].bySource[sourceOf(action, r.tags)] += d;
    if (r.tags.some((t) => t.kind === "guarded")) s[them].guarded++;
    if (!s[me].biggest || d > s[me].biggest!.damage) s[me].biggest = { action, damage: d, turn };
    hp = { ...hp, [them]: hp[them] - d };
    if (hp[them] <= 0 && !s.finisher) s.finisher = { side: me, action, damage: d, turn, trap: false };
    track();
  }
  return s;
}

export type FightLabel = "dominant" | "comeback" | "survivor" | "untouched" | "combo_master" | "trap_finish" | "revenge" | "war";

/**
 * What kind of fight it was, from what actually happened, for the winner.
 * Most remarkable first; at most three.
 */
export function fightLabels(st: FightStory, winner: Side | null, opts: { revenge?: boolean } = {}): FightLabel[] {
  if (!winner) return st.a.dealt + st.b.dealt > (st.startHp.a + st.startHp.b) * 0.6 ? ["war"] : [];
  const w = winner, l: Side = w === "a" ? "b" : "a";
  const out: FightLabel[] = [];
  const left = st.endHp[w] / Math.max(1, st.startHp[w]);
  if (st.worstGap[w] >= 0.3) out.push("comeback");
  if (opts.revenge) out.push("revenge");
  if (st.finisher?.trap && st.finisher.side === w) out.push("trap_finish");
  if (st[l].dealt <= st.startHp[w] * 0.1) out.push("untouched");
  else if (left >= 0.6 && st.finisher) out.push("dominant");
  if (left > 0 && left <= 0.1) out.push("survivor");
  if (st.combos[w] >= 2) out.push("combo_master");
  if (st.a.dealt + st.b.dealt > (st.startHp.a + st.startHp.b) * 0.75 && !out.includes("dominant")) out.push("war");
  return out.slice(0, 3);
}

/** The two or three things that explain the result best, for the loser (or anyone). Most telling first. */
export function storyPoints(st: FightStory, side: Side): { key: string; vars: Record<string, string | number> }[] {
  const me = st[side], other: Side = side === "a" ? "b" : "a", them = st[other];
  const out: { key: string; vars: Record<string, string | number>; weight: number }[] = [];
  const headStart = st.startHp[other] - st.startHp[side];
  if (headStart >= 8) out.push({ key: "story.headStart", vars: { n: headStart }, weight: headStart * 2.5 });
  const src = (Object.entries(them.bySource) as [Source, number][]).filter(([k]) => k !== "other" && k !== "heavy" && k !== "grapple").sort((x, y) => y[1] - x[1])[0];
  if (src && src[1] >= 10) out.push({ key: `story.src.${src[0]}`, vars: { n: src[1] }, weight: src[1] });
  if (them.biggest && them.biggest.damage >= 18) out.push({ key: "story.biggest", vars: { action: them.biggest.action, n: them.biggest.damage, turn: them.biggest.turn }, weight: them.biggest.damage * 0.8 });
  const gap = them.dealt - me.dealt;
  if (gap > 0) out.push({ key: "story.outdealt", vars: { me: me.dealt, them: them.dealt, hits: me.hits, theirHits: them.hits }, weight: gap * 0.5 });
  if (me.guarded >= 2) out.push({ key: "story.guard", vars: { n: me.guarded }, weight: 4 });
  return out.sort((x, y) => y.weight - x.weight).slice(0, 3).map(({ key, vars }) => ({ key, vars }));
}
