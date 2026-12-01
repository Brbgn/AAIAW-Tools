# Repository automation

The existing validation, quality, CodeQL, release and live smoke workflows remain in place.

- Browser installation retries only recognized transient errors, at most three attempts. Test failures remain failures.
- The browser suite intercepts external HTTP(S) and WebSocket traffic while exercising fictional Excel uploads, meeting imports, and SOP catalog paths. This is regression coverage, not a comprehensive privacy or security audit. It does not cover every possible browser networking API.
- Live smoke verification opens or updates an issue with a fixed title and links to the Actions run. Installation failures do not create a false live-site incident. Review and close the issue after investigation.
- Project status shows GitHub's real workflow badges. A passing scheduled smoke check is not a continuous uptime metric. The page does not claim zero security vulnerabilities.

## Next steps

Auto-merge is enabled at repository level. Before unattended Dependabot merging, verify required checks on main and configure a trusted automation identity that preserves post-merge workflows. Limit automatic merging to verified minor and patch dependency-only changes; keep grouped mixed-major and major changes under manual review. Do not use a privileged workflow to execute pull-request code.

Existing release artifacts already provide downloadable previews. Future work: PR-specific preview summaries, generated release notes, measured performance budgets, and an opt-in AI reviewer with an explicitly approved provider and credentials. Do not replace reviewed release notes or expose repository data to an external AI service without approval.
