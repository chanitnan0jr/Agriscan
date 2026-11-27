# Laboratory surveillance dashboard

The internal `/dashboard` route uses the layout and components from AgriScan Pro Legacy at `a660f88266f2`. It requires `dashboard:view_internal` with `own_samples` or `lab_all_samples`. The page validates Dashboard v2 and scopes its query cache by account and permission. Guest access prompts sign-in pending Public Snapshot v2.

- The legacy filter toolbar uses the current single-region, province and commodity fields. The date range supports direct entry and quarter shortcuts. Applied filters live in the URL and also carry through to the sample-record export link when authorized.
- `PublicHealthSummary` and `KPICards` use Go aggregates for detection rates, sample counts and coverage. `EnvironmentalKinetics` uses the independent weather request for NASA POWER daily readings and summary values.
- `RegionalRiskMap` uses Leaflet with [local Thailand boundaries](https://github.com/apisit/thailand.json) ([MIT license](assets/LICENSE-thailand.txt)). The geometry contains all 77 provinces, simplified at 0.0008° with coordinates recorded to four decimals. OpenStreetMap serves only the basemap tiles. Province overlays and ranking use scoped Dashboard v2 data.
- `MycotoxinAnalysis` and `CoContaminationAnalysis` use the legacy Recharts layouts, heatmap and force-directed network for the new aggregates. A positive sample is a detection per the Go API. EU threshold metrics and simulations are outside the current dashboard contract.

Run `bun run build`, `bun run lint` and `bun run test` from `frontend/`.
