---
description: Enforces 1:1 test file pairing (<file>.go <-> <file>_test.go), 100.0% statement coverage, real PostgreSQL 16 integration tests without lazy DB mocks, and zero golangci-lint issues.
---

# Testing & Quality Gates Rule

1. **Strict 1:1 Test File Pairing**:
   - Every `<file>.go` must have its own dedicated `<file>_test.go` in the same package (e.g., `handler.go` ↔ `handler_test.go`, `service.go` ↔ `service_test.go`, `store.go` ↔ `store_test.go`).
   - Never bundle tests for multiple source files into a single monolithic `<package>_test.go`.
2. **100.0% Statement Coverage Mandate**:
   - Every package and function in `backend/` must maintain **100.0% statement coverage** under `go test -race -coverprofile=coverage.out ./...`.
   - Check uncovered blocks with `grep -v " [1-9][0-9]*$" coverage.out | grep -v "^mode:"` — result must be empty.
3. **No Lazy Testing**:
   - Never write mock-only tests for `store.go` to fake coverage. `store_test.go` must execute against a live PostgreSQL 16 instance and exercise real SQL failures (e.g., `ErrNoRows`, constraint checks, invalid UTF-8 parameters, cancelled contexts, and deferred constraint commit errors).
   - Every test must assert concrete output values, status codes, RFC 9457 error codes, or database state transitions.
4. **Static Analysis & Mutation Gates**:
   - `golangci-lint run ./...` must report `0 issues`.
   - Mutation testing with `gremlins unleash` must maintain `>= 90%` efficacy on domain packages.
5. **One Command**:
   - All gates above run via `scripts/verify.sh [backend|frontend] [--full]` (`--full` adds mutation testing). CI runs the same script.

