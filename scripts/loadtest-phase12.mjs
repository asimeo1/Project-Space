#!/usr/bin/env node
/**
 * Phase 12 — Lightweight, dependency-free (k6-free) HTTP load harness.
 *
 * Drives bounded concurrent GET traffic at the API health endpoint (`/v1/health`) and the web
 * homepage (`/`) and reports throughput, latency percentiles and error rates.
 *
 * THIS IS A SMOKE-LEVEL HARNESS, NOT A CAPACITY TEST. Results come from whatever machine runs it,
 * against whatever target you point it at (default: loopback dev servers). They are NOT
 * production capacity estimates and MUST NOT be used to size hosted infrastructure or to close
 * Production Readiness Register item #25. Realistic validation needs a production-equivalent Linux
 * environment, realistic data volumes, authenticated flows (Argon2id login), Redis rate-limit
 * throughput, PG pooling and worker queue lag — none of which this script exercises.
 *
 * SAFETY:
 * - Targets must be loopback (127.0.0.1 / localhost / ::1) unless `--allow-remote` is passed AND
 *   the host is not a known hosted-production pattern. Never point this at production or at the
 *   hosted Supabase project. Load against public registration/payment endpoints is out of scope
 *   (GET-only, fixed path allowlist).
 * - Hard caps: concurrency <= 64, duration <= 120 s, requests <= 200000.
 *
 * Usage:
 *   node scripts/loadtest-phase12.mjs                              # 10 s, c=8, local dev servers
 *   node scripts/loadtest-phase12.mjs --duration=20 --concurrency=16
 *   node scripts/loadtest-phase12.mjs --api=http://127.0.0.1:3001 --web=http://127.0.0.1:3000
 *   node scripts/loadtest-phase12.mjs --only=api                   # api | web | both (default)
 *   node scripts/loadtest-phase12.mjs --dry-run                    # validate config only
 *   node scripts/loadtest-phase12.mjs --json                       # JSON summary on stdout
 *   node scripts/loadtest-phase12.mjs --report                     # (over)write docs/PHASE_12_LOADTEST_REPORT.md
 *
 * Exit code: 0 on completion (even with errors — read the summary); 1 on refusal / bad config;
 * 3 when every request to a target failed (target down).
 */
import { writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const REPORT_PATH = path.join(REPO_ROOT, "docs", "PHASE_12_LOADTEST_REPORT.md");

const argv = process.argv.slice(2);
const flag = (n) => argv.includes(n);
const opt = (n, d) => argv.find((a) => a.startsWith(`${n}=`))?.slice(n.length + 1) ?? d;

const DRY_RUN = flag("--dry-run");
const JSON_OUT = flag("--json");
const WRITE_REPORT = flag("--report");
const ALLOW_REMOTE = flag("--allow-remote");
const ONLY = opt("--only", "both");
const DURATION_S = Number(opt("--duration", "10"));
const CONCURRENCY = Number(opt("--concurrency", "8"));
const MAX_REQUESTS = Number(opt("--max-requests", "50000"));
const TIMEOUT_MS = Number(opt("--timeout-ms", "5000"));
const API_ORIGIN = opt("--api", process.env.API_INTERNAL_ORIGIN ?? "http://127.0.0.1:3001");
const WEB_ORIGIN = opt("--web", process.env.LOADTEST_WEB_ORIGIN ?? "http://127.0.0.1:3000");

const LOOPBACK = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);
const HOSTED_DENY_RE =
  /supabase\.(co|com)|\.vercel\.app|\.amazonaws\.com|\.cloudflare|project-space\.(com|net|org)/i;

function refuse(msg) {
  console.error(`loadtest-phase12: REFUSED: ${msg}`);
  process.exit(1);
}

