import { rentPotAbi } from "../../web/lib/abi/RentPot.ts";
import {
  assert,
  assertReverts,
  MODE_A_TIMERS,
  PotStatus,
  secretFromLabel,
  SimHarness,
} from "../lib/harness.ts";

export async function runS8(sim: SimHarness): Promise<string> {
  const created = await sim.createPot({
    memberTarget: 4n,
    cycles: 1n,
    period: MODE_A_TIMERS.period,
    joinLabel: "valid-roommate-secret",
    landlordLabel: "valid-landlord-secret",
  });

  const wrongJoin = secretFromLabel("wrong-roommate-secret");
  const wrongLandlord = secretFromLabel("wrong-landlord-secret");

  await assertReverts(
    () => sim.joinPot(created.potAddress, sim.actors.meera, wrongJoin),
    "wrong roommate join code"
  );
  await assertReverts(
    () => sim.claimLandlord(created.potAddress, sim.actors.landlord, wrongLandlord),
    "wrong landlord invite code"
  );

  // Fill valid roommate slots and claim landlord once.
  await sim.joinPot(created.potAddress, sim.actors.meera, created.joinCode);
  await sim.joinPot(created.potAddress, sim.actors.kabir, created.joinCode);
  await sim.joinPot(created.potAddress, sim.actors.isha, created.joinCode);
  await sim.claimLandlord(
    created.potAddress,
    sim.actors.landlord,
    created.landlordCode
  );

  const status = await sim.publicClient.readContract({
    address: created.potAddress,
    abi: rentPotAbi,
    functionName: "potStatus",
  });
  assert(Number(status) === PotStatus.Active, "pot should be Active");

  // Reused invite codes from an outsider must revert.
  await assertReverts(
    () =>
      sim.claimLandlord(
        created.potAddress,
        sim.actors.stranger,
        created.landlordCode
      ),
    "reused landlord code"
  );
  await assertReverts(
    () => sim.joinPot(created.potAddress, sim.actors.stranger, created.joinCode),
    "reused roommate code after pot is full"
  );

  return "Wrong join/landlord codes and reused invite claims all reverted as expected";
}
