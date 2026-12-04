import "server-only";
import { createPublicClient, getAddress, http, isAddress, isHex, recoverMessageAddress, type Hex } from "viem";
import { createSiweMessage, generateSiweNonce, parseSiweMessage } from "viem/siwe";
import { createAdminClient } from "@/lib/supabase/admin";
import { chainConfig, type ChainConfig } from "./config";

/**
 * Linking a fighter's Igra wallet with a sign-in-with-Ethereum (EIP-4361)
 * message. The server writes the message, the wallet signs it, the server checks
 * every field against what it wrote and the signature against the address, and
 * only then does link_wallet() consume the nonce and store the address.
 */

export const LINK_STATEMENT = "Link this wallet to your Undercard fighter. Signing moves no funds and costs nothing.";
export const NONCE_TTL_MS = 10 * 60 * 1000;
/** How far ahead of our clock a message's issuedAt may be. */
const CLOCK_SKEW_MS = 60 * 1000;

export type LinkError =
  | "bad_address"
  | "bad_message"
  | "wrong_site"
  | "wrong_chain"
  | "expired"
  | "bad_signature"
  | "nonce"
  | "taken"
  | "failed";

type Ok<T> = { ok: true } & T;
type Err = { ok: false; error: LinkError };

/** Step 1: a fresh nonce for this fighter and this address, and the message to sign. */
export async function startLink(
  userId: string,
  address: string,
  cfg: ChainConfig = chainConfig(),
  now: Date = new Date(),
): Promise<Ok<{ message: string }> | Err> {
  if (!isAddress(address, { strict: false })) return { ok: false, error: "bad_address" };
  const lower = address.toLowerCase();
  const nonce = generateSiweNonce();
  const expires = new Date(now.getTime() + NONCE_TTL_MS);

  const { error } = await createAdminClient()
    .from("link_nonces")
    .insert({ nonce, user_id: userId, address: lower, expires_at: expires.toISOString() });
  if (error) return { ok: false, error: "failed" };

  const message = createSiweMessage({
    domain: cfg.domain,
    address: getAddress(lower),
    statement: LINK_STATEMENT,
    uri: cfg.uri,
    version: "1",
    chainId: cfg.chainId,
    nonce,
    issuedAt: now,
    expirationTime: expires,
  });
  return { ok: true, message };
}

/** Step 2: check the signed message, then link. */
export async function finishLink(
  userId: string,
  message: string,
  signature: string,
  cfg: ChainConfig = chainConfig(),
  now: Date = new Date(),
): Promise<Ok<{ address: string }> | Err> {
  if (typeof message !== "string" || message.length > 2000) return { ok: false, error: "bad_message" };
  if (typeof signature !== "string" || !isHex(signature)) return { ok: false, error: "bad_signature" };

  const m = parseSiweMessage(message);
  if (!m.address || !m.nonce || !m.issuedAt || !m.expirationTime || m.version !== "1" || m.statement !== LINK_STATEMENT) {
    return { ok: false, error: "bad_message" };
  }
  // Every field is compared with what this server writes. A message signed for
  // another site, another chain or another URI is refused even with a valid
  // signature: that is the point of putting them in the message.
  if (m.domain !== cfg.domain || m.uri !== cfg.uri) return { ok: false, error: "wrong_site" };
  if (m.chainId !== cfg.chainId) return { ok: false, error: "wrong_chain" };
  if (m.expirationTime.getTime() <= now.getTime() || m.issuedAt.getTime() > now.getTime() + CLOCK_SKEW_MS) {
    return { ok: false, error: "expired" };
  }

  if (!(await signedBy(m.address, message, signature, cfg))) return { ok: false, error: "bad_signature" };

  const { data, error } = await createAdminClient().rpc("link_wallet", {
    p_user: userId,
    p_nonce: m.nonce,
    p_address: m.address.toLowerCase(),
  });
  if (error) return { ok: false, error: "failed" };
  const result = Array.isArray(data) ? (data[0] as { link_wallet?: string } | undefined)?.link_wallet : data;
  if (result === "linked") return { ok: true, address: m.address.toLowerCase() };
  if (result === "nonce" || result === "taken") return { ok: false, error: result };
  return { ok: false, error: "failed" };
}

/**
 * True if `address` signed `message`. A plain wallet (EOA) is checked locally by
 * recovering the signer. Anything else (a smart-contract wallet, EIP-1271) is
 * asked of the chain; if the chain can't be reached the answer is no.
 */
async function signedBy(address: Hex, message: string, signature: Hex, cfg: ChainConfig): Promise<boolean> {
  try {
    const signer = await recoverMessageAddress({ message, signature });
    if (signer.toLowerCase() === address.toLowerCase()) return true;
  } catch {
    // not a 65-byte EOA signature; may still be a contract wallet's
  }
  if (!cfg.rpc) return false;
  try {
    const client = createPublicClient({ transport: http(cfg.rpc, { timeout: 8000 }) });
    return await client.verifyMessage({ address, message, signature });
  } catch {
    return false;
  }
}
