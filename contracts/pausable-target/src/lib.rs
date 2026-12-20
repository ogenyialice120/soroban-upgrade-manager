//! # Pausable Target Contract
//!
//! An upgradable target contract that demonstrates the emergency-pause pattern
//! for the Soroban Upgrade Manager.
//!
//! The contract stores two roles set at deploy time via `__constructor`:
//!
//! - `manager` — the Soroban Upgrade Manager contract.  The only address
//!   allowed to call `upgrade()`.
//! - `admin` — the target's own administrator.  The only address allowed to
//!   call `pause()` and `unpause()`.
//!
//! ## Functions
//!
//! - `__constructor(env, manager, admin)` — stores both roles and initialises
//!   the `paused` flag to `false` atomically at deploy time.
//! - `pause(env)` — requires `admin.require_auth()`; sets `paused = true`.
//! - `unpause(env)` — requires `admin.require_auth()`; sets `paused = false`.
//! - `is_paused(env) -> bool` — read-only; returns the current pause state.
//! - `action(env) -> u32` — the operational function; panics with
//!   `Error::ContractPaused` when the contract is paused, otherwise increments
//!   and returns an action counter.
//! - `upgrade(env, new_wasm_hash)` — requires `manager.require_auth()` then
//!   replaces the contract's WASM.  Works whether or not the contract is paused.
//! - `get_manager(env) -> Address` — read-only manager lookup.
//! - `get_admin(env) -> Address` — read-only admin lookup.
//!
//! ## Why pause before upgrading?
//!
//! During a governance-approved upgrade the manager calls `upgrade()` on the
//! target contract.  `upgrade()` does not check the pause flag, so an upgrade
//! can be applied even while operations are blocked.  The typical production
//! flow is:
//!
//! 1. Admin calls `pause()` to stop `action()` while the upgrade is in flight.
//! 2. The manager executes the upgrade proposal, calling `upgrade()`.
//! 3. Admin calls `unpause()` once the new WASM is in place and verified.
//!
//! ## Security model
//!
//! Both roles are stored atomically during deployment, so there is no window
//! for a front-running attack.  `pause()` and `unpause()` require the admin's
//! auth; `upgrade()` requires the manager's auth.  The two roles are strictly
//! separated: the admin cannot upgrade, and the manager cannot pause/unpause.

#![no_std]

// Tests run as a native binary and need std, even though the library
// crate is #![no_std] for the WASM target.
#[cfg(test)]
extern crate std;

use soroban_sdk::{contract, contracterror, contractimpl, Address, BytesN, Env};

// ---------------------------------------------------------------------------
// Error type
// ---------------------------------------------------------------------------

/// Errors returned by the pausable-target contract.
#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    /// `action()` was called while the contract is paused.
    ContractPaused = 1,
}

// ---------------------------------------------------------------------------
// Storage key constants  (symbol_short! macros used inline throughout)
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Contract
// ---------------------------------------------------------------------------

#[contract]
pub struct PausableTarget;

#[contractimpl]
impl PausableTarget {
    // -----------------------------------------------------------------------
    // Constructor
    // -----------------------------------------------------------------------

    /// Deploy-time initializer.  Stores `manager` (the upgrade authority) and
    /// `admin` (the pause authority) as separate instance storage keys and
    /// initialises the `paused` flag to `false`.
    ///
    /// The manager is a contract address and cannot sign, so we do NOT call
    /// `require_auth()` here.  Deployment is atomic, so there is no window for
    /// a front-running attack on either role.
    pub fn __constructor(env: Env, manager: Address, admin: Address) {
        env.storage()
            .instance()
            .set(&soroban_sdk::symbol_short!("manager"), &manager);
        env.storage()
            .instance()
            .set(&soroban_sdk::symbol_short!("admin"), &admin);
        env.storage()
            .instance()
            .set(&soroban_sdk::symbol_short!("paused"), &false);
        env.storage()
            .instance()
            .set(&soroban_sdk::symbol_short!("counter"), &0u32);
    }

    // -----------------------------------------------------------------------
    // Read-only queries
    // -----------------------------------------------------------------------

    /// Return `true` if the contract is currently paused.
    pub fn is_paused(env: Env) -> bool {
        env.storage()
            .instance()
            .get(&soroban_sdk::symbol_short!("paused"))
            .unwrap_or(false)
    }

    /// Return the stored upgrade-manager address.
    pub fn get_manager(env: Env) -> Address {
        env.storage()
            .instance()
            .get(&soroban_sdk::symbol_short!("manager"))
            .expect("manager not set")
    }

    /// Return the stored admin address.
    pub fn get_admin(env: Env) -> Address {
        env.storage()
            .instance()
            .get(&soroban_sdk::symbol_short!("admin"))
            .expect("admin not set")
    }

    // -----------------------------------------------------------------------
    // Pause / unpause — admin only
    // -----------------------------------------------------------------------

