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
  Dependencies,
  Bind,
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

@Dependencies(VideosService)
@Controller("videos")
export class VideosController {
  constructor(videos) {
    this.videos = videos;
  }

  @Bind(CurrentUser())
  @Get()
  library(user) {
    return this.videos.library(user.id);
  }

  // multipart form: the "title" field first, then the "file" field
  @Bind(CurrentUser(), Req())
  @Post("upload")
  @Throttle({ default: { limit: 10, ttl: 3_600_000 } })
  async upload(user, request) {
    return this.videos.saveUpload(user.id, await request.file());
  }

  @Bind(CurrentUser(), Body({ schema: youtubeSchema }))
  @Post("youtube")
  @HttpCode(200)
  @Throttle({ default: { limit: 60, ttl: 3_600_000 } })
  addYoutube(user, body) {
    return this.videos.addYoutube(user.id, body.url);
  }

  @Bind(CurrentUser(), Param("id", { schema: videoIdSchema }), Ip())
  @Get(":id")
  details(user, id, ip) {
    return this.videos.details(user.id, id, ip);
  }

  @Bind(
    CurrentUser(),
    Param("id", { schema: videoIdSchema }),
    Body({ schema: progressSchema }),
    Ip(),
  )
  @Put(":id/progress")
  progress(user, id, body, ip) {
    return this.videos.saveProgress(user.id, id, body.position, ip);
  }

  @Bind(
    CurrentUser(),
    Param("id", { schema: videoIdSchema }),
    Body({ schema: notesSchema }),
  )
  @Put(":id/notes")
  notes(user, id, body) {
    return this.videos.saveNotes(user.id, id, body.notes);
  }

  @Bind(
    CurrentUser(),
    Param("id", { schema: videoIdSchema }),
    Param("part", { schema: partNumberSchema }),
    Ip(),
  )
  @Post(":id/parts/:part/retry")
  @HttpCode(200)
  retry(user, id, part, ip) {
    return this.videos.retryPart(user.id, id, part, ip);
  }

  @Bind(CurrentUser(), Param("id", { schema: videoIdSchema }))
  @Delete(":id")
  remove(user, id) {
    return this.videos.remove(user.id, id);
  }
}
