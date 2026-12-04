"use client";

import { useEffect, useState } from "react";
import { getAddress, toHex } from "viem";
import { finishWalletLink, startWalletLink, type WalletError } from "@/app/actions/wallet";
import { useT } from "@/lib/i18n/client";
import type { Key } from "@/lib/i18n/dict";

/** The bit of EIP-1193 this screen uses. */
interface Eip1193 {
  request(args: { method: string; params?: unknown[] }): Promise<unknown>;
}
declare global {
  interface Window {
    ethereum?: Eip1193;
  }
}

export interface WalletNetwork {
  chainId: number;
  name: string;
  rpc: string;
  explorer: string;
}

type State =
  | { at: "checking" }
  | { at: "none" }
  | { at: "ready" }
  | { at: "busy"; step: "connect" | "sign" | "check" }
  | { at: "linked"; address: string }
  | { at: "failed"; error: WalletError | "refused" | "wallet" | "unauthorized"; detail?: string };

const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

const errCode = (e: unknown) => (e as { code?: number } | null)?.code;

/**
 * personal_sign, with the one retry 4100 asks for. "The requested account and/or
 * method has not been authorized by the user" means the site lost its permission
 * for that account — asking for the accounts again grants it. One retry only: if
 * the wallet says no twice, that is its answer.
 */
async function signMessage(eth: Eip1193, message: string, address: string): Promise<string> {
  try {
    return (await eth.request({ method: "personal_sign", params: [message, address] })) as string;
  } catch (e) {
    if (errCode(e) !== 4100) throw e;
    const again = (await eth.request({ method: "eth_requestAccounts" })) as string[];
    const now = again?.[0];
    if (!now) throw e;
    if (now.toLowerCase() !== address.toLowerCase()) {
      throw Object.assign(new Error("The wallet switched accounts. Start the link again."), { code: 4102 });
    }
    return (await eth.request({ method: "personal_sign", params: [message, address] })) as string;
  }
}

/**
 * Settings: link one Igra wallet to this fighter. The wallet signs a message the
 * server wrote (EIP-4361); nothing is sent on chain and nothing is spent.
 */
export function WalletLink({ linked, network }: { linked: string | null; network: WalletNetwork }) {
  const t = useT();
  const [state, setState] = useState<State>(linked ? { at: "linked", address: linked } : { at: "checking" });

  useEffect(() => {
    if (linked) return;
    setState(window.ethereum ? { at: "ready" } : { at: "none" });
  }, [linked]);

  async function addNetwork(eth: Eip1193) {
    // So the piece shows up in the wallet later. Signing doesn't need it, so a
    // wallet that says no here doesn't stop the link.
    const chainId = toHex(network.chainId);
    try {
      await eth.request({ method: "wallet_switchEthereumChain", params: [{ chainId }] });
    } catch {
      try {
        await eth.request({
          method: "wallet_addEthereumChain",
          params: [{
            chainId,
            chainName: network.name,
            rpcUrls: [network.rpc],
            nativeCurrency: { name: "iKAS", symbol: "iKAS", decimals: 18 },
            blockExplorerUrls: [network.explorer],
          }],
        });
      } catch {
        /* the wallet declined; carry on */
      }
    }
  }

  async function link() {
    const eth = window.ethereum;
    if (!eth) return setState({ at: "none" });
    try {
      setState({ at: "busy", step: "connect" });
      const accounts = (await eth.request({ method: "eth_requestAccounts" })) as string[];
      const address = accounts?.[0];
      if (!address) return setState({ at: "failed", error: "refused" });

      const started = await startWalletLink(address);
      if (!started.ok) return setState({ at: "failed", error: started.error });

      setState({ at: "busy", step: "sign" });
      const signature = await signMessage(eth, toHex(started.message), address);

      setState({ at: "busy", step: "check" });
      const done = await finishWalletLink(started.message, signature);
      if (!done.ok) return setState({ at: "failed", error: done.error });

      // The link is done and stored. Adding the network is only so the piece shows
      // up in the wallet later — asking for it before the signature let a chain
      // prompt interrupt the permission and cost the fighter the whole flow.
      await addNetwork(eth);
      setState({ at: "linked", address: done.address });
    } catch (e) {
      // 4001 is the wallet's "user rejected"
      const code = errCode(e);
      // A wallet that fails for its own reasons says why; swallowing that text
      // leaves the fighter with "it didn't answer" and us with nothing to go on.
      const detail = typeof e === "object" && e !== null
        ? String((e as { message?: unknown }).message ?? JSON.stringify(e))
        : String(e);
      const error = code === 4001 ? "refused" : code === 4100 ? "unauthorized" : "wallet";
      setState({ at: "failed", error, detail });
    }
  }

  return (
    <section className="card-game space-y-3 p-4" aria-labelledby="wallet-h">
      <h2 id="wallet-h" className="game text-lg">{t("wallet.title")}</h2>
      <p className="text-sm font-medium text-muted">{t("wallet.text", { network: network.name })}</p>

      {state.at === "linked" ? (
        <p className="text-sm font-bold">
          {t("wallet.linked")}{" "}
          <a
            href={`${network.explorer}/address/${getAddress(state.address)}`}
            target="_blank"
            rel="noreferrer"
            className="font-mono underline decoration-2 underline-offset-2"
            title={getAddress(state.address)}
            dir="ltr"
          >
            {short(getAddress(state.address))}
          </a>
        </p>
      ) : state.at === "none" ? (
        <p className="text-sm font-bold">{t("wallet.none")}</p>
      ) : (
        <>
          <button
            type="button"
            onClick={link}
            disabled={state.at === "busy" || state.at === "checking"}
            className="btn w-full"
          >
            {state.at === "busy" ? t(`wallet.step.${state.step}` as Key) : t("wallet.link")}
          </button>
          {state.at === "failed" ? (
            <p role="alert" className="text-sm font-bold text-blood">{t(`wallet.err.${state.error}` as Key)}</p>
          ) : null}
          {state.at === "failed" && state.detail ? (
            <p className="font-mono text-xs break-words text-muted" dir="ltr">{state.detail}</p>
          ) : null}
        </>
      )}
      <p className="text-xs font-medium text-muted">{t("wallet.free")}</p>
    </section>
  );
}
