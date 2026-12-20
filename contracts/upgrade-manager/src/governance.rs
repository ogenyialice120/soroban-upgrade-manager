use soroban_sdk::{symbol_short, vec, Address, BytesN, Env, IntoVal, String, TryFromVal, Val};

use crate::types::{
    Config, DataKey, Error, Proposal, ProposalStatus, INSTANCE_TTL_BUMP, MAX_DESCRIPTION_LEN,
    MAX_THRESHOLD_PCT, MAX_TITLE_LEN, MIN_THRESHOLD_PCT, PERSISTENT_TTL_BUMP,
};

// ---------------------------------------------------------------------------
// Internal helpers — unified storage access
// ---------------------------------------------------------------------------
//
// Every persisted entry follows one pattern: write the value under its
// `DataKey`, then extend the owning storage type's TTL by the matching bump
// constant (instance entries use INSTANCE_TTL_BUMP, persistent entries use
// PERSISTENT_TTL_BUMP). Reads map a missing entry to a caller-chosen error,
// and only bump a persistent TTL when the read is expected to keep the entry
// alive for later writes (proposal reads do; delegation reads do not).

/// Persist `value` under instance-storage `key` and bump the instance TTL.
fn save_instance<V>(env: &Env, key: &DataKey, value: &V)
where
    V: IntoVal<Env, Val>,
{
    env.storage().instance().set(key, value);
    env.storage()
        .instance()
        .extend_ttl(INSTANCE_TTL_BUMP, INSTANCE_TTL_BUMP);
}

/// Read an instance-storage entry, mapping a missing entry to `not_found`.
///
/// # Errors
/// - `not_found` — the key is absent from instance storage.
fn load_instance<V>(env: &Env, key: &DataKey, not_found: Error) -> Result<V, Error>
where
    V: TryFromVal<Env, Val>,
{
    env.storage()
        .instance()
        .get::<DataKey, V>(key)
        .ok_or(not_found)
}

/// Read an instance-storage entry if present, without extending any TTL.
fn load_instance_opt<V>(env: &Env, key: &DataKey) -> Option<V>
where
    V: TryFromVal<Env, Val>,
{
    env.storage().instance().get::<DataKey, V>(key)
}

/// Persist `value` under persistent-storage `key` and bump that key's TTL.
fn save_persistent<V>(env: &Env, key: &DataKey, value: &V)
where
    V: IntoVal<Env, Val>,
{
    env.storage().persistent().set(key, value);
    env.storage()
        .persistent()
        .extend_ttl(key, PERSISTENT_TTL_BUMP, PERSISTENT_TTL_BUMP);
}

/// Read a persistent-storage entry, mapping a missing entry to `not_found`.
///
/// When `extend_on_read` is set, the entry's persistent TTL is also bumped so
/// that a read keeps the entry alive, mirroring the write-time bump.
///
/// # Errors
/// - `not_found` — the key is absent from persistent storage.
fn load_persistent<V>(
    env: &Env,
    key: &DataKey,
    not_found: Error,
    extend_on_read: bool,
) -> Result<V, Error>
where
    V: TryFromVal<Env, Val>,
{
    let value: V = env
        .storage()
        .persistent()
        .get::<DataKey, V>(key)
        .ok_or(not_found)?;
    if extend_on_read {
        env.storage()
            .persistent()
            .extend_ttl(key, PERSISTENT_TTL_BUMP, PERSISTENT_TTL_BUMP);
    }
    Ok(value)
}

/// Read a persistent-storage entry if present, without extending any TTL.
fn load_persistent_opt<V>(env: &Env, key: &DataKey) -> Option<V>
where
    V: TryFromVal<Env, Val>,
{
    env.storage().persistent().get::<DataKey, V>(key)
}

// ---------------------------------------------------------------------------
// Internal helpers — config & admin
// ---------------------------------------------------------------------------

/// Load the global config.
///
/// # Errors
/// - `NotInitialized` if the contract has not been initialised.
pub fn load_config(env: &Env) -> Result<Config, Error> {
    load_instance(env, &DataKey::Config, Error::NotInitialized)
}

/// Persist the global config and bump instance TTL.
pub fn save_config(env: &Env, config: &Config) {
    save_instance(env, &DataKey::Config, config);
}

