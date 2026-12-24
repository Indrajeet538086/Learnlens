import { Module } from "@nestjs/common";
import { JwtModule } from "@nestjs/jwt";

import { config } from "../config.js";
import { AuthController } from "./auth.controller.js";
import { AuthService } from "./auth.service.js";
import { CaptchaService } from "./captcha.service.js";
import { CookieTokenProvider } from "./cookie-token.provider.js";

@Module({
  imports: [JwtModule.register({ secret: config.JWT_SECRET })],
  controllers: [AuthController],
  providers: [AuthService, CookieTokenProvider, CaptchaService],
})
export class AuthModule {}
