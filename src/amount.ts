import type { Stroops } from "./types.ts";

const SCALE = 10_000_000n;

/** Parses a Horizon decimal string ("12.3400000") into stroops. */
export function toStroops(value: string): Stroops {
  const match = /^(\d+)(?:\.(\d{1,7}))?$/.exec(value.trim());
  if (!match) throw new Error(`Not a Stellar amount: "${value}"`);
  const whole = BigInt(match[1]!);
  const fraction = BigInt((match[2] ?? "").padEnd(7, "0"));
  return whole * SCALE + fraction;
}

export function fromStroops(value: Stroops): string {
  const whole = value / SCALE;
  const fraction = (value % SCALE).toString().padStart(7, "0");
  return `${whole}.${fraction}`;
}

/** Whole units with thousands separators; fractions are dropped, never rounded up. */
export function formatWhole(value: string): string {
  return (toStroops(value) / SCALE).toLocaleString("en-US");
}

export function minStroops(a: Stroops, b: Stroops): Stroops {
  return a < b ? a : b;
}
