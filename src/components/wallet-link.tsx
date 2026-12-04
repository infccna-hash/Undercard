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
  | { at: "failed"; error: WalletError | "refused" | "wallet" };

const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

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
      await addNetwork(eth);

      const started = await startWalletLink(address);
      if (!started.ok) return setState({ at: "failed", error: started.error });

      setState({ at: "busy", step: "sign" });
      const signature = (await eth.request({ method: "personal_sign", params: [toHex(started.message), address] })) as string;

      setState({ at: "busy", step: "check" });
      const done = await finishWalletLink(started.message, signature);
      setState(done.ok ? { at: "linked", address: done.address } : { at: "failed", error: done.error });
    } catch (e) {
      // 4001 is the wallet's "user rejected"
      const code = (e as { code?: number } | null)?.code;
      setState({ at: "failed", error: code === 4001 ? "refused" : "wallet" });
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
        </>
      )}
      <p className="text-xs font-medium text-muted">{t("wallet.free")}</p>
    </section>
  );
}
