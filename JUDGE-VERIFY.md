# Verify Icewrit in five minutes

Everything below runs from a clean clone with Node 22.12 or newer. No wallet, no keys, no environment variables. Steps 1 to 3 need no network.

## 1. Build and test (about a minute and a half, most of it `npm install`)

```bash
npm install
npm test
```

Expected: `Tests  41 passed (41)`. The tests that carry the claims:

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

Compare the `configSettingEntryBase64` of each `proposal.json` with the entry published by the validators:

- [SLP-0006](https://github.com/stellar/stellar-protocol/blob/master/limits/slp-0006.md), YieldBlox: `AAAAEgAAAAMAAAAoAAAAAAAAAABd+tF6m5T7FBZQJot9W4YB+0PbqPHRAJ4BaUv4J8hcLQAAACgAAAAAAAAAACY4L/7+WaTCYSG4GHbKdBpgGtkdG8NieqIa8lNxnqgGAAAAKAAAAAAAAAAAkufKDUjphlqp3T68WsdnG/a+zS7jNxw/88HvtP4a7OEAAAAA`
- [SLP-0008](https://github.com/stellar/stellar-protocol/blob/master/limits/slp-0008.md), Mercado Bitcoin: `AAAAEgAAAAEAAAAoAAAAAAAAAADviKPIc2AO4maK4edspk6Da70znB9LlfIl5RUHKyqZmQAAAAA=`

## 3. Try to cheat it

Open `cases/yieldblox/proposal.json`, change any amount (a receipt, the stolen total, what an exchange received) or swap an address in `freeze`, and run the verify command again. It prints `REJECT` for what was changed, ends with `NOT VERIFIED` and exits with code 1. That is the rule of the project: no key without a trace.

## 4. Open the freeze desk

```bash
npm run web
```

http://127.0.0.1:5177 shows both incidents. Click any account to read its trace receipt. The tab **Trace a transaction** runs the trace live against mainnet Horizon from your browser: click the "YieldBlox, 1 hash" example and then Trace. It should end with "identical, byte for byte, to SLP-0006" (about 9 seconds, 58 requests when measured on 16 Dec 2026).

<!-- anchor -->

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
| The anchor contract | Deployed on testnet by us during the hackathon (step 5) |

## Where Icewrit stops

It prepares and verifies; it does not vote, sign or submit a freeze. It follows payments, path payments, account merges and Stellar Asset Contract transfers. It does not follow resting DEX offers or balances inside contracts that are not SACs, and it proposes account keys, as both published SLPs do.