function validateOrigin(raw, label) {
  let u;
  try {
    u = new URL(raw);
  } catch {
    refuse(`${label} "${raw}" is not a valid URL.`);
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") refuse(`${label} must be http(s).`);
  if (!LOOPBACK.has(u.hostname)) {
    if (!ALLOW_REMOTE) {
      refuse(
        `${label} host "${u.hostname}" is not loopback. Pass --allow-remote only for a disposable staging-like target you own.`,
      );
    }
    if (HOSTED_DENY_RE.test(u.hostname)) {
      refuse(
        `${label} host "${u.hostname}" looks like a hosted/production service; load testing it is not allowed here.`,
      );
    }
  }
  return u.origin;
}

if (!Number.isFinite(DURATION_S) || DURATION_S < 1 || DURATION_S > 120)
  refuse("--duration must be 1..120 seconds.");
if (!Number.isInteger(CONCURRENCY) || CONCURRENCY < 1 || CONCURRENCY > 64)
  refuse("--concurrency must be an integer 1..64.");
if (!Number.isInteger(MAX_REQUESTS) || MAX_REQUESTS < 1 || MAX_REQUESTS > 200000)
  refuse("--max-requests must be 1..200000.");
if (!["api", "web", "both"].includes(ONLY)) refuse("--only must be api|web|both.");

const targets = [];
if (ONLY !== "web")
  targets.push({ name: "api /v1/health", url: `${validateOrigin(API_ORIGIN, "--api")}/v1/health` });
if (ONLY !== "api") targets.push({ name: "web /", url: `${validateOrigin(WEB_ORIGIN, "--web")}/` });

const hardware = {
  hostname: "(redacted)",
  platform: `${os.platform()} ${os.release()} ${os.arch()}`,
  cpuModel: os.cpus()[0]?.model ?? "unknown",
  logicalCpus: os.cpus().length,
  totalMemGiB: Number((os.totalmem() / 1024 ** 3).toFixed(1)),
  node: process.version,
};

const DISCLAIMER =
  "These numbers were produced by a single-process Node.js client on the machine described above against the listed target (default: local dev servers on loopback, not a production build, no TLS, no CDN, no realistic data volume, unauthenticated GET traffic only). They are NOT production capacity estimates, NOT a substitute for production-equivalent Linux load testing, and do NOT satisfy Production Readiness Register item #25.";

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return sorted[idx];
}

async function hit(url) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  const t0 = performance.now();
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      redirect: "manual",
      headers: { "user-agent": "project-space-loadtest/1" },
    });
    await res.arrayBuffer();
    return { ms: performance.now() - t0, status: res.status, error: null };
  } catch (err) {
    return {
      ms: performance.now() - t0,
      status: 0,
      error: err?.name === "AbortError" ? "timeout" : (err?.cause?.code ?? err?.name ?? "error"),
    };
  } finally {
    clearTimeout(timer);
  }
}

