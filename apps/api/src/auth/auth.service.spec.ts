import { ConflictException, UnauthorizedException } from "@nestjs/common";
import type { JwtService } from "@nestjs/jwt";
import { AuthService } from "./auth.service";
import type { PrismaService } from "../prisma/prisma.service";

type MockPrisma = {
  $transaction: jest.Mock;
  user: {
    findUnique: jest.Mock;
    create: jest.Mock;
  };
  refreshToken: {
    findUnique: jest.Mock;
    create: jest.Mock;
    updateMany: jest.Mock;
  };
};

function makePrismaMock(): MockPrisma {
  const db: MockPrisma = {
    $transaction: jest.fn(),
    user: { findUnique: jest.fn(), create: jest.fn() },
    refreshToken: {
      findUnique: jest.fn(),
      create: jest.fn(),
      updateMany: jest.fn(),
    },
  };
  db.$transaction.mockImplementation((write) => write(db));
  return db;
}

function makeJwtMock() {
  let counter = 0;
  return {
    sign: jest.fn(() => `signed-token-${++counter}`),
  };
}

describe("AuthService", () => {
  let prisma: MockPrisma;
  let jwt: ReturnType<typeof makeJwtMock>;
  let service: AuthService;

  beforeEach(() => {
    prisma = makePrismaMock();
    jwt = makeJwtMock();
    service = new AuthService(prisma as unknown as PrismaService, jwt as unknown as JwtService);
  });

  describe("register", () => {
    it("rejects an email that is already registered", async () => {
      prisma.user.findUnique.mockResolvedValue({ id: "existing" });

      await expect(
        service.register({ name: "Ann", email: "ann@example.com", password: "password123" }),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(prisma.user.create).not.toHaveBeenCalled();
    });

    it("hashes the password before storing the user", async () => {
      prisma.user.findUnique.mockResolvedValue(null);
      prisma.user.create.mockImplementation(({ data }) => ({
        id: "new-user",
        ...data,
        createdAt: new Date(),
      }));

      await service.register({ name: "Ann", email: "ann@example.com", password: "password123" });

      const [[createArgs]] = prisma.user.create.mock.calls;
      expect(createArgs.data.passwordHash).not.toBe("password123");
      expect(createArgs.data.passwordHash.length).toBeGreaterThan(20);
    });
  });

  describe("validateCredentials", () => {
    it("rejects an unknown email without revealing whether the account exists", async () => {
      prisma.user.findUnique.mockResolvedValue(null);

      await expect(
        service.validateCredentials({ email: "nobody@example.com", password: "whatever" }),
      ).rejects.toBeInstanceOf(UnauthorizedException);
    });

    it("rejects a wrong password for a real account", async () => {
      prisma.user.findUnique.mockResolvedValue(null);
      prisma.user.create.mockImplementation(({ data }) => ({
        id: "u1",
        ...data,
        createdAt: new Date(),
      }));
      const user = await service.register({
        name: "Ann",
        email: "ann@example.com",
        password: "correct-password",
      });
      prisma.user.findUnique.mockResolvedValue(user);

      await expect(
        service.validateCredentials({ email: "ann@example.com", password: "wrong-password" }),
      ).rejects.toBeInstanceOf(UnauthorizedException);
    });

    it("accepts the correct password for a real account", async () => {
      prisma.user.findUnique.mockResolvedValue(null);
      prisma.user.create.mockImplementation(({ data }) => ({
        id: "u1",
        ...data,
        createdAt: new Date(),
      }));
      const user = await service.register({
        name: "Ann",
        email: "ann@example.com",
        password: "correct-password",
      });
      prisma.user.findUnique.mockResolvedValue(user);

      const validated = await service.validateCredentials({
        email: "ann@example.com",
        password: "correct-password",
      });
      expect(validated.id).toBe("u1");
    });
  });

  describe("rotateRefreshToken", () => {
    const payload = { sub: "u1", jti: "jti-1", type: "refresh" as const };

    it("rejects when the token record doesn't exist", async () => {
      prisma.refreshToken.findUnique.mockResolvedValue(null);
      await expect(service.rotateRefreshToken(payload, "raw")).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
    });

    it("rejects a token belonging to a different user", async () => {
      prisma.refreshToken.findUnique.mockResolvedValue({
        userId: "someone-else",
        revokedAt: null,
        expiresAt: new Date(Date.now() + 100_000),
        tokenHash: "irrelevant",
      });
      await expect(service.rotateRefreshToken(payload, "raw")).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
    });

    it("rejects an already-revoked token", async () => {
      prisma.refreshToken.findUnique.mockResolvedValue({
        userId: "u1",
        revokedAt: new Date(),
        expiresAt: new Date(Date.now() + 100_000),
        tokenHash: "irrelevant",
      });
      await expect(service.rotateRefreshToken(payload, "raw")).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
    });

    it("rejects an expired token", async () => {
      prisma.refreshToken.findUnique.mockResolvedValue({
        userId: "u1",
        revokedAt: null,
        expiresAt: new Date(Date.now() - 1000),
        tokenHash: "irrelevant",
      });
      await expect(service.rotateRefreshToken(payload, "raw")).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
    });

    it("revokes every active session when the raw token doesn't match the stored hash (theft signal)", async () => {
      const bcrypt = await import("bcryptjs");
      const realHash = await bcrypt.hash("the-real-token", 10);
      prisma.refreshToken.findUnique.mockResolvedValue({
        userId: "u1",
        revokedAt: null,
        expiresAt: new Date(Date.now() + 100_000),
        tokenHash: realHash,
      });

      await expect(service.rotateRefreshToken(payload, "a-different-token")).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
      expect(prisma.refreshToken.updateMany).toHaveBeenCalledWith({
        where: { userId: "u1", revokedAt: null },
        data: { revokedAt: expect.any(Date) },
      });
    });

    it("rotates successfully: revokes the old record and issues a new pair", async () => {
      const bcrypt = await import("bcryptjs");
      const realHash = await bcrypt.hash("the-real-token", 10);
      prisma.refreshToken.findUnique.mockResolvedValue({
        userId: "u1",
        revokedAt: null,
        expiresAt: new Date(Date.now() + 100_000),
        tokenHash: realHash,
      });
      prisma.refreshToken.updateMany.mockResolvedValue({ count: 1 });

      const tokens = await service.rotateRefreshToken(payload, "the-real-token");

      expect(prisma.refreshToken.updateMany).toHaveBeenCalledWith({
        where: { jti: "jti-1", userId: "u1", revokedAt: null, expiresAt: { gt: expect.any(Date) } },
        data: { revokedAt: expect.any(Date) },
      });
      expect(tokens.accessToken).toBeDefined();
      expect(tokens.refreshToken).toBeDefined();
    });
  });

  describe("logout", () => {
    it("revokes only the matching, still-active refresh token", async () => {
      await service.logout("jti-1");
      expect(prisma.refreshToken.updateMany).toHaveBeenCalledWith({
        where: { jti: "jti-1", revokedAt: null },
        data: { revokedAt: expect.any(Date) },
      });
    });
  });
});
