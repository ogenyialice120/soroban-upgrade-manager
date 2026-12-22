//! # Auth Target Contract
//!
//! Demonstrates requiring manager auth for a sensitive operation beyond `upgrade()`.
//!
//! ## Security model
//!
//! The manager address is stored atomically at deploy time via `__constructor`.
//! Both `sensitive_action()` and `upgrade()` require the manager to authenticate,
//! so no other caller may trigger either operation.

#![no_std]

#[cfg(test)]
extern crate std;

use soroban_sdk::{contract, contractimpl, Address, BytesN, Env};

const MANAGER: soroban_sdk::Symbol = soroban_sdk::symbol_short!("manager");
const COUNT: soroban_sdk::Symbol = soroban_sdk::symbol_short!("count");

#[contract]
pub struct AuthTarget;

#[contractimpl]
impl AuthTarget {
    pub fn __constructor(env: Env, manager: Address) {
        env.storage().instance().set(&MANAGER, &manager);
    }

    /// Load manager and return it (helper avoids repeated storage reads).
    fn load_manager(env: &Env) -> Address {
        env.storage()
            .instance()
            .get(&MANAGER)
            .expect("manager not set")
    }

    /// Requires manager auth, then increments the action counter.
    pub fn sensitive_action(env: Env) {
        let manager = Self::load_manager(&env);
        manager.require_auth();
        let count: u32 = env.storage().instance().get(&COUNT).unwrap_or(0);
        env.storage()
            .instance()
            .set(&COUNT, &count.saturating_add(1));
    }

    /// Returns the number of times sensitive_action has been called.
    pub fn get_action_count(env: Env) -> u32 {
        env.storage().instance().get(&COUNT).unwrap_or(0)
    }

    /// Replace this contract's WASM. Only the stored manager may call this.
    pub fn upgrade(env: Env, new_wasm_hash: BytesN<32>) {
        let manager = Self::load_manager(&env);
        manager.require_auth();
        env.deployer().update_current_contract_wasm(new_wasm_hash);
    }
}

#[cfg(test)]
mod test {
    use crate::{AuthTarget, AuthTargetClient};
    use soroban_sdk::{testutils::Address as _, Address, Env};

    #[test]
    fn test_sensitive_action_requires_manager_auth() {
        // Without mock_all_auths, require_auth() fails unless the caller signed.
        let env = Env::default();
        let manager = Address::generate(&env);
        let target_id = env.register(AuthTarget, (manager.clone(),));
        let client = AuthTargetClient::new(&env, &target_id);

        // No auth provided — must fail.
        let result = client.try_sensitive_action();
        assert!(
            result.is_err(),
            "sensitive_action must fail without manager auth"
        );
    }

    #[test]
    fn test_sensitive_action_succeeds_with_manager_auth() {
        let env = Env::default();
        env.mock_all_auths();

        let manager = Address::generate(&env);
        let target_id = env.register(AuthTarget, (manager.clone(),));
        let client = AuthTargetClient::new(&env, &target_id);

        client.sensitive_action();
        assert_eq!(client.get_action_count(), 1);
        client.sensitive_action();
        assert_eq!(client.get_action_count(), 2);
    }
}
