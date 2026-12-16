/** Amounts are stroops (1e-7) as bigint, so sums are exact. */
export type Stroops = bigint;

/** "native" or "CODE:ISSUER". */
export type AssetId = string;

/** One movement of value between two addresses, normalised from Horizon. */
export interface Transfer {
  /** Horizon operation id; total order across the ledger. */
  id: bigint;
  time: string;
  tx: string;
  kind: "payment" | "create_account" | "account_merge" | "path_payment" | "contract_transfer";
  from: string;
  to: string;
  asset: AssetId;
  amount: Stroops;
  /** Set when the transfer converts value (path payments). */
  destAsset?: AssetId;
  destAmount?: Stroops;
}

/** "candidate": a new account funded with traced value. A person still signs the proposal. */
export type ScopeClass = "candidate" | "review" | "infrastructure";

export interface ScopeVerdict {
  class: ScopeClass;
  reason: string;
  label?: string;
}

/** One link of a trace receipt: why tainted value arrived at an address. */
export interface ReceiptLink {
  op: string;
  tx: string;
  time: string;
  kind: Transfer["kind"] | "seed";
  from: string;
  asset: AssetId;
  /** Full amount of the operation. */
  amount: string;
  /** Part of it that is traced back to the theft. */
  traced: string;
}

export interface TracedAccount {
  address: string;
  depth: number;
  scope: ScopeVerdict;
  /** Traced value received, per asset. */
  received: Record<AssetId, string>;
  /** Traced value still held at the end of the window, per asset. */
  held: Record<AssetId, string>;
  receipt: ReceiptLink[];
}

export interface TraceParams {
  seedTxs: string[];
  until: string;
  /** Minimum traced XLM (or units of another asset) for an address to be followed and listed. */
  minNative: string;
  minOther: string;
  maxDepth: number;
}

export interface Proposal {
  format: "icewrit/1";
  params: TraceParams;
  incidentStart: string;
  stolen: Record<AssetId, string>;
  accounts: TracedAccount[];
  /** Addresses whose ledger keys go into the CAP-77 upgrade. */
  freeze: string[];
  /** Shared infrastructure: notify the operator, never freeze. */
  notify: string[];
  /** Pre-existing accounts: a human decides. */
  review: string[];
  upgrade: {
    keysToFreezeHex: string[];
    configSettingEntryBase64: string;
  };
}
