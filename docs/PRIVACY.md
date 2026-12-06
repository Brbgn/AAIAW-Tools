# Privacy and data handling

The Light/Dark switch stores only the display preference in the browser, when local storage is available. It does not store or send work data.

AAIAW is designed as a set of educational examples. All bundled business scenarios are fictional.

- **Excel Detective:** input files are read in the browser. Results are held in memory until the page closes or files are replaced; exported CSVs are saved by the user.
- **SOP Kit:** example content is public. Downloaded files are stored wherever the user chooses.
- **Meeting Tracker:** workspaces and meeting history are retained in browser localStorage, which is not encrypted by the app. Drafts are not persisted. Export backups to an approved location and delete workspaces when no longer needed. Browser profiles, private browsing and IT policies affect persistence.
- **How Long Until We Catch Up?:** uses typed aggregate counts and day labels in memory only. Reloading clears entries. Nothing is retained by the app except the shared display preference; a copied brief persists wherever you paste it.
- **Can We Cover It?:** works with team-hour totals in memory only, without employee records or automatic saves. Reloading clears entries. Explicitly copied or downloaded briefs remain where you paste or save them.
- **Performance Management Studio:** imports, analytics and workflows are local; no automatic persistence. Explicit IndexedDB saves and JSON backups may retain raw and normalized data and are not encrypted by AAIAW. Profiles and recipes may contain sensitive headings and filter constants. Browser policies can block or clear storage; deletion is not secure erasure. Exported files remain where the user saves them.
- **AI exchange:** copying the generated prompt into another AI service shares its content, including relevant meeting notes and records, with that service. Review its terms, permissions and workplace policy independently.

The apps do not intentionally upload work files, use analytics or require API keys. GitHub Pages serves the public files and may process ordinary hosting request metadata under its own policies. External links lead to third-party services. Never put confidential information in a public repository or issue.

## Installed and offline copies

The PWA worker caches only approved public resources for the collection. It does not cache imported files, user-generated exports, browser project storage or unrelated sites. Updating the cached pages does not intentionally delete saved projects. Your browser can still clear or isolate storage; do not assume installed, website and downloaded copies share it. Export project backups to an approved location before switching between them, uninstalling or clearing data. See [installation and recovery](PWA_INSTALLATION.md).

These are design descriptions, not an assurance of enterprise compliance, encryption, or security certification. Always verify results and obtain authorization for real operational use. See [SECURITY.md](../.github/SECURITY.md) for private vulnerability reporting.
