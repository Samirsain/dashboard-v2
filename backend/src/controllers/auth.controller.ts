import type { Request, Response } from "express";
import { asyncHandler } from "../utils/asyncHandler";
import { ok } from "../utils/response";
import { authService } from "../services/auth.service";
import { usersService } from "../services/users.service";
import type { LoginInput } from "../validation/auth.schema";

export const authController = {
  login: asyncHandler(async (req: Request, res: Response) => {
    const { identifier, password } = req.body as LoginInput;
    const result = await authService.login(identifier, password);
    ok(res, result);
  }),

  me: asyncHandler(async (req: Request, res: Response) => {
    const user = await usersService.getById(req.user!.sub);
    ok(res, user);
  }),
};
