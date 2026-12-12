# PotPay

Shared monthly rent-pot and move-out deposit escrow prototype for **Code Relay 5.0 (Track 04: Split, Recurring and Group Payments)**. Testnet and synthetic data only. See [`AGENTS.md`](AGENTS.md) and [`docs/architecture.md`](docs/architecture.md) for the full specification and frozen contract rules.

## How It Works

1. **Create a pot**: A creator deploys a `RentPot` and paired `DepositEscrow` through `PotFactory.createRentPot(RentParams)`, joining automatically as roommate #1.
2. **Invite roommates & landlord**: Invite links carry 32-byte secrets checked against on-chain `keccak256` hashes (`joinCodeHash`, `landlordCodeHash`). Landlord display names are salted and hashed off-chain (`landlordNameHash`), so no real names or emails live on-chain.
3. **Fund in rupees, settle in mUSDC**: All split math uses 6-decimal USDC integer base units (with any division remainder assigned to the creator so shares always sum to the exact rent). The UI displays amounts in ₹ using the constant demo rate (`80` INR per USDC) and `"Network fee ₹0"`.
4. **Release or pull-refund**: Once every share is funded and the cycle due date arrives, anyone can call `release(cycle)` to pay the landlord and emit a `RentReleased` receipt (flagged `late` only if funded strictly after `dueDate + grace`). Before `dueDate - cancelWindow`, roommates can `withdraw`; if a cycle misses `dueDate + refundAfter` underfunded, anyone calls `markFailed(cycle)` and contributors pull their own `claimRefund(cycle)`.
5. **Move-out deposit escrow**: After `leaseEnd = firstDue + cycles * period`, the landlord may propose a deduction (`proposeDeduction(amount, reasonHash)`) within `claimWindow` if all tenant deposits are complete. Tenants can `dispute()` inside `disputeWindow`, a mediator can `resolve()` before `mediatorTimeout`, or anyone can trigger full-refund settlement after expired windows. Tenants always pull their own refunds via `claimRefund()`.

## Repository Structure

```text
PotPay/
├── contracts/                 # Foundry project (Solidity 0.8.24 + OpenZeppelin)
│   ├── src/
│   │   ├── MockUSDC.sol       # 6-decimal ERC-20 test token with 1,000 mUSDC/hour faucet()
│   │   ├── PotFactory.sol     # Deploys RentPot + DepositEscrow, tracks allPots/potAt/potsOf/escrowOf
│   │   ├── RentPot.sol        # Per-cycle rent ledger, invite claims, release/fail/refund state machine
│   │   └── DepositEscrow.sol  # One-way Held -> Proposed -> Disputed -> Settled move-out escrow
│   ├── script/
│   │   └── Deploy.s.sol       # Deploys MockUSDC + PotFactory and writes deployments.json
│   ├── test/                  # RentPot, DepositEscrow, PotFactory, Scenarios (S1-S9), Invariants
│   └── README.md              # Foundry deployment instructions
├── web/                       # Next.js 16 (App Router) + Tailwind v4 + wagmi + viem frontend
│   ├── app/                   # Mobile-first screens: /, /signin, /dashboard, /pots/new, /join,
│   │                          # /pots/[id], /pots/[id]/pay, /pots/[id]/deposit, /landlord, /receipts/[id]
│   ├── components/            # TopBar, SignInView, PaySheetContent, FaucetButton, DemoPanel
│   └── lib/
│       ├── abi/               # Generated TypeScript ABIs (never hand-edit; run scripts/sync-abi.sh)
│       ├── auth/              # useAuth() hook & AuthProvider (Anvil JSON-RPC accounts 1..6)
│       ├── __tests__/         # Unit tests for 6-decimal USDC split & settlement math
│       ├── chains.ts          # wagmi/viem config for Anvil (31337) and Base Sepolia (84532)
│       ├── chainTime.ts       # Block timestamp polling & Anvil time-warp RPC helpers
│       ├── deployments.json   # Per-chain contract addresses & deploymentBlock
│       ├── deployments.ts     # Loads deployment addresses (flat Deploy.s.sol or per-chain schema)
│       ├── errors.ts          # ABI revert decoder & plain-language custom error map
│       ├── invite.ts          # 32-byte secret generation, keccak256 hashes, salted landlord name hash
│       ├── pot-store.tsx      # Polling chain state provider
│       ├── pots.ts            # PotFactory discovery + RentPot/DepositEscrow multicall + RentReleased logs
│       ├── rate.ts            # USDC 6-decimal integer split math & ₹80/USDC display helpers
│       ├── receipts.ts        # Receipt builder modeled from RentReleased events
│       └── rent-params.ts     # 17-field RentParams builder/validator, Demo timers preset, NextAction enum
├── scripts/
│   └── sync-abi.sh            # Regenerates web/lib/abi/*.ts and copies contracts/deployments.json
├── docs/
│   ├── architecture.md        # Source-of-truth specification and section 14 frozen overrides
│   ├── agent-prompts.md       # Agent workflow prompts
│   └── qa-notes.md            # Prototype caveats and Q&A notes
├── keeper/                    # Automated release/markFailed polling script (viem)
├── sim/                       # Mode A (30-day) Anvil scenario runner (S1-S9) & report.md
├── .env.example               # Variable names only (never commit .env*)
└── .github/workflows/ci.yml   # CI: Foundry tests, secret scan, and pnpm web build
```

