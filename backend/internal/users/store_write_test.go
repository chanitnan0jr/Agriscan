package users

import (
	"context"
	"errors"
	"fmt"
	"os"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/agriscan-pro/agriscan/backend/internal/rbac"
)

func ptr[T any](v T) *T { return &v }

// input is a create command with a fake hash that expires in an hour.
func input(email string, role rbac.Role, actor *int64) CreateInput {
	return CreateInput{Email: email, Name: "Person", Role: role, PasswordHash: "hash-" + email, ExpiresAt: time.Now().Add(time.Hour).Truncate(time.Microsecond), ActorID: actor}
}

// audit returns "actor action metadata" of the newest audit row about a user.
func (db testDB) audit(t *testing.T, id int64) (actor *int64, action string, meta map[string]any) {
	t.Helper()
	q := `SELECT actor_id, action, metadata FROM audit_logs WHERE resource_type = 'user' AND resource_id = $1::text ORDER BY id DESC LIMIT 1`
	if err := db.QueryRow(t.Context(), q, fmt.Sprint(id)).Scan(&actor, &action, &meta); err != nil {
		t.Fatalf("audit of %d: %v", id, err)
	}
	return actor, action, meta
}

type account struct {
	hash    *string
	expires *time.Time
	version int
}

func (db testDB) account(t *testing.T, id int64) (a account) {
	t.Helper()
	q := `SELECT password_hash, temporary_password_expires_at, token_version FROM users WHERE id = $1`
	if err := db.QueryRow(t.Context(), q, id).Scan(&a.hash, &a.expires, &a.version); err != nil {
		t.Fatalf("account %d: %v", id, err)
	}
	return a
}

