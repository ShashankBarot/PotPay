# PotPay Architecture (source of truth)

> Text conversion of the original PDF. Section numbers match the PDF. Any later changes are added as dated entries in section 14 at the bottom, and those override earlier sections.

```text
PotPay Prototype: Architecture and Phase-
wise Execution Plan
Code Relay 5.0 · Track 04 (Split, Recurring and Group Payments) · Target: working
prototype before 12 December 2026


0. Read this first: assumptions and corrections
Treat these as hypotheses to confirm before coding. Several would break the demo if left
implicit.

 1. Who is who. I read "NT students who contribute to the pool" as the roommates
    (tenants), and "the tenant who takes the money" as the landlord (Mr. Rao in your
    deck). If you meant something else, tell me, because it changes the contract roles.
 2. "Auto-release on the due date" cannot be literal. A smart contract cannot wake itself
    up. Something must send a transaction. The honest design is a permissionless
     release() that anyone can call once the rules are met, plus a small keeper script
   that calls it on time. A judge who knows Solidity will ask this, so say it on stage rather
   than hide it.
 3. The calendar is tight. Today is 8 December. If "before the 12th" means submitted by
    the 12th, you have about 4 working days. This plan treats 11 December night as code
    freeze and 12 December as buffer only. Nothing new gets built on the 12th.
 4. Scope. Rent Pot and Deposit Escrow are built fully. Club Treasury is a stretch goal,
    started only if every earlier gate passes by the afternoon of 11 December. Your own
    deck says "build Rent Pot fully first", and I am holding you to that.
 5. Gasless login is the highest-risk piece. Embedded wallet plus ERC-4337 plus a
   paymaster has many moving parts and external dashboards. The plan below uses a
   three-tier fallback so a failure there cannot kill the demo. I have not verified the
   current free-tier limits of Privy, Pimlico or Alchemy, so check their docs before you
   commit.
 6. "Verified landlord name" is only as verified as the email login. In the prototype the
    check mark means "this person logged in with the invited email". It is not KYC. Label it
   honestly.
 7. All-or-nothing has a real cost. If one roommate defaults, the landlord receives
    nothing that month. A critic will say landlords will reject this. Keep the deck's rule, but
   add an optional landlord-chosen allowPartial flag as a roadmap item and have an




                                                                                                1 / 14
    answer ready.
 8. Time on a public testnet cannot be fast-forwarded. The plan therefore runs in two
    modes (section 5): a deterministic local simulation with time-warp, and a live Base
    Sepolia demo with short timers.


1. Prototype goal and definition of done
Goal: show one complete, verifiable rent cycle (and a multi-month run) from first
roommate top-up to landlord payout and receipt, plus a deposit return and a dispute path,
with a first-time user never seeing a seed phrase or a gas fee.

Definition of done (the demo must do all of this):

    A roommate signs in with email and creates a pot: rent amount, due date, number of
    roommates.
    Other roommates and the landlord join by invite link and sign in with email.
    Each roommate tops up any amount at any time, up to their own share. The UI shows
    amounts in ₹ and a network fee of ₹0.
    Before the cancel deadline, a roommate can take back their own money.
    On the due date, if every share is funded, the contract releases the rent to the
    landlord and records a receipt. If not, the money stays locked, then is refundable after
    the refund deadline.
    A late flag appears only after the grace period.
    Deposit sits in a neutral escrow. At move-out the landlord proposes a deduction,
    tenants can dispute inside a timelock, and a mediator resolves disputes.
    Receipts are readable from on-chain events and exportable as PDF, with a link to the
    transaction.
    A multi-month run completes in about two minutes in demo mode.


2. System architecture

2.1 Layers
    Layer 1: Smart contracts (Solidity, Foundry). MockUSDC , PotFactory , RentPot ,
    DepositEscrow . Stretch: ClubTreasury . This layer is the source of truth. No backend
    holds money or state that matters.




                                                                                           2 / 14
   Layer 2: Chain. Base Sepolia for the live demo. A local Anvil node for the deterministic
   simulation and for development.
   Layer 3: Wallet and gas. An AuthProvider abstraction with interchangeable
   implementations: Privy plus smart account plus paymaster (target), sponsor-funded
   embedded key (fallback), and fixed demo personas on Anvil (guaranteed).
   Layer 4: Automation. A Node keeper script that watches pots and calls release()
   and markFailed() when due. The UI also has a manual "Trigger release" button as
   backup.
   Layer 5: Web app (Next.js, wagmi, viem, Tailwind). Reads state and logs straight from
   the chain. No subgraph, no database. Mobile-first.
   Layer 6: Simulation harness. A Foundry script and a TypeScript runner that play
   scripted scenarios against Anvil with time-warp and print a pass/fail report. Plus an in-
   app Demo Panel.


2.2 Data flow (Rent Pot)
 1. Creator calls PotFactory.createRentPot(params) . Factory deploys a RentPot and
   its DepositEscrow , emits PotCreated .
 2. Roommates call join(code) . Landlord calls claimLandlord(code) . When all slots
   are filled and the landlord has claimed, the pot becomes Active.
 3. Roommates call contribute(amount) . The pot pulls mock USDC through
    transferFrom after an approval (batched into one action in the UI).
 4. At or after the due date, the keeper (or anyone) calls release(cycle) . The contract
   pays the landlord and emits RentReleased , which is the receipt.
 5. If the cycle was not fully funded by the refund deadline, anyone calls
     markFailed(cycle) and each roommate pulls their own money back with
    claimRefund(cycle) .
 6. At lease end the deposit flow runs through DepositEscrow .


2.3 What is on-chain and what is not
   On-chain: balances, rules, timers, shares, receipts (events), deposit state, dispute
   state.
   Off-chain: the UI, the keeper, the ₹ display rate, PDF generation, the display names of
   members (passed as metadata at creation).




                                                                                           3 / 14
   No backend database. Invite secrets live in the link; their hashes live on-chain. This
   removes a whole class of failures in a 4-day build.


2.4 Currency handling
    MockUSDC has 6 decimals and a public faucet() that mints test tokens. Testnet only.
   The UI shows ₹ using one constant, for example ₹80 per USDC so that ₹8,000 equals
   exactly 100 USDC. This is a demo placeholder, not a market rate. Say so on the slide or
   in the README. The deck's claim "amounts in ₹, settled in stablecoin" stays true.


3. Smart contract design

3.1 MockUSDC
Standard ERC-20, 6 decimals, open faucet() with a per-address cooldown. Use
OpenZeppelin.


3.2 PotFactory
    createRentPot(RentParams) returns the pot address and the escrow address.
    RentParams : token, rentAmount, cycles, period, firstDue, grace, cancelWindow,
   refundAfter, memberTarget, joinCodeHash, landlordCodeHash, landlordName,
   depositAmount, mediator, claimWindow, disputeWindow, mediatorTimeout.
   Equal split: share = rentAmount / memberTarget. Any remainder is added to the
   creator's share, so shares always sum exactly to the rent.
    potsOf(address) for the dashboard, and the PotCreated event.
   Use plain new deployment for the prototype. Clones (EIP-1167) are an optimisation
   you do not need.


3.3 RentPot: state machine
Pot states: Draft (waiting for roommates and landlord) → Active → Completed .

Cycle states (cycle k is due at firstDue + k * period ): Open → Released or Failed .

Rules:

   Contributions go only to the earliest cycle that is not yet Released or Failed. No
   prepaying later cycles in the prototype.
   A member can contribute any amount up to their remaining share for that cycle.


                                                                                            4 / 14
   A member can withdraw their own contribution until dueDate - cancelWindow .
    release(k) : anyone may call it when now >= dueDate and the cycle total equals the
   rent. Pays the landlord, emits RentReleased .
    fundedAt[k] is recorded the moment the last share lands. The cycle is flagged late
   only if fundedAt > dueDate + grace .
    markFailed(k) : anyone may call it when now > dueDate + refundAfter and the
   cycle is not fully funded. Members then pull their own money with claimRefund(k) .
   After a cycle settles, the next cycle opens. After the last cycle settles, the pot is
   Completed.
   Monthly "5th of every month" dates are messy on-chain. The prototype uses a fixed
   period in seconds and the UI displays approximate calendar dates.


3.4 Functions (target interface)
    join(bytes32 code) : claims a roommate slot for msg.sender .
    claimLandlord(bytes32 code) : sets the landlord. One-time only.

    contribute(uint256 amount) , withdraw(uint256 amount) .
    release(uint256 cycle) , markFailed(uint256 cycle) , claimRefund(uint256
   cycle) .
   Views: cycleInfo(k) , memberStatus(addr) , currentCycle() ,
    nextActionFor(addr) (helps the UI show one plain-language next step).


3.5 Events (these are your receipts and audit trail)
MemberJoined , LandlordClaimed , PotActivated , Contributed(cycle, member,
amount, cycleTotal) , Withdrawn , RentReleased(receiptId, cycle, landlord,
amount, fundedAt, late) , CycleFailed , Refunded , PotCompleted .


3.6 DepositEscrow
   Members deposit their pro-rata share of depositAmount . The escrow holds it. Neither
   landlord nor creator can touch it.
   After lease end, the landlord has claimWindow to call proposeDeduction(amount,
   reasonHash) . The reason is an off-chain note whose hash is stored.
   If the landlord proposes nothing inside the window, any tenant can
    claimFullRefund() .




                                                                                           5 / 14
   If a deduction is proposed, tenants have disputeWindow (the timelock). If nobody
   disputes, finalize() pays the landlord the deduction and splits the rest back to
   tenants by share.
   If a tenant calls dispute() , the mediator calls resolve(amountToLandlord) .
   If the mediator is silent past mediatorTimeout , default is full refund to tenants. This
   is a product decision. Confirm it as a team, because it favours tenants and a landlord
   will object.
   In the prototype the mediator is a fixed demo account. Say plainly that production
   would need a real arbitration service.


3.7 Invite security, and its known weakness
Invite links carry a secret. The contract stores only keccak256(secret) . Whoever
presents the secret first claims the slot.

   Weakness: on a public chain, a claim transaction in the mempool can be front-run. On
   a testnet demo this is acceptable. For production, bind slots to email-verified
   addresses via the auth provider's server-side verification.
   Put this in the deck's risk list or your Q&A notes before a judge finds it.


3.8 Contract hygiene checklist
    SafeERC20 for every transfer.
   Reentrancy guard on all functions that move tokens.
   Checks-effects-interactions ordering.
   Pull-based refunds, never loops that push to many addresses.
   No tx.origin . No admin function that can move user funds.
   Custom errors with readable names so the UI can translate them into plain language.


4. Wallet, login and gasless: three tiers
Build one interface: useAuth() returns { user, address, signIn(), signOut(),
sendTx() } . The screens never know which tier is underneath.

   Tier 1 (target, matches the deck): Privy email login, ERC-4337 smart account,
   paymaster (Pimlico or Alchemy free tier) sponsoring gas. UI shows ₹0 network fee
   because it really is sponsored.




                                                                                              6 / 14
    Tier 2 (fallback, matches your deck's own Q&A answer): embedded key created per
    email login, with a sponsor wallet that tops up a small amount of test ETH on first
    sign-in. The user still sees ₹0. Be honest in the demo notes that gas is sponsored by a
    funded test account.
    Tier 3 (guaranteed demo mode): on Anvil, fixed personas (Arjun, Meera, Kabir, Isha,
    Mr. Rao, Mediator) with pre-funded keys. A persona switcher lets one laptop play
    every role. These are Anvil's public development keys, so use them only locally. Never
    reuse them on Base Sepolia, where known keys are swept by bots.

Timebox: Tier 1 gets at most 4 hours total (Phase 4). If it is not working end to end by then,
ship Tier 2 and move on. Do not let this one piece eat the project.


5. Time simulation and keeper

5.1 Two modes
    Mode A: Local simulation (Anvil). Real durations (30-day periods). The harness uses
    anvil_increaseTime and evm_mine to jump to due dates. Deterministic and
    repeatable. This is your proof that the multi-month logic is right.
    Mode B: Live demo (Base Sepolia). Demo timers: period 120 s, grace 30 s, cancel
    window 30 s, refund-after 60 s. Real transactions, real explorer links, no time-warp. A
    "Demo timers" toggle in the create screen sets these values.

The pitch line from your deck, "a full month in about two minutes", is Mode B. The
strongest evidence for correctness is Mode A.


5.2 Keeper
A Node script, keeper/index.ts , with viem:

    Every 5 seconds, scan active pots from the factory registry.
    If a cycle is due and fully funded, call release() .
    If a cycle is past its refund deadline and underfunded, call markFailed() .
    Uses its own funded test key from .env . Never committed.
    The UI shows "Next release in 00:42" using on-chain timestamps, and a manual button
    as backup.




                                                                                              7 / 14
6. Frontend

6.1 Screens
 1. Sign in: email, one button, no wallet words.
 2. Dashboard: my pots, status chips, next action.
 3. Create pot (3 steps): rent and due date, number of roommates, landlord name. Ends
    with two invite links: one for roommates, one for the landlord.
 4. Join (via link): sign in, see rent, share, landlord name and the rules in plain language,
    then accept.
 5. Pot detail: progress bar (₹6,000 of ₹8,000), per-roommate status, countdown, Pay
    button, Cancel button while the window is open, late flag after grace.
 6. Pay sheet: amount in ₹, landlord's name with a check mark, "Network fee ₹0", and a
    confirm button.
 7. Receipt page: payer, payee, amount, date, receipt number, transaction link, PDF
    export.
 8. Landlord view: incoming rent, history, deposit controls.
 9. Deposit page: status, propose deduction, dispute, resolve.
10. Demo Panel (dev only): persona switcher, time-warp buttons (Anvil only), keeper
    on/off, reset.


6.2 Plain-language error mapping
Map every custom error to a sentence, for example ShareExceeded becomes "This is
more than your share of ₹2,000." This directly serves the Usability criterion and is cheap
to build.


6.3 Reading data
Use viem getLogs and contract reads with polling. At prototype scale this is enough. Do
not add a subgraph.


7. Scenarios the simulation must cover
Each scenario is a script that asserts balances and events at the end.

    S1 Happy path. 4 roommates, 3 months. Everyone pays, three releases, three receipts,
    landlord balance correct.



                                                                                                8 / 14
   S2 One roommate defaults. Cycle fails after the refund deadline. No landlord payout.
   The other three recover their money.
   S3 Cancel in window. A roommate withdraws before the cancel deadline. Withdrawal
   after the deadline reverts.
   S4 Late but complete. The last share lands after grace. Rent still releases. The receipt
   is flagged late.
   S5 Deposit clean. No deduction proposed. Full refund to tenants.
   S6 Deposit deduction, no dispute. Timelock expires. Landlord gets the deduction.
   The rest returns by share.
   S7 Deposit dispute. Tenant disputes. Mediator resolves. Balances correct.
   S8 Wrong or reused invite. A second claim with the same code reverts. A wrong code
   reverts.
   S9 Rounding. Rent not divisible by the number of roommates. Shares still sum to rent.


8. Repository structure
 potpay/
   contracts/
      src/              MockUSDC.sol PotFactory.sol RentPot.sol DepositEscrow.sol
      test/             RentPot.t.sol DepositEscrow.t.sol Invariants.t.sol
     script/            Deploy.s.sol Simulate.s.sol
   keeper/              index.ts
   sim/                 run.ts scenarios/s1..s9.ts report.md
   web/
      app/              routes and screens
      lib/              abi, chain config, auth/, rate.ts, errors.ts, receipts.ts
   docs/                architecture.md demo-script.md qa-notes.md
   .env.example         (names only, never values)
   README.md


Commit .env.example only. Add .env* and any key files to .gitignore on day one. The
brief disqualifies committed keys in spirit, so check this before every push.



9. Phase-wise execution plan
Suggested workstreams for four people. Assign by who has actually written Solidity. Pair
the least experienced person with the strongest one on contracts.




                                                                                           9 / 14
   W1 Contracts and tests
   W2 Web app core
   W3 Auth, wallet and gasless
   W4 Keeper, simulation, receipts, demo script and docs


Phase 0: Setup and spec freeze (8 Dec, evening, about 2 hours)
   Confirm the assumptions in section 0, especially who the landlord is and the deposit
   default rule.
   Create the repo, branches and .gitignore . Install Foundry, Node and pnpm.
   Create accounts and keys now, because approvals can take time: Privy app, Pimlico or
   Alchemy key, Base Sepolia RPC, faucet ETH for a deployer and a keeper.
   Freeze the contract interface in section 3.4 and the event list in 3.5. The frontend can
   then work from the ABI while contracts are built.
   Gate 0: everyone can run anvil , forge build and pnpm dev .


Phase 1: Contracts and tests (8 Dec night to 9 Dec evening)
   W1: MockUSDC , PotFactory , RentPot with all rules in 3.3, then DepositEscrow .
   W1: Foundry tests for S1 to S9, using vm.warp for time.
   W1: invariant test that the pot's token balance always equals contributed minus
   withdrawn minus released minus refunded.
   W2 in parallel: scaffold Next.js, Tailwind, wagmi, chain config for Anvil and Base
   Sepolia, static screens with mock data.
   W3 in parallel: Privy and paymaster proof-of-concept in an empty page. Goal: email
   login to a sponsored dummy transaction.
   W4 in parallel: write the sim/ runner skeleton and the keeper/ skeleton against the
   frozen ABI.
   Gate 1: forge test is green for S1 to S9. Contracts deployed on Anvil.


Phase 2: Simulation and deployment (9 Dec night to 10 Dec morning)
   W4: run S1 to S9 against Anvil with real time-warp, output sim/report.md .
   W4: keeper working on Anvil, then on Base Sepolia.
   W1: deploy to Base Sepolia with a fresh deployer key. Record addresses in
   deployments.json . Verify contracts on the explorer if time allows.




                                                                                          10 / 14
   Gate 2: a scripted multi-month run on Anvil passes. Contracts live on Base Sepolia.
   This is already a defensible prototype even if the UI slips.


Phase 3: Web app core (10 Dec, daytime)
   W2: wire real contract reads and writes: create pot, join, contribute, withdraw, pot
   detail, countdown.
   W2: plain-language error mapping and the ₹ display helper.
   W3: finish useAuth() with the Tier 3 personas first (guaranteed), then Tier 1 or Tier 2.
   Gate 3: on Anvil, with personas, one person can create a pot, four roommates and the
   landlord can join, everyone pays, and the keeper releases rent. Screens match the
   deck storyboard.


Phase 4: Gasless and embedded wallet (10 Dec evening to 11 Dec morning,
timeboxed to 4 hours)
   W3: Tier 1 end to end on Base Sepolia. If it works, wire it into the create, join and pay
   flows.
   If Tier 1 is not working by the box limit, switch to Tier 2 and stop.
   W2: invite links, join screens, landlord claim flow on the real chain.
   Gate 4: one non-technical teammate completes create, invite, pay and receive on
   Base Sepolia using only email login and no instructions.


Phase 5: Deposit, receipts and Demo Panel (11 Dec, daytime)
   W2: deposit page and the propose, dispute, resolve flow.
   W4: receipt page from event logs and PDF export.
   W4: Demo Panel with persona switcher, time-warp (Anvil), keeper toggle and reset.
   W1: fix whatever bugs W2, W3 and W4 found against the contracts. Do not add
   features now.
   Gate 5 (code freeze, 11 Dec, about 6 pm): the full storyboard runs on Base Sepolia
   with demo timers, and the full multi-month run passes on Anvil.


Phase 6: Hardening and packaging (11 Dec evening)
   Deploy the web app to a free host. Deploy keeper instructions in the README.
   Record a 2 to 3 minute backup video of the full flow. Judges' networks and testnets
   fail. The video is your insurance.



                                                                                               11 / 14
    Write demo-script.md with exact clicks, persona order and timings. Rehearse it
    twice.
    Write qa-notes.md covering the questions in the deck notes plus the ones from
    section 0.
    Add the prototype link, repo link and video link to the deck as the brief rewards a
    working prototype.
    Secret scan: search the repo and history for keys, seed phrases and API keys.
    Gate 6: a teammate who did not write the code can run the demo from the README
    alone.


Stretch: Club Treasury (only if Gate 5 passes before about 2 pm on 11 Dec)
    One contract with officers, a 2-of-3 approval per proposal, open funding, and an event
    log as the public ledger.
    If it is not clearly working by the time Phase 6 starts, cut it and describe it as roadmap.
    Do not demo half of it.


12 December: buffer
Submit. Fix only blockers. Re-run the secret scan. Confirm the links work from a different
device and network.



10. Test plan
    Unit and scenario tests (Foundry): S1 to S9, plus revert cases for each rule.
    Invariants: pot balance accounting, shares always sum to rent, no member can
    withdraw more than they put in, landlord can only ever receive exactly the rent per
    cycle.
    Time: every timer boundary tested at one second before and one second after.
    Integration (Anvil): the sim/ runner against deployed contracts with real warp.
    Manual usability test: one person outside the team, no coaching, on a phone. Note
    every point where they hesitate and fix the top three.
    Failure drills: wallet login fails, keeper is down, RPC is slow. Each should have a visible
    fallback in the UI.




                                                                                             12 / 14
11. Risks and fallbacks
   Gasless setup fails. Fall back to Tier 2, then Tier 3. Already in your deck's Q&A.
   Public testnet is slow or down during judging. Run Mode A locally and play the
   backup video.
   Faucet ETH runs out. Collect faucet ETH on 8 and 9 December. Keep a reserve for the
   sponsor wallet and keeper.
   Keeper fails mid-demo. Manual "Trigger release" button.
   Contract bug found late. Redeploy is cheap on a testnet. Keep deploy and ABI sync as
   one command so a redeploy takes minutes.
   Scope creep. Anything not in the definition of done is cut after Gate 3.
   Overclaiming. Do not describe the prototype as production-ready, audited, KYC-
   verified, or using a market FX rate. The deck already models honest language; keep it.


12. Submission checklist
   Deck declarations match what is deployed: Base Sepolia, PotFactory , RentPot ,
   DepositEscrow , mock USDC, Foundry, Privy, paymaster, Next.js. If you end up on Tier
   2, update the deck wording.
   Prototype URL, repo URL and backup video attached to the deck.
   Testnet and synthetic data only. No real money. No committed keys, seed phrases or
   API keys.
   README with setup, env variable names, how to run Anvil mode and Sepolia mode,
   and the demo script.
   Known limitations section: front-runnable invites, demo mediator, self-asserted
   names, placeholder FX rate, fixed-length periods.


13. First three hours, starting now
 1. Confirm sections 0.1, 3.6 (deposit default) and 3.3 (all-or-nothing) as a team. Fifteen
    minutes.
 2. W1 creates the Foundry project and writes MockUSDC and the RentPot storage layout
   and function signatures with empty bodies, so the ABI exists tonight.
 3. W2 scaffolds the Next.js app and the static screens from the deck storyboard.




                                                                                              13 / 14
4. W3 creates the Privy and paymaster accounts and gets email login working on an
   empty page.
5. W4 sets up the repo, .gitignore , .env.example , the faucet requests and the sim/
  skeleton.
6. Everyone pushes a green forge build and pnpm dev before sleeping. That is Gate 0.




                                                                                    14 / 14
```

