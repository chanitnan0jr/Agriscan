// Command agriscan is the single-binary entrypoint for AgriScan Pro.
package main

import (
	"cmp"
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"strconv"
	"strings"
	"syscall"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/agriscan-pro/agriscan/backend/internal/apidoc"
	"github.com/agriscan-pro/agriscan/backend/internal/audit"
	"github.com/agriscan-pro/agriscan/backend/internal/auth"
	"github.com/agriscan-pro/agriscan/backend/internal/dashboard"
	"github.com/agriscan-pro/agriscan/backend/internal/export"
	"github.com/agriscan-pro/agriscan/backend/internal/ingestion"
	"github.com/agriscan-pro/agriscan/backend/internal/platform"
	"github.com/agriscan-pro/agriscan/backend/internal/samples"
	"github.com/agriscan-pro/agriscan/backend/internal/users"
	"github.com/agriscan-pro/agriscan/backend/internal/weather"
)

type appHandlers struct {
	auth      *auth.Handler
	samples   *samples.Handler
	users     *users.Handler
	audit     *audit.Handler
	ingestion *ingestion.Handler
	export    *export.Handler
	dashboard *dashboard.Handler
	weather   *weather.Handler
}

var exitFunc = os.Exit

func main() {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	if err := run(ctx, os.Args[1:]); err != nil {
		fmt.Fprintf(os.Stderr, "agriscan: %v\n", err)
		exitFunc(1)
	}
}

func run(ctx context.Context, args []string) error {
	if len(args) == 0 {
		return errors.New("usage: agriscan <serve|healthcheck|snapshot|create-admin|import-legacy>")
	}
	switch args[0] {
	case "serve":
		return runServe(ctx)
	case "healthcheck":
		return runHealthcheck(ctx)
	case "snapshot":
		return runSnapshot(ctx, args[1:], os.Stdout)
	case "create-admin":
		return runCreateAdmin(ctx, args[1:], os.Stdout, os.Stderr)
	case "import-legacy":
		return runImportLegacy(ctx, args[1:], os.Stdout)
	default:
		return fmt.Errorf("unknown command %q (expected: serve, healthcheck, snapshot, create-admin, import-legacy)", args[0])
	}
}

func resolvePort(raw string) (int, error) {
	trimmed := cmp.Or(strings.TrimPrefix(strings.TrimSpace(raw), ":"), "8080")
	portNum, err := strconv.Atoi(trimmed)
	if err != nil || portNum < 1 || portNum > 65535 {
		return 0, fmt.Errorf("invalid PORT %q", trimmed)
	}
	return portNum, nil
}

// resolveBoundedInt parses an optional integer env value, returning def when raw is blank
// and an error naming the variable when it is not an integer within [lo, hi].
func resolveBoundedInt(name, raw string, def, lo, hi int) (int, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return def, nil
	}
	n, err := strconv.Atoi(trimmed)
	if err != nil || n < lo || n > hi {
		return 0, fmt.Errorf("invalid %s %q: must be an integer between %d and %d", name, trimmed, lo, hi)
	}
	return n, nil
}

func resolveWeatherWindow() (int, error) {
	return resolveBoundedInt("WEATHER_MAX_WINDOW_DAYS", os.Getenv("WEATHER_MAX_WINDOW_DAYS"), 30, 1, 366)
}

// resolveOriginSecret trims the secret, since HTTP drops the spaces at both ends of the header that it is compared with.
// Nothing but spaces is refused: read as empty it would switch the check off without a word.
func resolveOriginSecret() (string, error) {
	raw := os.Getenv("ORIGIN_VERIFY_SECRET")
	secret := strings.TrimSpace(raw)
	if secret == "" && raw != "" {
		return "", errors.New("invalid ORIGIN_VERIFY_SECRET: it holds only spaces")
	}
	return secret, nil
}

