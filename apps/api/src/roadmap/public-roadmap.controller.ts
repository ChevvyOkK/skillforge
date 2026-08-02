import { Controller, Get, Param } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { RoadmapService } from "./roadmap.service";

// No JwtAuthGuard here on purpose: this is the anonymous, read-only view of
// a roadmap its owner explicitly marked public.
@Controller("public/roadmaps")
export class PublicRoadmapController {
  constructor(private readonly roadmaps: RoadmapService) {}

  @Get(":id")
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  get(@Param("id") id: string) {
    return this.roadmaps.getPublic(id);
  }
}
