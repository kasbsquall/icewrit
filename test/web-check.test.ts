import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { Ledger } from "../src/ledger.ts";
import { SnapshotSource } from "../src/source.ts";
import { accountLedgerKey } from "../src/xdr.ts";
import type { Proposal } from "../src/types.ts";
import { CASES } from "../web/src/cases.ts";
import { accountKey, checkEntry, toHex } from "../web/src/check.ts";
import { parseHashes, proposalFromTrace, resolveUntil, TraceInputError } from "../web/src/live.ts";
import { buildDesk } from "../web/src/model.ts";

const load = (name: string) => JSON.parse(readFileSync(`cases/${name}/proposal.json`, "utf8")) as Proposal;

describe("browser encoder of the freeze desk", () => {
  test("agrees with the CLI encoder on every frozen key", () => {
    for (const name of ["yieldblox", "mercado-bitcoin"]) {
      for (const address of load(name).freeze) {
        expect(toHex(accountKey(address))).toBe(accountLedgerKey(address).toString("hex"));
      }
    }
  });

  test("re-encodes both stored proposals to the entry published in their SLP", () => {
    for (const incident of CASES) {
      const { proposal, slp } = incident;
      if (!slp) continue;
      const check = checkEntry(proposal.freeze, proposal.upgrade.keysToFreezeHex, proposal.upgrade.configSettingEntryBase64, slp.entryBase64);
      expect(check.matchesStored).toBe(true);
      expect(check.matchesPublished).toBe(true);
      expect([...check.keyMatches.values()].every(Boolean)).toBe(true);
    }
  });

  test("the incident with no published freeze re-encodes to an empty entry", () => {
    const blind = CASES.find((incident) => incident.slp === null)!;
    const check = checkEntry(blind.proposal.freeze, blind.proposal.upgrade.keysToFreezeHex, blind.proposal.upgrade.configSettingEntryBase64, null);
    expect(blind.proposal.freeze).toHaveLength(0);
    expect(check.matchesStored).toBe(true);
  });

  test("rejects an address with a broken checksum", () => {
    const address = load("yieldblox").freeze[0]!;
    const broken = `${address.slice(0, -1)}${address.endsWith("A") ? "B" : "A"}`;
    expect(() => accountKey(broken)).toThrow(/Not a valid G address/);
  });

  test("reports a mismatch when a key is swapped for a bystander", () => {
    const proposal = load("yieldblox");
    const bystander = load("mercado-bitcoin").freeze[0]!;
    const check = checkEntry([bystander, ...proposal.freeze.slice(1)], proposal.upgrade.keysToFreezeHex, proposal.upgrade.configSettingEntryBase64, CASES[0]!.slp!.entryBase64);
    expect(check.matchesStored).toBe(false);
    expect(check.keyMatches.get(bystander)).toBe(false);
  });
});

describe("desk view model", () => {
  test("YieldBlox: 78.5% of the stolen XLM sits in the three frozen keys", () => {
    const desk = buildDesk(load("yieldblox"));
    expect(desk.frozenPercent).toBe(78.5);
    expect(desk.nodes.filter((node) => node.role === "frozen")).toHaveLength(3);
    expect(desk.laneCount).toBe(4);
  });

  test("exchanges and contracts are never given the frozen role", () => {
    const desk = buildDesk(load("yieldblox"));
    const infrastructure = desk.nodes.filter((node) => node.account.scope.class === "infrastructure");
    expect(infrastructure.length).toBeGreaterThan(0);
    expect(infrastructure.every((node) => node.role === "notify")).toBe(true);
  });
});

describe("live trace of the freeze desk", () => {
  test("builds the stored proposal from the packaged ledger data, without the Node encoder", async () => {
    for (const name of ["yieldblox", "mercado-bitcoin"]) {
      const stored = load(name);
      const ledger = new Ledger(new SnapshotSource(`cases/${name}/snapshot`, true));
      expect(await proposalFromTrace(ledger, stored.params)).toEqual(stored);
    }
  });

  test("defaults the trace end to 24 hours after the first theft transaction", async () => {
    const stored = load("yieldblox");
    const ledger = new Ledger(new SnapshotSource("cases/yieldblox/snapshot", true));
    expect(await resolveUntil(ledger, stored.params.seedTxs, "")).toBe("2026-02-23T00:24:27Z");
    expect(await resolveUntil(ledger, stored.params.seedTxs, "2026-02-23T00:00:00")).toBe("2026-02-23T00:00:00Z");
  });

  test("rejects input that is not a list of transaction hashes", () => {
    expect(() => parseHashes("")).toThrow(TraceInputError);
    expect(() => parseHashes("GBO7VUL2TOKPWFAWKATIW7K3QYA7WQ63VDY5CAE6AFUUX6BHZBOC2WXC")).toThrow(TraceInputError);
    expect(parseHashes(` ${"AB".repeat(32)}\n${"ab".repeat(32)} `)).toEqual(["ab".repeat(32)]);
  });
});
