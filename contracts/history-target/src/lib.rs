//! # History Target Contract
//!
//! Records every upgrade's new WASM hash in a persistent on-chain log.
//!
//! ## Storage
//!
//! The upgrade history is stored as a `Vec<BytesN<32>>` in persistent storage
//! under the key `"history"`. Persistent storage survives `update_current_contract_wasm`,
//! so the log is readable after an upgrade.

#![no_std]

#[cfg(test)]
extern crate std;

use soroban_sdk::{contract, contractimpl, Address, BytesN, Env, Vec};

#[contract]
pub struct HistoryTarget;

const MANAGER: soroban_sdk::Symbol = soroban_sdk::symbol_short!("manager");
const HISTORY: soroban_sdk::Symbol = soroban_sdk::symbol_short!("history");

#[contractimpl]
impl HistoryTarget {
    pub fn __constructor(env: Env, manager: Address) {
        env.storage().instance().set(&MANAGER, &manager);
    }

    fn load_manager(env: &Env) -> Address {
        env.storage()
            .instance()
            .get(&MANAGER)
            .expect("manager not set")
    }

    /// Replace this contract's WASM and record the new hash in persistent storage.
    pub fn upgrade(env: Env, new_wasm_hash: BytesN<32>) {
        let manager = Self::load_manager(&env);
        manager.require_auth();

        // Append the new hash to the persistent history log.
        let mut history: Vec<BytesN<32>> = env
            .storage()
            .persistent()
            .get(&HISTORY)
            .unwrap_or_else(|| Vec::new(&env));
        history.push_back(new_wasm_hash.clone());
        env.storage().persistent().set(&HISTORY, &history);

        env.deployer().update_current_contract_wasm(new_wasm_hash);
    }

    /// Return the full upgrade history (empty if no upgrades have occurred).
    pub fn get_upgrade_history(env: Env) -> Vec<BytesN<32>> {
        env.storage()
            .persistent()
            .get(&HISTORY)
            .unwrap_or_else(|| Vec::new(&env))
    }
}

#[cfg(test)]
mod test {
    use crate::{HistoryTarget, HistoryTargetClient};
    use soroban_sdk::{testutils::Address as _, Address, Env};

    #[test]
    fn test_upgrade_history_is_recorded() {
        let env = Env::default();
        env.mock_all_auths();

        let manager = Address::generate(&env);
        let target_id = env.register(HistoryTarget, (manager.clone(),));
        let client = HistoryTargetClient::new(&env, &target_id);

        // No upgrades yet — history must be empty.
        assert_eq!(client.get_upgrade_history().len(), 0);

        // Upload a placeholder WASM and upgrade.
        let hash1 = env
            .deployer()
            .upload_contract_wasm(soroban_sdk::Bytes::new(&env));
        client.upgrade(&hash1);

        // History must contain the first hash.
        let history = client.get_upgrade_history();
        assert_eq!(history.len(), 1);
        assert_eq!(history.get(0).unwrap(), hash1);
    }

    #[test]
    fn test_upgrade_history_accumulates_multiple_entries() {
        let env = Env::default();
        env.mock_all_auths();

        let manager = Address::generate(&env);
        let target_id = env.register(HistoryTarget, (manager.clone(),));
        let client = HistoryTargetClient::new(&env, &target_id);

        // The Soroban test host only accepts valid WASM bytes.  Empty bytes
        // (sha256 = e3b0c4…) are the only portable placeholder that the host
        // accepts without parsing real WASM.  Uploading the same bytes twice
        // returns the same hash — that is intentional here: the test verifies
        // that the history Vec accumulates one entry per upgrade() call,
        // regardless of whether the hash is unique.
        let hash = env
            .deployer()
            .upload_contract_wasm(soroban_sdk::Bytes::new(&env));

        client.upgrade(&hash);
        client.upgrade(&hash);

        let history = client.get_upgrade_history();
        assert_eq!(history.len(), 2);
        assert_eq!(history.get(0).unwrap(), hash);
        assert_eq!(history.get(1).unwrap(), hash);
    }
}
