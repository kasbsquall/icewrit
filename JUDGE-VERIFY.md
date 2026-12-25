# Verify Icewrit in five minutes

Everything below runs from a clean clone with Node 22.12 or newer. No wallet, no keys, no environment variables. Steps 1 to 3 need no network.

## 1. Build and test (about a minute and a half, most of it `npm install`)

```bash
npm install
npm test
```

Expected: `Tests  49 passed (49)`. `npm run coverage` prints the same run with coverage (92% of statements and 94% of lines across the engine and the desk view model; the CLI wrapper is excluded), and `npm run lint` is clean. The tests that carry the claims:

| Claim | Test |
|---|---|
| From the theft transactions alone, Icewrit derives the exact entry validators voted | `test/cases.test.ts`, "derives the exact upgrade entry validators voted" (SLP-0006 and SLP-0008) |
| A key added without a trace is rejected | `test/cases.test.ts`, "rejects a key that someone added without a trace to the theft" |
| An edited receipt is rejected | `test/cases.test.ts`, "rejects a key whose receipt was edited" |
| An exchange deposit address never becomes a key to freeze | `test/cases.test.ts`, "never lists an exchange deposit address as a key to freeze" |
| The browser encoder and the CLI encoder agree | `test/web-check.test.ts` |
| The live trace of the desk builds the same proposal as the CLI | `test/web-check.test.ts`, "builds the stored proposal from the packaged ledger data" |

## 2. Re-derive both proposals offline

```bash
npm run icewrit -- verify cases/yieldblox/proposal.json --snapshot cases/yieldblox/snapshot
npm run icewrit -- verify cases/mercado-bitcoin/proposal.json --snapshot cases/mercado-bitcoin/snapshot
```

Expected last lines: `VERIFIED: 3 of 3 keys re-derived` and `VERIFIED: 1 of 1 keys re-derived`.

The same check against mainnet as it is today, with no stored data (about 10 seconds each; add `--horizon <url>` to use your own Horizon):

```bash
npm run icewrit -- verify cases/yieldblox/proposal.json --snapshot .cache/fresh --online
```

Compare the `configSettingEntryBase64` of each `proposal.json` with the entry published by the validators:

