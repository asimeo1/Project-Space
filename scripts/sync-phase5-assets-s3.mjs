#!/usr/bin/env node
/**
 * Local S3Mock Sync Script (`scripts/sync-phase5-assets-s3.mjs`)
 * Uploads generated Phase 5 WebP raster display + thumbnail assets from `.local-assets/phase5/`
 * into the local S3Mock `approved` bucket (`S3_ENDPOINT`, default `http://127.0.0.1:9090`).
 * Never touches hosted R2/S3!
 */

import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const modRequire = createRequire(path.join(ROOT, "packages/moderation/package.json"));
const { PutObjectCommand, S3Client } = modRequire("@aws-sdk/client-s3");
const MANIFEST_PATH = path.join(ROOT, "packages/db/src/phase5-asset-manifest.json");
const RASTER_DIR = path.join(ROOT, ".local-assets/phase5");

const endpoint = process.env.S3_ENDPOINT || "http://127.0.0.1:9090";
if (!endpoint.startsWith("http://127.0.0.1") && !endpoint.startsWith("http://localhost")) {
  console.error(`[sync-phase5-s3] Refusing to sync against non-local endpoint: ${endpoint}`);
  process.exit(1);
}

const bucket = process.env.S3_BUCKET_APPROVED || "approved";
const client = new S3Client({
  endpoint,
  region: process.env.S3_REGION || "us-east-1",
  forcePathStyle: true,
  credentials: {
    accessKeyId: process.env.S3_ACCESS_KEY_ID || "local-s3mock",
    secretAccessKey: process.env.S3_SECRET_ACCESS_KEY || "local-s3mock",
  },
});

const manifest = JSON.parse(readFileSync(MANIFEST_PATH, "utf8"));
const rasterAssets = manifest.assets.filter((a) => Boolean(a.storageKey));

let uploaded = 0;
for (const a of rasterAssets) {
  const dispPath = path.join(RASTER_DIR, a.slug, "v1", "display.webp");
  const thumbPath = path.join(RASTER_DIR, a.slug, "v1", "thumb.webp");
  if (!existsSync(dispPath) || !existsSync(thumbPath)) {
    throw new Error(
      `Missing raster files for ${a.slug}. Run 'node scripts/generate-phase5-assets.mjs --raster' first.`,
    );
  }
  await client.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: a.storageKey,
      Body: readFileSync(dispPath),
      ContentType: "image/webp",
    }),
  );
  await client.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: a.thumbnailStorageKey,
      Body: readFileSync(thumbPath),
      ContentType: "image/webp",
    }),
  );
  uploaded += 2;
}

console.log(
  `[sync-phase5-s3] Synced ${uploaded} WebP objects (${rasterAssets.length} assets) to ${endpoint}/${bucket}`,
);
