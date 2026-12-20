use soroban_sdk::{contracterror, contracttype, Address, BytesN};

// ---------------------------------------------------------------------------
// Storage keys
// ---------------------------------------------------------------------------

/// Storage key enum for the upgrade-manager contract.
///
/// ## Why no namespace prefix is needed
///
/// Each Soroban contract has completely isolated storage: instance storage is
/// keyed by contract address at the host level, and persistent storage entries
/// are likewise scoped per contract. Two different contracts can never read or
/// write each other's storage entries, regardless of what keys they use.
///
/// Within a single contract, `#[contracttype]` serializes each enum variant
/// with a unique integer discriminant, so `Admin` (discriminant 0), `Config`
/// (discriminant 1), `Proposal` (discriminant 2), etc., can never collide with
/// each other. The host uses the full serialized `DataKey` value—including the
/// discriminant—as the lookup key.
///
/// A namespace prefix (e.g., renaming `Admin` → `UpgradeManagerAdmin`) would
/// add no safety: the per-contract storage isolation already prevents collisions
/// with other contracts, and the discriminant-based serialization already
/// prevents collisions between variants within this contract.
///
/// **Decision:** No prefix is added. The existing `DataKey` variants are
/// correct and unambiguous as-is.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum DataKey {
    /// Contract admin (can cancel proposals, update config)
    Admin,
    /// Global configuration
    Config,
    /// Proposal by ID
    Proposal(u64),
    /// Next proposal ID counter
    ProposalCount,
    /// Vote cast by a voter on a proposal: (proposal_id, voter)
    Vote(u64, Address),
    /// Delegation: voter delegates their vote to `delegate`: (voter)
    Delegation(Address),
    /// Delegation count: number of voters delegated to `delegate`: (delegate)
    DelegationCount(Address),
    /// Ledger sequence of the most recent successful proposal from this address.
    /// Used to enforce the per-address proposal rate limit.
    LastProposalLedger(Address),
}

// ---------------------------------------------------------------------------
// TTL constants
// ---------------------------------------------------------------------------

/// Minimum TTL bump applied to instance storage on every state-changing call.
/// 518_400 ledgers ≈ 30 days at ~5 s/ledger.
pub const INSTANCE_TTL_BUMP: u32 = 518_400;

/// Minimum TTL applied to persistent Proposal and Vote entries on write and read.
/// 2_592_000 ledgers ≈ 150 days — long enough to outlive any realistic proposal.
pub const PERSISTENT_TTL_BUMP: u32 = 2_592_000;

/// Maximum number of proposals returned by `get_proposals` in a single call.
/// Limits gas cost of reading multiple proposal entries from storage.
pub const MAX_PROPOSALS_PAGE_LIMIT: u32 = 50;

/// Maximum allowed byte length for a proposal description.
/// Descriptions longer than this are rejected with `Error::DescriptionTooLong`.
pub const MAX_DESCRIPTION_LEN: u32 = 256;

/// Maximum allowed byte length for a proposal title.
/// Titles longer than this are rejected with `Error::TitleTooLong`.
pub const MAX_TITLE_LEN: u32 = 128;

/// Maximum valid value for `approval_threshold_pct` (100 = unanimous).
/// Values above this are rejected with `Error::InvalidThreshold`.
pub const MAX_THRESHOLD_PCT: u32 = 100;

/// Minimum valid value for `approval_threshold_pct`.
/// Zero is rejected with `Error::InvalidThreshold`.
pub const MIN_THRESHOLD_PCT: u32 = 1;

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

