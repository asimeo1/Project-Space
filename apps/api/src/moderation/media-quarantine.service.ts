import { createHash, randomUUID } from "node:crypto";
import { HttpStatus } from "@nestjs/common";
import type { ServerConfig } from "@retro-social/config";
import {
  mediaDerivatives,
  mediaObjects,
  moderationItemRevisions,
  moderationItems,
  moderationJobs,
  userAgeState,
} from "@retro-social/db";
import {
  and,
  desc,
  eq,
  gt,
  recordAuditLog,
  sql,
  withTransaction,
  type DbHandle,
} from "@retro-social/db/client";
import {
  ALLOWED_UPLOAD_MIME_TYPES,
  canAccessModeratedResource,
  generateApprovedDerivativeKey,
  generateQuarantineObjectKey,
  inspectAndSanitizeImage,
  MEDIA_SECURITY_LIMITS,
  MediaValidationError,
  type AllowedUploadMimeType,
  type MediaVisibilityScope,
  type ModerationLifecycleState,
  type S3MediaStorageClient,
} from "@retro-social/moderation";
import { AuthApiError } from "../auth/auth.errors.js";
import type { ValidatedSessionContext } from "../auth/session.service.js";
import { RbacService, type RbacRequestContext } from "../rbac/rbac.service.js";
import { AccountEnforcementService } from "../safety/account-enforcement.service.js";
import { ModerationPolicyService } from "./moderation-policy.service.js";

/**
 * S3-Compatible Media Upload, Sanitisation, Quarantine Isolation & Access Control Service
 * (Phase 2 Sections 9, 10, 11, 19 — REQ-MEDIA-001, REQ-MOD-004).
 *
 * Security invariants:
 * - Raw uploads go ONLY to private `bucketQuarantine` under server-generated keys.
 * - Unapproved/quarantined/rejected/removed media NEVER yields a public or approved URL.
 * - Cross-account access to private/friends/group media is rejected even after approval.
 * - `sharp` strips ALL EXIF/GPS/XMP/IPTC metadata and rejects MIME spoofing, SVG, GIF,
 *   oversized uploads, and decompression bombs before anything can be promoted to `bucketApproved`.
 */
export type MediaAccessPolicyEvaluator = (params: {
  mediaId: string;
  ownerUserId: string;
  viewerUserId: string | null;
  visibilityScope: MediaVisibilityScope;
  now: Date;
}) => Promise<{ allowed: boolean; reason?: string }>;

export class MediaQuarantineService {
  private accessPolicyEvaluator: MediaAccessPolicyEvaluator | null = null;

  constructor(
    private readonly dbHandle: DbHandle,
    private readonly config: ServerConfig,
    private readonly storage: S3MediaStorageClient,
    private readonly policyService: ModerationPolicyService,
    private readonly enforcementService: AccountEnforcementService,
    private readonly rbacService: RbacService,
  ) {}

  setAccessPolicyEvaluator(evaluator: MediaAccessPolicyEvaluator): void {
    this.accessPolicyEvaluator = evaluator;
  }