- [SLP-0006](https://github.com/stellar/stellar-protocol/blob/master/limits/slp-0006.md), YieldBlox: `AAAAEgAAAAMAAAAoAAAAAAAAAABd+tF6m5T7FBZQJot9W4YB+0PbqPHRAJ4BaUv4J8hcLQAAACgAAAAAAAAAACY4L/7+WaTCYSG4GHbKdBpgGtkdG8NieqIa8lNxnqgGAAAAKAAAAAAAAAAAkufKDUjphlqp3T68WsdnG/a+zS7jNxw/88HvtP4a7OEAAAAA`
- [SLP-0008](https://github.com/stellar/stellar-protocol/blob/master/limits/slp-0008.md), Mercado Bitcoin: `AAAAEgAAAAEAAAAoAAAAAAAAAADviKPIc2AO4maK4edspk6Da70znB9LlfIl5RUHKyqZmQAAAAA=`

## 3. Try to cheat it

Open `cases/yieldblox/proposal.json`, change any amount (a receipt, the stolen total, what an exchange received) or swap an address in `freeze`, and run the verify command again. It prints `REJECT` for what was changed, ends with `NOT VERIFIED` and exits with code 1. That is the rule of the project: no key without a trace.

## 4. Open the freeze desk

```bash
npm run web
```

http://127.0.0.1:5177 shows both freezes and the third incident run blind. Click any account to read its trace receipt. The tab **Trace a transaction** runs the trace live against mainnet Horizon from your browser: click the "YieldBlox, 1 hash" example and then Trace. It should end with "identical, byte for byte, to SLP-0006" (about 9 seconds, 58 requests when measured on 16 Dec 2026).

## 5. Check the on-chain anchor (testnet)

Contract: [`CDKPRSLJ4CWICJTU2MVPFMDCRUZU2S6IBYIOCIXOEA7LRO3AVAHXQDLS`](https://stellar.expert/explorer/testnet/contract/CDKPRSLJ4CWICJTU2MVPFMDCRUZU2S6IBYIOCIXOEA7LRO3AVAHXQDLS), deployed in [`c5f0f525…a66a`](https://stellar.expert/explorer/testnet/tx/c5f0f52563d6fae42ec72c0fe5537f96fb37a48fb84c727a57e8a849e31ba66a). Anchoring transactions: [YieldBlox](https://stellar.expert/explorer/testnet/tx/4452b62c2650df0fe35b97149dd808b841d496265d452704ba8570c20320ad69), [Mercado Bitcoin](https://stellar.expert/explorer/testnet/tx/daf90fb26e229df99708fdf0e42c32b97491d095ea5a329303f0f7737510b109).

```bash
npm run icewrit -- anchor cases/yieldblox/proposal.json --deployment anchor/deployment.json
npm run icewrit -- anchor cases/mercado-bitcoin/proposal.json --deployment anchor/deployment.json
```

Expected last line of each: `ANCHORED: testnet contract CDKPRSLJ4CWICJTU2MVPFMDCRUZU2S6IBYIOCIXOEA7LRO3AVAHXQDLS holds this proposal`. The command computes the record id from the file, reads the record from the contract through Soroban RPC with a simulated call, and compares keys, receipt hashes and the entry hash the contract computed on chain. With the Stellar CLI (30 or later) and any funded testnet identity you can ask the contract directly:

```bash
stellar keys generate judge --network testnet --fund
stellar contract invoke --id CDKPRSLJ4CWICJTU2MVPFMDCRUZU2S6IBYIOCIXOEA7LRO3AVAHXQDLS --network testnet --source-account judge -- entry_hash --keys '["0000000000000000ef88a3c873600ee2668ae1e76ca64e836bbd339c1f4b95f225e515072b2a9999"]'
```

It returns `a1b2bc55dbcde0f4b0ca385ca69d596f4816cef912f60b4ab9fdd6e16e6ab045`, the sha256 of the entry published in SLP-0008.

Contract tests: `cd anchor && cargo test` (7 tests; on Windows use WSL or Linux, the GNU linker rejects the test library).

The contract is a verified build (SEP-55): GitHub Actions compiled the wasm from this repository, attested it, and that file is what runs on chain.

```bash
curl -s https://api.stellar.expert/explorer/testnet/contract/CDKPRSLJ4CWICJTU2MVPFMDCRUZU2S6IBYIOCIXOEA7LRO3AVAHXQDLS
curl -s https://api.github.com/repos/kasbsquall/icewrit/attestations/sha256:9a0142ca40c7143d70f85cb5fb07c5834bcc593705e771a337037259ee590e00
```

Expected: the first shows `"wasm": "9a0142ca…"` and `"validation": {"status": "verified", …}`; the second returns the build provenance, whose subject digest is that same hash and whose source is this repository.

## 6. Freeze drill on a local network (optional, needs Docker)

```bash
npm run drill
```

Votes the packaged YieldBlox entry on a local stellar-core 30 through core's own upgrade path, reads the three frozen keys back from core, then freezes a stand-in account and shows its payment rejected with `tx_frozen_key_accessed`. The first start takes about 8 minutes while Horizon syncs. The transcript of our last run is in `drill/last-run.txt`.

## What is real and what is packaged

| Item | Status |
|---|---|
| Ledger data in `cases/*/snapshot` | Real mainnet responses from Horizon and the stellar.expert directory, stored so the checks run offline. Delete a snapshot folder and the trace command fetches them again |
| The two incidents | Real: YieldBlox (22 Feb 2026) and Mercado Bitcoin (2 Nov 2026), frozen by validators through SLP-0006 and SLP-0008 |
| Theft transactions | Real mainnet hashes, listed in `params.seedTxs` of each proposal |
| The live trace tab | Real: reads `horizon.stellar.org` at the moment you press Trace |
| The freeze drill | A local network. A CAP-77 freeze on mainnet or testnet takes a validator vote, which a hackathon project cannot and should not trigger |
| The anchor contract | Built and attested by GitHub Actions, deployed on testnet by us on 23 Dec 2026 (step 5). It is a commitment to keys and receipts, not a judge of the trace |

## Where Icewrit stops

It prepares and verifies; it does not vote, sign or submit a freeze. It follows payments, path payments, account merges and Stellar Asset Contract transfers. It does not follow resting DEX offers or balances inside contracts that are not SACs, and it proposes account keys, as both published SLPs do.
