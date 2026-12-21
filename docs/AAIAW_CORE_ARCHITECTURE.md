# AAIAW Core: architecture and delivery plan

Status: historical Batch 1 architecture baseline. See the [Batch 10 release-readiness audit](AAIAW_CORE_RELEASE_AUDIT.md) for implementation status and outstanding gates.
Audit baseline: main at 6eeadf4fcd18314624f22a315db3e8791da269b7.
At the baseline, Core was not yet implemented. This document retains the original architecture decisions and planned gates.

## Purpose and boundaries

AAIAW Core is a versioned, reusable internal library and application-building framework for free, installation-free educational business tools. It is not a new server, hosted database, executable, mandatory AI service or user-facing episode. New Studios consume only the modules they need. Each release bundles a fixed Core version; existing tools continue working as published. Corporate approval is required for real business data even when processing locally.

## Batch 1 repository audit

| Existing asset | Reuse candidate / implication |
| --- | --- |
| [Excel Detective](../03-Excel-Difference-Detective/index.html) | Extract and adapt tested CSV delimiter/quote parsing, bounded XLSX XML reading, lazy worksheet selection, safe CSV escaping and normalization. Current parsing/comparison is coupled to the application, not an independent library. Existing limits: 25 MiB input, 32 MiB XML entry, 125,000 rows and 201 columns. Revalidate limits for aggregate memory and decompression. Preserve leading-zero identifiers and distinguish unavailable formula results from blanks. |
| [Excel regression suite](../03-Excel-Difference-Detective/tests/browser.cjs) | Reuse fixture patterns and known demo counts (6 additions, 4 removals, 8 changed records, 11 changed fields); keep existing tests unchanged. |
| [SOP Kit](../04-SOP-Knowledge-Kit/index.html) | Reuse search normalization and accessible catalog patterns; retain fictional evidence and document governance. Static Office downloads are not a document generation engine. |
| [Meeting Tracker](../05-Meeting-Intelligence-Tracker/index.html) | Reuse concepts for backup validation, localStorage conflict detection, human review, schema/version checks, history and safe CSV export. Do not copy domain-specific workspace rules into generic Core. |
| [Starter template](../development/templates/application-starter/README.md) and [design system](DESIGN_SYSTEM.md) | Extend existing starter in place or add a Core-specific variant alongside it. Keep tokens, accessibility, offline and release requirements. Avoid a competing root template. |
| [Registry](../development/config/apps.json), [repository map](REPOSITORY_MAP.md), [packaging](../development/release/package.py) | New public demos follow numbered episode convention and registry-driven publication. Core itself remains infrastructure, not an episode. The packager takes already-built standalone HTML and produces checksummed assets; it does not compile source. The collection ZIP includes only released apps and selected reader resources. Review the build order and runtime SBOM when distributing another Core-powered episode. |
| [Browser harness](../development/tests/browser-harness.cjs), [validation workflow](../.github/workflows/validate.yml), [quality workflow](../.github/workflows/quality.yml) | Reuse node:test, Playwright Chromium/Firefox/WebKit matrix, HTTP and WebSocket blocking, selected accessibility rules, registry checks, quality reports and PR preview artifacts. Add dedicated Core unit and build reproducibility checks; existing npm test loads registered app tests only. |
| [Performance budgets](../development/config/performance-budgets.json) | Existing thresholds measure synchronous Excel comparison only, not Core parsing or end-to-end memory. Preserve them; establish independent Core budgets from actual benchmark results. |
| [Third-party notices](policies/THIRD_PARTY_NOTICES.md) | Existing JSZip 3.10.1 and bundled pako notices must be retained for reused vendor code. Notice text now refers to the canonical Episode 03 Excel path. Exact embedded pako version is not independently verified. |
| [Root instructions](../AGENTS.md), [privacy](PRIVACY.md), [development guide](DEVELOPMENT_GUIDE.md) | Extend current controls, preserve published paths, no unapproved network/retention, fictional data only, no silent data destruction or unsupported test claims. |