## 14. Overrides

### 9 December 2026 — Final contract interfaces and settlement rules

This entry overrides earlier ambiguity in sections 3.4–3.6.

#### RentPot interface

```solidity
struct RentParams {
    address token;
    uint256 rentAmount;
    uint256 cycles;
    uint256 period;
    uint256 firstDue;
    uint256 grace;
    uint256 cancelWindow;
    uint256 refundAfter;
    uint256 memberTarget;
    bytes32 joinCodeHash;
    bytes32 landlordCodeHash;
    bytes32 landlordNameHash;
    uint256 depositAmount;
    address mediator;
    uint256 claimWindow;
    uint256 disputeWindow;
    uint256 mediatorTimeout;
}

constructor(address creator, RentParams memory params);
```

The constructor initializes the configuration and automatically registers `creator` as member
#1, included in `memberTarget`. The shared join code can be presented by different addresses
until the target is full; a member cannot claim another slot. The landlord code is claimable
once, and the landlord must not equal any member.

`PotFactory.createRentPot` passes its caller as the constructor's `creator` argument
(equivalent to `new RentPot(msg.sender, params)`). RentPot uses this explicit argument for
creator membership and does not infer the creator itself.

### 9 December 2026 — Off-chain metadata hashes

Compute both hashes off-chain. `landlordNameHash = keccak256(abi.encodePacked(string name,
bytes32 salt))`, using the exact UTF-8 name bytes followed by the 32-byte salt. `reasonHash` is
`keccak256` of the deduction note's UTF-8 bytes. Only these hashes are stored on-chain; names,
salts, and deduction notes remain off-chain.

