# Icewrit

**No key without a trace.** Icewrit turns the transaction hash of a theft on Stellar into a vote-ready CAP-77 freeze proposal, and attaches to every ledger key a trace receipt that any validator re-derives from public ledger data before voting.

Stellar validators have frozen stolen funds twice with CAP-77: [SLP-0006](https://github.com/stellar/stellar-protocol/blob/master/limits/slp-0006.md) (YieldBlox, 61.2M XLM borrowed against a manipulated oracle) and [SLP-0008](https://github.com/stellar/stellar-protocol/blob/master/limits/slp-0008.md) (Mercado Bitcoin hot wallet). Both proposals were assembled by hand. SLP-0006 names the risk itself: *"freezing an account entry that is not in scope for this incident response"*.

Given only the theft transactions, Icewrit derives the exact upgrade entry validators voted in both cases, byte for byte.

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

For Mercado Bitcoin, the proposal is derived in about one second. On mainnet, the frozen-key list changed 15 h 14 min after the attacker's account was created (06:27:24 UTC to ledger 65273932 at 21:41:38 UTC).

## How it works

1. **Seed.** Every transfer inside the theft transactions is the stolen value (classic payments and Stellar Asset Contract transfers).
2. **Trace, stolen first.** Transfers are replayed in ledger order. When a traced address sends an asset, the traced part leaves before its own money. The rule is conservative and deterministic: two people replaying the same ledger reach the same receipts. Path payments carry the trace across assets at the executed rate.
3. **Scope.** Each address is classified before its key can be proposed: shared infrastructure (public directory tags, contracts, addresses too busy to be one actor) is never frozen; accounts older than 30 days go to human review; the rest are attacker accounts.
4. **Propose.** Keys are encoded as `LedgerKey` XDR and wrapped in a `ConfigSettingEntry` with `CONFIG_SETTING_FROZEN_LEDGER_KEYS_DELTA`, the value an SLP carries. The encoder is 60 lines in `src/xdr.ts` so the bytes can be audited.
5. **Verify.** `icewrit verify` rebuilds the proposal from ledger data and checks every key. A key added without a trace, or a receipt that was edited, is rejected (`test/cases.test.ts`).

## Where Stellar is in the code

| Stellar feature | Where | Evidence |
|---|---|---|
| CAP-77 frozen ledger keys (Protocol 26) | `src/xdr.ts`, `src/proposal.ts` | byte-identical to SLP-0006 and SLP-0008 (`test/xdr.test.ts`) |
| Stellar Asset Contract transfers | `src/ledger.ts` (`invoke_host_function` balance changes) | the 61.2M XLM borrow from the Blend pool contract is the YieldBlox seed |
| Path payments on the Stellar DEX | `src/trace.ts` | 752,151 USDC traced through swaps |
| Account merges, create-account | `src/ledger.ts` | the `GCJO` key of SLP-0006 is reached through a create-account |

Mainnet today holds four frozen account keys (`getLedgerEntries` on the `frozen_ledger_keys` config setting). Icewrit derives all four.

## Scope

Icewrit prepares and verifies. It does not vote, submit transactions or hold keys. This version follows payments, path payments, account merges and SAC transfers; it does not follow resting DEX offers or balances inside non-SAC contracts, and it proposes account keys, as both published SLPs do.

## License

Apache-2.0
