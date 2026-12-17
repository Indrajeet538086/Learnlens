import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Put,
  Res,
  Dependencies,
  Bind,
} from "@nestjs/common";
import { CurrentUser } from "@nestjs/authentication";
import { Throttle } from "@nestjs/throttler";

import { z } from "zod";

import { videoIdSchema } from "../videos/videos.schemas.js";
import { AccountService } from "./account.service.js";
import { profileSchema } from "./profile.js";
import { settingsUpdateSchema } from "./settings.js";

const youtubeIdSchema = z.string().regex(/^[A-Za-z0-9_-]{11}$/);

const saveSchema = z.object({
  youtubeId: youtubeIdSchema,
  title: z.string().trim().min(1).max(300),
  channel: z.string().trim().max(200),
  // only youtube thumbnails
  thumbnail: z.url().startsWith("https://i.ytimg.com/"),
  duration: z.number().int().min(0).max(86_400),
});

const deleteAccountSchema = z.strictObject({
  password: z.string().min(1).max(200),
});

@Dependencies(AccountService)
@Controller("account")
export class AccountController {
  constructor(account) {
    this.account = account;
  }

  @Bind(CurrentUser())
  @Get("settings")
  settings(user) {
    return this.account.getSettings(user.id);
  }

  @Bind(CurrentUser(), Body({ schema: settingsUpdateSchema }))
  @Put("settings")
  updateSettings(user, body) {
    return this.account.updateSettings(user.id, body);
  }

  // null until the profile form is filled in
  @Bind(CurrentUser())
  @Get("profile")
  async profile(user) {
    return { profile: await this.account.getProfile(user.id) };
  }

  @Bind(CurrentUser(), Body({ schema: profileSchema }))
  @Put("profile")
  saveProfile(user, body) {
    return this.account.saveProfile(user.id, body);
  }

  // reset academic details
  @Bind(CurrentUser())
  @Delete("profile")
  resetProfile(user) {
    return this.account.resetProfile(user.id);
  }

  // deletes the account, few tries a minute so the password cant be guessed
  @Bind(
    CurrentUser(),
    Body({ schema: deleteAccountSchema }),
    Res({ passthrough: true }),
  )
  @Delete()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  async deleteAccount(user, body, reply) {
    const result = await this.account.deleteAccount(user.id, body.password);
    // log out in this browser too
    reply.clearCookie("access_token", { path: "/" });
    reply.clearCookie("refresh_token", { path: "/api/auth" });
    return result;
  }

  @Bind(CurrentUser())
  @Get("history")
  history(user) {
    return this.account.history(user.id);
  }

  @Bind(CurrentUser())
  @Delete("history")
  clearHistory(user) {
    return this.account.clearHistory(user.id);
  }

  @Bind(CurrentUser(), Param("videoId", { schema: videoIdSchema }))
  @Delete("history/:videoId")
  removeHistory(user, videoId) {
    return this.account.removeHistory(user.id, videoId);
  }

  @Bind(CurrentUser())
  @Get("saved")
  saved(user) {
    return this.account.saved(user.id);
  }

  @Bind(CurrentUser(), Body({ schema: saveSchema }))
  @Post("saved")
  save(user, body) {
    return this.account.save(user.id, body);
  }

  @Bind(CurrentUser(), Param("youtubeId", { schema: youtubeIdSchema }))
  @Delete("saved/:youtubeId")
  unsave(user, youtubeId) {
    return this.account.unsave(user.id, youtubeId);
  }
}
