package backup

import (
	"errors"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"testing/synctest"
	"time"
)

func newTestDebouncer(cfg Config) (*Debouncer, *atomic.Int32, *sync.Mutex, *[]error) {
	var calls atomic.Int32
	var mu sync.Mutex
	var errs []error
	d := NewDebouncer(cfg, func() error { calls.Add(1); return nil }, func(err error) {
		mu.Lock()
		errs = append(errs, err)
		mu.Unlock()
	})
	return d, &calls, &mu, &errs
}

func TestDefaults(t *testing.T) {
	d := NewDebouncer(Config{Delay: -1}, nil, nil)
	if d.delay != 5*time.Minute || d.maxWait != 15*time.Minute {
		t.Fatalf("delay=%v maxWait=%v", d.delay, d.maxWait)
	}
	custom := NewDebouncer(Config{Delay: time.Second, MaxWait: time.Minute}, nil, nil)
	if custom.delay != time.Second || custom.maxWait != time.Minute {
		t.Fatalf("custom delay=%v maxWait=%v", custom.delay, custom.maxWait)
	}
}

func TestFiresAfterQuietPeriod(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		d, calls, _, _ := newTestDebouncer(Config{})
		defer d.Close()
		d.Request()
		time.Sleep(5*time.Minute - time.Second)
		synctest.Wait()
		if got := calls.Load(); got != 0 {
			t.Fatalf("fired early: %d", got)
		}
		time.Sleep(time.Second)
		synctest.Wait()
		if got := calls.Load(); got != 1 {
			t.Fatalf("calls = %d, want 1", got)
		}
		time.Sleep(time.Hour)
		synctest.Wait()
		if got := calls.Load(); got != 1 {
			t.Fatalf("calls = %d after idle, want 1", got)
		}
	})
}

func TestLatestCommitResetsDelay(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		d, calls, _, _ := newTestDebouncer(Config{})
		defer d.Close()
		d.Request()
		time.Sleep(4 * time.Minute)
		d.Request() // resets: now due at 9m
		time.Sleep(4 * time.Minute)
		synctest.Wait()
		if got := calls.Load(); got != 0 {
			t.Fatalf("fired at 8m despite reset: %d", got)
		}
		time.Sleep(time.Minute)
		synctest.Wait()
		if got := calls.Load(); got != 1 {
			t.Fatalf("calls = %d at 9m, want 1", got)
		}
	})
}

func TestMaxWaitCapsContinuousCommits(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		d, calls, _, _ := newTestDebouncer(Config{})
		defer d.Close()
		d.Request() // first at 0m, cap at 15m
		for range 3 {
			time.Sleep(4 * time.Minute)
			d.Request()
		}
		// 12m elapsed; next quiet deadline would be 17m but the cap is 15m.
		synctest.Wait()
		if got := calls.Load(); got != 0 {
			t.Fatalf("fired early: %d", got)
		}
		time.Sleep(2*time.Minute + 59*time.Second)
		synctest.Wait()
		if got := calls.Load(); got != 0 {
			t.Fatalf("fired before cap: %d", got)
		}
		time.Sleep(time.Second)
		synctest.Wait()
		if got := calls.Load(); got != 1 {
			t.Fatalf("calls = %d at cap, want 1", got)
		}
	})
}

func TestNewBatchStartsFreshWindow(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		d, calls, _, _ := newTestDebouncer(Config{})
		defer d.Close()
		d.Request()
		time.Sleep(5 * time.Minute)
		synctest.Wait()
		time.Sleep(time.Hour)
		d.Request()
		time.Sleep(5*time.Minute - time.Second)
		synctest.Wait()
		if got := calls.Load(); got != 1 {
			t.Fatalf("second batch fired early: %d", got)
		}
		time.Sleep(time.Second)
		synctest.Wait()
		if got := calls.Load(); got != 2 {
			t.Fatalf("calls = %d, want 2", got)
		}
	})
}

func TestTriggerErrorIsReported(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		d, _, mu, errs := newTestDebouncer(Config{})
		defer d.Close()
		boom := errors.New("boom")
		d.trigger = func() error { return boom }
		d.Request()
		time.Sleep(5 * time.Minute)
		synctest.Wait()
		mu.Lock()
		defer mu.Unlock()
		if len(*errs) != 1 || !errors.Is((*errs)[0], boom) {
			t.Fatalf("errs = %v", *errs)
		}
	})
}

func TestCloseFlushesPendingOnce(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		d, calls, _, _ := newTestDebouncer(Config{})
		d.Request()
		d.Close()
		if got := calls.Load(); got != 1 {
			t.Fatalf("calls after Close = %d, want 1", got)
		}
		d.Close()
		time.Sleep(time.Hour) // the stopped timer must not fire again
		synctest.Wait()
		if got := calls.Load(); got != 1 {
			t.Fatalf("calls = %d, want 1", got)
		}
	})
}

func TestCloseWithoutPendingDoesNothing(t *testing.T) {
	d, calls, _, _ := newTestDebouncer(Config{})
	d.Close()
	if got := calls.Load(); got != 0 {
		t.Fatalf("calls = %d, want 0", got)
	}
}

