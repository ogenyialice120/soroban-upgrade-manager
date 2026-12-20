/**
 * TypeScript bindings for the Soroban Upgrade Manager contract.
 *
 * Generated pattern mirrors `stellar contract bindings typescript`.
 * Regenerate after contract changes by running:
 *   stellar contract bindings typescript \
 *     --wasm <path/to/soroban_upgrade_manager.wasm> \
 *     --output client/typescript-bindings \
 *     --contract-id <CONTRACT_ID> \
 *     --network testnet
 */

import {
  Address,
  Contract,
  Keypair,
  nativeToScVal,
  Networks,
  rpc,
  scValToNative,
  TransactionBuilder,
  xdr,
} from "@stellar/stellar-sdk";

// ── Types ────────────────────────────────────────────────────────────────────

export interface Config {
  votingPeriod: number;
  timelockDelay: number;
  quorum: number;
  approvalThresholdPct: number;
}

export interface Proposal {
  id: number;
  proposer: string;
  target: string;
  newWasmHash: string;
  description: string;
  status: ProposalStatus;
  yesVotes: number;
  noVotes: number;
  createdAt: number;
  votingEndsAt: number;
  executableAt: number;
}

export type ProposalStatus =
  | "Active"
  | "Queued"
  | "Executed"
  | "Defeated"
  | "Cancelled";

// ── Client options ────────────────────────────────────────────────────────────

export interface UpgradeManagerOptions {
  /** Soroban RPC endpoint. Defaults to Stellar testnet. */
  rpcUrl?: string;
  /** Network passphrase. Defaults to testnet passphrase. */
  networkPassphrase?: string;
  /** The deployed upgrade manager contract ID. */
  contractId: string;
}

// ── Client ────────────────────────────────────────────────────────────────────

export class UpgradeManagerClient {
  private readonly server: rpc.Server;
  private readonly contract: Contract;
  private readonly networkPassphrase: string;

  constructor(opts: UpgradeManagerOptions) {
    this.networkPassphrase =
      opts.networkPassphrase ?? Networks.TESTNET;
    this.server = new rpc.Server(
      opts.rpcUrl ?? "https://soroban-testnet.stellar.org",
      { allowHttp: false }
    );
    this.contract = new Contract(opts.contractId);
  }

  // ── Helpers ──────────────────────────────────────────────────────────────

  /** Build, simulate, sign, and submit a transaction. Returns the result XDR. */
  private async invoke(
    keypair: Keypair,
    method: string,
    args: xdr.ScVal[]
  ): Promise<xdr.ScVal> {
    const account = await this.server.getAccount(keypair.publicKey());

    const tx = new TransactionBuilder(account, {
      fee: "100",
      networkPassphrase: this.networkPassphrase,
    })
      .addOperation(this.contract.call(method, ...args))
      .setTimeout(30)
      .build();

    const sim = await this.server.simulateTransaction(tx);
    if (rpc.Api.isSimulationError(sim)) {
      throw new Error(`Simulation error: ${sim.error}`);
    }

    const assembled = rpc.assembleTransaction(tx, sim).build();
    assembled.sign(keypair);

    const sendResult = await this.server.sendTransaction(assembled);
    if (sendResult.status === "ERROR") {
      throw new Error(`Send error: ${JSON.stringify(sendResult.errorResult)}`);
    }

    // Poll until the transaction is confirmed
    let getResult = await this.server.getTransaction(sendResult.hash);
    for (let i = 0; i < 20; i++) {
      if (getResult.status !== rpc.Api.GetTransactionStatus.NOT_FOUND) break;
      await new Promise((r) => setTimeout(r, 1500));
      getResult = await this.server.getTransaction(sendResult.hash);
    }

    if (getResult.status !== rpc.Api.GetTransactionStatus.SUCCESS) {
      throw new Error(`Transaction failed: ${getResult.status}`);
    }

    return getResult.returnValue ?? xdr.ScVal.scvVoid();
  }

  // ── Write methods ─────────────────────────────────────────────────────────

