/** Builds the vote-ready artefact from a trace, and re-derives it for verification. */
import { toStroops } from "./amount.ts";
import type { Ledger } from "./ledger.ts";
import { meetsThreshold, trace } from "./trace.ts";
import type { Proposal, TracedAccount, TraceParams } from "./types.ts";
import { accountLedgerKey, frozenKeysDeltaEntry } from "./xdr.ts";

function holdsTracedValue(account: TracedAccount, params: TraceParams): boolean {
  const held = new Map(Object.entries(account.held).map(([asset, value]) => [asset, toStroops(value)]));
  return meetsThreshold(held, toStroops(params.minNative), toStroops(params.minOther));
}

export async function buildProposal(ledger: Ledger, params: TraceParams): Promise<{ proposal: Proposal; balances: Record<string, Record<string, string>> }> {
  const result = await trace(ledger, params);
  const holders = result.accounts.filter((account) => holdsTracedValue(account, params));
  const freeze = holders.filter((account) => account.scope.class === "attacker").map((account) => account.address);
  const keys = freeze.map(accountLedgerKey);
  const proposal: Proposal = {
    format: "icewrit/1",
    params,
    incidentStart: result.incidentStart,
    stolen: result.stolen,
    accounts: result.accounts,
    freeze,
    notify: holders.filter((account) => account.scope.class === "infrastructure").map((account) => account.address),
    review: holders.filter((account) => account.scope.class === "review").map((account) => account.address),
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
