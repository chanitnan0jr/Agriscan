# syntax=docker/dockerfile:1.7

FROM oven/bun:1.4-slim AS builder

WORKDIR /app

COPY package.json bun.lock ./
RUN bun install --frozen-lockfile

COPY . .
RUN bun run build

FROM caddy:2.10.0-alpine AS runtime

# Strip cap_net_bind_service file capability so Caddy runs on :8080 under cap_drop=ALL + no-new-privileges
RUN cp /usr/bin/caddy /tmp/caddy && mv /tmp/caddy /usr/bin/caddy \
    && adduser -S -D -H -u 10001 -s /sbin/nologin app

COPY Caddyfile /etc/caddy/Caddyfile
COPY --from=builder /app/dist /srv

USER app

EXPOSE 8080

HEALTHCHECK --interval=15s --timeout=3s --start-period=5s --retries=3 \
    CMD ["wget", "-qO-", "http://127.0.0.1:8080/"]
