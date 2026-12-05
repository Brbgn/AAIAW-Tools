# Repository automation

The existing validation, quality, CodeQL, release and live smoke workflows remain in place.

- Browser installation retries only recognized transient errors, at most three attempts. Test failures remain failures.
- The browser suite intercepts external HTTP(S) and WebSocket traffic while exercising fictional Excel uploads, meeting imports, and SOP catalog paths. This is regression coverage, not a comprehensive privacy or security audit. It does not cover every possible browser networking API.
- Live smoke verification runs with read-only repository access. On main pushes, the deployment gate uses the built-in workflow token to read the main ref and Pages deployment status for that exact commit. No additional secret is needed. A lookup rate limit stops the run before the application tests and does not create an alert issue. A separate job can open or update the alert issue only when the verification step reports failure. It links to the Actions run without using browser output or artifacts. Installation failures do not create a false live-site incident. Review and close the issue after investigation.
- External actions are pinned to full upstream commit SHAs. The nearby version comments show the release line for maintainers. Review the upstream commit and version before updating a pin; local composite actions continue to use repository-relative paths.
- Project status shows GitHub's real workflow badges. A passing scheduled smoke check is not a continuous uptime metric. The page does not claim zero security vulnerabilities.

## PWA validation and release

Full validation checks the generated offline inventory and tests it in a worker-enabled browser context under the project prefix. The archive job tests files actually extracted from the candidate ZIPs. These are separate from existing ordinary-site and standalone regression tests.

A version not yet published can be released automatically after an approved main merge. Review the exact candidate SHA and artifact inventory before that action. The existing public-site test still waits for the recorded Pages deployment; the PWA smoke step checks the live worker and prepared resources separately and fails the run and records a release hold in the summary, but does not open an ordinary-site outage issue. An offline parity failure can reflect Pages and CDN timing. Verify the matched GitHub release and checksums before declaring production complete.

## Dependabot safe merging

The policy runs after successful validation, quality or CodeQL runs for npm Dependabot pull requests, daily and on demand. Ordinary contributor pull requests and unsuccessful workflow completions do not start policy evaluation. The daily fallback preserves evaluation after manual reruns or missed events. It reads GitHub metadata from trusted main and never checks out a PR. Eligible PRs must be from the official Dependabot bot, contain verified bot commits, modify only the npm manifest and lockfile, change only existing pinned development dependencies to higher stable versions within the same nonzero major, and have all seven GitHub Actions checks passing. Strict branch rules and expected head SHA are final gates. Major, mixed-major, pre-release, zero-major, GitHub Actions and lockfile-only updates remain manual.

The workflow is reporting-only unless the maintainer configures the repository Actions secret AAIAW_MERGE_TOKEN. Use a fine-grained GitHub token limited to this repository with Contents read/write and Pull requests read/write, no administration or workflow permissions, a short expiration, and no ruleset bypass. Keep the token secret; never paste it into a PR or chat. A non-GITHUB_TOKEN merge identity is necessary to preserve downstream push and deployment workflow triggers. If the secret expires, merge attempts fail rather than bypass protection.

## Release notes and previews

New collection releases append GitHub-generated PR history to the reviewed release notes. Existing releases and manifest version are untouched. The PR validation job summary links to unpublished downloadable candidate packages and screenshots (seven-day retention). Quality workflow summaries link to available reports. PR quality artifacts are retained for seven days and main or manual quality artifacts for fourteen days. Main pushes that already have a confirmed complete published release still run any applicable package validation but do not upload another release bundle. These previews are not deployed to production.

## Performance budgets

The repository job checks tracked HTML size ceilings; the quality job checks the existing three-run median Excel benchmark against conservative thresholds. The report is saved with the quality artifacts. Lighthouse remains informational because a reliable score baseline has not yet been established. It runs in its own nonrequired workflow after relevant public-site changes on main, weekly, or on demand. Mandatory quality tests, visual comparisons, dependency audits, performance budgets and CodeQL remain independent of it. See [quality reports](QUALITY_REPORTS.md).

## Verify merge token

Open Actions, select Dependabot safe merge, click Run workflow on main and leave verify_only enabled. The log checks the authenticated owner and target repository without printing credentials and does not change any PR. This verifies authentication and repository read access only; the next eligible automatic merge verifies the write permission and post-merge deployment behavior. Scheduled runs also verify the token before evaluating PRs.

## AI code review

Prefer the repository's native GitHub Copilot review configuration if the maintainer has access and approves its use. Do not send PR contents to a third-party API by default. AI findings are advisory and do not replace the required tests or manual review of consequential changes. No AI API key or paid service is provisioned by this batch.

## Change-aware validation

The repository check always runs. It verifies the effective Git diff against the event's base, checks that the exact base has a successful main-push validation, and confirms that the manifest release is already published with all expected assets. Only edits to existing ordinary files in the explicit documentation allowlist in `development/scripts/validation_scope.py` may omit Core compilation, browser regression and release packaging. Changes to source, dependencies, samples, workflows, permissions, release files, new or deleted files, unknown paths, manual runs, incomplete history and unconfirmed metadata use full validation. The named checks are reported as skipped, not as executed tests. CodeQL and quality continue to run. The job summary records the scope and rationale. An already published complete release is not republished. For full-scope changes the packaging check still builds and verifies the candidate package locally; main does not retain a redundant release artifact when the published release is confirmed. New releases still require the complete browser and packaging suite. To force a full check, use a manual AAIAW validation run.

## CI efficiency baseline and audit (2026-12-02)

The infrastructure changes in PRs #34 through #38 preserve the seven required check names, strict main protection, security analysis, and immutable v1.3.0 release assets. All seven required jobs and the separate Lighthouse job succeeded on main commit `0463031e345f55964262d694081049e1b30280e2`. The [main validation run](https://github.com/Brbgn/AAIAW-Tools/actions/runs/46924600249) and [Lighthouse run](https://github.com/Brbgn/AAIAW-Tools/actions/runs/46924600335) provide the execution evidence. Core builds are verified once and shared only within the same workflow run; all three browsers exercise the verified output on full runs.

Observed examples (not controlled benchmarks): WebKit job duration fell from 1,551 seconds in run 46902403676 to 70 seconds in PR #38 run 46922369008. The required quality job fell from 143 seconds in PR #37 run 46919946975 to 70 seconds in PR #38 run 46922369143, with informational Lighthouse moved to its own workflow. The three Core check steps in PR #35 totaled 25 seconds; the single Core check step in PR #36 took 6 seconds, excluding artifact transfer and setup. Runner conditions differ; these are not guaranteed aggregate savings. Compare complete workflow compute across comparable future workloads rather than summing percentage reductions.

This documentation-only update is also an integration test of change-aware validation: the repository, quality and CodeQL checks must run; the three browser jobs and packaging should explicitly report skipped when the base validation and published release are confirmed. If any prerequisite is unavailable, full validation is the correct fallback. Do not treat skipped jobs as executed tests. No application source or published release contents are changed by this audit.
