# Batch 10: release readiness audit

Baseline: merged main d92b468de4dfcaebc37441ea43fbeee4d521aa67. PR #30 corrected-head validation, quality and CodeQL were successful. This is a targeted source review plus added regression and benchmark gates, not an independent penetration test or full external certification.

## Findings and changes

| Finding | Disposition |
| --- | --- |
| Metric API used string coercion to accept enum-like arrays, and truthy non-boolean grain confirmation | Strict string and boolean checks; regression tests |
| Ratio scaled after division could miss exact targets (29/100 × 100) | Scale before division when representable; regression at 29%; standard floating point limitations remain |
| XLSX writer escaped literal OOXML escape markers but reader did not decode them | Single-pass OOXML text decoding and Unicode/literal round-trip browser test |
| Repeated shared strings could amplify cell text far beyond expanded XML size | Count expanded raw cell characters; reject above 10 Mi characters; regression |
| CSV checked size after building complete rows; normalized shape allowed oversized text | Per-field incremental CSV budget and scalar character cap |
| Reference data and workflow recipe could remain after loading a different saved project | Clear pinned reference and recipe on project restore; clear reference when loading fictional examples |
| Third-party notice referred to retired path | Correct path; cover Core preview, retain attribution; embedded pako exact version still unverified |
| No repeatable Core benchmark or actual Studio screenshots in review artifact | Add synthetic 1k/10k/24,999 data-row benchmark, 100k rejection, browser screenshots, sample XLSX and checksummed review artifact |

## Release decision

Core 0.4.1 is a candidate, not stable 1.0. Existing registry, collection manifest, public episode files and release packaging are intentionally unchanged. This branch adds a downloadable CI review artifact, not a public release. The registry/Pages integration, per-episode generated build and stale-output gate, runtime SBOM extension for the published Studio, approved episode number and native Excel/manual Chrome/Edge review remain public-release prerequisites. Existing package SBOM continues to describe the existing published apps; the preview has its own notices and checksums. No new runtime dependency was introduced.

## Remaining risks and limitations

- 10 MiB input, 25,000 source rows, 201 columns, 500,000 cells and conservative resource caps do not guarantee responsiveness. Node benchmark does not measure browser peak memory. Worker-based parsing/cancellation and broad workload profiling remain future work.
- XLSX is a restricted subset, not full Excel fidelity. No evaluation of formulas, macros or external links; cached values may be stale. JSON duplicate object keys follow standard JSON parsing behavior. Domain-specific ranges and denominator semantics still require human review.
- Floating-point arithmetic, explicit grain confirmation, manual profile/recipe review and no automated historical comparisons. IQR flags are descriptive, not personnel judgments.
- Local storage is not encrypted or authenticated, file:// persistence is browser-dependent, no secure erase or automatic incompatible-schema migration. No corporate authorization implied.
- Native Excel compatibility, accessibility beyond tested cases, dependency provenance/license review of the exact bundled pako version and independent security review are not completed by this change.

CI results and benchmark observations are review evidence, not assumed outcomes. Merge only with all required checks green; public publication requires separate maintainer approval after review.

## Episode 06 publication follow-up

Maintainer approved preparing the public Episode 06 launch and confirmed the candidate HTML opens on their laptop. The release PR registers an early public preview (Studio 0.1.0, Core 0.4.2), adds the generated-artifact equality gate and updates the collection SBOM and documentation. No claim of stable Core 1.0, native Excel verification or corporate security approval. Review the actual release screenshot, test the fictional workbook in native Excel and require all CI checks before merge. The exact embedded pako version remains unverified; existing bundled attribution and SBOM disclosure are retained. The public launch remains conditional on approval and successful Pages/release publication.

## Later dependency provenance follow-up

The pako version was unverified during the historical review above. It was subsequently verified as **1.0.5** by comparing all 16 embedded Browserify module bodies with the official npm package, cross-checking the upstream JSZip release lockfile and reproducing the minified script. See the [third-party notices and verification record](policies/THIRD_PARTY_NOTICES.md). This does not revise the historical release decision or imply approval for corporate use.
