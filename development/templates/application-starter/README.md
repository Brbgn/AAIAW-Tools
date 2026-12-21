# AAIAW application starter

Copy this directory into a new numbered episode folder at the repository root. Update relative links from the template depth to the new episode depth. Replace the example title, workflow, sample records and version. Do not publish the starter itself as an episode.

1. Define the actual business problem and expected output.
2. Keep the application standalone unless the maintainer explicitly approves a dependency or service.
3. Replace the fictional example with a useful, fully tested demo.
4. Add or update the episode's entry in the [application registry](../../config/apps.json).
5. Set package, demo, smoke, and baseline fields in the registry. Set archive_resources to an explicit list of user-facing resources relative to the episode folder, or an empty list if there are none. The released entry page, guide, and changelog are included in the collection automatically. A new app can use a null baseline until its first reviewed release is available.
6. Adapt the starter test into tests/browser.cjs inside the new episode folder. The root test runner loads that module and shares development/tests/browser-harness.cjs. Run the catalog generator and review the release checklist. See the [repository map](../../../docs/REPOSITORY_MAP.md).

Open index.html in your browser. The starter example counts completed tasks; it is deliberately not a production tool. Run the starter test using the root Playwright installation: node --test development/templates/application-starter/app.test.cjs.
