# Privacy and data handling

AAIAW is designed as a set of educational examples. All bundled business scenarios are fictional.

- **Excel Detective:** input files are read in the browser. Results are held in memory until the page closes or files are replaced; exported CSVs are saved by the user.
- **SOP Kit:** example content is public. Downloaded files are stored wherever the user chooses.
- **Meeting Tracker:** workspaces and meeting history are retained in browser localStorage, which is not encrypted by the app. Drafts are not persisted. Export backups to an approved location and delete workspaces when no longer needed. Browser profiles, private browsing and IT policies affect persistence.
- **AI exchange:** copying the generated prompt into another AI service shares its content, including relevant meeting notes and records, with that service. Review its terms, permissions and workplace policy independently.

The apps do not intentionally upload work files, use analytics or require API keys. GitHub Pages serves the public files and may process ordinary hosting request metadata under its own policies. External links lead to third-party services. Never put confidential information in a public repository or issue.

These are design descriptions, not an assurance of enterprise compliance, encryption, or security certification. Always verify results and obtain authorization for real operational use. See [SECURITY.md](../SECURITY.md) for private vulnerability reporting.
