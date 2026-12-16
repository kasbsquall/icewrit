/**
 * Live trace in the browser: the same engine as the CLI (src/trace.ts) reading Horizon directly,
 * with the freeze entry encoded by the desk's own encoder (check.ts).
 */
import { partition } from "../../src/assemble.ts";
import { Ledger } from "../../src/ledger.ts";
import { fetchJson, type JsonSource } from "../../src/net.ts";
import { trace } from "../../src/trace.ts";
import type { Proposal, TraceParams } from "../../src/types.ts";
import { accountKey, freezeEntryBase64, toHex } from "./check.ts";

export const DEFAULT_WINDOW_HOURS = 24;
export const MAX_SEEDS = 10;
const HOUR_MS = 3_600_000;
const HASH = /^[0-9a-f]{64}$/;

export class TraceInputError extends Error {}

/** Keeps every response of one trace in memory, and reports each request that leaves the browser. */
export class MemorySource implements JsonSource {
  private readonly cache = new Map<string, Promise<unknown | null>>();

  constructor(private readonly onRequest: (count: number) => void) {}

  get(url: string): Promise<unknown | null> {
    let pending = this.cache.get(url);
    if (!pending) {
      pending = fetchJson(url).then((stored) => (stored.status === 404 ? null : stored.body));
      this.cache.set(url, pending);
      this.onRequest(this.cache.size);
    }
    return pending;
  }
}

export function parseHashes(text: string): string[] {
  const hashes = [...new Set(text.toLowerCase().split(/[\s,;]+/).filter(Boolean))];
  if (hashes.length === 0) throw new TraceInputError("Paste the hash of the theft transaction.");
  if (hashes.length > MAX_SEEDS) throw new TraceInputError(`Up to ${MAX_SEEDS} transactions per trace.`);
  const bad = hashes.find((hash) => !HASH.test(hash));
  if (bad) throw new TraceInputError(`Not a transaction hash (64 hex characters): ${bad.slice(0, 24)}${bad.length > 24 ? "…" : ""}`);
  return hashes;
}

/** Blank means a fixed window after the first theft transaction. */
export async function resolveUntil(ledger: Ledger, hashes: string[], untilText: string): Promise<string> {
  const typed = untilText.trim();
  if (typed) {
    const time = Date.parse(/[zZ]|[+-]\d\d:\d\d$/.test(typed) ? typed : `${typed}Z`);
    if (Number.isNaN(time)) throw new TraceInputError("Trace end is not a date. Use the form 2026-02-23T00:00:00Z.");
    return new Date(time).toISOString().replace(".000Z", "Z");
  }
  const times = await Promise.all(hashes.map(async (hash) => Date.parse((await ledger.tx(hash)).time)));
  return new Date(Math.min(...times) + DEFAULT_WINDOW_HOURS * HOUR_MS).toISOString().replace(".000Z", "Z");
}

/** Same artefact as `icewrit trace`, built without Node. */
export async function proposalFromTrace(ledger: Ledger, params: TraceParams): Promise<Proposal> {
  const result = await trace(ledger, params);
  if (result.accounts.length === 0) {
    throw new TraceInputError(`No transfer in these transactions reaches the threshold of ${Number(params.minNative).toLocaleString("en-US")} XLM.`);
  }
  const { freeze, notify, review } = partition(result.accounts, params);
  const keys = freeze.map(accountKey);
  return {
    format: "icewrit/1",
    params,
    incidentStart: result.incidentStart,
    stolen: result.stolen,
    accounts: result.accounts,
    freeze,
    notify,
    review,
    upgrade: { keysToFreezeHex: keys.map(toHex), configSettingEntryBase64: freezeEntryBase64(keys) },
  };
}
