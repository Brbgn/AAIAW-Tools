# AAIAW Core

Status: 0.1.0 candidate engineering preview (Batch 5), not a public release or a working data Studio. Read the [architecture and delivery plan](../docs/AAIAW_CORE_ARCHITECTURE.md) and root [development instructions](../AGENTS.md).

Core is an internal, reusable TypeScript library for local-first AAIAW browser tools. The foundation defines typed dataset, diagnostic, mapping, metric, workflow and storage contracts; provides result helpers; and generates a standalone engineering demo. Contracts are design boundaries, not runtime schema validation. Raw import, confirmed mapping, bounded transformations, validation and CSV export are implemented. KPI calculations, analytics, persistent storage and reusable workflow execution are not yet implemented.

## Maintainer commands

From the repository root, using Node 22+:

```sh
npm ci --ignore-scripts
npm run core:check
npm run core:browser
```

Install the Playwright browser first using the existing root development guide. Set BROWSER=chromium, firefox or webkit as usual. The Core compiler is pinned in the root package lock (TypeScript 5.8.3, Apache-2.0, development only). No executable or new npm runtime package is delivered to users. The preview bundles the existing Excel Detective JSZip 3.10.1 script, including JSZip/pako attribution.

The TypeScript compiler emits a single classic script from an explicit ordered file list. This intentionally uses an internal AAIAWCore namespace for the first standalone target, avoiding a bundler dependency or runtime module loader. Pure Core sources must not depend on app DOM or storage; browser adapters and demos remain separate. Evaluate ES module bundling if later module selection or code size requires it. No arbitrary user code execution is supported.

`npm run core:build` produces ignored files in aaiaw-core/.build/, including index.html. Open that HTML directly in a supported browser or serve it locally. It contains bundled JS/CSS, the existing licensed JSZip script, hash-based CSP and no external calls. CI verifies the preview using the existing three-browser matrix and attaches a Chromium build preview. The foundation is not registered in apps.json; no changes to published episode URLs or release manifest.

The same standalone builder can package trusted app source in later episodes. See the [Core-specific starter guide](../templates/core-application-starter/README.md). Generated artifacts must not contain confidential data or timestamps that break deterministic builds. Never pass imported records into the build system.

## Versioning and limits

Core version 0.1.0 is independent of collection and episode versions; 0.x contracts may change with explicit documentation. Version constants and package metadata must agree. Pin the embedded version in each consuming app. Do not silently migrate legacy tools. Tests cover pure helpers, deterministic HTML assembly, CSP hashes, raw import and offline preview behavior, not enterprise security certification or corporate approval.

## Import behavior and limits

Use inspectFile(file, options) and then session.readSelection(sheetId). RawTable carries source row and column coordinates, raw values, cell status, XLSX type/style index, cached formula metadata, JSON object keys and workbook date system. No header or KPI interpretation is performed. CSV/TSV preserve text including leading zeros and decimal commas; UTF-8 and BOM-marked UTF-16 are supported. Auto delimiter selection is heuristic; choose the delimiter explicitly if needed. JSON accepts only flat arrays of objects or row arrays, uses browser number precision and standard JSON duplicate-key semantics; encode exact IDs/decimals as strings. XLSX accepts standard worksheets, lists hidden sheets, reads selected worksheet XML on demand, preserves numeric XML lexemes, and reports unavailable formula caches and error cells. It does not evaluate formulas or interpret number/date formatting. Display-only Excel formatting such as numeric zero padding is not reconstructed. XLS, XLSM, protected files, nested JSON and nonstandard workbook structures are unsupported.

Conservative engineering limits: 10 MiB input, 25,000 source rows, 201 columns, 500,000 populated/raw cell positions, 262,144 characters per field, 24 MiB cumulative workbook XML per selected read, 2,000 archive entries and 100 sheet definitions. These are safety ceilings, not performance guarantees. Files are processed in memory; parsing is currently synchronous for text and portions of XML and may temporarily block the UI. Abort signals prevent stale async results; responsive worker-based cancellation and workload benchmarks are future work. No real operational data should be used in the preview.

The existing bundled JSZip/pako code is extracted at build time from Episode 03, avoiding a second vendored copy. The foundation preview is a CI artifact only, not a collection release asset. Review runtime SBOM coverage before registering a public Core-powered episode. 

## Confirmed mapping and profiles

Core exposes suggestHeaderRows, getHeaderLayout, suggestMappings, createImportProfile, validateImportProfile, decodeImportProfile, checkProfileDrift and applyImportProfile. Header hints inspect up to 30 source rows. Select the actual header row or 0 for positional/headerless data. JSON object keys are fixed headers. Duplicate or blank headings retain distinct positional column IDs; merged/multilevel headings are not automatically reconstructed.

