import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Put,
  Res,
} from "@nestjs/common";
import { CurrentUser } from "@nestjs/authentication";
import { Throttle } from "@nestjs/throttler";

import { z } from "zod";

import { videoIdSchema } from "../videos/videos.schemas.js";
import { AccountService } from "./account.service.js";
import { profileSchema } from "./profile.js";
import { settingsUpdateSchema } from "./settings.js";
import type { FastifyReply } from "fastify";
import type { AppUser } from "../auth/auth.types.js";
import type { SaveVideoBody } from "./account.service.js";
import type { AcademicProfile } from "./profile.js";
import type { SettingsUpdate } from "./settings.js";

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
type DeleteAccountBody = z.infer<typeof deleteAccountSchema>;

@Controller("account")
export class AccountController {
  constructor(private readonly account: AccountService) {}

  @Get("settings")
  settings(@CurrentUser() user: AppUser) {
    return this.account.getSettings(user.id);
  }

  @Put("settings")
  updateSettings(
    @CurrentUser() user: AppUser,
    @Body({ schema: settingsUpdateSchema }) body: SettingsUpdate,
  ) {
    return this.account.updateSettings(user.id, body);
  }

  // null until the profile form is filled in
  @Get("profile")
  async profile(@CurrentUser() user: AppUser) {
    return { profile: await this.account.getProfile(user.id) };
  }

  @Put("profile")
  saveProfile(
    @CurrentUser() user: AppUser,
    @Body({ schema: profileSchema }) body: AcademicProfile,
  ) {
    return this.account.saveProfile(user.id, body);
  }

  // reset academic details
  @Delete("profile")
  resetProfile(@CurrentUser() user: AppUser) {
    return this.account.resetProfile(user.id);
  }

  // deletes the account, few tries a minute so the password cant be guessed
  @Delete()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  async deleteAccount(
    @CurrentUser() user: AppUser,
    @Body({ schema: deleteAccountSchema }) body: DeleteAccountBody,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const result = await this.account.deleteAccount(user.id, body.password);
    // log out in this browser too
    reply.clearCookie("access_token", { path: "/" });
    reply.clearCookie("refresh_token", { path: "/api/auth" });
    return result;
  }

  @Get("history")
  history(@CurrentUser() user: AppUser) {
    return this.account.history(user.id);
  }

  @Delete("history")
  clearHistory(@CurrentUser() user: AppUser) {
    return this.account.clearHistory(user.id);
  }

  @Delete("history/:videoId")
  removeHistory(
    @CurrentUser() user: AppUser,
    @Param("videoId", { schema: videoIdSchema }) videoId: string,
  ) {
    return this.account.removeHistory(user.id, videoId);
  }

  @Get("saved")
  saved(@CurrentUser() user: AppUser) {
    return this.account.saved(user.id);
  }

  @Post("saved")
  save(
    @CurrentUser() user: AppUser,
    @Body({ schema: saveSchema }) body: SaveVideoBody,
  ) {
    return this.account.save(user.id, body);
  }

  @Delete("saved/:youtubeId")
  unsave(
    @CurrentUser() user: AppUser,
    @Param("youtubeId", { schema: youtubeIdSchema }) youtubeId: string,
  ) {
    return this.account.unsave(user.id, youtubeId);
  }
}
