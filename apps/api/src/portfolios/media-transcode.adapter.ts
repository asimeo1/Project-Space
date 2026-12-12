import { execFile } from "node:child_process";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { promisify } from "node:util";
import { HttpStatus } from "@nestjs/common";
import { AuthApiError } from "../auth/auth.errors.js";

const execFileAsync = promisify(execFile);

/** Hard local FFmpeg safety bounds to prevent DoS, SSRF, and resource exhaustion. */
export const MAX_LOCAL_AV_FILE_BYTES = 25 * 1024 * 1024; // 25 MiB
export const MAX_LOCAL_AV_DECODE_SECONDS = 600; // 10 minutes
export const LOCAL_FFMPEG_TIMEOUT_MS = 15_000; // 15 seconds

/** Protocol allow-lists (deny-by-default: no http(s), tcp, udp, rtmp, concat, subfile, data, crypto...). */
export const FFPROBE_PROTOCOL_WHITELIST = "file";
export const FFMPEG_PROTOCOL_WHITELIST = "file,pipe";

/**
 * `execFile` options shared by every FFmpeg/ffprobe invocation: wall-clock timeout with SIGKILL, bounded
 * stdout, no shell, and a MINIMAL environment (no inherited secrets such as DATABASE_URL, S3 keys,
 * session/signing keys or proxy variables that could reach the child process).
 */
function ffExecOptions(maxBuffer: number): {
  timeout: number;
  killSignal: "SIGKILL";
  maxBuffer: number;
  env: NodeJS.ProcessEnv;
  windowsHide: true;
} {
  return {
    timeout: LOCAL_FFMPEG_TIMEOUT_MS,
    killSignal: "SIGKILL",
    maxBuffer,
    env: { PATH: process.env.PATH ?? "/usr/bin:/bin:/usr/local/bin:/opt/homebrew/bin" },
    windowsHide: true,
  };
}

/** ffprobe argv (exported for regression tests). `safePath` MUST come from `validateSafeLocalMediaPath`. */
export function buildFfprobeArgs(safePath: string): string[] {
  return [
    "-v",
    "error",
    "-protocol_whitelist",
    FFPROBE_PROTOCOL_WHITELIST,
    "-show_entries",
    "format=duration,bit_rate:stream=codec_name,sample_rate",
    "-of",
    "json",
    "--",
    safePath,
  ];
}

/**
 * ffmpeg decode argv (exported for regression tests). Only the first audio stream is mapped; video,
 * subtitle and data streams are never decoded (`-vn -sn -dn`), metadata is stripped, decode length is
 * bounded by `-t`, and a single thread limits CPU amplification.
 */
export function buildFfmpegDecodeArgs(safePath: string): string[] {
  return [
    "-nostdin",
    "-v",
    "error",
    "-protocol_whitelist",
    FFMPEG_PROTOCOL_WHITELIST,
    "-t",
    String(MAX_LOCAL_AV_DECODE_SECONDS),
    "-i",
    safePath,
    "-map",
    "0:a:0",
    "-vn",
    "-sn",
    "-dn",
    "-threads",
    "1",
    "-map_metadata",
    "-1",
    "-ac",
    "1",
    "-ar",
    "8000",
    "-f",
    "s16le",
    "pipe:1",
  ];
}

export interface AudioTranscodeResult {
  durationMs: number;
  sampleRateHz: number;
  bitrateKbps: number;
  codecSummary: string;
  waveformPeaks: number[]; // normalized 0..100
  metadataStripped: true;
}

export interface MediaTranscodeAdapter {
  readonly mode: "local_ffmpeg" | "unconfigured_fail_closed";
  probeAndExtractAudioWaveform(
    inputPath: string,
    sampleBuckets?: number,
  ): Promise<AudioTranscodeResult>;
}

/**
 * Validates that a local media path is a safe, regular file inside `allowedBaseDir`
 * with no URI schemes, option-flag injection, null bytes, or directory traversal.
 */