Observed baseline: main is protected. GitHub Actions reported successful AAIAW validation, quality, CodeQL and Pages deployment for the audited commit. These are historical CI results, not tests independently executed by this audit. No TypeScript compiler or bundler is declared in the inspected root package.json; existing pinned dependencies are development/test tooling. No existing Core directory was present in the recursive main tree. Full browser execution, independent third-party source/license verification, and exact branch protection rule inspection are deferred. The audit inspected the tree, documentation, relevant application function inventories, and selected test/packaging source; it is not an exhaustive code security audit.

## Architecture decisions (proposed)

- AD-01: Keep a single repository and MIT license for original code. Add aaiaw-core/ with src/, tests/, fixtures/, docs/ as needed; avoid a separate repo or public npm distribution until justified. Follow the existing starter and episode naming convention.
- AD-02: TypeScript for typed contracts, ordinary browser JavaScript output and HTML/CSS. Use Node 22+ and the existing Python tooling only during development. Select and pin the minimum compiler/bundler dependencies in Batch 2 after license, security and compatibility checks. Avoid duplicating build stacks; use the root lockfile if practical.
- AD-03: Pure data functions independent of DOM and storage wherever practical. Isolate browser adapters for File/Blob, parsing XML, storage, downloads, rendering and optional workers. Dependency flow: contracts/utilities -> import/transform/validation/formula/analytics -> workflow -> application adapters/UI. No module imports a Studio.
- AD-04: Local-first, no backend, telemetry, mandatory API key or external runtime dependencies. Bundle code/fonts/assets locally, avoid CDNs, service workers and remote module imports for standalone builds. Do not assume file:// IndexedDB persistence or worker support. Use capability detection and an in-memory/manual backup fallback.
- AD-05: Prefer one deterministic generated standalone index.html per registered Core-powered episode, suitable both for Pages and downloaded file://. Store source separately and clearly mark generated output. CI rebuilds from locked dependencies and fails on stale output before publishing. Avoid runtime eval, dynamic remote imports and unsafe HTML rendering; use hash-based CSP where feasible, connect-src none, default-deny policies and explicit asset allowances. Inline code required by standalone output is not itself proof of safety.
- AD-06: Pin embedded Core version and dependency versions in each built app; never update old released files silently. Keep collection, episode, Core and profile schema versions separate. Pre-1.0 Core minor releases may have documented breaking changes; migrate explicitly and test old profiles/backups before claiming compatibility. Stamp build provenance without nondeterministic timestamps in build output.
- AD-07: Start with deterministic heuristics, not AI. Suggest mappings with reasons; require explicit confirmation of units, dates, grain, join keys and metric semantics. Never treat a fuzzy match as evidence that metrics are equivalent.
- AD-08: Scope v0.1 to a usable import/mapping/transform/validation proof, with a thin interactive demo developed alongside it. No full performance platform or arbitrary formula language in v0.1. A working Friday milestone is conditional on testing, not a deadline guarantee.

## Core contracts

All contracts below are design targets; names and signatures may change during Batch 2 before implementation. Define discriminated types and stable diagnostic codes, avoid implicit coercion, and version persisted representations separately from package versions.

- Dataset: opaque dataset ID, source label, sheet, source row numbers, stable column IDs independent of displayed headers, raw cell representation, typed value and explicit missing/invalid/unavailable status, column metadata (type/unit/locale), declared grain, and provenance. Preserve original values and identifiers as text where configured. Do not silently drop duplicate header names or merged header structures.
- Result<T>: successful output and structured warnings, or explicit errors with code, location, severity and safe message; distinguish cancellation from failure. Diagnostics may contain sensitive values: keep local, avoid external logging, and default exports to redacted metadata when appropriate.
- ImportProfile: schema version, format, sheet/header selection, mappings by stable column identity plus observed header signature, type/unit conversions, date and numeric locale, exclusions and transformation steps. Detect reordered/added/removed or changed fields; flag ambiguous drift and require re-confirmation. No source records in reusable profile exports.
- MetricDefinition: metric ID/name, unit, direction, target (optional by group/period), weight, aggregation method, numerator/denominator where applicable, required grain, missing/zero-denominator policy and precision. No implied equal weight; unavailable inputs do not become zero. Do not silently average ratios without valid denominators or sum overlapping aggregates. Show calculation lineage and population.
- WorkflowDefinition: ordered, versioned and validated allowlisted operations with explicit inputs/outputs and parameter schemas; deterministic execution, dry run and previews where useful. No arbitrary scripts, remote URLs, macros or eval.
- StorageEnvelope: app namespace, schema version, Core compatibility metadata, revision, payload and integrity/validation metadata. Explicit opt-in persistence, schema migration and atomic replacement; export/import backup with validation, preview and destructive-action confirmation. No claim of encryption or secure deletion.

