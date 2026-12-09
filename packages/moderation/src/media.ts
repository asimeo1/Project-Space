import { createHash, randomBytes } from "node:crypto";
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import sharp, { type Metadata } from "sharp";

/**
 * S3-Compatible Storage Abstraction & Sharp Image Sanitisation Pipeline
 * (Phase 2 Sections 9, 10, 11 — REQ-MEDIA-001, REQ-MOD-004).
 *
 * Security invariants:
 * - Strictly separates private `bucketQuarantine` from `bucketApproved`.
 * - Never exposes raw quarantine objects publicly; never sets public bucket ACLs.
 * - Never trusts client-supplied filenames or MIME types; inspects magic bytes first.
 * - Rejects SVG, HTML, PDF, scripts, active content, animated GIFs (conservative policy),
 *   decompression bombs (`limitInputPixels`), and oversized files.
 * - Strips ALL EXIF, GPS location, XMP, IPTC, and trailing polyglot bytes by re-encoding
 *   clean pixels via `sharp` into approved WebP/PNG/JPEG derivatives.
 */

export const MEDIA_SECURITY_LIMITS = {
  maxUploadBytes: 10 * 1024 * 1024, // 10 MiB hard cap
  maxInputPixels: 25_000_000, // 25 megapixels (decompression-bomb guard)
  maxDimensionPx: 4096,
  minDimensionPx: 1,
  approvedMaxDimensionPx: 1600,
  thumbnailMaxDimensionPx: 320,
  presignedPutTtlSeconds: 300,
  presignedGetTtlSeconds: 120,
} as const;

export const ALLOWED_UPLOAD_MIME_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export type AllowedUploadMimeType = (typeof ALLOWED_UPLOAD_MIME_TYPES)[number];

export interface S3StorageConfig {
  endpoint: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucketApproved: string;
  bucketQuarantine: string;
  forcePathStyle: boolean;
}

export interface DetectedMagicFormat {
  detectedMime: AllowedUploadMimeType | "image/gif" | "image/svg+xml" | "unknown";
  supported: boolean;
  reason: string;
}

/**
 * Inspect raw magic bytes independently of filename extension or client Content-Type header.
 */
export function detectMagicBytesFormat(buffer: Buffer): DetectedMagicFormat {
  if (buffer.length < 12) {
    return {
      detectedMime: "unknown",
      supported: false,
      reason: "file_too_small_for_valid_image_header",
    };
  }

  // Reject SVG/XML/HTML active-content prefixes explicitly before anything else.
  const headText = buffer
    .subarray(0, Math.min(buffer.length, 512))
    .toString("utf8")
    .trimStart()
    .toLowerCase();
  if (
    headText.startsWith("<svg") ||
    headText.startsWith("<?xml") ||
    headText.startsWith("<!doctype") ||
    headText.startsWith("<html") ||
    headText.includes("<script")
  ) {
    return {
      detectedMime: "image/svg+xml",
      supported: false,
      reason: "active_content_svg_or_markup_rejected",
    };
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return { detectedMime: "image/png", supported: true, reason: "valid_png_magic" };
  }

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { detectedMime: "image/jpeg", supported: true, reason: "valid_jpeg_magic" };
  }

  // WebP: RIFF .... WEBP
  if (
    buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
    buffer.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return { detectedMime: "image/webp", supported: true, reason: "valid_webp_magic" };
  }

  // GIF: GIF87a / GIF89a — conservatively rejected until animated-frame policy is approved
  const gifSig = buffer.subarray(0, 6).toString("ascii");
  if (gifSig === "GIF87a" || gifSig === "GIF89a") {
    return {
      detectedMime: "image/gif",
      supported: false,
      reason: "gif_conservatively_rejected_pending_animation_policy",
    };
  }

  return {
    detectedMime: "unknown",
    supported: false,
    reason: "unsupported_or_spoofed_file_magic",
  };
}

export interface SanitizedMediaDerivative {
  variant: "display" | "thumbnail";
  buffer: Buffer;
  mimeType: "image/webp" | "image/png" | "image/jpeg";
  extension: "webp" | "png" | "jpg";
  width: number;
  height: number;
  sizeBytes: number;
  sha256: string;
}

export interface MediaSanitizationResult {
  detectedMime: AllowedUploadMimeType;
  originalWidth: number;
  originalHeight: number;
  originalSizeBytes: number;
  originalSha256: string;
  hadExifOrMetadata: boolean;
  metadataStripped: true;
  display: SanitizedMediaDerivative;
  thumbnail: SanitizedMediaDerivative;
}

