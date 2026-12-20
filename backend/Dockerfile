# syntax=docker/dockerfile:1.7

# =============================================================================
# Stage 1: Build AgriScan and Goose with Go 1.26.12
# =============================================================================
FROM golang:1.26.12-bookworm AS builder

WORKDIR /src

COPY go.mod go.sum ./
RUN go mod download

RUN CGO_ENABLED=0 go install -tags="no_clickhouse no_mssql no_mysql no_sqlite3 no_ydb no_libsql no_vertica" github.com/pressly/goose/v3/cmd/goose@v3.30.2
ARG TARGETARCH
COPY . .
RUN CGO_ENABLED=0 GOOS=linux GOARCH=${TARGETARCH} go build -trimpath -ldflags="-s -w" -o /out/agriscan ./cmd/agriscan

# =============================================================================
# Stage 2: Minimal Debian runtime with PostgreSQL 16 client tools (PGDG)
# Reference: doc/TechStack/Backend.md & doc/TechStack/Infrastructure.md
# =============================================================================
FROM debian:bookworm-slim AS runtime

RUN apt-get update && apt-get install -y --no-install-recommends \
        ca-certificates \
        curl \
        gnupg \
    && install -d /usr/share/postgresql-common/pgdg \
    && curl -fsSL https://www.postgresql.org/media/keys/ACCC4CF8.asc \
        | gpg --dearmor -o /usr/share/postgresql-common/pgdg/apt.postgresql.org.gpg \
    && echo "deb [signed-by=/usr/share/postgresql-common/pgdg/apt.postgresql.org.gpg] https://apt.postgresql.org/pub/repos/apt bookworm-pgdg main" \
        > /etc/apt/sources.list.d/pgdg.list \
    && apt-get update \
    && apt-get install -y --no-install-recommends postgresql-client-16 \
    && pg_dump --version \
    && pg_restore --version \
    && apt-get purge -y --auto-remove curl gnupg \
    && rm -rf /var/lib/apt/lists/*

RUN useradd --system --uid 10001 --home-dir /nonexistent --shell /usr/sbin/nologin agriscan

WORKDIR /app
COPY --from=builder /out/agriscan /usr/local/bin/agriscan
COPY --from=builder /go/bin/goose /usr/local/bin/goose
COPY --from=builder /src/db/migrations /app/db/migrations

USER agriscan

EXPOSE 8080

HEALTHCHECK --interval=15s --timeout=5s --start-period=10s --retries=3 \
    CMD ["/usr/local/bin/agriscan", "healthcheck"]

ENTRYPOINT ["/usr/local/bin/agriscan"]
CMD ["serve"]

