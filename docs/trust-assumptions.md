# Trust Assumptions: One-Address-One-Vote Model

This document states the trust assumptions that underlie the voting model used
by `soroban-upgrade-manager`, the attack scenarios those assumptions enable, the
mitigations available to deployers, and the situations where this model is and
is not appropriate.

---

## What "one-address-one-vote" means in practice

The contract counts each Stellar address as one vote. The only identity
verification is that the caller must sign the `vote` transaction (enforced by
`voter.require_auth()` in `cast_vote`). There is no stake, no token balance, no
lock-up period, and no identity oracle.

**Code behaviour:**

- `cast_vote` in `governance.rs` stores a `DataKey::Vote(proposal_id, voter)`
  entry. The same address cannot vote twice on the same proposal
  (`AlreadyVoted`, code 5).
- The quorum check (`snap_quorum`) counts YES + NO votes. The threshold check
  (`snap_threshold_pct`) counts YES votes as a percentage of total votes.
- Nothing in the contract checks who the voter is beyond the cryptographic
  signature on the transaction.

**Key assumption:** Each address represents one unique entity. That assumption
is false by design on Stellar — anyone can derive unlimited key pairs and fund
them for a small fee.

---

## Attack scenarios

### Scenario 1: Vote manipulation

An attacker wants to push through a malicious upgrade proposal (or block a
legitimate one).

1. The attacker creates N Stellar addresses. The only cost per address is the
   minimum account reserve (currently 1 XLM on mainnet) plus a small
   transaction fee.
2. The attacker funds each address (from a single source, through a mixer, or
   by using separately purchased accounts).
3. The attacker calls `vote(proposal_id, approve=true)` from each address.
4. With N votes, the attacker can single-handedly satisfy `quorum` and
   `approval_threshold_pct`, regardless of what legitimate voters want.

**Example:** If `quorum = 10` and `approval_threshold_pct = 51`, the attacker
needs 10 addresses. At 1 XLM per address that is 10 XLM — a negligible
barrier.

### Scenario 2: Proposal flooding

The rate limit (`proposal_min_interval`) applies per address. An attacker who
controls many addresses can submit one proposal per address per interval,
flooding the queue and burying legitimate proposals.

### Scenario 3: Quorum griefing

If `quorum` is set low (e.g. 1 or 2), a single attacker address can vote NO on
every proposal, preventing legitimate proposals from passing the threshold even
when the broader community votes YES — because reaching quorum with one NO vote
already counts against the threshold calculation.

---

## Mitigations available to deployers

None of these mitigations are enforced by the contract. They are off-chain or
configuration choices the deployer must implement.

### 1. Restrict who can propose

Set governance processes that make becoming a recognized proposer expensive or
socially costly. For example:

- Maintain an off-chain allowlist of proposers and require a multisig admin to
  cancel any proposal not on the list.
- Set `proposal_min_interval` to a large value (e.g. 17 280 ledgers ≈ 24 h per
  address) to slow the rate of spam.

### 2. Use an external identity system

Couple voting power to an on-chain identity or token balance before recording
votes. This requires replacing the voting logic or wrapping the contract. Options
on Stellar include:

- Token-weighted voting: replace one-address-one-vote with a balance snapshot.
- Verifiable-credential systems: require a credential from a trusted issuer
  before an address can vote.

The "Possible Future Work" section of `README.md` describes this direction.

### 3. Require a multisig or DAO as admin

The admin can cancel any Active or Queued proposal. If the admin key is held by
a multisig or DAO, cancelling a sybil-driven proposal requires consensus among
multiple independent parties, raising the cost of collusion.

```
# Transfer admin to a 2-of-3 multisig address:
stellar contract invoke --id <CONTRACT_ID> --source current_admin --network testnet \
  -- transfer_admin --new_admin <MULTISIG_ADDRESS>
```

### 4. Set quorum conservatively

A higher `quorum` raises the absolute number of YES+NO votes required to pass a
proposal. If the legitimate voter set is small and well-known, set `quorum` to
the size of that set so a single attacker must outnumber all legitimate voters,
not just reach an absolute floor.

**Trade-off:** A high `quorum` can deadlock governance if the voter set is not
reliably available.

---

## When this model is appropriate

| Situation | Appropriate? | Reason |
|-----------|-------------|--------|
| Small trusted group (3–10 known addresses) | ✅ Yes | The legitimate voters are known. An attacker must compromise or outnumber the entire group. |
| Internal team governance for a protocol not yet live | ✅ Yes | The stakes are low and the voter identities are controlled. |
| Testnet or staging environment | ✅ Yes | No real value is at risk. |
| Proof-of-concept or demo deployment | ✅ Yes | The purpose is to demonstrate mechanics, not secure real assets. |
| Public DAO with anonymous or pseudonymous voters | ❌ No | The voter set is open and accounts are cheap. Sybil attacks are economically viable. |
| High-value contract (DeFi protocol, treasury) | ❌ No | The incentive to attack scales with the value at stake, while the cost of creating addresses does not. |
| Contract where upgrade approval is a meaningful security guarantee | ❌ No | The guarantee holds only if the voter set is sybil-resistant. |

---

## Relationship to other documented limitations

This document focuses on the voting model. Other trust assumptions are
documented separately:

- **Powerful admin key:** See `README.md` — "Powerful admin key" and
  `docs/admin-compromise-runbook.md`.
- **Target must authenticate the manager:** See `README.md` — "Target must
  authenticate the manager" and `docs/writing-target-contracts.md`.
- **No WASM compatibility check:** See `README.md` — "No WASM compatibility
  check" and `docs/wasm-compatibility.md`.
- **Full threat model:** See `docs/threat-model.md` — Adversary 2 (Sybil
  attacker) for the code-level analysis.

---

## See also

- [README.md — Security Model & Limitations](../README.md#-security-model--limitations)
- [docs/threat-model.md](threat-model.md) — Adversary 2: Sybil attacker
- [docs/limitations.md](limitations.md)
- [contracts/upgrade-manager/src/governance.rs](../contracts/upgrade-manager/src/governance.rs) — `cast_vote`, `has_voted`, `record_vote`
