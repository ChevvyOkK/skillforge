import { Body, Controller, Get, HttpCode, Post, Req, Res, UseGuards } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import type { Request, Response } from "express";
import {
  loginSchema,
  registerSchema,
  type AuthResponse,
  type LoginInput,
  type RegisterInput,
} from "@skillforge/shared";
import { ZodValidationPipe } from "../common/zod-validation.pipe";
import { AuthService } from "./auth.service";
import { JwtAuthGuard } from "./jwt-auth.guard";
import { JwtRefreshGuard } from "./jwt-refresh.guard";
import { CurrentUser } from "./current-user.decorator";
import type { RefreshTokenPayload } from "./types";
import { parseTtlMs } from "./ttl.util";

const REFRESH_COOKIE = "refresh_token";
const REFRESH_TTL = process.env.JWT_REFRESH_TTL ?? "30d";

function setRefreshCookie(res: Response, token: string) {
  res.cookie(REFRESH_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/api/auth",
    maxAge: parseTtlMs(REFRESH_TTL),
  });
}

@Controller("auth")
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post("register")
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  async register(
    @Body(new ZodValidationPipe(registerSchema)) body: RegisterInput,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthResponse> {
    const user = await this.auth.register(body);
    const tokens = await this.auth.login(user.id);
    setRefreshCookie(res, tokens.refreshToken);
    return { user: this.auth.toPublicUser(user), accessToken: tokens.accessToken };
  }

  @Post("login")
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async login(
    @Body(new ZodValidationPipe(loginSchema)) body: LoginInput,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthResponse> {
    const user = await this.auth.validateCredentials(body);
    const tokens = await this.auth.login(user.id);
    setRefreshCookie(res, tokens.refreshToken);
    return { user: this.auth.toPublicUser(user), accessToken: tokens.accessToken };
  }

  @Post("refresh")
  @HttpCode(200)
  @UseGuards(JwtRefreshGuard)
  async refresh(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<Pick<AuthResponse, "accessToken">> {
    const payload = req.user as RefreshTokenPayload;
    const rawToken = req.cookies?.[REFRESH_COOKIE] as string;
    const tokens = await this.auth.rotateRefreshToken(payload, rawToken);
    setRefreshCookie(res, tokens.refreshToken);
    return { accessToken: tokens.accessToken };
  }

  @Post("logout")
  @HttpCode(204)
  @UseGuards(JwtRefreshGuard)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const payload = req.user as RefreshTokenPayload;
    await this.auth.logout(payload.jti);
    res.clearCookie(REFRESH_COOKIE, { path: "/api/auth" });
  }

  @Get("me")
  @UseGuards(JwtAuthGuard)
  async me(@CurrentUser() user: { userId: string }): Promise<{ user: AuthResponse["user"] }> {
    const record = await this.auth.findById(user.userId);
    if (!record) {
      throw new Error("User not found");
    }
    return { user: this.auth.toPublicUser(record) };
  }
}