/// Global contract configuration set during initialisation.
///
/// All fields are copied into each `Proposal` at creation time so that
/// `update_config` cannot change the rules of in-flight proposals.
#[contracttype]
#[derive(Clone, Debug)]
pub struct Config {
    /// Ledgers between proposal creation and the end of the voting window.
    /// Must be >= 1. At ~5 s/ledger, 17_280 ledgers ≈ 24 hours.
    pub voting_period: u32,
    /// Minimum ledgers that must pass between `finalize` and `execute`.
    /// At ~5 s/ledger, 17_280 ledgers ≈ 24 hours. Must be >= 1.
    pub timelock_delay: u32,
    /// Minimum number of total votes (YES + NO) needed for a proposal to pass.
    pub quorum: u32,
    /// Votes are weighted equally (1 per address); this is the threshold of
    /// yes/(yes+no) * 100 that must be reached (e.g. 51 = simple majority).
    pub approval_threshold_pct: u32,
    /// Minimum ledgers that must elapse between successive proposals from the
    /// same address. Set to 0 to disable the rate limit (allow unlimited
    /// proposals). At ~5 s/ledger, 720 ledgers ≈ 1 hour.
    pub proposal_min_interval: u32,
}

// ---------------------------------------------------------------------------
// Proposal
// ---------------------------------------------------------------------------

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum ProposalStatus {
    /// Open for voting.
    Active,
    /// Voting passed; waiting for timelock to expire.
    Queued,
    /// Timelock expired and upgrade was executed.
    Executed,
    /// Proposal was cancelled by the admin.
    Cancelled,
    /// Voting period ended without reaching quorum/threshold.
    Defeated,
}

