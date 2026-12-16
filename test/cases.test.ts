/**
 * Replays the two real 2026 incidents offline and compares the result with what
 * Stellar validators actually voted (limits/slp-0006.md and limits/slp-0008.md).
 */
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { Ledger } from "../src/ledger.ts";
import { buildProposal, verifyProposal } from "../src/proposal.ts";
import { MissingSnapshotError, SnapshotSource } from "../src/source.ts";
import type { Proposal } from "../src/types.ts";

const CASES = [
  {
    name: "yieldblox",
    slpEntry:
      "AAAAEgAAAAMAAAAoAAAAAAAAAABd+tF6m5T7FBZQJot9W4YB+0PbqPHRAJ4BaUv4J8hcLQAAACgAAAAAAAAAACY4L/7+WaTCYSG4GHbKdBpgGtkdG8NieqIa8lNxnqgGAAAAKAAAAAAAAAAAkufKDUjphlqp3T68WsdnG/a+zS7jNxw/88HvtP4a7OEAAAAA",
  },
  { name: "mercado-bitcoin", slpEntry: "AAAAEgAAAAEAAAAoAAAAAAAAAADviKPIc2AO4maK4edspk6Da70znB9LlfIl5RUHKyqZmQAAAAA=" },
];

function load(name: string): { ledger: Ledger; proposal: Proposal } {
  return {
    ledger: new Ledger(new SnapshotSource(`cases/${name}/snapshot`, true)),
    proposal: JSON.parse(readFileSync(`cases/${name}/proposal.json`, "utf8")) as Proposal,
  };
}

describe.each(CASES)("$name", ({ name, slpEntry }) => {
  test("derives the exact upgrade entry validators voted, from the theft transactions alone", async () => {
    const { ledger, proposal } = load(name);
    const { proposal: derived } = await buildProposal(ledger, proposal.params);
    expect(derived.upgrade.configSettingEntryBase64).toBe(slpEntry);
  });

  test("verifies every key of the stored proposal offline", async () => {
    const { ledger, proposal } = load(name);
    const result = await verifyProposal(ledger, proposal);
    expect(result.ok).toBe(true);
    expect(result.keys.every((key) => key.ok)).toBe(true);
  });
});

describe("no key without a trace", () => {
  const BYSTANDER = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";

  test("rejects a key that someone added without a trace to the theft", async () => {
    const { ledger, proposal } = load("yieldblox");
    const result = await verifyProposal(ledger, { ...proposal, freeze: [...proposal.freeze, BYSTANDER] });
    expect(result.ok).toBe(false);
    expect(result.keys.find((key) => key.address === BYSTANDER)).toMatchObject({ ok: false });
  });

  test("rejects a key whose receipt was edited", async () => {
    const { ledger, proposal } = load("yieldblox");
    const accounts = proposal.accounts.map((account, index) =>
      index === 1 ? { ...account, receipt: account.receipt.map((link) => ({ ...link, traced: "1.0000000" })) } : account,
    );
    const result = await verifyProposal(ledger, { ...proposal, accounts });
    expect(result.keys[1]).toMatchObject({ ok: false, detail: expect.stringMatching(/receipt differs/) });
  });

  test("rejects a file whose totals or exchange receipts were edited, even when the keys are intact", async () => {
    const { ledger, proposal } = load("yieldblox");
    const lowered = await verifyProposal(ledger, { ...proposal, stolen: { native: "1.0000000" } });
    expect(lowered.ok).toBe(false);
    expect(lowered.mismatches).toEqual(["stolen value"]);

    const exchange = proposal.notify[0]!;
    const accounts = proposal.accounts.map((account) => (account.address === exchange ? { ...account, held: { native: "1.0000000" } } : account));
    const edited = await verifyProposal(ledger, { ...proposal, accounts });
    expect(edited.ok).toBe(false);
    expect(edited.mismatches).toEqual([`traced account ${exchange}`]);
    expect(edited.keys.every((key) => key.ok)).toBe(true);
  });

  test("rejects a file whose reason for freezing a key was reworded", async () => {
    const { ledger, proposal } = load("yieldblox");
    const key = proposal.freeze[0]!;
    const accounts = proposal.accounts.map((account) => (account.address === key ? { ...account, scope: { ...account.scope, reason: "edited" } } : account));
    const edited = await verifyProposal(ledger, { ...proposal, accounts });
    expect(edited.ok).toBe(false);
    expect(edited.mismatches).toEqual([`traced account ${key}`]);
  });

  test("sends an account at the hop limit to review instead of freezing it unread", async () => {
    const { ledger, proposal } = load("yieldblox");
    const { proposal: shallow } = await buildProposal(ledger, { ...proposal.params, maxDepth: 1 });
    const atLimit = shallow.accounts.filter((account) => account.depth === 1 && account.address.startsWith("G"));
    expect(atLimit.length).toBeGreaterThan(0);
    expect(atLimit.every((account) => account.scope.class !== "candidate")).toBe(true);
    expect(shallow.freeze.every((address) => !atLimit.some((account) => account.address === address))).toBe(true);
  });

  test("never lists an exchange deposit address as a key to freeze", async () => {
    const { proposal } = load("yieldblox");
    const exchanges = proposal.accounts.filter((account) => account.scope.reason.includes("exchange"));
    expect(exchanges.length).toBeGreaterThan(0);
    expect(exchanges.every((account) => !proposal.freeze.includes(account.address))).toBe(true);
  });

  test("fails loudly when an offline replay needs data the snapshot lacks", async () => {
    const { ledger, proposal } = load("mercado-bitcoin");
    const params = { ...proposal.params, seedTxs: ["00".repeat(32)] };
    await expect(buildProposal(ledger, params)).rejects.toThrow(MissingSnapshotError);
  });
});
