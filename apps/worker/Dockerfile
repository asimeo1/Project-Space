#
# Background worker image. BUILD CONTEXT MUST BE THE MONOREPO ROOT:
#   docker build -f apps/worker/Dockerfile -t retro-social/worker:local .
#
# - Node version matches .nvmrc / CI / package.json engines (22.14.0).
# - Multi-stage: lockfile fetch → offline install → build → pruned production deploy → minimal runtime.
# - No BuildKit cache mounts: Railway requires service-ID-prefixed mount ids (non-portable).
#   Caching relies on Docker layer cache (`pnpm fetch` when lockfile unchanged) + in-stage store.
# - Runs as non-root uid/gid 10001. No secrets are baked into the image; ALL configuration is
#   injected at runtime (DATABASE_URL, REDIS_URL, S3_*, ...).
# - The worker exposes NO network port, so there is no HTTP HEALTHCHECK. Liveness/readiness is
#   observed via orchestrator restart policy + structured logs (`worker_ready`). A heartbeat
#   endpoint/file is a possible future addition (see docs/runbooks/DEPLOYMENT_REHEARSAL.md).

ARG NODE_VERSION=22.14.0
ARG PNPM_VERSION=9.15.0

# ---------------------------------------------------------------------------
FROM node:${NODE_VERSION}-bookworm-slim AS base
ARG PNPM_VERSION
ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH \
    PNPM_STORE_DIR=/pnpm/store \
    COREPACK_ENABLE_DOWNLOAD_PROMPT=0 \
    CI=true
RUN corepack enable && corepack prepare pnpm@${PNPM_VERSION} --activate
WORKDIR /repo

# ---------------------------------------------------------------------------
FROM base AS build
# Lockfile-only fetch: layer stays cached until pnpm-lock.yaml changes (portable; no cache mounts).
COPY pnpm-lock.yaml ./
RUN pnpm fetch
COPY . .
RUN pnpm install --frozen-lockfile --offline
RUN pnpm --filter @retro-social/worker build
RUN pnpm --filter @retro-social/worker deploy --prod /out \
 && mkdir -p /out/dist && cp -r apps/worker/dist/. /out/dist/

# ---------------------------------------------------------------------------
FROM node:${NODE_VERSION}-bookworm-slim AS runtime
ENV NODE_ENV=production
RUN groupadd --gid 10001 app \
 && useradd --uid 10001 --gid 10001 --no-create-home --home-dir /nonexistent --shell /usr/sbin/nologin app
WORKDIR /app
COPY --from=build /out /app
USER 10001:10001
CMD ["node", "dist/main.mjs"]