### 9 December 2026 — Factory lookup views

`PotFactory` exposes `escrowOf(address pot) public view returns (address)`,
`potCount() external view returns (uint256)`, and
`potAt(uint256 index) external view returns (address)`. `potAt` reverts with
`InvalidPotIndex` when `index >= potCount()`.

### 9 December 2026 — Factory deployment and discovery

`PotFactory` receives one allowed token address in its constructor. Creation accepts
`RentPot.RentParams` and reverts if `params.token` differs from that address; it deploys
`RentPot(msg.sender, params)` and then `DepositEscrow(pot)`. It emits `PotCreated`, records
the pot in `potsOf(creator)` and `allPots()`, and does not use a RentPot registration
callback. User pot discovery is by scanning `allPots()` and checking `isMember` or `landlord`.

Constructor validation uses custom errors and requires: nonzero creator and token;
`memberTarget >= 2`; nonzero `joinCodeHash` and `landlordCodeHash`; `rentAmount > 0`;
`cycles >= 1`; `period > 0`; `firstDue > block.timestamp`; `refundAfter > grace`; and
`cancelWindow < period`. It also requires a nonzero mediator distinct from the creator, and
nonzero `claimWindow`, `disputeWindow`, and `mediatorTimeout`. The mediator cannot claim a
roommate or landlord invite. The live-demo timer values (`period = 120`, `grace = 30`,
`cancelWindow = 30`, `refundAfter = 60`) satisfy the timer constraints.

