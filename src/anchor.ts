/**
 * Digest of a proposal for the on-chain anchor (anchor/src/lib.rs), and the check that a
 * record read from the contract is the record of this proposal.
 */
import { createHash } from "node:crypto";
import { Account, BASE_FEE, Contract, nativeToScVal, rpc, scValToNative, TransactionBuilder } from "@stellar/stellar-sdk";
import type { Proposal } from "./types.ts";

export interface AnchorDigest {
  /** Content id of the record: sha256(entry || receipt hashes). The contract derives the same value. */
  id: string;
  /** sha256 of the ConfigSettingEntry; the contract recomputes it from the keys. */
  entry: string;
  keys: string[];
  /** sha256 of the trace receipt of each frozen key, in proposal order. */
  receipts: string[];
}

export interface AnchorRecord {
  author: string;
  entry: string;
  keys: string[];
  receipts: string[];
  ledger: number;
}

function sha256(data: string | Buffer): string {
  return createHash("sha256").update(data).digest("hex");
}

export function anchorDigest(proposal: Proposal): AnchorDigest {
  const receiptOf = new Map(proposal.accounts.map((account) => [account.address, account.receipt]));
  const entry = Buffer.from(proposal.upgrade.configSettingEntryBase64, "base64");
  const receipts = proposal.freeze.map((address) => sha256(JSON.stringify(receiptOf.get(address))));
  return {
    id: sha256(Buffer.concat([entry, ...receipts.map((hash) => Buffer.from(hash, "hex"))])),
    entry: sha256(entry),
    keys: proposal.upgrade.keysToFreezeHex,
    receipts,
  };
}

/** Differences between what the contract holds and what the proposal file yields; empty means identical. */
export function compareAnchor(digest: AnchorDigest, record: AnchorRecord): string[] {
  const problems: string[] = [];
  if (record.entry !== digest.entry) problems.push("entry hash differs: the anchored keys do not encode to this proposal's ConfigSettingEntry");
  if (record.keys.join() !== digest.keys.join()) problems.push("the anchored ledger keys differ from the proposal");
  if (record.receipts.join() !== digest.receipts.join()) problems.push("a trace receipt was changed after anchoring");
  return problems;
}

/** Reads the record of a proposal from the anchor contract with a simulated call: nothing is signed or sent. */
export async function readAnchor(rpcUrl: string, passphrase: string, contractId: string, id: string): Promise<AnchorRecord | null> {
  const server = new rpc.Server(rpcUrl);
  // A simulation needs a syntactically valid source; the contract account itself never signs.
  const source = new Account("GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF", "0");
  const call = new Contract(contractId).call("get", nativeToScVal(Buffer.from(id, "hex"), { type: "bytes" }));
  const tx = new TransactionBuilder(source, { fee: BASE_FEE, networkPassphrase: passphrase }).addOperation(call).setTimeout(30).build();
  const result = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(result)) throw new Error(`The anchor contract did not answer: ${result.error}`);
  const value = result.result ? (scValToNative(result.result.retval) as Record<string, unknown> | null) : null;
  if (!value) return null;
  const hex = (bytes: unknown) => Buffer.from(bytes as Uint8Array).toString("hex");
  return {
    author: String(value.author),
    entry: hex(value.entry_hash),
    keys: (value.keys as unknown[]).map(hex),
    receipts: (value.receipts as unknown[]).map(hex),
    ledger: Number(value.ledger),
  };
}