  async initiateUpload(
    actorSession: ValidatedSessionContext,
    input: {
      declaredMime: string;
      declaredSizeBytes: number;
      visibilityScope?: MediaVisibilityScope;
      assetPurpose?: string;
    },
    now: Date = new Date(),
  ) {
    // 1. Account restriction check (suspended/terminated/muted users cannot upload media)
    const uploadCapability =
      input.assetPurpose === "message_attachment" || input.assetPurpose === "group_chat_avatar"
        ? "messaging"
        : input.assetPurpose === "community_avatar" || input.assetPurpose === "community_banner"
          ? "groups"
          : "posts_and_comments";
    await this.enforcementService.assertCapabilityAllowed(
      actorSession.userId,
      uploadCapability,
      now,
    );

    // 2. Strict allowed MIME & upload size validation
    const mime = input.declaredMime.trim().toLowerCase() as AllowedUploadMimeType;
    if (!ALLOWED_UPLOAD_MIME_TYPES.includes(mime)) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "MEDIA_UNSUPPORTED_FORMAT",
        message: "Only JPEG, PNG, and WebP raster images are permitted for upload.",
      });
    }

    const maxBytes = Math.min(
      this.config.moderation.maxUploadBytes,
      MEDIA_SECURITY_LIMITS.maxUploadBytes,
    );
    if (
      !Number.isInteger(input.declaredSizeBytes) ||
      input.declaredSizeBytes <= 0 ||
      input.declaredSizeBytes > maxBytes
    ) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "MEDIA_TOO_LARGE",
        message: `Upload size must be between 1 and ${maxBytes} bytes.`,
      });
    }

    // 3. Per-account hourly upload rate limit
    const oneHourAgo = new Date(now.getTime() - 3_600_000);
    const [recentCountRow] = await this.dbHandle.db
      .select({ count: sql<number>`count(*)::int` })
      .from(mediaObjects)
      .where(
        and(
          eq(mediaObjects.ownerUserId, actorSession.userId),
          gt(mediaObjects.createdAt, oneHourAgo),
        ),
      );
    if ((recentCountRow?.count ?? 0) >= this.config.moderation.maxUploadsPerAccountPerHour) {
      throw new AuthApiError({
        statusCode: HttpStatus.TOO_MANY_REQUESTS,
        code: "MEDIA_UPLOAD_LIMIT_EXCEEDED",
        message: "Hourly upload limit exceeded for this account.",
      });
    }

    const visibilityScope: MediaVisibilityScope =
      input.visibilityScope && input.visibilityScope !== "staff_quarantine"
        ? input.visibilityScope
        : "private";

    const mediaId = randomUUID();
    const quarantineObjectKey = generateQuarantineObjectKey(mediaId, now);
    const uploadExpiresAt = new Date(
      now.getTime() + MEDIA_SECURITY_LIMITS.presignedPutTtlSeconds * 1000,
    );
    const retentionExpiresAt = new Date(
      now.getTime() + this.config.moderation.mediaRetentionDays * 86_400_000,
    );

    const presigned = await this.storage.createPresignedQuarantineUploadUrl({
      objectKey: quarantineObjectKey,
      contentType: mime,
      expiresInSeconds: MEDIA_SECURITY_LIMITS.presignedPutTtlSeconds,
    });

    const record = await withTransaction(this.dbHandle.db, async (tx) => {
      const [item] = await tx
        .insert(moderationItems)
        .values({
          contentType: "image_upload",
          externalRefId: mediaId,
          authorUserId: actorSession.userId,
          currentRevisionNumber: 1,
          lifecycleState: "received",
          visibilityScope,
          priority: "normal",
          highestSeverity: "non_actionable",
          retentionExpiresAt,
          createdAt: now,
          updatedAt: now,
        })
        .returning();

      const [media] = await tx
        .insert(mediaObjects)
        .values({
          id: mediaId,
          ownerUserId: actorSession.userId,
          moderationItemId: item!.id,
          visibilityScope,
          assetPurpose: input.assetPurpose ?? "general",
          uploadState: "initiated",
          quarantineBucket: this.storage.bucketQuarantine,
          quarantineObjectKey,
          approvedBucket: this.storage.bucketApproved,
          declaredMime: mime,
          declaredSizeBytes: input.declaredSizeBytes,
          uploadExpiresAt,
          retentionExpiresAt,
          createdAt: now,
          updatedAt: now,
        })
        .returning();

      return { media: media!, item: item! };
    });

    return {
      mediaId: record.media.id,
      moderationItemId: record.item.id,
      uploadState: record.media.uploadState,
      quarantineObjectKey: record.media.quarantineObjectKey,
      uploadUrl: presigned.url,
      expiresAt: uploadExpiresAt.toISOString(),
      maxBytes,
    };
  }

  /**
   * Complete an authorised quarantine upload: verifies strict ownership, expiration,
   * existence in quarantine bucket, magic bytes, dimensions, decompression cap, and
   * enqueues the `media_sanitize_and_assess` job (never making unapproved media public).
   */
  async completeUpload(
    actorSession: ValidatedSessionContext,
    mediaId: string,
    input?: { syntheticHintText?: string },
    now: Date = new Date(),
  ) {
    const [media] = await this.dbHandle.db
      .select()
      .from(mediaObjects)
      .where(eq(mediaObjects.id, mediaId))
      .limit(1);

    if (!media) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "MEDIA_NOT_FOUND",
        message: "Media upload not found.",
      });
    }

    // Strict ownership verification — prevent cross-account upload hijacking or ID reuse
    if (media.ownerUserId !== actorSession.userId) {
      throw new AuthApiError({
        statusCode: HttpStatus.FORBIDDEN,
        code: "MEDIA_OWNERSHIP_DENIED",
        message: "You do not own this upload identifier.",
      });
    }

    if (media.uploadState !== "initiated") {
      throw new AuthApiError({
        statusCode: HttpStatus.CONFLICT,
        code: "MEDIA_UPLOAD_ALREADY_PROCESSED",
        message: "This upload identifier has already been consumed or expired.",
      });
    }

    if (media.uploadExpiresAt.getTime() < now.getTime()) {
      throw new AuthApiError({
        statusCode: HttpStatus.GONE,
        code: "MEDIA_UPLOAD_EXPIRED",
        message: "Upload authorisation window has expired.",
      });
    }

    const head = await this.storage.headObject({
      bucket: "quarantine",
      objectKey: media.quarantineObjectKey,
    });
    if (!head.exists) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "MEDIA_OBJECT_NOT_UPLOADED",
        message: "No object found in quarantine storage for this upload.",
      });
    }
    if (
      head.contentLength !== undefined &&
      head.contentLength !== null &&
      head.contentLength > this.config.moderation.maxUploadBytes
    ) {
      await this.markUploadRejected(media.id, media.moderationItemId, now);
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "MEDIA_TOO_LARGE",
        message: `Uploaded object exceeds maximum allowed size of ${this.config.moderation.maxUploadBytes} bytes.`,
      });
    }

    // Read & validate immediately (rejects spoofed MIME, SVG, GIF, bombs, oversized files)
    let rawBuffer: Buffer;
    try {
      rawBuffer = await this.storage.getObjectBuffer({
        bucket: "quarantine",
        objectKey: media.quarantineObjectKey,
        maxBytes: this.config.moderation.maxUploadBytes,
      });
    } catch (err) {
      if (err instanceof MediaValidationError) {
        await this.markUploadRejected(media.id, media.moderationItemId, now);
        throw new AuthApiError({
          statusCode: HttpStatus.BAD_REQUEST,
          code: err.code,
          message: err.message,
        });
      }
      throw err;
    }

    let sanitized;
    try {
      sanitized = await inspectAndSanitizeImage({
        buffer: rawBuffer,
        declaredMime: media.declaredMime,
        maxUploadBytes: this.config.moderation.maxUploadBytes,
      });
    } catch (err) {
      await this.markUploadRejected(media.id, media.moderationItemId, now);
      if (err instanceof MediaValidationError) {
        throw new AuthApiError({
          statusCode: HttpStatus.BAD_REQUEST,
          code: err.code,
          message: err.message,
        });
      }
      throw err;
    }

    // P2-REV-01: Copy verified bytes to an immutable server-only quarantine key unreachable by
    // the client's presigned PUT URL, preventing TOCTOU post-completion overwrite.
    const lockedQuarantineKey = `quarantine-locked/${media.id}/${sanitized.originalSha256.slice(0, 16)}.bin`;
    await this.storage.putObject({
      bucket: "quarantine",
      objectKey: lockedQuarantineKey,
      body: rawBuffer,
      contentType: sanitized.detectedMime,
    });

    const policy = await this.policyService.getActivePolicySnapshot("en");

    // Fetch minimal privacy-preserving age band ONLY (never DOB)
    const [ageRow] = await this.dbHandle.db
      .select({ ageBand: userAgeState.ageBand })
      .from(userAgeState)
      .where(eq(userAgeState.userId, actorSession.userId))
      .limit(1);
    const authorAgeBand =
      ageRow?.ageBand === "minor_16_17" || ageRow?.ageBand === "adult" ? ageRow.ageBand : "unknown";

    let result;
    try {
      result = await withTransaction(this.dbHandle.db, async (tx) => {
        // Row-lock media_objects to serialize concurrent completeUpload calls
        const lockRes = await tx.execute(
          sql`SELECT id, upload_state, quarantine_object_key
              FROM app.media_objects
              WHERE id = ${media.id}::uuid
              FOR UPDATE`,
        );
        const lockedMedia = lockRes.rows[0] as
          { id: string; upload_state: string; quarantine_object_key: string } | undefined;
        if (!lockedMedia || lockedMedia.upload_state !== "initiated") {
          throw new AuthApiError({
            statusCode: HttpStatus.CONFLICT,
            code: "MEDIA_UPLOAD_ALREADY_PROCESSED",
            message: "This upload identifier has already been consumed or expired.",
          });
        }

        await tx
          .update(mediaObjects)
          .set({
            uploadState: "uploaded_quarantine",
            quarantineObjectKey: lockedQuarantineKey,
            detectedMime: sanitized.detectedMime,
            actualSizeBytes: sanitized.originalSizeBytes,
            originalWidth: sanitized.originalWidth,
            originalHeight: sanitized.originalHeight,
            originalSha256: sanitized.originalSha256,
            metadataStripped: true,
            updatedAt: now,
          })
          .where(eq(mediaObjects.id, media.id));

        await tx
          .update(moderationItems)
          .set({
            lifecycleState: "pending_automated_assessment",
            updatedAt: now,
          })
          .where(eq(moderationItems.id, media.moderationItemId!));

        const contentSha256 = createHash("sha256").update(sanitized.originalSha256).digest("hex");

        const [revision] = await tx
          .insert(moderationItemRevisions)
          .values({
            itemId: media.moderationItemId!,
            revisionNumber: 1,
            contentSha256,
            originalText:
              this.config.public.appEnv === "local" ? (input?.syntheticHintText ?? null) : null,
            normalizedSummary: {
              detectedMime: sanitized.detectedMime,
              width: sanitized.originalWidth,
              height: sanitized.originalHeight,
              hadExifOrMetadata: sanitized.hadExifOrMetadata,
              metadataStripped: true,
            },
            mediaObjectId: media.id,
            language: "en",
            authorAgeBand,
            minorInvolved: authorAgeBand === "minor_16_17",
            submittedByUserId: actorSession.userId,
            createdAt: now,
          })
          .returning();

        const dedupeKey = `media:${media.moderationItemId}:rev:1:${policy.policyVersion}`;
        const [job] = await tx
          .insert(moderationJobs)
          .values({
            itemId: media.moderationItemId!,
            revisionId: revision!.id,
            revisionNumber: 1,
            jobType: "media_sanitize_and_assess",
            dedupeKey,
            status: "queued",
            priority: "normal",
            policyVersion: policy.policyVersion,
            providerMode: this.config.moderation.providerMode,
            nextAttemptAt: now,
            createdAt: now,
            updatedAt: now,
          })
          .onConflictDoNothing({ target: moderationJobs.dedupeKey })
          .returning();

        return { revision: revision!, job: job ?? null };
      });
    } catch (err) {
      await this.storage
        .deleteObject({ bucket: "quarantine", objectKey: lockedQuarantineKey })
        .catch(() => {});
      throw err;
    }

    // Best-effort delete of the client-writable staging presigned object key
    await this.storage
      .deleteObject({ bucket: "quarantine", objectKey: media.quarantineObjectKey })
      .catch(() => {});

    return {
      mediaId: media.id,
      moderationItemId: media.moderationItemId,
      uploadState: "uploaded_quarantine",
      moderationState: "pending_automated_assessment",
      detectedMime: sanitized.detectedMime,
      originalWidth: sanitized.originalWidth,
      originalHeight: sanitized.originalHeight,
      metadataStripped: true,
      jobId: result.job?.id ?? null,
    };
  }

  private async markUploadRejected(
    mediaId: string,
    moderationItemId: string | null,
    now: Date,
  ): Promise<void> {
    await withTransaction(this.dbHandle.db, async (tx) => {
      await tx
        .update(mediaObjects)
        .set({ uploadState: "rejected", updatedAt: now })
        .where(eq(mediaObjects.id, mediaId));
      if (moderationItemId) {
        await tx
          .update(moderationItems)
          .set({ lifecycleState: "rejected", updatedAt: now })
          .where(eq(moderationItems.id, moderationItemId));
      }
    });
  }

  /**
   * Promote sanitized derivatives to `bucketApproved` ONLY when moderation reaches `approved`.
   */
  async publishApprovedDerivatives(
    mediaId: string,
    sanitizedInput?: Awaited<ReturnType<typeof inspectAndSanitizeImage>>,
    now: Date = new Date(),
  ): Promise<void> {
    let sanitized = sanitizedInput;
    if (!sanitized) {
      const [media] = await this.dbHandle.db
        .select()
        .from(mediaObjects)
        .where(eq(mediaObjects.id, mediaId))
        .limit(1);
      if (!media) {
        throw new AuthApiError({
          statusCode: HttpStatus.NOT_FOUND,
          code: "MEDIA_NOT_FOUND",
          message: "Media object not found for derivative promotion.",
        });
      }
      const rawBuffer = await this.storage.getObjectBuffer({
        bucket: "quarantine",
        objectKey: media.quarantineObjectKey,
        maxBytes: this.config.moderation.maxUploadBytes,
      });
      // P2-REV-01: Re-verify SHA-256 integrity before promoting derivatives
      if (media.originalSha256) {
        const actualSha = createHash("sha256").update(rawBuffer).digest("hex");
        if (actualSha !== media.originalSha256) {
          await withTransaction(this.dbHandle.db, async (tx) => {
            await tx
              .update(mediaObjects)
              .set({ uploadState: "quarantined", updatedAt: now })
              .where(eq(mediaObjects.id, media.id));
            if (media.moderationItemId) {
              await tx
                .update(moderationItems)
                .set({ lifecycleState: "quarantined", priority: "critical", updatedAt: now })
                .where(eq(moderationItems.id, media.moderationItemId));
            }
            await recordAuditLog(tx, {
              category: "media.integrity_mismatch",
              targetUserId: media.ownerUserId,
              outcome: "denied",
              sourceContext: "media_quarantine_service",
              meta: {
                mediaId: media.id,
                expectedSha256: media.originalSha256,
                actualSha256: actualSha,
              },
            });
          });
          throw new AuthApiError({
            statusCode: HttpStatus.CONFLICT,
            code: "MEDIA_INTEGRITY_MISMATCH",
            message: "Quarantined media object hash mismatch detected; promotion aborted.",
          });
        }
      }
      sanitized = await inspectAndSanitizeImage({
        buffer: rawBuffer,
        declaredMime: media.declaredMime,
        maxUploadBytes: this.config.moderation.maxUploadBytes,
      });
    }

    const displayKey = generateApprovedDerivativeKey(
      mediaId,
      "display",
      sanitized.display.extension,
      now,
    );
    const thumbKey = generateApprovedDerivativeKey(
      mediaId,
      "thumbnail",
      sanitized.thumbnail.extension,
      now,
    );

    await this.storage.putObject({
      bucket: "approved",
      objectKey: displayKey,
      body: sanitized.display.buffer,
      contentType: sanitized.display.mimeType,
    });
    await this.storage.putObject({
      bucket: "approved",
      objectKey: thumbKey,
      body: sanitized.thumbnail.buffer,
      contentType: sanitized.thumbnail.mimeType,
    });

    await withTransaction(this.dbHandle.db, async (tx) => {
      await tx
        .insert(mediaDerivatives)
        .values([
          {
            mediaObjectId: mediaId,
            variant: "display",
            bucket: this.storage.bucketApproved,
            objectKey: displayKey,
            mimeType: sanitized.display.mimeType,
            width: sanitized.display.width,
            height: sanitized.display.height,
            sizeBytes: sanitized.display.sizeBytes,
            sha256: sanitized.display.sha256,
            createdAt: now,
          },
          {
            mediaObjectId: mediaId,
            variant: "thumbnail",
            bucket: this.storage.bucketApproved,
            objectKey: thumbKey,
            mimeType: sanitized.thumbnail.mimeType,
            width: sanitized.thumbnail.width,
            height: sanitized.thumbnail.height,
            sizeBytes: sanitized.thumbnail.sizeBytes,
            sha256: sanitized.thumbnail.sha256,
            createdAt: now,
          },
        ])
        .onConflictDoNothing();

      await tx
        .update(mediaObjects)
        .set({ uploadState: "approved", updatedAt: now })
        .where(eq(mediaObjects.id, mediaId));
    });
  }

  /**
   * Revoke all approved derivatives immediately when media is quarantined or removed (REQ-MOD-004).
   */
  async revokeApprovedDerivatives(mediaId: string, now: Date = new Date()): Promise<number> {
    const derivs = await this.dbHandle.db
      .select()
      .from(mediaDerivatives)
      .where(eq(mediaDerivatives.mediaObjectId, mediaId));

    let revoked = 0;
    for (const d of derivs) {
      await this.storage.deleteObject({ bucket: "approved", objectKey: d.objectKey });
      await this.dbHandle.db
        .update(mediaDerivatives)
        .set({ revokedAt: now, deletedAt: now })
        .where(eq(mediaDerivatives.id, d.id));
      revoked += 1;
    }

    await this.dbHandle.db
      .update(mediaObjects)
      .set({ approvedDeletedAt: now, updatedAt: now })
      .where(eq(mediaObjects.id, mediaId));

    return revoked;
  }

  /**
   * Authoritative media access check: strictly denies unapproved/quarantined/private/cross-account
   * access and returns a short-lived signed URL ONLY for sanitized derivatives in `bucketApproved`.
   */
  async getApprovedMediaAccess(
    viewerSession: ValidatedSessionContext | null,
    mediaId: string,
    variant: "display" | "thumbnail" = "display",
    now: Date = new Date(),
  ) {
    const [media] = await this.dbHandle.db
      .select()
      .from(mediaObjects)
      .where(eq(mediaObjects.id, mediaId))
      .limit(1);

    if (!media || !media.moderationItemId) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "MEDIA_NOT_FOUND",
        message: "Media asset not found.",
      });
    }

    const [item] = await this.dbHandle.db
      .select()
      .from(moderationItems)
      .where(eq(moderationItems.id, media.moderationItemId))
      .limit(1);

    if (!item) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "MEDIA_NOT_FOUND",
        message: "Media moderation record not found.",
      });
    }

    const ownerRestrictions = await this.enforcementService.getEffectiveRestrictions(
      media.ownerUserId,
      now,
    );
    const ownerSuspendedOrTerminated =
      ownerRestrictions.derivedAccountStatus === "suspended" ||
      ownerRestrictions.derivedAccountStatus === "terminated";

    const access = canAccessModeratedResource({
      moderationState: item.lifecycleState as ModerationLifecycleState,
      visibilityScope: media.visibilityScope as MediaVisibilityScope,
      ownerUserId: media.ownerUserId,
      viewerUserId: viewerSession?.userId ?? null,
      viewerIsFriend: this.accessPolicyEvaluator ? true : undefined,
      ownerAccountSuspendedOrTerminated: ownerSuspendedOrTerminated,
    });

    if (!access.allowed || media.uploadState !== "approved") {
      throw new AuthApiError({
        statusCode: HttpStatus.FORBIDDEN,
        code: "MEDIA_NOT_ACCESSIBLE",
        message: "Media is not accessible under current moderation and visibility controls.",
      });
    }

    // P2-REV-04: Invoke domain visibility evaluator (blocks, friends-only graph, minor visibility)
    if (this.accessPolicyEvaluator) {
      const domainDecision = await this.accessPolicyEvaluator({
        mediaId: media.id,
        ownerUserId: media.ownerUserId,
        viewerUserId: viewerSession?.userId ?? null,
        visibilityScope: media.visibilityScope as MediaVisibilityScope,
        now,
      });
      if (!domainDecision.allowed) {
        throw new AuthApiError({
          statusCode: HttpStatus.FORBIDDEN,
          code: "MEDIA_NOT_ACCESSIBLE",
          message: "Media is not accessible under current moderation and visibility controls.",
        });
      }
    }

    const [deriv] = await this.dbHandle.db
      .select()
      .from(mediaDerivatives)
      .where(
        and(eq(mediaDerivatives.mediaObjectId, media.id), eq(mediaDerivatives.variant, variant)),
      )
      .limit(1);

    if (!deriv || deriv.revokedAt || deriv.deletedAt) {
      throw new AuthApiError({
        statusCode: HttpStatus.FORBIDDEN,
        code: "MEDIA_DERIVATIVE_UNAVAILABLE",
        message: "Approved media derivative is unavailable or revoked.",
      });
    }

    const signed = await this.storage.createPresignedApprovedReadUrl({
      objectKey: deriv.objectKey,
      expiresInSeconds: MEDIA_SECURITY_LIMITS.presignedGetTtlSeconds,
    });

    return {
      mediaId: media.id,
      variant: deriv.variant,
      mimeType: deriv.mimeType,
      width: deriv.width,
      height: deriv.height,
      sizeBytes: deriv.sizeBytes,
      url: signed.url,
      expiresInSeconds: signed.expiresInSeconds,
    };
  }

  /**
   * P4-REV-01: First-party binary streaming of verified, sanitized, approved media derivatives.
   * Re-evaluates moderation state, owner account standing, and domain visibility policy on every
   * request so quarantined, revoked, private, or blocked media fails closed immediately.
   */
  async getApprovedMediaFile(
    viewerSession: ValidatedSessionContext | null,
    mediaId: string,
    variant: "display" | "thumbnail" = "display",
    now: Date = new Date(),
  ): Promise<{ buffer: Buffer; mimeType: string; sizeBytes: number }> {
    const [media] = await this.dbHandle.db
      .select()
      .from(mediaObjects)
      .where(eq(mediaObjects.id, mediaId))
      .limit(1);

    if (!media || !media.moderationItemId) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "MEDIA_NOT_FOUND",
        message: "Media asset not found.",
      });
    }

    const [item] = await this.dbHandle.db
      .select()
      .from(moderationItems)
      .where(eq(moderationItems.id, media.moderationItemId))
      .limit(1);

    if (!item) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "MEDIA_NOT_FOUND",
        message: "Media moderation record not found.",
      });
    }

    const ownerRestrictions = await this.enforcementService.getEffectiveRestrictions(
      media.ownerUserId,
      now,
    );
    const ownerSuspendedOrTerminated =
      ownerRestrictions.derivedAccountStatus === "suspended" ||
      ownerRestrictions.derivedAccountStatus === "terminated";

    const access = canAccessModeratedResource({
      moderationState: item.lifecycleState as ModerationLifecycleState,
      visibilityScope: media.visibilityScope as MediaVisibilityScope,
      ownerUserId: media.ownerUserId,
      viewerUserId: viewerSession?.userId ?? null,
      viewerIsFriend: this.accessPolicyEvaluator ? true : undefined,
      ownerAccountSuspendedOrTerminated: ownerSuspendedOrTerminated,
    });

    if (!access.allowed || media.uploadState !== "approved") {
      throw new AuthApiError({
        statusCode: HttpStatus.FORBIDDEN,
        code: "MEDIA_NOT_ACCESSIBLE",
        message: "Media is not accessible under current moderation and visibility controls.",
      });
    }

    if (this.accessPolicyEvaluator) {
      const domainDecision = await this.accessPolicyEvaluator({
        mediaId: media.id,
        ownerUserId: media.ownerUserId,
        viewerUserId: viewerSession?.userId ?? null,
        visibilityScope: media.visibilityScope as MediaVisibilityScope,
        now,
      });
      if (!domainDecision.allowed) {
        throw new AuthApiError({
          statusCode: HttpStatus.FORBIDDEN,
          code: "MEDIA_NOT_ACCESSIBLE",
          message: "Media is not accessible under current moderation and visibility controls.",
        });
      }
    }

    const [deriv] = await this.dbHandle.db
      .select()
      .from(mediaDerivatives)
      .where(
        and(eq(mediaDerivatives.mediaObjectId, media.id), eq(mediaDerivatives.variant, variant)),
      )
      .limit(1);

    if (!deriv || deriv.revokedAt || deriv.deletedAt) {
      throw new AuthApiError({
        statusCode: HttpStatus.FORBIDDEN,
        code: "MEDIA_DERIVATIVE_UNAVAILABLE",
        message: "Approved media derivative is unavailable or revoked.",
      });
    }

    const buffer = await this.storage.getObjectBuffer({
      bucket: "approved",
      objectKey: deriv.objectKey,
    });

    return {
      buffer,
      mimeType: deriv.mimeType || "image/webp",
      sizeBytes: buffer.byteLength,
    };
  }

  /**
   * Admin metadata listing of quarantined / pending / all media assets.
   * NEVER exposes raw quarantine URLs or ordinary admin thumbnails of prohibited content (Section 18).
   */
  async listAdminMediaQueue(
    actorSession: ValidatedSessionContext,
    filters: { uploadState?: string; limit?: number; offset?: number },
    ctx: RbacRequestContext,
    now: Date = new Date(),
  ) {
    await this.rbacService.assertAuthorized(
      actorSession,
      { permission: "reports.queue" },
      ctx,
      now,
    );

    const limit = Math.min(Math.max(filters.limit ?? 25, 1), 100);
    const offset = Math.max(filters.offset ?? 0, 0);

    const rows = filters.uploadState
      ? await this.dbHandle.db
          .select()
          .from(mediaObjects)
          .where(eq(mediaObjects.uploadState, filters.uploadState))
          .orderBy(desc(mediaObjects.createdAt))
          .limit(limit)
          .offset(offset)
      : await this.dbHandle.db
          .select()
          .from(mediaObjects)
          .orderBy(desc(mediaObjects.createdAt))
          .limit(limit)
          .offset(offset);

    // Strip raw bucket/objectKey paths from ordinary queue listing (case-scoped evidence inspection required).
    return {
      items: rows.map((r) => ({
        id: r.id,
        ownerUserId: r.ownerUserId,
        moderationItemId: r.moderationItemId,
        visibilityScope: r.visibilityScope,
        uploadState: r.uploadState,
        declaredMime: r.declaredMime,
        detectedMime: r.detectedMime,
        actualSizeBytes: r.actualSizeBytes ?? r.declaredSizeBytes,
        originalWidth: r.originalWidth,
        originalHeight: r.originalHeight,
        metadataStripped: r.metadataStripped,
        legalHold: r.legalHold,
        legalHoldReason: r.legalHoldReason,
        retentionExpiresAt: r.retentionExpiresAt,
        quarantineDeletedAt: r.quarantineDeletedAt,
        approvedDeletedAt: r.approvedDeletedAt,
        previewBlockedReason:
          r.uploadState !== "approved"
            ? "Prohibited/quarantined media thumbnails are disabled in ordinary admin queues."
            : null,
        createdAt: r.createdAt,
      })),
      limit,
      offset,
    };
  }

  async setMediaLegalHold(
    actorSession: ValidatedSessionContext,
    mediaId: string,
    hold: boolean,
    reasonInput: string,
    ctx: RbacRequestContext,
    now: Date = new Date(),
  ) {
    await this.rbacService.assertAuthorized(
      actorSession,
      { permission: "incidents.manage", requireStepUp: true },
      ctx,
      now,
    );

    const reason = reasonInput.trim();
    if (reason.length < 5) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "REASON_REQUIRED",
        message: "A documented reason (>= 5 characters) is required for legal holds.",
      });
    }

    return withTransaction(this.dbHandle.db, async (tx) => {
      const [updated] = await tx
        .update(mediaObjects)
        .set({
          legalHold: hold,
          legalHoldReason: hold ? reason : null,
          legalHoldSetByUserId: hold ? actorSession.userId : null,
          legalHoldSetAt: hold ? now : null,
          updatedAt: now,
        })
        .where(eq(mediaObjects.id, mediaId))
        .returning();

      if (!updated) {
        throw new AuthApiError({
          statusCode: HttpStatus.NOT_FOUND,
          code: "MEDIA_NOT_FOUND",
          message: "Media asset not found.",
        });
      }

      if (updated.moderationItemId) {
        await tx
          .update(moderationItems)
          .set({
            legalHold: hold,
            legalHoldReason: hold ? reason : null,
            legalHoldSetByUserId: hold ? actorSession.userId : null,
            legalHoldSetAt: hold ? now : null,
            updatedAt: now,
          })
          .where(eq(moderationItems.id, updated.moderationItemId));
      }

      await recordAuditLog(tx, {
        category: "admin.moderation.media_legal_hold_updated",
        actorUserId: actorSession.userId,
        targetUserId: updated.ownerUserId,
        outcome: "success",
        requestId: ctx.requestId,
        sourceContext: "admin_media_quarantine",
        meta: { mediaId: updated.id, legalHold: hold, reason },
      });

      return updated;
    });
  }
}