export class MediaValidationError extends Error {
  readonly code:
    | "MEDIA_TOO_LARGE"
    | "MEDIA_UNSUPPORTED_FORMAT"
    | "MEDIA_MIME_MISMATCH"
    | "MEDIA_DIMENSIONS_EXCEEDED"
    | "MEDIA_DECOMPRESSION_BOMB"
    | "MEDIA_ANIMATED_REJECTED"
    | "MEDIA_DECODE_FAILED";

  constructor(code: MediaValidationError["code"], message: string) {
    super(message);
    this.name = "MediaValidationError";
    this.code = code;
  }
}

/**
 * Inspect, validate, strip ALL EXIF/GPS/XMP/IPTC metadata, and re-encode an uploaded image
 * into bounded safe display + thumbnail derivatives using `sharp`.
 */
export async function inspectAndSanitizeImage(input: {
  buffer: Buffer;
  declaredMime?: string;
  maxUploadBytes?: number;
  maxDimensionPx?: number;
  maxInputPixels?: number;
}): Promise<MediaSanitizationResult> {
  const maxBytes = input.maxUploadBytes ?? MEDIA_SECURITY_LIMITS.maxUploadBytes;
  const maxDim = input.maxDimensionPx ?? MEDIA_SECURITY_LIMITS.maxDimensionPx;
  const maxPixels = input.maxInputPixels ?? MEDIA_SECURITY_LIMITS.maxInputPixels;

  if (input.buffer.length === 0 || input.buffer.length > maxBytes) {
    throw new MediaValidationError(
      "MEDIA_TOO_LARGE",
      `Uploaded media exceeds allowed size bounds (1..${maxBytes} bytes).`,
    );
  }

  const magic = detectMagicBytesFormat(input.buffer);
  if (!magic.supported) {
    throw new MediaValidationError(
      "MEDIA_UNSUPPORTED_FORMAT",
      `Unsupported or prohibited media format (${magic.reason}).`,
    );
  }

  if (
    input.declaredMime &&
    input.declaredMime.toLowerCase() !== magic.detectedMime &&
    !(input.declaredMime.toLowerCase() === "image/jpg" && magic.detectedMime === "image/jpeg")
  ) {
    throw new MediaValidationError(
      "MEDIA_MIME_MISMATCH",
      `Declared MIME type "${input.declaredMime}" does not match inspected magic bytes "${magic.detectedMime}".`,
    );
  }

  // Bound sharp concurrency to prevent CPU exhaustion during concurrent worker jobs.
  sharp.concurrency(2);

  let meta: Metadata;
  try {
    meta = await sharp(input.buffer, {
      limitInputPixels: maxPixels,
      failOn: "error",
      animated: false,
    }).metadata();
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.toLowerCase().includes("pixel limit")) {
      throw new MediaValidationError(
        "MEDIA_DECOMPRESSION_BOMB",
        "Image exceeds maximum pixel decompression limit.",
      );
    }
    throw new MediaValidationError("MEDIA_DECODE_FAILED", "Image could not be safely decoded.");
  }

  const width = meta.width ?? 0;
  const height = meta.height ?? 0;
  if (
    width < MEDIA_SECURITY_LIMITS.minDimensionPx ||
    height < MEDIA_SECURITY_LIMITS.minDimensionPx ||
    width > maxDim ||
    height > maxDim ||
    width * height > maxPixels
  ) {
    throw new MediaValidationError(
      "MEDIA_DIMENSIONS_EXCEEDED",
      `Image dimensions ${width}x${height} exceed permitted limits (max ${maxDim}x${maxDim}, ${maxPixels} pixels).`,
    );
  }

  // Conservative rejection of multi-page / animated WebP or animated containers.
  if (meta.pages && meta.pages > 1) {
    throw new MediaValidationError(
      "MEDIA_ANIMATED_REJECTED",
      "Animated multi-frame images are conservatively rejected pending animation policy approval.",
    );
  }

  const hadExifOrMetadata = Boolean(meta.exif || meta.xmp || meta.iptc || meta.icc);

  // Re-encode clean pixels via sharp (sharp strips EXIF/XMP/IPTC/GPS by default when withMetadata() is NOT called).
  // Auto-rotate applies orientation pixels safely before stripping EXIF orientation tag.
  const displayOut = await sharp(input.buffer, {
    limitInputPixels: maxPixels,
    failOn: "error",
  })
    .rotate()
    .resize({
      width: MEDIA_SECURITY_LIMITS.approvedMaxDimensionPx,
      height: MEDIA_SECURITY_LIMITS.approvedMaxDimensionPx,
      fit: "inside",
      withoutEnlargement: true,
    })
    .webp({ quality: 84, effort: 4 })
    .toBuffer({ resolveWithObject: true });

  const thumbOut = await sharp(input.buffer, {
    limitInputPixels: maxPixels,
    failOn: "error",
  })
    .rotate()
    .resize({
      width: MEDIA_SECURITY_LIMITS.thumbnailMaxDimensionPx,
      height: MEDIA_SECURITY_LIMITS.thumbnailMaxDimensionPx,
      fit: "inside",
      withoutEnlargement: true,
    })
    .webp({ quality: 78, effort: 4 })
    .toBuffer({ resolveWithObject: true });

  const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");

  return {
    detectedMime: magic.detectedMime as AllowedUploadMimeType,
    originalWidth: width,
    originalHeight: height,
    originalSizeBytes: input.buffer.length,
    originalSha256: sha(input.buffer),
    hadExifOrMetadata,
    metadataStripped: true,
    display: {
      variant: "display",
      buffer: displayOut.data,
      mimeType: "image/webp",
      extension: "webp",
      width: displayOut.info.width,
      height: displayOut.info.height,
      sizeBytes: displayOut.data.length,
      sha256: sha(displayOut.data),
    },
    thumbnail: {
      variant: "thumbnail",
      buffer: thumbOut.data,
      mimeType: "image/webp",
      extension: "webp",
      width: thumbOut.info.width,
      height: thumbOut.info.height,
      sizeBytes: thumbOut.data.length,
      sha256: sha(thumbOut.data),
    },
  };
}

