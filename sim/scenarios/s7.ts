import { depositEscrowAbi } from "../../web/lib/abi/DepositEscrow.ts";
import {
  assert,
  EscrowStatus,
  MODE_A_TIMERS,
  SimHarness,
} from "../lib/harness.ts";

export async function runS7(sim: SimHarness): Promise<string> {
  const depositAmount = 800_000_000n;
  const depositShare = 200_000_000n;
  const proposedDeduction = 400_000_000n;
  const mediatedToLandlord = 120_000_000n;
  const expectedTenantRefund = 170_000_000n;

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

  await sim.warpTo(leaseEnd + 1n);
  await sim.proposeDeduction(
    escrowAddress,
    sim.actors.landlord,
    proposedDeduction,
    "Kitchen cabinet replacement"
  );

  await sim.dispute(escrowAddress, sim.actors.meera);
  const disputedStatus = await sim.publicClient.readContract({
    address: escrowAddress,
    abi: depositEscrowAbi,
    functionName: "status",
  });
  assert(Number(disputedStatus) === EscrowStatus.Disputed, "escrow should be Disputed");

  const landlordBefore = await sim.balanceOf(sim.actors.landlord);
  await sim.resolve(escrowAddress, sim.actors.mediator, mediatedToLandlord);
  const landlordAfter = await sim.balanceOf(sim.actors.landlord);
  assert(
    landlordAfter - landlordBefore === mediatedToLandlord,
    "landlord payout after mediator resolve mismatch"
  );

  for (const m of members) {
    const before = await sim.balanceOf(m);
    await sim.claimEscrowRefund(escrowAddress, m);
    const after = await sim.balanceOf(m);
    assert(
      after - before === expectedTenantRefund,
      `tenant ${m} refund mismatch after resolve`
    );
  }

  assert((await sim.balanceOf(escrowAddress)) === 0n, "escrow balance should be 0");

  return "Tenant disputed 400 mUSDC proposal; mediator resolved at 120 mUSDC to landlord & 170 mUSDC each to 4 tenants";
}
