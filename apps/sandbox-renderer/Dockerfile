#
# Isolated sandbox renderer image. BUILD CONTEXT MUST BE THE MONOREPO ROOT:
#   docker build -f apps/sandbox-renderer/Dockerfile -t retro-social/sandbox-renderer:local .
#
# - Node version matches .nvmrc / CI / package.json engines (22.14.0).
# - Multi-stage: lockfile fetch → offline install → build → pruned production deploy → minimal runtime.
# - No BuildKit cache mounts: Railway requires service-ID-prefixed mount ids (non-portable).
#   Caching relies on Docker layer cache (`pnpm fetch` when lockfile unchanged) + in-stage store.
# - Runs as non-root uid/gid 10001. NO database/session credentials exist for this service
#   (see docs/SANDBOX_THREAT_MODEL.md). Only SANDBOX_RENDER_SIGNING_SECRET (+ optional key ring)
#   is injected at runtime; nothing secret is baked into the image.
# - The renderer binds to SANDBOX_HOST (default 127.0.0.1). Set SANDBOX_HOST=0.0.0.0 at runtime
#   inside a container so the published port is reachable.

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
RUN pnpm --filter @retro-social/sandbox-renderer build
RUN pnpm --filter @retro-social/sandbox-renderer deploy --prod /out \
 && mkdir -p /out/dist && cp -r apps/sandbox-renderer/dist/. /out/dist/

# ---------------------------------------------------------------------------
FROM node:${NODE_VERSION}-bookworm-slim AS runtime
ENV NODE_ENV=production \
    SANDBOX_PORT=3005
RUN groupadd --gid 10001 app \
 && useradd --uid 10001 --gid 10001 --no-create-home --home-dir /nonexistent --shell /usr/sbin/nologin app
WORKDIR /app
COPY --from=build /out /app
USER 10001:10001
EXPOSE 3005
# GET /health is served by the renderer itself and performs no upstream/API call.
HEALTHCHECK --interval=15s --timeout=5s --start-period=15s --retries=5 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||process.env.SANDBOX_PORT||3005)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
CMD ["node", "dist/server.js"]
