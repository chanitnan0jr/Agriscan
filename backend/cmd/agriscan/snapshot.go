package main

import (
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"os"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/agriscan-pro/agriscan/backend/internal/dashboard"
	"github.com/agriscan-pro/agriscan/backend/internal/rbac"
	"github.com/agriscan-pro/agriscan/backend/internal/samples"
	"github.com/agriscan-pro/agriscan/backend/internal/snapshot"
	"github.com/agriscan-pro/agriscan/backend/internal/weather"
)

const snapshotUsage = "usage: agriscan snapshot publish (--stdout | --out-dir DIR) [--prefix P] [--ttl D] [--weather=false]"

// snapshotOptions is the resolved configuration of `agriscan snapshot publish`.
type snapshotOptions struct {
	stdout  bool
	outDir  string
	prefix  string
	ttl     time.Duration
	weather bool
}

// weatherAdapter exposes the weather service to the snapshot package as a province-scoped lookup.
type weatherAdapter struct{ svc *weather.Service }

func (a weatherAdapter) ProvinceWeather(ctx context.Context, province string, through time.Time) (json.RawMessage, error) {
	resp, err := a.svc.GetWeather(ctx, samples.QueryFilter{
		Scope:    rbac.ScopeFilter{Scope: rbac.ScopeLabAllSamples},
		Province: []string{province},
		To:       &through,
	})
	if err != nil {
		return nil, err
	}
	raw, _ := json.Marshal(resp)
	return raw, nil
}

// runSnapshot implements `agriscan snapshot publish (--stdout | --out-dir DIR)`.
// --stdout writes only the versions/<id>.json payload (infra/aws/publish-snapshot uploads it and writes the manifest);
// --out-dir writes versions/<id>.json then manifest.json locally for a dry run.
func runSnapshot(ctx context.Context, args []string, stdout io.Writer) error {
	if len(args) == 0 {
		return errors.New(snapshotUsage)
	}
	// #nosec G602 -- len(args) is checked above.
	if args[0] != "publish" {
		return errors.New(snapshotUsage)
	}
	// #nosec G602 -- len(args) is checked above.
	opts, err := parseSnapshotOptions(args[1:])
	if err != nil {
		return err
	}
	weatherWindow, err := resolveWeatherWindow()
	if err != nil {
		return err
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

	var publisher snapshot.Publisher = snapshot.NewStreamPublisher(stdout)
	if !opts.stdout {
		publisher = snapshot.NewDirPublisher(opts.outDir)
	}
	var weatherSource snapshot.WeatherSource
	if opts.weather {
		weatherSource = weatherAdapter{svc: weather.NewService(weather.NewPGStore(pool), weather.NewHTTPClient(os.Getenv("NASA_POWER_BASE_URL"), 0), weather.Config{MaxWindow: weatherWindow})}
	}
	svc := snapshot.NewService(dashboard.NewPGStore(pool), weatherSource, publisher, snapshot.Config{TTL: opts.ttl, Prefix: opts.prefix})
	rel, err := svc.Publish(ctx)
	if err != nil {
		return err
	}
	if !opts.stdout {
		_, _ = fmt.Fprintf(stdout, "published %s to %s\n", rel.ID, opts.outDir)
	}
	return nil
}

// parseSnapshotOptions reads flags, falling back to SNAPSHOT_PREFIX and SNAPSHOT_TTL.
func parseSnapshotOptions(args []string) (snapshotOptions, error) {
	ttlDefault := time.Duration(0)
	if raw := strings.TrimSpace(os.Getenv("SNAPSHOT_TTL")); raw != "" {
		d, err := time.ParseDuration(raw)
		if err != nil || d <= 0 {
			return snapshotOptions{}, fmt.Errorf("invalid SNAPSHOT_TTL %q: must be a positive duration", raw)
		}
		ttlDefault = d
	}
	var opts snapshotOptions
	fs := flag.NewFlagSet("snapshot publish", flag.ContinueOnError)
	fs.SetOutput(io.Discard)
	fs.BoolVar(&opts.stdout, "stdout", false, "write the version payload to stdout")
	fs.StringVar(&opts.outDir, "out-dir", "", "write versions/<id>.json and manifest.json under this directory")
	fs.StringVar(&opts.prefix, "prefix", strings.Trim(os.Getenv("SNAPSHOT_PREFIX"), "/ "), "path prefix of the published files")
	fs.DurationVar(&opts.ttl, "ttl", ttlDefault, "snapshot lifetime written to expires_at")
	fs.BoolVar(&opts.weather, "weather", true, "include public weather for the largest published province")
	if err := fs.Parse(args); err != nil {
		return snapshotOptions{}, err
	}
	if fs.NArg() > 0 || opts.stdout == (opts.outDir != "") {
		return snapshotOptions{}, errors.New("exactly one of --stdout or --out-dir is required")
	}
	if opts.ttl < 0 {
		return snapshotOptions{}, errors.New("--ttl must not be negative")
	}
	opts.prefix = cmp.Or(opts.prefix, snapshot.DefaultPrefix)
	return opts, nil
}
