import type { RequestHandler } from "express";
import { z } from "zod";
import { EmailApplicationService } from "../services/email-application-service.js";
import { AppError } from "../utils/errors.js";

const service = new EmailApplicationService();
const jobParams = z.object({ jobId: z.string().min(1).max(100) });
const draftInput = z.object({ subject: z.string().trim().min(1).max(200), emailBody: z.string().trim().min(1).max(12000), coverLetter: z.string().trim().min(1).max(12000), resumeId: z.string().min(1).max(100).nullable() });
const generateInput = z.object({ resumeId: z.string().min(1).max(100).nullable().default(null) });
const sendInput = z.object({ confirmed: z.literal(true), recipientEmail: z.email() });

export const getEmailApplication: RequestHandler = async (request, response, next) => {
  try { if (!request.user) throw new AppError(401, "UNAUTHENTICATED", "Authentication is required."); const { jobId } = jobParams.parse(request.params); response.json({ success: true, data: await service.getForJob(request.user.id, jobId) }); }
  catch (error) { next(error); }
};
export const generateEmailApplication: RequestHandler = async (request, response, next) => {
  try { if (!request.user) throw new AppError(401, "UNAUTHENTICATED", "Authentication is required."); const { jobId } = jobParams.parse(request.params); const { resumeId } = generateInput.parse(request.body); response.status(201).json({ success: true, data: { draft: await service.generate(request.user.id, jobId, resumeId) } }); }
  catch (error) { next(error); }
};
export const updateEmailApplication: RequestHandler = async (request, response, next) => {
  try { if (!request.user) throw new AppError(401, "UNAUTHENTICATED", "Authentication is required."); const { jobId } = jobParams.parse(request.params); const input = draftInput.parse(request.body); response.json({ success: true, data: { draft: await service.update(request.user.id, jobId, input) } }); }
  catch (error) { next(error); }
};
export const sendEmailApplication: RequestHandler = async (request, response, next) => {
  try { if (!request.user) throw new AppError(401, "UNAUTHENTICATED", "Authentication is required."); const { jobId } = jobParams.parse(request.params); const input = sendInput.parse(request.body); response.json({ success: true, data: { draft: await service.send(request.user.id, jobId, input) } }); }
  catch (error) { next(error); }
};