/// A pending or historical upgrade proposal.
#[contracttype]
#[derive(Clone, Debug)]
pub struct Proposal {
    /// Auto-incremented identifier.
    pub id: u64,
    /// Address of the contract to be upgraded.
    pub target: Address,
    /// Hash of the new WASM bytecode already uploaded to the network.
    pub new_wasm_hash: BytesN<32>,
    /// Ledger sequence at which the proposal was created.
    pub created_at: u32,
    /// Ledger sequence at which voting closes (created_at + snap_voting_period).
    /// Votes are accepted while ledger.sequence() <= voting_ends_at.
    /// `finalize` is allowed only after voting_ends_at.
    pub voting_ends_at: u32,
    /// Ledger sequence after which execution is permitted.
    /// Set to finalize_ledger + snap_timelock_delay when finalize() is called.
    /// Zero until the proposal is finalized.
    pub executable_at: u32,
    /// Cumulative YES votes.
    pub yes_votes: u32,
    /// Cumulative NO votes.
    pub no_votes: u32,
    /// Current lifecycle status.
    pub status: ProposalStatus,
    /// Address that created the proposal.
    pub proposer: Address,
    /// Short human-readable title (min 1 char, max 128 bytes).
    pub title: soroban_sdk::String,
    /// Human-readable description (min 1 char, max 256 bytes).
    pub description: soroban_sdk::String,
    /// SHA-256 hash of off-chain proposal metadata (title, changelog URI,
    /// compatibility report hash, etc.). All zeros if no off-chain metadata.
    pub metadata_hash: BytesN<32>,
    // --- Snapshotted governance rules (set at creation, never changed) ---
    /// Snapshot of Config.voting_period at creation time.
    pub snap_voting_period: u32,
    /// Snapshot of Config.timelock_delay at creation time.
    pub snap_timelock_delay: u32,
    /// Snapshot of Config.quorum at creation time.
    pub snap_quorum: u32,
    /// Snapshot of Config.approval_threshold_pct at creation time.
    pub snap_threshold_pct: u32,
}

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------
//
// Naming convention
// -----------------
// Error variants follow one of three patterns:
//
//   1. State errors — the proposal is in the wrong lifecycle state for the
//      requested operation. Named after the state check that failed:
//        VotingClosed     (code 4)  — proposal status is not Active
//        NotQueued        (code 6)  — proposal status is not Queued
//        ProposalFinalized(code 13) — proposal is in a terminal state
//
//   2. Timing errors — the proposal IS in the right state but the ledger
//      sequence is outside the allowed window. Named after the time constraint
//      that was violated:
//        VotingPeriodEnded (code 16) — cast_vote called after voting_ends_at
//        VotingStillActive (code 17) — finalize called before voting_ends_at
//        TimelockNotExpired(code 7)  — execute called before executable_at
//
//      VotingClosed and VotingPeriodEnded appear similar but test different
//      conditions. VotingClosed means the proposal left Active status (it was
//      finalized, cancelled, or defeated). VotingPeriodEnded means the proposal
//      is still Active but the time window for votes has passed. Both are
//      checked inside cast_vote; the state check runs first.
//
//   3. Input/config errors — a parameter value was invalid. Named with
//      the prefix Not, Already, Empty, TooLong, Invalid, or Cannot:
//        AlreadyInitialized, AlreadyVoted, NotInitialized, NotDelegating,
//        EmptyTitle, EmptyDescription, TitleTooLong, DescriptionTooLong,
//        InvalidThreshold, InvalidTimelockDelay, InvalidQuorum,
//        InvalidVotingPeriod, Overflow, Unauthorized, ProposalNotFound,
//        ProposalDefeated, HasDelegated, CannotDelegateToSelf,
//        ProposalRateLimitExceeded.

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    /// Contract has already been initialised.
    AlreadyInitialized = 1,
    /// Caller is not the admin.
    Unauthorized = 2,
    /// The requested proposal does not exist.
    ProposalNotFound = 3,
    /// Proposal is not in the Active state; voting is closed.
    /// Distinct from `VotingPeriodEnded`: this checks proposal *status*,
    /// not the ledger time window.
    VotingClosed = 4,
    /// This address has already voted on the proposal.
    AlreadyVoted = 5,
    /// Proposal is not in the Queued state.
    NotQueued = 6,
    /// The timelock period has not yet elapsed.
    TimelockNotExpired = 7,
    /// Reserved error code — never returned by any contract function.
    ///
    /// When a proposal fails finalization (quorum not met or threshold not
    /// reached), `finalize()` returns `Ok(ProposalStatus::Defeated)` as a
    /// success value rather than this error.
    ///
    /// This variant is kept to hold error code 8 in the on-chain ABI.
    /// Removing it would renumber all subsequent codes (9–25 → 8–24),
    /// breaking any off-chain client that checks error codes by integer value.
    ProposalDefeated = 8,
    /// Provided description exceeds the 256-byte limit.
    DescriptionTooLong = 9,
    /// approval_threshold_pct must be between 1 and 100.
    InvalidThreshold = 10,
    /// timelock_delay must be at least 1 ledger.
    InvalidTimelockDelay = 11,
    /// quorum must be at least 1.
    InvalidQuorum = 12,
    /// Proposal is already Executed, Cancelled, or Defeated; cannot change state.
    ProposalFinalized = 13,
    /// Contract has not been initialised; call initialize() first.
    NotInitialized = 14,
    /// Arithmetic overflow in ledger or vote calculation.
    Overflow = 15,
    /// The voting window for this proposal has closed: `ledger.sequence() > voting_ends_at`.
    /// The proposal is still Active but the time for casting votes has passed.
    /// Distinct from `VotingClosed`: this checks the ledger *time window*,
    /// not proposal status.
    VotingPeriodEnded = 16,
    /// The voting period has not ended yet: `ledger.sequence() <= voting_ends_at`.
    /// finalize() may only be called after the voting window closes.
    VotingStillActive = 17,
    /// Description must not be empty.
    EmptyDescription = 18,
    /// voting_period must be at least 1 ledger.
    InvalidVotingPeriod = 19,
    /// Title must not be empty.
    EmptyTitle = 20,
    /// Provided title exceeds the 128-byte limit.
    TitleTooLong = 21,
    /// Address has already delegated their vote and cannot vote directly.
    HasDelegated = 22,
    /// Cannot delegate to yourself.
    CannotDelegateToSelf = 23,
    /// Address has not delegated; nothing to revoke.
    NotDelegating = 24,
    /// Proposer has submitted a proposal too recently; must wait proposal_min_interval ledgers.
    ProposalRateLimitExceeded = 25,
}
