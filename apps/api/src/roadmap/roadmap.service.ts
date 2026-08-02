import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import type {
  CreateMilestoneInput,
  CreateRoadmapInput,
  Milestone,
  MilestoneStatus,
  Roadmap,
  UpdateMilestoneDependenciesInput,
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
    const roadmap = await this.prisma.roadmap.findUnique({
      where: { id: roadmapId },
      include: roadmapWithMilestones,
    });
    if (!roadmap) throw new NotFoundException("Roadmap not found");
    if (roadmap.ownerId !== ownerId) throw new ForbiddenException();
    return this.toRoadmapDto(roadmap);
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
    const roadmap = await this.prisma.roadmap.findUnique({ where: { id: roadmapId } });
    if (!roadmap) throw new NotFoundException("Roadmap not found");
    if (roadmap.ownerId !== ownerId) throw new ForbiddenException();

    if (input.dependsOn.length > 0) {
      const deps = await this.prisma.milestone.findMany({
        where: { id: { in: input.dependsOn }, roadmapId },
        select: { id: true },
      });
      if (deps.length !== input.dependsOn.length) {
        throw new BadRequestException(
          "dependsOn must reference existing milestones in the same roadmap",
        );
      }
    }

    return this.prisma.milestone.create({
      data: {
        roadmapId,
        title: input.title,
        description: input.description,
        dependsOn: { connect: input.dependsOn.map((id) => ({ id })) },
      },
    });
  }

  async updateMilestone(
    ownerId: string,
    roadmapId: string,
    milestoneId: string,
    input: UpdateMilestoneInput,
  ) {
    const roadmap = await this.prisma.roadmap.findUnique({ where: { id: roadmapId } });
    if (!roadmap) throw new NotFoundException("Roadmap not found");
    if (roadmap.ownerId !== ownerId) throw new ForbiddenException();

    const milestone = await this.prisma.milestone.findUnique({ where: { id: milestoneId } });
    if (!milestone || milestone.roadmapId !== roadmapId) {
      throw new NotFoundException("Milestone not found");
    }

    await this.prisma.milestone.update({
      where: { id: milestoneId },
      data: { title: input.title, description: input.description },
    });
    return this.getForOwner(ownerId, roadmapId);
  }

  async updateMilestoneDependencies(
    ownerId: string,
    roadmapId: string,
    milestoneId: string,
    dependsOn: string[],
  ) {
    const roadmap = await this.prisma.roadmap.findUnique({ where: { id: roadmapId } });
    if (!roadmap) throw new NotFoundException("Roadmap not found");
    if (roadmap.ownerId !== ownerId) throw new ForbiddenException();

    const allMilestones = await this.prisma.milestone.findMany({
      where: { roadmapId },
      select: { id: true, dependsOn: { select: { id: true } } },
    });
    const milestoneIds = new Set(allMilestones.map((m) => m.id));
    if (!milestoneIds.has(milestoneId)) throw new NotFoundException("Milestone not found");

    if (dependsOn.includes(milestoneId)) {
      throw new BadRequestException("A milestone cannot depend on itself");
    }
    for (const id of dependsOn) {
      if (!milestoneIds.has(id)) {
        throw new BadRequestException(
          "dependsOn must reference existing milestones in the same roadmap",
        );
      }
    }

    const graph = new Map(allMilestones.map((m) => [m.id, m.dependsOn.map((d) => d.id)]));
    for (const candidate of dependsOn) {
      // If milestoneId is already reachable *from* candidate, candidate
      // transitively depends on milestoneId — making milestoneId depend on
      // candidate too would close a cycle.
      if (this.isReachable(candidate, milestoneId, graph)) {
        throw new BadRequestException("This dependency would create a cycle in the roadmap");
      }
    }

    await this.prisma.milestone.update({
      where: { id: milestoneId },
      data: { dependsOn: { set: dependsOn.map((id) => ({ id })) } },
    });
    return this.getForOwner(ownerId, roadmapId);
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
    const roadmap = await this.prisma.roadmap.findUnique({ where: { id: roadmapId } });
    if (!roadmap) throw new NotFoundException("Roadmap not found");
    if (roadmap.ownerId !== ownerId) throw new ForbiddenException();

    const milestone = await this.prisma.milestone.findUnique({ where: { id: milestoneId } });
    if (!milestone || milestone.roadmapId !== roadmapId) {
      throw new NotFoundException("Milestone not found");
    }

    // Implicit m2m dependsOn/requiredBy rows are cascade-deleted by Prisma;
    // other milestones simply lose this as a dependency.
    await this.prisma.milestone.delete({ where: { id: milestoneId } });
    return this.getForOwner(ownerId, roadmapId);
  }

  async setMilestoneStatus(
    ownerId: string,
    roadmapId: string,
    milestoneId: string,
    status: MilestoneStatus,
  ) {
    const roadmap = await this.prisma.roadmap.findUnique({
      where: { id: roadmapId },
      include: roadmapWithMilestones,
    });
    if (!roadmap) throw new NotFoundException("Roadmap not found");
    if (roadmap.ownerId !== ownerId) throw new ForbiddenException();

    const milestone = roadmap.milestones.find((m) => m.id === milestoneId);
    if (!milestone) throw new NotFoundException("Milestone not found");

    if (status === "done") {
      const doneIds = new Set(
        roadmap.milestones.filter((m) => m.status === "done").map((m) => m.id),
      );
      const blocked = milestone.dependsOn.some((d) => !doneIds.has(d.id));
      if (blocked) {
        throw new BadRequestException(
          "Cannot complete a milestone before its dependencies are done",
        );
      }
    }

    await this.prisma.milestone.update({ where: { id: milestoneId }, data: { status } });
    return this.getForOwner(ownerId, roadmapId);
  }
}
