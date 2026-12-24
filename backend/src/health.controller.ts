import { Controller, Get } from "@nestjs/common";
import { Public } from "@nestjs/authentication";
import { SkipThrottle } from "@nestjs/throttler";

// used by docker and load balancers
@Controller("health")
export class HealthController {
  @Public()
  @SkipThrottle()
  @Get()
  health() {
    return { status: "ok" };
  }
}
