import { Injectable, type ExecutionContext } from "@nestjs/common";
import {
  AuthenticationError,
  AuthenticationProvider,
  AuthenticationRegistry,
} from "@nestjs/authentication";

import { PrismaService } from "../common/prisma.service.js";
import { AuthService } from "./auth.service.js";
import type { FastifyRequest } from "fastify";
import type { AppUser } from "./auth.types.js";

// finds the logged in user from the access token cookie or the Bearer header
@Injectable()
export class CookieTokenProvider extends AuthenticationProvider<AppUser> {
  constructor(
    private readonly auth: AuthService,
    private readonly prisma: PrismaService,
    registry: AuthenticationRegistry,
  ) {
    super();
    registry.registerProvider(this);
  }

  async authenticate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<FastifyRequest>();
    const token = this.findToken(context, request);
    if (!token) {
      return null;
    }

    const userId = await this.auth.readToken(token, "access");
    let user = null;
    // load the user on every request so deleted accounts stop working
    if (userId) {
      user = await this.prisma.user.findUnique({
        where: { id: userId },
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          emailVerifiedAt: true,
        },
      });
    }
    if (!user || !user.emailVerifiedAt) {
      throw new AuthenticationError("Please log in");
    }
    return {
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
      },
    };
  }

  findToken(context: ExecutionContext, request: FastifyRequest) {
    if (request.cookies && request.cookies.access_token) {
      return request.cookies.access_token;
    }
    const header = this.header(context, "authorization");
    if (header && header.startsWith("Bearer ")) {
      return header.slice(7);
    }
    return undefined;
  }
}