/// Load the admin address.
///
/// # Errors
/// - `NotInitialized` if the contract has not been initialised.
pub fn load_admin(env: &Env) -> Result<Address, Error> {
    load_instance(env, &DataKey::Admin, Error::NotInitialized)
}

/// Persist the admin address and bump instance TTL.
pub fn save_admin(env: &Env, admin: &Address) {
    save_instance(env, &DataKey::Admin, admin);
}

// ---------------------------------------------------------------------------
// Internal helpers — auth
// ---------------------------------------------------------------------------

/// Require that `caller` is authenticated and equals the stored admin.
///
/// # Errors
/// - `NotInitialized` if no admin has been stored yet.
/// - `Unauthorized`   if `caller` is not the admin.
pub fn require_admin(env: &Env, caller: &Address) -> Result<(), Error> {
    caller.require_auth();
    let admin = load_admin(env)?;
    if caller != &admin {
        return Err(Error::Unauthorized);
    }
    Ok(())
}

// ---------------------------------------------------------------------------
// Internal helpers — config validation
// ---------------------------------------------------------------------------

/// Validate all config fields, returning the appropriate error on failure.
///
/// # Errors
/// - `InvalidVotingPeriod`  — `voting_period` is 0.
/// - `InvalidTimelockDelay` — `timelock_delay` is 0.
/// - `InvalidQuorum`        — `quorum` is 0.
/// - `InvalidThreshold`     — `approval_threshold_pct` is 0 or > 100.
pub fn validate_config(config: &Config) -> Result<(), Error> {
    if config.voting_period == 0 {
        return Err(Error::InvalidVotingPeriod);
    }
    if config.timelock_delay == 0 {
        return Err(Error::InvalidTimelockDelay);
    }
    if config.quorum == 0 {
        return Err(Error::InvalidQuorum);
    }
    if config.approval_threshold_pct < MIN_THRESHOLD_PCT
        || config.approval_threshold_pct > MAX_THRESHOLD_PCT
    {
        return Err(Error::InvalidThreshold);
    }
    Ok(())
}

// ---------------------------------------------------------------------------
// Internal helpers — proposal state validation
// ---------------------------------------------------------------------------

/// Require that `proposal` is still open for voting (status `Active`).
///
/// # Errors
/// - `VotingClosed` — the proposal has left the Active state (finalized,
///   cancelled, or defeated).
fn require_active(proposal: &Proposal) -> Result<(), Error> {
    if proposal.status != ProposalStatus::Active {
        return Err(Error::VotingClosed);
    }
    Ok(())
}

/// Require that the proposal's voting window is still open at the current
/// ledger sequence (`sequence <= voting_ends_at`).
///
/// # Errors
/// - `VotingPeriodEnded` — the proposal is Active but the time window for
///   casting votes has passed.
fn require_voting_open(env: &Env, proposal: &Proposal) -> Result<(), Error> {
    if env.ledger().sequence() > proposal.voting_ends_at {
        return Err(Error::VotingPeriodEnded);
    }
    Ok(())
}

/// Require that `proposal` may still be cancelled, i.e. it is not already in
/// a terminal state.
///
/// # Errors
/// - `ProposalFinalized` — the proposal is Executed, Cancelled, or Defeated.
fn require_cancellable(proposal: &Proposal) -> Result<(), Error> {
    match proposal.status {
        ProposalStatus::Executed | ProposalStatus::Cancelled | ProposalStatus::Defeated => {
            Err(Error::ProposalFinalized)
        }
        ProposalStatus::Active | ProposalStatus::Queued => Ok(()),
    }
}

// ---------------------------------------------------------------------------
// Internal helpers — proposal & vote storage
// ---------------------------------------------------------------------------

/// Fetch a proposal by ID, returning `Error::ProposalNotFound` if absent.
/// Extends the persistent TTL for the entry on read.
pub fn load_proposal(env: &Env, proposal_id: u64) -> Result<Proposal, Error> {
    load_persistent(
        env,
        &DataKey::Proposal(proposal_id),
        Error::ProposalNotFound,
        true,
    )
}

/// Persist a proposal and extend its persistent TTL.
pub fn save_proposal(env: &Env, proposal: &Proposal) {
    save_persistent(env, &DataKey::Proposal(proposal.id), proposal);
    // Also bump instance storage (ProposalCount lives there).
    env.storage()
        .instance()
        .extend_ttl(INSTANCE_TTL_BUMP, INSTANCE_TTL_BUMP);
}