```solidity
join(bytes32 code) external;
claimLandlord(bytes32 code) external;
contribute(uint256 amount) external;
withdraw(uint256 amount) external;
release(uint256 cycle) external;
markFailed(uint256 cycle) external;
claimRefund(uint256 cycle) external;

cycleInfo(uint256 cycle) external view returns (
    uint256 dueDate, uint256 total, uint256 fundedAt, CycleStatus status
);
memberStatus(address account) external view returns (
    bool joined, uint256 share, uint256 currentContribution, uint256 cycleIndex
);
currentCycle() external view returns (uint256 cycle);
nextActionFor(address account) external view returns (NextAction action);
```

`NextAction` is a stable UI enum with these values: `None = 0`, `JoinPot = 1`,
`ClaimLandlord = 2`, `Contribute = 3`, `Withdraw = 4`, `TriggerRelease = 5`,
`ClaimRefund = 6`, and `Wait = 7`.

`nextActionFor` is a UI hint, not an authorization check. The UI chooses the join
or landlord flow from the invite link. For nonmembers in Draft, it returns
`JoinPot` while member slots remain; only when slots are full and no landlord is
set does it return `ClaimLandlord`. For active members, priority is `Contribute`
when share remains and the contribution cutoff has not passed, then
`TriggerRelease` when the current cycle is funded and due, then `Withdraw` when
the caller has a current-cycle contribution and remains inside the cancellation
window. Otherwise it returns `ClaimRefund` if any Failed cycle has an unclaimed
contribution, `None` for a Completed pot with nothing claimable, and `Wait` in
all other cases. Nonmembers outside the Draft join/landlord hint may receive
`TriggerRelease` or `ClaimRefund` where applicable.

