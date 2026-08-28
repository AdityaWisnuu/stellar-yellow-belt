#![no_std]
use soroban_sdk::{
    contract, contracterror, contractimpl, contracttype, symbol_short, token, Address, Env, String,
};

#[contracttype]
#[derive(Clone)]
pub enum DataKey {
    Owner,
    Token,
    TotalAmount,
    TipCount,
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
pub enum Error {
    InvalidAmount = 1,
    MessageTooLong = 2,
    SelfTip = 3,
}

/// Batas panjang pesan tip (bytes) agar biaya storage/event tetap wajar.
const MAX_MESSAGE_LEN: u32 = 200;

#[contract]
pub struct TipJar;

#[contractimpl]
impl TipJar {
    /// Dipanggil sekali saat deploy: siapa pemilik jar dan token apa yang
    /// diterima (native XLM lewat Stellar Asset Contract).
    pub fn __constructor(env: Env, owner: Address, token: Address) {
        let storage = env.storage().instance();
        storage.set(&DataKey::Owner, &owner);
        storage.set(&DataKey::Token, &token);
        storage.set(&DataKey::TotalAmount, &0i128);
        storage.set(&DataKey::TipCount, &0u32);
    }

    /// Kirim tip: transfer `amount` stroop XLM dari `from` ke pemilik jar,
    /// catat totalnya, dan publish event `tip` untuk konsumen real-time.
    pub fn tip(env: Env, from: Address, amount: i128, message: String) -> Result<u32, Error> {
        from.require_auth();
        if amount <= 0 {
            return Err(Error::InvalidAmount);
        }
        if message.len() > MAX_MESSAGE_LEN {
            return Err(Error::MessageTooLong);
        }

        let storage = env.storage().instance();
        let owner: Address = storage.get(&DataKey::Owner).unwrap();
        if from == owner {
            return Err(Error::SelfTip);
        }
        let token_id: Address = storage.get(&DataKey::Token).unwrap();
        token::Client::new(&env, &token_id).transfer(&from, &owner, &amount);

        let total: i128 = storage.get(&DataKey::TotalAmount).unwrap();
        let count: u32 = storage.get(&DataKey::TipCount).unwrap();
        storage.set(&DataKey::TotalAmount, &(total + amount));
        storage.set(&DataKey::TipCount, &(count + 1));

        env.events()
            .publish((symbol_short!("tip"), from), (amount, message, count + 1));
        Ok(count + 1)
    }

    pub fn total(env: Env) -> i128 {
        env.storage().instance().get(&DataKey::TotalAmount).unwrap()
    }

    pub fn count(env: Env) -> u32 {
        env.storage().instance().get(&DataKey::TipCount).unwrap()
    }

    pub fn owner(env: Env) -> Address {
        env.storage().instance().get(&DataKey::Owner).unwrap()
    }
}

mod test;
