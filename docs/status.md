# PotPay Project Status (Done vs. Remaining)

> Snapshot of repository status against [`docs/architecture.md`](./architecture.md) and [`AGENTS.md`](../AGENTS.md).

---

## 1. High-Level Gate Summary

| Gate | Target (from `docs/architecture.md`) | Status | Notes |
| --- | --- | --- | --- |
| **Gate 0** | Setup, spec freeze, `forge build` & `pnpm dev` | **Done** | Foundry, Next.js web app, `keeper/`, and `sim/` run locally. |
| **Gate 1** | Contracts (`MockUSDC`, `PotFactory`, `RentPot`, `DepositEscrow`) & Foundry S1–S9 + invariants | **Done** | **119/119** Foundry tests pass across 10 test suites. |
| **Gate 2** | Mode A Anvil simulation (`sim/`), `keeper/`, and Base Sepolia deploy | **Partial** | `sim/` (**9/9** S1–S9) and `keeper/index.ts` verified on Anvil. **Base Sepolia deployment remaining.** |
| **Gate 3** | Web core wired to real ABIs with Tier 3 Anvil personas | **Done** | All core routes, INR display, plain-language errors, and `DemoPanel` persona/time-warp wired. |
| **Gate 4** | Tier 1 (Privy + ERC-4337 paymaster) or Tier 2 (sponsor-funded embedded key) on Base Sepolia | **Remaining** | `AuthProvider.tsx` implements Tier 3 (Anvil JSON-RPC accounts 1–6) only. |
| **Gate 5** | Deposit page, receipts + PDF export, DemoPanel controls, Base Sepolia full storyboard | **Partial** | Deposit flow (`/pots/[id]/deposit`) and receipts (`/receipts/[id]` + PDF print) are built. **DemoPanel keeper/reset controls & Base Sepolia run remaining.** |
| **Gate 6** | Hosted web app, `docs/demo-script.md`, backup video, final secret scan | **Remaining** | `README.md`, `docs/qa-notes.md`, and CI workflow exist. **Hosting, `demo-script.md`, and backup video remaining.** |

---

## 2. What Is Done

### Smart Contracts (`contracts/`)
- **`contracts/src/MockUSDC.sol`**: 6-decimal ERC-20 test token with `faucet()` (1,000 mUSDC per call, 1-hour per-address cooldown).
- **`contracts/src/PotFactory.sol`**: Deploys `RentPot` + `DepositEscrow`, enforces `allowedToken`, emits `PotCreated`, exposes `allPots()`, `potsOf()`, `escrowOf()`, `potCount()`, `potAt()`.
- **`contracts/src/RentPot.sol`**: Full Draft → Active → Completed pot state machine, sequential cycle cursor (`Open` → `Released` / `Failed`), canonical `shareOf()` with creator remainder, `withdraw()` within cancel window, `release()` with `late` flag after grace, `markFailed()` + pull-based `claimRefund()`, `nextActionFor()` UI hint, custom errors, and event receipts (`RentReleased`).
- **`contracts/src/DepositEscrow.sol`**: One-way `Held` → `Proposed` → `Disputed` → `Settled` move-out escrow with explicit timer boundaries, `claimFullRefund()`, `dispute()`, `finalize()`, `resolve()`, `claimTimeoutRefund()`, and pull-based `claimRefund()`.
- **`contracts/script/Deploy.s.sol`**: Deploys `MockUSDC` and `PotFactory` using `DEPLOYER_PRIVATE_KEY` and writes `deployments.json`.
- **Tests (`contracts/test/`)**: `PotFactory.t.sol`, `RentPot.t.sol`, `DepositEscrow.t.sol`, `Scenarios.t.sol` (S1–S9), and `Invariants.t.sol` (256 runs / 128,000 calls).

### Web Frontend (`web/`)
- **Screens (`web/app/`)**:
  - `/` & `/signin`: Email sign-in view (`SignInView`)
  - `/dashboard`: Pots overview, status chips, faucet button, next-action CTA
  - `/pots/new`: 3-step pot creator with Demo timers (`120s` period) vs. Standard timers (`30d` period) and Roommate + Landlord invite link generation
  - `/join`: Invite link flow verifying `joinCode` / `landlordCode` and salted `landlordNameHash`
  - `/pots/[id]`: Cycle progress in ₹ (`₹80/USDC` demo rate), per-roommate status, countdowns, withdraw, manual `Trigger release`, `Mark failed`, and `Claim refund`
  - `/pots/[id]/pay`: Approve + contribute flow with `"Network fee ₹0"` display
  - `/pots/[id]/deposit`: Deposit payment, landlord deduction proposal, tenant dispute, mediator resolve, timeout/full refund, and pull refund claim
  - `/landlord`: Landlord incoming rent summary, history, and deposit controls
  - `/receipts/[id]`: On-chain `RentReleased` receipt viewer, explorer link, and `Export PDF` (`window.print()`)
