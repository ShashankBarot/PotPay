import { rentPotAbi } from "../../web/lib/abi/RentPot.ts";
import {
  assert,
  MODE_A_TIMERS,
  PotStatus,
  SimHarness,
} from "../lib/harness.ts";

export async function runS9(sim: SimHarness): Promise<string> {
  // Indivisible in 6-decimal base units across 3 members: 100_000_001 = 33_333_335 + 33_333_333 + 33_333_333
  const rentAmount = 100_000_001n;
  const memberTarget = 3n;

  const created = await sim.createPot({
    rentAmount,
    memberTarget,
    cycles: 1n,
    period: MODE_A_TIMERS.period,
    depositAmount: 100_000_001n,
  });

  const members = [sim.actors.arjun, sim.actors.meera, sim.actors.kabir];
  await sim.joinPot(created.potAddress, sim.actors.meera, created.joinCode);
  await sim.joinPot(created.potAddress, sim.actors.kabir, created.joinCode);
  await sim.claimLandlord(
    created.potAddress,
    sim.actors.landlord,
    created.landlordCode
  );

  const shares = await Promise.all(
    members.map((m) =>
      sim.publicClient.readContract({
        address: created.potAddress,
        abi: rentPotAbi,
        functionName: "shareOf",
        args: [m, rentAmount],
      })
    )
  );

  assert(shares[0] === 33_333_335n, `creator share mismatch: ${shares[0]}`);
  assert(shares[1] === 33_333_333n, `member2 share mismatch: ${shares[1]}`);
  assert(shares[2] === 33_333_333n, `member3 share mismatch: ${shares[2]}`);
  assert(
    shares[0] + shares[1] + shares[2] === rentAmount,
    "shares do not sum exactly to rentAmount"
  );

  for (let i = 0; i < members.length; i += 1) {
    await sim.ensureUsdc(members[i], shares[i]);
    await sim.contribute(created.potAddress, members[i], shares[i]);
  }

  const landlordBefore = await sim.balanceOf(sim.actors.landlord);
  await sim.warpTo(created.firstDue);
  const released = await sim.release(created.potAddress, sim.actors.deployer, 0n);
  const landlordAfter = await sim.balanceOf(sim.actors.landlord);

  const potStatus = await sim.publicClient.readContract({
    address: created.potAddress,
    abi: rentPotAbi,
    functionName: "potStatus",
  });

  assert(released.amount === rentAmount, "released amount mismatch");
  assert(landlordAfter - landlordBefore === rentAmount, "landlord payout mismatch");
  assert(Number(potStatus) === PotStatus.Completed, "pot should be Completed");
  assert((await sim.balanceOf(created.potAddress)) === 0n, "pot balance should be 0");

  return "100_000_001 base units / 3 = 33_333_335 + 33_333_333 + 33_333_333 = exact 100_000_001 paid";
}
