# AAIAW Core

Status: 0.0.2 import engineering preview (Batch 3), not a public release or a working data Studio. Read the [architecture and delivery plan](../docs/AAIAW_CORE_ARCHITECTURE.md) and root [development instructions](../AGENTS.md).

Core is an internal, reusable TypeScript library for local-first AAIAW browser tools. The foundation defines typed dataset, diagnostic, mapping, metric, workflow and storage contracts; provides result helpers; and generates a standalone engineering demo. Contracts are design boundaries, not runtime schema validation. CSV, TSV, JSON and XLSX raw-table import is implemented; mapping, transformations, analytics and persistence are not yet implemented.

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

Core version 0.0.2 is independent of collection and episode versions; 0.x contracts may change with explicit documentation. Version constants and package metadata must agree. Pin the embedded version in each consuming app. Do not silently migrate legacy tools. Tests cover pure helpers, deterministic HTML assembly, CSP hashes, raw import and offline preview behavior, not enterprise security certification or corporate approval.

## Import behavior and limits

Use inspectFile(file, options) and then session.readSelection(sheetId). RawTable carries source row and column coordinates, raw values, cell status, XLSX type/style index, cached formula metadata, JSON object keys and workbook date system. No header or KPI interpretation is performed. CSV/TSV preserve text including leading zeros and decimal commas; UTF-8 and BOM-marked UTF-16 are supported. Auto delimiter selection is heuristic; choose the delimiter explicitly if needed. JSON accepts only flat arrays of objects or row arrays, uses browser number precision and standard JSON duplicate-key semantics; encode exact IDs/decimals as strings. XLSX accepts standard worksheets, lists hidden sheets, reads selected worksheet XML on demand, preserves numeric XML lexemes, and reports unavailable formula caches and error cells. It does not evaluate formulas or interpret number/date formatting. Display-only Excel formatting such as numeric zero padding is not reconstructed. XLS, XLSM, protected files, nested JSON and nonstandard workbook structures are unsupported.

Conservative engineering limits: 10 MiB input, 25,000 source rows, 201 columns, 500,000 populated/raw cell positions, 262,144 characters per field, 24 MiB cumulative workbook XML per selected read, 2,000 archive entries and 100 sheet definitions. These are safety ceilings, not performance guarantees. Files are processed in memory; parsing is currently synchronous for text and portions of XML and may temporarily block the UI. Abort signals prevent stale async results; responsive worker-based cancellation and workload benchmarks are future work. No real operational data should be used in the preview.

The existing bundled JSZip/pako code is extracted at build time from Episode 03, avoiding a second vendored copy. The foundation preview is a CI artifact only, not a collection release asset. Review runtime SBOM coverage before registering a public Core-powered episode. 

Batch 4 adds header selection, semantic mapping, confirmed reusable profiles and schema drift detection.
