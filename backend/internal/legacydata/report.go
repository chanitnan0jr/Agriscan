package legacydata

import (
	"fmt"
	"slices"
	"strconv"
	"strings"
)

// Format writes the plain-text report. write only changes the first line.
func Format(plan Plan, before, after Counts, write bool) string {
	var lines []string
	changed := 0
	for change, n := range plan.statusChanges {
		changed += n
		lines = append(lines, fmt.Sprintf("Status change %s -> %s: %d", change.from, change.to, n))
	}

	var b strings.Builder
	if write {
		b.WriteString("Write run: data was written.\n")
	} else {
		b.WriteString("Trial run: nothing was written. Run again with -write after a backup.\n")
	}
	fmt.Fprintf(&b, "Samples: legacy %d, moved %d, not moved %d, destination before %d, after %d\n",
		plan.Legacy.Samples, plan.Moved.Samples, plan.NotMoved.Samples, before.Samples, after.Samples)
	fmt.Fprintf(&b, "Results: legacy %d, moved %d, not moved with sample %d, held back alone %d, destination before %d, after %d\n",
		plan.Legacy.Results, plan.Moved.Results, plan.NotMoved.Results, len(plan.HeldResults), before.Results, after.Results)
	fmt.Fprintf(&b, "Steps: legacy %d, moved %d, not moved with sample %d, added %d, destination before %d, after %d\n",
		plan.Legacy.Steps, plan.Moved.Steps, plan.NotMoved.Steps, plan.AddedSteps, before.Steps, after.Steps)
	fmt.Fprintf(&b, "Samples with a found toxin: legacy %d, moved %d, not moved %d, destination before %d, after %d\n",
		plan.Legacy.Found, plan.Moved.Found, plan.NotMoved.Found, before.Found, after.Found)
	fmt.Fprintf(&b, "Skipped TEST- samples: %d\n", plan.SkippedTest)
	fmt.Fprintf(&b, "Skipped samples already in the destination: %d\n", plan.SkippedExisting)
	fmt.Fprintf(&b, "Held back samples: %d\n", len(plan.HeldSamples))
	fmt.Fprintf(&b, "Held back results: %d\n", len(plan.HeldResults))
	fmt.Fprintf(&b, "Added process steps: %d\n", plan.AddedSteps)
	fmt.Fprintf(&b, "Changed sample statuses: %d\n", changed)
	fmt.Fprintf(&b, "Samples without a recorder: %d\n", plan.NoRecorder)
	fmt.Fprintf(&b, "Samples without food or feed: %d\n", len(plan.NoFoodFeed))

	for _, id := range plan.ExistingIDs {
		lines = append(lines, "Already present: "+strconv.Quote(id))
	}
	for _, h := range plan.HeldSamples {
		lines = append(lines, "Held back sample "+strconv.Quote(h.SampleID)+": "+h.Reason)
	}
	for _, h := range plan.HeldResults {
		lines = append(lines, "Held back result "+strconv.Quote(h.SampleID)+" "+strconv.Quote(h.Toxin)+": "+h.Reason)
	}
	for email, n := range plan.Unmatched {
		lines = append(lines, fmt.Sprintf("No account for %s: %d samples", strconv.Quote(email), n))
	}
	for _, id := range plan.NoFoodFeed {
		lines = append(lines, "No food or feed: "+strconv.Quote(id))
	}
	slices.Sort(lines)
	for _, line := range lines {
		b.WriteString(line)
		b.WriteByte('\n')
	}
	return b.String()
}
