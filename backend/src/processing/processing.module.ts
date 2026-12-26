import { BullModule } from "@nestjs/bullmq";
import { Module } from "@nestjs/common";

import { ProcessingService } from "./processing.service.js";

// the "video" queue: the API adds jobs, the worker runs them
@Module({
  imports: [BullModule.registerQueue({ name: "video" })],
  providers: [ProcessingService],
  exports: [ProcessingService],
})
export class ProcessingModule {}