func TestPGStoreWrites(t *testing.T) {
	db := newTestDB(t)
	ctx := t.Context()
	store := NewPGStore(db.Pool)
	boss := db.seed(t, "boss@lab.th", "Boss", rbac.RoleAdministrator)

	in := input("ann@lab.th", rbac.RoleResearcher, &boss)
	ann, err := store.Create(ctx, in)
	if err != nil || ann.Email != "ann@lab.th" || !ann.MustChangePassword || !ann.IsActive || !ann.Deletable {
		t.Fatalf("create = %+v err=%v", ann, err)
	}
	if a := db.account(t, ann.ID); *a.hash != in.PasswordHash || !a.expires.Equal(in.ExpiresAt) || a.version != 1 {
		t.Fatalf("stored = %+v", a)
	}
	actor, action, meta := db.audit(t, ann.ID)
	if *actor != boss || action != "user.create" || meta["email"] != "ann@lab.th" || meta["role"] != "researcher" || meta["source"] != "api" || len(meta) != 4 {
		t.Fatalf("audit = %v %s %v", actor, action, meta)
	}
	if _, err := store.Create(ctx, input("ANN@lab.th", rbac.RoleResearcher, &boss)); !errors.Is(err, ErrDuplicateEmail) {
		t.Fatalf("duplicate = %v", err)
	}
	if _, err := store.Create(ctx, input("g@lab.th", "guest", &boss)); err == nil || !strings.Contains(err.Error(), "insert user") {
		t.Fatalf("invalid role = %v", err)
	}

	link := func() {
		db.exec(t, `INSERT INTO user_auth_providers (user_id, provider, provider_user_id) VALUES ($1, 'google', 'sub-ann') ON CONFLICT DO NOTHING`, ann.ID)
	}
	update := func(in UpdateInput) User {
		t.Helper()
		in.ActorID, in.ExpectedUpdatedAt = boss, ann.UpdatedAt
		got, err := store.Update(ctx, ann.ID, in)
		if err != nil {
			t.Fatalf("update %+v: %v", in, err)
		}
		ann = got
		return got
	}

	t.Run("a new name keeps sessions and the Google link", func(t *testing.T) {
		link()
		if got := update(UpdateInput{Name: ptr("Ann B")}); got.Name != "Ann B" || !got.GoogleLinked {
			t.Fatalf("got %+v", got)
		}
		_, action, meta := db.audit(t, ann.ID)
		if name := meta["name"].(map[string]any); action != "user.update" || name["from"] != "Person" || name["to"] != "Ann B" || len(meta) != 1 || db.account(t, ann.ID).version != 1 {
			t.Fatalf("audit %s %v", action, meta)
		}
	})

	t.Run("a change of letter case keeps the Google link", func(t *testing.T) {
		if got := update(UpdateInput{Email: ptr("Ann@Lab.th")}); got.Email != "Ann@Lab.th" || !got.GoogleLinked {
			t.Fatalf("got %+v", got)
		}
		if _, _, meta := db.audit(t, ann.ID); meta["google_unlinked"] != nil || meta["email"] == nil {
			t.Fatalf("audit %v", meta)
		}
	})

	t.Run("a different address removes the Google link and ends sessions", func(t *testing.T) {
		before := db.account(t, ann.ID).version
		if got := update(UpdateInput{Email: ptr("ann.new@lab.th")}); got.GoogleLinked {
			t.Fatalf("got %+v", got)
		}
		if _, _, meta := db.audit(t, ann.ID); meta["google_unlinked"] != true || db.account(t, ann.ID).version != before+1 {
			t.Fatalf("audit %v", meta)
		}
		update(UpdateInput{Email: ptr("ann@lab.th")})
		if _, _, meta := db.audit(t, ann.ID); meta["google_unlinked"] != nil {
			t.Fatalf("nothing was linked: %v", meta)
		}
	})

	t.Run("role and active state end sessions", func(t *testing.T) {
		before := db.account(t, ann.ID).version
		update(UpdateInput{Role: ptr(rbac.RoleAdministrator)})
		update(UpdateInput{IsActive: ptr(false)})
		_, _, meta := db.audit(t, ann.ID)
		if active := meta["is_active"].(map[string]any); ann.IsActive || ann.Role != rbac.RoleAdministrator || db.account(t, ann.ID).version != before+2 || active["from"] != true || active["to"] != false {
			t.Fatalf("got %+v %v", ann, meta)
		}
		update(UpdateInput{Role: ptr(rbac.RoleResearcher), IsActive: ptr(true)})
	})

	t.Run("an update that changes nothing writes nothing", func(t *testing.T) {
		rows := db.num(t, `SELECT COUNT(*) FROM audit_logs`)
		before := ann.UpdatedAt
		update(UpdateInput{Name: ptr(ann.Name), Email: ptr(ann.Email), Role: ptr(ann.Role), IsActive: ptr(ann.IsActive)})
		if !ann.UpdatedAt.Equal(before) || db.num(t, `SELECT COUNT(*) FROM audit_logs`) != rows {
			t.Fatal("a no-op update wrote")
		}
	})

	t.Run("update rules", func(t *testing.T) {
		bossRow, _ := store.Get(ctx, boss)
		self := func(in UpdateInput) error {
			in.ActorID, in.ExpectedUpdatedAt = boss, bossRow.UpdatedAt
			_, err := store.Update(ctx, boss, in)
			return err
		}
		for name, in := range map[string]UpdateInput{
			"role": {Role: ptr(rbac.RoleResearcher)}, "email": {Email: ptr("other@lab.th")}, "active": {IsActive: ptr(false)},
		} {
			if err := self(in); !errors.Is(err, ErrSelfChange) {
				t.Errorf("own %s = %v", name, err)
			}
		}
		for _, role := range []rbac.Role{"head_researcher", "research_assistant", "user"} {
			if err := self(UpdateInput{Role: &role}); !errors.Is(err, ErrSelfChange) {
				t.Errorf("last administrator demoting to %s = %v", role, err)
			}
		}
		if err := self(UpdateInput{Name: ptr("The Boss")}); err != nil {
			t.Errorf("own name = %v", err)
		}
		// Nobody but an active administrator writes, so the only one cannot be demoted by someone else.
		bossRow, _ = store.Get(ctx, boss)
		if _, err := store.Update(ctx, boss, UpdateInput{ActorID: ann.ID, ExpectedUpdatedAt: bossRow.UpdatedAt, IsActive: ptr(false)}); !errors.Is(err, ErrActorRevoked) {
			t.Errorf("researcher as actor = %v", err)
		}
		if _, err := store.Create(ctx, input("no@lab.th", rbac.RoleResearcher, &ann.ID)); !errors.Is(err, ErrActorRevoked) {
			t.Errorf("create by a researcher = %v", err)
		}
		if _, err := store.Create(ctx, input("no@lab.th", rbac.RoleResearcher, nil)); !errors.Is(err, ErrActorRevoked) {
			t.Errorf("create without an actor = %v", err)
		}
		if _, err := store.ResetPassword(ctx, boss, ResetInput{ActorID: ann.ID}); !errors.Is(err, ErrActorRevoked) {
			t.Errorf("reset by a researcher = %v", err)
		}
		if _, err := store.Update(ctx, ann.ID, UpdateInput{ActorID: boss, ExpectedUpdatedAt: ann.UpdatedAt.Add(-time.Second), Name: ptr("x")}); !errors.Is(err, ErrVersionConflict) {
			t.Errorf("stale = %v", err)
		}
		if _, err := store.Update(ctx, 999999, UpdateInput{ActorID: boss}); !errors.Is(err, ErrNotFound) {
			t.Errorf("unknown = %v", err)
		}
		if _, err := store.Update(ctx, ann.ID, UpdateInput{ActorID: boss, ExpectedUpdatedAt: ann.UpdatedAt, Email: ptr("BOSS@lab.th")}); !errors.Is(err, ErrDuplicateEmail) {
			t.Errorf("duplicate email = %v", err)
		}
	})

	t.Run("reset", func(t *testing.T) {
		before := db.account(t, ann.ID).version
		expires := time.Now().Add(time.Hour).Truncate(time.Microsecond)
		got, err := store.ResetPassword(ctx, ann.ID, ResetInput{ActorID: boss, PasswordHash: "reset-hash", ExpiresAt: expires})
		a := db.account(t, ann.ID)
		if err != nil || !got.MustChangePassword || *a.hash != "reset-hash" || !a.expires.Equal(expires) || a.version != before+1 {
			t.Fatalf("reset = %+v %+v err=%v", got, a, err)
		}
		actor, action, meta := db.audit(t, ann.ID)
		if *actor != boss || action != "user.reset_password" || meta["expires_at"] == nil || len(meta) != 1 {
			t.Fatalf("audit %s %v", action, meta)
		}
		if _, err := store.ResetPassword(ctx, boss, ResetInput{ActorID: boss}); !errors.Is(err, ErrSelfChange) {
			t.Errorf("own reset = %v", err)
		}
		if _, err := store.ResetPassword(ctx, 999999, ResetInput{ActorID: boss}); !errors.Is(err, ErrNotFound) {
			t.Errorf("unknown reset = %v", err)
		}
	})

	t.Run("delete", func(t *testing.T) {
		typo, err := store.Create(ctx, input("typo@lab.th", rbac.RoleResearcher, &boss))
		if err != nil {
			t.Fatalf("create: %v", err)
		}
		if err := store.Delete(ctx, typo.ID, boss); err != nil {
			t.Fatalf("delete: %v", err)
		}
		actor, action, meta := db.audit(t, typo.ID)
		if *actor != boss || action != "user.delete" || meta["email"] != "typo@lab.th" || meta["name"] != "Person" || meta["role"] != "researcher" || len(meta) != 3 {
			t.Fatalf("audit %s %v", action, meta)
		}
		if _, err := store.Get(ctx, typo.ID); !errors.Is(err, ErrNotFound) {
			t.Fatalf("still there: %v", err)
		}
		if err := store.Delete(ctx, typo.ID, boss); !errors.Is(err, ErrNotFound) {
			t.Errorf("deleted twice = %v", err)
		}
		if err := store.Delete(ctx, boss, boss); !errors.Is(err, ErrSelfChange) {
			t.Errorf("own delete = %v", err)
		}
		if err := store.Delete(ctx, boss, ann.ID); !errors.Is(err, ErrActorRevoked) {
			t.Errorf("delete by a researcher = %v", err)
		}
		link()
		if err := store.Delete(ctx, ann.ID, boss); !errors.Is(err, ErrUserHasActivity) {
			t.Errorf("used account = %v", err)
		}
	})
}

