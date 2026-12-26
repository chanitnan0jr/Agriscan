// Package backup schedules database backups requested after imports commit rows.
package backup

import (
	"fmt"
	"os"
	"sync"
	"time"
)

const (
	// DefaultDelay is the quiet period after the latest commit before a backup is requested.
	DefaultDelay = 5 * time.Minute
	// DefaultMaxWait caps the wait measured from the first commit of a batch.
	DefaultMaxWait = 15 * time.Minute
)

// Config tunes the debounce window.
type Config struct {
	// Delay restarts on every Request. Non-positive means DefaultDelay.
	Delay time.Duration
	// MaxWait bounds the total wait from the first Request of a batch. Non-positive means DefaultMaxWait.
	MaxWait time.Duration
}

// Trigger asks the host to run a backup. Implementations must be safe to call from any goroutine.
type Trigger func() error

// MarkerTrigger returns a Trigger that writes a request marker file for the host to pick up.
// The host only tests for the file's existence and deletes it; the content is informational.
func MarkerTrigger(path string, now func() time.Time) Trigger {
	return func() error {
		if err := os.WriteFile(path, []byte(now().UTC().Format(time.RFC3339)+"\n"), 0o600); err != nil {
			return fmt.Errorf("write backup request marker: %w", err)
		}
		return nil
	}
}

// Debouncer coalesces bursts of Request calls into one Trigger call.
type Debouncer struct {
	delay, maxWait time.Duration
	trigger        Trigger
	onError        func(error)

	mu      sync.Mutex
	timer   *time.Timer
	first   time.Time
	pending bool
	closed  bool
	gen     uint64         // bumped by Request and Close; a timer callback from an older gen is stale
	running sync.WaitGroup // triggers under way; added to under mu and never after Close, which waits for them
}

// NewDebouncer builds a Debouncer. onError receives Trigger failures and must not block.
func NewDebouncer(cfg Config, trigger Trigger, onError func(error)) *Debouncer {
	d := &Debouncer{
		delay:   cfg.Delay,
		maxWait: cfg.MaxWait,
		trigger: trigger,
		onError: onError,
	}
	if d.delay <= 0 {
		d.delay = DefaultDelay
	}
	if d.maxWait <= 0 {
		d.maxWait = DefaultMaxWait
	}
	return d
}

// Request records a commit. The trigger fires Delay after the latest call, or MaxWait after the
// first call of the batch, whichever comes first. Calls after Close are ignored.
func (d *Debouncer) Request() {
	d.mu.Lock()
	defer d.mu.Unlock()
	if d.closed {
		return
	}
	now := time.Now()
	if !d.pending {
		d.pending, d.first = true, now
	}
	if d.timer != nil {
		d.timer.Stop()
	}
	deadline := d.first.Add(d.maxWait)
	if next := now.Add(d.delay); next.Before(deadline) {
		deadline = next
	}
	d.gen++
	gen := d.gen
	d.timer = time.AfterFunc(deadline.Sub(now), func() { d.fire(gen) })
}

// Close flushes a pending request immediately and waits for a trigger that is under way, so a shutdown
// loses neither. Request calls that arrive after Close are ignored.
func (d *Debouncer) Close() {
	d.mu.Lock()
	d.closed = true
	d.gen++
	if d.timer != nil {
		d.timer.Stop()
	}
	d.run(d.take())
	d.running.Wait()
}

// fire is the timer callback. A callback from a superseded timer must not clear the live timer.
func (d *Debouncer) fire(gen uint64) {
	d.mu.Lock()
	if gen != d.gen {
		d.mu.Unlock()
		return
	}
	d.run(d.take())
}

// take clears the pending state. The caller holds d.mu.
func (d *Debouncer) take() bool {
	wasPending := d.pending
	d.pending, d.timer = false, nil
	return wasPending
}

// run releases d.mu, then triggers once if a request was pending.
func (d *Debouncer) run(wasPending bool) {
	if !wasPending {
		d.mu.Unlock()
		return
	}
	d.running.Add(1)
	d.mu.Unlock()
	defer d.running.Done()
	if err := d.trigger(); err != nil {
		d.onError(err)
	}
}