/// Return the current proposal counter and increment it atomically.
fn next_proposal_id(env: &Env) -> Result<u64, Error> {
    let key = DataKey::ProposalCount;
    let current: u64 = load_instance_opt(env, &key).unwrap_or(0u64);
    let next = current.checked_add(1).ok_or(Error::Overflow)?;
    save_instance(env, &key, &next);
    Ok(current)
}

/// Check whether `voter` has already voted on `proposal_id`.
pub fn has_voted(env: &Env, proposal_id: u64, voter: &Address) -> bool {
    env.storage()
        .persistent()
        .has(&DataKey::Vote(proposal_id, voter.clone()))
}

/// Record that `voter` has voted on `proposal_id` and extend persistent TTL.
pub fn record_vote(env: &Env, proposal_id: u64, voter: &Address) {
    save_persistent(env, &DataKey::Vote(proposal_id, voter.clone()), &true);
}

/// Load the delegate address that `voter` has delegated to, if any.
pub fn load_delegation(env: &Env, voter: &Address) -> Option<Address> {
    load_persistent_opt(env, &DataKey::Delegation(voter.clone()))
}

/// Save a delegation: `voter` delegates to `delegate`.
pub fn save_delegation(env: &Env, voter: &Address, delegate: &Address) {
    save_persistent(env, &DataKey::Delegation(voter.clone()), delegate);
}

/// Remove a delegation for `voter`.
pub fn remove_delegation(env: &Env, voter: &Address) {
    let key = DataKey::Delegation(voter.clone());
    env.storage().persistent().remove(&key);
}

/// Count how many voters have delegated to `delegate`.
pub fn delegation_count(env: &Env, delegate: &Address) -> u32 {
    // Note: Soroban storage does not support prefix iteration, so we track
    // the count in a separate counter updated on delegate/revoke.
    // This is stored as DataKey::DelegationCount(delegate) internally via
    // the save/remove_delegation_count helpers.
    load_persistent_opt::<u32>(env, &DataKey::DelegationCount(delegate.clone())).unwrap_or_default()
}

/// Increment the delegation count for `delegate`.
fn increment_delegation_count(env: &Env, delegate: &Address) {
    let key = DataKey::DelegationCount(delegate.clone());
    let current: u32 = load_persistent_opt(env, &key).unwrap_or(0u32);
    let next = current.checked_add(1).expect("delegation count overflow");
    save_persistent(env, &key, &next);
}

/// Decrement the delegation count for `delegate`.
fn decrement_delegation_count(env: &Env, delegate: &Address) {
    let key = DataKey::DelegationCount(delegate.clone());
    let current: u32 = load_persistent_opt(env, &key).unwrap_or(0u32);
    if current == 0 {
        return;
    }
    let next = current.saturating_sub(1);
    save_persistent(env, &key, &next);
}

/// Delegate `voter`'s voting power to `delegate` for all proposals.
///
/// The delegate casts votes on the voter's behalf. The voter cannot vote
/// directly while delegated. Delegation is global (applies to all proposals)
/// and not transitive (a delegate who has delegated cannot receive more
/// delegations).
///
/// # Errors
/// - `CannotDelegateToSelf` — voter cannot delegate to themselves.
/// - `HasDelegated` — delegate has already delegated (no transitive delegation).
pub fn delegate(env: &Env, voter: Address, delegate_to: Address) -> Result<(), Error> {
    voter.require_auth();

    if voter == delegate_to {
        return Err(Error::CannotDelegateToSelf);
    }

    // No transitive delegation: the delegate must not have delegated themselves.
    if load_delegation(env, &delegate_to).is_some() {
        return Err(Error::HasDelegated);
    }

    // If voter already delegated, remove old delegation and decrement count.
    if let Some(old_delegate) = load_delegation(env, &voter) {
        if old_delegate == delegate_to {
            return Ok(()); // Already delegated to this address.
        }
        remove_delegation(env, &voter);
        decrement_delegation_count(env, &old_delegate);
    }

    save_delegation(env, &voter, &delegate_to);
    increment_delegation_count(env, &delegate_to);

    env.events().publish(
        (symbol_short!("delegat"), symbol_short!("delegated")),
        (voter, delegate_to),
    );

    Ok(())
}

