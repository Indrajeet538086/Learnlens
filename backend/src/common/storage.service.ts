import { createReadStream } from "node:fs";

import {
  CreateBucketCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadBucketCommand,
  ListObjectsV2Command,
  S3Client,
} from "@aws-sdk/client-s3";
import { Upload } from "@aws-sdk/lib-storage";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { Injectable, Logger } from "@nestjs/common";

import { config } from "../config.js";

// files (videos, board pictures) live in S3 compatible storage
@Injectable()
export class StorageService {
  private readonly logger = new Logger(StorageService.name);

  // used from inside our network
  private readonly s3 = this.makeClient(config.S3_ENDPOINT);
  // only signs links opened by the browser
  private readonly publicS3 = this.makeClient(config.S3_PUBLIC_ENDPOINT);

  makeClient(endpoint: string) {
    return new S3Client({
      endpoint,
      region: config.S3_REGION,
      forcePathStyle: true,
      credentials: {
        accessKeyId: config.S3_ACCESS_KEY,
        secretAccessKey: config.S3_SECRET_KEY,
      },
    });
  }

  async makeBucketIfMissing() {
    try {
      await this.s3.send(new HeadBucketCommand({ Bucket: config.S3_BUCKET }));
    } catch {
      await this.s3.send(new CreateBucketCommand({ Bucket: config.S3_BUCKET }));
      this.logger.log(`created bucket ${config.S3_BUCKET}`);
    }
  }

  async uploadFile(localPath: string, key: string, contentType: string) {
    const upload = new Upload({
      client: this.s3,
      params: {
        Bucket: config.S3_BUCKET,
        Key: key,
        Body: createReadStream(localPath),
        ContentType: contentType,
      },
    });
    await upload.done();
  }

  // link for the browser, valid 3 hours
  publicLink(key: string) {
    // signing date rounded to the hour so the link stays the same for an hour
    // (otherwise the video player restarts on every refresh)
    const hourStart = new Date();
    hourStart.setMinutes(0, 0, 0);
    const command = new GetObjectCommand({
      Bucket: config.S3_BUCKET,
      Key: key,
    });
    return getSignedUrl(this.publicS3, command, {
      expiresIn: 3 * 3600,
      signingDate: hourStart,
    });
  }

  // link for ffmpeg inside our network
  internalLink(key: string) {
    const command = new GetObjectCommand({
      Bucket: config.S3_BUCKET,
      Key: key,
    });
    return getSignedUrl(this.s3, command, { expiresIn: 3 * 3600 });
  }

  async deleteFolder(prefix: string) {
    const list = await this.s3.send(
      new ListObjectsV2Command({ Bucket: config.S3_BUCKET, Prefix: prefix }),
    );
    const contents = list.Contents;
    if (!contents || contents.length === 0) {
      return;
    }
    const keys = contents.map((item) => ({ Key: item.Key }));
    await this.s3.send(
      new DeleteObjectsCommand({
        Bucket: config.S3_BUCKET,
        Delete: { Objects: keys },
      }),
    );
  }
}
