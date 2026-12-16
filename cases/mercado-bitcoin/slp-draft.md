## Preamble

```
SLP: TBD
Title: Freeze Mercado Bitcoin Exploit Stellar Account
Authors: TBD
Status: Draft
```

## Summary

This proposal freezes 1 account entry using the frozen ledger key mechanism defined in CAP-0077. Value taken: 6,717,500 XLM, 978,690 USDC, 10,468 EURC, starting 2026-11-02T06:27:24Z.

## Proposed Settings

This proposal applies a `CONFIG_SETTING_FROZEN_LEDGER_KEYS_DELTA` configuration upgrade as defined by CAP-0077.

```
LedgerKey ACCOUNT GDXYRI6IONQA5YTGRLQ6O3FGJ2BWXPJTTQPUXFPSEXSRKBZLFKMZSOLP
```

The full base64 XDR encoded `ConfigSettingEntry` value is listed below.

```
AAAAEgAAAAEAAAAoAAAAAAAAAADviKPIc2AO4maK4edspk6Da70znB9LlfIl5RUHKyqZmQAAAAA=
```

The `keysToUnfreeze` value is empty.

## Settings Change Rationale

### Freeze GDXYRI6IONQA5YTGRLQ6O3FGJ2BWXPJTTQPUXFPSEXSRKBZLFKMZSOLP

Hop 0 from the theft. Holds 6,712,500 XLM, 979,527 USDC, 10,468 EURC of traced value at the end of the window (new account funded with traced value).

Transactions:

- 6,717,490 XLM taken in the theft, 2026-11-02T06:28:19Z [869b6976c19eb51e41d266aa4b5945ad1a63719c8a4dc70e19e41181be898238](https://stellar.expert/explorer/public/tx/869b6976c19eb51e41d266aa4b5945ad1a63719c8a4dc70e19e41181be898238)
- 959,699 USDC taken in the theft, 2026-11-02T06:37:29Z [61199164ab3e7349661b13828d9c32b965e07c2594c7bba614616850817da178](https://stellar.expert/explorer/public/tx/61199164ab3e7349661b13828d9c32b965e07c2594c7bba614616850817da178)
- 18,991 USDC taken in the theft, 2026-11-02T06:47:34Z [093699350051a5291bebcbbc2da01c9bfb1320384786d6ed157db2eed0e69c01](https://stellar.expert/explorer/public/tx/093699350051a5291bebcbbc2da01c9bfb1320384786d6ed157db2eed0e69c01)
- and 3 more receipt link(s) in the proposal file

## Out of Scope

Traced value reached the addresses below. They are not proposed for freezing.

## Verification

Every key above carries a trace receipt. Reviewers can re-derive all of them from public ledger data before voting:

```
icewrit verify proposal.json --snapshot <dir> --online
```
