# AAIAW Core 0.4.1 release candidate

This review package is an educational engineering preview, not a new numbered public episode or a stable Core 1.0 release.

## Try it

1. Download the CI artifact, extract the archive and open performance-studio.html in a supported browser.
2. Select a fictional contact center, sales or logistics example and click Load fictional example.
3. Preview its workflow. Review record counts, metric values, numerator/denominator and scorecard output.
4. Try editing the recipe, export a CSV or Excel report, and review project save/backup behavior using fictional data only.

The artifact includes the Core preview, Studio HTML, benchmark observations, actual chart/trace screenshots, a fictional metric workbook, license and third-party notices, and SHA-256 checksums. The CI job builds these from pinned dependencies. Verify checksums before sharing. All project storage is explicit, not encrypted by AAIAW; browser policies may prevent local files or persistence.

## Release gate

- Required: green compilation, unit, three-engine browser, security, quality and packaging checks on the final commit.
- Review benchmark.json and the actual screenshots. Measurements are synthetic Node VM results, not a corporate laptop guarantee.
- Manually open the XLSX in native Excel, verify text IDs/numbers and report readability; try Chrome/Edge on an authorized device with fictional data.
- Confirm episode number, naming, release scope and catalog/publication plan before changing the registry, release manifest or Pages distribution.
- Core contracts remain pre-1.0. No automatic history, background jobs, enterprise certification, backend or multi-user sync. See Core README for limits.

The existing three published tools and collection release stay unchanged. Do not present this review candidate as a production employee decision system.
