# AAIAW #06: Performance Management Studio

[Build a smaller version with your company-approved AI](https://github.com/Brbgn/AAIAW-Tools/blob/main/docs/build-with-ai/06.md)

**Version:** 1.1.1 | **Embedded AAIAW Core:** 0.5.0

[Open the Studio online](https://brbgn.github.io/AAIAW-Tools/06-Performance-Management-Studio/) · [Download standalone HTML](https://github.com/Brbgn/AAIAW-Tools/releases/latest/download/Performance-Management-Studio.html)

Business exports rarely use identical headings, units or file layouts. This free educational browser application lets you review and normalize data, join compatible reports, define metrics, preview repeatable workflows and export results. It requires no account, executable, AI API or runtime installation. Use an approved browser; workplace policy may restrict custom HTML files.

[Download as ZIP](https://github.com/Brbgn/AAIAW-Tools/releases/latest/download/Performance-Management-Studio.zip). Extract it and open its top-level `index.html`. The ZIP and standalone HTML do not require AAIAW installation.

## Start with the fictional examples

1. Open the Studio, choose Contact center, Sales or Logistics, and select Load fictional example.
2. Select Go to workflow preview, then Preview workflow. Inspect the validation trace, metric report, chart and weighted scorecards.
3. For the contact center example, Team A has 10 positive surveys from 12 total (83.33% CSAT) and 38 contacts from 10 hours (3.80 CPH). With the illustrative 80% CSAT target, 5 CPH target, 60/40 weights and 100% achievement cap, Team A's score is 90.40%. Team B has 50% CSAT and 22 contacts / 6 hours (3.67 CPH). Targets are fictional, not business standards.
4. Download the metric Excel report (it contains KPI rows; the weighted scorecard remains in the preview), workflow recipe or CSV. A preview does not apply or save the working data automatically. Apply reviewed workflow result only when desired.
5. Try a different sector example. The example mappings, metrics and targets are preconfigured for the fictional dataset. A real report requires human confirmation.

The hosted Studio shows section links as their panels become available. Open a file to see Map, or use a fictional example to jump into a workflow.

### Run this week’s report (current site)

1. In **Workflows**, preview a recipe with KPIs on the freshly mapped input whose mapped headings are unique and nonblank. Restored projects do not qualify; open and confirm the original export instead. If you have applied manual transformations, reset them and preview again; put any repeatable transformations in the recipe. A recipe that needs a pinned reference cannot be saved as a weekly runbook.
2. Select **Download report runbook**. This configuration file includes one mapping and one recipe, not source rows. It can contain confidential headings and filter values; save it only in an approved location.
3. Next week, open **Weekly report** and choose the runbook and the new export. The saved format, worksheet, header row, ordered headings, delimiter and Excel date system still apply. If the layout changed, review a new mapping in **Import** and create a fresh runbook rather than guessing.
4. Review the mappings, KPI meanings, reporting period and row grain. Matching headers do not tell you whether the definition of a numerator or denominator changed. Confirm the inputs, select **Preview weekly report**, and optionally export the metric rows and counts to Excel.

The weekly report runs locally in its own preview. It never replaces your working dataset or recipe, writes a saved project, or changes the existing backup format. Existing profiles, recipes, and backups remain separate.

## Use your own fictional file

- Choose XLSX, CSV, TSV or flat JSON, select its worksheet and review source rows.
- CSV auto-detection looks for consistent columns so semicolon-separated exports can keep decimal commas in their values. If more than one delimiter fits, select Comma, Semicolon or Tab under **Text delimiter** and check the preview.
- Set the actual header row and map fields, explicit types, units, decimal/date conventions and percentage representation. Save a reusable mapping profile after confirmation.
- Review missing, invalid and unavailable cells. Filter, sort, select columns or explicitly deduplicate. To join, pin a reference dataset, then import and map the left dataset. Right keys must be unique.
- Define KPI numerator/denominator, aggregation, grouping, unique row grain, targets, weights and missing/zero-denominator rules. Ratio metrics use summed numerator divided by summed denominator, not an unweighted mean of individual percentages.
- Calculate and review metrics. Use the dashboard and export CSV, typed XLSX or browser print/PDF. After sorting, filtering or deduplicating rows, the Studio keeps your KPI settings and clears the old results. Select Calculate metrics again to update the report.
- Build a reusable recipe, attach reviewed KPI configuration, preview and confirm output. Load a saved profile and recipe separately when a new export arrives. Recipes do not auto-run.
- Optional project storage is session-only or explicit browser persistence. Persistent browser saves and JSON backups are not encrypted by AAIAW and can contain source data. Keep backups in an approved location and review what will be restored: the normalized data and any saved KPI settings or mapping profile, not the original file, pinned reference or workflow recipe. Save the recipe separately. KPI settings can be saved before calculating. If settings are incomplete, finish or remove them first. Restored reports must be recalculated.

## Important boundaries

25,000 source rows including the header, 201 columns, 500,000 cells and 10 MiB input per file are initial limits. Other processing, export and storage limits apply. CSV/Excel may interpret data differently; review workbook values. XLSX output is a minimal single-sheet workbook with typed text/numbers/booleans, normalized ISO date text, percentage points and no formulas, macros or embedded charts. Metric export includes inputs and eligibility counts but not scorecard/rank/IQR columns. Some advanced recipes and formula trees require the JSON/Core interface, not a visual formula builder. No automatic history or scheduling.

No imported files are intentionally uploaded. Persistent storage and backups are not encrypted by AAIAW. Profiles and recipes may expose sensitive headings or filter values, and project backups contain actual cell values. Do not share confidential information or use the tool for personnel decisions without independent validation. This is not enterprise-certified software. Native Excel and organization-specific browser behavior need verification. Use fictional data unless your employer authorizes use.

## Source and development

This is a generated standalone artifact, not independently maintained code. Read the [Core guide](../aaiaw-core/README.md), [release audit](../docs/AAIAW_CORE_RELEASE_AUDIT.md), and [privacy policy](../docs/PRIVACY.md). Rebuild using the pinned root compiler: npm ci --ignore-scripts, npm run core:build, then copy aaiaw-core/.build/public-studio.html to this episode's index.html. Run npm run core:check to enforce byte-identical generated output and npm test / npm run core:browser for browser regression. Original source is MIT licensed; see [third-party notices](../docs/policies/THIRD_PARTY_NOTICES.md).
