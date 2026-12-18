# Quality reports

The [quality workflow](https://github.com/Brbgn/AAIAW-Tools/actions/workflows/quality.yml) runs a dependency audit, JavaScript and Python lint checks, a formatting check, the registry consistency check and the starter test. It publishes an artifact named quality-reports, retained for seven days on PRs and fourteen days on main or manual runs. All mandatory quality tests continue on both PRs and main.

Ruff checks Python source for correctness using the explicit rules in [`.ruff.toml`](../.ruff.toml). To reproduce the check from the repository root, run `uvx --from ruff==0.17.6 ruff check .`, or run `ruff check .` with that version installed in a development environment. Ruff is not required by the downloadable tools or the Episode 09 runtime.

[CodeQL](https://github.com/Brbgn/AAIAW-Tools/actions/workflows/codeql.yml) runs separate JavaScript/TypeScript and Python analyses on pull requests, pushes to main, and a weekly schedule. A successful scan means analysis completed, not that the source is guaranteed free of vulnerabilities.

- Visual comparisons use the exact published release tag in each application's registry entry (v1.6.0 for Studio and Can We Cover It?, v1.1.0 for the other three tools). An app without a baseline produces a screenshot for manual review and is not reported as passing a pixel comparison. A pixel counts as changed if any RGB channel differs by more than 48; a changed fraction above 20% fails the check. Review screenshots for smaller unintended changes too. Update the registry baseline reference deliberately when an intentional redesign is approved.
- Coverage is demo-path JavaScript source-range coverage from Chromium, not full statement, branch or all-workflow coverage. Bundled vendor code can affect the measurements; do not treat them as a release quality score.
- Excel benchmarks compare synthetic CSV datasets of 1,000, 10,000 and 25,000 records, three runs each. The timing measures synchronous comparison, not file reading, and depends on runner and browser.
- Performance budgets use tracked HTML byte ceilings and upper limits for the existing three-run median synchronous Excel comparisons. The first ceilings are deliberately generous relative to the successful PR #20 quality run. They are coarse regression tripwires, not speed or uptime guarantees. Edit [performance-budgets.json](../development/config/performance-budgets.json) only after reviewing measured changes, and add an HTML budget for each newly registered episode. See the performance-budgets.json quality artifact for observed values and pass/fail results. Repeated timing failures should be investigated; do not lower or remove a gate merely to merge.
- Lighthouse reports include performance, accessibility, best practices and SEO. The separate [informational workflow](https://github.com/Brbgn/AAIAW-Tools/actions/workflows/lighthouse.yml) runs after public-facing changes or a release-manifest change on main, weekly, and on demand. Its lighthouse-reports artifact is retained for fourteen days. It uses the standard runner's installed Chrome and checks served checkout pages, not live deployment. Scores are informational; do not claim WCAG compliance from an automated score. Mandatory selected accessibility checks, visual comparisons and performance budgets are unchanged.
- The development dependency SBOM describes npm test dependencies. Bundled runtime dependencies are documented separately in [Third-party notices](policies/THIRD_PARTY_NOTICES.md) and release SBOM.

The [live smoke workflow](https://github.com/Brbgn/AAIAW-Tools/actions/workflows/live-smoke.yml) starts on a push to main, then waits for GitHub to record a successful Pages deployment of that exact commit to the public site before running the live checks. A superseded commit is skipped. A wait or setup failure is visible in Actions but does not open a site alert. Weekly and manual runs check the current published site without waiting for a new deployment. These are point-in-time checks, not continuous uptime monitoring.

Visual comparisons and release screenshots use a fixed dark color scheme so they are comparable to the existing baselines. Browser regression also exercises the light theme and system preference changes.

## Installable collection testing

The PWA browser checks exercise an HTTPS-equivalent local origin under the GitHub Pages project subpath with service workers enabled. Do not substitute service-worker-blocked app tests for offline preparation, version waiting, or worker recovery. Existing app, visual and downloadable checks remain separate. A Playwright engine run is not proof of installation on a real phone or desktop; record tested devices and any unsupported or unverified behavior separately.

## Bundled runtime advisories

The [Bundled runtime advisories workflow](https://github.com/Brbgn/AAIAW-Tools/actions/workflows/runtime-advisories.yml) queries [OSV](https://osv.dev/) for the exact npm versions in the [runtime inventory](../development/config/vendor-runtime.json). It runs weekly, on inventory/checker changes on main, and on demand. Only public package names and versions are sent. The existing npm audit covers the development lockfile, while the separate release checks verify bundled bytes and publish their SBOM.

Matches produce a warning and advisory links for manual review; the workflow does not modify dependencies or open issues. If the lookup is unavailable or incomplete, the job fails without reporting a clean result. A successful lookup with no matches is not a security guarantee.
