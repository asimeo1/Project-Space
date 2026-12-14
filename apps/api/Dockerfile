#
# NestJS API image. BUILD CONTEXT MUST BE THE MONOREPO ROOT:
#   docker build -f apps/api/Dockerfile -t retro-social/api:local .
#
# - Node version matches .nvmrc / CI / package.json engines (22.14.0).
# - Multi-stage: lockfile fetch → offline install → build → pruned production deploy → minimal runtime.
# - No BuildKit cache mounts: Railway requires service-ID-prefixed mount ids (non-portable).
#   Caching relies on Docker layer cache (`pnpm fetch` when lockfile unchanged) + in-stage store.
# - Runs as non-root uid/gid 10001. No secrets are baked into the image; ALL configuration
#   (DATABASE_URL, REDIS_URL, SESSION_SECRET, ...) is injected at runtime by the orchestrator.
# - The API binds to 127.0.0.1 by default; set API_HOST=0.0.0.0 at runtime so the container
#   port is reachable (the orchestrator must then restrict network exposure).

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
RUN pnpm --filter @retro-social/api build
# Production-only dependency tree for the API (workspace packages are bundled by tsup,
# external runtime deps such as sharp/css-tree/parse5/nestjs are resolved from node_modules).
RUN pnpm --filter @retro-social/api deploy --prod /out \
 && mkdir -p /out/dist && cp -r apps/api/dist/. /out/dist/ \
 && mkdir -p /out/apps/web/public /out/packages/db/src \
 && cp -r apps/web/public/theme-assets /out/apps/web/public/theme-assets \
 && cp packages/db/src/phase5-asset-manifest.json /out/packages/db/src/phase5-asset-manifest.json

# ---------------------------------------------------------------------------
FROM node:${NODE_VERSION}-bookworm-slim AS runtime
ENV NODE_ENV=production \
    API_PORT=3001
RUN groupadd --gid 10001 app \
 && useradd --uid 10001 --gid 10001 --no-create-home --home-dir /nonexistent --shell /usr/sbin/nologin app
WORKDIR /app
# Root-owned, read-only application files; the runtime user can read/execute but not modify.
COPY --from=build /out /app
USER 10001:10001
EXPOSE 3001
# Liveness only (does not touch dependencies). Readiness: GET /v1/health/ready.
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=5 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||process.env.API_PORT||3001)+'/v1/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
CMD ["node", "dist/main.mjs"]
