/** Sorts traced accounts into the three lists of a proposal. Shared by the CLI and the freeze desk. */
import { toStroops } from "./amount.ts";
import { meetsThreshold } from "./trace.ts";
import type { TracedAccount, TraceParams } from "./types.ts";

export interface Buckets {
  freeze: string[];
  notify: string[];
  review: string[];
}

function holdsTracedValue(account: TracedAccount, params: TraceParams): boolean {
  const held = new Map(Object.entries(account.held).map(([asset, value]) => [asset, toStroops(value)]));
  return meetsThreshold(held, toStroops(params.minNative), toStroops(params.minOther));
}

/** Only accounts that still hold traced value are listed; only candidates (new accounts funded with traced value) can be proposed. */
export function partition(accounts: TracedAccount[], params: TraceParams): Buckets {
  const holders = accounts.filter((account) => holdsTracedValue(account, params));
  const ofClass = (scope: TracedAccount["scope"]["class"]) => holders.filter((account) => account.scope.class === scope).map((account) => account.address);
  return { freeze: ofClass("candidate"), notify: ofClass("infrastructure"), review: ofClass("review") };
}
