/**
 * The racks: 24 pieces in the world, one per house fighter per tier (1 worn,
 * 2 clean, 3 signed). The database decides who holds what (claim_item, called
 * from settle_turn); this file only reads it and says what each screen shows.
 * Nothing here can give a piece away.
 */
import type { Fight, Item, RackTier } from "@/lib/types";

export const RACK_TIERS: readonly RackTier[] = [1, 2, 3];

export const isRackTier = (n: unknown): n is RackTier => n === 1 || n === 2 || n === 3;

/**
 * What a piece is to the person looking at it. Only "free" can be won.
 * "retired" is a piece that was earned and whose holder's account is gone
 * (`owner_id ... on delete set null`): earned_at still locks it, so it is shown
 * as spent, never as winnable again.
 */
export type PieceState = "free" | "mine" | "held" | "retired";

export function pieceState(item: Pick<Item, "owner_id" | "earned_at">, viewerId: string): PieceState {
  if (item.owner_id === null) return item.earned_at === null ? "free" : "retired";
  return item.owner_id === viewerId ? "mine" : "held";
}

/** A house fighter's rack, tier 1 to 3, with the tiers that have no piece left out. */
export function rackOf(items: readonly Item[], handle: string): Item[] {
  const h = handle.toLowerCase();
  return items.filter((i) => i.fighter_handle === h).sort((x, y) => x.tier - y.tier);
}

/** The pieces a fighter could still take off this rack. Never a held or a spent one. */
export function winnable(items: readonly Item[]): Item[] {
  return items.filter((i) => i.owner_id === null && i.earned_at === null);
}

const time = (at: string | null) => (at ? new Date(at).getTime() : 0);

/** The pieces a fighter holds, most recently earned first. */
export function heldBy(items: readonly Item[], ownerId: string): Item[] {
  return items
    .filter((i) => i.owner_id === ownerId)
    .sort((x, y) => time(y.earned_at) - time(x.earned_at));
}

/**
 * What a finished fight did about the rack, for the person who fought it.
 *   won      this fight took the piece (fights.claimed_item, set by settle_turn)
 *   already  they took this piece in an earlier fight
 *   taken    somebody else holds it, so this win took nothing
 * null when there's nothing to say: not a house win by the viewer, or no piece at
 * that tier (the championship).
 */
export type RackDrop =
  | { kind: "won"; item: Item }
  | { kind: "already"; item: Item }
  | { kind: "taken"; item: Item; holderId: string | null };

export function rackDrop(
  fight: Pick<Fight, "id" | "mode" | "status" | "winner_id" | "challenger_id" | "claimed_item">,
  item: Item | null,
  viewerId: string,
): RackDrop | null {
  if (fight.mode !== "house" || fight.status !== "finished") return null;
  if (fight.winner_id !== viewerId || fight.challenger_id !== viewerId) return null;
  if (!item) return null;
  if (fight.claimed_item === item.slug && item.owner_id === viewerId) return { kind: "won", item };
  if (item.owner_id === viewerId) return { kind: "already", item };
  if (item.owner_id) return { kind: "taken", item, holderId: item.owner_id };
  // Somebody took it and their account has since gone: still a lost race, said plainly.
  if (item.earned_at) return { kind: "taken", item, holderId: null };
  return null;
}
