# AAIAW Core

Status: 0.0.1 engineering foundation (Batch 2), not a public release or a working data Studio. Read the [architecture and delivery plan](../docs/AAIAW_CORE_ARCHITECTURE.md) and root [development instructions](../AGENTS.md).

Core is an internal, reusable TypeScript library for local-first AAIAW browser tools. The foundation defines typed dataset, diagnostic, mapping, metric, workflow and storage contracts; provides result helpers; and generates a standalone engineering demo. Contracts are design boundaries, not runtime schema validation. Import, mapping, transformations, analytics and persistence are deliberately unimplemented until their respective batches.

## Maintainer commands

From the repository root, using Node 22+:

```sh
npm ci --ignore-scripts
npm run core:check
npm run core:browser
```

Install the Playwright browser first using the existing root development guide. Set BROWSER=chromium, firefox or webkit as usual. The Core compiler is pinned in the root package lock (TypeScript 5.8.3, Apache-2.0, development only). No new runtime library or executable is delivered to users.

The TypeScript compiler emits a single classic script from an explicit ordered file list. This intentionally uses an internal AAIAWCore namespace for the first standalone target, avoiding a bundler dependency or runtime module loader. Pure Core sources must not depend on app DOM or storage; browser adapters and demos remain separate. Evaluate ES module bundling if later module selection or code size requires it. No arbitrary user code execution is supported.

`npm run core:build` produces ignored files in aaiaw-core/.build/, including index.html. Open that HTML directly in a supported browser or serve it locally. It contains only bundled first-party JS/CSS, hash-based CSP and no external calls. CI verifies the preview using the existing three-browser matrix and attaches a Chromium build preview. The foundation is not registered in apps.json; no changes to published episode URLs or release manifest.

The same standalone builder can package trusted app source in later episodes. See the [Core-specific starter guide](../templates/core-application-starter/README.md). Generated artifacts must not contain confidential data or timestamps that break deterministic builds. Never pass imported records into the build system.

## Versioning and limits

Core version 0.0.1 is independent of collection and episode versions; 0.x contracts may change with explicit documentation. Version constants and package metadata must agree. Pin the embedded version in each consuming app. Do not silently migrate legacy tools. Current tests check pure helpers, deterministic HTML assembly, CSP hashes, and the smoke interaction, not production file processing, security certification or corporate approval.

For Batch 3, add bounded CSV/TSV/JSON/XLSX adapters with explicit diagnostics, original cell provenance and synthetic fixtures. Validate runtime data before trusting any of these contracts.
