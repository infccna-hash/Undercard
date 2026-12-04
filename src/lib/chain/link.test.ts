/**
 * Linking a wallet: EIP-4361 message written by the server, signed by a real
 * key (viem), checked field by field, and linked by link_wallet() in SQL.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { privateKeyToAccount } from "viem/accounts";
import { createSiweMessage, parseSiweMessage } from "viem/siwe";
import { createHarness, makeFighter, type Harness } from "@/test/pg-supabase";
import { finishLink, LINK_STATEMENT, startLink } from "@/lib/chain/link";
import { chainConfig, type ChainConfig } from "@/lib/chain/config";
import type { Profile } from "@/lib/types";

const wallet = privateKeyToAccount("0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d");
const other = privateKeyToAccount("0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a");
// rpc "" = no contract-wallet fallback in tests: a bad EOA signature is just bad.
const cfg: ChainConfig = { ...chainConfig({ NEXT_PUBLIC_SITE_URL: "http://100.116.222.114:3100" }), rpc: "" };

let h: Harness;
let me: Profile;
let you: Profile;

const profile = async (id: string) =>
  (await h.sql<{ wallet_address: string | null }>(`select wallet_address from profiles where id = $1`, [id]))[0];
const nonces = async () => (await h.sql(`select * from link_nonces`)).length;

async function link(who: Profile, signer = wallet, address: string = signer.address, c = cfg) {
  const s = await startLink(who.id, address, c);
  if (!s.ok) throw new Error(s.error);
  const signature = await signer.signMessage({ message: s.message });
  return { message: s.message, signature, res: await finishLink(who.id, s.message, signature, c) };
}

beforeEach(async () => {
  h = await createHarness();
  globalThis.__harness = h;
  me = await makeFighter(h, "alpha");
  you = await makeFighter(h, "bravo");
});

describe("config", () => {
  it("defaults to Galleon testnet (38836); mainnet (38833) is a deliberate .env change", () => {
    expect(chainConfig({}).chainId).toBe(38836);
    expect(chainConfig({ IGRA_CHAIN_ID: "38836" }).rpc).toBe("https://galleon-testnet.igralabs.com:8545");
    expect(() => chainConfig({ IGRA_CHAIN_ID: "1" })).toThrow(/not an Igra network/);
  });

  it("mainnet refuses a site that isn't https", () => {
    expect(() => chainConfig({ IGRA_CHAIN_ID: "38833", NEXT_PUBLIC_SITE_URL: "http://100.116.222.114:3100" })).toThrow(/https/);
    const main = chainConfig({ IGRA_CHAIN_ID: "38833", NEXT_PUBLIC_SITE_URL: "https://undercard.example" });
    expect([main.chainId, main.domain, main.uri]).toEqual([38833, "undercard.example", "https://undercard.example"]);
  });
});

describe("linking a wallet", () => {
  it("the message names this site, this chain, a fresh nonce and a ten-minute expiry", async () => {
    const s = await startLink(me.id, wallet.address, cfg, new Date("2026-12-04T17:00:00Z"));
    if (!s.ok) throw new Error(s.error);
    const m = parseSiweMessage(s.message);
    expect(m.domain).toBe("100.116.222.114:3100");
    expect(m.uri).toBe("http://100.116.222.114:3100");
    expect(m.chainId).toBe(38836);
    expect(m.statement).toBe(LINK_STATEMENT);
    expect(m.address).toBe(wallet.address);
    expect(m.expirationTime?.toISOString()).toBe("2026-12-04T17:10:00.000Z");
  });

  it("a valid signature links the address, stored lowercase, and uses up the nonce", async () => {
    const { res } = await link(me);
    expect(res).toEqual({ ok: true, address: wallet.address.toLowerCase() });
    expect((await profile(me.id)).wallet_address).toBe(wallet.address.toLowerCase());
    expect(await nonces()).toBe(0);
  });

  it("the same signed message can't be used twice", async () => {
    const { message, signature } = await link(me);
    expect(await finishLink(me.id, message, signature, cfg)).toEqual({ ok: false, error: "nonce" });
  });

  it("a nonce issued to one fighter can't link another", async () => {
    const s = await startLink(me.id, wallet.address, cfg);
    if (!s.ok) throw new Error(s.error);
    const signature = await wallet.signMessage({ message: s.message });
    expect(await finishLink(you.id, s.message, signature, cfg)).toEqual({ ok: false, error: "nonce" });
    expect((await profile(you.id)).wallet_address).toBeNull();
    // and the real owner of the nonce can still finish
    expect((await finishLink(me.id, s.message, signature, cfg)).ok).toBe(true);
  });

  it("a signature by a different key is refused, and nothing is consumed", async () => {
    const s = await startLink(me.id, wallet.address, cfg);
    if (!s.ok) throw new Error(s.error);
    const forged = await other.signMessage({ message: s.message });
    expect(await finishLink(me.id, s.message, forged, cfg)).toEqual({ ok: false, error: "bad_signature" });
    expect((await profile(me.id)).wallet_address).toBeNull();
    expect(await nonces()).toBe(1);
  });

  it("an address another fighter already linked is refused, whatever its case", async () => {
    expect((await link(me)).res.ok).toBe(true);
    const { res } = await link(you, wallet, wallet.address.toUpperCase().replace("0X", "0x"));
    expect(res).toEqual({ ok: false, error: "taken" });
    expect((await profile(you.id)).wallet_address).toBeNull();
  });

  it("an expired message is refused", async () => {
    const t0 = new Date();
    const s = await startLink(me.id, wallet.address, cfg, t0);
    if (!s.ok) throw new Error(s.error);
    const signature = await wallet.signMessage({ message: s.message });
    const later = new Date(t0.getTime() + 11 * 60 * 1000);
    expect(await finishLink(me.id, s.message, signature, cfg, later)).toEqual({ ok: false, error: "expired" });
  });

  it("an expired nonce is refused by the database too, even if the message's clock is ignored", async () => {
    const s = await startLink(me.id, wallet.address, cfg);
    if (!s.ok) throw new Error(s.error);
    await h.sql(`update link_nonces set expires_at = now() - interval '1 second'`);
    const signature = await wallet.signMessage({ message: s.message });
    expect(await finishLink(me.id, s.message, signature, cfg)).toEqual({ ok: false, error: "nonce" });
  });

  it("a message rewritten for another chain or another site is refused, even when properly signed", async () => {
    const s = await startLink(me.id, wallet.address, cfg);
    if (!s.ok) throw new Error(s.error);
    const m = parseSiweMessage(s.message);
    const base = {
      address: wallet.address, statement: LINK_STATEMENT, version: "1" as const, nonce: m.nonce!,
      issuedAt: m.issuedAt!, expirationTime: m.expirationTime!,
    };
    const mainnetMsg = createSiweMessage({ ...base, domain: cfg.domain, uri: cfg.uri, chainId: 38833 });
    expect(await finishLink(me.id, mainnetMsg, await wallet.signMessage({ message: mainnetMsg }), cfg))
      .toEqual({ ok: false, error: "wrong_chain" });
    const phishMsg = createSiweMessage({ ...base, domain: "undercard-login.example", uri: "https://undercard-login.example", chainId: 38836 });
    expect(await finishLink(me.id, phishMsg, await wallet.signMessage({ message: phishMsg }), cfg))
      .toEqual({ ok: false, error: "wrong_site" });
    expect(await nonces()).toBe(1);
  });

  it("a nonce issued for one address can't link a different one", async () => {
    const s = await startLink(me.id, wallet.address, cfg);
    if (!s.ok) throw new Error(s.error);
    const m = parseSiweMessage(s.message);
    const swapped = createSiweMessage({
      domain: cfg.domain, uri: cfg.uri, chainId: 38836, version: "1", statement: LINK_STATEMENT,
      address: other.address, nonce: m.nonce!, issuedAt: m.issuedAt!, expirationTime: m.expirationTime!,
    });
    expect(await finishLink(me.id, swapped, await other.signMessage({ message: swapped }), cfg))
      .toEqual({ ok: false, error: "nonce" });
  });

  it("junk is refused before anything else", async () => {
    expect((await startLink(me.id, "0x1234", cfg)).ok).toBe(false);
    expect(await finishLink(me.id, "hello", "0x00", cfg)).toEqual({ ok: false, error: "bad_message" });
    expect(await finishLink(me.id, "hello", "not hex", cfg)).toEqual({ ok: false, error: "bad_signature" });
  });
});

describe("the database side", () => {
  it("a signed-in fighter can't call link_wallet, read nonces, or set their own wallet_address", async () => {
    expect((await h.as(me.id).rpc("link_wallet", { p_user: me.id, p_nonce: "abcdefgh", p_address: wallet.address })).error).not.toBeNull();
    await startLink(me.id, wallet.address, cfg);
    const { data } = await h.as(me.id).from("link_nonces").select("*");
    expect(data ?? []).toEqual([]);
    await h.as(me.id).from("profiles").update({ wallet_address: wallet.address.toLowerCase() }).eq("id", me.id);
    expect((await profile(me.id)).wallet_address).toBeNull();
  });

  it("wallet_address only takes a lowercase 0x + 40 hex", async () => {
    for (const bad of [wallet.address, "0x1234", wallet.address.toLowerCase() + "00"]) {
      await expect(h.sql(`update profiles set wallet_address = $1 where id = $2`, [bad, me.id])).rejects.toThrow();
    }
  });

  it("token ids 1..24 map to the 24 pieces in seed order, and can't be changed", async () => {
    const rows = await h.sql<{ slug: string; token_id: number }>(`select slug, token_id from items order by token_id`);
    expect(rows.map((r) => r.token_id)).toEqual(Array.from({ length: 24 }, (_, i) => i + 1));
    expect(rows[0].slug).toBe("coin-flip-wraps");
    expect(rows[23].slug).toBe("timer-letter");
    await expect(h.sql(`update items set token_id = 2 where slug = 'coin-flip-wraps'`)).rejects.toThrow();
    await expect(h.sql(`update items set token_id = 25 where slug = 'timer-letter'`)).rejects.toThrow();
  });
});
