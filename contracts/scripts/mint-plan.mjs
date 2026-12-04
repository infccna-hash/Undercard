// Pure decisions for mint.mjs: no network, no keys, so the rules can be tested
// without a chain. mint.mjs only does I/O around these.

export const MAX_ID = 24n;
const ADDRESS = /^0x[0-9a-fA-F]{40}$/;

/**
 * Requests come from the game server, which is the part that can be reached by
 * players. Nothing here is trusted: the shape is checked, and every request is
 * re-verified against the database and the chain before anything is signed.
 */
export function parseRequests(input) {
  if (!Array.isArray(input)) return { ok: false, error: "requests must be a JSON array" };
  const out = [];
  const seen = new Set();
  for (const [i, r] of input.entries()) {
    const at = `request ${i}`;
    if (r === null || typeof r !== "object") return { ok: false, error: `${at}: not an object` };
    const id = r.tokenId ?? r.token_id;
    if (!Number.isInteger(id) || BigInt(id) < 1n || BigInt(id) > MAX_ID) {
      return { ok: false, error: `${at}: tokenId must be an integer 1..24, got ${JSON.stringify(id)}` };
    }
    if (seen.has(id)) return { ok: false, error: `${at}: tokenId ${id} appears twice` };
    seen.add(id);
    const address = String(r.address ?? "").trim();
    if (!ADDRESS.test(address)) return { ok: false, error: `${at}: address must be 0x + 40 hex` };
    out.push({
      tokenId: id,
      address: address.toLowerCase(),
      userId: typeof r.userId === "string" ? r.userId : null,
      requestId: typeof r.requestId === "string" ? r.requestId : null,
    });
  }
  return { ok: true, requests: out };
}

/**
 * The chain has a fee floor (Galleon: 2000 gwei) and the RPC enforces it in
 * eth_sendRawTransaction, not in eth_estimateGas. A transaction priced under
 * eth_gasPrice is the exact case the balance guard exists for: it can be
 * accepted and never mined, with no receipt to read.
 */
export function gasPriceGuard({ requested, suggested }) {
  if (suggested === undefined || suggested === null) return { ok: false, error: "no eth_gasPrice from the RPC" };
  if (requested === undefined || requested === null) return { ok: true, gasPrice: suggested, overridden: false };
  if (requested < suggested) {
    return {
      ok: false,
      error: `--gas-price ${requested} wei is below eth_gasPrice ${suggested} wei; the transaction would be rejected or never mined`,
    };
  }
  return { ok: true, gasPrice: requested, overridden: requested > suggested };
}

/** What it costs to mint `count` pieces at `gas` each, plus 20% headroom. */
export function batchCost({ gas, gasPrice, count }) {
  return (gas * gasPrice * 12n * BigInt(count)) / 10n;
}

/**
 * The chain is the authority on whether a piece is still on the rack.
 * chainOwner === null means ownerOf reverted: nobody was ever minted this id.
 */
export function decide({ chainOwner, address }) {
  if (chainOwner === null || chainOwner === undefined) return { action: "mint", reason: "no owner on chain" };
  const owner = String(chainOwner).toLowerCase();
  if (owner === address.toLowerCase()) return { action: "skip", reason: "already minted to this address" };
  return { action: "conflict", reason: `already owned by ${chainOwner}` };
}

/**
 * A journal entry means we already broadcast something for this id. Never
 * broadcast a second one on top of it: the contract would revert, and the gas
 * is gone for nothing.
 */
export function fromJournal(entries, { tokenId, address }) {
  const mine = entries.filter((e) => e.tokenId === tokenId && e.address === address.toLowerCase());
  if (mine.length === 0) return { known: false };
  const last = mine[mine.length - 1];
  return { known: true, txHash: last.txHash, status: last.status ?? "unknown" };
}

/**
 * The database is asked for one item row and its owner's profile. This decides
 * whether that pair really backs the request — the queue row itself proves
 * nothing, because the web app is the reachable part.
 */
export function verifyAgainst({ item, profile, request }) {
  if (!item) return { ok: false, reason: `token ${request.tokenId}: no item row` };
  if (!item.earned_at) return { ok: false, reason: `token ${request.tokenId} was never earned` };
  if (!item.owner_id) return { ok: false, reason: `token ${request.tokenId} has no owner` };
  if (request.userId && item.owner_id !== request.userId) {
    return { ok: false, reason: `token ${request.tokenId} belongs to another fighter` };
  }
  if (!profile) return { ok: false, reason: `token ${request.tokenId}: owner profile missing` };
  const wallet = String(profile.wallet_address ?? "").toLowerCase();
  if (!wallet) return { ok: false, reason: `token ${request.tokenId}: owner has no wallet linked` };
  if (wallet !== request.address.toLowerCase()) {
    return { ok: false, reason: `token ${request.tokenId}: wallet ${wallet} is not ${request.address}` };
  }
  return { ok: true };
}
