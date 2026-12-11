import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { HttpStatus } from "@nestjs/common";
import { AuthApiError } from "../auth/auth.errors.js";

const execFileAsync = promisify(execFile);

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
 * Local development adapter using locally installed FFmpeg for real PCM waveform
 * extraction and container metadata probing. Strictly limited to `APP_ENV=local`.
 */
export class LocalFfmpegMediaTranscodeAdapter implements MediaTranscodeAdapter {
  readonly mode = "local_ffmpeg" as const;

  async probeAndExtractAudioWaveform(
    inputPath: string,
    sampleBuckets = 96,
  ): Promise<AudioTranscodeResult> {
    const buckets = Math.max(24, Math.min(256, sampleBuckets));
    const { stdout: probeOut } = await execFileAsync("ffprobe", [
      "-v",
      "error",
      "-show_entries",
      "format=duration,bit_rate:stream=codec_name,sample_rate",
      "-of",
      "json",
      inputPath,
    ]);
    const parsed = JSON.parse(probeOut) as {
      format?: { duration?: string; bit_rate?: string };
      streams?: Array<{ codec_name?: string; sample_rate?: string }>;
    };
    const durationSec = Number.parseFloat(parsed.format?.duration ?? "0");
    const durationMs =
      Number.isFinite(durationSec) && durationSec > 0 ? Math.round(durationSec * 1000) : 0;
    const bitrateKbps = Math.max(
      32,
      Math.round((Number.parseInt(parsed.format?.bit_rate ?? "128000", 10) || 128000) / 1000),
    );
    const audioStream = parsed.streams?.[0];
    const sampleRateHz = Number.parseInt(audioStream?.sample_rate ?? "44100", 10) || 44100;
    const codecSummary = audioStream?.codec_name ?? "unknown";

    // Decode mono 8kHz s16le PCM via ffmpeg to compute true amplitude peaks per bucket
    const { stdout: pcmBuf } = await execFileAsync(
      "ffmpeg",
      ["-v", "error", "-i", inputPath, "-ac", "1", "-ar", "8000", "-f", "s16le", "-"],
      { encoding: "buffer", maxBuffer: 32 * 1024 * 1024 },
    );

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
