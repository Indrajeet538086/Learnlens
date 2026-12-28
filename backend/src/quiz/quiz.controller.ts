import {
  Body,
  Controller,
  Get,
  HttpCode,
  Ip,
  Param,
  Post,
} from "@nestjs/common";
import { CurrentUser } from "@nestjs/authentication";
import { z } from "zod";

import { partNumberSchema, videoIdSchema } from "../videos/videos.schemas.js";
import { QuizService } from "./quiz.service.js";
import type { AppUser } from "../auth/auth.types.js";

const submitSchema = z.object({
  answers: z
    .array(
      z.object({
        questionId: z.number().int(),
        choice: z.number().int().min(0).max(3),
      }),
    )
    .max(10),
});
type SubmitBody = z.infer<typeof submitSchema>;

@Controller("videos/:id/quiz")
export class QuizController {
  constructor(private readonly quiz: QuizService) {}

  @Get(":part")
  get(
    @CurrentUser() user: AppUser,
    @Param("id", { schema: videoIdSchema }) id: string,
    @Param("part", { schema: partNumberSchema }) part: number,
    @Ip() ip: string,
  ) {
    return this.quiz.get(user.id, id, part, ip);
  }

  @Post(":part")
  @HttpCode(200)
  submit(
    @CurrentUser() user: AppUser,
    @Param("id", { schema: videoIdSchema }) id: string,
    @Param("part", { schema: partNumberSchema }) part: number,
    @Body({ schema: submitSchema }) body: SubmitBody,
  ) {
    return this.quiz.submit(user.id, id, part, body.answers);
  }
}
