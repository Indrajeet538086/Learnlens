import { Module } from "@nestjs/common";

import { AccountController } from "./account.controller.js";
import { AccountService } from "./account.service.js";

// settings, watch history and watch later list
@Module({
  controllers: [AccountController],
  providers: [AccountService],
  exports: [AccountService],
})
export class AccountModule {}
