//! # Configurable Target Contract
//!
//! Demonstrates that instance storage survives `update_current_contract_wasm`.
//!
//! ## Versions
//!
//! - **v1** (default): `set_value(value)`, `get_value()`, `upgrade(new_wasm_hash)`.
//! - **v2** (`--features v2`): adds `get_value_doubled()` that returns the stored value × 2.
//!   Both versions store and read the value under the same instance-storage key.
//!
//! ## Security model
//!
//! The manager address is set atomically at deploy time via `__constructor`.
//! `set_value()` and `upgrade()` both require the manager to authenticate.

#![no_std]

#[cfg(test)]
extern crate std;

use soroban_sdk::{contract, contractimpl, symbol_short, Address, BytesN, Env};

#[contract]
pub struct ConfigurableTarget;

#[contractimpl]
impl ConfigurableTarget {
    pub fn __constructor(env: Env, manager: Address) {
        env.storage()
            .instance()
            .set(&symbol_short!("manager"), &manager);
    }

    fn load_manager(env: &Env) -> Address {
        env.storage()
            .instance()
            .get(&symbol_short!("manager"))
            .expect("manager not set")
    }

    /// Store `value` in instance storage. Requires manager auth.
    pub fn set_value(env: Env, value: u32) {
        let manager = Self::load_manager(&env);
        manager.require_auth();
        env.storage()
            .instance()
            .set(&symbol_short!("value"), &value);
    }

    /// Return the stored value. Defaults to 0 if `set_value` was never called.
    pub fn get_value(env: Env) -> u32 {
        env.storage()
            .instance()
            .get(&symbol_short!("value"))
            .unwrap_or(0)
    }

    /// Replace this contract's WASM. Requires manager auth.
    pub fn upgrade(env: Env, new_wasm_hash: BytesN<32>) {
        let manager = Self::load_manager(&env);
        manager.require_auth();
        env.deployer().update_current_contract_wasm(new_wasm_hash);
    }
}

// ---------------------------------------------------------------------------
// v2: adds get_value_doubled() on top of the shared impl above.
// ---------------------------------------------------------------------------

#[cfg(feature = "v2")]
#[contractimpl]
impl ConfigurableTarget {
    /// Returns the stored value multiplied by 2. Available only in v2.
    #[allow(dead_code)]
    pub fn get_value_doubled(env: Env) -> u32 {
        env.storage()
            .instance()
            .get(&symbol_short!("value"))
            .unwrap_or(0_u32)
            .saturating_mul(2)
    }
}

// ---------------------------------------------------------------------------
// Tests — only the default (v1) build runs the upgrade test.
// ---------------------------------------------------------------------------

#[cfg(all(test, not(feature = "v2")))]
mod test {
    use crate::{ConfigurableTarget, ConfigurableTargetClient};
    use soroban_sdk::{testutils::Address as _, Address, Env, Symbol, Vec};

    fn v2_wasm_bytes(env: &Env) -> soroban_sdk::Bytes {
        let manifest_dir =
            std::env::var("CARGO_MANIFEST_DIR").expect("CARGO_MANIFEST_DIR is set for host tests");
        let pkg_name = env!("CARGO_PKG_NAME").replace('-', "_");
        let artifact = std::format!("{pkg_name}.wasm");
        let wasm_path = std::path::PathBuf::from(&manifest_dir)
            .join("..")
            .join("..")
            .join("target")
            .join("wasm32v1-none")
            .join("release")
            .join(&artifact);

        if !wasm_path.exists() {
            let manifest_path = std::path::PathBuf::from(&manifest_dir).join("Cargo.toml");
            let status = std::process::Command::new("cargo")
                .args([
                    "build",
                    "--manifest-path",
                    manifest_path
                        .to_str()
                        .expect("manifest path is valid unicode"),
                    "--features",
                    "v2",
                    "--target",
                    "wasm32v1-none",
                    "--release",
                ])
                .status()
                .expect("failed to execute cargo to build the v2 wasm");
            assert!(
                status.success(),
                "`cargo build --features v2 --target wasm32v1-none --release` failed"
            );
        }

        let bytes = std::fs::read(&wasm_path).expect("failed to read the v2 wasm file");
        soroban_sdk::Bytes::from_slice(env, &bytes)
    }

    /// Deploy v1, set_value(42), upgrade to v2, verify get_value() == 42
    /// and get_value_doubled() == 84.
    ///
    /// `get_value_doubled` is a v2-only function. The typed client is generated
    /// from the v1 build so it has no `get_value_doubled` method. We call it
    /// via `env.invoke_contract` after the upgrade has swapped in the v2 WASM.
    #[test]
    fn test_stored_value_survives_upgrade_and_v2_doubles_it() {
        let env = Env::default();
        env.mock_all_auths();

        let manager = Address::generate(&env);
        let target_id = env.register(ConfigurableTarget, (manager.clone(),));
        let client = ConfigurableTargetClient::new(&env, &target_id);

        client.set_value(&42);
        assert_eq!(client.get_value(), 42, "v1 must store and return 42");

        let wasm_bytes = v2_wasm_bytes(&env);
        let new_wasm_hash = env.deployer().upload_contract_wasm(wasm_bytes);
        client.upgrade(&new_wasm_hash);

        // get_value() uses the same storage key in both versions — must still be 42.
        assert_eq!(client.get_value(), 42, "value must survive the upgrade");

        // get_value_doubled() is v2-only; call it via invoke_contract because
        // the typed client was generated from the v1 source.
        let doubled: u32 = env.invoke_contract(
            &target_id,
            &Symbol::new(&env, "get_value_doubled"),
            Vec::new(&env),
        );
        assert_eq!(doubled, 84, "v2 get_value_doubled must return 42 * 2 = 84");
    }
}
