/**
 * Follows stolen value hop by hop.
 *
 * Rule ("stolen first"): when a traced address sends an asset, the traced part of what it
 * holds leaves before its own money. It is the strict reading (value stays traced for as long
 * as it can), and it is deterministic, so two people replaying the same ledger data reach
 * the same receipts.
 */
import { fromStroops, minStroops, toStroops } from "./amount.ts";
import type { Ledger, TxInfo } from "./ledger.ts";
import { classify } from "./scope.ts";
import type { AssetId, ReceiptLink, ScopeVerdict, Stroops, TracedAccount, TraceParams, Transfer } from "./types.ts";

interface Tally {
  depth: number;
  received: Map<AssetId, Stroops>;
  held: Map<AssetId, Stroops>;
  receipt: ReceiptLink[];
}

export interface TraceResult {
  incidentStart: string;
  stolen: Record<AssetId, string>;
  accounts: TracedAccount[];
  /** Live balances at trace time, for the report only; never part of a receipt. */
  balances: Record<string, Record<AssetId, string>>;
}

const MAX_ROUNDS = 12;

function add(map: Map<AssetId, Stroops>, asset: AssetId, amount: Stroops): void {
  map.set(asset, (map.get(asset) ?? 0n) + amount);
}

function toRecord(map: Map<AssetId, Stroops>): Record<AssetId, string> {
  return Object.fromEntries([...map].filter(([, value]) => value > 0n).map(([asset, value]) => [asset, fromStroops(value)]));
}

export function meetsThreshold(amounts: Map<AssetId, Stroops>, minNative: Stroops, minOther: Stroops): boolean {
  return [...amounts].some(([asset, value]) => value >= (asset === "native" ? minNative : minOther));
}

/**
 * Replays seeds and known outflows in ledger order and returns the tally per address.
 * Pure: the same transfers always produce the same tallies.
 */
export function replay(seeds: Transfer[], outflows: Transfer[]): Map<string, Tally> {
  const seedIds = new Set(seeds.map((seed) => `${seed.id}:${seed.to}:${seed.asset}`));
  const ordered = [...seeds, ...outflows.filter((t) => !seedIds.has(`${t.id}:${t.to}:${t.asset}`))].sort((a, b) =>
    a.id < b.id ? -1 : a.id > b.id ? 1 : 0,
  );
  const tallies = new Map<string, Tally>();
  const tallyOf = (address: string, depth: number): Tally => {
    let tally = tallies.get(address);
    if (!tally) {
      tally = { depth, received: new Map(), held: new Map(), receipt: [] };
      tallies.set(address, tally);
    }
    tally.depth = Math.min(tally.depth, depth);
    return tally;
  };

  for (const transfer of ordered) {
    const isSeed = seedIds.has(`${transfer.id}:${transfer.to}:${transfer.asset}`);
    const sender = tallies.get(transfer.from);
    const traced = isSeed ? transfer.amount : minStroops(transfer.amount, sender?.held.get(transfer.asset) ?? 0n);
    if (traced <= 0n) continue;
    if (!isSeed && sender) add(sender.held, transfer.asset, -traced);

    const arrivesAs = transfer.destAsset ?? transfer.asset;
    const arrives = transfer.destAsset && transfer.destAmount !== undefined ? (transfer.destAmount * traced) / transfer.amount : traced;
    const receiver = tallyOf(transfer.to, isSeed ? 0 : (sender?.depth ?? 0) + (transfer.to === transfer.from ? 0 : 1));
    add(receiver.held, arrivesAs, arrives);
    if (transfer.to !== transfer.from) add(receiver.received, arrivesAs, arrives);
    receiver.receipt.push({
      op: transfer.id.toString(),
      tx: transfer.tx,
      time: transfer.time,
      kind: isSeed ? "seed" : transfer.kind,
      from: transfer.from,
      asset: arrivesAs,
      amount: fromStroops(transfer.destAmount ?? transfer.amount),
      traced: fromStroops(arrives),
    });
  }
  return tallies;
}

export async function trace(ledger: Ledger, params: TraceParams): Promise<TraceResult> {
  const minNative = toStroops(params.minNative);
  const minOther = toStroops(params.minOther);
  const seedTxs: TxInfo[] = await Promise.all(params.seedTxs.map((hash) => ledger.tx(hash)));
  const first = seedTxs.reduce((a, b) => (a.ledger <= b.ledger ? a : b));
  const seeds = (await Promise.all(seedTxs.map((tx) => ledger.txTransfers(tx.hash)))).flat();
  if (seeds.length === 0) throw new Error("The seed transactions move no value that Horizon reports.");

  const outflows = new Map<string, Transfer[]>();
  const scopes = new Map<string, ScopeVerdict>();
  const balances: Record<string, Record<AssetId, string>> = {};
  let tallies = replay(seeds, []);

  for (let round = 0; round < MAX_ROUNDS; round++) {
    const pending = [...tallies].filter(([address, tally]) => !scopes.has(address) && meetsThreshold(tally.received.size ? tally.received : tally.held, minNative, minOther));
    if (pending.length === 0) break;
    for (const [address, tally] of pending) {
      const facts = await ledger.facts(address);
      balances[address] = facts.balances;
      const listed = classify(address, facts, first.time, false);
      const canFollow = listed.class !== "infrastructure" && address.startsWith("G") && tally.depth < params.maxDepth;
      const fetched = canFollow ? await ledger.outflows(address, first.ledger, params.until) : { transfers: [], busy: false };
      const isUnfollowed = listed.class === "candidate" && address.startsWith("G") && tally.depth >= params.maxDepth;
      // At the hop limit the outflows were not read, so "still held" is unknown: a person decides.
      const atLimit: ScopeVerdict = { class: "review", reason: `at the ${params.maxDepth}-hop limit: its outflows were not followed`, label: listed.label };
      const verdict = fetched.busy ? classify(address, facts, first.time, true) : isUnfollowed ? atLimit : listed;
      scopes.set(address, verdict);
      outflows.set(address, verdict.class === "infrastructure" ? [] : fetched.transfers);
    }
    tallies = replay(seeds, [...outflows.values()].flat());
  }

  const stolen = new Map<AssetId, Stroops>();
  for (const seed of seeds) add(stolen, seed.asset, seed.amount);
  const accounts: TracedAccount[] = [...tallies]
    .filter(([address]) => scopes.has(address))
    .map(([address, tally]) => ({
      address,
      depth: tally.depth,
      scope: scopes.get(address)!,
      received: toRecord(tally.received.size ? tally.received : tally.held),
      held: toRecord(tally.held),
      receipt: tally.receipt,
    }))
    .sort((a, b) => a.depth - b.depth || (BigInt(a.receipt[0]!.op) < BigInt(b.receipt[0]!.op) ? -1 : 1));
  return { incidentStart: first.time, stolen: toRecord(stolen), accounts, balances };
}
