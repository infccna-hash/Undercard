import { describe, expect, it } from "vitest";
import { translate, type Key } from "@/lib/i18n/dict";
import type { WalletError } from "@/app/actions/wallet";

// Every code the wallet screen can show. Typed against WalletError so a new
// code that isn't listed here fails to compile.
const ERRORS = {
  refused: 1, wallet: 1, signin: 1, slow: 1, linked_already: 1, bad_address: 1, bad_message: 1,
  wrong_site: 1, wrong_chain: 1, expired: 1, bad_signature: 1, nonce: 1, taken: 1, failed: 1,
} satisfies Record<WalletError | "refused" | "wallet", 1>;

const KEYS = [
  "wallet.title", "wallet.text", "wallet.link", "wallet.linked", "wallet.none", "wallet.free",
  "wallet.step.connect", "wallet.step.sign", "wallet.step.check",
  ...Object.keys(ERRORS).map((e) => `wallet.err.${e}`),
] as Key[];

describe("the wallet screen speaks all three languages", () => {
  it.each(KEYS)("%s is written in en, fr and ar (no silent fallback to English)", (key) => {
    const en = translate("en", key);
    expect(en).not.toBe(key);
    expect(translate("fr", key)).not.toBe(en);
    expect(translate("ar", key)).not.toBe(en);
  });
});