export async function validateSafeLocalMediaPath(
  rawPath: string,
  allowedBaseDir: string,
): Promise<string> {
  if (typeof rawPath !== "string" || !rawPath.trim()) {
    throw new AuthApiError({
      statusCode: HttpStatus.BAD_REQUEST,
      code: "INVALID_MEDIA_PATH",
      message: "Media file path is required.",
    });
  }
  if (
    rawPath.includes("\0") ||
    rawPath.startsWith("-") ||
    // Any `scheme:` prefix (http:, file:, data:, subfile:, crypto:, concat:, pipe:, ...) selects an
    // FFmpeg protocol rather than a local path and is rejected outright.
    /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(rawPath)
  ) {
    throw new AuthApiError({
      statusCode: HttpStatus.BAD_REQUEST,
      code: "UNSAFE_MEDIA_PATH",
      message: "Unsafe or non-local media input path rejected.",
    });
  }

  const resolvedBase = await fs.realpath(allowedBaseDir);
  let resolvedInput: string;
  try {
    resolvedInput = await fs.realpath(path.resolve(resolvedBase, rawPath));
  } catch {
    throw new AuthApiError({
      statusCode: HttpStatus.BAD_REQUEST,
      code: "MEDIA_FILE_NOT_FOUND",
      message: "Local media file could not be resolved.",
    });
  }

  const rel = path.relative(resolvedBase, resolvedInput);
  if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) {
    throw new AuthApiError({
      statusCode: HttpStatus.BAD_REQUEST,
      code: "UNSAFE_MEDIA_PATH",
      message: "Media path escapes allowed local staging directory.",
    });
  }

  // NOTE (accepted residual risk, local-only): a TOCTOU swap between this check and FFmpeg opening the
  // file is bounded by (a) the staging dir being private (0700, `withCleanedTempMediaFile`), (b) the
  // `-protocol_whitelist file` and (c) the minimal child env. Production never reaches this adapter.
  const stat = await fs.stat(resolvedInput);
  if (!stat.isFile() || stat.size <= 0 || stat.size > MAX_LOCAL_AV_FILE_BYTES) {
    throw new AuthApiError({
      statusCode: HttpStatus.BAD_REQUEST,
      code: "INVALID_MEDIA_FILE_SIZE",
      message: `Local media file must be a non-empty regular file <= ${MAX_LOCAL_AV_FILE_BYTES} bytes.`,
    });
  }

  return resolvedInput;
}

/**
 * Safe helper that writes untrusted bytes to a private temporary file, runs `fn`,
 * and unconditionally deletes the temporary file in `finally`.
 */
