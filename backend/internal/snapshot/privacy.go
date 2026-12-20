package snapshot

import (
	"math"
	"slices"
)

// child is one candidate group of a partition, as a reader of the public file sees it.
type child struct {
	samples        int
	positive       int
	positiveHidden bool
}

// smallCount reports whether n is a non-zero count below the publication threshold.
func smallCount(n int) bool { return n > 0 && n < MinGroupSize }

// splitSafe reports whether neither side of a positive/negative split is a small non-zero group.
func splitSafe(total, positive int) bool {
	return !smallCount(positive) && !smallCount(total-positive)
}

// pctSafe mirrors the release gate (scripts/ci/snapshot.py): a rounded percentage must not
// imply fewer than MinGroupSize samples on either side.
func pctSafe(pct float64, total int) bool {
	if pct <= 0 || pct >= 100 {
		return true
	}
	return math.Floor(min(pct, 100-pct)*float64(total)/100+0.5) >= MinGroupSize
}

// positiveFields returns the positive count and percentage, or nils when they would expose a small group.
func positiveFields(total, positive int, pct float64) (*int, *float64) {
	if !splitSafe(total, positive) || !pctSafe(pct, total) {
		return nil, nil
	}
	return &positive, &pct
}

// safePct returns pct, a share of base, only when the k-of-base split and the percentage cannot expose a small group.
func safePct(base, k int, pct float64) *float64 {
	if !splitSafe(base, k) || !pctSafe(pct, base) {
		return nil
	}
	return &pct
}

// newChild builds a partition member from published (possibly null) positive fields.
func newChild(samples int, positive *int) child {
	if positive == nil {
		return child{samples: samples, positiveHidden: true}
	}
	return child{samples: samples, positive: *positive}
}

// partitionSafe reports whether the published kids of parent leave a hidden remainder that cannot be
// back-calculated: the remainder is empty or at least MinGroupSize, and so are the hidden positives
// and negatives once every group with a null positive count is merged into it.
func partitionSafe(parent child, kids []child) bool {
	var visibleSamples, visiblePositive, hiddenKids, hiddenKidSamples int
	for _, k := range kids {
		visibleSamples += k.samples
		if k.positiveHidden {
			hiddenKids++
			hiddenKidSamples += k.samples
			continue
		}
		visiblePositive += k.positive
	}
	rest := parent.samples - visibleSamples
	if rest != 0 && rest < MinGroupSize {
		return false
	}
	if parent.positiveHidden || (rest == 0 && hiddenKids == 0) {
		return true
	}
	if rest == 0 && hiddenKids == 1 {
		return false
	}
	hiddenSamples := rest + hiddenKidSamples
	hiddenPositive := parent.positive - visiblePositive
	return hiddenPositive >= 0 && hiddenPositive <= hiddenSamples && splitSafe(hiddenSamples, hiddenPositive)
}

// shrink drops the smallest member groups of items (complementary suppression) until the members
// form a safe partition of parent. Groups hidden this way join the remainder. items is modified in place.
func shrink[T any](parent child, items []T, member func(T) bool, view func(T) child) []T {
	kids := make([]child, 0, len(items))
	for {
		kids = kids[:0]
		smallest := -1
		for i, item := range items {
			if !member(item) {
				continue
			}
			kids = append(kids, view(item))
			if smallest < 0 || kids[len(kids)-1].samples <= view(items[smallest]).samples {
				smallest = i
			}
		}
		if smallest < 0 || partitionSafe(parent, kids) {
			return items
		}
		items = slices.Delete(items, smallest, smallest+1)
	}
}

func always[T any](T) bool { return true }
