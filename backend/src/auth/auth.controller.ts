import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Req,
  Res,
} from "@nestjs/common";
import { CurrentUser, Public } from "@nestjs/authentication";
import { Throttle } from "@nestjs/throttler";

import {
  loginSchema,
  registerSchema,
  resendCodeSchema,
  switchSchema,
  verifyEmailSchema,
} from "./auth.schemas.js";
import { config, emailsAreCaught } from "../config.js";
import { AuthService, getCookie } from "./auth.service.js";
import type { FastifyReply, FastifyRequest } from "fastify";
import type {
  LoginBody,
  RegisterBody,
  ResendCodeBody,
  SwitchBody,
  VerifyEmailBody,
} from "./auth.schemas.js";
import type { AppUser } from "./auth.types.js";

@Controller("auth")
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  // returns { user: null } for a visitor, never a 401
  @Public()
  @Get("session")
  async session(
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const result = await this.auth.sessionUser(
      getCookie(request, "access_token"),
      getCookie(request, "refresh_token"),
    );
    if (result.user && result.renewed) {
      await this.auth.startSession(request, reply, result.user.id);
    }
    return { user: result.user };
  }

  // locally the emails are caught by mailpit, the page tells the user
  @Public()
  @Get("mail-mode")
  mailMode() {
    return { caught: emailsAreCaught };
  }

  // public key of the captcha box
  @Public()
  @Get("captcha")
  captchaKey() {
    return { siteKey: config.TURNSTILE_SITE_KEY };
  }

  // creates the account and emails a code, login happens after the code
  @Public()
  @Post("register")
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  register(
    @Body({ schema: registerSchema }) body: RegisterBody,
    @Req() request: FastifyRequest,
  ) {
    return this.auth.register(body, request.ip);
  }

  // the code from the email was typed: log the user in
  @Public()
  @Post("verify-email")
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async verifyEmail(
    @Body({ schema: verifyEmailSchema }) body: VerifyEmailBody,
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const user = await this.auth.verifyEmail(body.email, body.code);
    await this.auth.startSession(request, reply, user.id);
    return user;
  }

  @Public()
  @Post("resend-code")
  @HttpCode(200)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  resendCode(@Body({ schema: resendCodeSchema }) body: ResendCodeBody) {
    return this.auth.resendCode(body.email);
  }

  @Public()
  @Post("login")
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async login(
    @Body({ schema: loginSchema }) body: LoginBody,
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const user = await this.auth.login(body, request.ip);
    await this.auth.startSession(request, reply, user.id);
    return user;
  }

  // gets a new pair of tokens
  @Public()
  @Post("refresh")
  @HttpCode(200)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  async refresh(
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const userId = await this.auth.refresh(getCookie(request, "refresh_token"));
    await this.auth.startSession(request, reply, userId);
    return { ok: true };
  }

  // the accounts logged in on this device (empty for a visitor)
  @Public()
  @Get("accounts")
  async accounts(@Req() request: FastifyRequest) {
    return { accounts: await this.auth.accountList(request) };
  }

  // changes to another account that is logged in on this device
  @Public()
  @Post("switch")
  @HttpCode(200)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  switchAccount(
    @Body({ schema: switchSchema }) body: SwitchBody,
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    return this.auth.switchAccount(request, reply, body.id);
  }

  // logs out the account in use, another account on this device takes over
  @Public()
  @Post("logout")
  @HttpCode(200)
  logout(
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    return this.auth.logout(request, reply);
  }

  // logs out every account on this device
  @Public()
  @Post("logout-all")
  @HttpCode(200)
  logoutAll(@Res({ passthrough: true }) reply: FastifyReply) {
    return this.auth.logoutAll(reply);
  }

  @Get("me")
  me(@CurrentUser() user: AppUser) {
    return user;
  }
}
