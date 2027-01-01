import { Controller, ForbiddenException, Get, Query } from "@nestjs/common";
import { CurrentUser } from "@nestjs/authentication";
import { z } from "zod";

import { AdminService } from "./admin.service.js";
import type { AppUser } from "../auth/auth.types.js";

// days for the charts: 7, 30 or 90 (30 if not given)
const daysSchema = z.enum(["7", "30", "90"]).default("30").transform(Number);

@Controller("admin")
export class AdminController {
  constructor(private readonly admin: AdminService) {}

  @Get("analytics")
  analytics(
    @CurrentUser() user: AppUser,
    @Query("days", { schema: daysSchema }) days: number,
  ) {
    onlyAdmins(user);
    return this.admin.analytics(days);
  }
}

// the role is read from the database on every request
function onlyAdmins(user: AppUser) {
  if (user.role !== "admin") {
    throw new ForbiddenException("Only admins can see this page");
  }
}
