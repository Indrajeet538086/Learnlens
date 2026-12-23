import { Module } from "@nestjs/common";

import { AccountModule } from "../account/account.module.js";
import { YoutubeController } from "./youtube.controller.js";
import { YoutubeService } from "./youtube.service.js";

@Module({
  imports: [AccountModule],
  controllers: [YoutubeController],
  providers: [YoutubeService],
  exports: [YoutubeService],
})
export class YoutubeModule {}
