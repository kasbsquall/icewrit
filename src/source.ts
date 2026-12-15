/**
 * Ledger data access. Every HTTP response is stored under a snapshot directory keyed by URL,
 * so a trace can be replayed offline: that replay is what makes a receipt re-derivable.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const HORIZON = "https://horizon.stellar.org";
export const DIRECTORY = "https://api.stellar.expert/explorer/directory";

export class MissingSnapshotError extends Error {
  constructor(url: string) {
    super(`Offline replay needs a response that is not in the snapshot: ${url}`);
  }
}

export interface JsonSource {
  /** Returns parsed JSON, or null when the resource does not exist (HTTP 404). */
  get(url: string): Promise<unknown | null>;
}

interface StoredResponse {
  url: string;
  status: number;
  body: unknown;
}

export class SnapshotSource implements JsonSource {
  constructor(
    private readonly dir: string,
    private readonly offline: boolean,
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
    const stored = await fetchJson(url);
    writeFileSync(file, JSON.stringify(stored));
    return stored.status === 404 ? null : stored.body;
  }
}

const RETRIES = 4;

async function fetchJson(url: string): Promise<StoredResponse> {
  let lastError: unknown;
  for (let attempt = 0; attempt < RETRIES; attempt++) {
    try {
      const response = await fetch(url, { headers: { accept: "application/json" } });
      if (response.status === 404) return { url, status: 404, body: null };
      if (response.status === 429 || response.status >= 500) throw new Error(`HTTP ${response.status}`);
      if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
      return { url, status: response.status, body: await response.json() };
    } catch (error) {
      lastError = error;
      await new Promise((resolve) => setTimeout(resolve, 500 * 2 ** attempt));
    }
  }
  throw new Error(`Could not fetch ${url}: ${String(lastError)}`);
}
