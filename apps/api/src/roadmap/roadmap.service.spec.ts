import { BadRequestException, ForbiddenException, NotFoundException } from "@nestjs/common";
import { RoadmapService } from "./roadmap.service";
import type { PrismaService } from "../prisma/prisma.service";

type MockPrisma = {
  roadmap: {
    create: jest.Mock;
    findMany: jest.Mock;
    findUnique: jest.Mock;
    update: jest.Mock;
    delete: jest.Mock;
  };
  milestone: {
    create: jest.Mock;
    findMany: jest.Mock;
    findUnique: jest.Mock;
    update: jest.Mock;
    delete: jest.Mock;
  };
};

function makePrismaMock(): MockPrisma {
  return {
    roadmap: {
      create: jest.fn(),
      findMany: jest.fn(),
      findUnique: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
    milestone: {
      create: jest.fn(),
      findMany: jest.fn(),
      findUnique: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
  };
}

function baseRoadmap(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    id: "roadmap-1",
    title: "Learn Rust",
    description: null,
    ownerId: "owner-1",
    isPublic: false,
    createdAt: new Date("2026-01-01T00:00:00Z"),
    milestones: [] as unknown[],
    ...overrides,
  };
}

function milestone(id: string, status: "pending" | "done", dependsOn: string[] = []) {
  return {
    id,
    roadmapId: "roadmap-1",
    title: `Milestone ${id}`,
    description: null,
    status,
    createdAt: new Date("2026-01-01T00:00:00Z"),
    dependsOn: dependsOn.map((d) => ({ id: d })),
  };
}

describe("RoadmapService", () => {
  let prisma: MockPrisma;
  let service: RoadmapService;

  beforeEach(() => {
    prisma = makePrismaMock();
    service = new RoadmapService(prisma as unknown as PrismaService);
  });

  describe("getForOwner", () => {
    it("throws NotFoundException when the roadmap doesn't exist", async () => {
      prisma.roadmap.findUnique.mockResolvedValue(null);
      await expect(service.getForOwner("owner-1", "missing")).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });

    it("throws ForbiddenException when the roadmap belongs to someone else", async () => {
      prisma.roadmap.findUnique.mockResolvedValue(baseRoadmap({ ownerId: "someone-else" }));
      await expect(service.getForOwner("owner-1", "roadmap-1")).rejects.toBeInstanceOf(
        ForbiddenException,
      );
    });

    it("computes 0% progress for a roadmap with no milestones", async () => {
      prisma.roadmap.findUnique.mockResolvedValue(baseRoadmap());
      const dto = await service.getForOwner("owner-1", "roadmap-1");
      expect(dto.progress).toBe(0);
    });

    it("rounds progress to the nearest percent", async () => {
      prisma.roadmap.findUnique.mockResolvedValue(
        baseRoadmap({
          milestones: [milestone("m1", "done"), milestone("m2", "pending"), milestone("m3", "pending")],
        }),
      );
      const dto = await service.getForOwner("owner-1", "roadmap-1");
      expect(dto.progress).toBe(33); // 1/3 rounds to 33
    });

    it("marks a milestone unlocked only once every dependency is done", async () => {
      prisma.roadmap.findUnique.mockResolvedValue(
        baseRoadmap({
          milestones: [
            milestone("m1", "pending"),
            milestone("m2", "pending", ["m1"]),
          ],
        }),
      );
      const dto = await service.getForOwner("owner-1", "roadmap-1");
      const m2 = dto.milestones.find((m) => m.id === "m2");
      expect(m2?.unlocked).toBe(false);
    });

    it("marks a milestone unlocked once its dependency is done", async () => {
      prisma.roadmap.findUnique.mockResolvedValue(
        baseRoadmap({
          milestones: [milestone("m1", "done"), milestone("m2", "pending", ["m1"])],
        }),
      );
      const dto = await service.getForOwner("owner-1", "roadmap-1");
      const m2 = dto.milestones.find((m) => m.id === "m2");
      expect(m2?.unlocked).toBe(true);
    });
  });

  describe("updateRoadmap / deleteRoadmap ownership", () => {
    it("updateRoadmap throws ForbiddenException for a non-owner", async () => {
      prisma.roadmap.findUnique.mockResolvedValue(baseRoadmap({ ownerId: "someone-else" }));
      await expect(
        service.updateRoadmap("owner-1", "roadmap-1", { title: "New title" }),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(prisma.roadmap.update).not.toHaveBeenCalled();
    });

    it("deleteRoadmap throws NotFoundException for a missing roadmap", async () => {
      prisma.roadmap.findUnique.mockResolvedValue(null);
      await expect(service.deleteRoadmap("owner-1", "missing")).rejects.toBeInstanceOf(
        NotFoundException,
      );
      expect(prisma.roadmap.delete).not.toHaveBeenCalled();
    });
  });

  describe("addMilestone", () => {
    it("rejects dependsOn ids that don't exist in the same roadmap", async () => {
      prisma.roadmap.findUnique.mockResolvedValue(baseRoadmap());
      prisma.milestone.findMany.mockResolvedValue([]); // none of the requested ids matched

      await expect(
        service.addMilestone("owner-1", "roadmap-1", {
          title: "New step",
          dependsOn: ["nonexistent"],
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(prisma.milestone.create).not.toHaveBeenCalled();
    });
  });

  describe("setMilestoneStatus", () => {
    it("blocks completing a milestone before its dependencies are done", async () => {
      prisma.roadmap.findUnique.mockResolvedValue(
        baseRoadmap({
          milestones: [milestone("m1", "pending"), milestone("m2", "pending", ["m1"])],
        }),
      );

      await expect(
        service.setMilestoneStatus("owner-1", "roadmap-1", "m2", "done"),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(prisma.milestone.update).not.toHaveBeenCalled();
    });

    it("allows completing a milestone once its dependencies are done", async () => {
      const roadmap = baseRoadmap({
        milestones: [milestone("m1", "done"), milestone("m2", "pending", ["m1"])],
      });
      prisma.roadmap.findUnique.mockResolvedValue(roadmap);
      prisma.milestone.update.mockResolvedValue({});

      await service.setMilestoneStatus("owner-1", "roadmap-1", "m2", "done");
      expect(prisma.milestone.update).toHaveBeenCalledWith({
        where: { id: "m2" },
        data: { status: "done" },
      });
    });

    it("always allows moving a milestone back to pending", async () => {
      const roadmap = baseRoadmap({
        milestones: [milestone("m1", "pending"), milestone("m2", "done", ["m1"])],
      });
      prisma.roadmap.findUnique.mockResolvedValue(roadmap);
      prisma.milestone.update.mockResolvedValue({});

      await service.setMilestoneStatus("owner-1", "roadmap-1", "m2", "pending");
      expect(prisma.milestone.update).toHaveBeenCalledWith({
        where: { id: "m2" },
        data: { status: "pending" },
      });
    });
  });

  describe("updateMilestoneDependencies", () => {
    it("rejects a milestone depending on itself", async () => {
      prisma.roadmap.findUnique.mockResolvedValue(baseRoadmap());
      prisma.milestone.findMany.mockResolvedValue([
        { id: "m1", dependsOn: [] },
        { id: "m2", dependsOn: [] },
      ]);

      await expect(
        service.updateMilestoneDependencies("owner-1", "roadmap-1", "m1", ["m1"]),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it("rejects dependsOn ids outside the roadmap", async () => {
      prisma.roadmap.findUnique.mockResolvedValue(baseRoadmap());
      prisma.milestone.findMany.mockResolvedValue([{ id: "m1", dependsOn: [] }]);

      await expect(
        service.updateMilestoneDependencies("owner-1", "roadmap-1", "m1", ["ghost"]),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it("rejects a dependency that would close a cycle", async () => {
      // Graph: m1 -> m2 -> m3 (m2 depends on m1, m3 depends on m2).
      // Making m1 depend on m3 would close the loop.
      prisma.roadmap.findUnique.mockResolvedValue(baseRoadmap());
      prisma.milestone.findMany.mockResolvedValue([
        { id: "m1", dependsOn: [] },
        { id: "m2", dependsOn: [{ id: "m1" }] },
        { id: "m3", dependsOn: [{ id: "m2" }] },
      ]);

      await expect(
        service.updateMilestoneDependencies("owner-1", "roadmap-1", "m1", ["m3"]),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(prisma.milestone.update).not.toHaveBeenCalled();
    });

    it("accepts a valid, non-cyclic dependency change", async () => {
      prisma.roadmap.findUnique.mockResolvedValue(baseRoadmap());
      prisma.milestone.findMany.mockResolvedValue([
        { id: "m1", dependsOn: [] },
        { id: "m2", dependsOn: [{ id: "m1" }] },
        { id: "m3", dependsOn: [] },
      ]);
      prisma.milestone.update.mockResolvedValue({});

      await service.updateMilestoneDependencies("owner-1", "roadmap-1", "m3", ["m1", "m2"]);

      expect(prisma.milestone.update).toHaveBeenCalledWith({
        where: { id: "m3" },
        data: { dependsOn: { set: [{ id: "m1" }, { id: "m2" }] } },
      });
    });
  });

  describe("getPublic", () => {
    it("throws NotFoundException for a private roadmap", async () => {
      prisma.roadmap.findUnique.mockResolvedValue(baseRoadmap({ isPublic: false }));
      await expect(service.getPublic("roadmap-1")).rejects.toBeInstanceOf(NotFoundException);
    });

    it("throws NotFoundException for a nonexistent roadmap", async () => {
      prisma.roadmap.findUnique.mockResolvedValue(null);
      await expect(service.getPublic("missing")).rejects.toBeInstanceOf(NotFoundException);
    });

    it("returns the roadmap when it is public", async () => {
      prisma.roadmap.findUnique.mockResolvedValue(baseRoadmap({ isPublic: true }));
      const dto = await service.getPublic("roadmap-1");
      expect(dto.id).toBe("roadmap-1");
    });
  });
});
