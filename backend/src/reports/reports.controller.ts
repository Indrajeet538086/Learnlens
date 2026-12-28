import { Controller, Get, Param, Query } from "@nestjs/common";
import { CurrentUser } from "@nestjs/authentication";
import { Throttle } from "@nestjs/throttler";
import { z } from "zod";

import { videoIdSchema } from "../videos/videos.schemas.js";
import { ReportsService } from "./reports.service.js";
import type { AppUser } from "../auth/auth.types.js";

@Controller("videos/:id/report")
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Get()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  get(
    @CurrentUser() user: AppUser,
    @Param("id", { schema: videoIdSchema }) id: string,
    @Query("refresh", { schema: z.stringbool().default(false) })
    refresh: boolean,
  ) {
    return this.reports.get(user.id, id, refresh);
  }
}