RentPot events and arguments:

- `MemberJoined(address indexed member, uint256 memberIndex)`
- `LandlordClaimed(address indexed landlord)`
- `PotActivated(uint256 memberCount, address indexed landlord)`
- `Contributed(uint256 indexed cycle, address indexed member, uint256 amount, uint256 cycleTotal)`
- `Withdrawn(uint256 indexed cycle, address indexed member, uint256 amount, uint256 cycleTotal)`
- `RentReleased(uint256 indexed receiptId, uint256 indexed cycle, address indexed landlord, uint256 amount, uint256 fundedAt, bool late)`
- `CycleFailed(uint256 indexed cycle, uint256 cycleTotal)`
- `Refunded(uint256 indexed cycle, address indexed member, uint256 amount)`
- `PotCompleted()`

Contributions are rejected with `CycleExpired` when `block.timestamp > dueDate + refundAfter`;
contribution exactly at that timestamp is allowed. `cycleRefundedTotal[k]` tracks total pull
refunds claimed for cycle `k`. The accounting invariant is: the token balance held by the pot
equals the sum of `cycleTotal[k] - cycleRefundedTotal[k]` across all non-Released cycles;
Released cycles are excluded because their rent was paid to the landlord.

### 9 December 2026 — Canonical share calculation

`shareOf(address account, uint256 total)` is the single share calculation: each member gets
`total / memberTarget`, and member #1 (the creator) also gets `total % memberTarget`. It
reverts with `NotMember` for non-members. Rent contributions and `memberStatus` use this
view; DepositEscrow's deposit flow uses `rentPot.shareOf(account, depositAmount)` as its share
source. This guarantees the shares sum to the requested total for any total and member count.