/// Revoke `voter`'s delegation, restoring their ability to vote directly.
///
/// # Errors
/// - `NotDelegating` — voter has not delegated; nothing to revoke.
pub fn revoke_delegation(env: &Env, voter: Address) -> Result<(), Error> {
    voter.require_auth();

    let Some(delegate) = load_delegation(env, &voter) else {
        return Err(Error::NotDelegating);
    };

    remove_delegation(env, &voter);
    decrement_delegation_count(env, &delegate);

    env.events()
        .publish((symbol_short!("delegat"), symbol_short!("revoked")), voter);

    Ok(())
}

// ---------------------------------------------------------------------------
// Governance actions
// ---------------------------------------------------------------------------

/// Create a new upgrade proposal. Returns the new proposal ID.
///
/// Copies the current config rules into the proposal so that `update_config`
/// cannot affect this proposal's outcome.
///
/// # Errors
/// - `NotInitialized`   if the contract is not yet initialised.
/// - `EmptyTitle`       if `title` is empty.
/// - `TitleTooLong`     if `title` > 128 bytes.
/// - `EmptyDescription` if `description` is empty.
/// - `DescriptionTooLong` if `description` > 256 bytes.
/// - `Overflow`         if ledger arithmetic overflows.
pub fn create_proposal(
    env: &Env,
    proposer: Address,
    target: Address,
    new_wasm_hash: BytesN<32>,
    title: String,
    description: String,
    metadata_hash: BytesN<32>,
) -> Result<u64, Error> {
    // Validate title (1–MAX_TITLE_LEN bytes).
    if title.is_empty() {
        return Err(Error::EmptyTitle);
    }
    if title.len() > MAX_TITLE_LEN {
        return Err(Error::TitleTooLong);
    }

    // Validate description length (Soroban String::len returns u32 bytes).
    if description.is_empty() {
        return Err(Error::EmptyDescription);
    }
    if description.len() > MAX_DESCRIPTION_LEN {
        return Err(Error::DescriptionTooLong);
    }

    let config = load_config(env)?;
    let current_ledger = env.ledger().sequence();

    // Per-address rate limit: reject if the proposer submitted too recently.
    // A proposal_min_interval of 0 disables the check entirely.
    if config.proposal_min_interval > 0 {
        let rate_key = DataKey::LastProposalLedger(proposer.clone());
        if let Some(last) = load_persistent_opt::<u32>(env, &rate_key) {
            let gap = current_ledger.saturating_sub(last);
            if gap < config.proposal_min_interval {
                return Err(Error::ProposalRateLimitExceeded);
            }
        }
    }

    // Snapshot the rules at creation time.
    let voting_ends_at = current_ledger
        .checked_add(config.voting_period)
        .ok_or(Error::Overflow)?;

    let id = next_proposal_id(env)?;

    let proposal = Proposal {
        id,
        target: target.clone(),
        new_wasm_hash: new_wasm_hash.clone(),
        created_at: current_ledger,
        voting_ends_at,
        executable_at: 0, // set in finalize_voting
        yes_votes: 0,
        no_votes: 0,
        status: ProposalStatus::Active,
        proposer: proposer.clone(),
        title: title.clone(),
        description: description.clone(),
        metadata_hash,
        snap_voting_period: config.voting_period,
        snap_timelock_delay: config.timelock_delay,
        snap_quorum: config.quorum,
        snap_threshold_pct: config.approval_threshold_pct,
    };

    save_proposal(env, &proposal);

    // Record this ledger as the proposer's most recent successful proposal.
    // This write is intentionally placed AFTER save_proposal so that failed
    // validations above (EmptyTitle, rate limit, etc.) do not consume the
    // proposer's rate-limit window.
    save_persistent(
        env,
        &DataKey::LastProposalLedger(proposer.clone()),
        &current_ledger,
    );

    // Emit "proposal_created" event.
    emit_proposal_created(env, id, &proposer, &target, &new_wasm_hash);

    Ok(id)
}

