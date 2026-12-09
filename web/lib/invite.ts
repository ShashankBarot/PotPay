import { bytesToHex, encodePacked, keccak256, pad, toHex } from "viem";

/**
 * Generates a cryptographically random 32-byte hex secret (`0x` + 64 hex chars).
 */
export function generateRandomBytes32(): `0x${string}` {
  const bytes = new Uint8Array(32);
  if (typeof globalThis.crypto !== "undefined" && globalThis.crypto.getRandomValues) {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 32; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return bytesToHex(bytes);
}

/**
 * Deterministic 32-byte secret derived from a human-readable seed (for mock fixtures only).
 */
export function deterministicBytes32(seedLabel: string): `0x${string}` {
  return pad(toHex(seedLabel), { size: 32 });
}

/**
 * Matches RentPot.sol: `keccak256(abi.encodePacked(bytes32 code))`.
 */
export function hashInviteSecret(secretBytes32: `0x${string}`): `0x${string}` {
  return keccak256(secretBytes32);
}

/**
 * Hashes landlord display name + random 32-byte salt off-chain.
 * Only the resulting bytes32 hash is stored on-chain in RentParams.landlordNameHash.
 */
export function hashLandlordName(
  landlordName: string,
  salt: `0x${string}`
): `0x${string}` {
  return keccak256(
    encodePacked(["string", "bytes32"], [landlordName.trim(), salt])
  );
}

/**
 * Verifies the name and salt carried in a landlord invite link against on-chain landlordNameHash.
 */
export function verifyLandlordName(
  landlordName: string,
  salt: `0x${string}`,
  expectedHash: `0x${string}`
): boolean {
  if (!landlordName.trim() || !/^0x[0-9a-fA-F]{64}$/.test(salt)) {
    return false;
  }
  return (
    hashLandlordName(landlordName, salt).toLowerCase() ===
    expectedHash.toLowerCase()
  );
}

/**
 * Hashes a deposit deduction reason note in the browser; only the hash sits on-chain.
 */
export function hashReasonNote(note: string): `0x${string}` {
  return keccak256(encodePacked(["string"], [note.trim()]));
}

export interface InviteBundle {
  joinSecret: `0x${string}`;
  joinCodeHash: `0x${string}`;
  landlordSecret: `0x${string}`;
  landlordCodeHash: `0x${string}`;
  landlordSalt: `0x${string}`;
  landlordNameHash: `0x${string}`;
}

export function createInviteBundle(landlordName: string): InviteBundle {
  const joinSecret = generateRandomBytes32();
  const landlordSecret = generateRandomBytes32();
  const landlordSalt = generateRandomBytes32();

  return {
    joinSecret,
    joinCodeHash: hashInviteSecret(joinSecret),
    landlordSecret,
    landlordCodeHash: hashInviteSecret(landlordSecret),
    landlordSalt,
    landlordNameHash: hashLandlordName(landlordName, landlordSalt),
  };
}

export function buildRoommateInvitePath(
  potId: string,
  joinSecret: `0x${string}`
): string {
  return `/join?pot=${encodeURIComponent(potId)}&role=roommate&code=${encodeURIComponent(joinSecret)}`;
}

export function buildLandlordInvitePath(params: {
  potId: string;
  landlordSecret: `0x${string}`;
  landlordName: string;
  landlordSalt: `0x${string}`;
}): string {
  return `/join?pot=${encodeURIComponent(params.potId)}&role=landlord&code=${encodeURIComponent(params.landlordSecret)}&landlordName=${encodeURIComponent(params.landlordName.trim())}&landlordSalt=${encodeURIComponent(params.landlordSalt)}`;
}
