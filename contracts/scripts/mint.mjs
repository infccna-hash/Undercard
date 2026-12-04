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

// The database. The view is the whole queue, and record_mint is the only write:
// no new table, no table grants, and the web app has no new route to write on.
// PG* comes from the environment (~/db.env, 600), so the password is never on a
// command line and never in this file.
const useDb = args["no-db"] !== true;
let sql = null;
if (useDb) {
  const { default: pg } = await import("pg").catch(() => ({ default: null }));
  if (!pg) die("the pg module is not installed next to mint.mjs");
  if (!process.env.PGPASSWORD) die("PG* is not set (source ~/db.env); or pass --no-db for a local chain");
  const client = new pg.Client();
  await client.connect().catch((e) => die(`database: ${e.message}`));
  sql = client;
} else {
  console.warn("! database verification is OFF: the chain and the request file are the only checks. Test runs only.");
}

async function queueFromDb() {
  const r = await sql.query("select token_id, slug, wallet_address from racks_to_mint order by token_id");
  return r.rows.map((row) => ({
    tokenId: Number(row.token_id),
    slug: row.slug,
    address: String(row.wallet_address).toLowerCase(),
    userId: null,
    requestId: null,
  }));
}

// A request file may choose what to mint now, but never who gets it: every
// request has to appear in the queue exactly as the database sees it.
let requests;
if (typeof args.requests === "string") {
  const raw = args.requests === "-" ? readFileSync(0, "utf8") : readFileSync(args.requests, "utf8");
  const parsed = parseRequests(JSON.parse(raw));
  if (!parsed.ok) die(parsed.error);
  requests = parsed.requests;
  if (!sql) {
    // local chain only: the file is all there is
  } else {
    const queue = await queueFromDb();
    for (const req of requests) {
      const row = queue.find((q) => q.tokenId === req.tokenId);
      const verdict = verifyAgainst({
        item: row ? { token_id: row.tokenId, owner_id: "queue", earned_at: "queue" } : null,
        profile: row ? { wallet_address: row.address } : null,
        request: req,
      });
      if (!verdict.ok) die(verdict.reason);
    }
  }
} else {
  if (!sql) die("--requests is required when the database is off");
  requests = await queueFromDb();
  if (requests.length === 0) {
    console.log("The queue is empty: nothing earned and un-minted. Nothing to do.");
    await sql.end();
    process.exit(0);
  }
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
  let chainOwner = null;
  try {
    chainOwner = await pub.readContract({ address, abi, functionName: "ownerOf", args: [BigInt(req.tokenId)] });
  } catch {
    chainOwner = null; // ownerOf reverts: this id was never minted
  }
  const verdict = decide({ chainOwner, address: req.address });
  rows.push({ ...req, chainOwner, action: verdict.action, reason: verdict.reason });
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
console.log(`database  ${sql ? "queue from racks_to_mint" : "OFF (request file only)"}`);
console.log("");
for (const r of rows) {
  const mark = r.action === "mint" ? "mint" : r.action === "skip" ? "skip" : "REFUSE";
  console.log(`  ${String(r.tokenId).padStart(2)} → ${r.address}  ${mark.padEnd(6)} ${r.reason}`);
}

if (mintable.length === 0) {
  console.log("\nNothing to mint.");
  await sql?.end();
  process.exit(rows.some((r) => r.action === "conflict") ? 1 : 0);
}
if (balance < need * BigInt(mintable.length)) {
  die(`minter has ${formatEther(balance)} iKAS, needs ~${formatEther(need * BigInt(mintable.length))} for ${mintable.length} mint(s). Top it up.`);
}
if (args.send !== true) {
  console.log(`\nDry run: nothing sent. ${mintable.length} mint(s) would be sent. Add --send.`);
  await sql?.end();
  process.exit(0);
}

// Journal: written before waiting, so a re-run never pays twice for the same id.
const journalPath = typeof args.journal === "string" ? args.journal : join(root, "mint-journal.jsonl");
if (!existsSync(journalPath)) writeFileSync(journalPath, "");
const journal = readFileSync(journalPath, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
const note = (entry) => { appendFileSync(journalPath, JSON.stringify({ at: new Date().toISOString(), ...entry }) + "\n"); journal.push(entry); };

// The one write the minter is allowed: fill an empty mint_tx, once.
async function record(req, hash) {
  if (!sql) return;
  const r = await sql.query("select public.record_mint($1::smallint, $2, $3) as ok", [req.tokenId, hash, req.address]);
  if (r.rows[0].ok !== true) console.log(`  ${req.tokenId}: record_mint returned nothing (already recorded?) — the chain has it, the queue keeps it out`);
}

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
      await record(req, seen.txHash);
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
  if (!ok) { await sql?.end(); die(`token ${req.tokenId} did not land on ${req.address}`); }
  await record(req, hash);
}
console.log(`\njournal ${journalPath}`);
await sql?.end();
