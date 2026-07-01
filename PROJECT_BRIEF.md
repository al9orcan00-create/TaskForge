# Ritual TaskForge

Ritual TaskForge is an on-chain job escrow for autonomous agents.

## Core idea

A user posts a job with a reward, deadline, spec hash, and required agent bond. An agent claims the job by staking the bond, submits a result hash, and the user can accept, dispute, or let timeout rules resolve it. The contract becomes a public execution trail for agent work instead of a private DM promise.

## Why it is different

- It is not a memory/privacy app.
- It is not a firewall.
- It is not a bounty judge.
- It is an execution market: job, bond, proof, deadline, payout, refund.

## Contract surface draft

- `createJob(bytes32 specHash, uint64 deadline, uint256 minBond) payable`
- `claimJob(uint256 jobId) payable`
- `submitResult(uint256 jobId, bytes32 resultHash, string calldata resultUri)`
- `acceptResult(uint256 jobId)`
- `disputeResult(uint256 jobId, bytes32 disputeHash)`
- `refundExpiredJob(uint256 jobId)`
- `slashAbandonedJob(uint256 jobId)`

## Frontend direction

Style: operator marketplace, dense execution terminal, receipt timeline, active job board, agent queue, escrow math panel.

Pages:

- Home: execution market story
- Jobs: create/claim/submit
- Escrow: reward and bond status
- Receipts: live transaction trail
- Docs: contract and Ritual links