    /// Pause the contract, blocking `action()`.
    ///
    /// Only the stored `admin` may call this.
    ///
    /// # Panics
    /// - If `admin.require_auth()` fails (not called by the admin).
    pub fn pause(env: Env) {
        let admin: Address = env
            .storage()
            .instance()
            .get(&soroban_sdk::symbol_short!("admin"))
            .expect("admin not set");
        admin.require_auth();
        env.storage()
            .instance()
            .set(&soroban_sdk::symbol_short!("paused"), &true);
    }

    /// Unpause the contract, restoring `action()`.
    ///
    /// Only the stored `admin` may call this.
    ///
    /// # Panics
    /// - If `admin.require_auth()` fails (not called by the admin).
    pub fn unpause(env: Env) {
        let admin: Address = env
            .storage()
            .instance()
            .get(&soroban_sdk::symbol_short!("admin"))
            .expect("admin not set");
        admin.require_auth();
        env.storage()
            .instance()
            .set(&soroban_sdk::symbol_short!("paused"), &false);
    }

    // -----------------------------------------------------------------------
    // Operational function — blocked when paused
    // -----------------------------------------------------------------------

    /// Example operational function.
    ///
    /// Increments and returns an internal counter.  Returns
    /// `Err(Error::ContractPaused)` when the contract is paused.
    ///
    /// # Errors
    /// - `ContractPaused` — the contract is paused; call `unpause()` first.
    pub fn action(env: Env) -> Result<u32, Error> {
        let paused: bool = env
            .storage()
            .instance()
            .get(&soroban_sdk::symbol_short!("paused"))
            .unwrap_or(false);
        if paused {
            return Err(Error::ContractPaused);
        }
        let count: u32 = env
            .storage()
            .instance()
            .get(&soroban_sdk::symbol_short!("counter"))
            .unwrap_or(0u32);
        let new_count = count.saturating_add(1);
        env.storage()
            .instance()
            .set(&soroban_sdk::symbol_short!("counter"), &new_count);
        Ok(new_count)
    }

    // -----------------------------------------------------------------------
    // Upgrade — manager only; works whether paused or not
    // -----------------------------------------------------------------------

    /// Replace this contract's WASM with `new_wasm_hash`.
    ///
    /// Only the stored `manager` address may call this.  The upgrade succeeds
    /// regardless of the current pause state, allowing an emergency fix to be
    /// applied while operations are blocked.
    ///
    /// # Panics
    /// - If `manager.require_auth()` fails (not called by the manager).
    /// - If `new_wasm_hash` is not a registered WASM on the network.
    pub fn upgrade(env: Env, new_wasm_hash: BytesN<32>) {
        let manager: Address = env
            .storage()
            .instance()
            .get(&soroban_sdk::symbol_short!("manager"))
            .expect("manager not set");
        manager.require_auth();
        env.deployer().update_current_contract_wasm(new_wasm_hash);
    }
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

#[cfg(test)]
mod test {
    use crate::{Error, PausableTarget, PausableTargetClient};
    use soroban_sdk::{testutils::Address as _, Address, Env};

    /// Register the pausable-target and return
    /// `(env, client, target_id, manager, admin)`.
    fn setup() -> (
        Env,
        PausableTargetClient<'static>,
        Address,
        Address,
        Address,
    ) {
        let env = Env::default();
        env.mock_all_auths();
        let manager = Address::generate(&env);
        let admin = Address::generate(&env);
        let target_id = env.register(PausableTarget, (manager.clone(), admin.clone()));
        let client = PausableTargetClient::new(&env, &target_id);
        (env, client, target_id, manager, admin)
    }

    // -----------------------------------------------------------------------
    // Constructor
    // -----------------------------------------------------------------------

    /// Constructor stores manager, admin, and paused=false.
    #[test]
    fn test_constructor_stores_roles_and_unpaused() {
        let (_env, client, _target, manager, admin) = setup();
        assert_eq!(client.get_manager(), manager);
        assert_eq!(client.get_admin(), admin);
        assert!(!client.is_paused(), "contract must start unpaused");
    }

    // -----------------------------------------------------------------------
    // action() — normal and paused paths
    // -----------------------------------------------------------------------

    /// `action()` works when unpaused and increments the counter.
    #[test]
    fn test_action_works_when_unpaused() {
        let (_env, client, _target, _manager, _admin) = setup();
        // The generated client's `action()` returns the inner Ok value directly
        // and panics on Err; use `try_action()` to inspect errors.
        assert_eq!(client.action(), 1u32);
        assert_eq!(client.action(), 2u32);
        assert_eq!(client.action(), 3u32);
    }

    /// `action()` returns `ContractPaused` when paused.
    ///
    /// `try_action()` returns `Result<Result<u32, Error>, _>`.  When the
    /// contract returns `Err(ContractPaused)` the outer Result is `Ok` and the
    /// inner Result is `Err(Error::ContractPaused)`.
    #[test]
    fn test_action_blocked_when_paused() {
        let (_env, client, _target, _manager, _admin) = setup();
        client.pause();
        assert_eq!(
            client.try_action(),
            Err(Ok(Error::ContractPaused)),
            "action must return ContractPaused while paused"
        );
    }

