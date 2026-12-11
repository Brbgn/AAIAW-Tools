# Repository map

Start with the root [README](../README.md) for users or [AGENTS](../AGENTS.md) for development. The [application registry](../development/config/apps.json) defines the canonical published episodes.

| Location | Responsibility |
| --- | --- |
| [03 Excel Detective](../03-Excel-Difference-Detective/) | Canonical Episode 03 app, workbooks, prompt and guide |
| [04 SOP Kit](../04-SOP-Knowledge-Kit/) | Episode 04 app, Office resources, fictional source pack and guide |
| [05 Meeting Tracker](../05-Meeting-Intelligence-Tracker/) | Episode 05 app and fictional examples |
| [08 How Long Until We Catch Up?](../08-How-Long-Until-We-Catch-Up/) | TypeScript queue model, generated standalone HTML, guide and tests |
| [07 Can We Cover It?](../07-Can-We-Cover-It/) | Standalone capacity planner, guide and browser tests |
| [06 Performance Studio](../06-Performance-Management-Studio/) | Generated Core-powered app, guide and public browser tests |
| [AAIAW Core](../aaiaw-core/) | Shared TypeScript engines, build scripts and tests |
| [Documentation index](README.md) | Architecture, privacy, development, design, roadmap and quality |
| [Policies](policies/) | Accessibility and third-party notices |
| [Project history](project/CHANGELOG.md) | Collection changelog |
| [development](../development/) | Shared development tooling, configuration, tests and packaging |
| [Configuration](../development/config/) | Canonical registry and performance budgets |
| [Scripts](../development/scripts/) | Catalog generation, demo and quality/smoke automation |
| [Release tooling](../development/release/) | Download packaging, screenshot capture, collection manifest |
| [Tests](../development/tests/) | Browser harness and repository validation |
| [Templates](../development/templates/) | New episode and Core application starters |
| [Episode 09 Simple preview](../development/episodes/09-ai-coding-efficiency-kit/) | Unpublished skills, installer, adapters, accounting, contracts and evaluation definitions |
| [assets](../assets/) | Shared branding and screenshot documentation |
| [Offline help](../offline-help.html) | Hosted and prepared-offline installation, update and recovery help |
| [Installable collection](PWA_ARCHITECTURE.md) | Source and generation boundaries for the manifest, worker and inventory |
| [.github](../.github/) | CI and security workflows; [contributing](../.github/CONTRIBUTING.md), [code of conduct](../.github/CODE_OF_CONDUCT.md), [security policy](../.github/SECURITY.md) and [support](../.github/SUPPORT.md) |

## Episode structure

Use NN-Descriptive-Name at the root, with the episode number matching the registry. Required files: index.html, README.md, AGENTS.md, CHANGELOG.md. For new episodes use examples/ for fictional fixtures, resources/ for templates and downloads, prompts/ for reusable prompts, and tests/ for application-specific tests where needed. Keep standalone runtime code self-contained when advertised. Only create folders that have a purpose.

Keep published resource paths stable unless the maintainer explicitly approves a migration. The old Episode 03 path was retired with approval after the canonical folder was introduced. Use the current registry for all new links. Existing SOP Office links and Excel sample filenames are unchanged.

## Source and generated files

The Episode 09 foundation is staged under development until its runtime and public guide are ready. It is not a registered application or a release artifact. Its future public location is `09-AI-Coding-Efficiency-Kit/`, subject to the normal starter and publication gates.

Edit development/config/apps.json for episode metadata, packaging type, demo/smoke steps and baseline. Run python3 development/scripts/generate_catalog.py. The homepage, README catalog, downloads, tutorials, status and sitemap are generated or contain marked generated regions. Do not hand-edit those regions. Public release versions, episode versions, and the hosted PWA snapshot identity are separate. The offline collection launcher intentionally omits the online-only installation and preparation controls. Episode 06 index.html is a tracked generated artifact: build Core and copy .build/public-studio.html into the episode folder. The Core unit gate checks exact equality; do not hand-edit the artifact.

A new episode may initially specify a null visual baseline. After reviewing its first release screenshots, set the exact published tag as baseline. Keep app-specific tests and benchmark logic as explicit code; generic workflows use registry metadata.

When adding a public episode, add its bug form option as `Tool Name (NN)` in the marked registry list of [the bug form](../.github/ISSUE_TEMPLATE/bug_report.yml). Repository validation checks that every registered tool appears exactly once.
