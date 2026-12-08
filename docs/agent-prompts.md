# First prompts (paste one per tool)

## Codex (run in repo root, folder: contracts/)
Read AGENTS.md and docs/architecture.md fully (sections 3 and 8 especially). You own only `contracts/`.
Do ONLY first tasks 1 and 2 from AGENTS.md:
1. Create a Foundry project in `contracts/` with OpenZeppelin installed. Write `MockUSDC` (6 decimals, `faucet()` with per-address cooldown).
2. Write `RentPot` with the full storage layout (per-cycle ledgers), custom errors, events from section 3.5, and every function signature from section 3.4 with EMPTY bodies, plus `PotFactory` and `DepositEscrow` skeletons. `forge build` must pass.
Then run `forge build && forge test`, commit on branch `contracts/codex`, and stop. Do not implement bodies yet. Never read or print `.env*`. Report any ambiguity in the spec instead of guessing.

## Codex, second prompt (after the skeleton is merged and ABI synced)
Implement one function at a time with Foundry tests using vm.warp, in this order: join, claimLandlord, contribute, withdraw, release, markFailed, claimRefund. Test every timer boundary one second before and one second after. Follow AGENTS.md contract rules exactly. Then scenarios S1 to S9 and the invariant test. Commit after each function with green tests.

## Antigravity (folder: web/)
Read AGENTS.md and docs/architecture.md (sections 2, 4 and 6). You own only `web/`.
Do ONLY first tasks 1 and 2: scaffold Next.js + Tailwind + wagmi + viem with chain config for Anvil and Base Sepolia, then build static mobile-first screens with MOCK data: sign in, dashboard, create pot (3 steps), join, pot detail, pay sheet, receipt. Show amounts in rupees using one constant (80 INR per USDC) and "Network fee 0". Define a `useAuth()` hook returning { user, address, signIn, signOut, sendTx } backed by a mock for now. Do not import contract ABIs yet. Do not edit anything outside `web/`. Never read or print `.env*`. Commit on branch `web/antigravity`.

## Claude (review prompt, per pull request)
Review this PR against AGENTS.md and docs/architecture.md. List rule violations, missing tests for any "Contract rules that must hold" item, committed secrets, and scope creep. Do not rewrite the code.