    /// `action()` counter is not incremented on a paused call.
    #[test]
    fn test_action_counter_not_incremented_while_paused() {
        let (_env, client, _target, _manager, _admin) = setup();
        // Run once to set counter to 1.
        assert_eq!(client.action(), 1u32);
        // Pause and attempt action — must fail.
        client.pause();
        assert_eq!(client.try_action(), Err(Ok(Error::ContractPaused)));
        // Unpause and resume — counter must still be at 1.
        client.unpause();
        assert_eq!(
            client.action(),
            2u32,
            "counter must resume from 1 after unpause, not reset"
        );
    }

    // -----------------------------------------------------------------------
    // pause / unpause
    // -----------------------------------------------------------------------

    /// `pause()` sets `is_paused()` to true.
    #[test]
    fn test_pause_sets_flag() {
        let (_env, client, _target, _manager, _admin) = setup();
        assert!(!client.is_paused());
        client.pause();
        assert!(client.is_paused(), "is_paused must be true after pause()");
    }

    /// `unpause()` clears the flag after `pause()`.
    #[test]
    fn test_unpause_clears_flag() {
        let (_env, client, _target, _manager, _admin) = setup();
        client.pause();
        assert!(client.is_paused());
        client.unpause();
        assert!(
            !client.is_paused(),
            "is_paused must be false after unpause()"
        );
    }

    /// `action()` succeeds again after `unpause()`.
    #[test]
    fn test_action_works_after_unpause() {
        let (_env, client, _target, _manager, _admin) = setup();
        client.pause();
        assert_eq!(client.try_action(), Err(Ok(Error::ContractPaused)));
        client.unpause();
        assert_eq!(client.action(), 1u32, "action must succeed after unpause");
    }

    // -----------------------------------------------------------------------
    // upgrade — works while paused
    // -----------------------------------------------------------------------

    /// `upgrade()` succeeds while the contract is paused.
    ///
    /// Uses an empty-bytes WASM hash (the same approach as other upgrade tests
    /// in this workspace) because soroban-wasmi rejects modern Rust-compiled
    /// WASM. Proves that `upgrade()` does not check the pause flag.
    #[test]
    fn test_upgrade_works_while_paused() {
        let (env, client, _target, _manager, _admin) = setup();

        // Upload empty bytes as the "new" WASM — the mock host accepts any
        // hash registered via upload_contract_wasm.
        let new_hash = env
            .deployer()
            .upload_contract_wasm(soroban_sdk::Bytes::new(&env));

        // Pause first.
        client.pause();
        assert!(client.is_paused());

        // Upgrade must succeed even though the contract is paused.
        client.upgrade(&new_hash);
    }

    /// `upgrade()` also works when the contract is not paused.
    #[test]
    fn test_upgrade_works_when_unpaused() {
        let (env, client, _target, _manager, _admin) = setup();
        let new_hash = env
            .deployer()
            .upload_contract_wasm(soroban_sdk::Bytes::new(&env));
        client.upgrade(&new_hash);
    }

    // -----------------------------------------------------------------------
    // Role separation — without mock_all_auths
    // -----------------------------------------------------------------------

    /// `pause()` without admin auth fails at the host level.
    #[test]
    fn test_pause_without_admin_auth_fails() {
        let env = Env::default(); // no mock_all_auths
        let manager = Address::generate(&env);
        let admin = Address::generate(&env);
        let target_id = env.register(PausableTarget, (manager.clone(), admin.clone()));
        let client = PausableTargetClient::new(&env, &target_id);
        assert!(
            client.try_pause().is_err(),
            "pause without admin auth must fail"
        );
    }

    /// `unpause()` without admin auth fails at the host level.
    #[test]
    fn test_unpause_without_admin_auth_fails() {
        let env = Env::default(); // no mock_all_auths
        let manager = Address::generate(&env);
        let admin = Address::generate(&env);
        let target_id = env.register(PausableTarget, (manager.clone(), admin.clone()));
        let client = PausableTargetClient::new(&env, &target_id);
        assert!(
            client.try_unpause().is_err(),
            "unpause without admin auth must fail"
        );
    }

    /// `upgrade()` without manager auth fails at the host level.
    #[test]
    fn test_upgrade_without_manager_auth_fails() {
        let env = Env::default(); // no mock_all_auths
        let manager = Address::generate(&env);
        let admin = Address::generate(&env);
        let target_id = env.register(PausableTarget, (manager.clone(), admin.clone()));
        let client = PausableTargetClient::new(&env, &target_id);
        let any_hash = soroban_sdk::BytesN::from_array(&env, &[0u8; 32]);
        assert!(
            client.try_upgrade(&any_hash).is_err(),
            "upgrade without manager auth must fail"
        );
    }
}
