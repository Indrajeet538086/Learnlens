import { createHash } from "node:crypto";

import {
  BadGatewayException,
  Injectable,
  ServiceUnavailableException,
  Dependencies,
} from "@nestjs/common";

import { AccountService } from "../account/account.service.js";
import { LEVEL_WORDS } from "../account/profile.js";
import { PrismaService } from "../common/prisma.service.js";
import { redis } from "../common/redis.js";
import { config } from "../config.js";
import { missedTopics, planFeed } from "./recommendations.js";
import {
  decodeEntities,
  isAcademic,
  parseDuration,
  topicFromTitle,
} from "./youtube-utils.js";

const API_URL = "https://www.googleapis.com/youtube/v3";
const CACHE_SECONDS = 6 * 3600;

// subject chips on the home page
export const SUBJECTS = [
  "Mathematics",
  "Physics",
  "Chemistry",
  "Biology",
  "Computer Science",
  "Programming",
  "Data Structures",
  "Machine Learning",
  "Economics",
  "History",
  "English Grammar",
  "Geography",
];

@Dependencies(PrismaService, AccountService)
@Injectable()
export class YoutubeService {
  constructor(prisma, account) {
    this.prisma = prisma;
    this.account = account;
  }

  async callApi(path, params) {
    if (!config.YOUTUBE_API_KEY) {
      throw new ServiceUnavailableException(
        "YouTube is not set up on this server",
      );
    }
    const query = new URLSearchParams(params);
    query.set("key", config.YOUTUBE_API_KEY);
    const response = await fetch(`${API_URL}/${path}?${query}`, {
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      throw new BadGatewayException("YouTube did not answer, please try again");
    }
    return await response.json();
  }

  // a search costs 100 of the 10,000 daily quota units, so answers are cached in redis
  async cached(name, load) {
    const key = "yt:" + createHash("sha256").update(name).digest("hex");
    const saved = await redis.get(key);
    if (saved) return JSON.parse(saved);

    const fresh = await load();
    await redis.set(key, JSON.stringify(fresh), "EX", CACHE_SECONDS);
    return fresh;
  }

  // length, views etc. for a list of ids
  async details(ids) {
    if (ids.length === 0) return [];
    const data = await this.callApi("videos", {
      part: "snippet,contentDetails,statistics",
      id: ids.join(","),
    });
    return data.items.map((item) => this.toCard(item));
  }

  toCard(item) {
    const thumbs = item.snippet.thumbnails;
    let thumb = thumbs.high;
    if (thumb === undefined || thumb === null) thumb = thumbs.medium;
    if (thumb === undefined || thumb === null) thumb = thumbs.default;

    let views = 0;
    if (item.statistics && item.statistics.viewCount) {
      views = Number(item.statistics.viewCount);
    }
    let categoryId = item.snippet.categoryId;
    if (categoryId === undefined || categoryId === null) categoryId = "";

    return {
      youtubeId: item.id,
      title: decodeEntities(item.snippet.title),
      channel: item.snippet.channelTitle,
      thumbnail: thumb.url,
      duration: parseDuration(item.contentDetails.duration),
      views,
      publishedAt: item.snippet.publishedAt,
      categoryId,
    };
  }

  async search(query, pageToken, count, language) {
    if (count === undefined) count = 24;
    if (language === undefined) language = "en";
    const page = pageToken || "";
    const name = `search|${query.toLowerCase()}|${page}|${count}|${language}`;
    return this.cached(name, () =>
      this.loadSearch(query, pageToken, count, language),
    );
  }

  async loadSearch(query, pageToken, count, language) {
    const params = {
      part: "id",
      q: query,
      type: "video",
      maxResults: String(count),
      safeSearch: "strict",
      videoEmbeddable: "true", // only videos that play inside the app
      videoCaption: "closedCaption", // captions are needed for the transcript
      relevanceLanguage: language,
    };
    if (pageToken) params.pageToken = pageToken;

    const data = await this.callApi("search", params);
    const ids = [];
    for (const item of data.items) {
      ids.push(item.id.videoId);
    }
    const videos = await this.details(ids);

    const lessons = [];
    for (const video of videos) {
      if (video.duration >= 180 && isAcademic(video.categoryId)) {
        lessons.push(video);
      }
    }
    let nextPage = data.nextPageToken;
    if (nextPage === undefined || nextPage === null) nextPage = null;
    return { videos: lessons, nextPage };
  }

  async videoInfo(youtubeId) {
    const cards = await this.details([youtubeId]);
    if (cards.length === 0) return null;
    return cards[0];
  }

  // "Up next" on the watch page
  async related(title, excludeId) {
    const result = await this.search(
      `${topicFromTitle(title)} lecture`,
      undefined,
      12,
    );
    return result.videos.filter((v) => v.youtubeId !== excludeId);
  }

  // the home page: one chip gives one row, "all" gives a row per recommendation
  async feed(userId, chip) {
    let profile = null;
    if (userId) profile = await this.account.getProfile(userId);
    let language = "en";
    if (profile && profile.language) language = profile.language;

    if (chip !== "all") {
      let level = "";
      if (profile) level = LEVEL_WORDS[profile.level];
      const query = `${chip} ${level} lecture`.replace(/\s+/g, " ");
      const result = await this.search(query, undefined, 24, language);
      return { sections: [{ title: chip, videos: result.videos }] };
    }

    let watched = [];
    let missed = [];
    if (userId) {
      watched = await this.prisma.watchHistory.findMany({
        where: { userId },
        orderBy: { watchedAt: "desc" },
        take: 20,
        include: { video: true },
      });
      missed = await this.getMissedTopics(userId);
    }

    const titles = [];
    for (const item of watched) {
      titles.push(item.video.title);
    }
    const rows = planFeed({
      watchedTitles: titles,
      profile,
      missed,
      day: Math.floor(Date.now() / 86_400_000),
    });

    // run all searches at once, most come from the cache
    const searches = [];
    for (let i = 0; i < rows.length; i++) {
      // the last row (popular lessons) gets more videos
      let count = 12;
      if (i === rows.length - 1) count = 24;
      searches.push(this.search(rows[i].query, undefined, count, language));
    }
    const results = await Promise.all(searches);

    // never show a video twice, and skip what the user already watched
    const shown = [];
    for (const item of watched) {
      if (item.video.youtubeId) shown.push(item.video.youtubeId);
    }
    const sections = [];
    for (let i = 0; i < rows.length; i++) {
      const videos = [];
      for (const v of results[i].videos) {
        if (shown.includes(v.youtubeId)) continue;
        videos.push(v);
      }
      for (const v of videos) shown.push(v.youtubeId);
      if (videos.length > 0) sections.push({ title: rows[i].title, videos });
    }
    return { sections };
  }

  // topics the user answered wrongly in their last 10 quizzes
  async getMissedTopics(userId) {
    const attempts = await this.prisma.quizAttempt.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      take: 10,
    });
    if (attempts.length === 0) return [];

    const wanted = [];
    const simple = [];
    for (const a of attempts) {
      wanted.push({ videoId: a.videoId, part: a.part });
      simple.push({ videoId: a.videoId, part: a.part, answers: a.answers });
    }
    const questions = await this.prisma.question.findMany({
      where: { OR: wanted },
      select: {
        id: true,
        videoId: true,
        part: true,
        topic: true,
        correctIndex: true,
      },
    });
    return missedTopics(simple, questions);
  }
}
