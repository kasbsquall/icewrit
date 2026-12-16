#!/usr/bin/env -S npx tsx
import { readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { Ledger } from "./ledger.ts";
import { buildProposal, verifyProposal } from "./proposal.ts";
import { renderSlpDraft } from "./slp.ts";
import { SnapshotSource } from "./source.ts";
import type { Proposal } from "./types.ts";

const USAGE = `icewrit trace  --tx <hash> [--tx <hash>...] --until <ISO time> --snapshot <dir> --out <file>
               [--min-native 50000] [--min-other 5000] [--max-depth 3]
icewrit verify <proposal.json> --snapshot <dir> [--online]
icewrit slp    <proposal.json> --title <text> [--out <file>]`;

function short(address: string): string {
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

async function runTrace(args: string[]): Promise<void> {
  const { values } = parseArgs({
    args,
    options: {
      tx: { type: "string", multiple: true },
      until: { type: "string" },
      snapshot: { type: "string" },
      out: { type: "string" },
      "min-native": { type: "string", default: "50000" },
      "min-other": { type: "string", default: "5000" },
      "max-depth": { type: "string", default: "3" },
    },
  });
  if (!values.tx?.length || !values.until || !values.snapshot || !values.out) throw new Error(USAGE);
  const ledger = new Ledger(new SnapshotSource(values.snapshot, false));
  const started = Date.now();
  const { proposal, balances } = await buildProposal(ledger, {
    seedTxs: values.tx,
    until: values.until,
    minNative: values["min-native"]!,
    minOther: values["min-other"]!,
    maxDepth: Number(values["max-depth"]),
  });
  writeFileSync(values.out, `${JSON.stringify(proposal, null, 1)}\n`);
  console.log(`stolen: ${JSON.stringify(proposal.stolen)}  traced addresses: ${proposal.accounts.length}  (${((Date.now() - started) / 1000).toFixed(1)} s)`);
  for (const account of proposal.accounts) {
    const bucket = proposal.freeze.includes(account.address) ? "FREEZE" : proposal.notify.includes(account.address) ? "NOTIFY" : proposal.review.includes(account.address) ? "REVIEW" : "passed on";
    console.log(
      `${bucket.padEnd(9)} ${short(account.address)} hop ${account.depth} held ${account.held.native ?? "0"} XLM  now ${balances[account.address]?.native ?? "-"}  ${account.scope.label ?? ""} (${account.scope.reason})`,
    );
  }
  console.log(`\nConfigSettingEntry (${proposal.freeze.length} keys):\n${proposal.upgrade.configSettingEntryBase64}`);
}

async function runVerify(args: string[]): Promise<void> {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: { snapshot: { type: "string" }, online: { type: "boolean", default: false } },
  });
  const file = positionals[0];
  if (!file || !values.snapshot) throw new Error(USAGE);
  const claimed = JSON.parse(readFileSync(file, "utf8")) as Proposal;
  const result = await verifyProposal(new Ledger(new SnapshotSource(values.snapshot, !values.online)), claimed);
  for (const key of result.keys) console.log(`${key.ok ? "ok    " : "REJECT"} ${key.address}  ${key.detail}`);
  for (const address of result.missing) console.log(`note   ${address}  supported by the ledger but absent from the proposal`);
  console.log(`upgrade XDR ${result.upgradeMatches ? "matches" : "DOES NOT MATCH"} the listed keys`);
  console.log(result.ok ? `VERIFIED: ${result.keys.length} of ${result.keys.length} keys re-derived` : "NOT VERIFIED");
  if (!result.ok) process.exitCode = 1;
}

function runSlp(args: string[]): Promise<void> {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: { title: { type: "string" }, out: { type: "string" } },
  });
  const file = positionals[0];
  if (!file || !values.title) throw new Error(USAGE);
  const draft = renderSlpDraft(JSON.parse(readFileSync(file, "utf8")) as Proposal, values.title);
  if (values.out) writeFileSync(values.out, draft);
  else console.log(draft);
  return Promise.resolve();
}

const COMMANDS: Record<string, (args: string[]) => Promise<void>> = { trace: runTrace, verify: runVerify, slp: runSlp };
const [command, ...rest] = process.argv.slice(2);
const run = command ? COMMANDS[command] : undefined;
if (!run) {
  console.error(USAGE);
  process.exitCode = 2;
} else {
  run(rest).catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
