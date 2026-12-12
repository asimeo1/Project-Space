import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildFfmpegDecodeArgs,
  buildFfprobeArgs,
  createMediaTranscodeAdapter,
  FFMPEG_PROTOCOL_WHITELIST,
  FFPROBE_PROTOCOL_WHITELIST,
  LOCAL_FFMPEG_TIMEOUT_MS,
  MAX_LOCAL_AV_DECODE_SECONDS,
  MAX_LOCAL_AV_FILE_BYTES,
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
        "file:/etc/passwd",
        "data:audio/wav;base64,AAAA",
        "subfile,,start,0,end,0,,:/etc/passwd",
        "crypto:/etc/passwd",
        "concat:/etc/passwd",
        "pipe:0",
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

  it("rejects symlinks that escape the staging directory (canonical realpath containment)", async () => {
    const baseDir = await fs.mkdtemp(path.join(os.tmpdir(), "ps-sec-base-"));
    const outsideDir = await fs.mkdtemp(path.join(os.tmpdir(), "ps-sec-outside-"));
    try {
      const outsideFile = path.join(outsideDir, "secret.wav");
      await fs.writeFile(outsideFile, Buffer.from("RIFFsecret"));
      await fs.symlink(outsideFile, path.join(baseDir, "link.wav"));
      await expect(validateSafeLocalMediaPath("link.wav", baseDir)).rejects.toMatchObject({
        code: "UNSAFE_MEDIA_PATH",
      });
      // Legit in-base file resolves to its canonical path.
      const good = path.join(baseDir, "ok.wav");
      await fs.writeFile(good, Buffer.from("RIFFok"));
      await expect(validateSafeLocalMediaPath("ok.wav", baseDir)).resolves.toBe(
        await fs.realpath(good),
      );
    } finally {
      await fs.rm(baseDir, { recursive: true, force: true });
      await fs.rm(outsideDir, { recursive: true, force: true });
    }
  });

  it("rejects empty files, directories, and over-limit sizes", async () => {
    const baseDir = await fs.mkdtemp(path.join(os.tmpdir(), "ps-sec-size-"));
    try {
      await fs.writeFile(path.join(baseDir, "empty.wav"), Buffer.alloc(0));
      await fs.mkdir(path.join(baseDir, "dir.wav"));
      await expect(validateSafeLocalMediaPath("empty.wav", baseDir)).rejects.toMatchObject({
        code: "INVALID_MEDIA_FILE_SIZE",
      });
      await expect(validateSafeLocalMediaPath("dir.wav", baseDir)).rejects.toMatchObject({
        code: "INVALID_MEDIA_FILE_SIZE",
      });
      await expect(
        withCleanedTempMediaFile(Buffer.alloc(MAX_LOCAL_AV_FILE_BYTES + 1), ".wav", async () => 1),
      ).rejects.toMatchObject({ code: "INVALID_MEDIA_FILE_SIZE" });
    } finally {
      await fs.rm(baseDir, { recursive: true, force: true });
    }
  });

  it("pins FFmpeg/ffprobe hardening flags: protocol whitelist, bounded duration, no extra streams", () => {
    expect(FFPROBE_PROTOCOL_WHITELIST).toBe("file");
    expect(FFMPEG_PROTOCOL_WHITELIST).toBe("file,pipe");
    expect(LOCAL_FFMPEG_TIMEOUT_MS).toBeLessThanOrEqual(30_000);

    const probe = buildFfprobeArgs("/tmp/x/input.wav");
    expect(probe[probe.indexOf("-protocol_whitelist") + 1]).toBe("file");
    // Path is always the final argument, preceded by the `--` end-of-options marker.
    expect(probe.at(-1)).toBe("/tmp/x/input.wav");
    expect(probe.at(-2)).toBe("--");

    const decode = buildFfmpegDecodeArgs("/tmp/x/input.wav");
    expect(decode[decode.indexOf("-protocol_whitelist") + 1]).toBe("file,pipe");
    expect(decode[decode.indexOf("-t") + 1]).toBe(String(MAX_LOCAL_AV_DECODE_SECONDS));
    // -protocol_whitelist and -t are INPUT options and must precede -i.
    expect(decode.indexOf("-protocol_whitelist")).toBeLessThan(decode.indexOf("-i"));
    expect(decode.indexOf("-t")).toBeLessThan(decode.indexOf("-i"));
    expect(decode).toEqual(expect.arrayContaining(["-nostdin", "-vn", "-sn", "-dn"]));
    expect(decode[decode.indexOf("-map") + 1]).toBe("0:a:0");
    expect(decode[decode.indexOf("-map_metadata") + 1]).toBe("-1");
    expect(decode[decode.indexOf("-i") + 1]).toBe("/tmp/x/input.wav");
    // No network-capable protocol is ever whitelisted.
    expect(decode.join(" ")).not.toMatch(/http|tcp|udp|rtmp|rtsp|ftp|concat|subfile/i);
  });
});
