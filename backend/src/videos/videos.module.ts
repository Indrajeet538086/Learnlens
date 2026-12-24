import { Module } from "@nestjs/common";

import { AccountModule } from "../account/account.module.js";
import { ProcessingModule } from "../processing/processing.module.js";
import { YoutubeModule } from "../youtube/youtube.module.js";
import { VideosController } from "./videos.controller.js";
import { VideosService } from "./videos.service.js";

@Module({
  imports: [ProcessingModule, YoutubeModule, AccountModule],
  controllers: [VideosController],
  providers: [VideosService],
  exports: [VideosService],
})
export class VideosModule {}
