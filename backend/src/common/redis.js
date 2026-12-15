import { Redis } from "ioredis";

import { config } from "../config.js";

// one connection per process; BullMQ needs maxRetriesPerRequest null
export const redis = new Redis(config.REDIS_URL, {
  maxRetriesPerRequest: null,
  lazyConnect: true,
});
