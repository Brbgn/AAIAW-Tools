# AAIAW application starter

Copy this directory into a new episode folder. Replace the example title, workflow, sample records and version. Do not publish the starter itself as an episode.

1. Define the actual business problem and expected output.
2. Keep the application standalone unless the maintainer explicitly approves a dependency or service.
3. Replace the fictional example with a useful, fully tested demo.
4. Add or update the episode's entry in the root [application registry](../../apps.json).
5. Run the root catalog generator, update episode tests, and review the release checklist.

Open index.html in your browser. The starter example counts completed tasks; it is deliberately not a production tool. Run the starter test using the root Playwright installation: node --test templates/application-starter/app.test.cjs.
