# Icewrit

**No key without a trace.** Paste the transaction of a hack on Stellar. Icewrit returns the list of accounts to freeze, ready for the validator vote, and for every account the chain of transfers that ties it to the theft. Any validator re-derives that chain from public ledger data before voting. A person still decides and signs; Icewrit makes the list checkable.

Since Protocol 26, validators can vote to freeze ledger entries (CAP-77). The vote is on a short proposal, an SLP, that carries the list of keys. They have done it twice: [SLP-0006](https://github.com/stellar/stellar-protocol/blob/master/limits/slp-0006.md) (YieldBlox, 61.2M XLM borrowed against a manipulated oracle) and [SLP-0008](https://github.com/stellar/stellar-protocol/blob/master/limits/slp-0008.md) (Mercado Bitcoin hot wallet). SLP-0006 (created 7 May 2026) moved a block that tier-1 validators already held at the overlay layer into network configuration; SLP-0008 was filed on the day of the theft. In both, the key list and its rationale were written by the people answering the incident. Icewrit is for them and for the validators who decide what to vote: it makes the list reproducible, and it shows what was left out and why. SLP-0006 names the risk itself: *"freezing an account entry that is not in scope for this incident response"*.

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
npm run icewrit -- trace \
  --tx 3e81a3f7b6e17cc22d0a1f33e9dcf90e5664b125b9e61f108b8d2f082f2d4657 \
  --until 2026-02-23T00:00:00Z \
  --snapshot cases/yieldblox/snapshot --out /tmp/proposal.json
```

Render the SLP draft:

```bash
npm run icewrit -- slp cases/yieldblox/proposal.json --title "Freeze YieldBlox Exploit Stellar Accounts"
```

Open the freeze desk, the web view of both incidents (money flow by hop, the keys to freeze with their trace receipts, and the accounts set aside for the operator or for review):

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

The transcript of the last run is in `drill/last-run.txt`.

## What the YieldBlox replay shows

From the single borrow transaction, within the 24 hours after the exploit:

| Where the 61,249,278 XLM went | XLM | Share | Icewrit verdict |
|---|---|---|---|
| Three attacker accounts | 48,069,055 | 78.5% | **Freeze** (the three keys of SLP-0006) |
| Binance Deposits | 3,810,000 | 6.2% | Notify the operator |
| ChangeNow | 3,920,000 | 6.4% | Notify the operator |
| StellarBroker Router (contract) | 220,069 | 0.4% | Notify the operator |
| One account active 108 days before the theft | 395,045 | 0.6% | Human review |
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
| What the misses look like | 1 hop: one voted key not reached. 2 hops: 4 to 7 extra accounts that had only forwarded the funds | none |

The defaults (3 hops, 50,000 XLM) sit inside the stable region. Two hops is too shallow: the trace stops at accounts that passed the money on, which is why the default is three.

To re-run while funds are still moving, trace again with a later `--until` and compare:

```bash
npm run icewrit -- diff earlier-proposal.json later-proposal.json
```

It lists the keys the later trace adds and the ones it drops.

## How it works

1. **Seed.** Every transfer inside the theft transactions is the stolen value (classic payments and Stellar Asset Contract transfers).
2. **Trace, stolen first.** Transfers are replayed in ledger order. When a traced address sends an asset, the traced part leaves before its own money. The rule is strict (value stays traced for as long as it can) and deterministic: two people replaying the same ledger reach the same receipts. Path payments carry the trace across assets at the executed rate.
3. **Scope.** Each address is classified before its key can be proposed: shared infrastructure (public directory tags, contracts, addresses too busy to be one actor) is never frozen; accounts older than 30 days go to human review; the rest are candidates, new accounts funded with traced value. The directory labels come from stellar.expert, which is public but off chain, so the SLP draft lists every label the trace relied on as a reviewer input.
4. **Propose.** Keys are encoded as `LedgerKey` XDR and wrapped in a `ConfigSettingEntry` with `CONFIG_SETTING_FROZEN_LEDGER_KEYS_DELTA`, the value an SLP carries. The encoder is 60 lines in `src/xdr.ts` so the bytes can be audited.
5. **Verify.** `icewrit verify` rebuilds the proposal from ledger data and checks every key. A key added without a trace, or a receipt that was edited, is rejected (`test/cases.test.ts`).

## Where Stellar is in the code

| Stellar feature | Where | Evidence |
|---|---|---|
| CAP-77 frozen ledger keys (Protocol 26) | `src/xdr.ts`, `src/proposal.ts` | byte-identical to SLP-0006 and SLP-0008 (`test/xdr.test.ts`) |
| Stellar Asset Contract transfers | `src/ledger.ts` (`invoke_host_function` balance changes) | the 61.2M XLM borrow from the Blend pool contract is the YieldBlox seed |
| Path payments on the Stellar DEX | `src/trace.ts` | 752,151 USDC traced through swaps |
| Account merges, create-account | `src/ledger.ts` | the `GCJO` key of SLP-0006 is reached through a create-account |

SLP-0006 and SLP-0008 list four account keys between them. Icewrit derives all four (`test/cases.test.ts`).

## Scope

Icewrit prepares and verifies. It does not vote, submit transactions or hold keys.

What `verify` proves: that every key follows from the theft transactions under the published rule, with nothing added and no receipt edited. It does not prove that the seed transactions are the theft or that the rule is the right policy; those stay with the people who sign the SLP. `verify --online` skips the packaged snapshot and reads Horizon directly.

Account keys, not trustline keys: a frozen account entry cannot be the source of a transaction, so the assets it holds stay put, which is the approach of both published SLPs. The trustline encoder exists (`src/xdr.ts`, tested) for a case that needs it.

Unfreezing uses the same entry with `keys_to_unfreeze`. The encoder accepts that list (`frozenKeysDeltaEntry`); Icewrit does not draft unfreeze proposals yet. This version follows payments, path payments, account merges and SAC transfers; it does not follow resting DEX offers, claimable balances, liquidity pool shares or balances inside non-SAC contracts, and it proposes account keys, as both published SLPs do.

## License

Apache-2.0
