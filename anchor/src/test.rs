use super::*;
use soroban_sdk::testutils::Address as _;
use soroban_sdk::{vec, Env};

/// Keys and entry hashes of the two freezes validators voted on mainnet.
const SLP_0006_KEYS: [&str; 3] = [
    "00000000000000005dfad17a9b94fb141650268b7d5b8601fb43dba8f1d1009e01694bf827c85c2d",
    "000000000000000026382ffefe59a4c26121b81876ca741a601ad91d1bc3627aa21af253719ea806",
    "000000000000000092e7ca0d48e9865aa9dd3ebc5ac7671bf6becd2ee3371c3ff3c1efb4fe1aece1",
];
const SLP_0006_ENTRY_SHA256: &str = "dfda0aa87e1a96d703544045abb569830933aebf5425e5f10341d8fbcd36eb57";
const SLP_0008_KEYS: [&str; 1] = ["0000000000000000ef88a3c873600ee2668ae1e76ca64e836bbd339c1f4b95f225e515072b2a9999"];
const SLP_0008_ENTRY_SHA256: &str = "a1b2bc55dbcde0f4b0ca385ca69d596f4816cef912f60b4ab9fdd6e16e6ab045";

fn unhex<const N: usize>(text: &str) -> [u8; N] {
    let mut out = [0u8; N];
    for (i, pair) in text.as_bytes().chunks(2).enumerate() {
        out[i] = u8::from_str_radix(core::str::from_utf8(pair).unwrap(), 16).unwrap();
    }
    out
}

fn keys(env: &Env, hex: &[&str]) -> Vec<Bytes> {
    let mut out = vec![env];
    for key in hex {
        out.push_back(Bytes::from_array(env, &unhex::<40>(key)));
    }
    out
}

fn hash(env: &Env, byte: u8) -> BytesN<32> {
    BytesN::from_array(env, &[byte; 32])
}

fn setup() -> (Env, IcewritAnchorClient<'static>, Address) {
    let env = Env::default();
    env.mock_all_auths();
    let id = env.register(IcewritAnchor, ());
    let client = IcewritAnchorClient::new(&env, &id);
    let author = Address::generate(&env);
    (env, client, author)
}

#[test]
fn rebuilds_the_entry_of_both_published_freezes() {
    let (env, client, _) = setup();
    assert_eq!(client.entry_hash(&keys(&env, &SLP_0006_KEYS)).to_array(), unhex::<32>(SLP_0006_ENTRY_SHA256));
    assert_eq!(client.entry_hash(&keys(&env, &SLP_0008_KEYS)).to_array(), unhex::<32>(SLP_0008_ENTRY_SHA256));
}

#[test]
fn anchors_a_traced_proposal_and_reads_it_back() {
    let (env, client, author) = setup();
    let receipts = vec![&env, hash(&env, 1), hash(&env, 2), hash(&env, 3)];
    let id = client.anchor(&author, &keys(&env, &SLP_0006_KEYS), &receipts);
    assert_eq!(id, client.id_of(&keys(&env, &SLP_0006_KEYS), &receipts));
    let record = client.get(&id).unwrap();
    assert_eq!(record.author, author);
    assert_eq!(record.entry_hash.to_array(), unhex::<32>(SLP_0006_ENTRY_SHA256));
    assert_eq!(record.keys.len(), 3);
    assert_eq!(record.receipts, receipts);
    assert_eq!(client.get(&hash(&env, 8)), None);
}

#[test]
fn the_id_commits_to_every_receipt_and_every_key() {
    let (env, client, _) = setup();
    let receipts = vec![&env, hash(&env, 1), hash(&env, 2), hash(&env, 3)];
    let id = client.id_of(&keys(&env, &SLP_0006_KEYS), &receipts);
    let edited = vec![&env, hash(&env, 1), hash(&env, 2), hash(&env, 4)];
    assert_ne!(id, client.id_of(&keys(&env, &SLP_0006_KEYS), &edited));
    let reordered = keys(&env, &[SLP_0006_KEYS[1], SLP_0006_KEYS[0], SLP_0006_KEYS[2]]);
    assert_ne!(id, client.id_of(&reordered, &receipts));
}

#[test]
fn rejects_a_key_without_a_trace() {
    let (env, client, author) = setup();
    let two_receipts = vec![&env, hash(&env, 1), hash(&env, 2)];
    let result = client.try_anchor(&author, &keys(&env, &SLP_0006_KEYS), &two_receipts);
    assert_eq!(result, Err(Ok(Error::KeyWithoutTrace)));
}

#[test]
fn never_overwrites_an_anchored_proposal() {
    let (env, client, author) = setup();
    let receipts = vec![&env, hash(&env, 1)];
    client.anchor(&author, &keys(&env, &SLP_0008_KEYS), &receipts);
    let again = client.try_anchor(&author, &keys(&env, &SLP_0008_KEYS), &receipts);
    assert_eq!(again, Err(Ok(Error::AlreadyAnchored)));
}

#[test]
fn rejects_empty_and_duplicated_key_lists() {
    let (env, client, author) = setup();
    assert_eq!(client.try_anchor(&author, &vec![&env], &vec![&env]), Err(Ok(Error::NoKeys)));
    let twice = keys(&env, &[SLP_0008_KEYS[0], SLP_0008_KEYS[0]]);
    let receipts = vec![&env, hash(&env, 1), hash(&env, 2)];
    assert_eq!(client.try_anchor(&author, &twice, &receipts), Err(Ok(Error::DuplicateKey)));
}

#[test]
#[should_panic]
fn needs_the_author_signature() {
    let env = Env::default();
    let id = env.register(IcewritAnchor, ());
    let client = IcewritAnchorClient::new(&env, &id);
    let author = Address::generate(&env);
    client.anchor(&author, &keys(&env, &SLP_0008_KEYS), &vec![&env, hash(&env, 1)]);
}