### 9 December 2026 — Refund ledger stores amounts

`refunded[cycle][member]` is a `uint256` cumulative amount ledger, not a boolean. A refund
claim adds the paid amount to it; `cycleRefundedTotal[cycle]` remains the per-cycle aggregate.

#### DepositEscrow interface and storage

```solidity
constructor(address rentPot_);
deposit() external;
proposeDeduction(uint256 amount, bytes32 reasonHash) external;
claimFullRefund() external;
dispute() external;
finalize() external;
resolve(uint256 amountToLandlord) external;
claimTimeoutRefund() external;
claimRefund() external;
```

The constructor stores the immutable `RentPot` address and reads the token and lease end
from it. `leaseEnd = firstDue + cycles * period`. It does not cache the landlord; operations
that need the landlord read `rentPot.landlord()`. The tenant list is read from the Pot's member
getters. Escrow storage is: immutable `rentPot`, `token`, and `leaseEnd`; `Status` (`Held`,
`Proposed`, `Disputed`, `Settled`); proposed amount/time and reason hash; disputed time;
settled amount to landlord and total refund entitlement; total deposited; and per-tenant
deposit amount, deposited-once flag, refund entitlement, and refund-claimed flag. The status transitions one-way
to `Settled`, at most once.

`deposit()` accepts exactly the caller's share and has no amount argument. Equal shares use
`depositAmount / memberTarget`; the creator (member #1) receives the division remainder.
Deposits are accepted through `leaseEnd`. A deduction proposal is allowed only when every
tenant has deposited their exact share by `leaseEnd`. If any share is missing at `leaseEnd`,
no deduction may be proposed; after `leaseEnd + claimWindow`, a tenant can trigger full-refund
settlement, and each depositor is entitled to exactly their deposited amount.

When all shares are deposited, the landlord may propose a deduction after `leaseEnd` through
`leaseEnd + claimWindow`. If no proposal is made in that window, a tenant may trigger
full-refund settlement. Tenants may dispute through `proposedAt + disputeWindow`; if no
dispute is made by then, `finalize()` settles. `resolve()` is allowed only when
`now < disputedAt + mediatorTimeout`; timeout refund is allowed when
`now >= disputedAt + mediatorTimeout`.

`finalize()`, `resolve()`, and `claimTimeoutRefund()` settle once, make one landlord payment
(zero for timeout refund), set `Settled`, and record per-tenant refund entitlements. Tenants
then pull their own refunds with `claimRefund()`, once each. In deduction/mediator settlements,
each non-creator tenant's refund is floored proportionally to their deposit; any rounding
remainder is assigned to the creator. No function loops to pay tenants.

Timer boundaries are explicit: deposit is allowed at `leaseEnd` and rejected after it;
proposal is allowed strictly after `leaseEnd` through `leaseEnd + claimWindow`, inclusive; full-refund
settlement is allowed strictly after `leaseEnd + claimWindow`; dispute is allowed through
`proposedAt + disputeWindow`, inclusive; `finalize()` is allowed strictly after that
dispute-window boundary; mediator `resolve()` is allowed strictly before
`disputedAt + mediatorTimeout`; timeout refund is allowed at or after that boundary.

- `claimFullRefund()` — a tenant settles to full refunds when no deduction was proposed in time, or when deposits were incomplete at lease end.
- `claimTimeoutRefund()` — anyone settles the disputed escrow to full tenant refunds once the mediator timeout is reached.
- `claimRefund()` — a tenant pulls their recorded refund entitlement once.

DepositEscrow events and arguments:

- `DepositMade(address indexed tenant, uint256 amount)`
- `DeductionProposed(address indexed landlord, uint256 amount, bytes32 reasonHash, uint256 proposedAt)`
- `Disputed(address indexed tenant, uint256 disputedAt)`
- `Finalized(uint256 amountToLandlord, uint256 totalRefundEntitlement)`
- `Resolved(address indexed mediator, uint256 amountToLandlord, uint256 totalRefundEntitlement)`
- `TimeoutRefunded(uint256 totalRefundEntitlement)`
- `FullRefundSettled(address indexed triggeredBy, uint256 totalRefundEntitlement)`
- `RefundClaimed(address indexed tenant, uint256 amount)`

### 9 December 2026 — Rent release settlement

`release(k)` accepts only the earliest unsettled Open cycle, at or after its due date, when
its total equals rent. It marks the cycle Released, advances `settledCycles`, increments the
receipt ID (first receipt is 1), and marks the pot Completed after its last cycle before the
SafeERC20 landlord transfer. The late flag is true only when `fundedAt > dueDate + grace`;
funding exactly at the grace cutoff is not late. `RentReleased` is emitted after the payment,
followed by `PotCompleted` for the final cycle.

### 9 December 2026 — Failed-cycle settlement

`markFailed(k)` accepts only the earliest unsettled Open cycle, strictly after
`dueDate + refundAfter`, when `cycleTotal[k] < rentAmount`. It marks the cycle
Failed and advances `settledCycles` before emitting `CycleFailed`; when this is
the final cycle it also sets the pot to Completed and emits `PotCompleted`.
At the exact refund deadline the call still reverts. A fully funded cycle cannot
be marked failed, and cycles must settle in order.

### 9 December 2026 — Pull refunds for failed cycles

`claimRefund(k)` is permissionless per caller's own ledger: the caller must have
a nonzero contribution in a Failed cycle. It clears that contribution and
increments `refunded[k][caller]` and `cycleRefundedTotal[k]` before the
SafeERC20 transfer, then emits `Refunded`. A second claim and a non-contributor
revert with `NothingToRefund`; refunds remain available after pot completion.

### 9 December 2026 — Sequential cycle cursor

Both `release(k)` and `markFailed(k)` advance `settledCycles` exactly once after
settling the current cycle. `contribute` and `withdraw` always use that cursor,
so after either settlement they apply only to cycle `k + 1`; earlier cycle
ledgers remain unchanged and later cycles cannot be prepaid.

### 9 December 2026 — Foundry scenarios S1–S9

`contracts/test/Scenarios.t.sol` covers S1–S9 with balance assertions and event checks:
three-cycle rent release; a default and pull recovery; cancellation timing; a late but fully
funded receipt; clean deposit refund; deduction without dispute; mediator resolution; invalid
and repeated invite claims; and exact share totals when rent is indivisible.

### 9 December 2026 — RentPot invariant handler

`contracts/test/Invariants.t.sol` fuzzes join attempts, contribute, withdraw, release,
markFailed, claimRefund, and timestamp advances through a targeted handler. The invariant
assertions require the pot token balance to equal non-Released cycle totals minus claimed
refunds; all member shares to sum to rent; each member's withdrawals plus refunds plus
remaining contribution to be no greater than their successful contributions; and the
landlord's balance to equal rent times the number of Released cycles.

### 9 December 2026 — Test deployment script

`contracts/script/Deploy.s.sol` reads `DEPLOYER_PRIVATE_KEY` from the process environment,
deploys `MockUSDC` followed by `PotFactory(token)`, and writes only the resulting addresses
to `contracts/deployments.json`. `contracts/README.md` documents local Anvil use and the
fresh throwaway key requirement for Base Sepolia. The script was not run against Base
Sepolia. The repository root README is outside the requested `contracts/` and `docs/` scope.