/// Cast a vote on an active proposal.
///
/// If `voter` has delegated their vote, they cannot vote directly — their
/// delegate must vote on their behalf. If `voter` is a delegate, their vote
/// carries the weight of 1 (themselves) plus the number of voters who have
/// delegated to them.
///
/// # Errors
/// - `ProposalNotFound`   if the ID is unknown.
/// - `VotingClosed`       if the proposal is not Active.
/// - `VotingPeriodEnded`  if the voting period has ended.
/// - `HasDelegated`       if `voter` has delegated and cannot vote directly.
/// - `AlreadyVoted`       if `voter` already voted on this proposal.
/// - `Overflow`           if vote arithmetic overflows.
pub fn cast_vote(env: &Env, proposal_id: u64, voter: Address, approve: bool) -> Result<(), Error> {
    // A delegated voter cannot vote directly; their delegate votes for them.
    if load_delegation(env, &voter).is_some() {
        return Err(Error::HasDelegated);
    }

    let mut proposal = load_proposal(env, proposal_id)?;

    require_active(&proposal)?;

    // Voting is only allowed while the voting period is open.
    require_voting_open(env, &proposal)?;

    if has_voted(env, proposal_id, &voter) {
        return Err(Error::AlreadyVoted);
    }

    // Vote weight = 1 (self) + number of delegators.
    let weight: u32 = 1u32
        .checked_add(delegation_count(env, &voter))
        .ok_or(Error::Overflow)?;

    if approve {
        proposal.yes_votes = proposal
            .yes_votes
            .checked_add(weight)
            .ok_or(Error::Overflow)?;
    } else {
        proposal.no_votes = proposal
            .no_votes
            .checked_add(weight)
            .ok_or(Error::Overflow)?;
    }

    record_vote(env, proposal_id, &voter);
    save_proposal(env, &proposal);

    // Emit "vote_cast" event.
    emit_vote_cast(env, proposal_id, &voter, approve, weight);

    Ok(())
}

/// Return `true` when a vote tally meets both the quorum and approval threshold.
///
/// Both conditions must hold:
/// 1. `yes + no >= quorum` — enough total participation.
/// 2. `yes * 100 >= (yes + no) * threshold_pct` — enough YES share.
///
/// The multiplication uses `u64` to prevent overflow: `u32::MAX * 100`
/// fits comfortably in a `u64`.
pub fn meets_quorum_and_threshold(yes: u32, no: u32, quorum: u32, threshold_pct: u32) -> bool {
    let total = yes.saturating_add(no);
    total >= quorum && (yes as u64 * 100) >= (total as u64 * threshold_pct as u64)
}

/// Require that the proposal's voting period has already ended, i.e. voting
/// can no longer be extended and the tally may be closed.
///
/// # Errors
/// - `VotingStillActive` — `ledger.sequence() <= voting_ends_at`.
fn check_voting_ended(env: &Env, proposal: &Proposal) -> Result<(), Error> {
    if env.ledger().sequence() <= proposal.voting_ends_at {
        return Err(Error::VotingStillActive);
    }
    Ok(())
}

/// Return `true` when the tally meets both the snapshotted quorum and the
/// snapshotted approval threshold, i.e. the proposal should be Queued.
fn check_pass(proposal: &Proposal) -> bool {
    meets_quorum_and_threshold(
        proposal.yes_votes,
        proposal.no_votes,
        proposal.snap_quorum,
        proposal.snap_threshold_pct,
    )
}

/// Set `executable_at` to the current ledger plus the snapshotted timelock
/// delay, returning the computed value.
///
/// # Errors
/// - `Overflow` — ledger arithmetic overflow.
fn set_executable_at(env: &Env, proposal: &mut Proposal) -> Result<u32, Error> {
    let executable_at = env
        .ledger()
        .sequence()
        .checked_add(proposal.snap_timelock_delay)
        .ok_or(Error::Overflow)?;
    proposal.executable_at = executable_at;
    Ok(executable_at)
}

/// Close voting on a proposal and move it to Queued or Defeated.
///
/// May be called by anyone once the voting period has ended.
/// On pass: status becomes Queued and executable_at is set to
/// `current_ledger + snapshot_timelock_delay`.
/// On fail: status becomes Defeated.
///
/// # Errors
/// - `ProposalNotFound`   — unknown proposal ID.
/// - `VotingClosed`       — proposal is not Active.
/// - `VotingStillActive`  — the voting period has not ended yet.
/// - `Overflow`           — ledger arithmetic overflow.
pub fn finalize_voting(env: &Env, proposal_id: u64) -> Result<ProposalStatus, Error> {
    let mut proposal = load_proposal(env, proposal_id)?;

    require_active(&proposal)?;

    // Finalize is only allowed once the voting period has ended.
    check_voting_ended(env, &proposal)?;

    if check_pass(&proposal) {
        // Timelock starts NOW (at finalize time), not at creation.
        set_executable_at(env, &mut proposal)?;
        proposal.status = ProposalStatus::Queued;
    } else {
        proposal.status = ProposalStatus::Defeated;
    }

    save_proposal(env, &proposal);

    // Emit "finalized" event.
    emit_finalized(env, proposal_id, &proposal.status);

    Ok(proposal.status)
}

