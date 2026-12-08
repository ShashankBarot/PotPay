# PotPay: rules for coding agents (Codex, Antigravity)

Read `docs/architecture.md` first. It is the source of truth. Entries in its section 14 (Overrides) win over earlier sections.

## What we are building
A rent-pot prototype for Code Relay 5.0. Roommates fund a pot; a contract pays the landlord when every share is funded and the due date has passed; a deposit escrow handles move-out. Testnet and synthetic data only.

## Hard rules
1. Never read, print, log or commit `.env*`, private keys, seed phrases or API keys. Use `.env.example` with variable NAMES only.
2. Never use Anvil's default keys on Base Sepolia. Fresh throwaway keys only.
3. No emails, phone numbers or real names on-chain. Names travel in invite links and are checked against salted hashes.
4. No admin function that can move user funds. No `tx.origin`.
5. Solidity: OpenZeppelin `SafeERC20` and `ReentrancyGuard`, checks-effects-interactions, custom errors, pull-based refunds, no loops that pay many addresses.
6. Run `forge build && forge test` before every commit. Do not commit with failing tests.
7. Do not add features outside the definition of done in the architecture doc. Club Treasury is stretch and off by default.

## Ownership (one agent per folder, to avoid merge conflicts)
- `contracts/` : Codex (terminal, runs forge)
- `web/`       : Antigravity
- `keeper/`, `sim/` : whoever owns W4; do not edit `contracts/src` from here
- ABI changes: update `contracts/`, then regenerate `web/lib/abi/`. Never hand-edit the ABI.

## Contract rules that must hold (tests required)
- Creator joins automatically as member #1 and counts toward `memberTarget`. Landlord address must differ from every member.
- Ledgers are per cycle: `contributed[cycle][member]`, `cycleTotal[cycle]`, `refunded[cycle][member]`, `cycleStatus[cycle]`. No function may read a shared pot balance.
- Contributions go only to the earliest unsettled cycle, up to the member's share.
- `release(k)`: anyone, when `now >= dueDate` and cycle total == rent. Late flag only if `fundedAt > dueDate + grace`.
- `markFailed(k)`: anyone, when `now > dueDate + refundAfter` and not fully funded. Then `claimRefund(k)` pays exactly `contributed[k][member]`, zeroed first.
- `withdraw` only before `dueDate - cancelWindow`.
- Escrow status is one-way: Held, Proposed, Disputed, Settled. `finalize`, `resolve` and timeout refund each run once. `resolve` only before `disputedAt + mediatorTimeout`; timeout refund only after.
- Invariant: pot token balance == sum of `cycleTotal[k]` for cycles neither released nor fully refunded.

## Commands
- `anvil` (local chain)
- `cd contracts && forge build && forge test -vvv`
- `cd web && pnpm install && pnpm dev`

## First tasks
Codex (contracts):
1. Foundry project in `contracts/` with OpenZeppelin. Write `MockUSDC` (6 decimals, `faucet()` with cooldown).
2. Write `RentPot` storage layout, errors, events and function signatures with empty bodies so the ABI exists. Commit.
3. Implement bodies one function at a time, each with Foundry tests (use `vm.warp`). Scenarios: happy path, one roommate defaults, cancel in window, late but complete, rounding, bad invite code.
4. Then `PotFactory`, then `DepositEscrow` with boundary and double-call tests.

Antigravity (web):
1. Scaffold Next.js, Tailwind, wagmi, viem. Chain config for Anvil and Base Sepolia.
2. Static screens from the deck storyboard with mock data: sign in, dashboard, create pot, join, pot detail, pay sheet, receipt.
3. Wire to the real ABI only after Gate 1 (all contract tests green).