// race runs holdSQL in a transaction, waits until every writer waits on a lock, so that they really
// overlap, then commits it and returns what each writer got.
func (db testDB) race(t *testing.T, holdSQL string, writers ...func(*PGStore) error) []error {
	t.Helper()
	ctx := t.Context()
	app := fmt.Sprintf("it-users-race-%d", time.Now().UnixNano())
	pool, err := pgxpool.New(ctx, db.dsn+"&application_name="+app)
	if err != nil {
		t.Fatalf("race pool: %v", err)
	}
	defer pool.Close()
	hold, err := db.Begin(ctx)
	if err != nil {
		t.Fatalf("hold: %v", err)
	}
	defer func() { _ = hold.Rollback(context.Background()) }()
	if _, err := hold.Exec(ctx, holdSQL); err != nil {
		t.Fatalf("hold: %v", err)
	}
	errs := make([]error, len(writers))
	var wg sync.WaitGroup
	for i, write := range writers {
		wg.Go(func() { errs[i] = write(NewPGStore(pool)) })
	}
	deadline := time.Now().Add(10 * time.Second)
	for waiting := 0; waiting < len(writers); time.Sleep(5 * time.Millisecond) {
		if time.Now().After(deadline) {
			t.Fatalf("only %d of %d writers reached a lock", waiting, len(writers))
		}
		waiting = int(db.num(t, `SELECT COUNT(*) FROM pg_stat_activity WHERE application_name = $1 AND wait_event_type = 'Lock'`, app))
	}
	if err := hold.Commit(ctx); err != nil {
		t.Fatalf("release: %v", err)
	}
	wg.Wait()
	return errs
}