/**
 * Generate server-owned, non-predictable object keys with zero user-controlled path components.
 */
export function generateQuarantineObjectKey(mediaId: string, now: Date = new Date()): string {
  const year = now.getUTCFullYear();
  const month = String(now.getUTCMonth() + 1).padStart(2, "0");
  const nonce = randomBytes(12).toString("hex");
  return `quarantine/${year}/${month}/${mediaId}/${nonce}.bin`;
}

export function generateApprovedDerivativeKey(
  mediaId: string,
  variant: "display" | "thumbnail",
  extension: "webp" | "png" | "jpg",
  now: Date = new Date(),
): string {
  const year = now.getUTCFullYear();
  const month = String(now.getUTCMonth() + 1).padStart(2, "0");
  const nonce = randomBytes(8).toString("hex");
  return `approved/${year}/${month}/${mediaId}/${variant}-${nonce}.${extension}`;
}

/**
 * Provider-independent S3-compatible media storage client (tested locally against S3Mock,
 * ready for Cloudflare R2 / S3 in production via config).
 */
export class S3MediaStorageClient {
  private readonly client: S3Client;
  readonly bucketApproved: string;
  readonly bucketQuarantine: string;

  constructor(private readonly config: S3StorageConfig) {
    this.bucketApproved = config.bucketApproved;
    this.bucketQuarantine = config.bucketQuarantine;
    this.client = new S3Client({
      region: config.region,
      endpoint: config.endpoint,
      forcePathStyle: config.forcePathStyle,
      credentials: {
        accessKeyId: config.accessKeyId,
        secretAccessKey: config.secretAccessKey,
      },
    });
  }

  async checkHealth(): Promise<{
    reachable: boolean;
    quarantineBucketReady: boolean;
    approvedBucketReady: boolean;
  }> {
    try {
      await this.client.send(new HeadBucketCommand({ Bucket: this.bucketQuarantine }));
      await this.client.send(new HeadBucketCommand({ Bucket: this.bucketApproved }));
      return { reachable: true, quarantineBucketReady: true, approvedBucketReady: true };
    } catch {
      return { reachable: false, quarantineBucketReady: false, approvedBucketReady: false };
    }
  }

