#!/usr/bin/env -S npx tsx
import { readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import { parseArgs } from "node:util";
import { anchorDigest, compareAnchor, readAnchor } from "./anchor.ts";
import { diffProposals } from "./diff.ts";
import { Ledger } from "./ledger.ts";
import { buildProposal, verifyProposal } from "./proposal.ts";
import { renderSlpDraft } from "./slp.ts";
import { HORIZON, SnapshotSource } from "./source.ts";
import type { Proposal } from "./types.ts";

const USAGE = `icewrit trace  --tx <hash> [--tx <hash>...] --until <ISO time> --snapshot <dir> --out <file>
               [--min-native 50000] [--min-other 5000] [--max-depth 3] [--horizon <url>]
icewrit verify <proposal.json> --snapshot <dir> [--online] [--horizon <url>]
icewrit slp    <proposal.json> --title <text> [--out <file>]
icewrit anchor <proposal.json> [--deployment anchor/deployment.json] [--args]
icewrit diff   <earlier.json> <later.json>`;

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
      horizon: { type: "string" },
    },
  });
  if (!values.tx?.length || !values.until || !values.snapshot || !values.out) throw new Error(USAGE);
  const ledger = new Ledger(new SnapshotSource(values.snapshot, false, values.horizon));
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
    options: { snapshot: { type: "string" }, online: { type: "boolean", default: false }, horizon: { type: "string" } },
  });
  const file = positionals[0];
  if (!file || !values.snapshot) throw new Error(USAGE);
  const claimed = JSON.parse(readFileSync(file, "utf8")) as Proposal;
  const { params } = claimed;
  if (values.online) console.log(`ledger data: ${values.horizon ?? HORIZON}, fetched now for anything the snapshot folder lacks`);
  console.log(`inputs: ${params.seedTxs.length} theft transaction(s), trace end ${params.until}, ${params.minNative} XLM or more, ${params.maxDepth} hops`);
  const result = await verifyProposal(new Ledger(new SnapshotSource(values.snapshot, !values.online, values.horizon)), claimed);
  for (const key of result.keys) console.log(`${key.ok ? "ok    " : "REJECT"} ${key.address}  ${key.detail}`);
  for (const part of result.mismatches) console.log(`REJECT ${part} differs from what the ledger yields`);
  for (const address of result.missing) console.log(`note   ${address}  supported by the ledger but absent from the proposal`);
  console.log(`upgrade XDR ${result.upgradeMatches ? "matches" : "DOES NOT MATCH"} the listed keys`);
  console.log(result.ok ? `VERIFIED: ${result.keys.length} of ${result.keys.length} keys re-derived` : "NOT VERIFIED");
  if (!result.ok) process.exitCode = 1;
}

async function runSlp(args: string[]): Promise<void> {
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
}

interface Deployment {
  network: string;
  rpcUrl: string;
  networkPassphrase: string;
  contractId: string;
}

/** Prints the digest that goes on chain; with --deployment, checks it against the contract. */
async function runAnchor(args: string[]): Promise<void> {
  const { values, positionals } = parseArgs({ args, allowPositionals: true, options: { deployment: { type: "string" }, args: { type: "boolean", default: false } } });
  const file = positionals[0];
  if (!file) throw new Error(USAGE);
  const digest = anchorDigest(JSON.parse(readFileSync(file, "utf8")) as Proposal);
  if (values.args) {
    // One line for anchor/deploy.sh: case name, id, then the two JSON arguments of the contract call.
    console.log([basename(dirname(resolve(file))), digest.id, JSON.stringify(digest.keys), JSON.stringify(digest.receipts)].join("|"));
    return;
  }
  console.log(`id        ${digest.id}\nentry     ${digest.entry}`);
  digest.keys.forEach((key, index) => console.log(`key ${index + 1}     ${key}\nreceipt ${index + 1} ${digest.receipts[index]}`));
  if (!values.deployment) return;
  const deployment = JSON.parse(readFileSync(values.deployment, "utf8")) as Deployment;
  const record = await readAnchor(deployment.rpcUrl, deployment.networkPassphrase, deployment.contractId, digest.id);
  if (!record) {
    console.log(`NOT ANCHORED: contract ${deployment.contractId} on ${deployment.network} has no record of this proposal`);
    process.exitCode = 1;
    return;
  }
  const problems = compareAnchor(digest, record);
  for (const problem of problems) console.log(`REJECT ${problem}`);
  if (problems.length > 0) {
    process.exitCode = 1;
    return;
  }
  console.log(`ANCHORED: ${deployment.network} contract ${deployment.contractId} holds this proposal (${record.keys.length} keys, ${record.receipts.length} receipts, ledger ${record.ledger}, by ${record.author})`);
}

/** Compares two traces of one incident: which keys a later trace adds or drops. */
async function runDiff(args: string[]): Promise<void> {
  const [first, second] = args;
  if (!first || !second) throw new Error(USAGE);
  const earlier = JSON.parse(readFileSync(first, "utf8")) as Proposal;
  const later = JSON.parse(readFileSync(second, "utf8")) as Proposal;
  const diff = diffProposals(earlier, later);
  if (earlier.params.seedTxs.join() !== later.params.seedTxs.join()) console.log("warning   the two proposals start from different theft transactions; this compares two incidents, not two traces of one");
  console.log(`trace end ${earlier.params.until} -> ${later.params.until}`);
  for (const address of diff.added) console.log(`+ freeze  ${address}`);
  for (const address of diff.dropped) console.log(`- freeze  ${address}  (no longer holds traced value)`);
  for (const address of diff.notifyAdded) console.log(`+ notify  ${address}`);
  for (const address of diff.reviewAdded) console.log(`+ review  ${address}`);
  console.log(`${diff.kept.length} key(s) unchanged, ${diff.added.length} added, ${diff.dropped.length} dropped`);
}

const COMMANDS: Record<string, (args: string[]) => Promise<void>> = { trace: runTrace, verify: runVerify, slp: runSlp, anchor: runAnchor, diff: runDiff };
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
