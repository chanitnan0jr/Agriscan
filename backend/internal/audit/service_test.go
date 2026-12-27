package audit

import (
	"context"
	"errors"
	"slices"
	"strings"
	"testing"
	"time"
)

type fakeStore struct {
	q     Query
	items []Item
	err   error
}

func (f *fakeStore) List(_ context.Context, q Query) ([]Item, error) {
	f.q = q
	return f.items, f.err
}

func TestServiceList(t *testing.T) {
	t.Parallel()
	store := &fakeStore{items: []Item{{ID: 9}, {ID: 7}, {ID: 4}}}
	svc := NewService(store)

	page, err := svc.List(t.Context(), Filter{Limit: 2})
	if err != nil || len(page.Data) != 2 || page.NextBefore == nil || *page.NextBefore != 7 || store.q.Limit != 3 {
		t.Fatalf("page = %+v q=%+v err=%v", page, store.q, err)
	}
	if page, err = svc.List(t.Context(), Filter{Limit: 3}); err != nil || len(page.Data) != 3 || page.NextBefore != nil {
		t.Fatalf("last page = %+v err=%v", page, err)
	}
	store.items = nil
	if page, err = svc.List(t.Context(), Filter{}); err != nil || page.Data == nil || len(page.Data) != 0 || store.q.Limit != 51 || store.q.Actions != nil {
		t.Fatalf("empty = %+v q=%+v err=%v", page, store.q, err)
	}
	if _, err = svc.List(t.Context(), Filter{Limit: 1000}); err != nil || store.q.Limit != 101 {
		t.Fatalf("limit = %d err=%v", store.q.Limit, err)
	}

	f := Filter{Groups: []string{"export"}, UserID: 3, ResourceType: "user", ResourceID: "3", DateFrom: "2026-03-01", DateTo: "2026-03-01", Before: 50}
	if _, err = svc.List(t.Context(), f); err != nil {
		t.Fatalf("filters: %v", err)
	}
	from := time.Date(2026, 2, 28, 17, 0, 0, 0, time.UTC) // midnight in Bangkok
	q := store.q
	if !slices.Equal(q.Actions, []string{"sample.export_records"}) || q.UserID != 3 || q.ResourceType != "user" || q.ResourceID != "3" ||
		q.Before != 50 || !q.From.Equal(from) || !q.Until.Equal(from.Add(24*time.Hour)) {
		t.Fatalf("query = %+v from=%v until=%v", q, q.From, q.Until)
	}

	for name, bad := range map[string]Filter{
		"group":         {Groups: []string{"nope"}},
		"type alone":    {ResourceType: "user"},
		"id alone":      {ResourceID: "3"},
		"unknown type":  {ResourceType: "file", ResourceID: "3"},
		"long id":       {ResourceType: "sample", ResourceID: strings.Repeat("ก", 129)},
		"NUL id":        {ResourceType: "sample", ResourceID: "a\x00"},
		"bad UTF-8":     {ResourceType: "sample", ResourceID: "\xff"},
		"from":          {DateFrom: "01/03/2026"},
		"to":            {DateTo: "2026-02-30"},
		"year zero":     {DateTo: "0000-01-01"},
		"to after from": {DateFrom: "2026-03-02", DateTo: "2026-03-01"},
	} {
		if _, err := svc.List(t.Context(), bad); !errors.Is(err, ErrValidation) {
			t.Errorf("%s: err = %v", name, err)
		}
	}

	// The limit counts characters: a Thai ID of 128 is three bytes each and still fits.
	thai := strings.Repeat("ก", 128)
	if _, err := svc.List(t.Context(), Filter{ResourceType: "sample", ResourceID: thai}); err != nil || store.q.ResourceID != thai {
		t.Errorf("thai id: %v", err)
	}

	store.err = errors.New("down")
	if _, err := svc.List(t.Context(), Filter{}); !errors.Is(err, store.err) {
		t.Errorf("store error = %v", err)
	}
}

func TestParseDayCalendarYears(t *testing.T) {
	t.Parallel()
	for _, raw := range []string{"2026-02-30", "0000-01-01"} {
		got, err := parseDay(raw, "date_from")
		if got != nil || !errors.Is(err, ErrValidation) || err.Error() != "validation failed: date_from must be a date as YYYY-MM-DD" {
			t.Errorf("parseDay(%q) = %v, %v, want date validation error", raw, got, err)
		}
	}
	got, err := parseDay("0001-01-01", "date_from")
	want := time.Date(0, 12, 31, 17, 0, 0, 0, time.UTC) // midnight on January 1 of year 1 in Bangkok
	if err != nil || got == nil || !got.Equal(want) {
		t.Fatalf("parseDay(0001-01-01) = %v, %v, want %v", got, err, want)
	}
}