  async createPresignedQuarantineUploadUrl(input: {
    objectKey: string;
    contentType: AllowedUploadMimeType;
    expiresInSeconds?: number;
  }): Promise<{ url: string; expiresInSeconds: number }> {
    const ttl = Math.max(
      60,
      Math.min(
        input.expiresInSeconds ?? MEDIA_SECURITY_LIMITS.presignedPutTtlSeconds,
        MEDIA_SECURITY_LIMITS.presignedPutTtlSeconds,
      ),
    );
    const cmd = new PutObjectCommand({
      Bucket: this.bucketQuarantine,
      Key: input.objectKey,
      ContentType: input.contentType,
    });
    const url = await getSignedUrl(this.client, cmd, { expiresIn: ttl });
    return { url, expiresInSeconds: ttl };
  }

  async createPresignedApprovedReadUrl(input: {
    objectKey: string;
    expiresInSeconds?: number;
  }): Promise<{ url: string; expiresInSeconds: number }> {
    const ttl = Math.max(
      30,
      Math.min(
        input.expiresInSeconds ?? MEDIA_SECURITY_LIMITS.presignedGetTtlSeconds,
        MEDIA_SECURITY_LIMITS.presignedGetTtlSeconds,
      ),
    );
    const cmd = new GetObjectCommand({
      Bucket: this.bucketApproved,
      Key: input.objectKey,
    });
    const url = await getSignedUrl(this.client, cmd, { expiresIn: ttl });
    return { url, expiresInSeconds: ttl };
  }

  async putObject(input: {
    bucket: "quarantine" | "approved";
    objectKey: string;
    body: Buffer;
    contentType: string;
  }): Promise<void> {
    const Bucket = input.bucket === "quarantine" ? this.bucketQuarantine : this.bucketApproved;
    await this.client.send(
      new PutObjectCommand({
        Bucket,
        Key: input.objectKey,
        Body: input.body,
        ContentType: input.contentType,
      }),
    );
  }

  async headObject(input: {
    bucket: "quarantine" | "approved";
    objectKey: string;
  }): Promise<{ exists: boolean; contentLength: number | null; contentType: string | null }> {
    const Bucket = input.bucket === "quarantine" ? this.bucketQuarantine : this.bucketApproved;
    try {
      const res = await this.client.send(new HeadObjectCommand({ Bucket, Key: input.objectKey }));
      return {
        exists: true,
        contentLength: res.ContentLength ?? null,
        contentType: res.ContentType ?? null,
      };
    } catch {
      return { exists: false, contentLength: null, contentType: null };
    }
  }

  async getObjectBuffer(input: {
    bucket: "quarantine" | "approved";
    objectKey: string;
    maxBytes?: number;
  }): Promise<Buffer> {
    const Bucket = input.bucket === "quarantine" ? this.bucketQuarantine : this.bucketApproved;
    const cap = input.maxBytes ?? MEDIA_SECURITY_LIMITS.maxUploadBytes;
    const res = await this.client.send(new GetObjectCommand({ Bucket, Key: input.objectKey }));
    if (!res.Body) {
      throw new Error(`Empty S3 body for ${Bucket}/${input.objectKey}`);
    }
    const chunks: Buffer[] = [];
    let total = 0;
    for await (const chunk of res.Body as AsyncIterable<Uint8Array>) {
      total += chunk.byteLength;
      if (total > cap) {
        throw new MediaValidationError(
          "MEDIA_TOO_LARGE",
          `Stored object exceeds maximum read limit (${cap} bytes).`,
        );
      }
      chunks.push(Buffer.from(chunk));
    }
    return Buffer.concat(chunks);
  }

  /** Idempotent delete: succeeds cleanly even if object was already removed. */
  async deleteObject(input: {
    bucket: "quarantine" | "approved";
    objectKey: string;
  }): Promise<{ deleted: boolean }> {
    const Bucket = input.bucket === "quarantine" ? this.bucketQuarantine : this.bucketApproved;
    try {
      await this.client.send(new DeleteObjectCommand({ Bucket, Key: input.objectKey }));
      return { deleted: true };
    } catch {
      return { deleted: false };
    }
  }

  async listObjectKeys(input: {
    bucket: "quarantine" | "approved";
    prefix: string;
    maxKeys?: number;
  }): Promise<string[]> {
    const Bucket = input.bucket === "quarantine" ? this.bucketQuarantine : this.bucketApproved;
    const res = await this.client.send(
      new ListObjectsV2Command({
        Bucket,
        Prefix: input.prefix,
        MaxKeys: Math.min(input.maxKeys ?? 100, 1000),
      }),
    );
    return (res.Contents ?? [])
      .map((obj) => obj.Key)
      .filter((k): k is string => typeof k === "string" && k.length > 0);
  }

  close(): void {
    this.client.destroy();
  }
}
