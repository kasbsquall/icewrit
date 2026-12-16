//! Icewrit anchor: a public commitment to a traced freeze proposal.
//!
//! `anchor` takes the ledger keys a proposal asks validators to freeze and one receipt hash
//! per key. The contract rebuilds the CAP-77 `ConfigSettingEntry` from the keys on chain and
//! stores the record under `sha256(entry || receipt_1 || ... || receipt_n)`. The id is derived
//! from the content, so nobody can file a record under an id of their choosing, and a
//! validator who holds the proposal file recomputes the same id and compares one value.
//!
//! The contract cannot replay ledger history, so it does not judge a trace. It guarantees
//! three things: every key has a receipt, the entry hash is the one these keys encode to,
//! and a record never changes after it is written. Re-deriving the receipts is `icewrit verify`.
#![no_std]

use soroban_sdk::{contract, contracterror, contractevent, contractimpl, contracttype, Address, Bytes, BytesN, Env, Vec};

/// ConfigSettingID.CONFIG_SETTING_FROZEN_LEDGER_KEYS_DELTA (CAP-77).
const FROZEN_LEDGER_KEYS_DELTA: u32 = 18;
/// A CAP-77 upgrade is voted once; the record outlives the vote by about four months.
const RECORD_TTL_LEDGERS: u32 = 2_073_600;
const MAX_KEYS: u32 = 64;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    NoKeys = 1,
    KeyWithoutTrace = 2,
    AlreadyAnchored = 3,
    TooManyKeys = 4,
    DuplicateKey = 5,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Record {
    pub author: Address,
    /// sha256 of the ConfigSettingEntry rebuilt from `keys`.
    pub entry_hash: BytesN<32>,
    /// LedgerKey XDR of every key to freeze, in proposal order.
    pub keys: Vec<Bytes>,
    /// sha256 of the trace receipt of each key, same order as `keys`.
    pub receipts: Vec<BytesN<32>>,
    pub ledger: u32,
}

#[contracttype]
pub enum DataKey {
    Record(BytesN<32>),
}

#[contractevent]
pub struct Anchored {
    #[topic]
    pub id: BytesN<32>,
    pub entry_hash: BytesN<32>,
    pub keys: u32,
}

fn entry_xdr(env: &Env, keys: &Vec<Bytes>) -> Bytes {
    let mut out = Bytes::new(env);
    out.extend_from_array(&FROZEN_LEDGER_KEYS_DELTA.to_be_bytes());
    out.extend_from_array(&keys.len().to_be_bytes());
    for key in keys.iter() {
        out.extend_from_array(&key.len().to_be_bytes());
        out.append(&key);
        for _ in 0..((4 - key.len() % 4) % 4) {
            out.push_back(0);
        }
    }
    // keys_to_unfreeze: empty.
    out.extend_from_array(&0u32.to_be_bytes());
    out
}

/// Content id of a record: the entry and every receipt hash, in order.
fn record_id(env: &Env, entry: &Bytes, receipts: &Vec<BytesN<32>>) -> BytesN<32> {
    let mut preimage = entry.clone();
    for receipt in receipts.iter() {
        preimage.extend_from_array(&receipt.to_array());
    }
    env.crypto().sha256(&preimage).to_bytes()
}

#[contract]
pub struct IcewritAnchor;

#[contractimpl]
impl IcewritAnchor {
    /// sha256 of the `ConfigSettingEntry(FROZEN_LEDGER_KEYS_DELTA)` that freezes `keys`.
    /// Read-only: anyone can check an SLP entry against a list of keys.
    pub fn entry_hash(env: Env, keys: Vec<Bytes>) -> BytesN<32> {
        env.crypto().sha256(&entry_xdr(&env, &keys)).to_bytes()
    }

    /// The id `anchor` would store these keys and receipts under. Read-only.
    pub fn id_of(env: Env, keys: Vec<Bytes>, receipts: Vec<BytesN<32>>) -> BytesN<32> {
        record_id(&env, &entry_xdr(&env, &keys), &receipts)
    }

    /// Commits to a traced proposal and returns its id. Fails when a key has no receipt,
    /// and never overwrites.
    pub fn anchor(env: Env, author: Address, keys: Vec<Bytes>, receipts: Vec<BytesN<32>>) -> Result<BytesN<32>, Error> {
        author.require_auth();
        if keys.is_empty() {
            return Err(Error::NoKeys);
        }
        if keys.len() > MAX_KEYS {
            return Err(Error::TooManyKeys);
        }
        if receipts.len() != keys.len() {
            return Err(Error::KeyWithoutTrace);
        }
        for i in 0..keys.len() {
            for j in (i + 1)..keys.len() {
                if keys.get_unchecked(i) == keys.get_unchecked(j) {
                    return Err(Error::DuplicateKey);
                }
            }
        }
        let entry = entry_xdr(&env, &keys);
        let id = record_id(&env, &entry, &receipts);
        let slot = DataKey::Record(id.clone());
        if env.storage().persistent().has(&slot) {
            return Err(Error::AlreadyAnchored);
        }
        let entry_hash = env.crypto().sha256(&entry).to_bytes();
        let record = Record { author, entry_hash: entry_hash.clone(), keys: keys.clone(), receipts, ledger: env.ledger().sequence() };
        env.storage().persistent().set(&slot, &record);
        env.storage().persistent().extend_ttl(&slot, RECORD_TTL_LEDGERS, RECORD_TTL_LEDGERS);
        Anchored { id: id.clone(), entry_hash, keys: keys.len() }.publish(&env);
        Ok(id)
    }

    pub fn get(env: Env, id: BytesN<32>) -> Option<Record> {
        env.storage().persistent().get(&DataKey::Record(id))
    }
}

#[cfg(test)]
mod test;
