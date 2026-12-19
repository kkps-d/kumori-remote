export type Account = {
  accountId: string;
  username: string;
  role: "admin" | "user";
  enabled: boolean;
  playerId?: string;
};
export type Session = { account: Account; csrfToken: string };
export type Display = { width: number; height: number; fps: number };
export type Game = {
  softwareId: string;
  softwareVersion: string;
  softwareName: string;
  description: string;
  launchDefaults: Display;
  catalogRevision: string;
  available: boolean;
  coverUrl?: string;
};
export type Workload = {
  streamReady: boolean;
  streamUnavailableReason?: string;
  workloadId: string;
  softwareId: string;
  softwareVersion?: string;
  state?: string;
  status: string;
  desired: string;
  display?: Display;
  stale: boolean;
  updatedAt?: string;
  createdAt: string;
};
export type ObservedWorkload = {
  workloadId: string;
  userId: string;
  softwareId: string;
  softwareVersion: string;
  state: string;
  display: Display;
  reason?: string;
  diagnostic?: string;
  createdAt: string;
  updatedAt: string;
};
export type Check = { ready: boolean; reason?: string };
export type Report = {
  observedAt: string;
  sampleIntervalSeconds: number;
  cpuCores: number;
  cpuPercent: number | null;
  memoryTotalBytes: number | null;
  memoryAvailableBytes: number | null;
  playerStorage: { totalBytes: number; availableBytes: number; error?: string };
  dockerStorage: { totalBytes: number; availableBytes: number; error?: string };
  gpus: {
    pci: string;
    name: string;
    vendor: string;
    ready: boolean;
    utilizationPercent: number | null;
    memoryTotalBytes: number | null;
    memoryUsedBytes: number | null;
    error?: string;
  }[];
  checks: Record<string, Check>;
};
export type Authority = {
  authority: { authorityId: string; kind: string; stateId: string; enabled: boolean } | null;
  connected: boolean;
  synchronized: boolean;
  ready: boolean;
  observation: {
    observedAt: string;
    inventoryReceivedAt: string;
    inventory: Check;
    report: Report | null;
    catalogStatus: { revision?: string; available: boolean; observedAt?: string; reason?: string };
    users: Record<string, { userId: string; displayName: string; archived: boolean }> | null;
    workloads: Record<string, ObservedWorkload> | null;
    recoveryFault?: string;
  };
};
export type Intent = {
  intentId: string;
  accountId: string;
  userId: string;
  softwareId: string;
  requestedWorkloadId: string;
  actualWorkloadId?: string;
  desired: string;
  status: string;
  createdAt: string;
};
