# AGENTS.md

## How to run

- Node >= 22.12. `npm install`, then `npm test` (49 tests, offline, about 3 seconds). `npm run lint`, `npm run typecheck` and `npm run coverage` run in CI and must stay clean.
- Type check: `npm run typecheck`.
- CLI: `npm run icewrit -- <trace|verify|slp> ...` (see README).
- Freeze desk (web): `npm run web`, then http://127.0.0.1:5177. Production build: `npm run web:build` (output in `dist-web/`).
- On-chain anchor check: `npm run icewrit -- anchor cases/yieldblox/proposal.json --deployment anchor/deployment.json` (testnet contract in `anchor/deployment.json`; redeploy with `anchor/deploy.sh`).
- Freeze drill on a local network: `npm run drill` (needs Docker; see `drill/drill.ts`).
- No environment variables, secrets, wallets or funded accounts are needed.

## Layout

- `src/xdr.ts` LedgerKey and ConfigSettingEntry encoder (CAP-77).
- `src/ledger.ts` Horizon records to normalised transfers.
- `src/trace.ts` deterministic replay ("stolen first").
- `src/scope.ts` blast-radius classification.
- `src/proposal.ts` proposal builder and verifier.
- `src/slp.ts` SLP draft renderer.
- `src/net.ts` Horizon and directory URLs, the `JsonSource` interface and the fetch with retries (Node and browser).
- `src/source.ts` on-disk snapshots; offline mode throws on a missing response.
- `src/assemble.ts` sorts traced accounts into freeze, notify and review.
- `src/anchor.ts` digest of a proposal for the on-chain anchor and the check against the contract.
- `anchor/` Soroban contract (Rust, soroban-sdk 30) that records a traced proposal on chain. Tests: `cd anchor && cargo test` (on Windows run it in WSL or Linux; the GNU linker rejects the test cdylib).
- `web/` freeze desk (Vite, plain TypeScript, hand-drawn SVG graph). `web/src/check.ts` is an independent browser encoder used to cross-check the stored entry. `web/src/live.ts` runs the trace engine in the browser against Horizon.
- `drill/drill.ts` votes a proposal on a local stellar-core and checks that the frozen account is blocked.
- `cases/<incident>/` snapshot of public ledger data, stored proposal and SLP draft.

## Rules

- Amounts are bigint stroops. Never use floating point for value.
- A change to the trace rule changes receipts: regenerate `cases/*/proposal.json` and keep `test/cases.test.ts` green against the published SLP entries.
- Snapshots are public mainnet data only.
