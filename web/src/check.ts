/**
 * Second, independent encoder that runs in the browser: G address -> LedgerKey ->
 * ConfigSettingEntry(FROZEN_LEDGER_KEYS_DELTA). The desk only says "matches" when
 * these bytes equal the stored proposal and the entry published in the SLP.
 */
const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const VERSION_ED25519_PUBLIC_KEY = 6 << 3;
const CONFIG_SETTING_FROZEN_LEDGER_KEYS_DELTA = 18;

function base32Decode(text: string): Uint8Array {
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const char of text) {
    const index = BASE32.indexOf(char);
    if (index < 0) throw new Error(`Not base32: ${char}`);
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      out.push((value >>> bits) & 0xff);
    }
  }
  return Uint8Array.from(out);
}

function crc16Xmodem(bytes: Uint8Array): number {
  let crc = 0;
  for (const byte of bytes) {
    crc ^= byte << 8;
    for (let bit = 0; bit < 8; bit += 1) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc;
}

function uint32(value: number): number[] {
  return [(value >>> 24) & 0xff, (value >>> 16) & 0xff, (value >>> 8) & 0xff, value & 0xff];
}

export function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** LedgerKey of an account: type 0, key type 0, 32-byte ed25519 key. */
export function accountKey(address: string): Uint8Array {
  const raw = base32Decode(address);
  const payload = raw.subarray(0, 33);
  const checksum = raw[33]! | (raw[34]! << 8);
  if (raw.length !== 35 || payload[0] !== VERSION_ED25519_PUBLIC_KEY || crc16Xmodem(payload) !== checksum) {
    throw new Error(`Not a valid G address: ${address}`);
  }
  return Uint8Array.from([...uint32(0), ...uint32(0), ...payload.subarray(1)]);
}

export function freezeEntryBase64(keys: Uint8Array[]): string {
  const bytes = [...uint32(CONFIG_SETTING_FROZEN_LEDGER_KEYS_DELTA), ...uint32(keys.length)];
  for (const key of keys) {
    bytes.push(...uint32(key.length), ...key, ...new Array<number>((4 - (key.length % 4)) % 4).fill(0));
  }
  bytes.push(...uint32(0));
  return btoa(String.fromCharCode(...bytes));
}

/** Hex ledger keys listed in keys_to_freeze of a published ConfigSettingEntry. */
export function publishedKeys(entryBase64: string): Set<string> {
  const bytes = Uint8Array.from(atob(entryBase64), (char) => char.charCodeAt(0));
  const view = new DataView(bytes.buffer);
  const keys = new Set<string>();
  let offset = 8;
  for (let index = 0; index < view.getUint32(4); index += 1) {
    const length = view.getUint32(offset);
    keys.add(toHex(bytes.subarray(offset + 4, offset + 4 + length)));
    offset += 4 + length + ((4 - (length % 4)) % 4);
  }
  return keys;
}

export interface EntryCheck {
  /** Per address: the key re-encoded here equals the hex in the proposal. */
  keyMatches: Map<string, boolean>;
  /** Per address: the key re-encoded here is listed in the published entry. */
  inPublished: Map<string, boolean>;
  matchesStored: boolean;
  matchesPublished: boolean;
}

/** `publishedEntry` is null when no SLP exists for the proposal (a live trace). */
export function checkEntry(addresses: string[], storedHex: string[], storedEntry: string, publishedEntry: string | null): EntryCheck {
  const keys = addresses.map(accountKey);
  const entry = freezeEntryBase64(keys);
  const published = publishedEntry === null ? new Set<string>() : publishedKeys(publishedEntry);
  return {
    keyMatches: new Map(addresses.map((address, index) => [address, toHex(keys[index]!) === storedHex[index]])),
    inPublished: new Map(addresses.map((address, index) => [address, published.has(toHex(keys[index]!))])),
    matchesStored: entry === storedEntry,
    matchesPublished: entry === publishedEntry,
  };
}
