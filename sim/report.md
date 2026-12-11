# PotPay Anvil simulation report

- RPC: local Anvil (loopback)
- Timer configuration: period 120s, grace 30s, cancel window 30s, refund-after 60s.
- Keeper actions in S1 and S2 were executed through `keeper/index.ts` using Anvil unlocked accounts.

| Scenario | Result | Description | Key numbers | Notes |
| --- | --- | --- | --- | --- |
| S1 | PASS | Happy path: 4 roommates, 3 cycles, keeper releases | landlordRent=1200; receipts=1,2,3; cycles=3 | Three sequential receipts; all releases were triggered by keeper. |
| S2 | PASS | One roommate defaults; keeper fails cycle and others recover | cycleTotal=300; landlord=0; recoveredMembers=3; refundEvents=3 | Keeper failed the underfunded cycle; the three payers pulled exact refunds. |
| S3 | PASS | Cancel in window; withdrawal closes at deadline | withdrawn=25; remaining=75; withdrawEvents=1 | A partial withdrawal worked one second before the deadline; withdrawal reverted at it. |
| S4 | PASS | Late but complete rent release | fundedAt=1796996346; late=true; landlordRent=400 | Late funding still released rent and produced a late receipt. |
| S5 | PASS | Clean deposit: full refund | deposited=101.000003; refunded=101.000003; claims=4 | No deduction was proposed; all tenant deposits were returned via claims. |
| S6 | PASS | Deduction, no dispute, finalize after dispute window | deduction=17.000001; refundEntitlement=84.000002; settlementTotal=101.000003 | Landlord received the deduction after the dispute window; the remainder stayed pull-refundable. |
| S7 | PASS | Tenant dispute and mediator resolution | landlordPayment=19.000004; refundEntitlement=81.999999; mediatorBoundary=1796996502 | Tenant disputed and mediator resolved before timeout; deposits were conserved. |
| S8 | PASS | Wrong and reused invite codes | memberCount=2; joinEvents=2; rejectedClaims=2 | Wrong code and same-address reuse reverted; constructor and roommate join events were confirmed. |
| S9 | PASS | Non-divisible rent rounding | shares=100000003,100000000,100000000,100000000; shareSum=400000003; landlordPayment=400000003; receiptEvents=1 | Creator absorbed the 3-unit remainder; all shares summed and rent released exactly. |
