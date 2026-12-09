import {
  assert,
  MODE_A_TIMERS,
  SimHarness,
} from "../lib/harness.ts";

export async function runS4(sim: SimHarness): Promise<string> {
  const rentAmount = 400_000_000n;
  const share = 100_000_000n;

  const { potAddress, firstDue, members } = await sim.setupFourRoommatePot({
    rentAmount,
    cycles: 1n,
    period: MODE_A_TIMERS.period,
  });

  for (const m of members) {
    await sim.ensureUsdc(m, share);
  }

  for (const m of members.slice(0, 3)) {
    await sim.contribute(potAddress, m, share);
  }

  // Last share lands strictly after dueDate + grace, before dueDate + refundAfter.
  await sim.warpTo(firstDue + MODE_A_TIMERS.grace + 1n);
  await sim.contribute(potAddress, members[3], share);

  const landlordBefore = await sim.balanceOf(sim.actors.landlord);
  const released = await sim.release(potAddress, sim.actors.deployer, 0n);
  const landlordAfter = await sim.balanceOf(sim.actors.landlord);

  assert(released.late === true, "expected late=true when funded after grace");
  assert(released.amount === rentAmount, "released amount mismatch");
  assert(landlordAfter - landlordBefore === rentAmount, "landlord payout mismatch");

  return "Final share funded after grace; release succeeded with 400 mUSDC payout and late=true receipt flag";
}
