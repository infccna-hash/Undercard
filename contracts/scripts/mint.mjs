#!/usr/bin/env node
// Mint rack pieces to the wallets that won them. This is the only program that
// ever holds the minter key, and it runs as its own user (undercard-minter),
// never as the web process.
//
//   MINTER_KEY=0x... node scripts/mint.mjs --requests queue.json \
//     [--db https://.../rest/v1 --db-key KEYFILE] [--address 0xCONTRACT] \
//     [--chain 38836] [--rpc URL] [--gas-price GWEI] [--confirmations 30] \
//     [--journal mint-journal.jsonl] [--send]
//
// Without --send it verifies everything and prints the plan, sending nothing.
// Nothing in the request file is trusted: each item is checked against the
// database (earned, owned, wallet matches) and against the chain (ownerOf).
import { readFileSync, appendFileSync, existsSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  createPublicClient, createWalletClient, http, getAddress, encodeFunctionData,
  formatEther, formatGwei, parseGwei, parseAbi,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { NETWORKS } from "./deploy-plan.mjs";
import { parseRequests, gasPriceGuard, batchCost, decide, fromJournal, verifyAgainst } from "./mint-plan.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => {
    if (a.startsWith("--")) acc.push([a.slice(2), all[i + 1] && !all[i + 1].startsWith("--") ? all[i + 1] : true]);
    return acc;
  }, []),
);
const die = (msg) => { console.error(`✗ ${msg}`); process.exit(1); };

const abi = parseAbi([
  "function mint(address to, uint256 tokenId)",
  "function ownerOf(uint256 tokenId) view returns (address)",
  "function minter() view returns (address)",
]);

const key = process.env.MINTER_KEY;
if (!key || !/^0x[0-9a-fA-F]{64}$/.test(key)) die("MINTER_KEY must be set in the environment (0x + 64 hex). Never pass it as an argument.");
const minter = privateKeyToAccount(key);

const chainId = Number(args.chain ?? 38836);
const net = NETWORKS[chainId];
if (!net) die(`unknown chain ${chainId}`);
const rpc = typeof args.rpc === "string" ? args.rpc : net.rpc;
const chain = {
  id: chainId,
  name: net.name,
  nativeCurrency: { name: "iKAS", symbol: "iKAS", decimals: 18 },
  rpcUrls: { default: { http: [rpc] } },
};
const pub = createPublicClient({ chain, transport: http(rpc, { timeout: 20_000 }) });

// The contract: given, or read from the deployment record written by deploy.mjs.
let address = typeof args.address === "string" ? getAddress(args.address) : null;
const recordPath = join(root, "deployments", `${chainId}.json`);
if (!address) {
  if (!existsSync(recordPath)) die(`no --address and no ${recordPath}; deploy first`);
  address = getAddress(JSON.parse(readFileSync(recordPath, "utf8")).address);
}

// Requests.
const reqPath = typeof args.requests === "string" ? args.requests : null;
if (!reqPath) die("--requests <file.json> is required");
const raw = reqPath === "-" ? readFileSync(0, "utf8") : readFileSync(reqPath, "utf8");
const parsed = parseRequests(JSON.parse(raw));
if (!parsed.ok) die(parsed.error);
if (parsed.requests.length === 0) die("no requests");
const requests = parsed.requests;

// Database verification. The queue is written by the web app, which is exactly
// the part a player can reach, so a row here proves nothing on its own.
const dbUrl = typeof args.db === "string" && args.db !== "off" && args.db !== "none" ? args.db.replace(/\/+$/, "") : null;
const dbKeyFile = typeof args["db-key"] === "string" ? args["db-key"] : null;
if (!dbUrl || !dbKeyFile) {
  console.warn("! database verification is OFF: only the chain and the request shape are checked. Test runs only.");
}
const dbKey = dbUrl && dbKeyFile ? readFileSync(dbKeyFile, "utf8").trim() : null;
async function dbGet(path) {
  const r = await fetch(`${dbUrl}${path}`, {
    headers: { apikey: dbKey, Authorization: `Bearer ${dbKey}`, Accept: "application/json" },
  });
  if (!r.ok) throw new Error(`database ${r.status}: ${(await r.text()).slice(0, 200)}`);
  return r.json();
}

async function verifyInDb(req) {
  if (!dbUrl) return { ok: true, skipped: true };
  const items = await dbGet(`/items?select=token_id,owner_id,earned_at&token_id=eq.${req.tokenId}`);
  if (items.length !== 1) return { ok: false, reason: `token ${req.tokenId}: ${items.length} item rows` };
  const item = items[0];
  const profiles = item.owner_id ? await dbGet(`/profiles?select=id,wallet_address&id=eq.${item.owner_id}`) : [];
  return verifyAgainst({ item, profile: profiles[0] ?? null, request: req });
}

const live = await pub.getChainId().catch((e) => die(`can't reach ${rpc}: ${e.cause?.code ?? e.shortMessage ?? e.message}`));
if (live !== chainId) die(`RPC ${rpc} is chain ${live}, not ${chainId}`);

const onchainMinter = (await pub.readContract({ address, abi, functionName: "minter" }).catch((e) => die(`can't read minter(): ${e.shortMessage ?? e.message}`)));
if (getAddress(onchainMinter) !== minter.address) die(`${address} has minter ${onchainMinter}, not ${minter.address}`);

const suggested = await pub.getGasPrice();
const gp = gasPriceGuard({
  requested: typeof args["gas-price"] === "string" ? parseGwei(args["gas-price"]) : null,
  suggested,
});
if (!gp.ok) die(gp.error);
const gasPrice = gp.gasPrice;

