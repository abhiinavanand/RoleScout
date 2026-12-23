import type { RequestHandler } from "express";
import { env } from "../config/env.js";
import { getAiUsage } from "../services/ai-usage.js";
import { AppError } from "../utils/errors.js";
import { prisma } from "../config/database.js";
import { getAccountProviderUsage } from "../services/provider-quota-service.js";

export const getIntegrationStatus: RequestHandler = async (request, response, next) => {
  try {
    if (!request.user) throw new AppError(401, "UNAUTHENTICATED", "Authentication is required.");
    const provider = env.RESUME_AI_PROVIDER;
    const configured = provider !== "none" && Boolean(provider === "openai" ? env.OPENAI_API_KEY : env.GEMINI_API_KEY);
    const [resumeUsage, jobUsage, applicationUsage, locationCount, account, discoveryUsage] = await Promise.all([getAiUsage("resume"), getAiUsage("job"), getAiUsage("application"), prisma.geoLocation.count(), prisma.user.findUnique({ where: { id: request.user.id }, select: { defaultCountryCode: true } }), getAccountProviderUsage(request.user.id)]);
    response.json({ success: true, data: {
      discovery: discoveryUsage,
      ai: {
        provider, configured, model: provider === "openai" ? env.OPENAI_MODEL : provider === "gemini" ? env.GEMINI_MODEL : null,
        missingConfiguration: configured || provider === "none" ? [] : [provider === "openai" ? "OPENAI_API_KEY" : "GEMINI_API_KEY"],
        jobAnalysisEnabled: env.AI_JOB_ANALYSIS_ENABLED,
        resume: { ...resumeUsage, dailyLimit: env.AI_RESUME_DAILY_REQUEST_LIMIT, remaining: Math.max(0, env.AI_RESUME_DAILY_REQUEST_LIMIT - resumeUsage.requests) },
        job: { ...jobUsage, dailyLimit: env.AI_JOB_DAILY_REQUEST_LIMIT, remaining: Math.max(0, env.AI_JOB_DAILY_REQUEST_LIMIT - jobUsage.requests) },
        application: { ...applicationUsage, dailyLimit: env.AI_APPLICATION_DAILY_REQUEST_LIMIT, remaining: Math.max(0, env.AI_APPLICATION_DAILY_REQUEST_LIMIT - applicationUsage.requests) },
      },
      locations: { configured: locationCount > 0, count: locationCount, source: "local GeoNames", defaultCountryCode: account?.defaultCountryCode ?? null, missingConfiguration: [] },
    } });
  } catch (error) { next(error); }
};
