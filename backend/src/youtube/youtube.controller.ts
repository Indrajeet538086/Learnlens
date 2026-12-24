import { Controller, Get, Param, Query } from "@nestjs/common";
import { Authenticate, CurrentUser } from "@nestjs/authentication";
import { Throttle } from "@nestjs/throttler";
import { z } from "zod";

import { SUBJECTS, YoutubeService } from "./youtube.service.js";
import type { AppUser } from "../auth/auth.types.js";

const chipSchema = z.enum(["all", ...SUBJECTS]).default("all");
const searchSchema = z.string().trim().min(2).max(100);
const pageSchema = z.string().max(50).optional();
const idSchema = z.string().regex(/^[A-Za-z0-9_-]{11}$/);

// visitors who are not logged in can browse and search
@Controller("youtube")
@Authenticate({ optional: true })
@Throttle({ default: { limit: 60, ttl: 60_000 } })
export class YoutubeController {
  constructor(private readonly youtube: YoutubeService) {}

  @Get("subjects")
  subjects() {
    return SUBJECTS;
  }

  @Get("feed")
  feed(
    @CurrentUser() user: AppUser | null,
    @Query("chip", { schema: chipSchema }) chip: string,
  ) {
    let userId = null;
    if (user) userId = user.id;
    return this.youtube.feed(userId, chip);
  }

  @Get("search")
  search(
    @Query("q", { schema: searchSchema }) q: string,
    @Query("page", { schema: pageSchema }) page: string | undefined,
  ) {
    return this.youtube.search(q, page);
  }

  @Get("related/:youtubeId")
  async related(@Param("youtubeId", { schema: idSchema }) youtubeId: string) {
    const info = await this.youtube.videoInfo(youtubeId);
    if (!info) return { videos: [] };
    const videos = await this.youtube.related(info.title, youtubeId);
    return { videos };
  }
}
