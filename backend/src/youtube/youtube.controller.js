import {
  Controller,
  Get,
  Param,
  Query,
  Dependencies,
  Bind,
} from "@nestjs/common";
import { Authenticate, CurrentUser } from "@nestjs/authentication";
import { Throttle } from "@nestjs/throttler";
import { z } from "zod";

import { SUBJECTS, YoutubeService } from "./youtube.service.js";

const chipSchema = z.enum(["all", ...SUBJECTS]).default("all");
const searchSchema = z.string().trim().min(2).max(100);
const pageSchema = z.string().max(50).optional();
const idSchema = z.string().regex(/^[A-Za-z0-9_-]{11}$/);

// visitors who are not logged in can browse and search
@Dependencies(YoutubeService)
@Controller("youtube")
@Authenticate({ optional: true })
@Throttle({ default: { limit: 60, ttl: 60_000 } })
export class YoutubeController {
  constructor(youtube) {
    this.youtube = youtube;
  }

  @Get("subjects")
  subjects() {
    return SUBJECTS;
  }

  @Bind(CurrentUser(), Query("chip", { schema: chipSchema }))
  @Get("feed")
  feed(user, chip) {
    let userId = null;
    if (user) userId = user.id;
    return this.youtube.feed(userId, chip);
  }

  @Bind(
    Query("q", { schema: searchSchema }),
    Query("page", { schema: pageSchema }),
  )
  @Get("search")
  search(q, page) {
    return this.youtube.search(q, page);
  }

  @Bind(Param("youtubeId", { schema: idSchema }))
  @Get("related/:youtubeId")
  async related(youtubeId) {
    const info = await this.youtube.videoInfo(youtubeId);
    if (!info) return { videos: [] };
    const videos = await this.youtube.related(info.title, youtubeId);
    return { videos };
  }
}
