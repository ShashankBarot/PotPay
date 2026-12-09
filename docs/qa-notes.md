# Q&A notes (fill as we build)
- Auto-release: contracts cannot self-trigger. release() is permissionless; keeper calls it; UI has a manual button.
- Verified landlord name = email-login-verified, not KYC.
- All-or-nothing: if one roommate defaults, landlord gets nothing; roadmap: landlord-chosen allowPartial.
- Invite claims can be front-run on a public chain; production binds slots to verified addresses.
- Mediator is a fixed demo account; production needs real arbitration.
- Incomplete deposit: if any tenant has not deposited by leaseEnd, the landlord cannot propose a deduction. The escrow waits until leaseEnd + claimWindow; after that, a tenant can settle the escrow to full refunds, and each depositor pulls back exactly their deposited amount.
- Placeholder rate: 80 INR per USDC, not a market rate.
