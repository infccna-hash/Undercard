/**
 * Which Igra network the game talks to, and the site identity a wallet signs
 * for. Everything comes from the environment so switching to mainnet is a
 * deliberate change in .env, never a default:
 *
 *   IGRA_CHAIN_ID        38836 Galleon testnet (default) | 38833 mainnet
 *   IGRA_RPC_URL         optional; defaults to Igra's public RPC for that chain
 *   NEXT_PUBLIC_SITE_URL the domain and URI written into the sign-in message
 */
export const IGRA_NETWORKS = {
  38836: {
    name: "Igra Galleon testnet",
    rpc: "https://galleon-testnet.igralabs.com:8545",
    explorer: "https://explorer.galleon-testnet.igralabs.com",
    mainnet: false,
  },
  38833: { name: "Igra mainnet", rpc: "https://rpc.igralabs.com:8545", explorer: "https://explorer.igralabs.com", mainnet: true },
} as const;
export type IgraChainId = keyof typeof IGRA_NETWORKS;

export interface ChainConfig {
  chainId: IgraChainId;
  name: string;
  rpc: string;
  explorer: string;
  /** host[:port] of the site, as EIP-4361 writes it in the first line. */
  domain: string;
  /** origin of the site, the message's URI. */
  uri: string;
}

const isIgraChainId = (n: number): n is IgraChainId => n in IGRA_NETWORKS;

export function chainConfig(env: Record<string, string | undefined> = process.env): ChainConfig {
  const id = Number(env.IGRA_CHAIN_ID ?? 38836);
  if (!isIgraChainId(id)) throw new Error(`IGRA_CHAIN_ID ${env.IGRA_CHAIN_ID} is not an Igra network (38836 testnet, 38833 mainnet)`);
  const net = IGRA_NETWORKS[id];
  const site = new URL(env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000");
  // A mainnet signature names the site it was given to. An IP on a tailnet over
  // plain HTTP is not a name anyone outside can check, so mainnet refuses it.
  if (net.mainnet && site.protocol !== "https:") {
    throw new Error("Igra mainnet needs NEXT_PUBLIC_SITE_URL on https with a real domain");
  }
  return { chainId: id, name: net.name, rpc: env.IGRA_RPC_URL ?? net.rpc, explorer: net.explorer, domain: site.host, uri: site.origin };
}
