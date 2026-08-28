#![cfg(test)]

use super::*;
use soroban_sdk::{
    testutils::Address as _,
    token::{StellarAssetClient, TokenClient},
    Address, Env, String,
};

fn setup(env: &Env) -> (TipJarClient<'_>, Address, Address, TokenClient<'_>) {
    env.mock_all_auths();

    let owner = Address::generate(env);
    let tipper = Address::generate(env);

    let asset = env.register_stellar_asset_contract_v2(Address::generate(env));
    let token = TokenClient::new(env, &asset.address());
    StellarAssetClient::new(env, &asset.address()).mint(&tipper, &1_000_0000000);

    let contract_id = env.register(TipJar, (&owner, &asset.address()));
    (TipJarClient::new(env, &contract_id), owner, tipper, token)
}

#[test]
fn tip_transfers_and_tracks_totals() {
    let env = Env::default();
    let (jar, owner, tipper, token) = setup(&env);

    let n = jar.tip(&tipper, &50_0000000, &String::from_str(&env, "kopi ☕"));
    assert_eq!(n, 1);
    assert_eq!(token.balance(&owner), 50_0000000);
    assert_eq!(token.balance(&tipper), 950_0000000);

    jar.tip(&tipper, &25_0000000, &String::from_str(&env, "lagi"));
    assert_eq!(jar.total(), 75_0000000);
    assert_eq!(jar.count(), 2);
    assert_eq!(jar.owner(), owner);
}

#[test]
fn rejects_non_positive_amount() {
    let env = Env::default();
    let (jar, _, tipper, _) = setup(&env);

    let res = jar.try_tip(&tipper, &0, &String::from_str(&env, "gratis"));
    assert_eq!(res, Err(Ok(Error::InvalidAmount)));
}

#[test]
fn rejects_overlong_message() {
    let env = Env::default();
    let (jar, _, tipper, _) = setup(&env);

    // 208 karakter — melebihi batas 200
    let long = "xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx";
    let res = jar.try_tip(&tipper, &10_0000000, &String::from_str(&env, long));
    assert_eq!(res, Err(Ok(Error::MessageTooLong)));
}

#[test]
fn rejects_owner_tipping_their_own_jar() {
    let env = Env::default();
    let (jar, owner, _, token) = setup(&env);
    // beri owner saldo supaya kegagalan datang dari validasi, bukan saldo
    StellarAssetClient::new(&env, &token.address).mint(&owner, &100_0000000);

    let res = jar.try_tip(&owner, &10_0000000, &String::from_str(&env, "self"));
    assert_eq!(res, Err(Ok(Error::SelfTip)));
}
