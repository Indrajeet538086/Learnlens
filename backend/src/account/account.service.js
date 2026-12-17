import { BadRequestException, Injectable, Dependencies } from "@nestjs/common";
import { PasswordHasher } from "@nestjs/authentication";

import { PrismaService } from "../common/prisma.service.js";
import { StorageService } from "../common/storage.service.js";
import { Prisma } from "../generated/prisma/client.js";
import { readProfile } from "./profile.js";
import { readSettings } from "./settings.js";

@Dependencies(PrismaService, StorageService, PasswordHasher)
@Injectable()
export class AccountService {
  constructor(prisma, storage, passwordHasher) {
    this.prisma = prisma;
    this.storage = storage;
    this.passwordHasher = passwordHasher;
  }

  async getSettings(userId) {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { settings: true },
    });
    return readSettings(user.settings);
  }

  async updateSettings(userId, changes) {
    const current = await this.getSettings(userId);
    const settings = Object.assign({}, current, changes);
    await this.prisma.user.update({
      where: { id: userId },
      data: { settings },
    });
    return settings;
  }

  async getProfile(userId) {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { academicProfile: true },
    });
    return readProfile(user.academicProfile);
  }

  async saveProfile(userId, profile) {
    await this.prisma.user.update({
      where: { id: userId },
      data: { academicProfile: profile },
    });
    return profile;
  }

  // forget the answers, recommendations go back to the general feed
  async resetProfile(userId) {
    await this.prisma.user.update({
      where: { id: userId },
      data: { academicProfile: Prisma.DbNull },
    });
    return { profile: null };
  }

  // asks for the password again so a computer left logged in can't delete the account
  async deleteAccount(userId, password) {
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
  async recordWatch(userId, videoId) {
    const settings = await this.getSettings(userId);
    if (settings.pauseHistory) return;
    await this.prisma.watchHistory.upsert({
      where: { userId_videoId: { userId, videoId } },
      create: { userId, videoId },
      update: { watchedAt: new Date() },
    });
  }

  async history(userId) {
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

  async removeHistory(userId, videoId) {
    await this.prisma.watchHistory.deleteMany({ where: { userId, videoId } });
    return { ok: true };
  }

  async clearHistory(userId) {
    await this.prisma.watchHistory.deleteMany({ where: { userId } });
    return { ok: true };
  }

  async saved(userId) {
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

  async save(userId, video) {
    const data = Object.assign({ userId }, video);
    await this.prisma.savedVideo.upsert({
      where: { userId_youtubeId: { userId, youtubeId: video.youtubeId } },
      create: data,
      update: {},
    });
    return { saved: true };
  }

  async unsave(userId, youtubeId) {
    await this.prisma.savedVideo.deleteMany({ where: { userId, youtubeId } });
    return { saved: false };
  }
}
