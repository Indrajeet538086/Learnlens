import { BadRequestException, Injectable } from "@nestjs/common";
import { PasswordHasher } from "@nestjs/authentication";

import { PrismaService } from "../common/prisma.service.js";
import { StorageService } from "../common/storage.service.js";
import { Prisma } from "../generated/prisma/client.js";
import { readProfile } from "./profile.js";
import { readSettings } from "./settings.js";
import type { AcademicProfile } from "./profile.js";
import type { SettingsUpdate } from "./settings.js";

export type SaveVideoBody = {
  youtubeId: string;
  title: string;
  channel: string;
  thumbnail: string;
  duration: number;
};

@Injectable()
export class AccountService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly passwordHasher: PasswordHasher,
  ) {}

  async getSettings(userId: string) {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { settings: true },
    });
    return readSettings(user.settings);
  }

  async updateSettings(userId: string, changes: SettingsUpdate) {
    const current = await this.getSettings(userId);
    const settings = Object.assign({}, current, changes);
    await this.prisma.user.update({
      where: { id: userId },
      data: { settings },
    });
    return settings;
  }

  async getProfile(userId: string) {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { academicProfile: true },
    });
    return readProfile(user.academicProfile);
  }

  async saveProfile(userId: string, profile: AcademicProfile) {
    await this.prisma.user.update({
      where: { id: userId },
      data: { academicProfile: profile },
    });
    return profile;
  }

  // forget the answers, recommendations go back to the general feed
  async resetProfile(userId: string) {
    await this.prisma.user.update({
      where: { id: userId },
      data: { academicProfile: Prisma.DbNull },
    });
    return { profile: null };
  }

  // asks for the password again so a computer left logged in can't delete the account
  async deleteAccount(userId: string, password: string) {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { passwordHash: true },
    });
    const valid = await this.passwordHasher.verify(password, user.passwordHash);
    if (!valid) throw new BadRequestException("Wrong password");

    // uploaded files are in storage, the database can't delete them
    const uploads = await this.prisma.video.findMany({
      where: { ownerId: userId },
      select: { id: true },
    });
    for (const video of uploads) {
      await this.storage.deleteFolder(`videos/${video.id}/`);
    }

    // the rest is deleted by onDelete: Cascade in schema.prisma
    await this.prisma.user.delete({ where: { id: userId } });
    return { ok: true };
  }

  // does nothing when history is paused
  async recordWatch(userId: string, videoId: string) {
    const settings = await this.getSettings(userId);
    if (settings.pauseHistory) return;
    await this.prisma.watchHistory.upsert({
      where: { userId_videoId: { userId, videoId } },
      create: { userId, videoId },
      update: { watchedAt: new Date() },
    });
  }

  async history(userId: string) {
    const rows = await this.prisma.watchHistory.findMany({
      where: { userId },
      orderBy: { watchedAt: "desc" },
      take: 200,
      include: { video: { include: { library: { where: { userId } } } } },
    });

    const result = [];
    for (const row of rows) {
      const video = row.video;
      let thumbnail = null;
      if (video.youtubeId) {
        thumbnail = `https://i.ytimg.com/vi/${video.youtubeId}/hqdefault.jpg`;
      }
      let lastPosition = 0;
      if (video.library[0] && video.library[0].lastPosition !== undefined) {
        lastPosition = video.library[0].lastPosition;
      }
      result.push({
        videoId: video.id,
        title: video.title,
        channel: video.channel,
        source: video.source,
        duration: video.duration,
        thumbnail,
        lastPosition,
        watchedAt: row.watchedAt,
      });
    }
    return result;
  }

  async removeHistory(userId: string, videoId: string) {
    await this.prisma.watchHistory.deleteMany({ where: { userId, videoId } });
    return { ok: true };
  }

  async clearHistory(userId: string) {
    await this.prisma.watchHistory.deleteMany({ where: { userId } });
    return { ok: true };
  }

  async saved(userId: string) {
    const rows = await this.prisma.savedVideo.findMany({
      where: { userId },
      orderBy: { savedAt: "desc" },
    });
    return rows.map((row) => ({
      youtubeId: row.youtubeId,
      title: row.title,
      channel: row.channel,
      thumbnail: row.thumbnail,
      duration: row.duration,
      savedAt: row.savedAt,
    }));
  }

  async save(userId: string, video: SaveVideoBody) {
    const data = Object.assign({ userId }, video);
    await this.prisma.savedVideo.upsert({
      where: { userId_youtubeId: { userId, youtubeId: video.youtubeId } },
      create: data,
      update: {},
    });
    return { saved: true };
  }

  async unsave(userId: string, youtubeId: string) {
    await this.prisma.savedVideo.deleteMany({ where: { userId, youtubeId } });
    return { saved: false };
  }
}
