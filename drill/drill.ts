#!/usr/bin/env -S npx tsx
/**
 * Freeze drill on a local Stellar network (stellar/quickstart, protocol 26+).
 *
 * 1. Votes the exact ConfigSettingEntry of a packaged Icewrit proposal through
 *    stellar-core's own upgrade path and reads the frozen keys back from core.
 * 2. Freezes a stand-in attacker account created on the local network and shows
 *    that its next payment is rejected, while the same payment worked before.
 *
 * Needs Docker. Usage: npm run drill [-- --proposal cases/yieldblox/proposal.json]
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { Asset, BASE_FEE, Horizon, Keypair, Operation, TransactionBuilder } from "@stellar/stellar-sdk";
import { accountLedgerKey, frozenKeysDeltaEntry } from "../src/xdr.ts";
import type { Proposal } from "../src/types.ts";

const CONTAINER = "icewrit-drill";
const IMAGE = "stellar/quickstart:testing";
const HORIZON_URL = "http://127.0.0.1:8000";
const PASSPHRASE = "Standalone Network ; February 2017";
const CORE_HTTP = "http://localhost:11626";
const POLL_MS = 1000;
const WAIT_LIMIT_MS = 600_000;
const MIN_PROTOCOL = 26;
const HORIZON_LAG_LEDGERS = 3;
const STARTING_BALANCE = "10000";

const horizon = new Horizon.Server(HORIZON_URL, { allowHttp: true });
const transcript: string[] = [];

function say(line: string): void {
  transcript.push(line);
  console.log(line);
}

function docker(args: string[], input?: string): string {
  const run = spawnSync("docker", args, { input, encoding: "utf8", env: { ...process.env, MSYS_NO_PATHCONV: "1" } });
  if (run.error) throw new Error(`docker is not available: ${run.error.message}`);
  if (run.status !== 0) throw new Error(`docker ${args.slice(0, 3).join(" ")} failed: ${run.stderr.trim()}`);
  return run.stdout;
}

/** Calls a stellar-core admin HTTP command from inside the container. */
function core(command: string, params: Record<string, string> = {}): string {
  const args = ["exec", CONTAINER, "curl", "-s", "-G", `${CORE_HTTP}/${command}`];
  for (const [key, value] of Object.entries(params)) args.push("--data-urlencode", `${key}=${value}`);
  return docker(args);
}

class SetupTxRejected extends Error {
  constructor(reply: string) {
    super(`stellar-core rejected an upgrade setup transaction: ${reply.trim()}`);
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor<T>(what: string, probe: () => Promise<T | undefined> | T | undefined): Promise<T> {
  const deadline = Date.now() + WAIT_LIMIT_MS;
  while (Date.now() < deadline) {
    try {
      const value = await probe();
      if (value !== undefined) return value;
    } catch (error) {
      if (error instanceof SetupTxRejected) throw error;
      // anything else: not ready yet
    }
    await sleep(POLL_MS);
  }
  throw new Error(`Timed out waiting for ${what}`);
}

async function ensureNetwork(): Promise<number> {
  const running = spawnSync("docker", ["ps", "-q", "-f", `name=^${CONTAINER}$`], { encoding: "utf8" });
  if (running.error) throw new Error("Docker is required for the drill and was not found.");
  if (!running.stdout.trim()) {
    spawnSync("docker", ["rm", "-f", CONTAINER], { encoding: "utf8" });
    docker(["run", "-d", "--name", CONTAINER, "-p", "127.0.0.1:8000:8000", "--memory", "3g", "--cpus", "4", IMAGE, "--local"]);
  }
  const protocol = await waitFor("the local network", () => {
    // Asked from inside the container: a half-started Horizon resets host sockets.
    const root = JSON.parse(docker(["exec", CONTAINER, "curl", "-s", "-m", "5", "http://localhost:8000/"])) as {
      core_latest_ledger: number;
      history_latest_ledger: number;
      current_protocol_version: number;
    };
    const isCaughtUp = root.core_latest_ledger > 2 && root.core_latest_ledger - root.history_latest_ledger <= HORIZON_LAG_LEDGERS;
    return isCaughtUp ? root.current_protocol_version : undefined;
  });
  if (protocol < MIN_PROTOCOL) throw new Error(`Local network runs protocol ${protocol}; CAP-77 needs ${MIN_PROTOCOL}.`);
  return protocol;
}

/** Creates the drill accounts from the local network's root account. */
async function createAccounts(count: number): Promise<Keypair[]> {
  const root = Keypair.master(PASSPHRASE);
  const pairs = Array.from({ length: count }, () => Keypair.random());
  const builder = new TransactionBuilder(await horizon.loadAccount(root.publicKey()), { fee: BASE_FEE, networkPassphrase: PASSPHRASE });
  for (const pair of pairs) builder.addOperation(Operation.createAccount({ destination: pair.publicKey(), startingBalance: STARTING_BALANCE }));
  const tx = builder.setTimeout(120).build();
  tx.sign(root);
  await horizon.submitTransaction(tx);
  return pairs;
}

/** Sends 1 XLM. Returns the tx hash, or the result codes when the network rejects it. */
async function pay(from: Keypair, to: string): Promise<{ ok: true; hash: string } | { ok: false; reason: string }> {
  const account = await horizon.loadAccount(from.publicKey());
  const tx = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: PASSPHRASE })
    .addOperation(Operation.payment({ destination: to, asset: Asset.native(), amount: "1" }))
    .setTimeout(60)
    .build();
  tx.sign(from);
  try {
    const result = await horizon.submitTransaction(tx);
    return { ok: true, hash: result.hash };
  } catch (error) {
    const data = (error as { response?: { data?: { extras?: { result_codes?: unknown }; detail?: string; title?: string } } }).response?.data;
    return { ok: false, reason: JSON.stringify(data?.extras?.result_codes ?? data?.detail ?? data?.title ?? String(error)) };
  }
}

