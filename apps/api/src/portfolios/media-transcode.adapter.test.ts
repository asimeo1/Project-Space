import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { describe, expect, it } from "vitest";
import {
  createMediaTranscodeAdapter,
  validateSafeLocalMediaPath,
  withCleanedTempMediaFile,
} from "./media-transcode.adapter.js";

describe("Phase 9.5 — Media Transcode Adapter Security & Fail-Closed Boundaries", () => {
  it("fails closed with 503 MEDIA_AV_PIPELINE_UNCONFIGURED in staging and production", async () => {
    for (const env of ["staging", "production", "test"]) {
      const adapter = createMediaTranscodeAdapter(env);
      expect(adapter.mode).toBe("unconfigured_fail_closed");
      await expect(adapter.probeAndExtractAudioWaveform("/tmp/sample.wav")).rejects.toMatchObject({
        statusCode: 503,
        code: "MEDIA_AV_PIPELINE_UNCONFIGURED",
      });
    }
    expect(createMediaTranscodeAdapter("local").mode).toBe("local_ffmpeg");
  });

  it("blocks shell/flag injection, external URLs, null bytes, and path traversal", async () => {
    const baseDir = await fs.mkdtemp(path.join(os.tmpdir(), "ps-sec-test-"));
    try {
      const vectors = [
        "https://evil.example/audio.mp3",
        "http://169.254.169.254/latest/meta-data",
        "file:///etc/passwd",
        "concat:/etc/passwd",
        "-i /etc/passwd",
        "sample.wav\0.mp3",
        "../../etc/passwd",
        "/etc/passwd",
      ];
      for (const bad of vectors) {
        await expect(validateSafeLocalMediaPath(bad, baseDir)).rejects.toThrow();
      }
    } finally {
      await fs.rm(baseDir, { recursive: true, force: true });
    }
  });

  it("cleans up temporary media files even when processing throws", async () => {
    let seenPath = "";
    await expect(
      withCleanedTempMediaFile(Buffer.from("not-valid-audio-data"), ".wav", async (tmpPath) => {
        seenPath = tmpPath;
        const st = await fs.stat(tmpPath);
        expect(st.isFile()).toBe(true);
        throw new Error("simulated decode failure");
      }),
    ).rejects.toThrow("simulated decode failure");

    expect(seenPath).toBeTruthy();
    await expect(fs.stat(seenPath)).rejects.toThrow();
  });
});
