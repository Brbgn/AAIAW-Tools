# Repository automation

The existing validation, quality, CodeQL, release and live smoke workflows remain in place.

- Browser installation retries only recognized transient errors, at most three attempts. Test failures remain failures.
- The browser suite intercepts external HTTP(S) and WebSocket traffic while exercising fictional Excel uploads, meeting imports, and SOP catalog paths. This is regression coverage, not a comprehensive privacy or security audit. It does not cover every possible browser networking API.
- Live smoke verification opens or updates an issue with a fixed title and links to the Actions run. Installation failures do not create a false live-site incident. Review and close the issue after investigation.
- Project status shows GitHub's real workflow badges. A passing scheduled smoke check is not a continuous uptime metric. The page does not claim zero security vulnerabilities.

## Dependabot safe merging

The policy runs after PR validation workflows, daily and on demand. It reads GitHub metadata from trusted main and never checks out a PR. Eligible PRs must be from the official Dependabot bot, contain verified bot commits, modify only the npm manifest and lockfile, change only existing pinned development dependencies to higher stable versions within the same nonzero major, and have all seven GitHub Actions checks passing. Strict branch rules and expected head SHA are final gates. Major, mixed-major, pre-release, zero-major, GitHub Actions and lockfile-only updates remain manual.

The workflow is reporting-only unless the maintainer configures the repository Actions secret AAIAW_MERGE_TOKEN. Use a fine-grained GitHub token limited to this repository with Contents read/write and Pull requests read/write, no administration or workflow permissions, a short expiration, and no ruleset bypass. Keep the token secret; never paste it into a PR or chat. A non-GITHUB_TOKEN merge identity is necessary to preserve downstream push and deployment workflow triggers. If the secret expires, merge attempts fail rather than bypass protection.

## Release notes and previews

New collection releases append GitHub-generated PR history to the reviewed release notes. Existing releases and manifest version are untouched. The PR validation job summary links to unpublished downloadable candidate packages and screenshots (seven-day retention). Quality workflow summaries link to available reports. These previews are not deployed to production.

## Remaining work

Measured performance budgets and an opt-in AI reviewer with an explicitly approved provider and credentials. Do not expose repository data to an external AI service without approval.
