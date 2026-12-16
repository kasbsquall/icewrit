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
  /** Parts of the file outside the frozen keys that differ from what the ledger yields. */
  mismatches: string[];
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
  // The SLP draft is rendered from the whole file, so the whole file has to be the derived one.
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  const failedKeys = new Set(keys.filter((key) => !key.ok).map((key) => key.address));
  const mismatches = [
    ...(same(claimed.stolen, derived.stolen) ? [] : ["stolen value"]),
    ...(claimed.incidentStart === derived.incidentStart ? [] : ["incident start"]),
    ...(same(claimed.notify, derived.notify) ? [] : ["notify list"]),
    ...(same(claimed.review, derived.review) ? [] : ["review list"]),
    ...(same(claimed.upgrade.keysToFreezeHex, derived.upgrade.keysToFreezeHex) || missing.length > 0 || keys.some((key) => !key.ok) ? [] : ["ledger key hex"]),
    ...derived.accounts.filter((account) => !failedKeys.has(account.address) && !same(claimedByAddress.get(account.address), account)).map((account) => `traced account ${account.address}`),
    ...claimed.accounts.filter((account) => !derivedByAddress.has(account.address)).map((account) => `account ${account.address} is not in the trace`),
  ];
  return { ok: upgradeMatches && keys.every((key) => key.ok) && mismatches.length === 0, keys, missing, mismatches, upgradeMatches };
}
