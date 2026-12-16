import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { accountLedgerKey } from "../src/xdr.ts";
import type { Proposal } from "../src/types.ts";
import { CASES } from "../web/src/cases.ts";
import { accountKey, checkEntry, toHex } from "../web/src/check.ts";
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
      const check = checkEntry(proposal.freeze, proposal.upgrade.keysToFreezeHex, proposal.upgrade.configSettingEntryBase64, slp.entryBase64);
      expect(check.matchesStored).toBe(true);
      expect(check.matchesPublished).toBe(true);
      expect([...check.keyMatches.values()].every(Boolean)).toBe(true);
    }
  });

  test("rejects an address with a broken checksum", () => {
    const address = load("yieldblox").freeze[0]!;
    const broken = `${address.slice(0, -1)}${address.endsWith("A") ? "B" : "A"}`;
    expect(() => accountKey(broken)).toThrow(/Not a valid G address/);
  });

  test("reports a mismatch when a key is swapped for a bystander", () => {
    const proposal = load("yieldblox");
    const bystander = load("mercado-bitcoin").freeze[0]!;
    const check = checkEntry([bystander, ...proposal.freeze.slice(1)], proposal.upgrade.keysToFreezeHex, proposal.upgrade.configSettingEntryBase64, CASES[0]!.slp.entryBase64);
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
