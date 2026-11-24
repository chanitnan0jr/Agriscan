# Backend Go 1.26 Rules (`backend/AGENTS.md`)

กติกาบังคับสำหรับโค้ดทั้งหมดใน `backend/`:

1. **Clean 3-Layer Separation (`Handler → Service → Store`)**:
   - `handler.go`: HTTP transport เท่านั้น (`svc *Service` เป็น dependency เดียว) ห้ามมี business logic, SQL, password hashing หรือ token signing ใน handler
   - `service.go`: Business logic ล้วน ไม่ import `net/http`
   - `store.go`: `Store` interface + `PGStore` (`*pgxpool.Pool`, PostgreSQL 16)
2. **1:1 Test Files (`<file>.go` ↔ `<file>_test.go`)**:
   - ห้ามรวมเทสหลายไฟล์ไว้ใน `<pkg>_test.go` เดียว ทุกไฟล์ต้องมีคู่ `_test.go` ของตัวเอง
3. **100.0% Statement Coverage & No Lazy Testing**:
   - ทุกการแก้ไขใน `backend/` ต้องผ่านคำสั่งตรวจ 3 ขั้นตอนนี้ก่อนจบงานเสมอ:
     ```bash
     export PATH="$HOME/.bun/bin:$HOME/go/bin:$PATH"
     set -a && source ../.env && set +a
     go test -race -coverprofile=coverage.out ./...
     go tool cover -func=coverage.out
     golangci-lint run ./...
     ```
   - `total: (statements)` ต้องได้ **100.0%** และ `golangci-lint` ต้องได้ **0 issues**
   - `store_test.go` ต้องรันกับ PostgreSQL 16 จริง (`127.0.0.1:5436`) ห้ามใช้ mock DB เพื่อปั่น coverage
4. **Flexible & Extensible Design**:
   - **Accept Interfaces, Return Structs**: นิยาม interface ขนาดเล็กฝั่ง consumer (`Store`, external clients) และฉีด dependency ผ่าน constructor (`NewService`, `NewHandler`) เสมอ
   - **Single Source of Truth Catalogs**: เก็บ policy (`internal/rbac`), รายชื่อสารพิษ 41 ตัว + header aliases (`internal/samples`), และพิกัดจังหวัด/ภูมิภาคไว้ใน data table กลางจุดเดียว เพื่อให้เพิ่ม/แก้ไขได้โดยไม่ต้องแก้โค้ดหลายเลเยอร์
   - **Configurable Parameters**: ส่งค่า config (timeouts, rate limits, URLs, flags) ผ่าน struct/constructor ไม่ hardcode ตายตัวในฟังก์ชัน
5. **No Legacy Auth**:
   - ใช้ Argon2id เท่านั้น ห้ามใส่โค้ด Django `pbkdf2_sha256` legacy fallback
6. **Stdlib-First (`/ponytail`)**:
   - ใช้ stdlib ก่อนเสมอ ห้ามเพิ่ม dependency ใน `go.mod` โดยไม่จำเป็น และห้ามเขียน dead error branch ที่เกิดขึ้นไม่ได้จริง
7. **Flat Control Flow & Hot-Path Performance** ([Code Quality & Performance Rule](../.agents/rules/code-quality-and-performance.md)):
   - ใช้ guard clauses / early return คุมความลึก nesting ให้แบน (`<= 3`, ห้าม `>= 6`) และแตกฟังก์ชันยาวหลาย stage เป็น private helper ภายในไฟล์เจ้าของเดิมเพื่อรักษา `1:1` test pairing
   - ลด allocation บน hot path: ใช้ value-struct map keys แทน string concat + `strings.Cut`, เก็บ precomputed sort key นอก `slices.SortFunc`, ใช้ stack value struct แทน intermediate slice/map ว่าง, แคชการตรวจวันที่ (`time.Parse`) และสแกน attribute รอบเดียว, hoist static tables ขึ้น package scope และใช้ `switch` แทน `slices.Contains([]string{...}, x)`
   - หลังรีแฟกเตอร์ให้ตรวจซ้ำด้วย `gofmt -l .`, `go test -race -coverprofile=coverage.out ./...` (**100.0%**), `golangci-lint run ./...`, `govulncheck ./...` และ `gremlins unleash` (`>= 90%`)

