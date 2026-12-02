# Development and publication guide

Read [AGENTS.md](../AGENTS.md), [contribution guidance](../.github/CONTRIBUTING.md), and the affected episode's instructions.

## Development

Use Node.js 22+ and Python 3. Clone the repository, create a branch, and run the following commands from the repository root. The apps themselves require no npm install; these dependencies are only for development tests.

```sh
python3 tests/check_repository.py
python3 scripts/generate_catalog.py --check
npm ci
npx playwright install chromium firefox webkit
npm test
```

On Linux the Playwright install command may require --with-deps. Set BROWSER=firefox or BROWSER=webkit when running npm test to select the engine (default chromium). The CI matrix validates all three engines. Test additional scenarios and check keyboard interaction, layout and accessibility manually where necessary.

## Add a new episode

Copy the [application starter](../templates/application-starter/README.md) to a new folder. Add a validated entry to [apps.json](../apps.json), then run python3 scripts/generate_catalog.py to regenerate the homepage, README catalog, downloads, tutorials, status and sitemap. Commit generated files together with registry changes. Set the registry package type, demo steps, smoke checks and visual baseline. Generic release packaging and screenshot capture use these fields. Add the episode's tests/browser.cjs suite using the shared tests/browser-harness.cjs helpers and any new runtime dependency notices. The root test runner loads each registered episode suite. Run npm run check:registry to detect stale generated pages. See the [repository map](REPOSITORY_MAP.md) for naming and published-path policy.

See [quality reports](QUALITY_REPORTS.md) for visual, benchmark, coverage, Lighthouse and live checks. Use npm run lint and npm run format:check for the maintained tooling files.

For the Core-powered Studio, use npm run core:build, copy aaiaw-core/.build/public-studio.html to 06-Performance-Management-Studio/index.html, then run npm run core:check and npm run core:browser. CI verifies the tracked artifact matches the pinned compiler output byte for byte. Commit source and generated artifact together. Public Pages serves this tracked HTML without a runtime build.

## Release checklist

- Update affected episode versions and guides, the [central changelog](project/CHANGELOG.md) and test fixtures.
- Preserve existing paths, data and licensing. Never bundle real workplace data.
- Pass all required validation jobs on the reviewed pull request.
- Update the release manifest only for a deliberate collection release; its version must be new.
- Merge only after approval and verified checks. Validate main and verify Pages deployment and release assets.
- Check download hashes and inspect the actual published page.

The collection release version is separate from individual tool and fictional SOP versions. GitHub Releases publish downloadable packages and screenshots of the actual apps. Old versions remain available.
