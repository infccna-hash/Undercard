import { test } from "node:test";
import assert from "node:assert/strict";
import { checkPlan } from "../scripts/deploy-plan.mjs";

const owner = "0x1111111111111111111111111111111111111111";
const minter = "0x2222222222222222222222222222222222222222";
const deployer = "0x3333333333333333333333333333333333333333";
const ok = { chainId: 38836, owner, minter, deployer, base: "http://100.116.222.114:3100/api/racks/" };
const err = (p) => checkPlan({ ...ok, ...p }).error;

test("a Galleon plan with three different keys passes, with the http warning", () => {
  const r = checkPlan(ok);
  assert.equal(r.ok, true);
  assert.match(r.warnings.join(" "), /http metadata/);
});

test("not Igra, or mainnet without saying so", () => {
  assert.match(err({ chainId: 1 }), /not Igra/);
  assert.match(err({ chainId: 38833, base: "ipfs://cid/" }), /--mainnet/);
});

test("roles: owner, minter and deployer can't collapse into one key", () => {
  assert.match(err({ minter: owner }), /different keys/);
  assert.match(err({ minter: deployer }), /minter must not be the deployer/);
  assert.match(err({ owner: "0x0000000000000000000000000000000000000000" }), /zero/);
  assert.match(err({ owner: "nope" }), /must be an address/);
  assert.equal(checkPlan({ ...ok, owner: deployer }).ok, true); // allowed on testnet, with a warning
  assert.match(checkPlan({ ...ok, owner: deployer }).warnings.join(" "), /offline/);
  assert.match(err({ chainId: 38833, mainnet: true, owner: deployer, base: "ipfs://cid/" }), /offline key/);
});

test("metadata base: ends with /, and only ipfs on mainnet", () => {
  assert.match(err({ base: "https://x/api/racks" }), /end with/);
  assert.match(err({ base: "" }), /required/);
  assert.match(err({ base: "ftp://x/" }), /not allowed/);
  assert.match(err({ chainId: 38833, mainnet: true, base: "https://undercard.example/api/racks/" }), /ipfs/);
  assert.equal(checkPlan({ ...ok, chainId: 38833, mainnet: true, base: "ipfs://bafyMETA/" }).ok, true);
});
