import { inrToUsdc } from "./rate";

export type PotStatus = "Draft" | "Active" | "Completed";
export type CycleStatus = "Open" | "Funded" | "Released" | "Failed";
export type MemberContributionStatus = "Paid" | "Partial" | "Pending" | "Withdrawn";

export interface PotMember {
  id: string;
  name: string;
  email: string;
  shareInr: number;
  contributedInr: number;
  status: MemberContributionStatus;
  paidAtLabel?: string;
  isCreator?: boolean;
}

export interface PotReceipt {
  id: string;
  receiptNumber: string;
  potId: string;
  potName: string;
  cycleNumber: number;
  totalCycles: number;
  amountInr: number;
  amountUsdc: number;
  networkFeeInr: number;
  landlordName: string;
  landlordEmailVerified: boolean;
  landlordAddress: string;
  payers: { name: string; shareInr: number }[];
  releasedAtLabel: string;
  dueDateLabel: string;
  late: boolean;
  txRef: string;
  chainName: string;
  explorerUrl: string;
}

export interface RentPotMock {
  id: string;
  name: string;
  addressLine: string;
  status: PotStatus;
  cycleNumber: number;
  totalCycles: number;
  cycleStatus: CycleStatus;
  rentInr: number;
  depositInr: number;
  dueDateLabel: string;
  countdownLabel: string;
  cancelWindowLabel: string;
  cancelOpen: boolean;
  graceLabel: string;
  lateFlag: boolean;
  demoTimers: boolean;
  landlordName: string;
  landlordClaimed: boolean;
  landlordEmailVerified: boolean;
  memberTarget: number;
  members: PotMember[];
  roommateInviteCode: string;
  landlordInviteCode: string;
  latestReceiptId?: string;
}

export const INITIAL_MOCK_POTS: RentPotMock[] = [
  {
    id: "indiranagar-4bhk",
    name: "Indiranagar 4BHK",
    addressLine: "12th Main, HAL 2nd Stage, Bengaluru",
    status: "Active",
    cycleNumber: 3,
    totalCycles: 12,
    cycleStatus: "Open",
    rentInr: 32000,
    depositInr: 64000,
    dueDateLabel: "10 Dec 2026",
    countdownLabel: "Next release in 00:42",
    cancelWindowLabel: "Cancel open for 18h 20m",
    cancelOpen: true,
    graceLabel: "30s grace (Demo timers)",
    lateFlag: false,
    demoTimers: true,
    landlordName: "Mr. Rao",
    landlordClaimed: true,
    landlordEmailVerified: true,
    memberTarget: 4,
    members: [
      {
        id: "arjun",
        name: "Arjun Nair",
        email: "arjun@potpay.example",
        shareInr: 8000,
        contributedInr: 8000,
        status: "Paid",
        paidAtLabel: "08 Dec, 19:12",
        isCreator: true,
      },
      {
        id: "meera",
        name: "Meera Krishnan",
        email: "meera@potpay.example",
        shareInr: 8000,
        contributedInr: 8000,
        status: "Paid",
        paidAtLabel: "08 Dec, 20:45",
      },
      {
        id: "kabir",
        name: "Kabir Sen",
        email: "kabir@potpay.example",
        shareInr: 8000,
        contributedInr: 8000,
        status: "Paid",
        paidAtLabel: "09 Dec, 08:15",
      },
      {
        id: "isha",
        name: "Isha Patel",
        email: "isha@potpay.example",
        shareInr: 8000,
        contributedInr: 0,
        status: "Pending",
      },
    ],
    roommateInviteCode: "RM-IND-402",
    landlordInviteCode: "LL-RAO-908",
    latestReceiptId: "rcp-indiranagar-c2",
  },
  {
    id: "koramangala-2bhk",
    name: "Koramangala 2BHK",
    addressLine: "4th Block, Koramangala, Bengaluru",
    status: "Active",
    cycleNumber: 2,
    totalCycles: 6,
    cycleStatus: "Released",
    rentInr: 18000,
    depositInr: 36000,
    dueDateLabel: "05 Dec 2026",
    countdownLabel: "Released on time",
    cancelWindowLabel: "Cycle settled",
    cancelOpen: false,
    graceLabel: "24h grace",
    lateFlag: false,
    demoTimers: false,
    landlordName: "Mrs. Kulkarni",
    landlordClaimed: true,
    landlordEmailVerified: true,
    memberTarget: 2,
    members: [
      {
        id: "arjun",
        name: "Arjun Nair",
        email: "arjun@potpay.example",
        shareInr: 9000,
        contributedInr: 9000,
        status: "Paid",
        paidAtLabel: "04 Dec, 11:05",
        isCreator: true,
      },
      {
        id: "dev",
        name: "Dev Menon",
        email: "dev@potpay.example",
        shareInr: 9000,
        contributedInr: 9000,
        status: "Paid",
        paidAtLabel: "04 Dec, 16:40",
      },
    ],
    roommateInviteCode: "RM-KOR-215",
    landlordInviteCode: "LL-KUL-611",
    latestReceiptId: "rcp-koramangala-c2",
  },
  {
    id: "hsr-studio",
    name: "HSR Sector 2 Loft",
    addressLine: "27th Main Road, HSR Layout, Bengaluru",
    status: "Active",
    cycleNumber: 1,
    totalCycles: 11,
    cycleStatus: "Funded",
    rentInr: 21000,
    depositInr: 42000,
    dueDateLabel: "08 Dec 2026",
    countdownLabel: "Ready for release",
    cancelWindowLabel: "Cancel closed",
    cancelOpen: false,
    graceLabel: "Grace elapsed",
    lateFlag: true,
    demoTimers: true,
    landlordName: "Mr. Rao",
    landlordClaimed: true,
    landlordEmailVerified: true,
    memberTarget: 3,
    members: [
      {
        id: "arjun",
        name: "Arjun Nair",
        email: "arjun@potpay.example",
        shareInr: 7000,
        contributedInr: 7000,
        status: "Paid",
        paidAtLabel: "07 Dec, 14:20",
        isCreator: true,
      },
      {
        id: "isha",
        name: "Isha Patel",
        email: "isha@potpay.example",
        shareInr: 7000,
        contributedInr: 7000,
        status: "Paid",
        paidAtLabel: "08 Dec, 09:00",
      },
      {
        id: "rohan",
        name: "Rohan Verma",
        email: "rohan@potpay.example",
        shareInr: 7000,
        contributedInr: 7000,
        status: "Paid",
        paidAtLabel: "08 Dec, 22:14",
      },
    ],
    roommateInviteCode: "RM-HSR-774",
    landlordInviteCode: "LL-RAO-331",
    latestReceiptId: "rcp-hsr-c1",
  },
];