  /**
   * Initialize the upgrade manager.
   * Can only be called once. Admin must sign.
   */
  async initialize(
    keypair: Keypair,
    admin: string,
    votingPeriod: number,
    timelockDelay: number,
    quorum: number,
    approvalThresholdPct: number
  ): Promise<void> {
    await this.invoke(keypair, "initialize", [
      nativeToScVal(admin, { type: "address" }),
      nativeToScVal(votingPeriod, { type: "u32" }),
      nativeToScVal(timelockDelay, { type: "u32" }),
      nativeToScVal(quorum, { type: "u32" }),
      nativeToScVal(approvalThresholdPct, { type: "u32" }),
    ]);
  }

  /**
   * Propose a WASM upgrade.
   * Returns the new proposal ID.
   */
  async proposeUpgrade(
    keypair: Keypair,
    target: string,
    newWasmHash: string,
    description: string
  ): Promise<number> {
    const result = await this.invoke(keypair, "propose_upgrade", [
      nativeToScVal(keypair.publicKey(), { type: "address" }),
      nativeToScVal(target, { type: "address" }),
      // new_wasm_hash is a BytesN<32>; pass as hex-decoded bytes
      xdr.ScVal.scvBytes(Buffer.from(newWasmHash, "hex")),
      nativeToScVal(description, { type: "string" }),
    ]);
    return scValToNative(result) as number;
  }

  /**
   * Cast a YES or NO vote on a proposal.
   * Each address may vote exactly once.
   */
  async vote(
    keypair: Keypair,
    proposalId: number,
    approve: boolean
  ): Promise<void> {
    await this.invoke(keypair, "vote", [
      nativeToScVal(keypair.publicKey(), { type: "address" }),
      nativeToScVal(proposalId, { type: "u32" }),
      nativeToScVal(approve, { type: "bool" }),
    ]);
  }

  /**
   * Finalize voting after the voting period ends.
   * Returns the resulting proposal status.
   */
  async finalize(proposalId: number, keypair: Keypair): Promise<ProposalStatus> {
    const result = await this.invoke(keypair, "finalize", [
      nativeToScVal(proposalId, { type: "u32" }),
    ]);
    return scValToNative(result) as ProposalStatus;
  }

  /**
   * Execute the upgrade after the timelock expires.
   */
  async execute(proposalId: number, keypair: Keypair): Promise<void> {
    await this.invoke(keypair, "execute", [
      nativeToScVal(proposalId, { type: "u32" }),
    ]);
  }

  /**
   * Cancel an Active or Queued proposal. Admin only.
   */
  async cancel(
    keypair: Keypair,
    proposalId: number
  ): Promise<void> {
    await this.invoke(keypair, "cancel", [
      nativeToScVal(keypair.publicKey(), { type: "address" }),
      nativeToScVal(proposalId, { type: "u32" }),
    ]);
  }

  /**
   * Update governance configuration. Admin only.
   */
  async updateConfig(
    keypair: Keypair,
    config: Config
  ): Promise<void> {
    await this.invoke(keypair, "update_config", [
      nativeToScVal(keypair.publicKey(), { type: "address" }),
      nativeToScVal(
        {
          voting_period: config.votingPeriod,
          timelock_delay: config.timelockDelay,
          quorum: config.quorum,
          approval_threshold_pct: config.approvalThresholdPct,
        },
        { type: "map" }
      ),
    ]);
  }

  /**
   * Transfer admin role to a new address. Admin only.
   */
  async transferAdmin(
    keypair: Keypair,
    newAdmin: string
  ): Promise<void> {
    await this.invoke(keypair, "transfer_admin", [
      nativeToScVal(keypair.publicKey(), { type: "address" }),
      nativeToScVal(newAdmin, { type: "address" }),
    ]);
  }

  // ── Read methods (simulation only) ───────────────────────────────────────