function frozenKeys(): string[] {
  const info = JSON.parse(core("sorobaninfo", { format: "detailed" })) as unknown;
  const found: string[] = [];
  const walk = (node: unknown): void => {
    if (Array.isArray(node)) return node.forEach(walk);
    if (node && typeof node === "object") {
      const record = node as Record<string, unknown>;
      const frozen = record["frozenLedgerKeys"] as { keys?: unknown[] } | undefined;
      if (frozen?.keys) found.push(...frozen.keys.map(String));
      Object.values(record).forEach(walk);
    }
  };
  walk(info);
  return found;
}

/** Runs one ConfigSettingEntry through get-settings-upgrade-txs, the four setup txs and the validator vote. */
async function voteUpgrade(admin: Keypair, entry: Buffer, expectedKeysHex: string[]): Promise<void> {
  const upgradeSet = Buffer.concat([Buffer.from([0, 0, 0, 1]), entry]).toString("base64");
  const sequence = (await horizon.loadAccount(admin.publicKey())).sequenceNumber();
  const output = docker(
    ["exec", "-i", CONTAINER, "stellar-core", "get-settings-upgrade-txs", admin.publicKey(), sequence, PASSPHRASE, "--xdr", upgradeSet, "--signtxs"],
    `${admin.secret()}\n`,
  );
  const lines = output.split(/\r?\n/).map((line) => line.trim()).filter((line) => /^[A-Za-z0-9+/=]{40,}$/.test(line));
  const upgradeKey = lines.at(-1);
  const envelopes = lines.slice(0, -1).filter((line) => !/^[0-9a-f]{64}$/.test(line));
  if (!upgradeKey || envelopes.length < 3) throw new Error(`Unexpected get-settings-upgrade-txs output:\n${output}`);

  for (const envelope of envelopes) {
    const before = (await horizon.loadAccount(admin.publicKey())).sequenceNumber();
    let lastReply = "";
    await waitFor("stellar-core to queue an upgrade setup transaction", () => {
      lastReply = core("tx", { blob: envelope });
      const status = (JSON.parse(lastReply) as { status: string }).status;
      if (status === "ERROR") throw new SetupTxRejected(lastReply);
      return status === "PENDING" || status === "DUPLICATE" ? true : undefined; // TRY_AGAIN_LATER: retry next ledger
    });
    await waitFor("an upgrade setup transaction", async () =>
      (await horizon.loadAccount(admin.publicKey())).sequenceNumber() !== before ? true : undefined,
    );
  }

  await waitFor("stellar-core to accept the upgrade set", () =>
    core("dumpproposedsettings", { blob: upgradeKey }).includes("frozenLedgerKeysDelta") ? true : undefined,
  );
  core("upgrades", { mode: "set", upgradetime: "1970-01-01T00:00:00Z", configupgradesetkey: upgradeKey });
  await waitFor("the vote to apply", () => {
    const frozen = new Set(frozenKeys());
    return expectedKeysHex.every((key) => frozen.has(key)) ? true : undefined;
  });
}

async function main(): Promise<void> {
  const flag = process.argv.indexOf("--proposal");
  const proposalPath = flag > 0 ? process.argv[flag + 1]! : "cases/yieldblox/proposal.json";
  const proposal = JSON.parse(readFileSync(proposalPath, "utf8")) as Proposal;
  const entry = Buffer.from(proposal.upgrade.configSettingEntryBase64, "base64");

  const protocol = await ensureNetwork();
  const coreVersion = docker(["exec", CONTAINER, "stellar-core", "version"]).split(/\r?\n/)[0]!.trim();
  say(`Local network: stellar-core ${coreVersion}, protocol ${protocol}`);

  const [admin, attacker, bystander] = (await createAccounts(3)) as [Keypair, Keypair, Keypair];

  say(`\n1. Voting the packaged proposal (${proposalPath})`);
  say(`   ConfigSettingEntry sha256 ${createHash("sha256").update(entry).digest("hex")}`);
  const proposalKeys = proposal.upgrade.keysToFreezeHex;
  await voteUpgrade(admin, entry, proposalKeys);
  const reported = new Set(frozenKeys());
  const matched = proposalKeys.filter((key) => reported.has(key)).length;
  say(`   stellar-core reports ${matched} of ${proposalKeys.length} proposal keys as frozen`);

  say(`\n2. Stand-in attacker ${attacker.publicKey()}`);
  const before = await pay(attacker, bystander.publicKey());
  say(`   payment before the freeze: ${before.ok ? `applied (${before.hash})` : `rejected ${before.reason}`}`);
  const attackerKey = accountLedgerKey(attacker.publicKey());
  await voteUpgrade(admin, frozenKeysDeltaEntry([attackerKey]), [attackerKey.toString("hex")]);
  const after = await pay(attacker, bystander.publicKey());
  say(`   payment after the freeze:  ${after.ok ? `applied (${after.hash})` : `rejected ${after.reason}`}`);
  const control = await pay(bystander, admin.publicKey());
  say(`   bystander payment:         ${control.ok ? `applied (${control.hash})` : `rejected ${control.reason}`}`);

  const passed = before.ok && !after.ok && control.ok;
  say(`\n${passed ? "DRILL PASSED" : "DRILL FAILED"}: frozen account blocked, everyone else unaffected.`);
  writeFileSync("drill/last-run.txt", `${transcript.join("\n")}\n`);
  if (!passed) process.exitCode = 1;
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
