package snapshot

import (
	"slices"
	"testing"
)

func ip(n int) *int         { return &n }
func fp(f float64) *float64 { return &f }
func sp(s string) *string   { return &s }
func derefInt(p *int) any   { return derefOrNil(p) }
func derefOrNil[T any](p *T) any {
	if p == nil {
		return nil
	}
	return *p
}

func TestSmallCountAndSplitSafe(t *testing.T) {
	for n, want := range map[int]bool{-1: false, 0: false, 1: true, 4: true, 5: false, 6: false} {
		if got := smallCount(n); got != want {
			t.Errorf("smallCount(%d) = %v, want %v", n, got, want)
		}
	}
	for _, tc := range []struct {
		total, positive int
		want            bool
	}{
		{10, 5, true}, {10, 0, true}, {10, 10, true}, // zero and full are real, publishable values
		{10, 4, false}, {10, 1, false}, // small positive side
		{10, 6, false}, {10, 9, false}, // small negative side
		{9, 5, false}, {5, 0, true}, {4, 4, false},
	} {
		if got := splitSafe(tc.total, tc.positive); got != tc.want {
			t.Errorf("splitSafe(%d,%d) = %v, want %v", tc.total, tc.positive, got, tc.want)
		}
	}
}

func TestPctSafe(t *testing.T) {
	for _, tc := range []struct {
		pct   float64
		total int
		want  bool
	}{
		{0, 3, true}, {100, 3, true}, {-1, 3, true}, {101, 3, true},
		{50, 8, false},     // 4 samples on each side
		{50, 10, true},     // 5 samples on each side
		{0.1, 4000, false}, // rounded percentage implies 4 samples
		{0.2, 3000, true},
		{95, 100, true}, {96, 100, false},
	} {
		if got := pctSafe(tc.pct, tc.total); got != tc.want {
			t.Errorf("pctSafe(%v,%d) = %v, want %v", tc.pct, tc.total, got, tc.want)
		}
	}
}

func TestPositiveFieldsAndSafePct(t *testing.T) {
	count, pct := positiveFields(10, 5, 50)
	if count == nil || *count != 5 || pct == nil || *pct != 50 {
		t.Fatalf("visible split: got %v %v", derefInt(count), derefOrNil(pct))
	}
	for _, tc := range []struct {
		name            string
		total, positive int
		pct             float64
	}{
		{"small positive", 10, 3, 30},
		{"small negative", 10, 8, 80},
		{"percentage reveals small group", 4000, 5, 0.1},
	} {
		if count, pct := positiveFields(tc.total, tc.positive, tc.pct); count != nil || pct != nil {
			t.Errorf("%s: want nulls, got %v %v", tc.name, derefInt(count), derefOrNil(pct))
		}
	}
	if got := safePct(20, 10, 50); got == nil || *got != 50 {
		t.Errorf("safePct visible = %v", derefOrNil(got))
	}
	if got := safePct(20, 3, 15); got != nil {
		t.Errorf("safePct small = %v, want nil", *got)
	}
	if got := safePct(4000, 5, 0.1); got != nil {
		t.Errorf("safePct rounding = %v, want nil", *got)
	}
}

func TestNewChild(t *testing.T) {
	if got := newChild(9, nil); got != (child{samples: 9, positiveHidden: true}) {
		t.Errorf("hidden = %+v", got)
	}
	if got := newChild(9, ip(4)); got != (child{samples: 9, positive: 4}) {
		t.Errorf("visible = %+v", got)
	}
}

func TestPartitionSafe(t *testing.T) {
	parent := child{samples: 40, positive: 20}
	hidden := func(n int) child { return child{samples: n, positiveHidden: true} }
	for _, tc := range []struct {
		name   string
		parent child
		kids   []child
		want   bool
	}{
		{"complete partition", parent, []child{{samples: 25, positive: 15}, {samples: 15, positive: 5}}, true},
		{"remainder of four", parent, []child{{samples: 36, positive: 18}}, false},
		{"remainder of five with five positives", parent, []child{{samples: 35, positive: 15}}, true},
		{"remainder of ten with four positives", parent, []child{{samples: 30, positive: 16}}, false},
		{"remainder of ten with four negatives", parent, []child{{samples: 30, positive: 14}}, false},
		{"negative remainder (overlapping groups)", parent, []child{{samples: 25, positive: 10}, {samples: 25, positive: 10}}, false},
		{"single hidden positive reconstructable from total", parent, []child{{samples: 25, positive: 15}, hidden(15)}, false},
		{"two hidden positives pool safely", parent, []child{{samples: 20, positive: 10}, hidden(10), hidden(10)}, true},
		{"pooled hidden positives too few", parent, []child{{samples: 20, positive: 17}, hidden(10), hidden(10)}, false},
		{"pooled hidden negatives too few", parent, []child{{samples: 20, positive: 3}, hidden(10), hidden(10)}, false},
		{"more hidden positives than hidden samples", child{samples: 40, positive: 30}, []child{{samples: 20, positive: 0}, hidden(10), hidden(10)}, false},
		{"visible positives exceed parent", parent, []child{{samples: 20, positive: 25}, hidden(10), hidden(10)}, false},
		{"hidden parent positive checks remainder only", child{samples: 40, positiveHidden: true}, []child{{samples: 30, positive: 1}}, true},
		{"hidden parent positive still needs remainder", child{samples: 40, positiveHidden: true}, []child{{samples: 37, positive: 1}}, false},
		{"no kids", parent, nil, true},
	} {
		if got := partitionSafe(tc.parent, tc.kids); got != tc.want {
			t.Errorf("%s: partitionSafe = %v, want %v", tc.name, got, tc.want)
		}
	}
}

type item struct {
	group string
	child child
}

func (i item) view() child { return i.child }

func TestShrinkHidesSmallestUntilSafe(t *testing.T) {
	parent := child{samples: 30, positiveHidden: true}
	in := func() []item {
		return []item{{"a", child{samples: 14}}, {"b", child{samples: 9}}, {"c", child{samples: 5}}}
	}
	// 14+9+5 = 28 leaves a remainder of 2: hide the smallest (c) so the remainder becomes 7.
	got := shrink(parent, in(), always, item.view)
	if len(got) != 2 || got[0].group != "a" || got[1].group != "b" {
		t.Fatalf("shrink = %+v, want a,b", got)
	}
	// Already safe input is returned untouched.
	if safe := shrink(child{samples: 28, positiveHidden: true}, in(), always, item.view); len(safe) != 3 {
		t.Fatalf("safe input shrunk to %+v", safe)
	}
	// Only members of the partition are considered or dropped.
	mixed := append(in(), item{"other", child{samples: 1}})
	got = shrink(parent, mixed, func(i item) bool { return i.group != "other" }, item.view)
	if !slices.ContainsFunc(got, func(i item) bool { return i.group == "other" }) || len(got) != 3 {
		t.Fatalf("shrink with membership = %+v", got)
	}
	// Without members there is nothing to hide.
	if got := shrink(parent, in(), func(item) bool { return false }, item.view); len(got) != 3 {
		t.Fatalf("shrink without members = %+v", got)
	}
	// Everything is hidden when no subset is safe.
	// A masked 8-sample group beside a 12-sample group is unsafe until both are hidden.
	tiny := []item{{"a", child{samples: 12, positive: 6}}, {"b", child{samples: 8, positiveHidden: true}}}
	if got := shrink(child{samples: 20, positive: 10}, tiny, always, item.view); len(got) != 0 {
		t.Fatalf("expected all hidden, got %+v", got)
	}
}
