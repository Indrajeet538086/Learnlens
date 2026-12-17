import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Req,
  Res,
  Dependencies,
  Bind,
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
import { AuthService } from "./auth.service.js";

function getCookie(request, name) {
  if (!request.cookies) return undefined;
  return request.cookies[name];
}

@Dependencies(AuthService)
@Controller("auth")
export class AuthController {
  constructor(auth) {
    this.auth = auth;
  }

  // returns { user: null } for a visitor, never a 401
  @Bind(Req(), Res({ passthrough: true }))
  @Public()
  @Get("session")
  async session(request, reply) {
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
  @Bind(Body({ schema: registerSchema }), Req())
  @Public()
  @Post("register")
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  register(body, request) {
    return this.auth.register(body, request.ip);
  }

  // the code from the email was typed: log the user in
  @Bind(Body({ schema: verifyEmailSchema }), Req(), Res({ passthrough: true }))
  @Public()
  @Post("verify-email")
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async verifyEmail(body, request, reply) {
    const user = await this.auth.verifyEmail(body.email, body.code);
    await this.auth.startSession(request, reply, user.id);
    return user;
  }

  @Bind(Body({ schema: resendCodeSchema }))
  @Public()
  @Post("resend-code")
  @HttpCode(200)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  resendCode(body) {
    return this.auth.resendCode(body.email);
  }

  @Bind(Body({ schema: loginSchema }), Req(), Res({ passthrough: true }))
  @Public()
  @Post("login")
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async login(body, request, reply) {
    const user = await this.auth.login(body, request.ip);
    await this.auth.startSession(request, reply, user.id);
    return user;
  }

  // gets a new pair of tokens
  @Bind(Req(), Res({ passthrough: true }))
  @Public()
  @Post("refresh")
  @HttpCode(200)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  async refresh(request, reply) {
    const userId = await this.auth.refresh(getCookie(request, "refresh_token"));
    await this.auth.startSession(request, reply, userId);
    return { ok: true };
  }

  // the accounts logged in on this device (empty for a visitor)
  @Bind(Req())
  @Public()
  @Get("accounts")
  async accounts(request) {
    return { accounts: await this.auth.accountList(request) };
  }

  // changes to another account that is logged in on this device
  @Bind(Body({ schema: switchSchema }), Req(), Res({ passthrough: true }))
  @Public()
  @Post("switch")
  @HttpCode(200)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  switchAccount(body, request, reply) {
    return this.auth.switchAccount(request, reply, body.id);
  }

  // logs out the account in use, another account on this device takes over
  @Bind(Req(), Res({ passthrough: true }))
  @Public()
  @Post("logout")
  @HttpCode(200)
  logout(request, reply) {
    return this.auth.logout(request, reply);
  }

  // logs out every account on this device
  @Bind(Res({ passthrough: true }))
  @Public()
  @Post("logout-all")
  @HttpCode(200)
  logoutAll(reply) {
    return this.auth.logoutAll(reply);
  }

  @Bind(CurrentUser())
  @Get("me")
  me(user) {
    return user;
  }
}