func TestPGStoreAdministratorsDemotingEachOther(t *testing.T) {
	db := newTestDB(t)
	a := db.seed(t, "a@lab.th", "A", rbac.RoleAdministrator)
	b := db.seed(t, "b@lab.th", "B", rbac.RoleAdministrator)
	store := NewPGStore(db.Pool)
	demote := func(actor, target int64) func(*PGStore) error {
		u, err := store.Get(t.Context(), target)
		if err != nil {
			t.Fatalf("get: %v", err)
		}
		return func(s *PGStore) error {
			_, err := s.Update(t.Context(), target, UpdateInput{ActorID: actor, ExpectedUpdatedAt: u.UpdatedAt, Role: ptr(rbac.RoleResearcher)})
			return err
		}
	}
	errs := db.race(t, `SELECT 1 FROM users FOR UPDATE`, demote(a, b), demote(b, a))

	if n := db.num(t, `SELECT COUNT(*) FROM users WHERE role = 'administrator' AND is_active`); n != 1 {
		t.Fatalf("active administrators = %d (errors %v), want 1", n, errs)
	}
	won, lost := errs[0], errs[1]
	if won != nil {
		won, lost = lost, won
	}
	if won != nil || !errors.Is(lost, ErrActorRevoked) {
		t.Fatalf("errors = %v, want one success and one ErrActorRevoked", errs)
	}
}

// A write that waited behind the actor's own demotion must not go through.
func TestPGStoreActorDemotedWhileWaiting(t *testing.T) {
	db := newTestDB(t)
	ctx := t.Context()
	actor := db.seed(t, "a@lab.th", "A", rbac.RoleAdministrator)
	db.seed(t, "b@lab.th", "B", rbac.RoleAdministrator)
	target := db.seed(t, "t@lab.th", "T", rbac.RoleResearcher)
	before, err := NewPGStore(db.Pool).Get(ctx, target)
	if err != nil {
		t.Fatalf("get: %v", err)
	}
	errs := db.race(t, fmt.Sprintf(`UPDATE users SET role = 'researcher' WHERE id = %d`, actor),
		func(s *PGStore) error {
			_, err := s.Create(ctx, input("new@lab.th", rbac.RoleAdministrator, &actor))
			return err
		},
		func(s *PGStore) error {
			_, err := s.Update(ctx, target, UpdateInput{ActorID: actor, ExpectedUpdatedAt: before.UpdatedAt, Name: ptr("x")})
			return err
		},
		func(s *PGStore) error {
			_, err := s.ResetPassword(ctx, target, ResetInput{ActorID: actor, PasswordHash: "h", ExpiresAt: time.Now()})
			return err
		},
		func(s *PGStore) error { return s.Delete(ctx, target, actor) },
	)
	for i, err := range errs {
		if !errors.Is(err, ErrActorRevoked) {
			t.Errorf("write %d = %v, want ErrActorRevoked", i, err)
		}
	}
	after, err := NewPGStore(db.Pool).Get(ctx, target)
	if err != nil || after != before || db.num(t, `SELECT COUNT(*) FROM users`) != 3 || db.num(t, `SELECT COUNT(*) FROM audit_logs`) != 0 {
		t.Fatalf("a revoked actor wrote: %+v err=%v", after, err)
	}
}

