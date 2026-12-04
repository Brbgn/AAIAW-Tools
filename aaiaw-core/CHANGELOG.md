# AAIAW Core changelog

## 0.5.0

- Add weekly report runbook creation and validation for Studio. The runbook format is separate from project backups.

## 0.4.2 (Episode 06 public preview)

- Fix theme action text in both directions and add a public Studio entry screen.
- Build the public standalone artifact from pinned Core and enforce byte-for-byte synchronization in CI. Core API remains pre-1.0.

## 0.4.1 (release-readiness candidate)

- Harden metric policies, ratio scaling, XLSX text decoding/expansion limits and CSV output bounds.
- Clear stale reference/recipe context on project restoration and stale references on fictional examples.
- Add synthetic workload benchmarks, screenshot/workbook evidence, checksummed review package and release audit. Public registration remains subject to review.

## 0.4.0 (workflow and Studio candidate)

- Add validated allowlisted recipes, bounded deterministic execution, validation gates, step traces and cooperative cancellation.
- Integrate workflow previews, explicit application, recipe import/export, example KPI configuration and three fictional sector datasets.
- Generate standalone Performance Management Studio candidate alongside Core preview; extend CI artifact and regression tests. No public release yet.

## 0.3.0 (visualization and export candidate)

- Add shared report models, accessible chart/table rendering, dashboard cards and session theme selection.
- Add bounded typed XLSX export using the existing JSZip bundle, and browser dashboard printing.
- Add report, XML safety and offline workbook round-trip regression tests. No public release yet.

## 0.2.1 (storage candidate)

- Add opt-in IndexedDB and session-only project storage, validated snapshots and atomic revision checks.
- Add explicit save/load/delete, backup review and restore, with bounded collection and clear privacy warnings.
- Add unit and browser tests for backup validation, conflicts and offline use. No automatic history or public release.

## 0.2.0 (analytics candidate)

- Add configurable metrics, explicit grain and grouping, paired ratio aggregation, safe arithmetic expression trees, targets and weighted scorecards.
- Add competition ranks, linear percentiles and descriptive IQR flags, with unavailable-value handling.
- Extend the engineering preview and regression tests; storage, richer formula UI and public release remain out of scope.

## 0.1.0 (data pipeline candidate)

- Add bounded, immutable selection, filtering, stable sorting, explicit deduplication and controlled joins with lineage and match counts.
- Add status/required/key quality reports and formula-protected normalized CSV export.
- Extend the in-memory demonstration to validate, transform, join and export mapped files; add three-layout and end-to-end regression tests.
- No public episode, release manifest change, KPI aggregation or persistent storage yet.

## 0.0.3 (mapping preview)

- Add header selection, stable source column identifiers, explainable mapping suggestions and custom target fields.
- Normalize explicitly selected types, numeric conventions, percentage inputs and dates while retaining original values and diagnostics.
- Add validated reusable JSON profiles, strict header drift detection and a browser mapping preview. No KPI aggregation or persistent storage yet.

## 0.0.2 (import preview)

- Add bounded raw CSV, TSV, flat JSON and XLSX import, lazy worksheet selection, source positions and explicit diagnostics.
- Reuse the existing licensed JSZip bundle in the engineering preview.
- Add file selection, raw preview and synthetic regression cases; mapping and KPI logic remain out of scope.

## 0.0.1 (engineering foundation)

- Introduce strict TypeScript data contracts and discriminated result helpers.
- Add a deterministic standalone HTML builder with hash-based CSP and an engineering demo.
- Add unit and cross-browser hosted/offline smoke tests, integrated with existing validation.
- No file import, KPI calculation, storage or public Studio yet.
