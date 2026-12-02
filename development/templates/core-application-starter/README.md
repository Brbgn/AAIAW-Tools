# Core-powered application starter

Use alongside the [existing episode starter](../application-starter/README.md), not instead of its publication, privacy and testing checklists.

The reference source is [Core's foundation demo](../../../aaiaw-core/demo/template.html), with [typed boot code](../../../aaiaw-core/demo/boot.ts) and [style tokens](../../../aaiaw-core/demo/style.css). It builds through the [standalone builder](../../../aaiaw-core/scripts/standalone.mjs). The demo is intentionally not an episode.

For a new Studio: define the business problem, select required Core modules, create a separate source entry point and explicit compiler file list using the reference tsconfig, and call buildStandalone with trusted compiled source and CSS. Keep application-specific logic in that entry point. Add fictional fixtures, unit and browser tests and a clear privacy notice. Build an offline index.html and check the exact embedded Core version. Before registering any public episode, extend deterministic artifact checks and packaging for its generated file, then follow the existing registry-driven release process. Do not publish the foundation demo itself.
