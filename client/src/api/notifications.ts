import { apiRequest } from "./client";

export type Notification = { id: string; category: string; title: string; body: string; destination: string; createdAt: string; readAt: string | null };
export type NotificationPreferences = { newJobs: boolean; minScore: number; searchUpdates: boolean; applicationReminders: boolean; resumeUpdates: boolean; digestFrequency: "off" | "daily" | "weekly" };
export type NotificationPage = { items: Notification[]; total: number; unread: number; page: number; totalPages: number };
export const listNotifications = (page = 1) => apiRequest<NotificationPage>(`/notifications?page=${page}`);
export const readNotification = (id: string) => apiRequest<{ updated: number }>(`/notifications/${encodeURIComponent(id)}/read`, { method: "POST" });
export const readAllNotifications = () => apiRequest<{ updated: number }>("/notifications/read-all", { method: "POST" });
export const dismissNotification = (id: string) => apiRequest<{ updated: number }>(`/notifications/${encodeURIComponent(id)}`, { method: "DELETE" });
export const getNotificationPreferences = () => apiRequest<NotificationPreferences>("/notifications/preferences");
export const saveNotificationPreferences = (input: NotificationPreferences) => apiRequest<NotificationPreferences>("/notifications/preferences", { method: "PUT", body: JSON.stringify(input) });
export const previewDigest = (frequency: "daily" | "weekly") => apiRequest<{ items: Notification[]; matches: Array<{ id: string; title: string; company: string; score: number }>; deliveryEnabled: false }>(`/notifications/digest?frequency=${frequency}`);
