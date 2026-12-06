import type { RequestHandler } from "express";
import { prisma } from "../config/database.js";
import { AUTH_COOKIE_NAME, AUTH_COOKIE_OPTIONS, AuthService } from "../services/auth-service.js";
import { UserRepository } from "../repositories/user-repository.js";
import { loginSchema, registerSchema } from "../validators/auth.js";
import { AppError } from "../utils/errors.js";
import { z } from "zod";

const authService = new AuthService(new UserRepository(prisma));

export const register: RequestHandler = async (request, response, next) => {
  try {
    const input = registerSchema.parse(request.body);
    const user = await authService.register(input.name, input.email, input.password);
    response.cookie(AUTH_COOKIE_NAME, authService.createSessionToken(user), AUTH_COOKIE_OPTIONS);
    response.status(201).json({ success: true, data: { user: authService.toPublicUser(user) } });
  } catch (error) {
    next(error);
  }
};

export const login: RequestHandler = async (request, response, next) => {
  try {
    const input = loginSchema.parse(request.body);
    const user = await authService.login(input.email, input.password);
    response.cookie(AUTH_COOKIE_NAME, authService.createSessionToken(user), AUTH_COOKIE_OPTIONS);
    response.json({ success: true, data: { user: authService.toPublicUser(user) } });
  } catch (error) {
    next(error);
  }
};

export const logout: RequestHandler = async (request, response) => {
  const token = request.cookies?.[AUTH_COOKIE_NAME];
  if (token) await authService.revokeSessionToken(token);
  response.clearCookie(AUTH_COOKIE_NAME, { ...AUTH_COOKIE_OPTIONS, maxAge: undefined });
  response.json({ success: true, data: { loggedOut: true } });
};

export const me: RequestHandler = (request, response, next) => {
  try {
    if (!request.user) {
      throw new AppError(401, "UNAUTHENTICATED", "Authentication is required.");
    }
    response.json({ success: true, data: { user: request.user } });
  } catch (error) {
    next(error);
  }
};

export const setPassword: RequestHandler = async (request, response, next) => {
  try {
    if (!request.user) throw new AppError(401, "UNAUTHENTICATED", "Authentication is required.");
    const input = z.object({ newPassword: z.string().min(8).max(200), currentPassword: z.string().optional() }).parse(request.body);
    const user = await authService.setPassword(request.user.id, input.newPassword, input.currentPassword);
    response.cookie(AUTH_COOKIE_NAME, authService.createSessionToken(user), AUTH_COOKIE_OPTIONS);
    response.json({ success: true, data: { updated: true } });
  } catch (error) { next(error); }
};
