import {
  Injectable,
  Logger,
  ServiceUnavailableException,
} from "@nestjs/common";

import { config } from "../config.js";

// checks the security check token with Cloudflare Turnstile
@Injectable()
export class CaptchaService {
  logger = new Logger(CaptchaService.name);

  async verify(token, ip) {
    if (!token) return false;

    let answer;
    try {
      const response = await fetch(
        "https://challenges.cloudflare.com/turnstile/v0/siteverify",
        {
          method: "POST",
          body: new URLSearchParams({
            secret: config.TURNSTILE_SECRET_KEY,
            response: token,
            remoteip: ip,
          }),
          signal: AbortSignal.timeout(5000),
        },
      );
      answer = await response.json();
    } catch (error) {
      this.logger.error(`could not check the captcha: ${error.message}`);
      throw new ServiceUnavailableException(
        "We couldn't check that you are human right now. Please try again in a moment.",
      );
    }
    return answer.success === true;
  }
}
