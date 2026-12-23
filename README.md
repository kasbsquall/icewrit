# Icewrit

[![ci](https://github.com/kasbsquall/icewrit/actions/workflows/ci.yml/badge.svg)](https://github.com/kasbsquall/icewrit/actions/workflows/ci.yml)

**No key without a trace.** Paste the transaction of a hack on Stellar. Icewrit returns the list of accounts to freeze, ready for the validator vote, and for every account the chain of transfers that ties it to the theft. Any validator re-derives that chain from public ledger data before voting. A person still decides and signs; Icewrit makes the list checkable.

Since Protocol 26, validators can vote to freeze ledger entries (CAP-77). The vote is on a short proposal, an SLP, that carries the list of keys. They have done it twice: [SLP-0006](https://github.com/stellar/stellar-protocol/blob/master/limits/slp-0006.md) (YieldBlox, 61.2M XLM borrowed against a manipulated oracle) and [SLP-0008](https://github.com/stellar/stellar-protocol/blob/master/limits/slp-0008.md) (Mercado Bitcoin hot wallet). SLP-0006 (created 7 May 2026) moved a block that tier-1 validators already held at the overlay layer into network configuration; SLP-0008 was filed on the day of the theft. In both, the key list and its rationale were written by the people answering the incident. Icewrit is for them and for the validators who decide what to vote: it makes the list reproducible, and it shows what was left out and why. SLP-0006 names the risk itself: *"freezing an account entry that is not in scope for this incident response"*.

**Live desk:** https://kasbsquall.github.io/icewrit/ (both freezes, the third incident run blind, plus a live trace that runs in your browser against public Horizon; nothing to install, no wallet).

**Video (1 min 55 s):** https://youtu.be/xVL1k6_G7Ag

[![The freeze desk on the YieldBlox incident: 78.5% of the stolen XLM in the three accounts to freeze, the money flow by hop, and the trace receipt of one key](docs/desk.png)](https://kasbsquall.github.io/icewrit/)

Given the theft transactions and its default parameters (3 hops, 50,000 XLM), Icewrit derives the exact upgrade entry validators voted in both cases, byte for byte.

| Incident | Input | Icewrit output | What validators voted |
|---|---|---|---|
| YieldBlox, 22 Feb 2026 | 1 tx hash | 3 account keys, same order | SLP-0006: identical `ConfigSettingEntry` |
| Mercado Bitcoin, 2 Nov 2026 | 5 tx hashes | 1 account key | SLP-0008: identical `ConfigSettingEntry` |

## How to run

Node 22.12 or newer. No wallet, no keys, no network needed for the checks below: the ledger data of both incidents ships in `cases/`.

```bash
npm install
npm test
```

Verify the two stored proposals offline:

```bash
npm run icewrit -- verify cases/yieldblox/proposal.json --snapshot cases/yieldblox/snapshot
npm run icewrit -- verify cases/mercado-bitcoin/proposal.json --snapshot cases/mercado-bitcoin/snapshot
```

Expected last line: `VERIFIED: 3 of 3 keys re-derived` and `VERIFIED: 1 of 1 keys re-derived`.

Re-run the YieldBlox trace from the exploit hash (replays from the snapshot; delete the folder to hit Horizon live):

```bash
npm run icewrit -- trace --tx 3e81a3f7b6e17cc22d0a1f33e9dcf90e5664b125b9e61f108b8d2f082f2d4657 --until 2026-02-23T00:00:00Z --snapshot cases/yieldblox/snapshot --out proposal.out.json
```

Render the SLP draft:

```bash
npm run icewrit -- slp cases/yieldblox/proposal.json --title "Freeze YieldBlox Exploit Stellar Accounts"
```

Open the freeze desk, the web view of the three incidents (money flow by hop, the keys to freeze with their trace receipts, and the accounts set aside for the operator or for review):

```bash
npm run web
```

Then open http://127.0.0.1:5177. No wallet or account. The desk re-encodes each `ConfigSettingEntry` in the browser with a second encoder (`web/src/check.ts`) and compares it with the entry published in the SLP.

The third tab, **Trace a transaction**, runs the trace live: paste one or more mainnet transaction hashes and the same engine (`src/trace.ts`) reads Horizon from the browser. With the YieldBlox hash it reaches the entry of SLP-0006 in about 9 seconds and 58 requests (measured on 16 Dec 2026; the two real incidents are one click away as examples).

Run the freeze drill on a local network (needs Docker; the first start takes about 8 minutes while Horizon syncs):

```bash
npm run drill
```

It starts `stellar/quickstart` (stellar-core 30), sends the stored YieldBlox `ConfigSettingEntry` through stellar-core's own upgrade path (`get-settings-upgrade-txs`, then the validator vote), and reads the frozen keys back from core. Then it freezes a stand-in attacker account created on that network and repeats a payment that worked before the vote:

```text
1. Voting the packaged proposal (cases/yieldblox/proposal.json)
   stellar-core reports 3 of 3 proposal keys as frozen
2. Stand-in attacker
   payment before the freeze: applied
   payment after the freeze:  rejected {"transaction":"tx_frozen_key_accessed"}
   bystander payment:         applied
DRILL PASSED: frozen account blocked, everyone else unaffected.
```

The transcript of our last run (16 Dec 2026) is in `drill/last-run.txt`.

## On chain

The anchor contract (`anchor/`, Rust, soroban-sdk 30) is deployed on testnet: [`CDNBB4LMER5BVJPEWRQG4G2XWHRLIFGOLZFO57HXJMQIQIDXNGVHVMKF`](https://stellar.expert/explorer/testnet/contract/CDNBB4LMER5BVJPEWRQG4G2XWHRLIFGOLZFO57HXJMQIQIDXNGVHVMKF).

It takes the ledger keys of a proposal and one receipt hash per key, rebuilds the CAP-77 `ConfigSettingEntry` from the keys on chain, and stores the record under `sha256(entry || receipt hashes)`. The id comes from the content, so a validator who holds a proposal file recomputes it and compares one value. A proposal with a key that has no receipt is refused, and a record never changes. The contract does not judge a trace (it cannot replay ledger history); that is `icewrit verify`.

Both packaged proposals are anchored:

| Proposal | Record id | Transaction | Entry hash the contract computed |
|---|---|---|---|
| YieldBlox | `fd88cebb…2e88` | [`042e02f6…c7cb`](https://stellar.expert/explorer/testnet/tx/042e02f60e013e9b09156ff060c1be2ca9e2b0b6da40dfe4e183a437979dc7cb) | `dfda0aa8…eb57`, the sha256 of the SLP-0006 entry |
| Mercado Bitcoin | `9bbd7fce…6d89` | [`380d6e30…24a5`](https://stellar.expert/explorer/testnet/tx/380d6e30239c3d4413b2137c88ce19de58f576e86116f8595e9969898ee524a5) | `a1b2bc55…b045`, the sha256 of the SLP-0008 entry |

Check it yourself (reads the contract with a simulated call; nothing is signed):

```bash
npm run icewrit -- anchor cases/yieldblox/proposal.json --deployment anchor/deployment.json
```

Expected last line: `ANCHORED: testnet contract CDNBB4LMER5BVJPEWRQG4G2XWHRLIFGOLZFO57HXJMQIQIDXNGVHVMKF holds this proposal (3 keys, 3 receipts, ...)`. Edit a receipt in the file and the id changes, so the same command answers `NOT ANCHORED`.

Testnet is reset from time to time. `anchor/deploy.sh <digest-file> <log-dir>` rebuilds, redeploys and re-anchors (one digest line per proposal, from `npm run --silent icewrit -- anchor <proposal.json> --args`); the ids above are from 16 Dec 2026 (`anchor/deployment.json`).

## What the YieldBlox replay shows

From the single borrow transaction, within the 24 hours after the exploit:

| Where the 61,249,278 XLM went | XLM | Share | Icewrit verdict |
|---|---|---|---|
| Three attacker accounts | 48,069,055 | 78.5% | **Freeze** (the three keys of SLP-0006) |
| Binance Deposits | 3,810,000 | 6.2% | Notify the operator |
| ChangeNow | 3,920,000 | 6.4% | Notify the operator |
| StellarBroker Router (contract) | 220,068 | 0.4% | Notify the operator |
| One account active more than 30 days before the theft | 395,044 | 0.6% | Human review |
| Swapped to USDC on the DEX | 4,835,109 | 7.9% | 752,151 USDC still traced |

Source: `cases/yieldblox/proposal.json`. Labels come from the public stellar.expert directory.

The freeze total matches the "about 48M XLM" the incident report cites. The two exchange deposit addresses received 7.73M XLM of traced value; a freeze list that included them would have locked customer funds, so Icewrit routes them to the operator instead.

For Mercado Bitcoin, the proposal is derived in about one second. On mainnet, the frozen-key list changed 15 h 14 min after the attacker's account was created (06:27:24 UTC to ledger 65273932 at 21:41:38 UTC; both times are on Horizon).

## Were the parameters fitted to two cases?

`experiments/sensitivity.ts` re-runs both traces from mainnet with 25 combinations of depth (1 to 5 hops) and threshold (10,000 to 250,000 XLM), and with the trace cut at different hours after the theft. Results in [`experiments/sensitivity.md`](experiments/sensitivity.md):

| | YieldBlox (SLP-0006) | Mercado Bitcoin (SLP-0008) |
|---|---|---|
| Combinations that give the voted list | 12 of 25: every one with 3 or more hops and a threshold of 25,000 XLM or more | 25 of 25 |
| Earliest trace end that already gives every voted key | theft + 3 hours (3 of 3 keys) | theft + 1 hour (1 of 1) |
| What the misses look like | 1 hop: two voted keys not reached. 2 hops: one voted key not reached. No extra account in either | none |

With 3 hops or more, two variants propose an account validators did not vote: one holding 15,385 XLM when the threshold drops to 10,000, and one that received 126,190 XLM between 24 and 48 hours after the theft. Both are named in the file with their receipts; whether they belong in a freeze is a reviewer decision.

The defaults (3 hops, 50,000 XLM) sit inside the stable region. Two hops is too shallow to reach every voted key. An account sitting at the hop limit is never proposed: its outflows were not read, so it goes to review.

To re-run while funds are still moving, trace again with a later `--until` and compare:

```bash
npm run icewrit -- diff cases/yieldblox/proposal.json proposal.out.json
```

It lists the keys the later trace adds and the ones it drops.

## A third incident, run blind

Both published freezes are cases where a freeze was the answer. To see what Icewrit does when it is not, it was run once, with the default parameters and no tuning, on the Ultra Token / Aquarius pool theft of 6 December 2026 (three theft transactions, about 75,850 USDC and USDT0 taken from Soroban pools, later swapped to XLM). Validators filed no freeze for it.

```bash
npm run icewrit -- verify cases/ultra-aquarius/proposal.json --snapshot cases/ultra-aquarius/snapshot
```

| Where the traced value was at trace end (theft + 24 h) | Amount | Icewrit |
|---|---:|---|
| Changelly deposit address | 132,000 XLM | Notify operator |
| Bybit deposit address | 77,485 XLM | Notify operator |
| A Soroban contract | 25,917 USDT0 | Notify operator |
| One account active more than 30 days before the theft | 174,892 XLM | Human review |
| **Keys proposed for a freeze** | **0** | |

The proposal is empty: every address still holding traced value is an exchange, a contract or an account that predates the theft, and none of those enters a freeze list without a person deciding. `test/blind-case.test.ts` replays it offline.

A fourth run shows a limit. The Comet pool theft of 25 August 2026 happened inside Soroban contracts; from its theft transactions the trace sees only contracts. Seeded with the attacker's two exit payments instead (`b4ed8e91…24f8`, `3daa4753…9645`), it follows 747,800.92 USDC to an address the stellar.expert directory lists as NearIntents, and again proposes no key. Icewrit follows classic operations; value that moves only between contracts has to be picked up where it first reaches an account.

## How it works

1. **Seed.** Every transfer inside the theft transactions is the stolen value (classic payments and Stellar Asset Contract transfers).
2. **Trace, stolen first.** Transfers are replayed in ledger order. When a traced address sends an asset, the traced part leaves before its own money. The rule is strict (value stays traced for as long as it can) and deterministic: two people replaying the same ledger reach the same receipts. Path payments carry the trace across assets at the executed rate.
3. **Scope.** Each address is classified before its key can be proposed: shared infrastructure (public directory tags, contracts, addresses too busy to be one actor) is never frozen; accounts older than 30 days go to human review; the rest are candidates, new accounts funded with traced value. The directory labels come from stellar.expert, which is public but off chain, so the SLP draft lists every label the trace relied on as a reviewer input.
4. **Propose.** Keys are encoded as `LedgerKey` XDR and wrapped in a `ConfigSettingEntry` with `CONFIG_SETTING_FROZEN_LEDGER_KEYS_DELTA`, the value an SLP carries. The encoder is 60 lines in `src/xdr.ts` so the bytes can be audited.
5. **Verify.** `icewrit verify` rebuilds the proposal from ledger data and checks every key. A key added without a trace, or a receipt that was edited, is rejected (`test/cases.test.ts`).

## Where Stellar is in the code

| Stellar feature | Where | Evidence |
|---|---|---|
| Soroban contract on testnet | `anchor/src/lib.rs` | contract `CDNBB4LM…`, 7 tests, two anchored proposals |
| CAP-77 frozen ledger keys (Protocol 26) | `src/xdr.ts`, `src/proposal.ts` | byte-identical to SLP-0006 and SLP-0008 (`test/xdr.test.ts`) |
| Stellar Asset Contract transfers | `src/ledger.ts` (`invoke_host_function` balance changes) | the 61.2M XLM borrow from the Blend pool contract is the YieldBlox seed |
| Path payments on the Stellar DEX | `src/trace.ts` | 752,151 USDC traced through swaps |
| Account merges, create-account | `src/ledger.ts` | the `GCJO` key of SLP-0006 is reached through a create-account |

SLP-0006 and SLP-0008 list four account keys between them. Icewrit derives all four (`test/cases.test.ts`).

## Scope

Ledger data and history: by default the trace reads public Horizon, which serves a rolling window of history. `--horizon <url>` points `trace` and `verify --online` at a Horizon you run. An account counts as new only when its own creation is in the history served; one whose creation is not there goes to review, so pruning can never turn a bystander into a freeze candidate. The snapshot folders in `cases/` replay offline whatever any server keeps.

Icewrit prepares and verifies. It does not vote, submit transactions or hold keys.

What `verify` proves: that every key follows from the theft transactions under the published rule, with nothing added and no receipt edited. It does not prove that the seed transactions are the theft or that the rule is the right policy; those stay with the people who sign the SLP. `verify --online` skips the packaged snapshot and reads Horizon directly.

Account keys, not trustline keys: a frozen account entry cannot be the source of a transaction, so the assets it holds stay put, which is the approach of both published SLPs. The trustline encoder exists (`src/xdr.ts`, tested) for a case that needs it.

Unfreezing uses the same entry with `keys_to_unfreeze`. The encoder accepts that list (`frozenKeysDeltaEntry`); Icewrit does not draft unfreeze proposals yet. This version follows payments, path payments, account merges and SAC transfers; it does not follow resting DEX offers, claimable balances, liquidity pool shares or balances inside non-SAC contracts, and it proposes account keys, as both published SLPs do.

## License

Apache-2.0
