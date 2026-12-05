import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import type {
  CreateMilestoneInput,
  CreateRoadmapInput,
  Milestone,
  MilestoneStatus,
  Roadmap,
  UpdateMilestoneInput,
  UpdateRoadmapInput,
} from "@skillforge/shared";
import { PrismaService } from "../prisma/prisma.service";

type MilestoneWithDeps = {
  id: string;
  roadmapId: string;
  title: string;
  description: string | null;
  status: string;
  createdAt: Date;
  dependsOn: { id: string }[];
};

function toMilestoneDto(m: MilestoneWithDeps, doneIds: Set<string>): Milestone {
  const dependsOnIds = m.dependsOn.map((d) => d.id);
  const unlocked = m.status === "done" || dependsOnIds.every((id) => doneIds.has(id));
  return {
    id: m.id,
    roadmapId: m.roadmapId,
    title: m.title,
    description: m.description,
    status: m.status as MilestoneStatus,
    dependsOn: dependsOnIds,
    unlocked,
    createdAt: m.createdAt.toISOString(),
  };
}

function computeProgress(milestones: { status: string }[]): number {
  if (milestones.length === 0) return 0;
  const done = milestones.filter((m) => m.status === "done").length;
  return Math.round((done / milestones.length) * 100);
}

const roadmapWithMilestones = {
  milestones: {
    include: { dependsOn: { select: { id: true } } },
    orderBy: { createdAt: "asc" as const },
  },
};

@Injectable()
export class RoadmapService {
  constructor(private readonly prisma: PrismaService) {}

  async create(ownerId: string, input: CreateRoadmapInput) {
    return this.prisma.roadmap.create({
      data: { title: input.title, description: input.description, ownerId },
    });
  }

  async listForOwner(ownerId: string) {
    const roadmaps = await this.prisma.roadmap.findMany({
      where: { ownerId },
      include: roadmapWithMilestones,
      orderBy: { createdAt: "desc" },
    });
    return roadmaps.map((r) => this.toRoadmapDto(r));
  }

  async getForOwner(ownerId: string, roadmapId: string): Promise<Roadmap> {
    return this.toRoadmapDto(await this.getOwnedRoadmap(this.prisma, ownerId, roadmapId));
  }

  private async getOwnedRoadmap(db: Prisma.TransactionClient, ownerId: string, roadmapId: string) {
    const roadmap = await db.roadmap.findUnique({
      where: { id: roadmapId },
      include: roadmapWithMilestones,
    });
    if (!roadmap) throw new NotFoundException("Roadmap not found");
    if (roadmap.ownerId !== ownerId) throw new ForbiddenException();
    return roadmap;
  }

