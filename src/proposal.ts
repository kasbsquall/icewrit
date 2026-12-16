/** Builds the vote-ready artefact from a trace, and re-derives it for verification. */
import { partition } from "./assemble.ts";
import type { Ledger } from "./ledger.ts";
import { trace } from "./trace.ts";
import type { Proposal, TraceParams } from "./types.ts";
import { accountLedgerKey, frozenKeysDeltaEntry } from "./xdr.ts";

export async function buildProposal(ledger: Ledger, params: TraceParams): Promise<{ proposal: Proposal; balances: Record<string, Record<string, string>> }> {
  const result = await trace(ledger, params);
  const { freeze, notify, review } = partition(result.accounts, params);
  const keys = freeze.map(accountLedgerKey);
  const proposal: Proposal = {
    format: "icewrit/1",
    params,
    incidentStart: result.incidentStart,
    stolen: result.stolen,
    accounts: result.accounts,
    freeze,
    notify,
    review,
    upgrade: {
      keysToFreezeHex: keys.map((key) => key.toString("hex")),
      configSettingEntryBase64: frozenKeysDeltaEntry(keys).toString("base64"),
    },
  };
  return { proposal, balances: result.balances };
}

export interface KeyCheck {
  address: string;
  ok: boolean;
  detail: string;
}

export interface Verification {
  ok: boolean;
  keys: KeyCheck[];
  /** Keys the ledger data supports but the proposal omits. */
  missing: string[];
  upgradeMatches: boolean;
}

/**
 * "No key without a trace": rebuilds the proposal from ledger data alone and checks every
 * key against it. A key is rejected when its receipt does not re-derive.
 */
export async function verifyProposal(ledger: Ledger, claimed: Proposal): Promise<Verification> {
  const { proposal: derived } = await buildProposal(ledger, claimed.params);
  const derivedByAddress = new Map(derived.accounts.map((account) => [account.address, account]));
  const claimedByAddress = new Map(claimed.accounts.map((account) => [account.address, account]));
  const keys = claimed.freeze.map((address): KeyCheck => {
    const mine = derivedByAddress.get(address);
    if (!mine || !derived.freeze.includes(address)) return { address, ok: false, detail: "no trace from the seed transactions reaches this key" };
    const theirs = claimedByAddress.get(address);
    if (JSON.stringify(theirs?.receipt) !== JSON.stringify(mine.receipt)) return { address, ok: false, detail: "receipt differs from the one the ledger yields" };
    return { address, ok: true, detail: `${mine.receipt.length} receipt link(s) re-derived` };
  });
  const expectedEntry = frozenKeysDeltaEntry(claimed.freeze.map(accountLedgerKey)).toString("base64");
  const upgradeMatches = expectedEntry === claimed.upgrade.configSettingEntryBase64;
  const missing = derived.freeze.filter((address) => !claimed.freeze.includes(address));
  return { ok: upgradeMatches && keys.every((key) => key.ok), keys, missing, upgradeMatches };
}
