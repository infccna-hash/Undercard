#!/usr/bin/env node
// Deploy UndercardRacks to Igra.
//
//   DEPLOYER_KEY=0x... node scripts/deploy.mjs \
//     --owner 0xOFFLINE_OWNER --minter 0xSERVER_MINTER \
//     --base "http://100.116.222.114:3100/api/racks/" [--chain 38836] [--rpc URL] [--gas-price GWEI] \
//     [--confirmations 30] [--send]
//
// Without --send it checks everything and prints the plan, sending nothing.
//
// The owner is an address, not a key: the constructor writes it in, so the
// offline owner key never has to touch this machine. DEPLOYER_KEY can be a
// throwaway funded from the faucet; it has no role in the contract afterwards.
import { readFileSync, mkdirSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createPublicClient, createWalletClient, http, formatEther, formatGwei, parseGwei, keccak256, getAddress, encodeDeployData } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { checkPlan, NETWORKS } from "./deploy-plan.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => {
    if (a.startsWith("--")) acc.push([a.slice(2), all[i + 1] && !all[i + 1].startsWith("--") ? all[i + 1] : true]);
    return acc;
  }, []),
);

function die(msg) {
  console.error(`✗ ${msg}`);
  process.exit(1);
}

const key = process.env.DEPLOYER_KEY;
if (!key || !/^0x[0-9a-fA-F]{64}$/.test(key)) die("DEPLOYER_KEY must be set in the environment (0x + 64 hex). Never pass it as an argument.");
const deployer = privateKeyToAccount(key);

const plan = checkPlan({
  chainId: Number(args.chain ?? 38836),
  owner: args.owner,
  minter: args.minter,
  deployer: deployer.address,
  base: args.base,
  mainnet: args.mainnet === true,
});
if (!plan.ok) die(plan.error);
for (const w of plan.warnings) console.warn(`! ${w}`);

const net = NETWORKS[plan.chainId];
const rpc = typeof args.rpc === "string" ? args.rpc : net.rpc;
const chain = {
  id: plan.chainId,
  name: net.name,
  nativeCurrency: { name: "iKAS", symbol: "iKAS", decimals: 18 },
  rpcUrls: { default: { http: [rpc] } },
};

const artifactPath = join(root, "out", "UndercardRacks.json");
if (!existsSync(artifactPath)) die("out/UndercardRacks.json missing: run npm run build first");
const { abi, bytecode } = JSON.parse(readFileSync(artifactPath, "utf8"));

const pub = createPublicClient({ chain, transport: http(rpc, { timeout: 20_000 }) });
let live;
try {
  live = await pub.getChainId();
} catch (e) {
  die(`can't reach ${rpc}: ${e.cause?.code ?? e.shortMessage ?? e.message}`);
}
if (live !== plan.chainId) die(`RPC ${rpc} is chain ${live}, not ${plan.chainId}`);

const ctorArgs = [plan.owner, plan.minter, plan.base];
// Balance first: Igra reverts eth_estimateGas for a sender that cannot pay
// ("gas required exceeds allowance (0)"), so estimating before reading the
// balance turns the one useful message into a stack trace of the bytecode.
const balance = await pub.getBalance({ address: deployer.address });
// The suggestions from this RPC are not usable as-is (eth_gasPrice said 2000 gwei
// while the block base fee is 1 wei), and eth_estimateGas prices the call at the
// suggested fee, so a thin faucet balance fails the estimate even though the same
// transaction is affordable. --gas-price GWEI overrides it, and the estimate uses
// the same number that will be sent.
const suggested = await pub.getGasPrice();
const gasPrice = typeof args["gas-price"] === "string" ? parseGwei(args["gas-price"]) : suggested;
if (gasPrice < suggested) {
  die(`--gas-price ${formatGwei(gasPrice)} gwei is below eth_gasPrice ${formatGwei(suggested)} gwei; the node rejects it, or accepts it and never mines it`);
}
let gas;
try {
  gas = await pub.estimateGas({ account: deployer, data: encodeDeployData({ abi, bytecode, args: ctorArgs }), gasPrice });
} catch (e) {
  const why = e.shortMessage?.split("\n")[0] ?? e.message;
  if (balance === 0n) die(`deployer ${deployer.address} has 0 iKAS on ${net.name}, and the estimate reverts without gas. Top it up from the faucet first.`);
  die(`gas estimate failed on ${net.name}: ${why}`);
}
const need = (gas * gasPrice * 12n) / 10n; // 20% headroom