func runServe(ctx context.Context) error {
	dsn := strings.TrimSpace(os.Getenv("DATABASE_URL"))
	if dsn == "" {
		return errors.New("DATABASE_URL is required")
	}
	portNum, err := resolvePort(os.Getenv("PORT"))
	if err != nil {
		return err
	}
	weatherWindow, err := resolveWeatherWindow()
	if err != nil {
		return err
	}
	maxFilterValues, err := resolveBoundedInt("SAMPLES_MAX_FILTER_VALUES", os.Getenv("SAMPLES_MAX_FILTER_VALUES"), samples.DefaultMaxFilterValues, 1, 1000)
	if err != nil {
		return err
	}
	// 250 of the longest IDs (64 characters of 4 bytes) still fit in the 64 KiB body.
	maxDelete, err := resolveBoundedInt("SAMPLES_MAX_DELETE", os.Getenv("SAMPLES_MAX_DELETE"), samples.DefaultMaxDelete, 1, 250)
	if err != nil {
		return err
	}
	originSecret, err := resolveOriginSecret()
	if err != nil {
		return err
	}
	resetConfig, err := passwordResetFromEnv()
	if err != nil {
		return err
	}
	jwtSecret := strings.TrimSpace(os.Getenv("JWT_SECRET"))
	secureCookies := strings.EqualFold(strings.TrimSpace(os.Getenv("COOKIE_SECURE")), "true")

	signer, err := platform.NewHMACSigner(jwtSecret)
	if err != nil {
		return fmt.Errorf("init token signer: %w", err)
	}

	logger := slog.New(slog.NewJSONHandler(os.Stdout, nil))
	slog.SetDefault(logger)

	pool, err := openPool(ctx, dsn)
	if err != nil {
		return fmt.Errorf("connect db: %w", err)
	}
	defer pool.Close()

	backupRequester, stopBackup, err := backupFromEnv(logger)
	if err != nil {
		return err
	}
	defer stopBackup()

	imports := ingestion.NewService(ingestion.NewPGStore(pool), signer, ingestion.Config{Backup: backupRequester})
	defer startWorker(ctx, imports.RunJobs)() // deferred after stopBackup, so it ends before the last backup request

	accounts := auth.NewService(auth.NewPGStore(pool), auth.NewTokenManager(signer), auth.NewGoogleOAuth(auth.GoogleOAuthConfig{
		ClientID:     os.Getenv("GOOGLE_CLIENT_ID"),
		ClientSecret: os.Getenv("GOOGLE_CLIENT_SECRET"),
		RedirectURI:  os.Getenv("GOOGLE_REDIRECT_URI"),
	}), resetConfig)
	defer startWorker(ctx, accounts.RunPasswordResets)()

	handlers := appHandlers{
		auth:      auth.NewHandler(accounts, secureCookies),
		samples:   samples.NewHandler(samples.NewService(samples.NewPGStore(pool), samples.Config{MaxFilterValues: maxFilterValues, MaxDelete: maxDelete})),
		users:     users.NewHandler(users.NewService(users.NewPGStore(pool), users.Config{})),
		audit:     audit.NewHandler(audit.NewService(audit.NewPGStore(pool))),
		ingestion: ingestion.NewHandler(imports),
		export:    export.NewHandler(export.NewService(export.NewPGStore(pool), export.Config{MaxFilterValues: maxFilterValues})),
		dashboard: dashboard.NewHandler(dashboard.NewService(dashboard.NewPGStore(pool), maxFilterValues)),
		weather:   weather.NewHandler(weather.NewService(weather.NewPGStore(pool), weather.NewHTTPClient(os.Getenv("NASA_POWER_BASE_URL"), 0), weather.Config{MaxWindow: weatherWindow, MaxFilterValues: maxFilterValues})),
	}

	srv := &http.Server{
		Addr:              fmt.Sprintf(":%d", portNum),
		Handler:           newHandler(pool.Ping, originSecret, logger, handlers),
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       30 * time.Second,
		WriteTimeout:      60 * time.Second,
		IdleTimeout:       120 * time.Second,
		MaxHeaderBytes:    64 << 10,
	}

	errCh := make(chan error, 1)
	go func() {
		logger.Info("listening", "addr", srv.Addr)
		if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			errCh <- err
			return
		}
		errCh <- nil
	}()

	select {
	case err := <-errCh:
		return err
	case <-ctx.Done():
		shutdownCtx, cancel := context.WithTimeout(context.Background(), 25*time.Second)
		defer cancel()
		return errors.Join(srv.Shutdown(shutdownCtx), <-errCh)
	}
}

