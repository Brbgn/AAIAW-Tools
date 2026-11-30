# Development and publication guide

Read [AGENTS.md](../AGENTS.md), [contribution guidance](../CONTRIBUTING.md), and the affected episode's instructions.

## Development

Use Node.js 22+ and Python 3. Clone the repository, create a branch, and install test-only dependencies with npm install. The apps themselves require no npm install. Run:

```sh
python3 tests/check_repository.py
npx playwright install chromium firefox webkit
npm test
```

On Linux the Playwright install command may require --with-deps. Set BROWSER=firefox or BROWSER=webkit when running npm test to select the engine (default chromium). The CI matrix validates all three engines. Test additional scenarios and check keyboard interaction, layout and accessibility manually where necessary.

## Release checklist

- Update affected episode versions and guides, the central changelog and test fixtures.
- Preserve existing paths, data and licensing. Never bundle real workplace data.
- Pass all required validation jobs on the reviewed pull request.
- Update the release manifest only for a deliberate collection release; its version must be new.
- Merge only after approval and verified checks. Validate main and verify Pages deployment and release assets.
- Check download hashes and inspect the actual published page.

The collection release version is separate from individual tool and fictional SOP versions. GitHub Releases publish downloadable packages and screenshots of the actual apps. Old versions remain available.
