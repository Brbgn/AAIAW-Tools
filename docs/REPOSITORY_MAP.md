# Repository map

Start with the root [README](../README.md) for users or [AGENTS](../AGENTS.md) for development. The [application registry](../apps.json) defines the canonical published episodes.

| Location | Responsibility |
| --- | --- |
| [03 Excel Detective](../03-Excel-Difference-Detective/) | Canonical Episode 03 app, workbooks, prompt and guide |
| [04 SOP Kit](../04-SOP-Knowledge-Kit/) | Episode 04 app, Office resources, fictional source pack and guide |
| [05 Meeting Tracker](../05-Meeting-Intelligence-Tracker/) | Episode 05 app and fictional examples |
| [01 legacy Excel](../01-Excel-Difference-Detective/README.md) | Compatibility mirror only; never edit independently |
| [docs](./) | Architecture, privacy, development, design, roadmap and quality |
| [scripts](../scripts/) | Catalog generation, legacy sync, demo and quality/smoke automation |
| [release](../release/) | Download packaging, screenshot capture, collection manifest |
| [tests](../tests/) | Browser and repository validation |
| [templates](../templates/application-starter/) | New episode starter |
| [assets](../assets/) | Shared branding and screenshot documentation |
| [.github](../.github/) | CI, governance and security workflows |

## Episode structure

Use NN-Descriptive-Name at the root, with the episode number matching the registry. Required files: index.html, README.md, AGENTS.md, CHANGELOG.md. For new episodes use examples/ for fictional fixtures, resources/ for templates and downloads, prompts/ for reusable prompts, and tests/ for application-specific tests where needed. Keep standalone runtime code self-contained when advertised. Only create folders that have a purpose.

Existing published resources keep their file locations, including SOP Office links and Excel sample filenames. The legacy Excel directory retains byte-identical public files and a navigation README; this is intentional compatibility, not a second application. The canonical folder is the only source of truth. Run python3 scripts/sync_legacy.py after modifying canonical Excel files.

## Source and generated files

Edit apps.json for episode metadata, packaging type, demo/smoke steps and baseline. Run python3 scripts/generate_catalog.py. The homepage, README catalog, downloads, tutorials, status and sitemap are generated or contain marked generated regions. Do not hand-edit those regions. Public release versions and episode versions are separate.

A new episode may initially specify a null visual baseline. After reviewing its first release screenshots, set the exact published tag as baseline. Keep app-specific tests and benchmark logic as explicit code; generic workflows use registry metadata.
