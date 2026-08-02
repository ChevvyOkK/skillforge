import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, UseGuards } from "@nestjs/common";
import {
  createMilestoneSchema,
  createRoadmapSchema,
  updateMilestoneDependenciesSchema,
  updateMilestoneSchema,
  updateMilestoneStatusSchema,
  updateRoadmapSchema,
  updateVisibilitySchema,
  type CreateMilestoneInput,
  type CreateRoadmapInput,
  type UpdateMilestoneDependenciesInput,
  type UpdateMilestoneInput,
  type UpdateMilestoneStatusInput,
  type UpdateRoadmapInput,
  type UpdateVisibilityInput,
} from "@skillforge/shared";
import { ZodValidationPipe } from "../common/zod-validation.pipe";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { CurrentUser } from "../auth/current-user.decorator";
import type { AuthenticatedUser } from "../auth/types";
import { RoadmapService } from "./roadmap.service";

@Controller("roadmaps")
@UseGuards(JwtAuthGuard)
export class RoadmapController {
  constructor(private readonly roadmaps: RoadmapService) {}

  @Post()
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createRoadmapSchema)) body: CreateRoadmapInput,
  ) {
    return this.roadmaps.create(user.userId, body);
  }

  @Get()
  list(@CurrentUser() user: AuthenticatedUser) {
    return this.roadmaps.listForOwner(user.userId);
  }

  @Get(":id")
  get(@CurrentUser() user: AuthenticatedUser, @Param("id") id: string) {
    return this.roadmaps.getForOwner(user.userId, id);
  }

  @Patch(":id")
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id") id: string,
    @Body(new ZodValidationPipe(updateRoadmapSchema)) body: UpdateRoadmapInput,
  ) {
    return this.roadmaps.updateRoadmap(user.userId, id, body);
  }

  @Delete(":id")
  @HttpCode(204)
  remove(@CurrentUser() user: AuthenticatedUser, @Param("id") id: string) {
    return this.roadmaps.deleteRoadmap(user.userId, id);
  }

  @Patch(":id/visibility")
  setVisibility(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id") id: string,
    @Body(new ZodValidationPipe(updateVisibilitySchema)) body: UpdateVisibilityInput,
  ) {
    return this.roadmaps.setVisibility(user.userId, id, body.isPublic);
  }

  @Post(":id/milestones")
  addMilestone(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id") roadmapId: string,
    @Body(new ZodValidationPipe(createMilestoneSchema)) body: CreateMilestoneInput,
  ) {
    return this.roadmaps.addMilestone(user.userId, roadmapId, body);
  }

  @Patch(":id/milestones/:milestoneId")
  updateMilestone(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id") roadmapId: string,
    @Param("milestoneId") milestoneId: string,
    @Body(new ZodValidationPipe(updateMilestoneSchema)) body: UpdateMilestoneInput,
  ) {
    return this.roadmaps.updateMilestone(user.userId, roadmapId, milestoneId, body);
  }

  @Patch(":id/milestones/:milestoneId/dependencies")
  updateMilestoneDependencies(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id") roadmapId: string,
    @Param("milestoneId") milestoneId: string,
    @Body(new ZodValidationPipe(updateMilestoneDependenciesSchema)) body: UpdateMilestoneDependenciesInput,
  ) {
    return this.roadmaps.updateMilestoneDependencies(user.userId, roadmapId, milestoneId, body.dependsOn);
  }

  @Delete(":id/milestones/:milestoneId")
  removeMilestone(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id") roadmapId: string,
    @Param("milestoneId") milestoneId: string,
  ) {
    return this.roadmaps.deleteMilestone(user.userId, roadmapId, milestoneId);
  }

  @Patch(":id/milestones/:milestoneId/status")
  setMilestoneStatus(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id") roadmapId: string,
    @Param("milestoneId") milestoneId: string,
    @Body(new ZodValidationPipe(updateMilestoneStatusSchema)) body: UpdateMilestoneStatusInput,
  ) {
    return this.roadmaps.setMilestoneStatus(user.userId, roadmapId, milestoneId, body.status);
  }
}
