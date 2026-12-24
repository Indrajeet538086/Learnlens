import { createHash, randomInt, timingSafeEqual } from "node:crypto";

import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  UnauthorizedException,
} from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { PasswordHasher } from "@nestjs/authentication";

import { MailService } from "../common/mail.service.js";
import { PrismaService } from "../common/prisma.service.js";
import { redis } from "../common/redis.js";
import { checkEmailDomain, config, isProduction } from "../config.js";

import { CaptchaService } from "./captcha.service.js";
import {
  domainCanReceiveMail,
  emailDomain,
  emailKey,
  isDisposable,
} from "./email-rules.js";
import type { FastifyReply, FastifyRequest } from "fastify";
import type { User } from "../generated/prisma/client.js";
import type { LoginBody, RegisterBody } from "./auth.schemas.js";
import type { AppUser } from "./auth.types.js";

const ACCESS_MINUTES = 15;
const REFRESH_DAYS = 7;

const CODE_MINUTES = 15; // how long a code works
const RESEND_SECONDS = 60; // wait before a new code
const MAX_CODE_TRIES = 5; // wrong guesses for one code
const MAX_CODES_PER_HOUR = 5;
const UNVERIFIED_HOURS = 24; // unverified accounts are deleted after this

const MAIL_TRIES = 3; // how often a failed email is sent again
const MAIL_RETRY_MS = 2000; // wait before the next try (2 s, then 4 s)

const MAX_ACCOUNTS = 5; // accounts that can be logged in on one device

// an account logged in on this device and its refresh token
type SavedAccount = { id: string; token: string };

