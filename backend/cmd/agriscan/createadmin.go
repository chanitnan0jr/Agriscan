package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"io"
	"os"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/agriscan-pro/agriscan/backend/internal/users"
)

const createAdminUsage = "usage: agriscan create-admin -email EMAIL -name NAME"

// runCreateAdmin implements `agriscan create-admin -email … -name …`, the only way to get the first
// administrator of a new deployment. The temporary password goes to stdout and nowhere else (not to the
// log, not to stderr); stderr carries the human message. It can be run again while no administrator has really
// taken over (see users.PGStore.CreateFirstAdmin), so a lost, expired or mistyped first run can be repaired.
func runCreateAdmin(ctx context.Context, args []string, stdout, stderr io.Writer) error {
	fs := flag.NewFlagSet("create-admin", flag.ContinueOnError)
	fs.SetOutput(io.Discard)
	email := fs.String("email", "", "email address of the administrator")
	name := fs.String("name", "", "display name of the administrator")
	if err := fs.Parse(args); err != nil || fs.NArg() > 0 || strings.TrimSpace(*email) == "" || strings.TrimSpace(*name) == "" {
		return errors.New(createAdminUsage)
	}
	dsn := strings.TrimSpace(os.Getenv("DATABASE_URL"))
	if dsn == "" {
		return errors.New("DATABASE_URL is required")
	}
	pool, err := pgxpool.New(ctx, dsn)
	if err != nil {
		return fmt.Errorf("connect db: %w", err)
	}
	defer pool.Close()

	issued, err := users.NewService(users.NewPGStore(pool), users.Config{}).CreateFirstAdmin(ctx, *email, *name)
	if errors.Is(err, users.ErrAdministratorExists) {
		return errors.New("an active administrator already exists; sign in as that administrator and create accounts from the Users page")
	}
	if err != nil {
		return fmt.Errorf("create administrator: %w", err)
	}
	if issued.Replaced {
		_, _ = fmt.Fprintln(stderr, "replaced the pending administrator of an earlier run; its temporary password no longer works")
	}
	_, _ = fmt.Fprintf(stderr, "created administrator %s; the temporary password below works until %s and must be replaced at first sign-in\n",
		issued.User.Email, issued.TemporaryPasswordExpiresAt.UTC().Format(time.RFC3339))
	_, _ = fmt.Fprintln(stdout, issued.TemporaryPassword)
	return nil
}
