import { z } from "zod";

export const createRoadmapSchema = z.object({
  title: z.string().min(3).max(120),
  description: z.string().max(2000).optional(),
});
export type CreateRoadmapInput = z.infer<typeof createRoadmapSchema>;

export const updateRoadmapSchema = z.object({
  title: z.string().min(3).max(120),
  description: z.string().max(2000).nullable().optional(),
});
export type UpdateRoadmapInput = z.infer<typeof updateRoadmapSchema>;

export const createMilestoneSchema = z.object({
  title: z.string().min(3).max(160),
  description: z.string().max(2000).optional(),
  dependsOn: z.array(z.string()).default([]),
});
export type CreateMilestoneInput = z.infer<typeof createMilestoneSchema>;

export const updateMilestoneSchema = z.object({
  title: z.string().min(3).max(160),
  description: z.string().max(2000).nullable().optional(),
  dependsOn: z.array(z.string()).optional(),
});
export type UpdateMilestoneInput = z.infer<typeof updateMilestoneSchema>;

export const milestoneStatusSchema = z.enum(["pending", "done"]);
export type MilestoneStatus = z.infer<typeof milestoneStatusSchema>;

export const updateMilestoneStatusSchema = z.object({
  status: milestoneStatusSchema,
});
export type UpdateMilestoneStatusInput = z.infer<typeof updateMilestoneStatusSchema>;

export const updateVisibilitySchema = z.object({
  isPublic: z.boolean(),
});
export type UpdateVisibilityInput = z.infer<typeof updateVisibilitySchema>;

export const updateMilestoneDependenciesSchema = z.object({
  dependsOn: z.array(z.string()),
});
export type UpdateMilestoneDependenciesInput = z.infer<typeof updateMilestoneDependenciesSchema>;

export const milestoneSchema = z.object({
  id: z.string(),
  roadmapId: z.string(),
  title: z.string(),
  description: z.string().nullable(),
  status: milestoneStatusSchema,
  dependsOn: z.array(z.string()),
  unlocked: z.boolean(),
  createdAt: z.string(),
});
export type Milestone = z.infer<typeof milestoneSchema>;

export const roadmapSchema = z.object({
  id: z.string(),
  title: z.string(),
  description: z.string().nullable(),
  ownerId: z.string(),
  progress: z.number().min(0).max(100),
  milestones: z.array(milestoneSchema),
  isPublic: z.boolean(),
  createdAt: z.string(),
});
export type Roadmap = z.infer<typeof roadmapSchema>;

export const roadmapSummarySchema = roadmapSchema.omit({ milestones: true });
export type RoadmapSummary = z.infer<typeof roadmapSummarySchema>;
