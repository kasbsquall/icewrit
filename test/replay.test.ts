import { describe, expect, test } from "vitest";
import { fromStroops, toStroops } from "../src/amount.ts";
import { replay } from "../src/trace.ts";
import type { Transfer } from "../src/types.ts";

let nextId = 1n;
function transfer(from: string, to: string, amount: string, extra: Partial<Transfer> = {}): Transfer {
  return { id: nextId++, time: "2026-01-01T00:00:00Z", tx: `tx${nextId}`, kind: "payment", from, to, asset: "native", amount: toStroops(amount), ...extra };
}

describe("amounts", () => {
  test("round-trips a Horizon decimal through stroops without losing precision", () => {
    expect(fromStroops(toStroops("61249278.3064502"))).toBe("61249278.3064502");
  });

  test("rejects a value that is not a Stellar amount", () => {
    expect(() => toStroops("1e9")).toThrow(/Not a Stellar amount/);
  });
});

describe("replay (stolen first)", () => {
  test("credits the seed in full to its receiver at hop 0", () => {
    const tallies = replay([transfer("VICTIM", "A", "100")], []);
    expect(tallies.get("A")?.held.get("native")).toBe(toStroops("100"));
    expect(tallies.get("A")?.depth).toBe(0);
  });

  test("moves traced value to the next hop and leaves the remainder held", () => {
    const seed = transfer("VICTIM", "A", "100");
    const tallies = replay([seed], [transfer("A", "B", "30")]);
    expect(tallies.get("A")?.held.get("native")).toBe(toStroops("70"));
    expect(tallies.get("B")?.held.get("native")).toBe(toStroops("30"));
    expect(tallies.get("B")?.depth).toBe(1);
  });

  test("caps what leaves at the traced balance when the sender also spends its own money", () => {
    const seed = transfer("VICTIM", "A", "100");
    const tallies = replay([seed], [transfer("A", "B", "250")]);
    expect(tallies.get("B")?.held.get("native")).toBe(toStroops("100"));
    expect(tallies.get("B")?.receipt[0]).toMatchObject({ amount: "250.0000000", traced: "100.0000000" });
  });

  test("ignores a payment sent before any traced value arrived", () => {
    const early = transfer("A", "B", "50");
    const seed = transfer("VICTIM", "A", "100");
    const tallies = replay([seed], [early]);
    expect(tallies.has("B")).toBe(false);
  });

  test("converts the traced part at the swap rate of a path payment", () => {
    const seed = transfer("VICTIM", "A", "100");
    const swap = transfer("A", "A", "40", { kind: "path_payment", destAsset: "USDC:ISSUER", destAmount: toStroops("10") });
    const tallies = replay([seed], [swap]);
    expect(tallies.get("A")?.held.get("native")).toBe(toStroops("60"));
    expect(tallies.get("A")?.held.get("USDC:ISSUER")).toBe(toStroops("10"));
    expect(tallies.get("A")?.depth).toBe(0);
  });

  test("yields the same tallies whatever order the outflows are supplied in", () => {
    const seed = transfer("VICTIM", "A", "100");
    const first = transfer("A", "B", "60");
    const second = transfer("B", "C", "60");
    const forward = replay([seed], [first, second]);
    const backward = replay([seed], [second, first]);
    expect(backward.get("C")?.held.get("native")).toBe(forward.get("C")?.held.get("native"));
    expect(forward.get("C")?.depth).toBe(2);
  });
});
