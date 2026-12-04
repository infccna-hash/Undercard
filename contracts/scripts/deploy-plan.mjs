// The checks a deploy has to pass before anything is sent. Pure, so it's tested.
import { getAddress, isAddress } from "viem";

export const NETWORKS = {
  38836: { name: "Igra Galleon testnet", rpc: "https://galleon-testnet.igralabs.com:8545", explorer: "https://explorer.galleon-testnet.igralabs.com", mainnet: false },
  38833: { name: "Igra mainnet", rpc: "https://rpc.igralabs.com:8545", explorer: "https://explorer.igralabs.com", mainnet: true },
};

const ZERO = "0x0000000000000000000000000000000000000000";

export function checkPlan({ chainId, owner, minter, deployer, base, mainnet = false }) {
  const net = NETWORKS[chainId];
  if (!net) return { ok: false, error: `chain ${chainId} is not Igra (38836 Galleon, 38833 mainnet)` };
  if (net.mainnet && !mainnet) return { ok: false, error: "mainnet needs --mainnet, said on purpose" };

  for (const [label, a] of [["--owner", owner], ["--minter", minter]]) {
    if (typeof a !== "string" || !isAddress(a, { strict: false })) return { ok: false, error: `${label} must be an address` };
    if (a.toLowerCase() === ZERO) return { ok: false, error: `${label} can't be the zero address` };
  }
  const o = getAddress(owner);
  const m = getAddress(minter);
  const d = getAddress(deployer);
  // Three jobs, three keys. If the server key were also the owner, a leaked
  // server could rotate the minter to itself forever.
  if (o === m) return { ok: false, error: "owner and minter must be different keys" };
  if (m === d) return { ok: false, error: "the minter must not be the deployer key: keep the server key for minting only" };

  if (typeof base !== "string" || base.length === 0) return { ok: false, error: "--base is required (metadata location, the id is appended)" };
  if (!base.endsWith("/")) return { ok: false, error: `--base must end with "/" (tokenURI is base + id): ${base}` };
  const scheme = base.split(":")[0];
  if (net.mainnet && scheme !== "ipfs") return { ok: false, error: "on mainnet --base must be ipfs://META_CID/ (it outlives any server)" };
  if (!["ipfs", "https", "http"].includes(scheme)) return { ok: false, error: `--base scheme ${scheme} not allowed` };

  if (o === d && net.mainnet) return { ok: false, error: "on mainnet the owner must be an offline key, not the deployer" };

  const warnings = [];
  if (o === d) warnings.push("owner is the deployer key: the owner is meant to stay offline. Fine for a test, not for mainnet.");
  if (scheme === "http") warnings.push("http metadata: wallets and markets may not load it. Testnet only.");
  return { ok: true, chainId, owner: o, minter: m, deployer: d, base, warnings };
}