export async function withCleanedTempMediaFile<T>(
  bytes: Buffer,
  ext: ".wav" | ".mp3" | ".ogg" | ".m4a" | ".mp4",
  fn: (tempFilePath: string) => Promise<T>,
  baseDir: string = os.tmpdir(),
): Promise<T> {
  if (bytes.length === 0 || bytes.length > MAX_LOCAL_AV_FILE_BYTES) {
    throw new AuthApiError({
      statusCode: HttpStatus.BAD_REQUEST,
      code: "INVALID_MEDIA_FILE_SIZE",
      message: "Media buffer exceeds local processing bounds.",
    });
  }
  const dir = await fs.mkdtemp(path.join(baseDir, "ps-media-"));
  const filePath = path.join(dir, `input${ext}`);
  try {
    await fs.writeFile(filePath, bytes, { mode: 0o600 });
    return await fn(filePath);
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}

/**
 * Local development adapter using locally installed FFmpeg for real PCM waveform
 * extraction and container metadata probing. Strictly limited to `APP_ENV=local`.
 *
 * Security hardening:
 * - Uses `execFile` (no shell interpretation).
 * - Validates canonical path inside `allowedBaseDir`, rejects symlinks/traversal/flags/URIs.
 * - Restricts protocols via `-protocol_whitelist file` (ffprobe) / `file,pipe` (ffmpeg): no network SSRF.
 * - Enforces file size, duration (`-t`), buffer size, and wall-clock timeouts (`SIGKILL`).
 * - Maps only the first audio stream (no video/subtitle/data decode), strips metadata, 1 thread.
 * - Child process receives a minimal environment (PATH only) — no inherited application secrets.
 * - Never constructed outside `APP_ENV=local`; staging/production use the fail-closed adapter.
 */
export class LocalFfmpegMediaTranscodeAdapter implements MediaTranscodeAdapter {
  readonly mode = "local_ffmpeg" as const;

  constructor(private readonly allowedBaseDir: string = os.tmpdir()) {}

  async probeAndExtractAudioWaveform(
    inputPath: string,
    sampleBuckets = 96,
  ): Promise<AudioTranscodeResult> {
    const safePath = await validateSafeLocalMediaPath(inputPath, this.allowedBaseDir);
    const buckets = Math.max(24, Math.min(256, Math.round(sampleBuckets)));

    let probeOut: string;
    try {
      const res = await execFileAsync(
        "ffprobe",
        buildFfprobeArgs(safePath),
        ffExecOptions(1024 * 1024),
      );
      probeOut = res.stdout;
    } catch {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "MALFORMED_AUDIO_MEDIA",
        message: "Unable to probe audio stream metadata (file may be malformed or timed out).",
      });
    }

    let parsed: {
      format?: { duration?: string; bit_rate?: string };
      streams?: Array<{ codec_name?: string; sample_rate?: string }>;
    };
    try {
      parsed = JSON.parse(probeOut);
    } catch {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "MALFORMED_AUDIO_MEDIA",
        message: "ffprobe produced unreadable metadata.",
      });
    }

    const durationSec = Number.parseFloat(parsed.format?.duration ?? "0");
    const durationMs =
      Number.isFinite(durationSec) && durationSec > 0
        ? Math.min(MAX_LOCAL_AV_DECODE_SECONDS * 1000, Math.round(durationSec * 1000))
        : 0;
    const bitrateKbps = Math.max(
      32,
      Math.min(
        1024,
        Math.round((Number.parseInt(parsed.format?.bit_rate ?? "128000", 10) || 128000) / 1000),
      ),
    );
    const audioStream = parsed.streams?.[0];
    const sampleRateHz = Number.parseInt(audioStream?.sample_rate ?? "44100", 10) || 44100;
    const codecSummary = (audioStream?.codec_name ?? "unknown").slice(0, 32);

    // Decode mono 8kHz s16le PCM via ffmpeg (local file only, bounded duration & timeout)
    let pcmBuf: Buffer;
    try {
      const res = await execFileAsync("ffmpeg", buildFfmpegDecodeArgs(safePath), {
        ...ffExecOptions(16 * 1024 * 1024),
        encoding: "buffer",
      });
      pcmBuf = res.stdout;
    } catch {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "AUDIO_DECODE_FAILED",
        message: "Failed to safely decode audio waveform within local safety limits.",
      });
    }

    const sampleCount = Math.floor(pcmBuf.length / 2);
    const peaks: number[] = [];
    if (sampleCount === 0) {
      for (let i = 0; i < buckets; i++) peaks.push(10);
    } else {
      const step = Math.max(1, Math.floor(sampleCount / buckets));
      let globalMax = 1;
      const rawMax: number[] = [];
      for (let b = 0; b < buckets; b++) {
        const start = b * step;
        const end = Math.min(sampleCount, start + step);
        let maxAbs = 0;
        for (let s = start; s < end; s++) {
          const val = Math.abs(pcmBuf.readInt16LE(s * 2));
          if (val > maxAbs) maxAbs = val;
        }
        rawMax.push(maxAbs);
        if (maxAbs > globalMax) globalMax = maxAbs;
      }
      for (const m of rawMax) {
        peaks.push(Math.max(8, Math.min(100, Math.round((m / globalMax) * 100))));
      }
    }

    return {
      durationMs,
      sampleRateHz,
      bitrateKbps,
      codecSummary,
      waveformPeaks: peaks,
      metadataStripped: true,
    };
  }
}

/**
 * Production/staging fail-closed stub until `MEDIA-AUDIO-VIDEO-PIPELINE` and
 * `MEDIA-AUDIO-VIDEO-MODERATION` are ratified in `docs/DECISION_REGISTER.md`.
 */
export class UnconfiguredFailClosedMediaTranscodeAdapter implements MediaTranscodeAdapter {
  readonly mode = "unconfigured_fail_closed" as const;

  async probeAndExtractAudioWaveform(): Promise<AudioTranscodeResult> {
    throw new AuthApiError({
      statusCode: HttpStatus.SERVICE_UNAVAILABLE,
      code: "MEDIA_AV_PIPELINE_UNCONFIGURED",
      message:
        "Audio/video transcoding and moderation infrastructure is disabled pending Decision Register approval (MEDIA-AUDIO-VIDEO-PIPELINE).",
    });
  }
}

export function createMediaTranscodeAdapter(appEnv: string): MediaTranscodeAdapter {
  if (appEnv === "local") {
    return new LocalFfmpegMediaTranscodeAdapter();
  }
  return new UnconfiguredFailClosedMediaTranscodeAdapter();
}
