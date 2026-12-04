import { test } from "node:test";
import assert from "node:assert/strict";
import { parseRequests, gasPriceGuard, batchCost, decide, fromJournal, verifyAgainst, MAX_ID } from "../scripts/mint-plan.mjs";

const A = "0x" + "a".repeat(40);
const B = "0x" + "b".repeat(40);

test("requests: ids are 1..24, unique, with a real address", async () => {
  const ok = parseRequests([{ tokenId: 1, address: A }, { tokenId: 24, address: B }]);
  assert.equal(ok.ok, true);
  assert.equal(ok.requests.length, 2);
  assert.equal(ok.requests[0].address, A.toLowerCase());
  assert.equal(MAX_ID, 24n);

  for (const bad of [
    [{ tokenId: 0, address: A }],
    [{ tokenId: 25, address: A }],
    [{ tokenId: 1.5, address: A }],
    [{ tokenId: "1", address: A }],
    [{ tokenId: 1, address: "0x123" }],
    [{ tokenId: 1, address: A }, { tokenId: 1, address: B }],
    { tokenId: 1, address: A },
  ]) {
    assert.equal(parseRequests(bad).ok, false, JSON.stringify(bad));
  }
});

test("gas price never goes under eth_gasPrice", async () => {
  const under = gasPriceGuard({ requested: 1_000_000_000n, suggested: 2_000_000_000_000n });
  assert.equal(under.ok, false);
  assert.match(under.error, /below eth_gasPrice/);

  const exact = gasPriceGuard({ requested: 2_000_000_000_000n, suggested: 2_000_000_000_000n });
  assert.equal(exact.ok, true);
  assert.equal(exact.overridden, false);

  const above = gasPriceGuard({ requested: 3_000_000_000_000n, suggested: 2_000_000_000_000n });
  assert.equal(above.ok, true);
  assert.equal(above.overridden, true);

  const none = gasPriceGuard({ requested: null, suggested: 2_000_000_000_000n });
  assert.equal(none.ok, true);
  assert.equal(none.gasPrice, 2_000_000_000_000n);

  assert.equal(gasPriceGuard({ requested: null, suggested: null }).ok, false);
});

test("the batch cost carries 20% headroom on the real price", async () => {
  const gas = 100_000n;
  const price = 2_000_000_000_000n;
  assert.equal(batchCost({ gas, gasPrice: price, count: 1 }), 240_000_000_000_000_000n);
  assert.equal(batchCost({ gas, gasPrice: price, count: 3 }), 720_000_000_000_000_000n);
});

test("the chain decides: mint only when nobody owns the id", async () => {
  assert.equal(decide({ chainOwner: null, address: A }).action, "mint");
  assert.equal(decide({ chainOwner: A, address: A }).action, "skip");
  assert.equal(decide({ chainOwner: A.toUpperCase().replace("0X", "0x"), address: A }).action, "skip");
  const other = decide({ chainOwner: B, address: A });
  assert.equal(other.action, "conflict");
  assert.match(other.reason, /already owned by/);
});

test("a journal entry stops a second broadcast for the same id", async () => {
  const entries = [{ tokenId: 5, address: A.toLowerCase(), txHash: "0xdead", status: "sent" }];
  assert.equal(fromJournal(entries, { tokenId: 5, address: A }).known, true);
  assert.equal(fromJournal(entries, { tokenId: 5, address: A }).txHash, "0xdead");
  assert.equal(fromJournal(entries, { tokenId: 6, address: A }).known, false);
  assert.equal(fromJournal(entries, { tokenId: 5, address: B }).known, false);
});

test("the database must back the request: earned, owned, and the same wallet", async () => {
  const request = { tokenId: 7, address: A.toLowerCase(), userId: "u-1" };
  const earned = { token_id: 7, owner_id: "u-1", earned_at: "2026-12-04T20:23:29Z" };
  const profile = { id: "u-1", wallet_address: A.toLowerCase() };

  assert.equal(verifyAgainst({ item: earned, profile, request }).ok, true);

  const cases = [
    [{ item: null, profile }, /no item row/],
    [{ item: { ...earned, earned_at: null }, profile }, /never earned/],
    [{ item: { ...earned, owner_id: null }, profile: null }, /has no owner/],
    [{ item: { ...earned, owner_id: "u-2" }, profile }, /another fighter/],
    [{ item: earned, profile: null }, /owner profile missing/],
    [{ item: earned, profile: { id: "u-1", wallet_address: null } }, /no wallet linked/],
    [{ item: earned, profile: { id: "u-1", wallet_address: B } }, /wallet 0xbbb/],
  ];
  for (const [input, re] of cases) {
    const r = verifyAgainst({ ...input, request });
    assert.equal(r.ok, false, JSON.stringify(input));
    assert.match(r.reason, re);
  }

  // A request that names no user still has to match the owner's wallet.
  assert.equal(verifyAgainst({ item: earned, profile, request: { ...request, userId: null } }).ok, true);
  assert.equal(verifyAgainst({ item: earned, profile: { id: "u-1", wallet_address: B }, request: { ...request, userId: null } }).ok, false);
});
