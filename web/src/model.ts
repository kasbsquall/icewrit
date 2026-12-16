/** View model of one incident, derived from a stored Icewrit proposal. */
import type { Proposal, ScopeClass, TracedAccount } from "../../src/types.ts";

const STROOPS_PER_UNIT = 10_000_000n;
const NATIVE = "native";

export type NodeRole = "frozen" | "notify" | "review" | "passed";

export interface DeskNode {
  account: TracedAccount;
  role: NodeRole;
  name: string;
  lane: number;
  /** Position inside the lane, ordered by first receipt. */
  slot: number;
}

export interface DeskEdge {
  from: string;
  to: string;
  asset: string;
  traced: bigint;
  /** True when the edge lies on a path into a frozen key. */
  frozenPath: boolean;
}

export interface Desk {
  proposal: Proposal;
  nodes: DeskNode[];
  edges: DeskEdge[];
  laneCount: number;
  /** Where the stolen value came from (the "from" of the seed links). */
  seedSources: string[];
  frozenNative: bigint;
  stolenNative: bigint;
  /** Frozen share of the stolen XLM, one decimal. */
  frozenPercent: number;
  frozenOther: Array<{ code: string; amount: bigint }>;
  lastMovement: string;
}

export function toStroops(value: string): bigint {
  const [whole = "0", fraction = ""] = value.split(".");
  return BigInt(whole) * STROOPS_PER_UNIT + BigInt(fraction.padEnd(7, "0").slice(0, 7) || "0");
}

/** Whole units with thousands separators; fractions are dropped, never rounded up. */
export function formatUnits(stroops: bigint): string {
  return (stroops / STROOPS_PER_UNIT).toLocaleString("en-US");
}

export function assetCode(asset: string): string {
  return asset === NATIVE ? "XLM" : asset.split(":")[0]!;
}

export function shortAddress(address: string): string {
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

export function formatHoldings(amounts: Record<string, string>): string[] {
  return Object.entries(amounts)
    .map(([asset, value]) => ({ asset, stroops: toStroops(value) }))
    .filter((entry) => entry.stroops >= STROOPS_PER_UNIT)
    .map((entry) => `${formatUnits(entry.stroops)} ${assetCode(entry.asset)}`);
}

function roleOf(proposal: Proposal, account: TracedAccount): NodeRole {
  if (proposal.freeze.includes(account.address)) return "frozen";
  // An account that kept nothing has nothing to notify or review: it only forwarded value.
  if (formatHoldings(account.held).length === 0) return "passed";
  const byClass: Record<ScopeClass, NodeRole> = { candidate: "passed", review: "review", infrastructure: "notify" };
  return byClass[account.scope.class];
}

function sumHeld(accounts: TracedAccount[], asset: string): bigint {
  return accounts.reduce((total, account) => total + toStroops(account.held[asset] ?? "0"), 0n);
}

export function buildDesk(proposal: Proposal): Desk {
  const slotsByLane = new Map<number, number>();
  const ordered = [...proposal.accounts].sort(
    (a, b) => a.depth - b.depth || a.receipt[0]!.time.localeCompare(b.receipt[0]!.time),
  );
  const nodes = ordered.map((account): DeskNode => {
    const slot = slotsByLane.get(account.depth) ?? 0;
    slotsByLane.set(account.depth, slot + 1);
    return {
      account,
      role: roleOf(proposal, account),
      name: account.scope.label ?? shortAddress(account.address),
      lane: account.depth,
      slot,
    };
  });

  const known = new Set(proposal.accounts.map((account) => account.address));
  const frozen = new Set(proposal.freeze);
  const totals = new Map<string, DeskEdge>();
  const seedSources = new Set<string>();
  for (const account of proposal.accounts) {
    for (const link of account.receipt) {
      if (link.kind === "seed" || !known.has(link.from)) seedSources.add(link.from);
      const key = `${link.from}>${account.address}>${link.asset}`;
      const edge = totals.get(key) ?? {
        from: link.from,
        to: account.address,
        asset: link.asset,
        traced: 0n,
        frozenPath: frozen.has(account.address),
      };
      totals.set(key, { ...edge, traced: edge.traced + toStroops(link.traced) });
    }
  }

  const frozenAccounts = proposal.accounts.filter((account) => frozen.has(account.address));
  const frozenNative = sumHeld(frozenAccounts, NATIVE);
  const stolenNative = toStroops(proposal.stolen[NATIVE] ?? "0");
  const otherAssets = Object.keys(proposal.stolen).filter((asset) => asset !== NATIVE);
  const allTimes = proposal.accounts.flatMap((account) => account.receipt.map((link) => link.time)).sort();

  return {
    proposal,
    nodes,
    edges: [...totals.values()],
    laneCount: Math.max(...nodes.map((node) => node.lane)) + 1,
    seedSources: [...seedSources],
    frozenNative,
    stolenNative,
    frozenPercent: stolenNative === 0n ? 0 : Number(((frozenNative * 10_000n) / stolenNative + 5n) / 10n) / 10,
    frozenOther: otherAssets
      .map((asset) => ({ code: assetCode(asset), amount: sumHeld(frozenAccounts, asset) }))
      .filter((entry) => entry.amount >= STROOPS_PER_UNIT),
    lastMovement: allTimes.at(-1) ?? proposal.incidentStart,
  };
}
