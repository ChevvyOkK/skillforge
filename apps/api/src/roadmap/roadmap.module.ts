import { Module } from "@nestjs/common";
import { PublicRoadmapController } from "./public-roadmap.controller";
import { RoadmapController } from "./roadmap.controller";
import { RoadmapService } from "./roadmap.service";

@Module({
  controllers: [RoadmapController, PublicRoadmapController],
  providers: [RoadmapService],
})
export class RoadmapModule {}