console.log(`network   ${net.name} (${plan.chainId}) via ${rpc}`);
console.log(`deployer  ${deployer.address}  balance ${formatEther(balance)} iKAS`);
console.log(`owner     ${plan.owner}  (offline; can rotate the minter and freeze metadata)`);
console.log(`minter    ${plan.minter}  (server; can mint, nothing else)`);
console.log(`base      ${plan.base}`);
console.log(`gas       ${gas} at ${formatGwei(gasPrice)} gwei${gasPrice === suggested ? " (the RPC's suggestion)" : ` (--gas-price; the RPC suggests ${formatGwei(suggested)} gwei)`}; need ~${formatEther(need)} iKAS`);
console.log(`bytecode  keccak ${keccak256(bytecode)}`);

// Igra accepts a transaction the sender can't pay for and then never mines it,
// with no receipt. So: refuse here, before sending.
if (balance < need) die(`deployer has ${formatEther(balance)} iKAS, needs ~${formatEther(need)}. Top it up from the faucet first.`);

if (args.send !== true) {
  console.log("\nDry run: nothing sent. Add --send to deploy.");
  process.exit(0);
}

const wallet = createWalletClient({ account: deployer, chain, transport: http(rpc, { timeout: 20_000 }) });
const hash = await wallet.deployContract({ abi, bytecode, args: ctorArgs, gas: (gas * 12n) / 10n, gasPrice });
console.log(`\nsent      ${hash}`);

// Igra drops transactions from reorged-out blocks instead of re-queueing them,
// so wait for a receipt and then for confirmations on top of it.
const receipt = await pub.waitForTransactionReceipt({ hash, confirmations: Number(args.confirmations ?? 30), timeout: 180_000 });
if (receipt.status !== "success" || !receipt.contractAddress) die(`deploy failed: ${receipt.status}`);
const address = getAddress(receipt.contractAddress);

// Read it back: the contract on chain is the one we meant, with the roles we meant.
const read = (functionName) => pub.readContract({ address, abi, functionName });
const [owner, minter, maxId, name, symbol] = await Promise.all(["owner", "minter", "MAX_ID", "name", "symbol"].map(read));
const checks = [
  [getAddress(owner) === plan.owner, `owner ${owner}`],
  [getAddress(minter) === plan.minter, `minter ${minter}`],
  [maxId === 24n, `MAX_ID ${maxId}`],
  [name === "Undercard Racks" && symbol === "RACK", `${name} / ${symbol}`],
];
for (const [ok, what] of checks) console.log(`${ok ? "✓" : "✗"} ${what}`);
if (checks.some(([ok]) => !ok)) die("the deployed contract doesn't match the plan");

const record = {
  contract: "UndercardRacks",
  chainId: plan.chainId,
  address,
  tx: hash,
  block: Number(receipt.blockNumber),
  owner: plan.owner,
  minter: plan.minter,
  base: plan.base,
  bytecodeKeccak: keccak256(bytecode),
  deployedAt: new Date().toISOString(),
};
mkdirSync(join(root, "deployments"), { recursive: true });
const out = join(root, "deployments", `${plan.chainId}.json`);
writeFileSync(out, JSON.stringify(record, null, 2) + "\n");
console.log(`\n✓ deployed at ${address} (block ${record.block}), recorded in deployments/${plan.chainId}.json`);
console.log(`  explorer: ${net.explorer}/address/${address}`);