const CAPTCHA_MESSAGE =
  "Please wait for the security check to finish and try again.";

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly passwordHasher: PasswordHasher,
    private readonly mail: MailService,
    private readonly captcha: CaptchaService,
  ) {}

  // creates the account, it can only be used after the emailed code is typed
  async register(body: RegisterBody, ip: string) {
    // captcha first, so bots don't use up the limits of real people
    if (!(await this.captcha.verify(body.captcha, ip))) {
      throw new BadRequestException(CAPTCHA_MESSAGE);
    }
    if (isDisposable(body.email)) {
      throw new BadRequestException(
        "Please use your real email address. Temporary email services are not allowed.",
      );
    }
    if (checkEmailDomain) {
      const canReceive = await domainCanReceiveMail(emailDomain(body.email));
      if (!canReceive) {
        throw new BadRequestException(
          "This email address can't receive email. Please check it for typing mistakes.",
        );
      }
    }
    await this.checkIpLimit(ip);

    // delete accounts that never verified their email
    await this.prisma.user.deleteMany({
      where: {
        emailVerifiedAt: null,
        createdAt: { lt: new Date(Date.now() - UNVERIFIED_HOURS * 3_600_000) },
      },
    });

    const key = emailKey(body.email);
    const existing = await this.prisma.user.findUnique({
      where: { emailKey: key },
    });
    if (existing && existing.emailVerifiedAt) {
      throw new ConflictException("This email is already registered");
    }

    const passwordHash = await this.passwordHasher.hash(body.password);
    let user: User;
    try {
      if (existing) {
        // an unfinished sign up is taken over by the new one
        user = await this.prisma.user.update({
          where: { id: existing.id },
          data: { name: body.name, email: body.email, passwordHash },
        });
      } else {
        user = await this.prisma.user.create({
          data: {
            name: body.name,
            email: body.email,
            emailKey: key,
            passwordHash,
          },
        });
      }
    } catch (error) {
      // P2002 = unique rule broken (two sign ups at the same time)
      if ((error as { code?: string }).code === "P2002") {
        throw new ConflictException("This email is already registered");
      }
      throw error;
    }

    await this.sendCode(user);
    return { email: user.email, needsVerification: true };
  }

  // limits new accounts per day from one ip
  async checkIpLimit(ip: string) {
    const day = new Date().toISOString().slice(0, 10);
    const key = `register-ip:${ip}:${day}`;
    const count = await redis.incr(key);
    if (count === 1) await redis.expire(key, 86_400);
    if (count > config.REGISTRATIONS_PER_IP_PER_DAY) {
      throw new HttpException(
        "Too many accounts were created from this network today. Please try again tomorrow.",
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  // emails a new 6 digit code, returns false if it was too soon or over the limit
  async sendCode(user: User) {
    let sentAt = 0;
    if (user.verifyCodeSentAt) sentAt = user.verifyCodeSentAt.getTime();
    if (Date.now() - sentAt < RESEND_SECONDS * 1000) return false;

    const sendKey = `verify-sends:${user.id}`;
    const sent = await redis.incr(sendKey);
    if (sent === 1) await redis.expire(sendKey, 3600);
    if (sent > MAX_CODES_PER_HOUR) return false;

    const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
    await this.prisma.user.update({
      where: { id: user.id },
      data: {
        verifyCodeHash: hashCode(user.id, code),
        verifyCodeExpires: new Date(Date.now() + CODE_MINUTES * 60_000),
        verifyAttempts: 0,
        verifyCodeSentAt: new Date(),
      },
    });

    // the email goes out in the background, so the sign up does not wait for the mail server
    this.sendInBackground(user, code);
    return true;
  }

  // sends the code email, tries again if the mail server fails. Never throws.
  async sendInBackground(user: User, code: string) {
    for (let attempt = 1; attempt <= MAIL_TRIES; attempt++) {
      try {
        await this.mail.sendVerificationCode(user.email, user.name, code);
        return;
      } catch (error) {
        this.logger.warn(
          `email to ${user.email} failed (try ${attempt} of ${MAIL_TRIES}): ${(error as Error).message}`,
        );
        if (attempt < MAIL_TRIES) await wait(MAIL_RETRY_MS * attempt);
      }
    }

    this.logger.error(`could not send the code to ${user.email}`);
    // nothing was sent, so the user can ask for a new code at once
    await this.prisma.user
      .update({ where: { id: user.id }, data: { verifyCodeSentAt: null } })
      .catch(function () {});
  }

  async verifyEmail(email: string, code: string) {
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user || user.emailVerifiedAt || !user.verifyCodeHash) {
      throw new BadRequestException(
        "This code is not valid. Please ask for a new one.",
      );
    }
    if (!user.verifyCodeExpires || user.verifyCodeExpires < new Date()) {
      throw new BadRequestException(
        "This code has expired. Please ask for a new one.",
      );
    }

    // count the try first in one query, so parallel guesses can't beat the limit
    const result = await this.prisma.user.updateMany({
      where: { id: user.id, verifyAttempts: { lt: MAX_CODE_TRIES } },
      data: { verifyAttempts: { increment: 1 } },
    });
    if (result.count === 0) {
      throw new BadRequestException(
        "Too many wrong tries. Please ask for a new code.",
      );
    }
    if (!sameHash(user.verifyCodeHash, hashCode(user.id, code))) {
      throw new BadRequestException(
        "Wrong code. Please check it and try again.",
      );
    }

    await this.prisma.user.update({
      where: { id: user.id },
      data: {
        emailVerifiedAt: new Date(),
        verifyCodeHash: null,
        verifyCodeExpires: null,
        verifyAttempts: 0,
      },
    });
    return publicUser(user);
  }

  // same answer whether or not the email has an account, so nobody can find who is registered
  async resendCode(email: string) {
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (user && !user.emailVerifiedAt) await this.sendCode(user);
    return { ok: true };
  }

  async login(body: LoginBody, ip: string) {
    // captcha first, before the lock and password check
    if (!(await this.captcha.verify(body.captcha, ip))) {
      throw new BadRequestException(CAPTCHA_MESSAGE);
    }

    // lock the account after too many wrong passwords
    const failKey = `login-fail:${body.email}`;
    let fails: string | number | null = await redis.get(failKey);
    if (fails === null || fails === undefined) fails = 0;
    if (Number(fails) >= config.LOGIN_FAILS_BEFORE_LOCK) {
      throw new HttpException(
        "Too many failed logins for this account. Try again in 15 minutes.",
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const user = await this.prisma.user.findUnique({
      where: { email: body.email },
    });

    // verify also runs for an unknown email, so both cases look the same
    let hash: string | undefined;
    if (user) hash = user.passwordHash;
    const valid = await this.passwordHasher.verify(body.password, hash);
    if (!valid || !user) {
      await redis.incr(failKey);
      await redis.expire(failKey, 15 * 60);
      throw new UnauthorizedException("Wrong email or password");
    }
    await redis.del(failKey);

    // right password but email not confirmed: send a new code
    if (!user.emailVerifiedAt) {
      try {
        await this.sendCode(user);
      } catch {
        // ignore, the message below is the same
      }
      throw new ForbiddenException(
        "Please verify your email first. We sent you a code.",
      );
    }
    return publicUser(user);
  }

  async refresh(refreshToken: string | undefined) {
    const userId = await this.readToken(refreshToken, "refresh");
    let user = null;
    if (userId) {
      user = await this.prisma.user.findUnique({
        where: { id: userId },
        select: { id: true, emailVerifiedAt: true },
      });
    }
    if (!user || !user.emailVerifiedAt) {
      throw new UnauthorizedException("Please log in again");
    }
    return user.id;
  }

  // returns { user } or { user: null }, never a 401. A good refresh token renews the login.
  async sessionUser(
    accessToken: string | undefined,
    refreshToken: string | undefined,
  ) {
    let userId = await this.readToken(accessToken, "access");
    const renewed = !userId;
    if (!userId) userId = await this.readToken(refreshToken, "refresh");
    if (!userId) return { user: null, renewed: false };

    const found = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        emailVerifiedAt: true,
      },
    });
    if (!found || !found.emailVerifiedAt) return { user: null, renewed: false };
    return { user: publicUser(found), renewed };
  }

  // returns the user id in a valid token of this kind, or null
  async readToken(
    token: string | undefined,
    kind: "access" | "refresh",
  ): Promise<string | null> {
    if (!token) return null;
    try {
      const claims = await this.jwt.verifyAsync(token);
      if (claims.type === kind) return claims.sub;
      return null;
    } catch {
      return null; // bad signature or expired
    }
  }

  // logs the user in on this device. The other accounts already logged in here stay in the list.
  async startSession(
    request: FastifyRequest,
    reply: FastifyReply,
    userId: string,
  ) {
    const saved = await this.savedAccounts(request);
    await this.setLoginCookies(reply, userId, saved);
  }

  async setLoginCookies(
    reply: FastifyReply,
    userId: string,
    saved: SavedAccount[],
  ) {
    const access = await this.jwt.signAsync(
      { sub: userId, type: "access" },
      { expiresIn: `${ACCESS_MINUTES}m` },
    );
    const refresh = await this.jwt.signAsync(
      { sub: userId, type: "refresh" },
      { expiresIn: `${REFRESH_DAYS}d` },
    );

    // httpOnly so scripts can't read it, sameSite lax against CSRF
    reply.setCookie("access_token", access, {
      httpOnly: true,
      sameSite: "lax",
      secure: isProduction,
      path: "/",
      maxAge: ACCESS_MINUTES * 60,
    });
    reply.setCookie("refresh_token", refresh, {
      httpOnly: true,
      sameSite: "lax",
      secure: isProduction,
      path: "/api/auth",
      maxAge: REFRESH_DAYS * 86400,
    });

    // the account in use goes first, then the others logged in on this device
    const list = [{ id: userId, token: refresh }];
    for (const item of saved) {
      if (item.id !== userId && list.length < MAX_ACCOUNTS) list.push(item);
    }
    this.writeSavedAccounts(reply, list);
  }

  // the "accounts" cookie keeps the refresh token of every account logged in on this device
  writeSavedAccounts(reply: FastifyReply, list: SavedAccount[]) {
    if (list.length === 0) {
      reply.clearCookie("accounts", { path: "/api/auth" });
      return;
    }
    const tokens = [];
    for (const item of list) tokens.push(item.token);
    const value = Buffer.from(JSON.stringify(tokens)).toString("base64url");

    reply.setCookie("accounts", value, {
      httpOnly: true,
      sameSite: "lax",
      secure: isProduction,
      path: "/api/auth",
      maxAge: REFRESH_DAYS * 86400,
    });
  }

  // the accounts logged in on this device: [{ id, token }], only tokens that still work
  async savedAccounts(request: FastifyRequest) {
    const cookie = getCookie(request, "accounts");
    if (!cookie) return [];

    let tokens;
    try {
      tokens = JSON.parse(Buffer.from(cookie, "base64url").toString());
    } catch {
      return [];
    }
    if (!Array.isArray(tokens)) return [];

    const list: SavedAccount[] = [];
    for (const token of tokens) {
      if (list.length >= MAX_ACCOUNTS) break;
      const id = await this.readToken(token, "refresh");
      if (!id) continue;

      let known = false;
      for (const item of list) {
        if (item.id === id) known = true;
      }
      if (!known) list.push({ id: id, token: token });
    }
    return list;
  }

  // name and email of the accounts on this device, for the "switch account" list
  async accountList(request: FastifyRequest) {
    const saved = await this.savedAccounts(request);
    const ids = [];
    for (const item of saved) ids.push(item.id);

    const users = await this.prisma.user.findMany({
      where: { id: { in: ids }, emailVerifiedAt: { not: null } },
      select: { id: true, name: true, email: true },
    });

    // keep the order of the cookie
    const accounts = [];
    for (const id of ids) {
      for (const user of users) {
        if (user.id === id) accounts.push(user);
      }
    }
    return accounts;
  }

  // changes to another account that is logged in on this device
  async switchAccount(
    request: FastifyRequest,
    reply: FastifyReply,
    userId: string,
  ) {
    const saved = await this.savedAccounts(request);
    let found = false;
    for (const item of saved) {
      if (item.id === userId) found = true;
    }
    if (!found) {
      throw new UnauthorizedException("Please log in to that account again");
    }

    const user = await this.findVerifiedUser(userId);
    if (!user) {
      throw new UnauthorizedException("Please log in to that account again");
    }

    await this.setLoginCookies(reply, userId, saved);
    return publicUser(user);
  }

  // logs out the account in use. If another account is logged in on this device, it takes over.
  async logout(request: FastifyRequest, reply: FastifyReply) {
    let current = await this.readToken(
      getCookie(request, "access_token"),
      "access",
    );
    if (!current) {
      current = await this.readToken(
        getCookie(request, "refresh_token"),
        "refresh",
      );
    }

    const saved = await this.savedAccounts(request);
    const others = [];
    for (const item of saved) {
      if (item.id !== current) others.push(item);
    }

    // the next account that still exists becomes the one in use
    for (const item of others) {
      const user = await this.findVerifiedUser(item.id);
      if (user) {
        await this.setLoginCookies(reply, user.id, others);
        return { ok: true, user: publicUser(user) };
      }
    }

    this.clearCookies(reply);
    this.writeSavedAccounts(reply, []);
    return { ok: true, user: null };
  }

  // logs out every account on this device (used when the user was idle too long)
  logoutAll(reply: FastifyReply) {
    this.clearCookies(reply);
    this.writeSavedAccounts(reply, []);
    return { ok: true };
  }

  async findVerifiedUser(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        emailVerifiedAt: true,
      },
    });
    if (!user || !user.emailVerifiedAt) return null;
    return user;
  }

  clearCookies(reply: FastifyReply) {
    reply.clearCookie("access_token", { path: "/" });
    reply.clearCookie("refresh_token", { path: "/api/auth" });
  }
}

function publicUser(user: AppUser) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
  };
}

// the user id is in the hash because the code is only 6 digits
function hashCode(userId: string, code: string) {
  return createHash("sha256").update(`${userId}:${code}`).digest("hex");
}

// constant time compare
function sameHash(a: string, b: string) {
  const one = Buffer.from(a);
  const two = Buffer.from(b);
  return one.length === two.length && timingSafeEqual(one, two);
}

export function getCookie(request: FastifyRequest, name: string) {
  if (!request.cookies) return undefined;
  return request.cookies[name];
}

function wait(ms: number) {
  return new Promise<void>(function (resolve) {
    setTimeout(resolve, ms);
  });
}
