import { BullModule } from "@nestjs/bullmq";
import { Module } from "@nestjs/common";
import { APP_GUARD } from "@nestjs/core";
import { AuthenticationModule } from "@nestjs/authentication";
import { ThrottlerGuard, ThrottlerModule } from "@nestjs/throttler";

import { AccountModule } from "./account/account.module.js";
import { AdminModule } from "./admin/admin.module.js";
import { AttentionModule } from "./attention/attention.module.js";
import { AuthModule } from "./auth/auth.module.js";
import { CommonModule } from "./common/common.module.js";
import { redis } from "./common/redis.js";
import { RedisThrottlerStorage } from "./common/redis-throttler.storage.js";
import { HealthController } from "./health.controller.js";
import { QuizModule } from "./quiz/quiz.module.js";
import { ReportsModule } from "./reports/reports.module.js";
import { VideosModule } from "./videos/videos.module.js";
import { YoutubeModule } from "./youtube/youtube.module.js";

@Module({
  imports: [
    // routes need a logged in user unless marked @Public()
    AuthenticationModule.forRoot({}),
    // 300 requests a minute per IP by default
    ThrottlerModule.forRoot({
      throttlers: [{ ttl: 60_000, limit: 300 }],
      storage: new RedisThrottlerStorage(redis),
    }),
    BullModule.forRoot({ connection: redis }),
    CommonModule,
    AuthModule,
    AccountModule,
    VideosModule,
    QuizModule,
    AttentionModule,
    ReportsModule,
    YoutubeModule,
    AdminModule,
  ],
  controllers: [HealthController],
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule {}
