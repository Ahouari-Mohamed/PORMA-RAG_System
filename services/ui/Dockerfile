# --- Stage 1: Builder (Vite frontend) ---
FROM oven/bun:1-alpine AS builder

WORKDIR /app

COPY package.json bun.lock ./
RUN bun install --frozen-lockfile

COPY . .
RUN bun run build


# --- Stage 2: Runtime (Express + dist/) ---
FROM oven/bun:1-alpine AS runtime

WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3000

COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --production

COPY --from=builder /app/dist ./dist
COPY server.ts ./
COPY src/server ./src/server
COPY src/data ./src/data
COPY src/utils ./src/utils
COPY src/types.ts ./src/types.ts

EXPOSE 3000

CMD ["bun", "run", "server.ts"]