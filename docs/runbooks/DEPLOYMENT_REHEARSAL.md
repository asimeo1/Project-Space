# Deployment Rehearsal (disposable, production-like containers)

**Status:** Phase 12 — containerization. **Scope:** local workstation only. This runbook never touches
hosted Supabase, staging, or production, and nothing here is a deploy procedure.

## What this is (and is not)

- **Is:** a disposable stack built from the real production Dockerfiles
  (`apps/{api,web,worker,sandbox-renderer}/Dockerfile`) wired to throwaway Postgres 16.6, Redis 7.4 and
  S3Mock containers, all published on `127.0.0.1` only.
- **Is not:** staging or production configuration. Services run with **`APP_ENV=local`** because the config
  loader only accepts `local | staging | production`. Staging/production deliberately reject every value in
  this stack (loopback origins, S3Mock, container-local datastores, in-memory email, synthetic moderation,
  local key rings), so the rehearsal can never be mistaken for, or promoted to, a hosted environment.
  Migrations run with `APP_ENV=test`, which engages the disposable-database guard
  (`packages/db/src/db-guard.ts`).
- Credentials carry the marker `production_like_test` and are throwaway. Never reuse them, and never put real
  secrets in `docker-compose.production-like.yml`.

## Files

| File                                  | Purpose                                                              |
| ------------------------------------- | -------------------------------------------------------------------- |
| `docker-compose.production-like.yml`  | Rehearsal stack (project `project-space-prodlike`, own volume/ports) |
| `docker/postgres/init-production-like.sql` | Creates non-superuser `retrosocial_test` + disposable database  |
| `scripts/production-like-up.mjs`      | Build, start, wait for health, print next steps                      |
| `apps/*/Dockerfile`, `.dockerignore`  | Multi-stage images, monorepo-root build context                      |

Host ports (loopback only; distinct from `docker-compose.yml`): web `53000`, api `53001`, sandbox `53005`,
postgres `55433`, redis `56379`, s3mock `59090`.

Database: `retrosocial_test_prodlike_rehearsal` as role `retrosocial_test`. The name contains `prodlike`
rather than `production` because the migration guard refuses database names containing `prod`/`production`.

## Image properties

- Node `22.14.0` (matches `.nvmrc`, CI and `engines`), pnpm `9.15.0`, `bookworm-slim` base.
- Multi-stage: `pnpm install --frozen-lockfile` → build → `pnpm deploy --prod` → minimal runtime.
- Non-root `USER 10001:10001`; application files are root-owned/read-only (web additionally has a writable
  `.next/cache`).
- No secrets in images or build args. `apps/web` bakes only **origins** (`API_INTERNAL_ORIGIN`,
  `SANDBOX_ORIGIN`, `NEXT_PUBLIC_SANDBOX_ORIGIN`) at build time because `next.config.ts` evaluates rewrites and
  CSP headers during `next build`.
- Start commands: api `node dist/main.mjs`, worker `node dist/main.mjs`, sandbox `node dist/server.js`,
  web `next start -H 0.0.0.0 -p 3000` (package.json binds `127.0.0.1`, which is unreachable inside a container).
- `API_HOST` (new, default `127.0.0.1`) and `SANDBOX_HOST` select the bind address; compose sets `0.0.0.0`
  inside the container network while publishing only on host loopback.
- Healthchecks: api `GET /v1/health` (image) / `GET /v1/health/ready` (compose), sandbox `GET /health`,
  web `GET /` (non-5xx). **Worker has no port and no healthcheck** (watch for the `worker_ready` log line).

## Run

```bash
node scripts/production-like-up.mjs             # build + start + wait for health
node scripts/production-like-up.mjs --migrate   # also run migrations before app services start
node scripts/production-like-up.mjs --no-build  # reuse built images
node scripts/production-like-up.mjs --down      # destroy stack and volumes
```

Requires Docker with BuildKit and network access for the first build (base images, pnpm packages).

## Migrate (if you did not pass `--migrate`)

From the repo root on the host (Node 22.14.x):

```bash
APP_ENV=test \
DATABASE_URL='postgres://retrosocial_test:production_like_test_db_pw_rehearsal_only_8f3a1c@127.0.0.1:55433/retrosocial_test_prodlike_rehearsal' \
pnpm db:migrate

# verify, then restart app services so they start against the migrated schema
APP_ENV=test DATABASE_URL='<same>' pnpm db:status
docker compose -f docker-compose.production-like.yml restart api worker
```

Production migrations are a separate job using `retro_migrator` over a direct connection — see
`docs/DATABASE_OPERATIONS.md`. Runtime role provisioning for the rehearsal (`retro_api_runtime`,
`retro_worker_runtime`) is out of scope here; services use the disposable `retrosocial_test` role.

## Smoke checks

```bash
curl -s http://127.0.0.1:53001/v1/health          # liveness
curl -s http://127.0.0.1:53001/v1/health/ready    # DB + Redis; 503 when either is down
curl -s http://127.0.0.1:53005/health             # sandbox renderer
curl -sI http://127.0.0.1:53000/                  # web
docker compose -f docker-compose.production-like.yml logs --tail=50 worker
docker compose -f docker-compose.production-like.yml exec api id -u    # expect 10001
```

## Teardown

`node scripts/production-like-up.mjs --down` (equivalent to
`docker compose -f docker-compose.production-like.yml down -v --remove-orphans`). All data is discarded.

## Known limitations

- Rehearsal proves image build, boot, wiring and health only. It does **not** validate staging/production
  config validation, TLS, hosted Postgres roles, KMS providers, real email/anti-bot/moderation providers, or
  object-storage IAM — those remain Phase 12 / launch-gate items (`docs/PRODUCTION_READINESS_REGISTER.md`).
- Worker liveness is log-based; a heartbeat file/endpoint would let compose and orchestrators probe it.
- Image builds were not executed in the authoring environment (Docker Hub pulls unavailable there); run
  `node scripts/production-like-up.mjs` once with network access and record the outcome.
