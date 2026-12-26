// Package snapshot builds and publishes the Public Snapshot v2 dashboard payload.
package snapshot

import (
	"encoding/json"
	"time"
)

const (
	// SchemaVersion is the Public Snapshot contract version written to the manifest and payload.
	SchemaVersion = 2
	// MinGroupSize is the smallest group (sample count, or either side of a positive/negative split) a public file may expose.
	MinGroupSize = 5
)

// Payload is the immutable versions/<id>.json document read by the public dashboard.
type Payload struct {
	SchemaVersion int             `json:"schema_version"`
	SnapshotID    string          `json:"snapshot_id"`
	GeneratedAt   string          `json:"generated_at"`
	DataThrough   *time.Time      `json:"data_through"`
	ExpiresAt     string          `json:"expires_at"`
	Sections      Sections        `json:"sections"`
	Weather       json.RawMessage `json:"weather"`
}

// Manifest is the small manifest.json pointer, written only after the version file exists.
type Manifest struct {
	SchemaVersion  int    `json:"schema_version"`
	SnapshotID     string `json:"snapshot_id"`
	GeneratedAt    string `json:"generated_at"`
	ExpiresAt      string `json:"expires_at"`
	SnapshotURL    string `json:"snapshot_url"`
	ChecksumSHA256 string `json:"checksum_sha256"`
}

// Sections is the privacy-suppressed counterpart of dashboard.Sections.
type Sections struct {
	FilterOptions   FilterOptions   `json:"filter_options"`
	KPIs            *KPIs           `json:"kpis"`
	Regional        Regional        `json:"regional"`
	Commodities     Commodities     `json:"commodities"`
	Toxins          Toxins          `json:"toxins"`
	Heatmap         Heatmap         `json:"heatmap"`
	CoContamination CoContamination `json:"co_contamination"`
}

// DateRange is the inclusive collection_date span (YYYY-MM-DD).
type DateRange struct {
	From string `json:"from"`
	To   string `json:"to"`
}

// FilterOptions lists only the group names that survive suppression.
type FilterOptions struct {
	Commodities []string   `json:"commodities"`
	Regions     []string   `json:"regions"`
	Provinces   []string   `json:"provinces"`
	DateRange   *DateRange `json:"date_range"`
}

// KPIs are the headline numbers; positive fields are null when they would expose a small group.
type KPIs struct {
	TotalSamples         int      `json:"total_samples"`
	PositiveSamples      *int     `json:"positive_samples"`
	PositivePct          *float64 `json:"positive_pct"`
	ProvincesCovered     int      `json:"provinces_covered"`
	ActiveToxinsDetected int      `json:"active_toxins_detected"`
}

// Province is a published province group.
type Province struct {
	Province          string   `json:"province"`
	Region            string   `json:"region"`
	SampleCount       int      `json:"sample_count"`
	PositiveCount     *int     `json:"positive_count"`
	PositivePct       *float64 `json:"positive_pct"`
	DominantToxin     *string  `json:"dominant_toxin"`
	DominantCommodity *string  `json:"dominant_commodity"`
}

// Region is a published region group.
type Region struct {
	Region        string   `json:"region"`
	SampleCount   int      `json:"sample_count"`
	PositiveCount *int     `json:"positive_count"`
	PositivePct   *float64 `json:"positive_pct"`
}

// Regional groups province and region breakdowns.
type Regional struct {
	Provinces       []Province `json:"provinces"`
	Regions         []Region   `json:"regions"`
	SuppressedCount *int       `json:"suppressed_count"`
}

// Commodity is a published commodity group.
type Commodity struct {
	Commodity     string   `json:"commodity"`
	SampleCount   int      `json:"sample_count"`
	PositiveCount *int     `json:"positive_count"`
	PositivePct   *float64 `json:"positive_pct"`
}

// Commodities holds the commodity breakdown.
type Commodities struct {
	Distribution    []Commodity `json:"distribution"`
	SuppressedCount *int        `json:"suppressed_count"`
}

// Toxin is a published mycotoxin row.
type Toxin struct {
	ToxinCode     string   `json:"toxin_code"`
	Label         string   `json:"label"`
	TestedCount   int      `json:"tested_count"`
	PositiveCount *int     `json:"positive_count"`
	PositivePct   *float64 `json:"positive_pct"`
}

// Toxins holds the per-toxin distribution.
type Toxins struct {
	Distribution []Toxin `json:"distribution"`
}

// Cell is a published region x commodity cell; the raw positive count is never exposed.
type Cell struct {
	Region      string   `json:"region"`
	Commodity   string   `json:"commodity"`
	SampleCount int      `json:"sample_count"`
	PositivePct *float64 `json:"positive_pct"`
	// positive is the real positive count, used only to check partitions; it is never serialized.
	positive int
}

// Heatmap holds the published cells and the axes they use.
type Heatmap struct {
	Cells       []Cell   `json:"cells"`
	Regions     []string `json:"regions"`
	Commodities []string `json:"commodities"`
}

// Summary holds headline multi-toxin statistics; any field may be null.
type Summary struct {
	AvgToxinsPerSample *float64 `json:"avg_toxins_per_sample"`
	PctTwoPlus         *float64 `json:"pct_two_plus"`
	PctThreePlus       *float64 `json:"pct_three_plus"`
	MostCommonPair     *string  `json:"most_common_pair"`
}

// Buckets counts positive samples by number of toxins; masked buckets are null.
type Buckets struct {
	One      *int `json:"1"`
	Two      *int `json:"2"`
	Three    *int `json:"3"`
	FourPlus *int `json:"4+"`
}

// Intersection is an exact combination of positive toxins shared by at least MinGroupSize samples.
type Intersection struct {
	Toxins      []string `json:"toxins"`
	SampleCount int      `json:"sample_count"`
	Pct         *float64 `json:"pct"`
}

// Node is a toxin vertex of the co-occurrence network.
type Node struct {
	ID        string `json:"id"`
	Label     string `json:"label"`
	Frequency int    `json:"frequency"`
}

// Link is a toxin pair edge of the co-occurrence network.
type Link struct {
	Source string `json:"source"`
	Target string `json:"target"`
	Value  int    `json:"value"`
}

// Network is the co-occurrence graph.
type Network struct {
	Nodes []Node `json:"nodes"`
	Links []Link `json:"links"`
}

// CoContamination groups the multi-toxin statistics. ToxinsPerSample is either Buckets or an empty array.
type CoContamination struct {
	Summary         *Summary       `json:"summary"`
	ToxinsPerSample any            `json:"toxins_per_sample"`
	Intersections   []Intersection `json:"intersections"`
	Network         Network        `json:"network"`
}