func TestRequestAfterCloseIsIgnored(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		d, calls, _, _ := newTestDebouncer(Config{})
		d.Close()
		d.Request()
		time.Sleep(time.Hour)
		synctest.Wait()
		d.mu.Lock()
		timer := d.timer
		d.mu.Unlock()
		if got := calls.Load(); got != 0 || timer != nil {
			t.Fatalf("calls=%d timer=%v, want none", got, timer)
		}
	})
}

func TestTimerFiredByStaleCallbackAfterFlushIsNoop(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		d, calls, _, _ := newTestDebouncer(Config{})
		d.Request()
		d.Close()
		d.mu.Lock()
		staleGen := d.gen - 1
		d.mu.Unlock()
		d.fire(staleGen) // a callback already in flight when Close ran
		if got := calls.Load(); got != 1 {
			t.Fatalf("calls = %d, want 1", got)
		}
	})
}

func TestStaleTimerCallbackKeepsLiveTimerTracked(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		d, calls, _, _ := newTestDebouncer(Config{})
		defer d.Close()
		d.Request()
		d.mu.Lock()
		staleGen := d.gen
		d.mu.Unlock()
		time.Sleep(time.Minute)
		d.Request()
		d.mu.Lock()
		live := d.timer
		d.mu.Unlock()
		d.fire(staleGen) // callback of the superseded timer already running
		d.mu.Lock()
		timer, pending := d.timer, d.pending
		d.mu.Unlock()
		if got := calls.Load(); got != 0 || timer != live || !pending {
			t.Fatalf("calls=%d timer=%v pending=%v, want untouched live timer", got, timer, pending)
		}
		time.Sleep(5 * time.Minute)
		synctest.Wait()
		if got := calls.Load(); got != 1 {
			t.Fatalf("calls = %d, want 1", got)
		}
	})
}

func TestMarkerTriggerWritesTimestamp(t *testing.T) {
	path := filepath.Join(t.TempDir(), "request")
	now := func() time.Time { return time.Date(2026, 1, 2, 3, 4, 5, 0, time.FixedZone("x", 7*3600)) }
	if err := MarkerTrigger(path, now)(); err != nil {
		t.Fatal(err)
	}
	got, err := os.ReadFile(path)
	if err != nil || string(got) != "2026-01-01T20:04:05Z\n" {
		t.Fatalf("content = %q err = %v", got, err)
	}
	info, _ := os.Stat(path)
	if info.Mode().Perm() != 0o600 {
		t.Fatalf("mode = %v", info.Mode().Perm())
	}
}

func TestMarkerTriggerOverwritesExistingMarker(t *testing.T) {
	path := filepath.Join(t.TempDir(), "request")
	if err := os.WriteFile(path, []byte("old content that is longer than the new one"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := MarkerTrigger(path, time.Now)(); err != nil {
		t.Fatal(err)
	}
	got, _ := os.ReadFile(path)
	if strings.Contains(string(got), "old") {
		t.Fatalf("stale content: %q", got)
	}
}

func TestMarkerTriggerReportsWriteFailure(t *testing.T) {
	path := filepath.Join(t.TempDir(), "missing-dir", "request")
	err := MarkerTrigger(path, time.Now)()
	if err == nil || !errors.Is(err, os.ErrNotExist) || !strings.Contains(err.Error(), "backup request marker") {
		t.Fatalf("err = %v", err)
	}
}

// blockingDebouncer has a trigger that says when it starts and ends only once it is released.
func blockingDebouncer() (d *Debouncer, started, release chan struct{}) {
	started, release = make(chan struct{}, 2), make(chan struct{})
	d = NewDebouncer(Config{}, func() error {
		started <- struct{}{}
		<-release
		return nil
	}, func(error) {})
	return d, started, release
}

func TestCloseWaitsForRunningTrigger(t *testing.T) {
	for name, startTrigger := range map[string]func(*Debouncer){
		"started by the timer":        func(*Debouncer) {},
		"started by an earlier Close": func(d *Debouncer) { go d.Close() },
	} {
		t.Run(name, func(t *testing.T) {
			synctest.Test(t, func(t *testing.T) {
				d, started, release := blockingDebouncer()
				d.Request()
				startTrigger(d)
				<-started
				var closed atomic.Bool
				go func() {
					d.Close()
					closed.Store(true)
				}()
				synctest.Wait()
				early := closed.Load()
				close(release)
				synctest.Wait()
				if early || !closed.Load() {
					t.Fatalf("Close returned: before the trigger ended = %v, after = %v; want false, true", early, closed.Load())
				}
			})
		})
	}
}

func TestRequestDoesNotWaitForRunningTrigger(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		d, started, release := blockingDebouncer()
		d.Request()
		<-started
		var requested atomic.Bool
		go func() {
			d.Request()
			requested.Store(true)
		}()
		synctest.Wait()
		early := requested.Load()
		close(release)
		d.Close()
		if !early {
			t.Fatal("Request waited for the trigger")
		}
		if len(started) != 1 {
			t.Fatalf("triggers for the second request = %d, want 1", len(started))
		}
	})
}
