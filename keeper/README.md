# PotPay keeper

Install and run against local Anvil:

```sh
cd keeper
pnpm install
pnpm keeper -- --once --rpc http://127.0.0.1:8545 --chain anvil
```

Without `--once`, the keeper scans every five seconds. Anvil's unlocked RPC account signs transactions. Keep `contracts/deployments.json` and generated `web/lib/abi` up to date before running.

For Base Sepolia, use a dedicated throwaway testnet key and RPC endpoint:

```sh
cd keeper
KEEPER_PRIVATE_KEY=0x... pnpm keeper -- --rpc https://... --chain base-sepolia
```

The key is read from the environment and never logged. Do not use Anvil's default keys on Base Sepolia.
