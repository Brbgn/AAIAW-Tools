# Quality reports

The [quality workflow](https://github.com/Brbgn/AAIAW-Tools/actions/workflows/quality.yml) runs a dependency audit, JavaScript lint checks, a formatting check, the registry consistency check and the starter test. It publishes an artifact named quality-reports.

- Visual comparisons use the exact published release tag in each application's registry entry (currently v1.1.0). An app without a baseline produces a screenshot for manual review and is not reported as passing a pixel comparison. A pixel counts as changed if any RGB channel differs by more than 48; a changed fraction above 20% fails the check. Review screenshots for smaller unintended changes too. Update the registry baseline reference deliberately when an intentional redesign is approved.
- Coverage is demo-path JavaScript source-range coverage from Chromium, not full statement, branch or all-workflow coverage. Bundled vendor code can affect the measurements; do not treat them as a release quality score.
- Excel benchmarks compare synthetic CSV datasets of 1,000, 10,000 and 25,000 records, three runs each. The timing measures synchronous comparison, not file reading, and depends on runner and browser.
- Lighthouse reports include performance, accessibility, best practices and SEO. Scores are informational; do not claim WCAG compliance from an automated score.
- The development dependency SBOM describes npm test dependencies. Bundled runtime dependencies are documented separately in [Third-party notices](../THIRD_PARTY_NOTICES.md) and release SBOM.

The [live smoke workflow](https://github.com/Brbgn/AAIAW-Tools/actions/workflows/live-smoke.yml) checks the published site following successful Pages deployment and weekly. These are point-in-time checks, not continuous uptime monitoring.
