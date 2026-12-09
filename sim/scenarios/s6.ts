import { depositEscrowAbi } from "../../web/lib/abi/DepositEscrow.ts";
import {
  assert,
  EscrowStatus,
  MODE_A_TIMERS,
  SimHarness,
} from "../lib/harness.ts";

export async function runS6(sim: SimHarness): Promise<string> {
  const depositAmount = 800_000_000n;
  const depositShare = 200_000_000n;
  const deduction = 200_000_000n;
  const expectedTenantRefund = 150_000_000n;

  const { potAddress, escrowAddress, leaseEnd, members } =
    await sim.setupFourRoommatePot({
      rentAmount: 400_000_000n,
      cycles: 1n,
      period: MODE_A_TIMERS.period,
      depositAmount,
    });

  for (const m of members) {
    await sim.ensureUsdc(m, depositShare);
    await sim.deposit(potAddress, escrowAddress, m);
  }

  // Propose deduction strictly after leaseEnd inside claimWindow.
  await sim.warpTo(leaseEnd + 1n);
  const landlordBefore = await sim.balanceOf(sim.actors.landlord);
  const proposedAt = await sim.proposeDeduction(
    escrowAddress,
    sim.actors.landlord,
    deduction,
    "Deep cleaning and wall touch-up"
  );

  // Warp strictly past proposedAt + disputeWindow without disputing.
  await sim.warpTo(proposedAt + MODE_A_TIMERS.disputeWindow + 1n);
  await sim.finalize(escrowAddress, sim.actors.deployer);

  const [status, landlordAfter] = await Promise.all([
    sim.publicClient.readContract({
      address: escrowAddress,
      abi: depositEscrowAbi,
      functionName: "status",
    }),
    sim.balanceOf(sim.actors.landlord),
  ]);
  assert(Number(status) === EscrowStatus.Settled, "escrow should be Settled");
  assert(
    landlordAfter - landlordBefore === deduction,
    "landlord did not receive exact deduction"
  );

  for (const m of members) {
    const before = await sim.balanceOf(m);
    await sim.claimEscrowRefund(escrowAddress, m);
    const after = await sim.balanceOf(m);
    assert(
      after - before === expectedTenantRefund,
      `tenant ${m} refund mismatch after deduction`
    );
  }

  assert((await sim.balanceOf(escrowAddress)) === 0n, "escrow balance should be 0");

  return "Landlord proposed 200 mUSDC deduction; disputeWindow expired; finalized 200 mUSDC to landlord & 150 mUSDC each to 4 tenants";
}
