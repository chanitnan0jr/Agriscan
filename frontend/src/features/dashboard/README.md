# Laboratory surveillance dashboard

`/dashboard` exposes the internal lab view. The authorized session requires `dashboard:view_internal` and a scope of `own_samples` or `lab_all_samples`. Go computes the aggregates. The page validates the v2 payload and the returned scope, and separates the query cache by account and scope. Guest access prompts sign-in while the Public Snapshot v2 publisher is being developed.

- `DashboardPage` composes the workspace, date and location filters, KPI strip, regional map, tables, heatmap, and weather. URL criteria represent the applied filters. Map and ranking links share the province drill-down.
- `dashboardApi.ts` validates Dashboard and Weather v2 data at the boundary with Zod. The Weather request and its retry are independent of the headline data.
- `DashboardGeography` adapts the legacy regional map and ranking from `a660f88266f2`. The source geometry is [Thailand GeoJSON](https://github.com/apisit/thailand.json) and [licensed under MIT](assets/LICENSE-thailand.txt). The asset contains only boundaries. The ranking still lists provinces whose names can't be matched to a boundary.
- `DashboardAnalytics` adapts the Legacy commodity and mycotoxin breakdown, regional matrix, and co-contamination view using the aggregate counts and percentages from Go. Combinations and pair counts are exposed in keyboard-accessible disclosures.
- Export sample records links to the existing Export workspace with the current filters. The action requires `sample:export_records`. Dashboard summary files and public downloads are tracked in the [export plan](../../../../doc/plans/export-home-dashboard-samples.md).

Use `bun run test` from `frontend/` for the API, filter, UI and route tests.
