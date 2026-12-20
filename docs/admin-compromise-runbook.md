# Admin Key Compromise Runbook

This runbook describes how to respond if the `soroban-upgrade-manager` admin
key is compromised. It covers what an attacker can and cannot do, the immediate
response steps, the recovery path, and how to prevent future compromise.

---

## Background

The admin key controls three functions:

| Function | What it does |
|----------|-------------|
| `cancel` | Cancel any `Active` or `Queued` proposal |
| `update_config` | Change `voting_period`, `timelock_delay`, `quorum`, `approval_threshold_pct`, `proposal_min_interval` |
| `transfer_admin` | Assign the admin role to a new address |

All three require `require_admin`, which calls `caller.require_auth()` and
verifies `caller == stored_admin`. Without the admin key, none of these
functions succeed.

---

## What an attacker CAN do with a compromised admin key

1. **Cancel any Active or Queued proposal.** This includes proposals that have
   already passed the vote and are sitting in the `Queued` state waiting for
   the timelock to expire. The attacker can block an approved upgrade
   indefinitely by cancelling proposals as fast as they are submitted.

2. **Change governance parameters.** The attacker can call `update_config` to:
   - Set `quorum` to a very high value, making it impossible for legitimate
     voters to pass a proposal.
   - Set `approval_threshold_pct` to 100, requiring unanimous agreement.
   - Shorten `voting_period` or `timelock_delay` to near-zero, leaving almost
     no time for review.
   - Set `proposal_min_interval` to a large value, rate-limiting legitimate
     proposers.

3. **Transfer admin to an attacker-controlled address.** Once transferred, the
   original key cannot reclaim the role.

---

## What an attacker CANNOT do with a compromised admin key

1. **Execute an upgrade without a passing vote.** `execute` in `lib.rs`
   checks `assert_timelock_passed`, which requires the proposal to be in
   `Queued` status. A `Queued` proposal requires a successful `finalize` call,
   which in turn requires that `quorum` and `approval_threshold_pct` were met
   during the voting period. The admin role confers no special power over
   `execute`.

2. **Vote on behalf of others.** `cast_vote` requires the voter's own
   `require_auth()` signature, not the admin's.

3. **Propose on behalf of others.** `propose_upgrade` requires the proposer's
   own `require_auth()`.

4. **Undo a completed upgrade.** `cancel` returns `ProposalFinalized` (code 13)
   for proposals that are already `Executed`, `Cancelled`, or `Defeated`. An
   already-executed WASM replacement cannot be reversed through the manager.

**Key insight:** A compromised admin can delay or block upgrades, but it cannot
execute a malicious upgrade unilaterally. The governance vote is the gating
mechanism, and the admin does not control it.

---

## Immediate actions

Work through these steps in order. Speed matters because the attacker may be
monitoring the contract and will try to transfer the admin role before you can
act.

### Step 1: Assess whether the admin key is still usable

Determine whether you still hold the private key or whether it has been
transferred away.

```bash
# Check the current admin address
stellar contract invoke \
  --id <CONTRACT_ID> \
  --network testnet \
  -- get_admin
```

If the returned address is still yours, proceed to Step 2. If it has already
been transferred to an unknown address, skip to "Recovery: deploy a new
manager" below.

### Step 2: Transfer admin to a new, clean address

Generate a new key pair that has never been exposed, fund it, and immediately
transfer the admin role.

```bash
# Generate a new key pair
stellar keys generate new_admin --network testnet

# Fund the new address (testnet only; use a funded account on mainnet)
stellar keys fund new_admin --network testnet

# Transfer admin from the compromised key to the new one
stellar contract invoke \
  --id <CONTRACT_ID> \
  --source <COMPROMISED_KEY_NAME> \
  --network testnet \
  -- transfer_admin \
  --new_admin $(stellar keys address new_admin)
```

Verify the transfer succeeded:

```bash
stellar contract invoke \
  --id <CONTRACT_ID> \
  --network testnet \
  -- get_admin
```

### Step 3: Cancel any malicious or suspect proposals

If the attacker submitted proposals before you reclaimed admin, cancel them.

