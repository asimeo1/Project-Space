#
# Next.js web image. BUILD CONTEXT MUST BE THE MONOREPO ROOT:
#   docker build -f apps/web/Dockerfile -t retro-social/web:local .
#
# - Node version matches .nvmrc / CI / package.json engines (22.14.0).
# - Multi-stage: lockfile fetch → offline install → build → pruned production deploy → minimal runtime.
# - No BuildKit cache mounts: Railway requires service-ID-prefixed mount ids (non-portable).
#   Caching relies on Docker layer cache (`pnpm fetch` when lockfile unchanged) + in-stage store.
# - Runs as non-root uid/gid 10001. No secrets are baked into the image.
#
# BUILD-TIME (non-secret) ORIGINS: apps/web/next.config.ts evaluates `rewrites()` and `headers()`
# at `next build`, so the API rewrite target and sandbox frame-src origin are baked into the
# build output. They are origins, never credentials. Override with --build-arg per environment:
#   API_INTERNAL_ORIGIN   where Next proxies /api/* (default: loopback dev API)
#   SANDBOX_ORIGIN        sandbox renderer origin used in frame-src CSP
#   NEXT_PUBLIC_SANDBOX_ORIGIN  same value, inlined into client bundles
#
# Next 15 loads next.config.ts at runtime via the `typescript` package, which is only a
# devDependency of apps/web; it is therefore copied explicitly into the production tree
# (otherwise `next start` would try to install it at boot).
#
# `next start` is run with -H 0.0.0.0 (package.json's `start` script binds 127.0.0.1, which is
# unreachable from outside a container). Host exposure must be restricted by the orchestrator.

ARG NODE_VERSION=22.14.0
ARG PNPM_VERSION=9.15.0

# ---------------------------------------------------------------------------
FROM node:${NODE_VERSION}-bookworm-slim AS base
ARG PNPM_VERSION
ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH \
    PNPM_STORE_DIR=/pnpm/store \
    COREPACK_ENABLE_DOWNLOAD_PROMPT=0 \
    NEXT_TELEMETRY_DISABLED=1 \
    CI=true
RUN corepack enable && corepack prepare pnpm@${PNPM_VERSION} --activate
WORKDIR /repo

# ---------------------------------------------------------------------------
FROM base AS build
ARG API_INTERNAL_ORIGIN=http://127.0.0.1:3001
ARG SANDBOX_ORIGIN=http://127.0.0.1:3005
ARG NEXT_PUBLIC_SANDBOX_ORIGIN=http://127.0.0.1:3005
ENV API_INTERNAL_ORIGIN=${API_INTERNAL_ORIGIN} \
    SANDBOX_ORIGIN=${SANDBOX_ORIGIN} \
    NEXT_PUBLIC_SANDBOX_ORIGIN=${NEXT_PUBLIC_SANDBOX_ORIGIN}
# Lockfile-only fetch: layer stays cached until pnpm-lock.yaml changes (portable; no cache mounts).
COPY pnpm-lock.yaml ./
RUN pnpm fetch
COPY . .
RUN pnpm install --frozen-lockfile --offline
RUN pnpm --filter @retro-social/web build
RUN pnpm --filter @retro-social/web deploy --prod /out \
 && mkdir -p /out/.next && cp -r apps/web/.next/. /out/.next/ \
 && rm -rf /out/.next/cache \
 && mkdir -p /out/public \
 && cp -r apps/web/public/. /out/public/ \
 && cp -rL "$(readlink -f apps/web/node_modules/typescript)" /out/node_modules/typescript

# ---------------------------------------------------------------------------
FROM node:${NODE_VERSION}-bookworm-slim AS runtime
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1
RUN groupadd --gid 10001 app \
 && useradd --uid 10001 --gid 10001 --no-create-home --home-dir /nonexistent --shell /usr/sbin/nologin app
WORKDIR /app
COPY --from=build /out /app
# Next may write its incremental cache; everything else stays root-owned/read-only.
RUN mkdir -p /app/.next/cache && chown 10001:10001 /app/.next/cache
USER 10001:10001
EXPOSE 3000
# The web app has no dedicated health route; any non-5xx response proves the server is up.
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=5 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3000/',{redirect:'manual'}).then(r=>process.exit(r.status<500?0:1)).catch(()=>process.exit(1))"]
CMD ["node_modules/.bin/next", "start", "-H", "0.0.0.0", "-p", "3000"]
