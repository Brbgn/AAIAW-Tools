# Architecture

AAIAW publishes static assets through GitHub Pages from main. There is no AAIAW backend, centralized database, user account, AI API integration or runtime build pipeline. Optional local browser storage is supported.

| Component | Runtime behavior |
| --- | --- |
| Excel Detective | Standalone HTML with bundled JSZip; local CSV and XLSX parsing, comparison, and downloadable CSV. Selected worksheets are parsed on demand. |
| SOP Kit | Static catalog, HTML procedures, Word and Excel downloads and fictional evidence. Local client-side search. |
| Meeting Tracker | Standalone HTML; prompt and response exchange with an external AI service is manual; localStorage stores workspaces, with JSON backup and CSV export. |
| Performance Studio | Generated standalone HTML with bundled Core v0.5.0 and JSZip; local import, mapping, processing, reporting and opt-in IndexedDB storage. |
| How Long Until We Catch Up? | Generated standalone HTML; deterministic daily queue and due-date simulation in memory, no runtime dependencies. |
| Can We Cover It? | Standalone HTML with no runtime dependencies; compares aggregate hours in memory and exports a plain-text decision brief. |

The hosted collection has an optional, project-scoped install and offline layer. Its worker serves reviewed public resource snapshots, separate from the tools' data storage and file-based distribution. See [PWA architecture and recovery](PWA_ARCHITECTURE.md).

Content security policies restrict runtime resources. User data is not intentionally transmitted by the applications. Public hosting and outbound user-selected links are separate from local processing.

Tests run in GitHub Actions with development-only browser dependencies; production apps remain standalone. The release packaging process collects static assets without adding runtime dependencies. See [development guide](DEVELOPMENT_GUIDE.md) and [privacy](PRIVACY.md).
