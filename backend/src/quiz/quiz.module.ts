import { Module } from "@nestjs/common";

import { ProcessingModule } from "../processing/processing.module.js";
import { VideosModule } from "../videos/videos.module.js";
import { QuizController } from "./quiz.controller.js";
import { QuizService } from "./quiz.service.js";

@Module({
  imports: [VideosModule, ProcessingModule],
  controllers: [QuizController],
  providers: [QuizService],
})
export class QuizModule {}