// startWorker runs work in the background. The returned stop ends its context and waits until it has returned.
func startWorker(ctx context.Context, work func(context.Context)) (stop func()) {
	ctx, cancel := context.WithCancel(ctx)
	done := make(chan struct{})
	go func() {
		defer close(done)
		work(ctx)
	}()
	return func() {
		cancel()
		<-done
	}
}

func newHandler(ping func(context.Context) error, originSecret string, logger *slog.Logger, handlers appHandlers) http.Handler {
	mux := newMux(ping, originSecret, logger, handlers)

	h := handlers.auth.Middleware(mux)
	h = platform.StrictURL(h)
	h = platform.OriginVerify(originSecret)(h)
	h = platform.Recover(logger)(h)
	h = platform.SecurityHeaders(h)
	h = platform.Logger(logger)(h)
	h = platform.RequestID(h)
	return h
}

// openPool opens the program pool. JIT stays off unless the DSN already sets jit: compiling a large plan can take longer than the query runs.
func openPool(ctx context.Context, dsn string) (*pgxpool.Pool, error) {
	cfg, err := pgxpool.ParseConfig(dsn)
	if err != nil {
		return nil, err
	}
	if cfg.ConnConfig.RuntimeParams["jit"] == "" {
		cfg.ConnConfig.RuntimeParams["jit"] = "off"
	}
	return pgxpool.NewWithConfig(ctx, cfg)
}

func runHealthcheck(ctx context.Context) error {
	portNum, err := resolvePort(os.Getenv("PORT"))
	if err != nil {
		return err
	}
	originSecret, err := resolveOriginSecret()
	if err != nil {
		return err
	}

	reqCtx, cancel := context.WithTimeout(ctx, 3*time.Second)
	defer cancel()

	// #nosec G704 -- loopback healthcheck against validated integer TCP port.
	req, _ := http.NewRequestWithContext(reqCtx, http.MethodGet, fmt.Sprintf("http://127.0.0.1:%d/health", portNum), nil)
	if originSecret != "" {
		req.Header.Set(platform.HeaderOriginVerify, originSecret)
	}
	// #nosec G704 -- loopback healthcheck request.
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		return err
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("status %d", resp.StatusCode)
	}
	return nil
}

// newMux registers every route. It is apart from the middleware so that tests can ask it which pattern serves a request.
func newMux(ping func(context.Context) error, originSecret string, logger *slog.Logger, handlers appHandlers) *http.ServeMux {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /health", func(w http.ResponseWriter, r *http.Request) {
		ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
		defer cancel()
		w.Header().Set("Cache-Control", "no-store")
		if err := ping(ctx); err != nil {
			logger.Warn("health ping failed", "error", err)
			platform.WriteProblem(w, r, http.StatusServiceUnavailable, "SERVICE_UNAVAILABLE", "database unavailable")
			return
		}
		platform.WriteJSON(w, http.StatusOK, map[string]string{"status": "ok"})
	})

	trustedHops := 0
	if originSecret != "" {
		trustedHops = 1
	}

	handlers.samples.Register(mux)
	handlers.users.Register(mux)
	handlers.audit.Register(mux)
	handlers.ingestion.Register(mux, platform.NewIPRateLimiter(2, 5, trustedHops))
	handlers.export.Register(mux, platform.NewIPRateLimiter(2, 5, trustedHops))
	handlers.dashboard.Register(mux, platform.NewIPRateLimiter(5, 10, trustedHops))
	handlers.weather.Register(mux, platform.NewIPRateLimiter(5, 10, trustedHops))
	handlers.auth.Register(mux, platform.NewIPRateLimiter(1, 5, trustedHops), platform.NewIPRateLimiter(10, 20, trustedHops))
	apidoc.Register(mux)
	return mux
}