// The locks of a users write must not hold up data that an administrator records.
func TestPGStoreLocksDoNotBlockSampleInserts(t *testing.T) {
	db := newTestDB(t)
	ctx := t.Context()
	admin := db.seed(t, "a@lab.th", "A", rbac.RoleAdministrator)
	target := db.seed(t, "t@lab.th", "T", rbac.RoleResearcher)
	tx, err := db.Begin(ctx)
	if err != nil {
		t.Fatalf("begin: %v", err)
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	if _, err := lockUser(ctx, tx, target, admin); err != nil {
		t.Fatalf("lock: %v", err)
	}
	impatient, err := pgxpool.New(ctx, db.dsn+"&lock_timeout=2s")
	if err != nil {
		t.Fatalf("pool: %v", err)
	}
	defer impatient.Close()
	q := `INSERT INTO samples (sample_id, sub_type, region, province, recorded_by_id) VALUES ('S1', 'Rice', 'C', 'P', $1)`
	if _, err := impatient.Exec(ctx, q, admin); err != nil {
		t.Fatalf("sample insert waited behind the users write: %v", err)
	}
}

// A delete that runs into the target's uncommitted first sample waits for it and then refuses.
func TestPGStoreDeleteDoesNotRaceFirstSample(t *testing.T) {
	db := newTestDB(t)
	admin := db.seed(t, "a@lab.th", "A", rbac.RoleAdministrator)
	target := db.seed(t, "t@lab.th", "T", rbac.RoleResearcher)
	errs := db.race(t,
		fmt.Sprintf(`INSERT INTO samples (sample_id, sub_type, region, province, recorded_by_id) VALUES ('S1', 'Rice', 'C', 'P', %d)`, target),
		func(s *PGStore) error { return s.Delete(t.Context(), target, admin) },
	)
	if !errors.Is(errs[0], ErrUserHasActivity) || db.num(t, `SELECT COUNT(*) FROM samples WHERE recorded_by_id = $1`, target) != 1 {
		t.Fatalf("delete = %v, want ErrUserHasActivity and the sample intact", errs[0])
	}
}

func TestPGStoreFailuresRollBack(t *testing.T) {
	db := newTestDB(t)
	ctx := t.Context()
	store := NewPGStore(db.Pool)
	boss := db.seed(t, "boss@lab.th", "Boss", rbac.RoleAdministrator)
	ann := db.seed(t, "ann@lab.th", "Ann", rbac.RoleResearcher)
	db.exec(t, `INSERT INTO user_auth_providers (user_id, provider, provider_user_id) VALUES ($1, 'google', 'sub-ann')`, ann)
	spare := db.seed(t, "spare@lab.th", "Spare", rbac.RoleResearcher)
	db.exec(t, `CREATE FUNCTION fail_fn() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'simulated failure'; END $$`)
	db.exec(t, `CREATE FUNCTION vanish_fn() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN DELETE FROM users WHERE id::text = NEW.resource_id; RETURN NULL; END $$`)

	writes := map[string]func(*PGStore) error{
		"create": func(s *PGStore) error {
			_, err := s.Create(ctx, input("new@lab.th", rbac.RoleResearcher, &boss))
			return err
		},
		"update": func(s *PGStore) error {
			u, err := store.Get(ctx, ann)
			if err != nil {
				return err
			}
			_, err = s.Update(ctx, ann, UpdateInput{ActorID: boss, ExpectedUpdatedAt: u.UpdatedAt, Email: ptr("changed@lab.th")})
			return err
		},
		"reset": func(s *PGStore) error {
			_, err := s.ResetPassword(ctx, ann, ResetInput{ActorID: boss, PasswordHash: "h", ExpiresAt: time.Now()})
			return err
		},
		"delete": func(s *PGStore) error { return s.Delete(ctx, spare, boss) },
	}
	snapshot := func() string {
		var out string
		q := `SELECT (SELECT string_agg(u::text, '' ORDER BY id) FROM users u) || (SELECT count(*) FROM audit_logs) || (SELECT count(*) FROM user_auth_providers)`
		if err := db.QueryRow(ctx, q).Scan(&out); err != nil {
			t.Fatalf("snapshot: %v", err)
		}
		return out
	}
	const (
		onAudit  = `CREATE TRIGGER broken BEFORE INSERT ON audit_logs FOR EACH ROW EXECUTE FUNCTION fail_fn()`
		onCommit = `CREATE CONSTRAINT TRIGGER broken AFTER INSERT ON audit_logs DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION fail_fn()`
		onReload = `CREATE TRIGGER broken AFTER INSERT ON audit_logs FOR EACH ROW EXECUTE FUNCTION vanish_fn()`
	)
	for _, tc := range []struct{ write, table, trigger, want string }{
		{"create", "audit_logs", onAudit, "insert audit log"},
		{"create", "audit_logs", onCommit, "commit create user tx"},
		{"create", "audit_logs", onReload, "reload create user"},
		{"update", "users", `CREATE TRIGGER broken BEFORE UPDATE ON users FOR EACH ROW EXECUTE FUNCTION fail_fn()`, "update user"},
		{"update", "user_auth_providers", `CREATE TRIGGER broken BEFORE DELETE ON user_auth_providers FOR EACH ROW EXECUTE FUNCTION fail_fn()`, "unlink google"},
		{"update", "audit_logs", onAudit, "insert audit log"},
		{"reset", "users", `CREATE TRIGGER broken BEFORE UPDATE ON users FOR EACH ROW EXECUTE FUNCTION fail_fn()`, "reset password"},
		{"reset", "audit_logs", onAudit, "insert audit log"},
		{"delete", "users", `CREATE TRIGGER broken BEFORE DELETE ON users FOR EACH ROW EXECUTE FUNCTION fail_fn()`, "delete user"},
		{"delete", "audit_logs", onAudit, "insert audit log"},
		{"delete", "audit_logs", onCommit, "commit delete user tx"},
	} {
		before := snapshot()
		db.exec(t, tc.trigger)
		err := writes[tc.write](store)
		db.exec(t, `DROP TRIGGER broken ON `+tc.table)
		if err == nil || !strings.Contains(err.Error(), tc.want) {
			t.Errorf("%s: err = %v, want %q", tc.write, err, tc.want)
		}
		if after := snapshot(); after != before {
			t.Errorf("%s (%s) was not rolled back:\n%s\n%s", tc.write, tc.want, before, after)
		}
	}

	closed := closedStore(t, db.dsn)
	for name, want := range map[string]string{"create": "begin create user tx", "reset": "begin reset password tx", "delete": "begin delete user tx"} {
		if err := writes[name](closed); err == nil || !strings.Contains(err.Error(), want) {
			t.Errorf("%s on a closed pool = %v", name, err)
		}
	}

	// A lock that cannot be had within lock_timeout fails the write.
	impatient, err := pgxpool.New(ctx, db.dsn+"&lock_timeout=100ms")
	if err != nil {
		t.Fatalf("pool: %v", err)
	}
	defer impatient.Close()
	hold, err := db.Begin(ctx)
	if err != nil {
		t.Fatalf("hold: %v", err)
	}
	defer func() { _ = hold.Rollback(context.Background()) }()
	if _, err := hold.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended($1::text, 0))`, firstAdminLockKey); err != nil {
		t.Fatalf("advisory: %v", err)
	}
	if _, err := hold.Exec(ctx, `SELECT 1 FROM users FOR UPDATE`); err != nil {
		t.Fatalf("rows: %v", err)
	}
	if err := writes["delete"](NewPGStore(impatient)); err == nil || !strings.Contains(err.Error(), "lock users") {
		t.Errorf("locked rows = %v", err)
	}
	if _, _, err := NewPGStore(impatient).CreateFirstAdmin(ctx, input("x@lab.th", rbac.RoleAdministrator, nil)); err == nil || !strings.Contains(err.Error(), "lock first administrator") {
		t.Errorf("locked advisory = %v", err)
	}
	if err := hold.Rollback(ctx); err != nil {
		t.Fatalf("release: %v", err)
	}
	// A reference in flight holds the target's key: the delete cannot take FOR UPDATE.
	keyed, err := db.Begin(ctx)
	if err != nil {
		t.Fatalf("keyed: %v", err)
	}
	defer func() { _ = keyed.Rollback(context.Background()) }()
	if _, err := keyed.Exec(ctx, `SELECT 1 FROM users WHERE id = $1 FOR KEY SHARE`, spare); err != nil {
		t.Fatalf("key share: %v", err)
	}
	if err := writes["delete"](NewPGStore(impatient)); err == nil || !strings.Contains(err.Error(), "lock delete target") {
		t.Errorf("referenced target = %v", err)
	}
}

func TestStoredRolesMigration(t *testing.T) {
	db := newTestDB(t)
	ctx := t.Context()
	raw, err := os.ReadFile("../../db/migrations/00009_legacy_roles.sql")
	if err != nil {
		t.Fatal(err)
	}
	up, down, ok := strings.Cut(string(raw), "-- +goose Down")
	if !ok {
		t.Fatal("migration has no Down section")
	}
	run := func(sql string) {
		t.Helper()
		if _, err := db.Exec(ctx, sql); err != nil {
			t.Fatal(err)
		}
	}
	assertCheck := func(err error) {
		t.Helper()
		check, ok := errors.AsType[*pgconn.PgError](err)
		if !ok || check.Code != "23514" || check.ConstraintName != "users_role_check" {
			t.Fatalf("expected users_role_check violation, got %v", err)
		}
	}
	assertRole := func(email, want string) {
		t.Helper()
		var got string
		err := db.QueryRow(ctx, `SELECT role FROM users WHERE email = $1`, email).Scan(&got)
		if err != nil || got != want {
			t.Fatalf("role of %s = %q, %v, want %q", email, got, err, want)
		}
	}

	run(down)
	run(`INSERT INTO users (email, name, role) VALUES ('old-admin@lab.th', 'Admin', 'administrator'), ('old-researcher@lab.th', 'Researcher', 'researcher')`)
	run(up)
	run(`INSERT INTO users (email, name) VALUES ('default@lab.th', 'Default')`)
	for _, role := range []string{"head_researcher", "research_assistant", "user"} {
		db.seed(t, role+"@lab.th", role, rbac.Role(role))
	}
	_, err = db.Exec(ctx, `INSERT INTO users (email, name, role) VALUES ('guest@lab.th', 'Guest', 'guest')`)
	assertCheck(err)
	_, err = db.Exec(ctx, down)
	assertCheck(err)
	for email, role := range map[string]string{
		"old-admin@lab.th": "administrator", "old-researcher@lab.th": "researcher", "default@lab.th": "researcher",
		"head_researcher@lab.th": "head_researcher", "research_assistant@lab.th": "research_assistant", "user@lab.th": "user",
	} {
		assertRole(email, role)
	}
	db.seed(t, "after-failure@lab.th", "Still valid", "user")
	_, err = db.Exec(ctx, `INSERT INTO users (email, name, role) VALUES ('guest@lab.th', 'Guest', 'guest')`)
	assertCheck(err)
	run(`DELETE FROM users WHERE role IN ('head_researcher', 'research_assistant', 'user')`)
	run(down)
	_, err = db.Exec(ctx, `INSERT INTO users (email, name, role) VALUES ('user@lab.th', 'User', 'user')`)
	assertCheck(err)
	run(`INSERT INTO users (email, name) VALUES ('down-default@lab.th', 'Default')`)
	assertRole("down-default@lab.th", "researcher")
	assertRole("old-admin@lab.th", "administrator")
	assertRole("old-researcher@lab.th", "researcher")
}
