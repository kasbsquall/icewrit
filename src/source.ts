/**
 * Ledger data access. Every HTTP response is stored under a snapshot directory keyed by URL,
 * so a trace can be replayed offline: that replay is what makes a receipt re-derivable.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { fetchJson, HORIZON, type JsonSource, type StoredResponse } from "./net.ts";

export { DIRECTORY, HORIZON, type JsonSource } from "./net.ts";

export class MissingSnapshotError extends Error {
  constructor(url: string) {
    super(`Offline replay needs a response that is not in the snapshot: ${url}`);
  }
}

export class SnapshotSource implements JsonSource {
  constructor(
    private readonly dir: string,
    private readonly offline: boolean,
    /** A Horizon the caller runs. Responses are still stored under the canonical URL, so snapshots stay portable. */
    private readonly horizon: string = HORIZON,
  ) {
    if (!offline) mkdirSync(dir, { recursive: true });
  }

  async get(url: string): Promise<unknown | null> {
    const file = join(this.dir, `${createHash("sha256").update(url).digest("hex").slice(0, 24)}.json`);
    if (existsSync(file)) {
      const stored = JSON.parse(readFileSync(file, "utf8")) as StoredResponse;
      return stored.status === 404 ? null : stored.body;
    }
    if (this.offline) throw new MissingSnapshotError(url);
    const target = url.startsWith(HORIZON) ? `${this.horizon.replace(/\/+$/, "")}${url.slice(HORIZON.length)}` : url;
    const stored = { ...(await fetchJson(target)), url };
    writeFileSync(file, JSON.stringify(stored));
    return stored.status === 404 ? null : stored.body;
  }
}