```bash
# Cancel a specific proposal by ID
stellar contract invoke \
  --id <CONTRACT_ID> \
  --source new_admin \
  --network testnet \
  -- cancel \
  --proposal_id <ID>
```

### Step 4: Restore governance parameters if they were changed

If the attacker changed config, restore it to your intended values.

```bash
stellar contract invoke \
  --id <CONTRACT_ID> \
  --source new_admin \
  --network testnet \
  -- update_config \
  --voting_period 17280 \
  --timelock_delay 17280 \
  --quorum <YOUR_QUORUM> \
  --approval_threshold_pct 51 \
  --proposal_min_interval 720
```

### Step 5: Revoke and rotate the compromised key

The compromised key should be treated as permanently tainted. Remove it from all
systems, revoke any funding transactions, and ensure it no longer holds funds or
access to any other service.

---

## Recovery: deploy a new manager

If the admin role was transferred to an attacker-controlled address before you
could act, the existing manager contract is no longer recoverable. You must
deploy a fresh one.

### Step 1: Deploy a new upgrade-manager contract

```bash
stellar contract deploy \
  --wasm target/wasm32v1-none/release/soroban_upgrade_manager.wasm \
  --source alice \
  --network testnet
```

This returns a new `CONTRACT_ID`. Note it.

### Step 2: Initialize the new manager

Use a multisig-controlled address as admin (see Prevention below).

```bash
stellar contract invoke \
  --id <NEW_CONTRACT_ID> \
  --source alice \
  --network testnet \
  -- initialize \
  --admin <MULTISIG_ADDRESS> \
  --voting_period 17280 \
  --timelock_delay 17280 \
  --quorum <YOUR_QUORUM> \
  --approval_threshold_pct 51 \
  --proposal_min_interval 720
```

### Step 3: Update target contracts to point to the new manager

The `example-target` and any other contracts that authenticate the manager must
be updated. For each target, propose a governance upgrade (through the **old**
manager if it is still accessible, or through any other mechanism available)
that redeploys the target with the new manager address in its constructor.

If the old manager is inaccessible and there is no other upgrade path, the
target contracts may need to be redeployed from scratch with the new manager
address.

### Step 4: Re-propose any in-flight upgrades

Any proposals that were cancelled by the attacker or are now stranded on the
old manager must be re-submitted on the new manager.

---

## Prevention

### Use a multisig for the admin role

A single-key admin is a single point of failure. Transfer the admin role to a
multisig address so that any admin action requires agreement from multiple
independent parties.

```bash
# After setting up a multisig account (e.g. through a Stellar multisig wallet):
stellar contract invoke \
  --id <CONTRACT_ID> \
  --source current_admin \
  --network testnet \
  -- transfer_admin \
  --new_admin <MULTISIG_ADDRESS>
```

### Monitor for unauthorized cancellations

The contract emits a `proposal_cancelled` event whenever `cancel` is called.
Set up an event monitor or use Stellar Horizon to watch for unexpected
cancellations on your contract ID.

```bash
# Horizon events endpoint (replace with your contract ID and horizon URL):
# GET https://horizon-testnet.stellar.org/contract_events?contract_id=<CONTRACT_ID>&type=contract
```

Unexpected cancellation events are an early signal of a compromised admin.

### Store admin keys in hardware or an HSM

Never store the admin private key in plain text in a CI/CD environment, an
`.env` file, or a shared secret store with broad access. Use a hardware security
module (HSM), a hardware wallet, or an equivalent secure key management system.

### Test the runbook before you need it

Deploy a test instance of the manager on testnet, simulate a compromise, and
walk through these steps. Knowing the procedure in advance is what makes it
executable under pressure.

---

## See also

- [README.md — Security Model & Limitations](../README.md#-security-model--limitations) — "Powerful admin key"
- [docs/threat-model.md](threat-model.md) — Adversary 3: Compromised admin key
- [docs/trust-assumptions.md](trust-assumptions.md) — Voting model and sybil resistance
- [contracts/upgrade-manager/src/lib.rs](../contracts/upgrade-manager/src/lib.rs) — `cancel`, `update_config`, `transfer_admin`, `execute`
- [contracts/upgrade-manager/src/governance.rs](../contracts/upgrade-manager/src/governance.rs) — `require_admin`, `cancel_proposal`
