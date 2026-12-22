/**
 * Third incident, run blind with the default parameters: the Ultra Token / Aquarius pool theft of
 * 6 December 2026. Validators filed no freeze for it. Icewrit proposes none.
 */
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { Ledger } from "../src/ledger.ts";
import { buildProposal } from "../src/proposal.ts";
import { SnapshotSource } from "../src/source.ts";
import type { Proposal } from "../src/types.ts";

test("Ultra/Aquarius: nothing to freeze, exchanges go to notify, an old account goes to review", async () => {
  const stored = JSON.parse(readFileSync("cases/ultra-aquarius/proposal.json", "utf8")) as Proposal;
  const { proposal } = await buildProposal(new Ledger(new SnapshotSource("cases/ultra-aquarius/snapshot", true)), stored.params);
  expect(proposal).toEqual(stored);
  expect(proposal.freeze).toEqual([]);
  const labels = proposal.accounts.filter((account) => proposal.notify.includes(account.address)).map((account) => account.scope.label);
  expect(labels).toEqual(expect.arrayContaining(["Changelly", "Bybit"]));
  expect(proposal.review.length).toBe(1);
});
