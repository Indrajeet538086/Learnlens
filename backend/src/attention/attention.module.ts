import { Module } from "@nestjs/common";

import { VideosModule } from "../videos/videos.module.js";
import { AttentionController } from "./attention.controller.js";

@Module({
  imports: [VideosModule],
  controllers: [AttentionController],
})
export class AttentionModule {}
