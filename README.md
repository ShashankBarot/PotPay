# PotPay
Rent-pot prototype for Code Relay 5.0. Testnet and synthetic data only. See `AGENTS.md` and `docs/architecture.md`.

## Setup
1. `cp .env.example .env` and fill in fresh throwaway keys (never commit `.env`).
2. Contracts: `cd contracts && forge build && forge test -vvv`
3. Local chain: `anvil`
4. Web: `cd web && pnpm install && pnpm dev`
5. After any contract change: `./scripts/sync-abi.sh`

Prototype caveats are listed in `docs/qa-notes.md`.