## Environment Variables

Copy `.env.example` to `.env` locally (never commit `.env*` or private keys):

- `RPC_URL_ANVIL` / `RPC_URL_BASE_SEPOLIA` — RPC endpoints for scripts
- `DEPLOYER_PRIVATE_KEY`, `KEEPER_PRIVATE_KEY`, `SPONSOR_PRIVATE_KEY` — fresh throwaway keys only (never use Anvil default keys on Base Sepolia)
- `NEXT_PUBLIC_CHAIN` — `anvil` (default) or `base-sepolia`
- `NEXT_PUBLIC_DEMO_RATE_INR_PER_USDC` — display constant (`80`)
- `NEXT_PUBLIC_PRIVY_APP_ID`, `NEXT_PUBLIC_PAYMASTER_URL` — optional auth/paymaster config
- Optional web overrides: `NEXT_PUBLIC_RPC_URL_ANVIL`, `NEXT_PUBLIC_RPC_URL_BASE_SEPOLIA`, `NEXT_PUBLIC_MOCK_USDC_ADDRESS`, `NEXT_PUBLIC_POT_FACTORY_ADDRESS`, `NEXT_PUBLIC_DEPLOYMENT_BLOCK`

## Setup & Running Locally (Anvil Mode)

### 1. Contracts (Foundry)

```bash
cd contracts
npm install
forge build && forge test -vvv
```

### 2. Start Anvil & Deploy Contracts

In terminal 1, start local Anvil:

```bash
anvil
```

In terminal 2, set `DEPLOYER_PRIVATE_KEY` in your shell to Anvil account #0's printed key (local development only) and deploy:

```bash
cd contracts
forge script script/Deploy.s.sol:Deploy --rpc-url http://127.0.0.1:8545 --broadcast
cd ..
./scripts/sync-abi.sh
```

### 3. Run the Web App

```bash
cd web
pnpm install
pnpm dev
```

Open `http://localhost:3000`:
- **Demo Personas (Anvil accounts 1–6 via JSON-RPC)**: Account 0 is reserved as deployer; accounts 1–6 map to **Arjun**, **Meera**, **Kabir**, **Isha**, **Mr. Rao (Landlord)**, and **Mediator** via the **Demo panel** button in the bottom-right corner.
- **Anvil Time-Warp**: The Demo panel includes `+30s`, `+2m`, `+1h`, `+1d`, and `+30d` buttons (`evm_increaseTime` + `evm_mine`, hidden on Base Sepolia) to advance `block.timestamp` across due dates, grace periods, cancel windows, and deposit escrow deadlines.
- **Manual Release**: Use **Trigger release** on Pot detail or the Landlord view once a cycle is due and fully funded.

## Base Sepolia Mode

1. Set `DEPLOYER_PRIVATE_KEY` to a **fresh throwaway key** funded with Base Sepolia ETH (never an Anvil default key).
2. Deploy `contracts/script/Deploy.s.sol:Deploy` against your Base Sepolia RPC URL and record the deployed `mockUSDC`, `potFactory`, and `deploymentBlock` in `web/lib/deployments.json` (or via `NEXT_PUBLIC_*` env vars).
3. Run `./scripts/sync-abi.sh`, set `NEXT_PUBLIC_CHAIN=base-sepolia`, and start `web/`.
4. Use the **Demo timers** toggle when creating a pot (`120s` period, `30s` grace, `30s` cancel window, `60s` refund-after) to run a full cycle in about two minutes on testnet.

## Verification Commands

```bash
# Contracts
cd contracts && forge build && forge test -vvv

# Web (from web/)
pnpm exec eslint .
pnpm typecheck
pnpm test
pnpm build
```

## Prototype Caveats

See [`docs/qa-notes.md`](docs/qa-notes.md) for the full list:
- **Placeholder FX rate**: `80 INR` per `USDC` is a fixed demo constant, not a live market rate.
- **Demo fee label & login**: `"Network fee ₹0"` is a prototype display label; the interactive UI demo runs on local Anvil with Tier 3 demo personas (Privy + ERC-4337 gasless browser signing on Base Sepolia is planned as the next step).
- **Base Sepolia deployment**: `MockUSDC` (`0xB70Cb8E8Be1aCaBAc7a7ebae9BdD9475c3CFd400`, block `70629375`) and `PotFactory` are deployed on Base Sepolia (`https://sepolia.basescan.org/address/0xB70Cb8E8Be1aCaBAc7a7ebae9BdD9475c3CFd400`).
- **Auto-release**: Smart contracts cannot self-trigger; `release(cycle)` is permissionless and triggered manually in the UI (the `keeper/` automation script is a separate workstream).
- **Email verification & invite links**: Invite codes can be front-run on a public mempool, and landlord verification represents email sign-in only (not KYC).
- **All-or-nothing cycles & fixed mediator**: A landlord is paid only when all shares are funded; move-out disputes rely on a fixed demo mediator account.
