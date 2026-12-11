# PotPay Anvil simulator

The simulator runs S1–S9 against fresh factory-created pots. It uses unlocked Anvil accounts, snapshots and reverts between scenarios, and advances chain time with Anvil RPC time-warp calls. It needs a local Anvil node, generated ABIs in `web/lib/abi`, and read-only deployment addresses in `contracts/deployments.json` (`mockUSDC` and `potFactory`).

```sh
cd sim
pnpm install
pnpm sim
```

To point at another checkout containing the read-only ABIs and deployment file, set `POTPAY_REPO_ROOT`. The simulator writes `sim/report.md` and exits nonzero if a scenario fails or its prerequisites are missing.

For a later Base Sepolia demo, deploy the same contracts with demo timers (`period=120`, `grace=30`, `cancelWindow=30`, `refundAfter=60`) and update the deployment file and generated ABIs. The simulation itself intentionally targets local Anvil and needs no private key.
