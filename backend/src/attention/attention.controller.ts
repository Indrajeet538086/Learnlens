import { Body, Controller, Param, Post } from "@nestjs/common";
import { CurrentUser } from "@nestjs/authentication";
import { Throttle } from "@nestjs/throttler";
import { z } from "zod";

import { PrismaService } from "../common/prisma.service.js";
import { videoIdSchema } from "../videos/videos.schemas.js";
import { VideosService } from "../videos/videos.service.js";
import type { AppUser } from "../auth/auth.types.js";

const ATTENTION_STATES = [
  "focused",
  "notes",
  "sleepy",
  "tired",
  "distracted",
  "disturbed",
  "away",
];

const attentionSchema = z.object({
  events: z
    .array(
      z.object({
        videoTime: z.number().min(0),
        state: z.enum(ATTENTION_STATES),
        seconds: z.number().gt(0).max(60),
      }),
    )
    .max(50),
});
type AttentionBody = z.infer<typeof attentionSchema>;

// the camera is read in the browser, we only get small summaries, never pictures
@Controller("videos/:id/attention")
export class AttentionController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly videos: VideosService,
  ) {}

  @Post()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  async save(
    @CurrentUser() user: AppUser,
    @Param("id", { schema: videoIdSchema }) id: string,
    @Body({ schema: attentionSchema }) body: AttentionBody,
  ) {
    await this.videos.getUserVideo(user.id, id);
    const data = [];
    for (const event of body.events) {
      data.push({
        userId: user.id,
        videoId: id,
        videoTime: event.videoTime,
        state: event.state,
        seconds: event.seconds,
      });
    }
    await this.prisma.attentionLog.createMany({ data });
    return { saved: body.events.length };
  }
}