export const INITIAL_MOCK_RECEIPTS: PotReceipt[] = [
  {
    id: "rcp-indiranagar-c2",
    receiptNumber: "RCP-2026-002",
    potId: "indiranagar-4bhk",
    potName: "Indiranagar 4BHK",
    cycleNumber: 2,
    totalCycles: 12,
    amountInr: 32000,
    amountUsdc: inrToUsdc(32000),
    networkFeeInr: 0,
    landlordName: "Mr. Rao",
    landlordEmailVerified: true,
    landlordAddress: "0xD4097C18A3229E0154B2C887E3104F6291A07D22",
    payers: [
      { name: "Arjun Nair", shareInr: 8000 },
      { name: "Meera Krishnan", shareInr: 8000 },
      { name: "Kabir Sen", shareInr: 8000 },
      { name: "Isha Patel", shareInr: 8000 },
    ],
    releasedAtLabel: "10 Nov 2026, 09:00 IST",
    dueDateLabel: "10 Nov 2026",
    late: false,
    txRef: "0x94c2e10a77b3f821",
    chainName: "Base Sepolia",
    explorerUrl: "https://sepolia.basescan.org/tx/0x94c2e10a77b3f821",
  },
  {
    id: "rcp-koramangala-c2",
    receiptNumber: "RCP-2026-019",
    potId: "koramangala-2bhk",
    potName: "Koramangala 2BHK",
    cycleNumber: 2,
    totalCycles: 6,
    amountInr: 18000,
    amountUsdc: inrToUsdc(18000),
    networkFeeInr: 0,
    landlordName: "Mrs. Kulkarni",
    landlordEmailVerified: true,
    landlordAddress: "0xE1120A94F8120B7732C4091D88A15E402B71C930",
    payers: [
      { name: "Arjun Nair", shareInr: 9000 },
      { name: "Dev Menon", shareInr: 9000 },
    ],
    releasedAtLabel: "05 Dec 2026, 09:01 IST",
    dueDateLabel: "05 Dec 2026",
    late: false,
    txRef: "0x41a8d39c112f0b74",
    chainName: "Base Sepolia",
    explorerUrl: "https://sepolia.basescan.org/tx/0x41a8d39c112f0b74",
  },
  {
    id: "rcp-hsr-c1",
    receiptNumber: "RCP-2026-021",
    potId: "hsr-studio",
    potName: "HSR Sector 2 Loft",
    cycleNumber: 1,
    totalCycles: 11,
    amountInr: 21000,
    amountUsdc: inrToUsdc(21000),
    networkFeeInr: 0,
    landlordName: "Mr. Rao",
    landlordEmailVerified: true,
    landlordAddress: "0xD4097C18A3229E0154B2C887E3104F6291A07D22",
    payers: [
      { name: "Arjun Nair", shareInr: 7000 },
      { name: "Isha Patel", shareInr: 7000 },
      { name: "Rohan Verma", shareInr: 7000 },
    ],
    releasedAtLabel: "08 Dec 2026, 22:15 IST",
    dueDateLabel: "08 Dec 2026",
    late: true,
    txRef: "0x7f19b20c64e5a083",
    chainName: "Anvil (Local)",
    explorerUrl: "http://127.0.0.1:8545/?tx=0x7f19b20c64e5a083",
  },
];
