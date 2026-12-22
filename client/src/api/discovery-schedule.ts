import { apiRequest } from "./client";

export type DiscoveryPreferences = { targetRoles: string[]; locations: string[]; experienceLevels: Array<"entry" | "mid" | "senior"> };
export type DiscoverySettings = {
  enabled: boolean; paused: boolean; cadence: "daily" | "three_days" | "weekly";
  preferences: DiscoveryPreferences; nextRunAt: string | null; lastRunAt: string | null;
  lastStatus: string | null; newJobs: number; searchStatuses: string[]; discoveryPaused: boolean; updatedAt: string;
};
export type DiscoveryInput = Pick<DiscoverySettings, "enabled" | "paused" | "cadence" | "preferences">;
export const getDiscoverySettings = () => apiRequest<DiscoverySettings | null>("/settings/discovery");
export const saveDiscoverySettings = (input: DiscoveryInput) => apiRequest<DiscoverySettings>("/settings/discovery", { method: "PUT", body: JSON.stringify(input) });
export const runDiscovery = () => apiRequest<DiscoverySettings>("/settings/discovery/run", { method: "POST" });
