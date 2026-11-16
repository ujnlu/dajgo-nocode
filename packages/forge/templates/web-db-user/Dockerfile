# syntax=docker/dockerfile:1
#
# Two stages, because the build needs 400MB of toolchain and the runtime needs none of it.
#
# Node 22 is not a preference here: the database is `node:sqlite`, a *built-in*, and it is
# unflagged from v22.13.0 onward (`server/manus-domain/database.ts` refuses to load on
# anything older and says so). There is no native module to compile, no `better-sqlite3`,
# no build-essential — which is why `-slim` is enough and the final image is ~200MB.
#
#   docker build -t my-app .
#   docker run -p 3000:3000 -v my-app-data:/app/.data my-app
#
# Everything the app keeps lives in one directory, `/app/.data`: the SQLite database and
# its WAL, uploaded files, the generated session secret, backups, `errors.log`. Mount it
# or lose it — a container without that volume starts empty every time, which looks like
# "the app forgot everything" rather than like a missing mount.

# ---------------------------------------------------------------------------- build
FROM node:22-slim AS build
WORKDIR /app

# `npm ci` rather than pnpm: `package-lock.json` ships beside `pnpm-lock.yaml` and
# installs the same versions of every direct dependency, without needing corepack to
# fetch a pinned pnpm first. The one difference is `patches/wouter@3.7.1.patch`, which
# npm has no equivalent for — it adds a route inventory nothing in the product reads.
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci

# The source, then the build. `npm run build` is `verify:generated && vite build &&
# esbuild server/_core/index.ts` — the verify step is a static check over the sources and
# reads `.manus/quality/`, so that directory must NOT be excluded in `.dockerignore`.
COPY . .
RUN npm run build

# `npm ci --omit=dev` after the build, in the same stage, so the runtime stage copies a
# production-only tree. The server is bundled by esbuild with `--packages=external`, so it
# still resolves its dependencies from `node_modules` at run time.
RUN --mount=type=cache,target=/root/.npm npm ci --omit=dev

# -------------------------------------------------------------------------- runtime
FROM node:22-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000
ENV APP_DATA_DIR=/app/.data

# `dumb-init` is not installed; Node is PID 1 and handles SIGTERM itself. What is
# installed is `curl`, for the healthcheck below — a container that cannot be probed is a
# container an orchestrator cannot roll.
RUN apt-get update \
  && apt-get install -y --no-install-recommends curl ca-certificates \
  && rm -rf /var/lib/apt/lists/*

COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/package.json ./package.json
# The operational scripts run inside the container (`docker compose exec app node
# scripts/backup.mjs`), so they ship with it.
COPY --from=build /app/scripts ./scripts

# The data directory is created and handed to the unprivileged user the base image
# already provides. Running as root would make every file in the mounted volume
# root-owned on the host as well.
RUN mkdir -p /app/.data && chown -R node:node /app/.data
USER node
VOLUME ["/app/.data"]

EXPOSE 3000

# `/api/health` writes a row and reads it back, so this probe fails on a read-only
# database (a full disk, a volume mounted wrong) rather than only on a dead process.
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD curl -fsS "http://127.0.0.1:${PORT}/api/health" > /dev/null || exit 1

CMD ["node", "dist/index.js"]