async function runTarget(target) {
  const latencies = [];
  const statuses = new Map();
  const errors = new Map();
  let issued = 0;
  const startedAt = performance.now();
  const deadline = startedAt + DURATION_S * 1000;

  async function worker() {
    while (performance.now() < deadline && issued < MAX_REQUESTS) {
      issued += 1;
      const r = await hit(target.url);
      if (r.error) errors.set(r.error, (errors.get(r.error) ?? 0) + 1);
      else {
        latencies.push(r.ms);
        statuses.set(r.status, (statuses.get(r.status) ?? 0) + 1);
      }
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  const elapsedS = (performance.now() - startedAt) / 1000;
  latencies.sort((a, b) => a - b);
  const errorCount = [...errors.values()].reduce((a, b) => a + b, 0);
  const non2xx = [...statuses.entries()]
    .filter(([s]) => s < 200 || s >= 400)
    .reduce((a, [, c]) => a + c, 0);
  const total = latencies.length + errorCount;
  const avg = latencies.length ? latencies.reduce((a, b) => a + b, 0) / latencies.length : 0;
  return {
    name: target.name,
    url: target.url,
    requests: total,
    completed: latencies.length,
    transportErrors: errorCount,
    non2xx3xx: non2xx,
    errorRatePct: total ? Number((((errorCount + non2xx) / total) * 100).toFixed(2)) : 0,
    rps: Number((total / elapsedS).toFixed(1)),
    latencyMs: {
      min: Number((latencies[0] ?? 0).toFixed(1)),
      avg: Number(avg.toFixed(1)),
      p50: Number(percentile(latencies, 50).toFixed(1)),
      p95: Number(percentile(latencies, 95).toFixed(1)),
      p99: Number(percentile(latencies, 99).toFixed(1)),
      max: Number((latencies[latencies.length - 1] ?? 0).toFixed(1)),
    },
    statusCodes: Object.fromEntries([...statuses.entries()].sort((a, b) => a[0] - b[0])),
    errors: Object.fromEntries(errors),
    elapsedS: Number(elapsedS.toFixed(2)),
  };
}

function renderMarkdown(summary) {
  const rows = summary.results
    .map(
      (r) =>
        `| ${r.name} | ${r.requests} | ${r.rps} | ${r.latencyMs.p50} | ${r.latencyMs.p95} | ${r.latencyMs.p99} | ${r.latencyMs.max} | ${r.errorRatePct}% |`,
    )
    .join("\n");
  return `# Phase 12 Load Test Report (local smoke harness)

> **Status: ${summary.dryRun ? "stub — no run performed" : "local smoke run"}.** Generated by \`scripts/loadtest-phase12.mjs\`. This report is overwritten each time it is generated with \`--report\`.

> **Hardware / methodology disclaimer:** ${DISCLAIMER}

## Run parameters

| Field | Value |
|---|---|
| Generated at | ${summary.generatedAt} |
| Duration per target | ${summary.params.durationS} s |
| Concurrency | ${summary.params.concurrency} |
| Max requests per target | ${summary.params.maxRequests} |
| Request timeout | ${summary.params.timeoutMs} ms |
| Targets | ${summary.results.length ? summary.results.map((r) => `\`${r.url}\``).join(", ") : summary.targets.map((t) => `\`${t.url}\``).join(", ")} |

## Client hardware

| Field | Value |
|---|---|
| Platform | ${summary.hardware.platform} |
| CPU | ${summary.hardware.cpuModel} × ${summary.hardware.logicalCpus} |
| Memory | ${summary.hardware.totalMemGiB} GiB |
| Node | ${summary.hardware.node} |

## Results

${
  summary.results.length
    ? `| Target | Requests | Req/s | p50 ms | p95 ms | p99 ms | max ms | Error rate |\n|---|---|---|---|---|---|---|---|\n${rows}`
    : "_No results recorded (stub). Run `node scripts/loadtest-phase12.mjs --report` against running local dev servers to populate this table._"
}

## What this does NOT establish

- Production capacity, autoscaling thresholds, or SLOs (Register #25 stays **Blocker**).
- Argon2id login/registration throughput, Redis rate-limit throughput, PostgreSQL pooling behaviour, worker queue lag, outbox backlog, or sandbox-renderer load.
- Behaviour behind TLS/CDN/WAF, or with realistic data volume and cache hit ratios.
- Anything about authenticated, write, payment or registration paths (intentionally out of scope).

See \`docs/PHASE_12_IMPLEMENTATION_PLAN.md\` (workstream F) for the production-equivalent load-test plan.
`;
}

async function main() {
  const summary = {
    generatedAt: new Date().toISOString(),
    dryRun: DRY_RUN,
    params: {
      durationS: DURATION_S,
      concurrency: CONCURRENCY,
      maxRequests: MAX_REQUESTS,
      timeoutMs: TIMEOUT_MS,
    },
    targets,
    hardware,
    disclaimer: DISCLAIMER,
    results: [],
  };

  if (!JSON_OUT) {
    console.log(
      `Phase 12 load harness (${DRY_RUN ? "dry-run" : "live"}) — ${DURATION_S}s, concurrency ${CONCURRENCY}`,
    );
    for (const t of targets) console.log(`  target: ${t.name} -> ${t.url}`);
    console.log(
      `  client: ${hardware.platform}, ${hardware.cpuModel} x${hardware.logicalCpus}, ${hardware.totalMemGiB} GiB, node ${hardware.node}`,
    );
    console.log(`\n  DISCLAIMER: ${DISCLAIMER}\n`);
  }

  if (!DRY_RUN) {
    for (const t of targets) {
      if (!JSON_OUT) console.log(`Running ${t.name} ...`);
      summary.results.push(await runTarget(t));
    }
  }

  if (WRITE_REPORT) {
    writeFileSync(REPORT_PATH, renderMarkdown(summary), "utf8");
    if (!JSON_OUT) console.log(`Wrote ${path.relative(REPO_ROOT, REPORT_PATH)}`);
  }

  if (JSON_OUT) {
    console.log(JSON.stringify(summary, null, 2));
  } else if (!DRY_RUN) {
    console.log("\n| Target | Reqs | Req/s | p50 | p95 | p99 | max | err% |");
    console.log("|---|---|---|---|---|---|---|---|");
    for (const r of summary.results) {
      console.log(
        `| ${r.name} | ${r.requests} | ${r.rps} | ${r.latencyMs.p50} | ${r.latencyMs.p95} | ${r.latencyMs.p99} | ${r.latencyMs.max} | ${r.errorRatePct} |`,
      );
      if (Object.keys(r.errors).length)
        console.log(`  transport errors: ${JSON.stringify(r.errors)}`);
      console.log(`  status codes: ${JSON.stringify(r.statusCodes)}`);
    }
    console.log("\nNot a capacity estimate. See disclaimer above.");
  } else {
    console.log("Dry run: configuration valid; no requests were sent.");
  }

  if (!DRY_RUN && summary.results.some((r) => r.completed === 0)) process.exit(3);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
