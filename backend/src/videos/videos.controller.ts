import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Ip,
  Param,
  Post,
  Put,
  Req,
} from "@nestjs/common";
import { CurrentUser } from "@nestjs/authentication";
import { Throttle } from "@nestjs/throttler";

import {
  notesSchema,
  partNumberSchema,
  progressSchema,
  videoIdSchema,
  youtubeSchema,
} from "./videos.schemas.js";
import { VideosService } from "./videos.service.js";
import type { FastifyRequest } from "fastify";
import type { AppUser } from "../auth/auth.types.js";
import type { NotesBody, ProgressBody, YoutubeBody } from "./videos.schemas.js";

@Controller("videos")
export class VideosController {
  constructor(private readonly videos: VideosService) {}

  @Get()
  library(@CurrentUser() user: AppUser) {
    return this.videos.library(user.id);
  }

  // multipart form: the "title" field first, then the "file" field
  @Post("upload")
  @Throttle({ default: { limit: 10, ttl: 3_600_000 } })
  async upload(@CurrentUser() user: AppUser, @Req() request: FastifyRequest) {
    return this.videos.saveUpload(user.id, await request.file());
  }

  @Post("youtube")
  @HttpCode(200)
  @Throttle({ default: { limit: 60, ttl: 3_600_000 } })
  addYoutube(
    @CurrentUser() user: AppUser,
    @Body({ schema: youtubeSchema }) body: YoutubeBody,
  ) {
    return this.videos.addYoutube(user.id, body.url);
  }

  @Get(":id")
  details(
    @CurrentUser() user: AppUser,
    @Param("id", { schema: videoIdSchema }) id: string,
    @Ip() ip: string,
  ) {
    return this.videos.details(user.id, id, ip);
  }

  @Put(":id/progress")
  progress(
    @CurrentUser() user: AppUser,
    @Param("id", { schema: videoIdSchema }) id: string,
    @Body({ schema: progressSchema }) body: ProgressBody,
    @Ip() ip: string,
  ) {
    return this.videos.saveProgress(user.id, id, body.position, ip);
  }

  @Put(":id/notes")
  notes(
    @CurrentUser() user: AppUser,
    @Param("id", { schema: videoIdSchema }) id: string,
    @Body({ schema: notesSchema }) body: NotesBody,
  ) {
    return this.videos.saveNotes(user.id, id, body.notes);
  }

  @Post(":id/parts/:part/retry")
  @HttpCode(200)
  retry(
    @CurrentUser() user: AppUser,
    @Param("id", { schema: videoIdSchema }) id: string,
    @Param("part", { schema: partNumberSchema }) part: number,
    @Ip() ip: string,
  ) {
    return this.videos.retryPart(user.id, id, part, ip);
  }

  @Delete(":id")
  remove(
    @CurrentUser() user: AppUser,
    @Param("id", { schema: videoIdSchema }) id: string,
  ) {
    return this.videos.remove(user.id, id);
  }
}
