//! Icewrit anchor: a public record that a freeze proposal was traced before it was voted.
//!
//! `anchor` stores, under the hash of a proposal, the ledger keys it asks validators to
//! freeze and one receipt hash per key. The contract rebuilds the CAP-77
//! `ConfigSettingEntry` from those keys on chain, so a validator compares a single hash
//! with the entry in the SLP. "No key without a trace" is enforced here too: a proposal
//! with a key that has no receipt cannot be anchored.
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
    Proposal(BytesN<32>),
}

#[contractevent]
pub struct Anchored {
    #[topic]
    pub proposal: BytesN<32>,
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

#[contract]
pub struct IcewritAnchor;

#[contractimpl]
impl IcewritAnchor {
    /// sha256 of the `ConfigSettingEntry(FROZEN_LEDGER_KEYS_DELTA)` that freezes `keys`.
    /// Read-only: anyone can check an SLP entry against a list of keys.
    pub fn entry_hash(env: Env, keys: Vec<Bytes>) -> BytesN<32> {
        env.crypto().sha256(&entry_xdr(&env, &keys)).to_bytes()
    }

    /// Records a traced proposal. Fails when a key has no receipt, and never overwrites.
    pub fn anchor(env: Env, author: Address, proposal: BytesN<32>, keys: Vec<Bytes>, receipts: Vec<BytesN<32>>) -> Result<BytesN<32>, Error> {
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
        let slot = DataKey::Proposal(proposal.clone());
        if env.storage().persistent().has(&slot) {
            return Err(Error::AlreadyAnchored);
        }
        let entry_hash = env.crypto().sha256(&entry_xdr(&env, &keys)).to_bytes();
        let record = Record { author, entry_hash: entry_hash.clone(), keys: keys.clone(), receipts, ledger: env.ledger().sequence() };
        env.storage().persistent().set(&slot, &record);
        env.storage().persistent().extend_ttl(&slot, RECORD_TTL_LEDGERS, RECORD_TTL_LEDGERS);
        Anchored { proposal, entry_hash: entry_hash.clone(), keys: keys.len() }.publish(&env);
        Ok(entry_hash)
    }

    pub fn get(env: Env, proposal: BytesN<32>) -> Option<Record> {
        env.storage().persistent().get(&DataKey::Proposal(proposal))
    }
}

#[cfg(test)]
mod test;
