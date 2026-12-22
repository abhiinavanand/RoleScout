import type { Request, RequestHandler } from "express";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { NotificationService, notificationPreferencesSchema } from "../services/notification-service.js";
import { AppError } from "../utils/errors.js";

const service = new NotificationService();
const idSchema = z.string().min(1).max(100);
function owner(request: Request) {
  if (!request.user) throw new AppError(401, "UNAUTHENTICATED", "Authentication is required.");
  return request.user.id;
}
function safeError(error: unknown) {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2021"
    ? new AppError(503, "NOTIFICATIONS_UNAVAILABLE", "Notifications require the database migration.") : error;
}
const handle = (action: (request: Request) => Promise<unknown>): RequestHandler => async (request, response, next) => {
  try { response.json({ success: true, data: await action(request) }); }
  catch (error) { next(safeError(error)); }
};
export const notificationController = {
  list: handle((request) => service.list(owner(request), z.coerce.number().int().min(1).max(10000).default(1).parse(request.query.page))),
  preferences: handle((request) => service.preferences(owner(request))),
  save: handle((request) => service.savePreferences(owner(request), notificationPreferencesSchema.parse(request.body))),
  read: handle((request) => service.update(owner(request), idSchema.parse(request.params.id), false)),
  readAll: handle((request) => service.update(owner(request), null, false)),
  dismiss: handle((request) => service.update(owner(request), idSchema.parse(request.params.id), true)),
  digest: handle((request) => service.digest(owner(request), z.enum(["daily", "weekly"]).parse(request.query.frequency))),
};