| Module | Responsibility / proposed API | Dependencies |
| --- | --- | --- |
| Import | inspect(file), readSelection(selection, options): bounded CSV/TSV, JSON tabular arrays, XLSX worksheets; unsupported formats fail clearly | contracts, browser adapters |
| Mapping | suggest(dataset, schema), confirm(profile), checkDrift(profile, dataset) | contracts, import metadata |
| Transform | apply(dataset, steps): select/filter/sort/join/group/pivot/unpivot with preview, row counts, provenance and explicit cardinality | contracts |
| Validation | validate(dataset, schema): required fields, duplicates, types, key uniqueness, limits, domain constraints | contracts |
| Formula | evaluateMetric(definition, dataset): allowlisted operators/functions, parse to AST, cap complexity, no executable user code | contracts, validation |
| Analytics | aggregate/rank/percentile/trend; declared grouping, sample size, ties and missing policy | contracts, formula |
| Storage | save/load/list/delete/exportBackup/restore with revision/schema checks and browser fallback | contracts, browser adapters |
| Privacy | shared policies, retention controls, safe rendering and export safeguards; enforcement also in CSP and test harness | contracts, adapters |
| UI | accessible form/table/wizard components and design tokens | contracts, browser DOM |
| Charts | interactive charts with accessible table equivalents and bounded rendering | contracts, UI |
| Export | safe CSV, supported XLSX and printable reports; later DOCX/PPTX if tested | contracts, privacy |
| Workflow | validate/run/preview a sequence of typed operations with cancellation and per-step diagnostics | data modules |

The formula/KPI layer is domain-independent; business definitions and UI live in the Studio. Advanced Excel formulas, macros, password-protected workbooks, arbitrary binary formats, and full fidelity Office generation are not supported merely by accepting an XLSX file. Document unsupported input clearly.

## Security, privacy and resource controls

Threats: malformed/oversized files, ZIP expansion and XML parsing abuse, misleading mapping, duplicate joins, formula injection, malicious imported strings/objects, accidental data persistence, dependency compromise, network exfiltration and resource exhaustion. Protect identifiers against number coercion, restrict ZIP entries and expansion cumulatively, reject external workbook relationships/unsafe paths, never execute spreadsheet formulas or macros, cap nesting/cells/rows/columns/output and transform fan-out, and fail safely before allocating unbounded memory. Validate input schema, protect object key handling, render as text, neutralize spreadsheet formula triggers, avoid exposing raw data in logs, and require explicit destructive-action confirmation. Keep backups local and user-controlled. Test privacy guard positive controls; test actual offline artifact with network disabled and check no remote requests. No security certification or approval implied.

## Verification and release gates

1. Preserve all existing CI checks, app URLs, release names, demo counts, fixtures and published assets. No migration of old tools required for v0.1.
2. Unit tests for pure modules (including failure paths), TypeScript type check, pinned deterministic build, stale-artifact check, dependency audit and license review including bundled runtime SBOM. Add Core-specific jobs to existing CI rather than a parallel governance stack.
3. Fixtures: synthetic XLSX/CSV/TSV/JSON; multiple sheets, header rows 1 and 5, duplicate/blank headers, quoted multiline CSV, separators and BOM, decimal comma/point, ambiguous dates, Excel serial date systems, leading-zero identifiers, missing and cached formula values, malformed ZIP/XML/JSON, oversized inputs and cross-industry layouts. No confidential records.
4. Mapping fixtures: same metric under different names, similar names with different meanings, direct percentage versus numerator/denominator, schema drift and unconfirmed mappings. Explicit key selection; verify join cardinality and report unmatched/duplicate rows. Tests must demonstrate weighted ratios differ correctly from mean of percentages.
5. Browser tests: local HTTP and downloaded file://, Chromium/Firefox/WebKit, manual Chrome/Edge on an ordinary corporate laptop if authorized; keyboard, responsive layout, storage unavailable/quota errors and no-network operation. Test workflow outputs independently against hand-calculated expected results.
6. Benchmark import, normalization, join and rendering independently plus end-to-end. Use 1k/10k/25k initially and 100k rows as opt-in stress fixture (1m exploratory only, not a supported limit). Measure time and memory where measurable, cancellation responsiveness and artifact bytes. Initial resource caps follow or are more conservative than existing app limits until measured. Set budgets from real runner measurements, not invented performance claims.
7. For public release: update registry, generated catalog, tests, notices, SBOM, per-app changelog, collection manifest deliberately, screenshots, release hashes and deployment verification. Require review and green applicable CI before merge. A failed gate blocks release.

