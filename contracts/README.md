# Contracts deployment

Run Foundry commands from `contracts/`.

## Local Anvil

Start Anvil locally, then set `DEPLOYER_PRIVATE_KEY` in the current shell to one of
Anvil's printed development keys. Anvil's default keys are for local development only.

```powershell
forge script script/Deploy.s.sol:Deploy --rpc-url http://127.0.0.1:8545 --broadcast
```

The script deploys `MockUSDC`, then `PotFactory(MockUSDC)`, and writes the two addresses
to `contracts/deployments.json`.

## Base Sepolia

Set `DEPLOYER_PRIVATE_KEY` to a fresh throwaway key that has never been used elsewhere,
and set the Base Sepolia RPC URL in your shell or secret manager. Never use an Anvil
default key on Base Sepolia. Keep the key out of source control and command history.

```powershell
forge script script/Deploy.s.sol:Deploy --rpc-url $env:BASE_SEPOLIA_RPC_URL --broadcast
```

The deployment script is provided for the user to run; this work did not deploy to Base
Sepolia.
