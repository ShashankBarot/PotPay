import {
  assert,
  assertReverts,
  MODE_A_TIMERS,
  SimHarness,
} from "../lib/harness.ts";

export async function runS3(sim: SimHarness): Promise<string> {
  const share = 100_000_000n;

  const { potAddress, firstDue } = await sim.setupFourRoommatePot({
    rentAmount: 400_000_000n,
    cycles: 2n,
    period: MODE_A_TIMERS.period,
  });

  await sim.ensureUsdc(sim.actors.arjun, share);
  await sim.ensureUsdc(sim.actors.meera, share);

  const arjunBefore = await sim.balanceOf(sim.actors.arjun);
  await sim.contribute(potAddress, sim.actors.arjun, share);
  await sim.contribute(potAddress, sim.actors.meera, share);

  // Inside cancel window (< dueDate - cancelWindow): Arjun can withdraw.
  const now = await sim.getTimestamp();
  const cancelDeadline = firstDue - MODE_A_TIMERS.cancelWindow;
  assert(now < cancelDeadline, "expected current time to be inside cancel window");

  await sim.withdraw(potAddress, sim.actors.arjun, share);
  const arjunAfter = await sim.balanceOf(sim.actors.arjun);
  assert(arjunAfter === arjunBefore, "Arjun balance not restored after withdraw");

  // Warp to cancel deadline (>= dueDate - cancelWindow): Meera's withdraw must revert.
  await sim.warpTo(cancelDeadline);
  await assertReverts(
    () => sim.withdraw(potAddress, sim.actors.meera, 50_000_000n),
    "withdraw at/after cancel deadline"
  );

  return "Withdraw inside cancel window succeeded (100 mUSDC returned); withdraw at cancel deadline reverted";
}