// Chain state for each request.
const rows = [];
for (const req of requests) {
  const db = await verifyInDb(req).catch((e) => ({ ok: false, reason: e.message }));
  let chainOwner = null;
  try {
    chainOwner = await pub.readContract({ address, abi, functionName: "ownerOf", args: [BigInt(req.tokenId)] });
  } catch {
    chainOwner = null; // ownerOf reverts: this id was never minted
  }
  const verdict = decide({ chainOwner, address: req.address });
  const reason = !db.ok ? `database: ${db.reason}` : verdict.action === "mint" ? verdict.reason : verdict.reason;
  rows.push({ ...req, chainOwner, action: db.ok ? verdict.action : "refuse", reason, db });
}

const mintable = rows.filter((r) => r.action === "mint");

// Gas for the plan: one estimate for the batch shape (mint is the same call
// each time; the first one is the expensive one because it pays for storage).
let gas = 0n;
if (mintable.length > 0) {
  const data = encodeFunctionData({ abi, functionName: "mint", args: [mintable[0].address, BigInt(mintable[0].tokenId)] });
  gas = await pub.estimateGas({ account: minter, to: address, data, gasPrice }).catch((e) => die(`gas estimate failed: ${e.shortMessage ?? e.message}`));
}

const balance = await pub.getBalance({ address: minter.address });
const need = mintable.length > 0 ? batchCost({ gas, gasPrice, count: 1 }) : 0n;

console.log(`network   ${net.name} (${chainId}) via ${rpc}`);
console.log(`contract  ${address}`);
console.log(`minter    ${minter.address}  balance ${formatEther(balance)} iKAS`);
console.log(`gas       ${gas} at ${formatGwei(gasPrice)} gwei${gp.overridden ? " (--gas-price)" : " (eth_gasPrice)"}; worst case per mint ~${formatEther(need)} iKAS`);
if (!dbUrl) console.log("database  verification OFF");
console.log("");
for (const r of rows) {
  const mark = r.action === "mint" ? "mint" : r.action === "skip" ? "skip" : "REFUSE";
  console.log(`  ${String(r.tokenId).padStart(2)} → ${r.address}  ${mark.padEnd(6)} ${r.reason}`);
}

if (mintable.length === 0) {
  console.log("\nNothing to mint.");
  process.exit(rows.some((r) => r.action === "refuse") ? 1 : 0);
}
if (balance < need * BigInt(mintable.length)) {
  die(`minter has ${formatEther(balance)} iKAS, needs ~${formatEther(need * BigInt(mintable.length))} for ${mintable.length} mint(s). Top it up.`);
}
if (args.send !== true) {
  console.log(`\nDry run: nothing sent. ${mintable.length} mint(s) would be sent. Add --send.`);
  process.exit(0);
}

// Journal: written before waiting, so a re-run never pays twice for the same id.
const journalPath = typeof args.journal === "string" ? args.journal : join(root, "mint-journal.jsonl");
if (!existsSync(journalPath)) writeFileSync(journalPath, "");
const journal = readFileSync(journalPath, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
const note = (entry) => { appendFileSync(journalPath, JSON.stringify({ at: new Date().toISOString(), ...entry }) + "\n"); journal.push(entry); };

const confirmations = Number(args.confirmations ?? 30);
const wallet = createWalletClient({ account: minter, chain, transport: http(rpc, { timeout: 20_000 }) });

for (const req of mintable) {
  const seen = fromJournal(journal, { tokenId: req.tokenId, address: req.address });
  if (seen.known) {
    const receipt = await pub.getTransactionReceipt({ hash: seen.txHash }).catch(() => null);
    if (!receipt) {
      console.log(`  ${req.tokenId}: already broadcast ${seen.txHash} and not mined yet — not resending`);
      continue;
    }
    const owner = await pub.readContract({ address, abi, functionName: "ownerOf", args: [BigInt(req.tokenId)] }).catch(() => null);
    if (receipt.status === "success" && owner && owner.toLowerCase() === req.address) {
      console.log(`  ${req.tokenId}: already minted in ${seen.txHash} (gas ${receipt.gasUsed})`);
      continue;
    }
    console.log(`  ${req.tokenId}: previous tx ${seen.txHash} status ${receipt.status}; it did not deliver the piece, sending again`);
  }
  const data = encodeFunctionData({ abi, functionName: "mint", args: [req.address, BigInt(req.tokenId)] });
  const hash = await wallet.sendTransaction({ to: address, data, gas: (gas * 12n) / 10n, gasPrice });
  note({ tokenId: req.tokenId, address: req.address, txHash: hash, status: "sent" });
  console.log(`  ${req.tokenId}: sent ${hash}`);
  const receipt = await pub.waitForTransactionReceipt({ hash, confirmations, timeout: 300_000 }).catch((e) => {
    console.log(`  ${req.tokenId}: no receipt yet (${e.shortMessage ?? e.message}); journaled, will not resend`);
    return null;
  });
  if (!receipt) continue;
  const owner = await pub.readContract({ address, abi, functionName: "ownerOf", args: [BigInt(req.tokenId)] }).catch(() => null);
  const ok = receipt.status === "success" && owner && owner.toLowerCase() === req.address;
  note({ tokenId: req.tokenId, address: req.address, txHash: hash, status: ok ? "mined-ok" : "mined-bad", gasUsed: receipt.gasUsed.toString(), block: Number(receipt.blockNumber) });
  console.log(`  ${req.tokenId}: ${ok ? "✓" : "✗"} block ${receipt.blockNumber} gasUsed ${receipt.gasUsed} ownerOf ${owner}`);
  if (!ok) die(`token ${req.tokenId} did not land on ${req.address}`);
}
console.log(`\njournal ${journalPath}`);
