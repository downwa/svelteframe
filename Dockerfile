# --- Build stage ---
FROM oven/bun:1 AS builder
WORKDIR /app

COPY package.json bun.lock ./
RUN bun install

COPY . .

# Public build-time values (safe defaults; override with --build-arg).
ARG PUBLIC_CKEDITOR_LICENSE_KEY=GPL
ARG PUBLIC_APP_NAME=SvelteFrame
ARG PUBLIC_SITE_NAME=SvelteFrame
ARG PUBLIC_SITE_URL=http://localhost:3000
ENV PUBLIC_CKEDITOR_LICENSE_KEY=$PUBLIC_CKEDITOR_LICENSE_KEY \
    PUBLIC_APP_NAME=$PUBLIC_APP_NAME \
    PUBLIC_SITE_NAME=$PUBLIC_SITE_NAME \
    PUBLIC_SITE_URL=$PUBLIC_SITE_URL

RUN bun run build

# --- Runtime stage ---
FROM oven/bun:1-alpine
WORKDIR /app

COPY --from=builder /app/build ./build
COPY --from=builder /app/package.json /app/bun.lock ./
RUN bun install --production

# Runtime state (users, sessions, uploads) lives in ./data.
# Mount a persistent volume there.
RUN mkdir -p data

ENV NODE_ENV=production
ENV PORT=3000
EXPOSE 3000

CMD ["bun", "build/index.js"]
