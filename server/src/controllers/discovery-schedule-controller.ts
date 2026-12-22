import type { RequestHandler } from "express";
import { Prisma } from "@prisma/client";
import { DiscoveryScheduleService, scheduleInputSchema } from "../services/discovery-schedule-service.js";
import { AppError } from "../utils/errors.js";

const service = new DiscoveryScheduleService();
function scheduleError(error: unknown): unknown {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2021"
    ? new AppError(503, "SCHEDULE_MIGRATION_REQUIRED", "Discovery scheduling requires the database migration.")
    : error;
}
function userId(request: Parameters<RequestHandler>[0]): string {
  if (!request.user) throw new AppError(401, "UNAUTHENTICATED", "Authentication is required.");
  return request.user.id;
}
export const discoveryScheduleController: Record<"get" | "save" | "run", RequestHandler> = {
  get: async (request, response, next) => {
    try { response.json({ success: true, data: await service.get(userId(request)) }); }
    catch (error) { next(scheduleError(error)); }
  },
  save: async (request, response, next) => {
    try { response.json({ success: true, data: await service.save(userId(request), scheduleInputSchema.parse(request.body)) }); }
    catch (error) { next(scheduleError(error)); }
  },
  run: async (request, response, next) => {
    try { const id = userId(request); await service.run(id); response.json({ success: true, data: await service.get(id) }); }
    catch (error) { next(scheduleError(error)); }
  },
};
