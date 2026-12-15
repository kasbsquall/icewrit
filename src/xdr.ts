/**
 * Minimal XDR writer for the two structures a CAP-77 freeze needs:
 * LedgerKey (account, trustline) and ConfigSettingEntry(FROZEN_LEDGER_KEYS_DELTA).
 * Hand-written so the bytes a validator votes on can be audited in one file.
 */
import { StrKey } from "@stellar/stellar-sdk";

const LEDGER_ENTRY_ACCOUNT = 0;
const LEDGER_ENTRY_TRUSTLINE = 1;
const PUBLIC_KEY_ED25519 = 0;
const ASSET_ALPHANUM4 = 1;
const ASSET_ALPHANUM12 = 2;
/** ConfigSettingID.CONFIG_SETTING_FROZEN_LEDGER_KEYS_DELTA (CAP-77). */
const CONFIG_SETTING_FROZEN_LEDGER_KEYS_DELTA = 18;

function uint32(value: number): Buffer {
  const out = Buffer.alloc(4);
  out.writeUInt32BE(value);
  return out;
}

function varOpaque(bytes: Buffer): Buffer {
  const padding = (4 - (bytes.length % 4)) % 4;
  return Buffer.concat([uint32(bytes.length), bytes, Buffer.alloc(padding)]);
}

function accountId(address: string): Buffer {
  if (!StrKey.isValidEd25519PublicKey(address)) throw new Error(`Not a G address: ${address}`);
  return Buffer.concat([uint32(PUBLIC_KEY_ED25519), Buffer.from(StrKey.decodeEd25519PublicKey(address))]);
}

export function accountLedgerKey(address: string): Buffer {
  return Buffer.concat([uint32(LEDGER_ENTRY_ACCOUNT), accountId(address)]);
}

export function trustlineLedgerKey(address: string, code: string, issuer: string): Buffer {
  if (code.length < 1 || code.length > 12) throw new Error(`Bad asset code: ${code}`);
  const isShort = code.length <= 4;
  const codeBytes = Buffer.alloc(isShort ? 4 : 12);
  codeBytes.write(code, "ascii");
  return Buffer.concat([
    uint32(LEDGER_ENTRY_TRUSTLINE),
    accountId(address),
    uint32(isShort ? ASSET_ALPHANUM4 : ASSET_ALPHANUM12),
    codeBytes,
    accountId(issuer),
  ]);
}

/** ConfigSettingEntry carrying a FrozenLedgerKeysDelta, as proposed in an SLP. */
export function frozenKeysDeltaEntry(keysToFreeze: Buffer[], keysToUnfreeze: Buffer[] = []): Buffer {
  return Buffer.concat([
    uint32(CONFIG_SETTING_FROZEN_LEDGER_KEYS_DELTA),
    uint32(keysToFreeze.length),
    ...keysToFreeze.map(varOpaque),
    uint32(keysToUnfreeze.length),
    ...keysToUnfreeze.map(varOpaque),
  ]);
}
