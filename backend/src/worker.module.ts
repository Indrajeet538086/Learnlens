import { BullModule } from "@nestjs/bullmq";
import { Module } from "@nestjs/common";

import { CommonModule } from "./common/common.module.js";
import { redis } from "./common/redis.js";
import { AiService } from "./processing/ai.service.js";
import { ProcessingModule } from "./processing/processing.module.js";
import { VideoProcessor } from "./processing/video.processor.js";

// worker has no HTTP server
@Module({
  imports: [
    BullModule.forRoot({ connection: redis }),
    CommonModule,
    ProcessingModule,
  ],
  providers: [VideoProcessor, AiService],
})
export class WorkerModule {}
