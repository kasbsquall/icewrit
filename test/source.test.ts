import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { HORIZON, SnapshotSource } from "../src/source.ts";

test("reads from the Horizon the caller runs and stores the response under the canonical URL", async () => {
  const seen: string[] = [];
  const server = createServer((request, response) => {
    seen.push(request.url ?? "");
    response.setHeader("content-type", "application/json");
    response.end(JSON.stringify({ id: "abc" }));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const own = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
  const dir = mkdtempSync(join(tmpdir(), "icewrit-source-"));
  try {
    const body = await new SnapshotSource(dir, false, own).get(`${HORIZON}/transactions/abc`);
    expect(body).toEqual({ id: "abc" });
    expect(seen).toEqual(["/transactions/abc"]);
    const stored = JSON.parse(readFileSync(join(dir, readdirSync(dir)[0]!), "utf8"));
    expect(stored.url).toBe(`${HORIZON}/transactions/abc`);
    // The snapshot now replays offline, whoever served it.
    expect(await new SnapshotSource(dir, true).get(`${HORIZON}/transactions/abc`)).toEqual({ id: "abc" });
  } finally {
    server.close();
  }
});