/// Cancel an Active or Queued proposal. Only callable by the admin.
///
/// # Errors
/// - `NotInitialized`    if the contract has not been initialised.
/// - `Unauthorized`      if the caller is not the admin.
/// - `ProposalNotFound`  if the ID is unknown.
/// - `ProposalFinalized` if the proposal is already Executed, Cancelled, or Defeated.
pub fn cancel_proposal(env: &Env, caller: &Address, proposal_id: u64) -> Result<(), Error> {
    require_admin(env, caller)?;

    let mut proposal = load_proposal(env, proposal_id)?;

    require_cancellable(&proposal)?;

    proposal.status = ProposalStatus::Cancelled;
    save_proposal(env, &proposal);

    // Emit "cancelled" event.
    emit_cancelled(env, proposal_id, caller);

    Ok(())
}

/// Emit the "initialized" event. Called once from lib.rs initialize().
pub fn emit_initialized(env: &Env, admin: &Address) {
    env.events().publish(
        (symbol_short!("contract"), symbol_short!("init")),
        admin.clone(),
    );
}

/// Emit the "config_updated" event.
pub fn emit_config_updated(env: &Env, caller: &Address) {
    env.events().publish(
        (symbol_short!("config"), symbol_short!("updated")),
        caller.clone(),
    );
}

/// Emit the "admin_transferred" event.
pub fn emit_admin_transferred(env: &Env, old_admin: &Address, new_admin: &Address) {
    env.events().publish(
        (symbol_short!("admin"), symbol_short!("transfer")),
        (old_admin.clone(), new_admin.clone()),
    );
}

/// Emit the "executed" event.
pub fn emit_executed(env: &Env, proposal_id: u64) {
    env.events().publish(
        (symbol_short!("proposal"), symbol_short!("executed")),
        proposal_id,
    );
}

/// Emit the "proposal_created" event.
pub fn emit_proposal_created(
    env: &Env,
    proposal_id: u64,
    proposer: &Address,
    target: &Address,
    new_wasm_hash: &BytesN<32>,
) {
    env.events().publish(
        (symbol_short!("proposal"), symbol_short!("created")),
        (
            proposal_id,
            proposer.clone(),
            target.clone(),
            new_wasm_hash.clone(),
        ),
    );
}

/// Emit the "vote_cast" event.
pub fn emit_vote_cast(env: &Env, proposal_id: u64, voter: &Address, approve: bool, weight: u32) {
    env.events().publish(
        (symbol_short!("vote"), symbol_short!("cast")),
        (proposal_id, voter.clone(), approve, weight),
    );
}

/// Emit the "finalized" event.
pub fn emit_finalized(env: &Env, proposal_id: u64, status: &ProposalStatus) {
    env.events().publish(
        (symbol_short!("proposal"), symbol_short!("finalized")),
        (proposal_id, status.clone()),
    );
}

/// Emit the "cancelled" event.
pub fn emit_cancelled(env: &Env, proposal_id: u64, caller: &Address) {
    env.events().publish(
        (symbol_short!("proposal"), symbol_short!("cancelled")),
        (proposal_id, caller.clone()),
    );
}

/// Call target.upgrade(new_wasm_hash) via cross-contract invocation.
/// Should be called by execute() after setting proposal status to Executed.
///
/// ## Failure behavior
///
/// If the target contract's `upgrade()` call fails for any reason (missing
/// function, panic, auth rejection), the host raises a `HostError` that
/// aborts the entire transaction. This contract has no way to catch or
/// convert a `HostError` into a contract `Error` code — `invoke_contract`
/// does not return a `Result`. The abort unwinds all state changes made in
/// the same transaction, so the proposal reverts to `Queued` and can be
/// retried. See `test_failed_upgrade_leaves_proposal_queued` for the
/// verified behavior.
pub fn invoke_upgrade(env: &Env, target: &Address, new_wasm_hash: &BytesN<32>) {
    env.invoke_contract::<()>(
        target,
        &symbol_short!("upgrade"),
        vec![env, new_wasm_hash.to_val()],
    );
}