  /** Fetch a proposal by ID. */
  async getProposal(proposalId: number): Promise<Proposal> {
    const account = await this.server.getAccount(
      "GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN" // fee-only source
    );
    const tx = new TransactionBuilder(account, {
      fee: "100",
      networkPassphrase: this.networkPassphrase,
    })
      .addOperation(
        this.contract.call(
          "get_proposal",
          nativeToScVal(proposalId, { type: "u32" })
        )
      )
      .setTimeout(30)
      .build();

    const sim = await this.server.simulateTransaction(tx);
    if (rpc.Api.isSimulationError(sim)) {
      throw new Error(`Simulation error: ${sim.error}`);
    }
    const result = (sim as rpc.Api.SimulateTransactionSuccessResponse).result;
    if (!result) throw new Error("No result from simulation");
    return this._parseProposal(result.retval);
  }

  /** Fetch the governance configuration. */
  async getConfig(): Promise<Config> {
    const account = await this.server.getAccount(
      "GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN"
    );
    const tx = new TransactionBuilder(account, {
      fee: "100",
      networkPassphrase: this.networkPassphrase,
    })
      .addOperation(this.contract.call("get_config"))
      .setTimeout(30)
      .build();

    const sim = await this.server.simulateTransaction(tx);
    if (rpc.Api.isSimulationError(sim)) {
      throw new Error(`Simulation error: ${sim.error}`);
    }
    const result = (sim as rpc.Api.SimulateTransactionSuccessResponse).result;
    if (!result) throw new Error("No result from simulation");
    const native = scValToNative(result.retval) as Record<string, number>;
    return {
      votingPeriod: native["voting_period"],
      timelockDelay: native["timelock_delay"],
      quorum: native["quorum"],
      approvalThresholdPct: native["approval_threshold_pct"],
    };
  }

  /** Fetch the current admin address. */
  async getAdmin(): Promise<string> {
    const account = await this.server.getAccount(
      "GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN"
    );
    const tx = new TransactionBuilder(account, {
      fee: "100",
      networkPassphrase: this.networkPassphrase,
    })
      .addOperation(this.contract.call("get_admin"))
      .setTimeout(30)
      .build();

    const sim = await this.server.simulateTransaction(tx);
    if (rpc.Api.isSimulationError(sim)) {
      throw new Error(`Simulation error: ${sim.error}`);
    }
    const result = (sim as rpc.Api.SimulateTransactionSuccessResponse).result;
    if (!result) throw new Error("No result from simulation");
    return scValToNative(result.retval) as string;
  }

  /**
   * Ledgers remaining until a Queued proposal can be executed.
   * Returns 0 if not Queued or already executable.
   */
  async timeUntilExecutable(proposalId: number): Promise<number> {
    const account = await this.server.getAccount(
      "GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN"
    );
    const tx = new TransactionBuilder(account, {
      fee: "100",
      networkPassphrase: this.networkPassphrase,
    })
      .addOperation(
        this.contract.call(
          "time_until_executable",
          nativeToScVal(proposalId, { type: "u32" })
        )
      )
      .setTimeout(30)
      .build();

    const sim = await this.server.simulateTransaction(tx);
    if (rpc.Api.isSimulationError(sim)) {
      throw new Error(`Simulation error: ${sim.error}`);
    }
    const result = (sim as rpc.Api.SimulateTransactionSuccessResponse).result;
    if (!result) throw new Error("No result from simulation");
    return scValToNative(result.retval) as number;
  }

  // ── Parsing helpers ───────────────────────────────────────────────────────

  private _parseProposal(val: xdr.ScVal): Proposal {
    const native = scValToNative(val) as Record<string, unknown>;
    return {
      id: native["id"] as number,
      proposer: (native["proposer"] as Address).toString(),
      target: (native["target"] as Address).toString(),
      newWasmHash: Buffer.from(native["new_wasm_hash"] as Uint8Array).toString("hex"),
      description: native["description"] as string,
      status: native["status"] as ProposalStatus,
      yesVotes: native["yes_votes"] as number,
      noVotes: native["no_votes"] as number,
      createdAt: native["created_at"] as number,
      votingEndsAt: native["voting_ends_at"] as number,
      executableAt: native["executable_at"] as number,
    };
  }
}
