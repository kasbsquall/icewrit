# AGENTS.md

## How to run

- Node >= 22.12. `npm install`, then `npm test` (31 tests, offline, about 3 seconds).
- Type check: `npm run typecheck`.
- CLI: `npm run icewrit -- <trace|verify|slp> ...` (see README).
- Freeze desk (web): `npm run web`, then http://127.0.0.1:5177. Production build: `npm run web:build` (output in `dist-web/`).
- Freeze drill on a local network: `npm run drill` (needs Docker; see `drill/drill.ts`).
- No environment variables, secrets, wallets or funded accounts are needed.

## Layout

- `src/xdr.ts` LedgerKey and ConfigSettingEntry encoder (CAP-77).
- `src/ledger.ts` Horizon records to normalised transfers.
- `src/trace.ts` deterministic replay ("stolen first").
- `src/scope.ts` blast-radius classification.
- `src/proposal.ts` proposal builder and verifier.
- `src/slp.ts` SLP draft renderer.
- `src/source.ts` HTTP with on-disk snapshots; offline mode throws on a missing response.
- `web/` freeze desk (Vite, plain TypeScript, hand-drawn SVG graph). `web/src/check.ts` is an independent browser encoder used to cross-check the stored entry.
- `drill/drill.ts` votes a proposal on a local stellar-core and checks that the frozen account is blocked.
- `cases/<incident>/` snapshot of public ledger data, stored proposal and SLP draft.

## Rules

- Amounts are bigint stroops. Never use floating point for value.
- A change to the trace rule changes receipts: regenerate `cases/*/proposal.json` and keep `test/cases.test.ts` green against the published SLP entries.
- Snapshots are public mainnet data only.
