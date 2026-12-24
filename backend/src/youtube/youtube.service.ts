import { createHash } from "node:crypto";

import {
  BadGatewayException,
  Injectable,
  ServiceUnavailableException,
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
import type { Video } from "../generated/prisma/client.js";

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

// a video in the lists of the app
export type VideoCard = {
  youtubeId: string;
  title: string;
  channel: string;
  thumbnail: string;
  duration: number;
  views: number;
  publishedAt: string;
  categoryId: string;
};

// the parts of YouTube's answers that we read
type Thumbnail = { url: string };
type VideoItem = {
  id: string;
  snippet: {
    title: string;
    channelTitle: string;
    publishedAt: string;
    categoryId?: string;
    thumbnails: { high?: Thumbnail; medium?: Thumbnail; default?: Thumbnail };
  };
  contentDetails: { duration: string };
  statistics?: { viewCount?: string };
};
type SearchAnswer = {
  items: { id: { videoId: string } }[];
  nextPageToken?: string;
};
type SearchResult = { videos: VideoCard[]; nextPage: string | null };

@Injectable()
export class YoutubeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly account: AccountService,
  ) {}

  async callApi<T>(path: string, params: Record<string, string>): Promise<T> {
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
    return (await response.json()) as T;
  }

  // a search costs 100 of the 10,000 daily quota units, so answers are cached in redis
  async cached<T>(name: string, load: () => Promise<T>): Promise<T> {
    const key = "yt:" + createHash("sha256").update(name).digest("hex");
    const saved = await redis.get(key);
    if (saved) return JSON.parse(saved);

    const fresh = await load();
    await redis.set(key, JSON.stringify(fresh), "EX", CACHE_SECONDS);
    return fresh;
  }

  // length, views etc. for a list of ids
  async details(ids: string[]) {
    if (ids.length === 0) return [];
    const data = await this.callApi<{ items: VideoItem[] }>("videos", {
      part: "snippet,contentDetails,statistics",
      id: ids.join(","),
    });
    return data.items.map((item) => this.toCard(item));
  }

  toCard(item: VideoItem): VideoCard {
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
      thumbnail: thumb!.url,
      duration: parseDuration(item.contentDetails.duration),
      views,
      publishedAt: item.snippet.publishedAt,
      categoryId,
    };
  }

  async search(
    query: string,
    pageToken?: string,
    count?: number,
    language?: string,
  ) {
    if (count === undefined) count = 24;
    if (language === undefined) language = "en";
    const page = pageToken || "";
    const name = `search|${query.toLowerCase()}|${page}|${count}|${language}`;
    return this.cached(name, () =>
      this.loadSearch(query, pageToken, count, language),
    );
  }

  async loadSearch(
    query: string,
    pageToken: string | undefined,
    count: number,
    language: string,
  ): Promise<SearchResult> {
    const params: Record<string, string> = {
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

    const data = await this.callApi<SearchAnswer>("search", params);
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
    let nextPage: string | null | undefined = data.nextPageToken;
    if (nextPage === undefined || nextPage === null) nextPage = null;
    return { videos: lessons, nextPage };
  }

  async videoInfo(youtubeId: string) {
    const cards = await this.details([youtubeId]);
    if (cards.length === 0) return null;
    return cards[0];
  }

  // "Up next" on the watch page
  async related(title: string, excludeId: string) {
    const result = await this.search(
      `${topicFromTitle(title)} lecture`,
      undefined,
      12,
    );
    return result.videos.filter((v) => v.youtubeId !== excludeId);
  }

  // the home page: one chip gives one row, "all" gives a row per recommendation
  async feed(userId: string | null, chip: string) {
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

    let watched: { video: Video }[] = [];
    let missed: string[] = [];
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
    const shown: string[] = [];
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
  async getMissedTopics(userId: string) {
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
      simple.push({
        videoId: a.videoId,
        part: a.part,
        answers: a.answers as Record<string, number>,
      });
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
