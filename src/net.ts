/** Network constants and the fetch used by every ledger source. Runs in Node and in the browser. */
export const HORIZON = "https://horizon.stellar.org";
export const DIRECTORY = "https://api.stellar.expert/explorer/directory";

export interface JsonSource {
  /** Returns parsed JSON, or null when the resource does not exist (HTTP 404). */
  get(url: string): Promise<unknown | null>;
}

export interface StoredResponse {
  url: string;
  status: number;
  body: unknown;
}

const RETRIES = 4;

export async function fetchJson(url: string): Promise<StoredResponse> {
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
