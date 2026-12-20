---
description: Enforces Clean 3-Layer Go Architecture (Handler -> Service -> Store), stdlib-first Ponytail simplicity, Argon2id-only authentication (no legacy Django PBKDF2), and hardened Docker constraints.
---

# Architecture & Code Style Rule

1. **Clean 3-Layer Go Packages (`backend/internal/<module>/`)**:
   - `handler.go` (**Controller / HTTP Transport ONLY**): Struct holds only `svc *Service`. Parses HTTP request, calls `h.svc`, maps domain errors to RFC 9457 `platform.WriteProblem`, sets headers/cookies, writes JSON. Zero business logic, zero database queries, zero crypto/token signing.
   - `service.go` (**Business Logic**): Pure domain logic without `net/http`. Coordinates `Store`, RBAC, validation, and crypto/token helpers.
   - `store.go` (**Repository / PostgreSQL 16**): `Store` interface + `PGStore` backed by `*pgxpool.Pool`.
2. **Flexible & Extensible Code Architecture**:
   - **Accept Interfaces, Return Concrete Structs**: Define small, consumer-owned interfaces (`Store`, `GoogleExchanger`, external providers) and inject dependencies via constructors so layers and implementations can be swapped or extended cleanly.
   - **Data-Driven Domain Catalogs**: Centralize extensible domain rules (RBAC `Role × Action → Scope` policy tables, 41-toxin catalog and LC-MS/MS column aliases, region/province coordinate maps) in single-source-of-truth data structures rather than scattered `if/else` chains.
   - **Explicit Configuration Injection**: Pass timeouts, endpoints, limits, and behavioral flags via config structs/constructors rather than hardcoding literals deep inside business logic.
   - **Loose Module Coupling**: Keep feature packages (`internal/auth`, `internal/samples`, `internal/ingestion`, `internal/export`, `internal/dashboard`, `internal/weather`, `internal/snapshot`, `internal/backup`) decoupled with clear domain contracts.
3. **No Legacy User Migration**:
   - Use **Argon2id** exclusively for password hashing and verification. Never add legacy Django `pbkdf2_sha256` verification or password hash auto-upgrade logic.
4. **Ponytail Stdlib-First Discipline**:
   - Prefer Go 1.27 standard library (`net/http`, `crypto/hmac`, `crypto/sha256`, `log/slog`, `context`) over third-party wrappers.
   - Do not introduce dead code or unreachable error branches (such as checking the error of `crypto/rand.Read`).
5. **Container & Host Safety**:
   - Keep `api` and `frontend` containers non-root (`uid 10001`), `read_only: true`, `cap_drop: [ALL]`, `no-new-privileges:true`.
   - Use `.env` ports (`DB_PORT=5436`, `API_PORT=8082`, `FRONTEND_PORT=5173`) and never touch unrelated containers on the host.
   - Never run `git push`.

