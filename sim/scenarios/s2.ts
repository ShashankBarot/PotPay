import { rentPotAbi } from "../../web/lib/abi/RentPot.ts";
import {
  assert,
  CycleStatus,
  MODE_A_TIMERS,
  SimHarness,
} from "../lib/harness.ts";

export async function runS2(sim: SimHarness): Promise<string> {
  const rentAmount = 400_000_000n;
  const share = 100_000_000n;

  const { potAddress, firstDue, members } = await sim.setupFourRoommatePot({
    rentAmount,
    cycles: 2n,
    period: MODE_A_TIMERS.period,
  });

  const payers = members.slice(0, 3);
  for (const m of payers) {
    await sim.ensureUsdc(m, share);
  }

  const balancesBefore = new Map<string, bigint>();
  for (const m of payers) {
    balancesBefore.set(m, await sim.balanceOf(m));
    await sim.contribute(potAddress, m, share);
  }
  const landlordBefore = await sim.balanceOf(sim.actors.landlord);

  // Isha (member #4) defaults; warp strictly past dueDate + refundAfter.
  await sim.warpTo(firstDue + MODE_A_TIMERS.refundAfter + 1n);
  const failed = await sim.markFailed(potAddress, sim.actors.deployer, 0n);
  assert(failed.cycleTotal === 300_000_000n, "unexpected cycleTotal on failure");

  const [, , , status] = await sim.publicClient.readContract({
    address: potAddress,
    abi: rentPotAbi,
    functionName: "cycleInfo",
    args: [0n],
  });
  assert(Number(status) === CycleStatus.Failed, "cycle 0 should be Failed");

  for (const m of payers) {
    const refunded = await sim.claimRentRefund(potAddress, m, 0n);
    assert(refunded.amount === share, "refund event amount mismatch");
    const balAfter = await sim.balanceOf(m);
    assert(balAfter === balancesBefore.get(m), `payer ${m} did not recover full share`);
  }

  const landlordAfter = await sim.balanceOf(sim.actors.landlord);
  const potBalance = await sim.balanceOf(potAddress);
  assert(landlordAfter === landlordBefore, "landlord should receive 0 on failed cycle");
  assert(potBalance === 0n, "pot balance should be 0 after all refunds claimed");

  return "1 roommate defaulted; cycle marked Failed after refundAfter; 3 payers recovered 100 mUSDC each; landlord got 0";
}
