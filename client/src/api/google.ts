import { apiRequest } from "./client";

export type GoogleConnectionStatus = {
  signInConfigured: boolean;
  gmailConfigured: boolean;
  gmail: { connected: boolean; email: string | null; needsReconnect: boolean };
  google: { linked: boolean; email: string | null };
};
export const getGoogleAuthStatus = () => apiRequest<{ configured: boolean }>("/auth/google/status");
export const getGoogleConnections = () => apiRequest<GoogleConnectionStatus>("/gmail/status");
export const disconnectGmail = () => apiRequest<{ disconnected: boolean; revocationConfirmed: boolean }>("/gmail/connection", { method: "DELETE" });
export const unlinkGoogle = () => apiRequest<{ disconnected: boolean }>("/auth/google/link", { method: "DELETE" });
export const setPassword = (input: { currentPassword?: string; newPassword: string }) => apiRequest<{ updated: boolean }>("/auth/password", { method: "POST", body: JSON.stringify(input) });
