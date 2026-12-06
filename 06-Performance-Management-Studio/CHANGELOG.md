# Performance Management Studio changelog

## 1.1.1

- Adds an extractable ZIP alongside the original generated standalone HTML. The installed collection uses that same Studio build. Embedded Core 0.5.0, project backups, runbooks and calculations are unchanged.

## 1.1.0

- Bundle one reviewed KPI recipe and mapping in a local report runbook. Preview the next export with layout and KPI meaning checks without changing the working project.

## 1.0.2

- Save and restore valid KPI settings even before calculating. Do not save stale results; explain when unfinished settings block saving or backing up.

## 1.0.1

- Keep KPI settings when sorting, filtering or deduplicating rows. Clear old results until the user calculates again.
- Explain what working backups restore and which source files, references and recipes they leave out.
- Use the shared light/dark theme and keep the embedded AAIAW Core API at 0.4.2.

## 1.0.0

- Release Performance Management Studio without the preview label. The public path and offline filename are unchanged.
- Keep the audited data workflow and export behavior from the previous release, with AAIAW Core pinned at 0.4.2.

## 0.1.0 (first public preview)

- Integrate AAIAW Core 0.4.2 import, mapping, transformation, validation, analytics, project storage, reporting and workflow capabilities.
- Move fictional examples into the entry screen, remove engineering-only build controls, and make the light/dark theme action label update after switching.
- Register the standalone HTML and release screenshot in the collection; add public browser regression and byte-identical build checks.
