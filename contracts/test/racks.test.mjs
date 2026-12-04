import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { chain, key } from "./evm.mjs";

const owner = key(1);   // offline key: rotates the minter, nothing else
const minter = key(2);  // the game server
const alice = key(3);
const bob = key(4);
const zero = "0x0000000000000000000000000000000000000000";

let c, racks;
beforeEach(async () => {
  c = await chain(owner, minter, alice, bob);
  racks = await c.deploy(owner, [owner.address, minter.address, "https://undercard.test/api/racks/"]);
});

const ownerOf = (id) => c.read(racks, "ownerOf", [BigInt(id)]);

test("the minter can mint each of the 24 ids, once", async () => {
  for (let id = 1; id <= 24; id++) {
    const r = await c.tx(minter, racks, "mint", [alice.address, BigInt(id)]);
    assert.ok(r.ok, `id ${id}: ${r.reason}`);
  }
  assert.equal(await c.read(racks, "balanceOf", [alice.address]), 24n);
  const again = await c.tx(minter, racks, "mint", [bob.address, 7n]);
  assert.equal(again.ok, false);
  assert.equal(again.reason, "ERC721InvalidSender");
  assert.equal((await ownerOf(7)).toLowerCase(), alice.address.toLowerCase());
});

test("no id outside 1..24, ever", async () => {
  for (const id of [0n, 25n, 2n ** 256n - 1n]) {
    const r = await c.tx(minter, racks, "mint", [alice.address, id]);
    assert.equal(r.ok, false);
    assert.equal(r.reason, "BadId");
  }
  assert.equal(await c.read(racks, "MAX_ID"), 24n);
});

test("only the minter mints; not the owner, not a player", async () => {
  for (const who of [owner, alice]) {
    const r = await c.tx(who, racks, "mint", [who.address, 1n]);
    assert.equal(r.ok, false);
    assert.equal(r.reason, "NotMinter");
  }
  assert.equal((await c.tx(minter, racks, "mint", [zero, 1n])).reason, "ERC721InvalidReceiver");
});

test("a holder can sell or give their piece; the minter can't move it", async () => {
  await c.tx(minter, racks, "mint", [alice.address, 3n]);
  const steal = await c.tx(minter, racks, "transferFrom", [alice.address, minter.address, 3n]);
  assert.equal(steal.ok, false);
  assert.equal(steal.reason, "ERC721InsufficientApproval");
  const ownerSteal = await c.tx(owner, racks, "transferFrom", [alice.address, owner.address, 3n]);
  assert.equal(ownerSteal.ok, false);

  const give = await c.tx(alice, racks, "transferFrom", [alice.address, bob.address, 3n]);
  assert.ok(give.ok, give.reason);
  assert.equal((await ownerOf(3)).toLowerCase(), bob.address.toLowerCase());
  assert.equal(give.logs[0].eventName, "Transfer");
});

test("there is no burn: no function can make an id mintable again", async () => {
  const fns = (await import("./evm.mjs")).artifact.abi.filter((x) => x.type === "function").map((x) => x.name);
  assert.ok(!fns.some((n) => /burn/i.test(n)), fns.join(","));
});

test("the owner can rotate a leaked minter key; the old key stops working", async () => {
  const fresh = key(5);
  assert.equal((await c.tx(alice, racks, "setMinter", [alice.address])).reason, "OwnableUnauthorizedAccount");
  assert.equal((await c.tx(owner, racks, "setMinter", [zero])).reason, "ZeroAddress");
  assert.ok((await c.tx(owner, racks, "setMinter", [fresh.address])).ok);
  assert.equal((await c.tx(minter, racks, "mint", [alice.address, 1n])).reason, "NotMinter");
});

test("metadata: id appended to the base, and freezing is one-way", async () => {
  await c.tx(minter, racks, "mint", [alice.address, 12n]);
  assert.equal(await c.read(racks, "tokenURI", [12n]), "https://undercard.test/api/racks/12");
  assert.ok((await c.tx(owner, racks, "setBaseURI", ["ipfs://x/"])).ok);
  assert.equal(await c.read(racks, "tokenURI", [12n]), "ipfs://x/12");
  assert.ok((await c.tx(owner, racks, "freezeMetadata")).ok);
  assert.equal((await c.tx(owner, racks, "setBaseURI", ["https://elsewhere/"])).reason, "Frozen");
  assert.equal(await c.read(racks, "tokenURI", [12n]), "ipfs://x/12");
  await assert.rejects(c.read(racks, "tokenURI", [13n]), /ERC721NonexistentToken/);
});

test("ownership hands over in two steps, so a typo can't lose the contract", async () => {
  assert.ok((await c.tx(owner, racks, "transferOwnership", [bob.address])).ok);
  assert.equal((await c.read(racks, "owner")).toLowerCase(), owner.address.toLowerCase());
  assert.ok((await c.tx(bob, racks, "acceptOwnership")).ok);
  assert.equal((await c.read(racks, "owner")).toLowerCase(), bob.address.toLowerCase());
});
