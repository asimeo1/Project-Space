# Media Production Readiness (Audio / Video / Image)

**Status: NOT production-ready. Fail-closed by construction.** Owner decisions `MEDIA-AUDIO-VIDEO-PIPELINE` (Unset),
`MEDIA-AUDIO-VIDEO-MODERATION` (Unset), `MEDIA-RETENTION-WINDOWS` (Unset), `MEDIA-ANIMATED-POLICY` (Proposed) and
`PORTFOLIO-STORAGE-QUOTAS` (Proposed) are open in `docs/DECISION_REGISTER.md`. Tracked as Production Readiness Register
items #7, #28, #29, #34 (`docs/PRODUCTION_READINESS_REGISTER.md`). This document describes the *posture the code enforces
today*; it does not claim any item is satisfied.

## 1. Posture by environment

| `APP_ENV` | Adapter (`createMediaTranscodeAdapter`) | Behaviour |
|---|---|---|
| `local` | `LocalFfmpegMediaTranscodeAdapter` (mode `local_ffmpeg`) | Real `ffprobe`/`ffmpeg` for waveform + metadata. Development only. |
| `test`, `staging`, `production`, anything else | `UnconfiguredFailClosedMediaTranscodeAdapter` (mode `unconfigured_fail_closed`) | Every call throws `503 MEDIA_AV_PIPELINE_UNCONFIGURED`. No process is spawned. |

The selector is an allow-list on the single value `"local"`; any new/unknown environment name falls through to fail-closed.
There is **no** configuration flag, maintenance flag, admin API, or Decision Register status that switches a non-local
environment onto the FFmpeg adapter. Doing so requires a code change plus an Accepted `MEDIA-AUDIO-VIDEO-PIPELINE`.

Related fail-closed behaviour:

- All portfolio audio/video items enter Phase 2 quarantine (`pending_moderation`) and are never publicly visible until
  reviewed; automated AV moderation (speech-to-text, frame extraction, specialist CSAM hash matching) is **not
  configured** (`MEDIA-AUDIO-VIDEO-MODERATION`).
- Image/OCR/malware providers are `Unconfigured*` outside local (see `docs/MODERATION_PRODUCTION_READINESS.md`); a provider
  outage quarantines media and never auto-approves it.
- SVG, GIF, APNG and animated WebP are conservatively rejected until `MEDIA-ANIMATED-POLICY` / `MEDIA-RETENTION-WINDOWS`
  security policies are approved.
- `uploadsDisabled` (Phase 12 maintenance flag) can only *block* upload initiate/complete; it never enables anything.

## 2. Local FFmpeg adapter hardening (what is enforced in code)

Source: `apps/api/src/portfolios/media-transcode.adapter.ts`. Regression tests:
`apps/api/src/portfolios/media-transcode.adapter.test.ts`.

| Control | Implementation | Pinned by test |
|---|---|---|
| No shell | `execFile` (argv array); never `exec`/`spawn({ shell: true })` | review |
| Protocol allow-list | ffprobe `-protocol_whitelist file`; ffmpeg `-protocol_whitelist file,pipe` (no http/https/tcp/udp/rtmp/ftp/concat/subfile/data/crypto) → no SSRF / network reads | `pins FFmpeg/ffprobe hardening flags` |
| Path canonicalisation | `fs.realpath` of both the base dir and the input; `path.relative` containment check; symlink escapes rejected | `rejects symlinks that escape…` |
| Input scheme rejection | Any `scheme:` prefix (`http:`, `file:`, `data:`, `subfile:`, `crypto:`, `concat:`, `pipe:` …), leading `-`, NUL bytes, traversal | `blocks shell/flag injection…` |
| Option-injection defence | ffprobe path preceded by `--`; ffmpeg path is the argument to `-i` and is always an absolute canonical path | flag test |
| Regular-file & size bound | `stat.isFile()`, `0 < size ≤ 25 MiB` (`MAX_LOCAL_AV_FILE_BYTES`); buffer helper enforces the same bound | `rejects empty files, directories…` |
| Duration bound | `-t 600` placed *before* `-i` (input option) | flag test |
| Wall-clock timeout | `15 000 ms` with `killSignal: SIGKILL` on every child | constant asserted ≤ 30 s |
| Output bound | `maxBuffer` 1 MiB (ffprobe) / 16 MiB (ffmpeg PCM) | review |
| Stream minimisation | `-map 0:a:0 -vn -sn -dn`: only the first audio stream is decoded; video/subtitle/data never decoded | flag test |
| Metadata stripping | `-map_metadata -1` | flag test |
| CPU bound | `-threads 1` | flag test |
| Minimal child environment | `env: { PATH }` only — no `DATABASE_URL`, S3 keys, session/signing secrets or proxy variables are inherited | review |
| Private temp files | `fs.mkdtemp` (0700 dir) + file mode `0600`; unconditional `rm -rf` in `finally` | `cleans up temporary media files…` |
| Fail-closed errors | Probe/decode failure or timeout → `400 MALFORMED_AUDIO_MEDIA` / `AUDIO_DECODE_FAILED`; nothing is published | adapter code |

### Accepted residual risks (local-only, documented)

- **TOCTOU** between path validation and FFmpeg opening the file; mitigated by the private 0700 staging directory and the
  `file` protocol whitelist. Irrelevant in production because the adapter is never constructed there.
- **No OS-level sandbox** for FFmpeg (no container, seccomp, cgroup, network namespace, or non-root user). FFmpeg parsers
  have a long CVE history; process isolation is a **precondition** for any production activation, not something this
  adapter provides.
- `-protocol_whitelist` is defence in depth, not a substitute for sandboxing.

## 3. Preconditions before any production media pipeline (all currently unmet)

1. Owner Accepts `MEDIA-AUDIO-VIDEO-PIPELINE` (provider, cost, region) and `MEDIA-AUDIO-VIDEO-MODERATION`.
2. Transcoding runs in an isolated worker: no network egress, read-only root filesystem, dropped capabilities, seccomp,
   non-root user, CPU/memory/pids limits, hard job timeout, per-job scratch volume destroyed after use.
3. Hosted private object storage with a quarantine bucket, signed URLs and lifecycle rules (`STORAGE`, PRR #7); retention
   windows approved (`MEDIA-RETENTION-WINDOWS`).
4. Production AV moderation vendors configured, including specialist CSAM hash matching and the legal-reporting SOP
   (`LEGAL-REPORT`); synthetic adapters stay local-only.
5. Final file-size, duration, storage-quota and animated-format policies (`PORTFOLIO-STORAGE-QUOTAS`, `MEDIA-ANIMATED-POLICY`).
6. Independent security review of the pipeline and a malformed-media fuzzing pass against the chosen decoder versions.
7. A deliberate code change replacing the allow-list in `createMediaTranscodeAdapter`, reviewed by the owner.

## 4. What Phase 12 does and does not change

- Phase 12 adds **no** media capability. It only adds read-only visibility (`/admin/infrastructure`, `/admin/readiness`)
  and the restrictive `uploadsDisabled` flag.
- Readiness item #34 stays `fail_closed`; #7 stays `partial_local`/`external_pending`; no item is ever reported "ready".
