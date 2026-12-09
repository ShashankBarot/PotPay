import { rentPotAbi } from "../../web/lib/abi/RentPot.ts";
import {
  assert,
  MODE_A_TIMERS,
  PotStatus,
  SimHarness,
} from "../lib/harness.ts";

export async function runS1(sim: SimHarness): Promise<string> {
  const rentAmount = 400_000_000n; // 400 mUSDC (₹32,000)
  const share = 100_000_000n;
  const cycles = 3n;

  const { potAddress, firstDue, members } = await sim.setupFourRoommatePot({
    rentAmount,
    cycles,
    period: MODE_A_TIMERS.period,
  });

  for (const m of members) {
    await sim.ensureUsdc(m, share * cycles);
  }

  const landlordBefore = await sim.balanceOf(sim.actors.landlord);

  for (let k = 0n; k < cycles; k += 1n) {
    for (const m of members) {
      await sim.contribute(potAddress, m, share);
    }
    const dueDate = firstDue + k * MODE_A_TIMERS.period;
    await sim.warpTo(dueDate);
    const released = await sim.release(potAddress, sim.actors.deployer, k);
    assert(released.receiptId === k + 1n, `expected receiptId ${k + 1n}`);
    assert(released.amount === rentAmount, "released amount mismatch");
    assert(released.late === false, `cycle ${k} should not be late`);
  }

  const landlordAfter = await sim.balanceOf(sim.actors.landlord);
  assert(
    landlordAfter - landlordBefore === rentAmount * cycles,
    "landlord total payout mismatch"
  );

  const [potStatus, receiptCount, potBalance] = await Promise.all([
    sim.publicClient.readContract({
      address: potAddress,
      abi: rentPotAbi,
      functionName: "potStatus",
    }),
    sim.publicClient.readContract({
      address: potAddress,
      abi: rentPotAbi,
      functionName: "receiptCount",
    }),
    sim.balanceOf(potAddress),
  ]);

  assert(Number(potStatus) === PotStatus.Completed, "pot should be Completed");
  assert(receiptCount === 3n, "expected 3 receipts");
  assert(potBalance === 0n, "pot token balance should be 0");

  return "4 roommates x 3x30d cycles: 3 on-time releases, 3 receipts, 1,200 mUSDC paid to landlord";
}
