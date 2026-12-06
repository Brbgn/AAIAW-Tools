# AAIAW installable collection: architecture and recovery

The hosted collection at `/AAIAW-Tools/` can be installed from supported browsers. Standalone app HTML, the individual ZIPs and the Complete Collection continue to work as files. There is no backend, account, analytics, paid service or new browser runtime dependency.

## Published files and versions

The application registry defines the apps to include. The PWA generator assembles the explicit public asset inventory from the registry and collection shell. The manifest keeps a stable identity within `/AAIAW-Tools/`; the worker script URL remains stable too. The snapshot identifier is derived from generated inputs and exact asset bytes, not just the collection's release number. Generate the catalog and PWA artifacts after changing an app, a cached asset or the collection shell. CI should reject stale generated files.

The website, app versions, downloaded ZIPs and release metadata are validated together. The release manifest describes the collection version. The worker's snapshot identifier tells you which exact resource set it serves. An app version identifies the HTML and packaging for that tool. AAIAW Core and the root development toolchain have independent versions.

The offline inventory deliberately excludes GitHub Release binaries, remote status badges and links outside the project. HTML and ZIP downloads do not register a worker. In particular, the offline collection launcher drops the online-only controls when it is packaged.

## Data and safe updates

The worker serves a versioned set of public files. It does not cache imported workbooks, backups, user-generated exports, storage contents or data from other origins. Prepared and ready are separate from installation: show ready only after the required resources are present and a worker can serve them. Failed preparation must not masquerade as readiness.

Keep each checked snapshot internally consistent. A resource from a newer deployment must not silently fill a missing hole in the previous snapshot. If the exact expected bytes cannot be restored, show recovery instructions. Preserve the previous working version during download or validation failure. An installer reuses a complete verified snapshot for the same build. Otherwise it first verifies an isolated temporary cache. A rejected or interrupted install cannot delete the canonical cache that an existing worker may still be using, even when rolling back to that worker's exact build. A retry stages separately. Only exact verified public files can be copied into the canonical cache and marked complete. An already-active repair retains valid entries and does not clear saved projects.

A prepared update waits for active clients to close. The website does not close, refresh or force activation over a working tab. The user saves or exports their work, closes open collection windows and reopens it. Clear only obsolete AAIAW cache entries when safe; do not clear personal data or unregister unrelated workers. The browser may evict storage. A waiting status is the last check, not a reservation of disk space. If a browser evicts waiting files after verification and then activates that worker, the old cache stays on disk but the old worker is no longer active. Do not mix builds or serve old bytes from the new worker. The recovery page can repair the active build by exact hashes or verify a coherent rollback. Backups are still necessary.

Keep Meeting Tracker's `aaiaw.meeting.v1`, Studio's `aaiaw-core-core-preview` IndexedDB and schema 1 backups, and the shared `aaiaw.appearance.v1` preference. The worker does not write those databases. Browser profiles, private sessions, downloaded files and installed web apps do not necessarily share storage.

## Candidate, deployment and rollback

1. Build from the reviewed candidate commit. Test current native tool workflows and the offline release independently of the hosted PWA. Verify the release artifact inventory, SHA-256 checksums, runtime SBOM, expected app version and source parity. Do not silently change pinned visual baselines.
2. Get explicit production approval for the tested commit and artifact inventory before merging. Existing release automation can publish an unpublished manifest version from main. Do not merge to prepare a candidate.
3. Pages and GitHub Releases publish separately. Verify the resulting main tree matches the reviewed candidate and the public deployment matches that tree. Verify required active snapshot resources, checksums and the actual release downloads separately. Do not declare the release complete while either surface is still on the previous build.
4. If a candidate cannot prepare offline, preserve the previous working snapshot, fix the candidate and re-run review. If production is already affected, use a reviewed corrective PR to restore a known-good matching set or fix forward. Keep the worker URL and approved scope stable: deleting its source alone is not a worker rollback. Confirm the restored bytes work under that worker and that waiting/active clients remain safe. Preserve historical releases and regenerate any new release under a new version instead of replacing existing assets. No browser data reset is required for a normal rollback.

Use a site served under the project prefix for PWA tests. Include clean preparation, offline launch/navigation, safe upgrade with other windows open, missing resources, rollback, restored backups and locally opened release files. Browser-engine testing does not verify operating-system install UI. Record actual Windows/macOS/Android/iPhone/iPad coverage separately and use only fictional files for manual tests.
