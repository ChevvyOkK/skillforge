import { randomUUID } from "node:crypto";
import {
  ConflictException,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import { JwtService, type JwtSignOptions } from "@nestjs/jwt";
import bcrypt from "bcryptjs";
import type { RegisterInput, LoginInput, PublicUser } from "@skillforge/shared";
import { PrismaService } from "../prisma/prisma.service";
import { parseTtlMs } from "./ttl.util";
import type { RefreshTokenPayload } from "./types";

const ACCESS_TTL = (process.env.JWT_ACCESS_TTL ?? "15m") as Extract<JwtSignOptions["expiresIn"], string>;
const REFRESH_TTL = process.env.JWT_REFRESH_TTL ?? "30d";

type TokenPair = {
  accessToken: string;
  refreshToken: string;
  refreshTokenExpiresAt: Date;
};

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
  ) {}

  toPublicUser(user: { id: string; name: string; email: string; createdAt: Date }): PublicUser {
    return {
      id: user.id,
      name: user.name,
      email: user.email,
      createdAt: user.createdAt.toISOString(),
    };
  }

  async register(input: RegisterInput) {
    const existing = await this.prisma.user.findUnique({ where: { email: input.email } });
    if (existing) {
      throw new ConflictException("Email already registered");
    }

    const passwordHash = await bcrypt.hash(input.password, 12);
    const user = await this.prisma.user.create({
      data: { name: input.name, email: input.email, passwordHash },
    });

    return user;
  }

  async validateCredentials(input: LoginInput) {
    const user = await this.prisma.user.findUnique({ where: { email: input.email } });
    if (!user) {
      throw new UnauthorizedException("Invalid email or password");
    }
    const valid = await bcrypt.compare(input.password, user.passwordHash);
    if (!valid) {
      throw new UnauthorizedException("Invalid email or password");
    }
    return user;
  }

  private async prepareTokenPair(userId: string) {
    const jti = randomUUID();
    const refreshTtlMs = parseTtlMs(REFRESH_TTL);

    const accessToken = this.jwt.sign(
      { sub: userId, type: "access" },
      { secret: process.env.JWT_ACCESS_SECRET, expiresIn: ACCESS_TTL },
    );
    const refreshToken = this.jwt.sign(
      { sub: userId, jti, type: "refresh" },
      { secret: process.env.JWT_REFRESH_SECRET, expiresIn: refreshTtlMs / 1000 },
    );

    const refreshTokenExpiresAt = new Date(Date.now() + refreshTtlMs);
    const tokenHash = await bcrypt.hash(refreshToken, 10);

    return {
      tokens: { accessToken, refreshToken, refreshTokenExpiresAt },
      record: { jti, tokenHash, userId, expiresAt: refreshTokenExpiresAt },
    };
  }

  async login(userId: string): Promise<TokenPair> {
    const { tokens, record } = await this.prepareTokenPair(userId);
    await this.prisma.refreshToken.create({ data: record });
    return tokens;
  }

  /** Rotates a refresh token: validates it against the stored hash, revokes it, and issues a new pair. */
  async rotateRefreshToken(payload: RefreshTokenPayload, rawToken: string) {
    const record = await this.prisma.refreshToken.findUnique({ where: { jti: payload.jti } });

    if (!record || record.userId !== payload.sub) {
      throw new UnauthorizedException("Refresh token not recognized");
    }
    if (record.revokedAt || record.expiresAt < new Date()) {
      throw new UnauthorizedException("Refresh token expired or revoked");
    }

    const matches = await bcrypt.compare(rawToken, record.tokenHash);
    if (!matches) {
      // Possible token theft: nuke every session for this user.
      await this.prisma.refreshToken.updateMany({
        where: { userId: payload.sub, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      throw new UnauthorizedException("Refresh token mismatch");
    }

    const replacement = await this.prepareTokenPair(payload.sub);
    await this.prisma.$transaction(async (db) => {
      const now = new Date();
      const revoked = await db.refreshToken.updateMany({
        where: { jti: payload.jti, userId: payload.sub, revokedAt: null, expiresAt: { gt: now } },
        data: { revokedAt: now },
      });
      if (revoked.count !== 1) {
        throw new UnauthorizedException("Refresh token expired or revoked");
      }
      await db.refreshToken.create({ data: replacement.record });
    });
    return replacement.tokens;
  }

  async logout(jti: string) {
    await this.prisma.refreshToken.updateMany({
      where: { jti, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  async findById(userId: string) {
    return this.prisma.user.findUnique({ where: { id: userId } });
  }
}
