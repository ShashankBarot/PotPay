# PotPay Anvil Simulation Report (Mode A: 30-Day Timers)

- **Generated**: 2026-12-09T09:22:52.275Z
- **RPC**: `http://127.0.0.1:18545`
- **Sim MockUSDC**: `0x5FbDB2315678afecb367f032d93F642f64180aa3`
- **Sim PotFactory**: `0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512`
- **Result**: **9/9 passed** (11245 ms)

| Scenario | Description | Status | Duration | Notes |
| --- | --- | --- | ---: | --- |
| S1 | Happy path (4 roommates, 3x30d months) | PASS | 2009 ms | 4 roommates x 3x30d cycles: 3 on-time releases, 3 receipts, 1,200 mUSDC paid to landlord |
| S2 | One roommate defaults & pull refunds | PASS | 1206 ms | 1 roommate defaulted; cycle marked Failed after refundAfter; 3 payers recovered 100 mUSDC each; landlord got 0 |
| S3 | Cancel inside window & deadline revert | PASS | 775 ms | Withdraw inside cancel window succeeded (100 mUSDC returned); withdraw at cancel deadline reverted |
| S4 | Late but complete release flags receipt late | PASS | 992 ms | Final share funded after grace; release succeeded with 400 mUSDC payout and late=true receipt flag |
| S5 | Deposit clean full refund after claimWindow | PASS | 1580 ms | All 4 tenants deposited 200 mUSDC each; no proposal in claimWindow; full 800 mUSDC refunded |
| S6 | Deposit deduction without dispute & finalize | PASS | 1531 ms | Landlord proposed 200 mUSDC deduction; disputeWindow expired; finalized 200 mUSDC to landlord & 150 mUSDC each to 4 tenants |
| S7 | Deposit dispute & mediator resolve | PASS | 1623 ms | Tenant disputed 400 mUSDC proposal; mediator resolved at 120 mUSDC to landlord & 170 mUSDC each to 4 tenants |
| S8 | Wrong & reused invite codes revert | PASS | 408 ms | Wrong join/landlord codes and reused invite claims all reverted as expected |
| S9 | Rounding: indivisible rent sums to exact total | PASS | 887 ms | 100_000_001 base units / 3 = 33_333_335 + 33_333_333 + 33_333_333 = exact 100_000_001 paid |
