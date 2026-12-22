import { expect, test } from "vitest";
import type { AccountFacts } from "../src/ledger.ts";
import { classify } from "../src/scope.ts";

const THEFT = "2026-02-22T00:24:27Z";
const G = "GBO7VUL2TOKPWFAWKATIW7K3QYA7WQ63VDY5CAE6AFUUX6BHZBOC2WXC";
const facts = (firstActivity: string, creationSeen: boolean): AccountFacts => ({ firstActivity, creationSeen, directory: null, balances: {} });

test("an account whose creation is in the served history, close to the theft, is a candidate", () => {
  expect(classify(G, facts("2026-02-14T16:21:35Z", true), THEFT, false).class).toBe("candidate");
});

test("an old account goes to review with a reason that does not drift as Horizon prunes history", () => {
  const early = classify(G, facts("2025-11-05T12:57:53Z", true), THEFT, false);
  const pruned = classify(G, facts("2025-11-13T11:44:56Z", false), THEFT, false);
  expect(early).toEqual(pruned);
  expect(early).toMatchObject({ class: "review", reason: "active more than 30 days before the theft" });
});

test("an account that only looks recent because its history was pruned is never a candidate", () => {
  const verdict = classify(G, facts("2026-02-10T00:00:00Z", false), THEFT, false);
  expect(verdict).toMatchObject({ class: "review", reason: expect.stringMatching(/age unknown/) });
});