- **Chain & Auth Layer (`web/lib/`)**:
  - Generated ABIs in `web/lib/abi/` (`scripts/sync-abi.sh`)
  - `chains.ts`, `deployments.ts`, `deployments.json` (Anvil `31337` addresses pre-populated)
  - `errors.ts` (custom error selector decoding to plain language)
  - `rate.ts` (6-decimal integer split math & INR formatting)
  - `chainTime.ts` & `components/DemoPanel.tsx` (Anvil accounts 1–6 persona switcher + `evm_increaseTime` / `evm_mine` time-warp buttons)

### Keeper (`keeper/`)
- **`keeper/index.ts` & `keeper/package.json`**:
  - Scans `PotFactory.allPots()` every 5s (or `--once` for single-tick runs).
  - Automatically simulates and sends `release(cycle)` when `now >= dueDate` and fully funded, or `markFailed(cycle)` when `now > dueDate + refundAfter` and underfunded.
  - Supports unlocked Anvil account `#0` locally (or `KEEPER_PRIVATE_KEY` from `.env` for Anvil/Base Sepolia).

### Simulation Harness (`sim/`)
- **`sim/run.ts`, `sim/lib/harness.ts`, `sim/scenarios/s1.ts`–`s9.ts`**:
  - Runs Mode A (30-day period) tests S1–S9 against Anvil using `anvil_increaseTime` + `evm_mine` and `evm_snapshot` / `evm_revert` isolation.
  - Outputs a summary report to [`sim/report.md`](../sim/report.md).

### CI & Docs
- **`.github/workflows/ci.yml`**: Foundry build & test job, private-key/env secret scan, and Next.js web build.
- **`docs/architecture.md`**, **`docs/qa-notes.md`**, **`README.md`**, **`contracts/README.md`**, **`.env.example`**.

---

## 3. Verified Checks

- `forge test` (in `contracts/`): **119 passed, 0 failed, 0 skipped** across 10 test suites (including `Invariants.t.sol` 256 runs / 128,000 calls).
- `node --test lib/__tests__/rate.test.ts` (in `web/`): **6 passed, 0 failed**.
- `tsc --noEmit` (in `web/`): **Passed** (exit code 0).
- `node run.ts` (in `sim/`, against Anvil): **9/9 scenarios (S1–S9) passed** in 11,245 ms; wrote `sim/report.md`.
- `keeper/index.ts` (against Anvil): Verified `release(0)` on funded due cycle and `markFailed(1)` on underfunded expired cycle.
- Secret scan on `keeper/` and `sim/`: **Clean** (no committed `.env*` or 64-hex private key literals).

---

## 4. What Is Remaining

1. **Base Sepolia Deployment & Config**:
   - Deploy `MockUSDC` and `PotFactory` to Base Sepolia using a fresh throwaway `DEPLOYER_PRIVATE_KEY` (never an Anvil default key).
   - Record real Base Sepolia addresses and `deploymentBlock` under `"84532"` in `web/lib/deployments.json` (currently placeholder addresses `0x2000...0001` / `0x2000...0002`).
   - Run `keeper/index.ts` with `NEXT_PUBLIC_CHAIN=base-sepolia` and a funded throwaway `KEEPER_PRIVATE_KEY`.
2. **Gasless / Email Auth (Tier 1 or Tier 2)**:
   - Currently `web/lib/auth/AuthProvider.tsx` only supports Tier 3 (Anvil JSON-RPC personas).
   - Implement **Tier 1** (Privy email login + ERC-4337 smart account + Pimlico/Alchemy paymaster) or fall back to **Tier 2** (embedded key + sponsor wallet ETH top-up) for Base Sepolia, keeping the `useAuth()` interface unchanged.
3. **DemoPanel Extras**:
   - Add the optional keeper on/off toggle and local demo reset control to `web/components/DemoPanel.tsx` (if desired for live judging).
4. **Phase 6 Submission & Packaging**:
   - Write `docs/demo-script.md` with exact clicks, persona order, and timings.
   - Deploy `web/` to a public host (Vercel/Netlify/etc.) configured for Base Sepolia.
   - Record a 2–3 minute backup demo video of the full flow.
   - Re-run the secret scan and attach repo URL, prototype URL, and video link to the deck.
5. **Stretch Goal (Optional / Cut if Behind Schedule)**:
   - `ClubTreasury` contract + UI (marked stretch in `docs/architecture.md` and off by default; keep out of scope unless all gates above are complete).
