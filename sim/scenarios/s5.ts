import { depositEscrowAbi } from "../../web/lib/abi/DepositEscrow.ts";
import {
  assert,
  EscrowStatus,
  MODE_A_TIMERS,
  SimHarness,
} from "../lib/harness.ts";

export async function runS5(sim: SimHarness): Promise<string> {
  const depositAmount = 800_000_000n;
  const depositShare = 200_000_000n;

  const { potAddress, escrowAddress, leaseEnd, members } =
    await sim.setupFourRoommatePot({
      rentAmount: 400_000_000n,
      cycles: 1n,
      period: MODE_A_TIMERS.period,
      depositAmount,
    });

  const beforeMap = new Map<string, bigint>();
  for (const m of members) {
    await sim.ensureUsdc(m, depositShare);
    beforeMap.set(m, await sim.balanceOf(m));
    const paid = await sim.deposit(potAddress, escrowAddress, m);
    assert(paid === depositShare, "deposit share mismatch");
  }

  // Warp strictly past leaseEnd + claimWindow with no landlord proposal.
  await sim.warpTo(leaseEnd + MODE_A_TIMERS.claimWindow + 1n);
  await sim.claimFullRefund(escrowAddress, sim.actors.arjun);

  const status = await sim.publicClient.readContract({
    address: escrowAddress,
    abi: depositEscrowAbi,
    functionName: "status",
  });
  assert(Number(status) === EscrowStatus.Settled, "escrow should be Settled");

  for (const m of members) {
    await sim.claimEscrowRefund(escrowAddress, m);
    const after = await sim.balanceOf(m);
    assert(after === beforeMap.get(m), `tenant ${m} did not receive full deposit refund`);
  }

  assert((await sim.balanceOf(escrowAddress)) === 0n, "escrow balance should be 0");

  return "All 4 tenants deposited 200 mUSDC each; no proposal in claimWindow; full 800 mUSDC refunded";
}