## Delivery batches and exit criteria

| Batch | Scope | Exit criteria |
| --- | --- | --- |
| 1 | Audit and architecture | Reviewable architecture document, baseline and risk register; no application changes. |
| 2 | Foundation | Core folder, contracts, pinned toolchain, build/test scripts, CI gates, template variant, AGENTS guidance; deterministic empty demo builds; old app tests pass. |
| 3 | Import | Bounded XLSX/CSV/TSV/JSON selection, raw values, diagnostics and fixtures; no formula execution; file:// and network-blocked tests. |
| 4 | Mapping | Header selection, stable column IDs, suggestion explanations, confirmed profiles, explicit types/locale/units, drift checks; ambiguous cases require confirmation. |
| 5 | Transform/validation and v0.1 demo | Bounded select/filter/sort/join, duplicate/missing diagnostics, mapping reuse, preview and safe CSV export; add group/pivot/unpivot only if tested. Thin browser demo proves pipeline on at least three synthetic layouts; reproducible output and offline checks. |
| 6 | Formula/KPI/analytics (v0.2) | Safe constrained expressions, explicit ratios/aggregation, weights, rankings, targets and edge-case tests; no silent invalid results. |
| 7 | Storage/privacy (v0.2) | Opt-in local project storage, validated backup/restore, deletion, migration, conflict/quota handling and offline fallback. |
| 8 | UI/charts/export (v0.3) | Shared accessible components, dashboard, charts, CSV/XLSX and print as verified; advanced Office formats deferred. |
| 9 | Workflow and first Performance Studio | Versioned reusable pipelines, preview, export, cancellation and reproducible configurable KPIs across fictional sectors. |
| 10 | Audit and release | Security, dependency/license/SBOM, cross-browser, privacy, regression and measured benchmarks; documentation and real screenshots; only label v1.0 when stable contracts are proven by apps. |

Friday milestone: a reviewed v0.1 demo if batches 2-5 and applicable CI gates pass. Otherwise present architecture/progress accurately, without announcing unimplemented features. A release must not be forced to meet a social post date.

## Open decisions and risks

- Confirm actual compiler/bundler and dependency approvals in Batch 2 before adding packages; evaluate extracting existing parser versus using an audited library, including license and XLSX coverage.
- Define generated artifact tracking strategy with packaging and catalog scripts; ensure no source/vendor duplication or unnoticed stale build.
- Confirm next episode number and branding before registering a public demo; avoid repurposing existing published episodes.
- Core's file:// storage behavior, browser policy restrictions and practical workload limits require empirical tests. A locked-down corporate device may block local HTML, GitHub Pages or data use.
- Existing runtime SBOM is hardcoded and dependency versions/paths require attention before any new bundled dependency; npm development SBOM does not cover embedded vendor code.
- Multi-user sync, access controls, shared database, enterprise authentication and background processing are out of scope. No actual TP/Booking.com data or proprietary materials needed.

## Approval and change control

Batch 1 is documentation only; do not modify current applications, registry, release manifest, dependencies or published output. Maintainer reviews the PR and applicable CI before merging. For Batch 2, read this plan and current root instructions, implement only the agreed foundation, report changed files and exact test outcomes, and stop for review. Each later batch is independently reviewed; revise architecture deliberately when implementation evidence changes assumptions.