  private withLockedRoadmap<T>(
    ownerId: string,
    roadmapId: string,
    write: (
      db: Prisma.TransactionClient,
      roadmap: Awaited<ReturnType<RoadmapService["getOwnedRoadmap"]>>,
    ) => Promise<T>,
  ): Promise<T> {
    return this.prisma.$transaction(async (db) => {
      // Serialize validation and writes for this roadmap, including concurrent edits.
      const [row] = await db.$queryRaw<{ ownerId: string }[]>`
        SELECT "ownerId" FROM "Roadmap" WHERE id = ${roadmapId} FOR UPDATE
      `;
      if (!row) throw new NotFoundException("Roadmap not found");
      if (row.ownerId !== ownerId) throw new ForbiddenException();
      return write(db, await this.getOwnedRoadmap(db, ownerId, roadmapId));
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
  }

  async updateRoadmap(ownerId: string, roadmapId: string, input: UpdateRoadmapInput) {
    const roadmap = await this.prisma.roadmap.findUnique({ where: { id: roadmapId } });
    if (!roadmap) throw new NotFoundException("Roadmap not found");
    if (roadmap.ownerId !== ownerId) throw new ForbiddenException();

    await this.prisma.roadmap.update({
      where: { id: roadmapId },
      data: { title: input.title, description: input.description },
    });
    return this.getForOwner(ownerId, roadmapId);
  }

  async deleteRoadmap(ownerId: string, roadmapId: string) {
    const roadmap = await this.prisma.roadmap.findUnique({ where: { id: roadmapId } });
    if (!roadmap) throw new NotFoundException("Roadmap not found");
    if (roadmap.ownerId !== ownerId) throw new ForbiddenException();

    await this.prisma.roadmap.delete({ where: { id: roadmapId } });
  }

  private toRoadmapDto(roadmap: {
    id: string;
    title: string;
    description: string | null;
    ownerId: string;
    isPublic: boolean;
    createdAt: Date;
    milestones: MilestoneWithDeps[];
  }): Roadmap {
    const doneIds = new Set(
      roadmap.milestones.filter((m) => m.status === "done").map((m) => m.id),
    );
    return {
      id: roadmap.id,
      title: roadmap.title,
      description: roadmap.description,
      ownerId: roadmap.ownerId,
      progress: computeProgress(roadmap.milestones),
      milestones: roadmap.milestones.map((m) => toMilestoneDto(m, doneIds)),
      isPublic: roadmap.isPublic,
      createdAt: roadmap.createdAt.toISOString(),
    };
  }

  async setVisibility(ownerId: string, roadmapId: string, isPublic: boolean) {
    const roadmap = await this.prisma.roadmap.findUnique({ where: { id: roadmapId } });
    if (!roadmap) throw new NotFoundException("Roadmap not found");
    if (roadmap.ownerId !== ownerId) throw new ForbiddenException();

    await this.prisma.roadmap.update({ where: { id: roadmapId }, data: { isPublic } });
    return this.getForOwner(ownerId, roadmapId);
  }

  async getPublic(roadmapId: string): Promise<Roadmap> {
    const roadmap = await this.prisma.roadmap.findUnique({
      where: { id: roadmapId },
      include: roadmapWithMilestones,
    });
    if (!roadmap || !roadmap.isPublic) throw new NotFoundException("Roadmap not found");
    return this.toRoadmapDto(roadmap);
  }

  async addMilestone(ownerId: string, roadmapId: string, input: CreateMilestoneInput) {
    return this.withLockedRoadmap(ownerId, roadmapId, async (db, roadmap) => {
      const dependsOn = this.validateDependencies(roadmap.milestones, input.dependsOn);
      return db.milestone.create({
        data: {
          roadmapId,
          title: input.title,
          description: input.description,
          dependsOn: { connect: dependsOn.map((id) => ({ id })) },
        },
      });
    });
  }

  async updateMilestone(
    ownerId: string,
    roadmapId: string,
    milestoneId: string,
    input: UpdateMilestoneInput,
  ) {
    return this.saveMilestone(ownerId, roadmapId, milestoneId, input);
  }

  async updateMilestoneDependencies(
    ownerId: string,
    roadmapId: string,
    milestoneId: string,
    dependsOn: string[],
  ) {
    return this.saveMilestone(ownerId, roadmapId, milestoneId, { dependsOn });
  }

  private saveMilestone(
    ownerId: string,
    roadmapId: string,
    milestoneId: string,
    input: Partial<UpdateMilestoneInput>,
  ) {
    return this.withLockedRoadmap(ownerId, roadmapId, async (db, roadmap) => {
      const milestone = roadmap.milestones.find((item) => item.id === milestoneId);
      if (!milestone) throw new NotFoundException("Milestone not found");

      const data: Prisma.MilestoneUpdateInput = {};
      if (input.title !== undefined) data.title = input.title;
      if (input.description !== undefined) data.description = input.description;
      if (input.dependsOn !== undefined) {
        const ids = this.validateDependencies(roadmap.milestones, input.dependsOn, milestone);
        data.dependsOn = { set: ids.map((id) => ({ id })) };
      }
      await db.milestone.update({ where: { id: milestoneId }, data });
      return this.toRoadmapDto(await this.getOwnedRoadmap(db, ownerId, roadmapId));
    });
  }

  private validateDependencies(
    milestones: MilestoneWithDeps[],
    dependsOn: string[],
    milestone?: MilestoneWithDeps,
  ): string[] {
    const ids = [...new Set(dependsOn)];
    const byId = new Map(milestones.map((item) => [item.id, item]));
    if (milestone && ids.includes(milestone.id)) {
      throw new BadRequestException("A milestone cannot depend on itself");
    }
    if (ids.some((id) => !byId.has(id))) {
      throw new BadRequestException(
        "dependsOn must reference existing milestones in the same roadmap",
      );
    }
    if (milestone) {
      const graph = new Map(milestones.map((item) => [item.id, item.dependsOn.map((d) => d.id)]));
      if (ids.some((id) => this.isReachable(id, milestone.id, graph))) {
        throw new BadRequestException("This dependency would create a cycle in the roadmap");
      }
      if (milestone.status === "done" && ids.some((id) => byId.get(id)?.status !== "done")) {
        throw new BadRequestException("Reopen the milestone before adding unfinished dependencies");
      }
    }
    return ids;
  }

  private isReachable(from: string, target: string, graph: Map<string, string[]>): boolean {
    const visited = new Set<string>();
    const stack = [from];
    while (stack.length > 0) {
      const current = stack.pop() as string;
      if (current === target) return true;
      if (visited.has(current)) continue;
      visited.add(current);
      for (const next of graph.get(current) ?? []) {
        stack.push(next);
      }
    }
    return false;
  }

  async deleteMilestone(ownerId: string, roadmapId: string, milestoneId: string) {
    return this.withLockedRoadmap(ownerId, roadmapId, async (db, roadmap) => {
      if (!roadmap.milestones.some((item) => item.id === milestoneId)) {
        throw new NotFoundException("Milestone not found");
      }

      // Deleting the milestone also removes its dependency links.
      await db.milestone.delete({ where: { id: milestoneId } });
      return this.toRoadmapDto(await this.getOwnedRoadmap(db, ownerId, roadmapId));
    });
  }

  async setMilestoneStatus(
    ownerId: string,
    roadmapId: string,
    milestoneId: string,
    status: MilestoneStatus,
  ) {
    return this.withLockedRoadmap(ownerId, roadmapId, async (db, roadmap) => {
      const milestone = roadmap.milestones.find((item) => item.id === milestoneId);
      if (!milestone) throw new NotFoundException("Milestone not found");
      if (milestone.status === status) return this.toRoadmapDto(roadmap);

      const completed = roadmap.milestones.filter((item) => item.status === "done");
      if (status === "done") {
        const doneIds = new Set(completed.map((item) => item.id));
        if (milestone.dependsOn.some((dependency) => !doneIds.has(dependency.id))) {
          throw new BadRequestException(
            "Cannot complete a milestone before its dependencies are done",
          );
        }
      } else if (completed.some((item) => item.dependsOn.some((dep) => dep.id === milestoneId))) {
        throw new BadRequestException("Reopen completed dependent milestones first");
      }

      await db.milestone.update({ where: { id: milestoneId }, data: { status } });
      return this.toRoadmapDto(await this.getOwnedRoadmap(db, ownerId, roadmapId));
    });
  }
}
