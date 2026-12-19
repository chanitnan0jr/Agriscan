# Laboratory surveillance dashboard

The internal `/dashboard` route uses the layout and components from AgriScan Pro Legacy at `a660f88266f2`. It requires `dashboard:view_internal` with `own_samples` or `lab_all_samples`. The page validates Dashboard v2 and scopes its query cache by account and permission. Guest access prompts sign-in pending Public Snapshot v2.

- The legacy filter toolbar has pills for date range, Commodity, Region and Quarter only (no Province pill, as in legacy). Province is still applied by clicking the map and kept in the URL. The date range supports direct entry and quarter shortcuts. Applied filters live in the URL and also carry through to the sample-record export link when authorized.
- `PublicHealthSummary` and `KPICards` use Go aggregates for detection rates, sample counts and coverage. `EnvironmentalKinetics` uses the independent weather request for NASA POWER daily readings and summary values.
- `RegionalRiskMap` uses Leaflet with [local Thailand boundaries](https://github.com/apisit/thailand.json) ([MIT license](assets/LICENSE-thailand.txt)). The geometry contains all 77 provinces, simplified at 0.0008° with coordinates recorded to four decimals. OpenStreetMap serves only the basemap tiles. Province overlays and ranking use scoped Dashboard v2 data.
- `MycotoxinAnalysis` and `CoContaminationAnalysis` use the legacy Recharts layouts, heatmap and force-directed network for the new aggregates. A positive sample is a detection per the Go API. EU threshold metrics and simulations are outside the current dashboard contract.

## Shared section-card classes (`Dashboard.css`)

Use `<DashboardCard title subtitle? actions? flush?>` ([DashboardCard.tsx](DashboardCard.tsx)) for every dashboard section. It renders these classes, which can also be used directly:

- `.db-card`: white surface, 1rem radius, `brand` 15% border, soft shadow. `.db-page` spaces cards 2rem apart.
- `.db-card-head` (padding and bottom divider), `.db-card-titles`, `.db-accent` (4px × 1.5rem gold bar), `.db-card-title` (maroon bold 1.375rem, display font), `.db-card-sub` (muted 0.8125rem), `.db-card-actions` (right slot), `.db-card-body` (padding; `flush` skips it).
- Helpers: `.db-chip` (rounded icon chip), `.db-badge` (gold pill with dot), `.ws-control.db-pill` (outlined rounded-full button or `Disclosure` trigger), `.db-col-title` (maroon display subheading), `.db-level[data-level=none|low|medium|high|critical]` (risk pill), `.db-footer`.
- Tokens, defined under `.ws-shell` with a dark value: `--font-display` (self-hosted Plus Jakarta Sans, for titles and big numbers only), `--db-card-border`, `--db-divider`, `--db-card-shadow`, `--db-gold`, `--db-ramp-1..4-from/to` (bar ramp: maroon to red, orange, amber, gold). Chart colours stay in `chartTokens.css`.

Environmental, Atlas and Ranking (legacy parity):
- Environmental Analysis is a `DashboardCard`. Header: `.db-tag` pills (NASA POWER, pin plus province, cached) and the square `.ws-control.db-icon-btn` collapse button (`aria-expanded`). Body: `.db-metrics` (4 columns with dividers, uppercase `dt` plus coloured icon, big display-font `dd`) and `.db-env-foot` (window text, bold rainfall total). No "Cache hit" pill: the weather API has no cache status.
- Regional Risk Atlas is a `DashboardCard` inside `.dash-atlas` (the fullscreen target). The subtitle mixes muted `Surveillance Metadata` with `.db-sub-strong`. The layer picker is a native `<select>` in `.db-map-pill` (floating, top right). `.dash-map-zoom` is a joined pill (reset, zoom out, zoom in). `.db-legend` lists the `.db-dot[data-level]` risk levels under a divider; the count layer shows the intensity swatches instead.
- Map fill uses `riskLevel()` through `--dashboard-chart-risk-low|medium|high|critical` (chartTokens.css), so map, legend and ranking share the one catalog.
- Regional Risk Ranking (`.dash-ranking`, no gold bar): maroon title, `Sorted by ...` line, formula legend, rows with a numbered circle, `.db-level` pill, detection rate and positive count stats, and the dominant toxin. The list scrolls inside the card. The `Regional totals` disclosure stays below.

Analytics & Trends (legacy parity):
- `DashboardAnalytics` is a flush `DashboardCard` with the `db-icon-btn dash-collapse` toggle; `.db-analytics` holds the body padding and the 2.5rem section gaps.
- Charts sit in `.db-charts` (two columns with a vertical divider from 1024px). Headings are `.db-sub-title` (maroon) plus `ChartInfo` (`.db-info`, description as `title` and accessible name). Toxin bars use `--dashboard-chart-risk-*` through `riskLevel()`; commodity bars are green (no detection) and maroon (`risk-critical`, detected).
- Heatmap: `.db-heat-frame` scrolls horizontally inside the card (`min-width: 0` on every parent), cells are `.dash-heat[data-heat=0..4]` pills coloured by `--dashboard-chart-intensity-*` (15/30/50/75 boundaries from `heatLevel()`), the top three positive cells get `data-hot` (gold 2px outline), and a missing combination is a beige pill with a dash. The sample count is screen-reader-only text. The public snapshot heatmap keeps `--dashboard-chart-heat-*`.
- Co-contamination is a plain region (legacy has no sub-toggle): `.db-stats` (three display-font numbers), `.db-rank-grid` rank cards (5 per row from 1024px, bar width relative to the top share, sample count in `title`), then two `.db-panel` boxes (network, burden chart). An empty network shows `.db-panel-empty` at the same panel height. The burden chart legend lists the 1, 2, 3 and 4+ toxin buckets; there is no above-threshold wording.

Risk-level catalog and small groups (`riskSummary.ts`, the single rule):
- `riskLevel(pct)`: `none` is exactly 0% (grey), `low` below 25, `medium` from 25, `high` from 50, `critical` from 75. Map fill, legend (`riskLevels`, None first), ranking pills and summary pills all use it (`--dashboard-chart-risk-none|low|medium|high|critical`).
- `MIN_GROUP_SIZE = 5`, the same as the public snapshot suppression. Groups under it are faded (heatmap cell at 55% opacity with a dashed outline and an `n<5` hint, toxin bar at 40% opacity with `*` on its axis label and a note) and are excluded from the heatmap top-3, the "highest detection rate" driver sentence and the KPI. Heatmap cells show `positive/tested`; toxin bars list every count in the tooltip and an sr-only list. The count is the exact `positive_count` the API sends on each heatmap cell.
- KPI "Highest-risk commodity": highest `positive_pct` among groups with n >= 5; ties go to the larger n, then the name; none qualifying shows a dash and "Not enough samples".
- Filters: Commodity and Region are multi-select (checkboxes plus an All action, applied at once, the popover stays open). Label: one value shows itself, more show the field name plus a count badge. `region`, `province` and `sub_type` repeat in the URL and the API call (sorted, trimmed, deduplicated). Clicking a province on the map toggles it in the list and keeps Region; selected provinces show as removable `.db-tag` chips in the filter card.
- Footer: `Last updated dd/mm/yyyy HH:mm` (Asia/Bangkok) from the dashboard query's `dataUpdatedAt`. The Environmental footer shows the API weather `window` (`dd/mm/yyyy – dd/mm/yyyy`, plus "capped at N days" when `capped`) and falls back to the reading dates when `window` is absent.

Page order: Dashboard Filters, Public Health Risk Summary, KPI Summary, Environmental, Geography, Analytics, then the footer line. Filters apply on change (URL-synced); only the two date fields keep a draft so an inverted range shows an alert instead of applying. `riskSummary.ts` holds the risk-driver sentences and the risk-level catalog above. The KPI card has no trend pills, EU or above-threshold tile because the API carries no previous-period or threshold data. Sample export sits in the KPI card header.

Run `bun run build`, `bun run lint` and `bun run test` from `frontend/`.
