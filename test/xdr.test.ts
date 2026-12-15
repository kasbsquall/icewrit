import { describe, expect, test } from "vitest";
import { accountLedgerKey, frozenKeysDeltaEntry, trustlineLedgerKey } from "../src/xdr.ts";

// limits/slp-0006.md and limits/slp-0008.md in stellar/stellar-protocol.
const SLP_0006 = {
  accounts: [
    "GBO7VUL2TOKPWFAWKATIW7K3QYA7WQ63VDY5CAE6AFUUX6BHZBOC2WXC",
    "GATDQL767ZM2JQTBEG4BQ5WKOQNGAGWZDUN4GYT2UINPEU3RT2UAMVZH",
    "GCJOPSQNJDUYMWVJ3U7LYWWHM4N7NPWNF3RTOHB76PA67NH6DLWODES4",
  ],
  entry:
    "AAAAEgAAAAMAAAAoAAAAAAAAAABd+tF6m5T7FBZQJot9W4YB+0PbqPHRAJ4BaUv4J8hcLQAAACgAAAAAAAAAACY4L/7+WaTCYSG4GHbKdBpgGtkdG8NieqIa8lNxnqgGAAAAKAAAAAAAAAAAkufKDUjphlqp3T68WsdnG/a+zS7jNxw/88HvtP4a7OEAAAAA",
};
const SLP_0008 = {
  accounts: ["GDXYRI6IONQA5YTGRLQ6O3FGJ2BWXPJTTQPUXFPSEXSRKBZLFKMZSOLP"],
  entry: "AAAAEgAAAAEAAAAoAAAAAAAAAADviKPIc2AO4maK4edspk6Da70znB9LlfIl5RUHKyqZmQAAAAA=",
};

describe("frozenKeysDeltaEntry", () => {
  test.each([
    ["SLP-0006 (YieldBlox)", SLP_0006],
    ["SLP-0008 (Mercado Bitcoin)", SLP_0008],
  ])("reproduces the published %s entry byte for byte", (_name, slp) => {
    const entry = frozenKeysDeltaEntry(slp.accounts.map(accountLedgerKey));
    expect(entry.toString("base64")).toBe(slp.entry);
  });

  test("encodes an account key as the 40-byte hex mainnet holds today", () => {
    expect(accountLedgerKey(SLP_0008.accounts[0]!).toString("hex")).toBe(
      "0000000000000000ef88a3c873600ee2668ae1e76ca64e836bbd339c1f4b95f225e515072b2a9999",
    );
  });

  test("rejects an address that is not an account", () => {
    expect(() => accountLedgerKey("CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75")).toThrow(/Not a G address/);
  });

  test("pads a 4-character asset code and keeps the issuer in a trustline key", () => {
    const key = trustlineLedgerKey(SLP_0008.accounts[0]!, "USDC", "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN");
    expect(key.length).toBe(4 + 36 + 4 + 4 + 36);
    expect(key.subarray(44, 48).toString("ascii")).toBe("USDC");
  });
});
