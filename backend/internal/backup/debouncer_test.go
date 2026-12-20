package backup

import (
	"errors"
	"sync"
	"testing"
	"time"
)

type fakeTimer struct {
	at      time.Time
	fn      func()
	stopped bool
}

func (f *fakeTimer) Stop() bool { f.stopped = true; return true }

// fakeClock lets tests move time and fire due timers deterministically.
type fakeClock struct {
	mu     sync.Mutex
	t      time.Time
	timers []*fakeTimer
}

func (c *fakeClock) Now() time.Time { c.mu.Lock(); defer c.mu.Unlock(); return c.t }

func (c *fakeClock) after(d time.Duration, f func()) stopper {
	c.mu.Lock()
	defer c.mu.Unlock()
	ft := &fakeTimer{at: c.t.Add(d), fn: f}
	c.timers = append(c.timers, ft)
	return ft
}

// advance moves time forward and runs every live timer that became due.
func (c *fakeClock) advance(d time.Duration) {
	c.mu.Lock()
	c.t = c.t.Add(d)
	var due []*fakeTimer
	for _, ft := range c.timers {
		if !ft.stopped && !ft.at.After(c.t) {
			ft.stopped = true
			due = append(due, ft)
		}
	}
	c.mu.Unlock()
	for _, ft := range due {
		ft.fn()
	}
}

func newTestDebouncer(cfg Config) (*Debouncer, *fakeClock, *int, *[]error) {
	clock := &fakeClock{t: time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)}
	calls := 0
	var errs []error
	d := NewDebouncer(cfg, func() error { calls++; return nil }, func(err error) { errs = append(errs, err) })
	d.now, d.afterFunc = clock.Now, clock.after
	return d, clock, &calls, &errs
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

func TestRealTimerFires(t *testing.T) {
	done := make(chan struct{})
	d := NewDebouncer(Config{Delay: time.Millisecond, MaxWait: time.Second}, func() error { close(done); return nil }, nil)
	d.Request()
	select {
	case <-done:
	case <-time.After(5 * time.Second):
		t.Fatal("trigger never fired")
	}
}

func TestFiresAfterQuietPeriod(t *testing.T) {
	d, clock, calls, _ := newTestDebouncer(Config{})
	d.Request()
	clock.advance(5*time.Minute - time.Second)
	if *calls != 0 {
		t.Fatalf("fired early: %d", *calls)
	}
	clock.advance(time.Second)
	if *calls != 1 {
		t.Fatalf("calls = %d, want 1", *calls)
	}
	clock.advance(time.Hour)
	if *calls != 1 {
		t.Fatalf("calls = %d after idle, want 1", *calls)
	}
}

func TestLatestCommitResetsDelay(t *testing.T) {
	d, clock, calls, _ := newTestDebouncer(Config{})
	d.Request()
	clock.advance(4 * time.Minute)
	d.Request() // resets: now due at 9m
	clock.advance(4 * time.Minute)
	if *calls != 0 {
		t.Fatalf("fired at 8m despite reset: %d", *calls)
	}
	clock.advance(time.Minute)
	if *calls != 1 {
		t.Fatalf("calls = %d at 9m, want 1", *calls)
	}
}

func TestMaxWaitCapsContinuousCommits(t *testing.T) {
	d, clock, calls, _ := newTestDebouncer(Config{})
	d.Request() // first at 0m, cap at 15m
	for range 3 {
		clock.advance(4 * time.Minute)
		d.Request()
	}
	// 12m elapsed; next quiet deadline would be 17m but the cap is 15m.
	if *calls != 0 {
		t.Fatalf("fired early: %d", *calls)
	}
	clock.advance(2*time.Minute + 59*time.Second)
	if *calls != 0 {
		t.Fatalf("fired before cap: %d", *calls)
	}
	clock.advance(time.Second)
	if *calls != 1 {
		t.Fatalf("calls = %d at cap, want 1", *calls)
	}
}

func TestNewBatchStartsFreshWindow(t *testing.T) {
	d, clock, calls, _ := newTestDebouncer(Config{})
	d.Request()
	clock.advance(5 * time.Minute)
	clock.advance(time.Hour)
	d.Request()
	clock.advance(5*time.Minute - time.Second)
	if *calls != 1 {
		t.Fatalf("second batch fired early: %d", *calls)
	}
	clock.advance(time.Second)
	if *calls != 2 {
		t.Fatalf("calls = %d, want 2", *calls)
	}
}

func TestTriggerErrorIsReported(t *testing.T) {
	d, clock, _, errs := newTestDebouncer(Config{})
	boom := errors.New("boom")
	d.trigger = func() error { return boom }
	d.Request()
	clock.advance(5 * time.Minute)
	if len(*errs) != 1 || !errors.Is((*errs)[0], boom) {
		t.Fatalf("errs = %v", *errs)
	}
}

func TestCloseFlushesPendingOnce(t *testing.T) {
	d, clock, calls, _ := newTestDebouncer(Config{})
	d.Request()
	d.Close()
	if *calls != 1 {
		t.Fatalf("calls after Close = %d, want 1", *calls)
	}
	d.Close()
	clock.advance(time.Hour) // the stopped timer must not fire again
	if *calls != 1 {
		t.Fatalf("calls = %d, want 1", *calls)
	}
}

func TestCloseWithoutPendingDoesNothing(t *testing.T) {
	d, _, calls, _ := newTestDebouncer(Config{})
	d.Close()
	if *calls != 0 {
		t.Fatalf("calls = %d, want 0", *calls)
	}
}

func TestRequestAfterCloseIsIgnored(t *testing.T) {
	d, clock, calls, _ := newTestDebouncer(Config{})
	d.Close()
	d.Request()
	clock.advance(time.Hour)
	if *calls != 0 || len(clock.timers) != 0 {
		t.Fatalf("calls=%d timers=%d, want none", *calls, len(clock.timers))
	}
}

func TestTimerFiredByStaleCallbackAfterFlushIsNoop(t *testing.T) {
	d, _, calls, _ := newTestDebouncer(Config{})
	d.Request()
	d.Close()
	d.fire(d.gen - 1) // a callback already in flight when Close ran
	if *calls != 1 {
		t.Fatalf("calls = %d, want 1", *calls)
	}
}

func TestStaleTimerCallbackKeepsLiveTimerTracked(t *testing.T) {
	d, clock, calls, _ := newTestDebouncer(Config{})
	d.Request()
	stale := clock.timers[0]
	clock.advance(time.Minute)
	d.Request()
	live := clock.timers[1]
	stale.fn() // callback of the superseded timer already running
	if *calls != 0 || d.timer != stopper(live) || !d.pending {
		t.Fatalf("calls=%d timer=%v pending=%v, want untouched live timer", *calls, d.timer, d.pending)
	}
	clock.advance(5 * time.Minute)
	if *calls != 1 {
		t.Fatalf("calls = %d, want 1", *calls)
	}
}
