package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"io"
	"os"
	"strings"

	"github.com/agriscan-pro/agriscan/backend/internal/legacydata"
)

const importLegacyUsage = "usage: agriscan import-legacy [-write]"

// runImportLegacy copies samples, results and steps from LEGACY_DATABASE_URL into DATABASE_URL.
// Without -write it only prints a trial report. Neither DSN is printed, including inside an error.
func runImportLegacy(ctx context.Context, args []string, stdout io.Writer) error {
	fs := flag.NewFlagSet("import-legacy", flag.ContinueOnError)
	fs.SetOutput(io.Discard)
	write := fs.Bool("write", false, "write the destination; the default is a trial")
	if err := fs.Parse(args); err != nil || fs.NArg() > 0 {
		return errors.New(importLegacyUsage)
	}
	dst := strings.TrimSpace(os.Getenv("DATABASE_URL"))
	if dst == "" {
		return errors.New("DATABASE_URL is required")
	}
	src := strings.TrimSpace(os.Getenv("LEGACY_DATABASE_URL"))
	if src == "" {
		return errors.New("LEGACY_DATABASE_URL is required")
	}
	ours, err := openPool(ctx, dst)
	if err != nil {
		return hideDSN(fmt.Errorf("connect destination: %w", err), dst, src)
	}
	defer ours.Close()
	legacy, err := openPool(ctx, src)
	if err != nil {
		return hideDSN(fmt.Errorf("connect legacy copy: %w", err), dst, src)
	}
	defer legacy.Close()

	report, err := legacydata.NewService(legacydata.NewPGStore(legacy, ours)).Run(ctx, *write)
	if err != nil {
		return hideDSN(err, dst, src)
	}
	_, _ = io.WriteString(stdout, report)
	return nil
}

func hideDSN(err error, secrets ...string) error {
	if err == nil {
		return nil
	}
	msg := err.Error()
	redacted := msg
	for _, s := range secrets {
		if s != "" {
			redacted = strings.ReplaceAll(redacted, s, "[redacted]")
		}
	}
	if redacted == msg {
		return err
	}
	return errors.New(redacted)
}
