# The racks on Kaspa

The 24 rack pieces get recorded on Kaspa, through Igra (an EVM layer on Kaspa's
BlockDAG), as an ERC-721 collection. This file is the design. The contract is in
`contracts/`; the game-side work (wallet link, mint, reading owners) is not
built yet.

## Decided

- **Halal first.** No paid entry to any fight, no stakes between players, no pot
  made of players' money, nothing random, no staking or yield. Prizes in KAS are
  paid by Undercard, never by other players.
- **Pieces can be sold.** Once a piece is on chain it is an ordinary ERC-721: its
  holder can sell it at a price they name or give it away.
- **Prizes come from us.** For now they are paid by hand from Undercard's own
  wallet; the game records the transaction hash. No server key ever holds prize
  money.

## Network

| | Mainnet | Galleon testnet |
| --- | --- | --- |
| Chain ID | 38833 | 38836 |
| RPC | https://rpc.igralabs.com:8545 | https://galleon-testnet.igralabs.com:8545 |
| Gas token | iKAS (18 decimals) | iKAS |
| Explorer | https://explorer.igralabs.com | https://explorer.galleon-testnet.igralabs.com |

Igra notes that matter for a backend that mints (from Igra's docs):

- A transaction whose value plus gas exceeds the sender's balance is accepted but
  never mined, with no receipt. Check the minter's balance before sending.
- Transactions in reorged-out blocks are dropped, not re-queued. Poll the receipt
  and resubmit.
- No fee cap: check gas settings before signing.
- One block per second. Treat a mint as done after 30 confirmations (~30 s);
  treat a prize payout as done at the `finalized` tag.

## The contract: `UndercardRacks` (`contracts/src/UndercardRacks.sol`)

- ERC-721 "Undercard Racks" / RACK, OpenZeppelin 5.0.2, solc 0.8.28, EVM paris.
- Token ids **1 to 24 and nothing else** (`MAX_ID`, no setter).
- `mint(to, id)` only by `minter`, and each id **once, ever**: OpenZeppelin's
  `_mint` refuses an existing id, and there is **no burn**, so an id exists
  forever once minted. The on-chain twin of "a piece never re-drops".
- `minter` is the game server's key. It can mint and do nothing else: it has no
  tokens and no approval over anyone's, so a leaked server key can't move a
  piece. The owner rotates it with `setMinter`.
- `owner` (two-step handover) is an offline key. It can rotate the minter,
  change the metadata base until `freezeMetadata()`, and nothing else. It can't
  mint and can't move tokens.
- `tokenURI(id)` = base + id.
- Not included (not decided): royalties (ERC-2981).

Tests: `cd contracts && npm test` (compiles with the solc npm package, runs on an
in-process EVM, 8 tests). Mutation check: removing the id guard fails test 2.

## Deploying (`contracts/scripts/deploy.mjs`)

Three keys, three jobs:

- **owner**: offline. Passed as an address only; it never signs the deploy.
- **minter**: the game server's key. Mints, nothing else. Holds only gas.
- **deployer**: any funded key, a throwaway from the faucet is fine. No role
  afterwards.

```
cd contracts
DEPLOYER_KEY=0x... npm run deploy -- \
  --owner 0xOFFLINE --minter 0xSERVER \
  --base "http://100.116.222.114:3100/api/racks/"          # dry run
DEPLOYER_KEY=0x... npm run deploy -- ... --send            # deploy
```

Before sending it refuses: a chain that isn't Igra or an RPC on another chain,
mainnet without `--mainnet`, owner = minter, minter = deployer, a base without
a trailing `/`, a mainnet base that isn't `ipfs://`, a mainnet owner that is
the deployer, and a deployer balance below the gas estimate + 20% (Igra never
mines an unpayable transaction and gives no receipt). After sending it waits
for 30 confirmations, reads back owner, minter, MAX_ID, name and symbol, and
writes `contracts/deployments/<chainId>.json`. Commit that file.

## How a piece gets on chain

1. **The win stays in Postgres.** `claim_item` inside `settle_turn` decides who
   won a piece, exactly as today. Nothing on chain can make anyone win.
2. **Linking a wallet.** The fighter signs a message (EIP-191) with their Igra
   address; the server checks the signature and stores the address. One address
   per fighter.
3. **Minting.** From their rack, the fighter asks to record a piece. The server
   mints the piece's token id to their linked address and stores the tx hash.
   Until then the piece exists only in the database and Undercard holds nothing
   on anyone's behalf.
4. **Ownership after mint.** The chain decides. The game indexes `Transfer`
   events and shows the current holder; the database owner is the winner, the
   chain owner is the holder, and the rack screens say both when they differ
   ("won by A, held by B").
5. **Retired pieces** (earned, holder's account deleted, never minted) are never
   minted.

## Wallet link (built: `20261213000000_racks_chain.sql`, `src/lib/chain/`)

- `IGRA_CHAIN_ID` (default 38836, Galleon) and `NEXT_PUBLIC_SITE_URL` decide the
  chain and the site written into the message. Mainnet (38833) refuses a site
  that isn't https.
- `startWalletLink(address)`: a one-use nonce bound to this fighter **and** this
  address, ten minutes, and an EIP-4361 message with domain, URI, chain id,
  issuedAt and expirationTime. Rate limited (10 an hour).
- `finishWalletLink(message, signature)`: every field compared with what the
  server writes; signature recovered locally (EOA) or asked of the chain
  (EIP-1271); then `link_wallet()` deletes the nonce in one statement
  (`delete ... where nonce and user_id and address and expires_at > now()`)
  and stores the address.
- `profiles.wallet_address`: lowercase `0x` + 40 hex (check), unique.
- `items.token_id`: 1..24 in seed order, unique, and a trigger refuses any
  change.

## Proven end to end, on a local EVM (4 Dec 2026)

The whole loop was run once, with the real database and a local chain, and then
removed: a piece earned, its owner linked a wallet, the queue showed it,
`mint.mjs` minted it, `record_mint` filled the row, the queue emptied.

```
$ node scripts/mint.mjs --chain 38836 --rpc http://127.0.0.1:8545 --send
network   Igra Galleon testnet (38836) via http://127.0.0.1:8545
minter    0x70997970C51812dc3A010C7d01b50e0d17dc79C8  balance 10000 iKAS
gas       70936 at 1.886582292 gwei (eth_gasPrice); worst case per mint ~0.000160591921758374 iKAS
database  queue from racks_to_mint

   1 → 0x90f79bf6eb2c4f870365e785982e1f101e93b906  mint   no owner on chain
  1: sent 0x48e72d9b3615b74e6ea1fbac196966a8ec83049041e5e253a5dcf87749f4a079
  1: ✓ block 2 gasUsed 70936 ownerOf 0x90F79bf6EB2c4f870365E785982E1f101E93b906
```

```
token_id |                              mint_tx                               |                 minted_to
        1 | 0x48e72d9b3615b74e6ea1fbac196966a8ec83049041e5e253a5dcf87749f4a079 | 0x90f79bf6eb2c4f870365e785982e1f101e93b906
rows in racks_to_mint: 0
```

The test profile, the earned row and the mint columns were reset afterwards
(`items with mint_tx = 0`, `items owned = 0`), and the local chain was thrown
away. What is left untested is only the chain identity: Galleon, with the real
minter key and real receipts.

## What it costs to run (measured, 4 Dec 2026)

The gas numbers are measured, not estimated: the contract was deployed and three
pieces minted against a local EVM with `scripts/deploy.mjs --send` and
`scripts/mint.mjs --send`, and the receipts are the source.

| what | gas | at 2000 gwei |
| --- | --- | --- |
| deploy (local EVM) | 1,389,875 | 2.77975 iKAS |
| deploy (Galleon `eth_estimateGas`) | 1,424,695 | 2.84939 iKAS |
| mint, first / new owner | 70,936 | 0.141872 iKAS |
| mint, owner already holds one | 53,836 | 0.107672 iKAS |

So all 24 pieces, worst case with 24 distinct owners: **3.404928 iKAS**, and
**5.433518** if every piece goes to an owner who already holds one. Deploy plus
24 mints: **6.254318 iKAS** worst case.

**The fee floor is the part that bites.** Galleon refuses anything under
2000 gwei, and it refuses it in `eth_sendRawTransaction`, not in
`eth_estimateGas`:

```
legacy    gasPrice 1 gwei                      → Insufficient gas fee: required 2000000000000 wei, provided 1000000000 wei
EIP-1559  maxFeePerGas 2000 gwei, tip 1 wei    → Insufficient gas fee: required 2000000000000 wei, provided 1 wei
```

`eth_gasPrice` reports exactly that floor (`0x1d1a94a2000`), while the block
base fee is 1 wei — the tip carries the whole price. A transaction priced under
`eth_gasPrice` is the case the balance guard exists for: Igra can accept it and
never mine it, with no receipt to read. Both scripts therefore refuse any
`--gas-price` below `eth_gasPrice`, and both size their balance check on
`gas × eth_gasPrice × 1.2`.

The Galleon faucet gives 0.1 iKAS per request with a 0.1 iKAS balance cap, so it
cannot fund a deploy (0.1 iKAS buys 50,000 gas at the floor). Testnet iKAS has
to come from the Igra team, not from repeated drips.

If mainnet keeps the same floor, a mainnet deploy is **~2.85 KAS** and the 24
mints **~3.4 KAS over the life of the game** — that is the number the mainnet
decision should be made on.

## Who is allowed to mint

The minter is a separate OS user (`undercard-minter`) and a separate database
identity (`racks_minter`). It has no new table to trust and no write path in the
web app:

- **the queue is a view**, not a table: `racks_to_mint` returns the pieces that
  were earned, whose owner has a linked wallet, and that have no `mint_tx`. The
  web app writes nothing new for this — linking a wallet is the request.
- **the only write is `record_mint(token_id, tx, to)`**, a security definer
  function that fills an empty `mint_tx` and returns false when the slot is
  already taken. It cannot change an owner, cannot pick another wallet, cannot
  overwrite a tx.
- **nothing else is reachable**: `select` on `items` or `profiles` is
  `permission denied`, so is `update` and `insert`, and the role carries no
  attributes and cannot create objects in `public`. The migration's verification
  block raises if any of that is untrue on the live database.

The password lives in `/home/undercard-minter/db.env` (600, owned by the minter)
and never in the repo; the migration creates the role without one.
`supabase-db` publishes no port, so the minter reaches it through a loopback
tunnel on `127.0.0.1:5445` (`racks-pg-tunnel.service`, a user unit).

**Why the tunnel is not a back door.** `pg_hba.conf` inside the container has
`host all all 127.0.0.1/32 trust`, so anything that reaches PostgreSQL from
*inside* the container logs in as any role with no password. The socat unit runs
on the host, so its connections arrive at PostgreSQL through the Docker bridge
gateway, and `inet_client_addr()` proves it:

```
racks_minter -> {"client_ip":"172.22.0.1/32"}
```

That matches the `172.16.0.0/12 scram-sha-256` rule, not the trust rule. All four
roles are refused without a password:

```
supabase_admin   -> SASL: SCRAM-SERVER-FIRST-MESSAGE: client password must be a string
postgres         -> SASL: SCRAM-SERVER-FIRST-MESSAGE: client password must be a string
authenticator    -> SASL: SCRAM-SERVER-FIRST-MESSAGE: client password must be a string
racks_minter     -> SASL: SCRAM-SERVER-FIRST-MESSAGE: client password must be a string
```

`scripts/tunnel-probe.mjs` runs exactly that and exits non-zero if any of them
gets in. Never run the forwarder inside the container's network namespace: the
source would become 127.0.0.1 and the trust rule would hand out every role.

## Still to build


- `items.mint_tx`, `items.chain_holder`; the queue the web writes for `mint.mjs`
  (a table, not a file); Transfer indexer in the cron.
- `mint.mjs` exists and is proven on a local EVM (plan, database check, gas floor,
  journal, receipt read-back). It still needs the real queue table and a run
  against Galleon once the testnet is funded.
- Metadata: 24 images in one IPFS folder (IMG_CID), then 24 JSON files named
  `1`..`24` with `"image": "ipfs://IMG_CID/N.png"` (META_CID); baseURI =
  `ipfs://META_CID/`, then `freezeMetadata()`. Pin both CIDs, on two services.
- Prize records: amount, recipient, tx hash, written to the Chronicle.
- Galleon testnet end to end first; mainnet only with a stable https domain.
