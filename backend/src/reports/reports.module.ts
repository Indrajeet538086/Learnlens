import { Module } from "@nestjs/common";

import { AiService } from "../processing/ai.service.js";
import { VideosModule } from "../videos/videos.module.js";
import { ReportsController } from "./reports.controller.js";
import { ReportsService } from "./reports.service.js";

@Module({
  imports: [VideosModule],
  controllers: [ReportsController],
  providers: [ReportsService, AiService],
})
export class ReportsModule {}
