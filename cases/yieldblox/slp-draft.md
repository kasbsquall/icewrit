## Preamble

```
SLP: TBD
Title: Freeze YieldBlox Exploit Stellar Accounts
Authors: TBD
Status: Draft
```

## Summary

This proposal freezes 3 account entries using the frozen ledger key mechanism defined in CAP-0077. Value taken: 61,249,278 XLM, starting 2026-02-22T00:24:27Z.

## Proposed Settings

This proposal applies a `CONFIG_SETTING_FROZEN_LEDGER_KEYS_DELTA` configuration upgrade as defined by CAP-0077.

```
LedgerKey ACCOUNT GBO7VUL2TOKPWFAWKATIW7K3QYA7WQ63VDY5CAE6AFUUX6BHZBOC2WXC
LedgerKey ACCOUNT GATDQL767ZM2JQTBEG4BQ5WKOQNGAGWZDUN4GYT2UINPEU3RT2UAMVZH
LedgerKey ACCOUNT GCJOPSQNJDUYMWVJ3U7LYWWHM4N7NPWNF3RTOHB76PA67NH6DLWODES4
```

The full base64 XDR encoded `ConfigSettingEntry` value is listed below.

```
AAAAEgAAAAMAAAAoAAAAAAAAAABd+tF6m5T7FBZQJot9W4YB+0PbqPHRAJ4BaUv4J8hcLQAAACgAAAAAAAAAACY4L/7+WaTCYSG4GHbKdBpgGtkdG8NieqIa8lNxnqgGAAAAKAAAAAAAAAAAkufKDUjphlqp3T68WsdnG/a+zS7jNxw/88HvtP4a7OEAAAAA
```

The `keysToUnfreeze` value is empty.

## Settings Change Rationale

### Freeze GBO7VUL2TOKPWFAWKATIW7K3QYA7WQ63VDY5CAE6AFUUX6BHZBOC2WXC

Hop 0 from the theft. Holds 45,068,234 XLM of traced value at the end of the window (new account funded with traced value).

Transactions:

- 61,249,278 XLM taken in the theft, 2026-02-22T00:24:27Z [3e81a3f7b6e17cc22d0a1f33e9dcf90e5664b125b9e61f108b8d2f082f2d4657](https://stellar.expert/explorer/public/tx/3e81a3f7b6e17cc22d0a1f33e9dcf90e5664b125b9e61f108b8d2f082f2d4657)

### Freeze GATDQL767ZM2JQTBEG4BQ5WKOQNGAGWZDUN4GYT2UINPEU3RT2UAMVZH

Hop 1 from the theft. Holds 2,500,814 XLM of traced value at the end of the window (new account funded with traced value).

Transactions:

- 5,000,000 XLM traced from `GBO7` (payment), 2026-02-22T02:16:50Z [ddba30c7be45b713a9764e6a97ead96dd76d43747aeefe9ba2025eb65ff09c64](https://stellar.expert/explorer/public/tx/ddba30c7be45b713a9764e6a97ead96dd76d43747aeefe9ba2025eb65ff09c64)
- 3,000,000 XLM traced from `GBO7` (payment), 2026-02-22T01:43:47Z [3bebed0a423a2091396ac08591b46baa98cfa51c938c6ae04d38c54c6f361c1c](https://stellar.expert/explorer/public/tx/3bebed0a423a2091396ac08591b46baa98cfa51c938c6ae04d38c54c6f361c1c)
- 157,236 USDC traced from `GATD` (path payment), 2026-02-22T02:18:41Z [5abbaddcc05d549b54ba41e000ce6275f75e623da184ce7aee1d3ca1a0778f86](https://stellar.expert/explorer/public/tx/5abbaddcc05d549b54ba41e000ce6275f75e623da184ce7aee1d3ca1a0778f86)
- and 11 more receipt link(s) in the proposal file

### Freeze GCJOPSQNJDUYMWVJ3U7LYWWHM4N7NPWNF3RTOHB76PA67NH6DLWODES4

Hop 2 from the theft. Holds 500,006 XLM of traced value at the end of the window (new account funded with traced value).

Transactions:

- 500,006 XLM traced from `GATD` (create account), 2026-02-22T02:26:15Z [a9c3a68d47975beab4d7e26da1bf9bb305fd3c7f1d2de68b2b03104edb6211bf](https://stellar.expert/explorer/public/tx/a9c3a68d47975beab4d7e26da1bf9bb305fd3c7f1d2de68b2b03104edb6211bf)

## Out of Scope

Traced value reached the addresses below. They are not proposed for freezing.

Shared infrastructure, notify the operator:

- `GABFQIK63R2NETJM7T673EAMZN4RJLLGP3OFUEJU5SZVTGWUKULZJNL6` (Binance Deposits, listed as exchange, memo-required in the stellar.expert directory): 3,810,000 XLM traced.
- `GDBIXGZ3EKI3M4DBM65ADLHVNYIOG7JXGOHW5DHUZQAXPORY3QNO2PNY` (ChangeNow, listed as exchange, memo-required in the stellar.expert directory): 3,920,000 XLM traced.
- `CAOTMWRKNMV5GWSVOMWCTCM5ZZFEQFUSWNLCZXA2KAXD4YG5A4DIPNFT` (contract: its balance belongs to many users): 752,151 USDC traced.
- `CBWP275BNGLHWFTQVB6QHA67MLX7WTX6YZ5LNSUVOK7W2TMKWX7OPYOJ` (StellarBroker Router, contract: its balance belongs to many users): 220,068 XLM traced.

Accounts that predate the theft, for human review:

- `GC2XJKN5VZEMM35F5LRSUP5CWVDZJVM37YKR7UYYXGN3TGKZXMP5FZIB` (active more than 30 days before the theft): 395,044 XLM traced.

## Reviewer inputs

The key list follows from these choices. Change any of them and trace again to see what moves:

- Theft transactions: 3e81a3f7b6e17cc22d0a1f33e9dcf90e5664b125b9e61f108b8d2f082f2d4657
- Trace end: 2026-02-23T00:00:00Z
- Followed: 50000 XLM or more (5000 units of another asset), up to 3 hops
- Directory labels relied on (stellar.expert, off chain): YieldBlox Attacker, Binance Deposits, ChangeNow, StellarBroker Router

## Verification

Every key above carries a trace receipt. Reviewers can re-derive all of them from public ledger data before voting:

```
icewrit verify proposal.json --snapshot <dir> --online
```

## Sign-off

Icewrit prepares this draft; it does not attribute accounts to a person. Confirmed in scope by: (name and organisation of the reviewer)
