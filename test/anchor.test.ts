import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { anchorDigest, compareAnchor, type AnchorRecord } from "../src/anchor.ts";
import type { Proposal } from "../src/types.ts";

const load = (name: string) => JSON.parse(readFileSync(`cases/${name}/proposal.json`, "utf8")) as Proposal;
/** Same vectors as anchor/src/test.rs: sha256 of the entries published in SLP-0006 and SLP-0008. */
const SLP_ENTRY_SHA256 = {
  yieldblox: "dfda0aa87e1a96d703544045abb569830933aebf5425e5f10341d8fbcd36eb57",
  "mercado-bitcoin": "a1b2bc55dbcde0f4b0ca385ca69d596f4816cef912f60b4ab9fdd6e16e6ab045",
};

function recordOf(proposal: Proposal): AnchorRecord {
  const digest = anchorDigest(proposal);
  return { author: "G", entry: digest.entry, keys: digest.keys, receipts: digest.receipts, ledger: 1 };
}

describe("anchor digest", () => {
  test("entry hash is the hash of the entry published in the SLP", () => {
    for (const [name, expected] of Object.entries(SLP_ENTRY_SHA256)) {
      const digest = anchorDigest(load(name));
      expect(digest.entry).toBe(expected);
      expect(digest.receipts).toHaveLength(digest.keys.length);
    }
  });

  test("does not depend on the whitespace of the proposal file", () => {
    const text = readFileSync("cases/yieldblox/proposal.json", "utf8");
    const compact = JSON.stringify(JSON.parse(text));
    expect(anchorDigest(JSON.parse(compact) as Proposal).proposal).toBe(anchorDigest(JSON.parse(text) as Proposal).proposal);
  });

  test("a record matches its own proposal", () => {
    const proposal = load("yieldblox");
    expect(compareAnchor(anchorDigest(proposal), recordOf(proposal))).toEqual([]);
  });

  test("an edited receipt no longer matches the anchored record", () => {
    const proposal = load("yieldblox");
    const record = recordOf(proposal);
    const edited = structuredClone(proposal);
    edited.accounts.find((account) => account.address === edited.freeze[1])!.receipt[0]!.traced = "1.0000000";
    const problems = compareAnchor(anchorDigest(edited), record);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("receipt");
    expect(anchorDigest(edited).proposal).not.toBe(anchorDigest(proposal).proposal);
  });

  test("a swapped key no longer matches the anchored record", () => {
    const proposal = load("yieldblox");
    const other = load("mercado-bitcoin");
    const swapped = structuredClone(proposal);
    swapped.upgrade.keysToFreezeHex[0] = other.upgrade.keysToFreezeHex[0]!;
    expect(compareAnchor(anchorDigest(swapped), recordOf(proposal))).toContain("the anchored ledger keys differ from the proposal");
  });
});