Applications define target fields and aliases, not Core. Name suggestions use exact normalized names/aliases, overlapping tokens and bounded spelling similarity; ties remain ambiguous. They are advisory, not AI or proof of KPI semantics. Confirm mappings, source columns, types, units and conventions before normalization. The demonstration includes contact center, sales, logistics and arbitrary custom fields. Source and target mappings must be distinct; required target fields must be mapped. Limits: 100 target fields, 512 characters per header, 512 Ki characters per profile, 500,000 normalized cell positions.

Supported conversions: text (preserve leading-zero text IDs), unchanged raw values, explicit numeric decimal-dot (1,234.56) or decimal-comma (1.234,56) conventions, boolean true/false or 1/0, ISO date, explicit day/month/year or month/day/year, XLSX serial dates using the workbook date system (reject fictitious 1900-02-29 and fractional days), nonnegative numeric duration in explicitly chosen seconds/minutes/hours. Excel numeric XML uses decimal dot regardless of text locale. Numeric output is JavaScript number precision; unsafe integer results are rejected, but arbitrary exact decimal arithmetic is not implemented. Percentage input is explicit: number/points unchanged, percent text 89% becomes 89, fraction 0.89 becomes 89; the two conversions require unit %. No implicit percentage scaling, grouping grain or metric interpretation. Original values and source row positions are retained; invalid or unavailable values do not become zero. Blank/missing values remain distinct from invalid values. Units are labels, not automatic conversions. Excel display formatting is still not reconstructed.

Save the confirmed profile as JSON, or copy its text and paste it into the preview with another export. Profiles contain configuration and headings, not record rows; headers may nevertheless be sensitive. The imported profile is validated, copied and checked for exact format, sheet, delimiter, date system, header row and ordered header signature. Changed headers, additions, removals and reordering require review. The preview loads valid matching profiles for explicit reconfirmation; it never automatically applies them. Same-name semantic changes and headerless positional drift cannot be detected from headings alone, so review each recurring export. Profiles do not yet support saved row exclusions or arbitrary transformation steps. No browser persistence is added.

## Transformation and validation

The normalized dataset is the common interface. selectColumns, filterRows, sortRows, deduplicateRows and joinDatasets return new working datasets without mutating the input. All operations check structural and size limits. Use explicit typed filter values, exact case-sensitive equality and text containment; numeric values are compared as numbers, dates as normalized ISO text. Non-value cells do not participate in ordinary predicates and sort last in either direction. Stable sorting preserves tie order. Deduplication uses exact typed composite keys (up to ten columns), with an explicit first/last policy; missing, blank, invalid and unavailable keys remain in the output and are reported.

Join modes are left and inner; support one-to-one and many-to-one only. Key types and units must match, duplicate right keys reject the operation, and one-to-one also rejects duplicate left keys. No blank-key matching, implicit coercion or many-to-many fan-out. Output contains all left fields plus right non-key fields prefixed right_, with collision checks. Counts reconcile matched/unmatched rows on both sides. Joined rows retain source origins; CSV currently exports the left source row, not full lineage. Confirm matching business meaning and review unmatched rows before use. The preview can pin a reference dataset in memory while importing another file; clear it or reload to remove it. No storage is used. Filtering, sorting, selecting and joins are limited to 25,000 rows, 201 columns and 500,000 output cells. Advanced group, pivot/unpivot, full outer joins and reusable transformation profiles are deferred.

validateDataset returns per-column status totals, required-field issues, duplicate group/row/excess counts and unusable keys. It does not repair or delete records. Use the quality report before and after each operation. exportDatasetCsv creates quoted UTF-8 BOM CSV with optional source-row and status columns. Invalid/missing/unavailable values export as blank; status columns distinguish them. Formula-like strings are prefixed with an apostrophe to reduce spreadsheet injection risk; signed numeric values remain numbers. CSV does not preserve spreadsheet types or Excel formatting, and spreadsheet applications may coerce IDs. Raw values and complete lineage are not exported by this CSV adapter. Output is bounded to 32 Mi characters (not bytes). No XLSX export yet.

The candidate preview demonstrates import -> map -> validate -> transform -> export. Unit tests cover three distinct fictional input layouts with the same normalized metrics, and browser tests exercise the offline pipeline and reference join. It is not a registered public episode or collection release. Batches 6-10 remain necessary for configurable KPIs, persistence, expanded UI/exports, workflows and final release audit. The 0.1.0 candidate is ready for review only after applicable CI passes.
