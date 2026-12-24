package audit

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"
	"unicode/utf8"
)

const (
	defaultLimit = 50
	maxLimit     = 100
	maxIDLength  = 128 // characters, as audit_logs.resource_id
)

// ErrValidation indicates a filter value the API does not know (400 VALIDATION_ERROR).
var ErrValidation = errors.New("validation failed")

// bangkok is the zone whole-day filters are read in; Thailand has no daylight saving, so no zone database is needed.
var bangkok = time.FixedZone("Asia/Bangkok", 7*60*60)

// Filter is the request as received: empty values do not filter.
type Filter struct {
	Groups       []string
	UserID       int64
	ResourceType string
	ResourceID   string
	DateFrom     string // YYYY-MM-DD, included
	DateTo       string // YYYY-MM-DD, included
	Before       int64
	Limit        int
}

// Page is one keyset page; NextBefore is nil on the last one.
type Page struct {
	Data       []Item `json:"data"`
	NextBefore *int64 `json:"next_before"`
}

// Service validates activity log requests.
type Service struct {
	store Store
}

// NewService constructs a Service backed by store.
func NewService(store Store) *Service {
	return &Service{store: store}
}

// List returns the newest rows matching f.
func (s *Service) List(ctx context.Context, f Filter) (Page, error) {
	q, err := f.query()
	if err != nil {
		return Page{}, err
	}
	q.Limit++ // one extra row tells whether an older page exists
	items, err := s.store.List(ctx, q)
	if err != nil {
		return Page{}, err
	}
	page := Page{Data: items}
	if len(items) == q.Limit {
		page.Data = items[:q.Limit-1]
		page.NextBefore = &page.Data[len(page.Data)-1].ID
	}
	if page.Data == nil {
		page.Data = []Item{}
	}
	return page, nil
}

func invalid(format string, args ...any) error {
	return fmt.Errorf("%w: "+format, append([]any{ErrValidation}, args...)...)
}

func (f Filter) query() (Query, error) {
	q := Query{UserID: f.UserID, ResourceType: f.ResourceType, ResourceID: f.ResourceID, Before: f.Before, Limit: defaultLimit}
	if f.Limit > 0 {
		q.Limit = min(f.Limit, maxLimit)
	}
	if len(f.Groups) > 0 {
		actions, ok := actionsIn(f.Groups)
		if !ok {
			return Query{}, invalid("unknown group")
		}
		q.Actions = actions
	}
	if err := checkResource(f.ResourceType, f.ResourceID); err != nil {
		return Query{}, err
	}
	from, err := parseDay(f.DateFrom, "date_from")
	if err != nil {
		return Query{}, err
	}
	to, err := parseDay(f.DateTo, "date_to")
	if err != nil {
		return Query{}, err
	}
	if from != nil && to != nil && to.Before(*from) {
		return Query{}, invalid("date_to is before date_from")
	}
	q.From = from
	if to != nil {
		next := to.AddDate(0, 0, 1)
		q.Until = &next
	}
	return q, nil
}

// checkResource accepts neither value, or a known type together with an id.
func checkResource(resourceType, id string) error {
	switch {
	case resourceType == "" && id == "":
		return nil
	case resourceType == "" || id == "":
		return invalid("send resource_type and resource_id together")
	case resourceType != ResourceSample && resourceType != ResourceUser:
		return invalid("unknown resource_type")
	case utf8.RuneCountInString(id) > maxIDLength || !utf8.ValidString(id) || strings.ContainsRune(id, 0):
		return invalid("resource_id is not a valid id")
	default:
		return nil
	}
}

// parseDay reads an optional day as its first instant in Bangkok.
func parseDay(raw, key string) (*time.Time, error) {
	if raw == "" {
		return nil, nil
	}
	day, err := time.ParseInLocation(time.DateOnly, raw, bangkok)
	if err != nil || day.Year() < 1 {
		return nil, invalid("%s must be a date as YYYY-MM-DD", key)
	}
	return &day, nil
}
