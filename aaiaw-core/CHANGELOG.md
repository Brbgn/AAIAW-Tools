# AAIAW Core changelog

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
