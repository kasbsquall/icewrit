import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { renderSlpDraft } from "../src/slp.ts";
import type { Proposal } from "../src/types.ts";

const proposal = JSON.parse(readFileSync("cases/yieldblox/proposal.json", "utf8")) as Proposal;
const draft = renderSlpDraft(proposal, "Freeze YieldBlox Exploit Stellar Accounts");

describe("renderSlpDraft", () => {
  test("lists each key in the LedgerKey ACCOUNT form the published SLPs use", () => {
    for (const address of proposal.freeze) expect(draft).toContain(`LedgerKey ACCOUNT ${address}`);
  });

  test("carries the exact upgrade entry of the proposal", () => {
    expect(draft).toContain(proposal.upgrade.configSettingEntryBase64);
  });

  test("cites the transaction SLP-0006 gives as the borrow of the stolen XLM", () => {
    expect(draft).toContain("3e81a3f7b6e17cc22d0a1f33e9dcf90e5664b125b9e61f108b8d2f082f2d4657");
  });

  test("keeps exchange addresses out of the freeze rationale and names them as out of scope", () => {
    const [rationale, outOfScope] = draft.split("## Out of Scope");
    expect(outOfScope).toContain("Binance Deposits");
    expect(rationale).not.toContain("Binance");
  });
});
