# AAIAW Tools

![AAIAW Tools banner](assets/branding/banner.svg)

[![Validation](https://github.com/Brbgn/AAIAW-Tools/actions/workflows/validate.yml/badge.svg?branch=main)](https://github.com/Brbgn/AAIAW-Tools/actions/workflows/validate.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Latest release](https://img.shields.io/github/v/release/Brbgn/AAIAW-Tools)](https://github.com/Brbgn/AAIAW-Tools/releases/latest)
[![Open issues](https://img.shields.io/github/issues/Brbgn/AAIAW-Tools)](https://github.com/Brbgn/AAIAW-Tools/issues)
[![Code scanning](https://github.com/Brbgn/AAIAW-Tools/actions/workflows/codeql.yml/badge.svg?branch=main)](https://github.com/Brbgn/AAIAW-Tools/actions/workflows/codeql.yml)

**[Open the tools website](https://brbgn.github.io/AAIAW-Tools/) · [Download center](https://brbgn.github.io/AAIAW-Tools/downloads.html) · [Tutorials](https://brbgn.github.io/AAIAW-Tools/tutorials.html) · [Project status](https://brbgn.github.io/AAIAW-Tools/status.html) · [Getting started](docs/GETTING_STARTED.md) · [Contributing](.github/CONTRIBUTING.md)**

## Contents

- [Available tools](#available-tools-and-learning-kits)
- [Application screenshots](#application-screenshots)
- [Maintenance and validation](#maintenance-and-validation)
- [Responsible use](#responsible-use)
- [Project documentation](#project-documentation)
- [License](#license)

**Actual AI at Work (AAIAW)** is a collection of practical tools and AI workflows that help you turn everyday office tasks into repeatable processes. Each example tackles a real workplace problem using fictional sample data, so you can follow along even if you have never written code.

## Available tools and learning kits

<!-- BEGIN APP_CATALOG -->
| Episode | Resource | What it does |
| --- | --- | --- |
| #06 | [Performance Management Studio](https://brbgn.github.io/AAIAW-Tools/06-Performance-Management-Studio/) | Import and map different business reports, validate and combine data, calculate configurable KPIs, and reuse workflows with local dashboards and Excel exports. |
| #05 | [Meeting Intelligence & Action Tracker](https://brbgn.github.io/AAIAW-Tools/05-Meeting-Intelligence-Tracker/) | Turn meeting notes into proposed commitments with an AI assistant. Review updates, track deadlines and prepare the next meeting. |
| #04 | [SOP Knowledge Kit](https://brbgn.github.io/AAIAW-Tools/04-SOP-Knowledge-Kit/) | Turn scattered process information into readable procedures. Browse a fictional SOP catalog, download an Excel ledger, and explore editable Word templates. |
| #03 | [Excel Difference Detective](https://brbgn.github.io/AAIAW-Tools/03-Excel-Difference-Detective/) | Compare original and updated Excel or CSV files by ID, review changes and export a difference report. |
<!-- END APP_CATALOG -->

<!-- BEGIN APP_DETAILS -->
## AAIAW #06: Performance Management Studio

Import and map different business reports, validate and combine data, calculate configurable KPIs, and reuse workflows with local dashboards and Excel exports.

- **[Open online](https://brbgn.github.io/AAIAW-Tools/06-Performance-Management-Studio/)**
- **[User guide and resources](06-Performance-Management-Studio/README.md)**
- **[Download Performance-Management-Studio.html](https://github.com/Brbgn/AAIAW-Tools/releases/latest/download/Performance-Management-Studio.html)**

## AAIAW #05: Meeting Intelligence & Action Tracker

Turn meeting notes into proposed commitments with an AI assistant. Review updates, track deadlines and prepare the next meeting.

- **[Open online](https://brbgn.github.io/AAIAW-Tools/05-Meeting-Intelligence-Tracker/)**
- **[User guide and resources](05-Meeting-Intelligence-Tracker/README.md)**
- **[Download Meeting-Intelligence-Tracker.html](https://github.com/Brbgn/AAIAW-Tools/releases/latest/download/Meeting-Intelligence-Tracker.html)**

## AAIAW #04: SOP Knowledge Kit

Turn scattered process information into readable procedures. Browse a fictional SOP catalog, download an Excel ledger, and explore editable Word templates.

- **[Open online](https://brbgn.github.io/AAIAW-Tools/04-SOP-Knowledge-Kit/)**
- **[User guide and resources](04-SOP-Knowledge-Kit/README.md)**
- **[Download SOP-Knowledge-Kit.zip](https://github.com/Brbgn/AAIAW-Tools/releases/latest/download/SOP-Knowledge-Kit.zip)**

## AAIAW #03: Excel Difference Detective

Compare original and updated Excel or CSV files by ID, review changes and export a difference report.

- **[Open online](https://brbgn.github.io/AAIAW-Tools/03-Excel-Difference-Detective/)**
- **[User guide and resources](03-Excel-Difference-Detective/README.md)**
- **[Download Excel-Difference-Detective.html](https://github.com/Brbgn/AAIAW-Tools/releases/latest/download/Excel-Difference-Detective.html)**
<!-- END APP_DETAILS -->

## Application screenshots

Real screenshots are produced from the fictional demonstrations as part of collection releases. [Browse the screenshot and download assets](https://github.com/Brbgn/AAIAW-Tools/releases/latest).

<!-- BEGIN APP_SCREENSHOTS -->
| Performance Management Studio | Meeting Intelligence & Action Tracker | SOP Knowledge Kit | Excel Difference Detective |
| --- | --- | --- | --- |
| [View screenshot](https://github.com/Brbgn/AAIAW-Tools/releases/latest/download/studio-screenshot.png) | [View screenshot](https://github.com/Brbgn/AAIAW-Tools/releases/latest/download/meeting-screenshot.png) | [View screenshot](https://github.com/Brbgn/AAIAW-Tools/releases/latest/download/sop-screenshot.png) | [View screenshot](https://github.com/Brbgn/AAIAW-Tools/releases/latest/download/excel-screenshot.png) |
<!-- END APP_SCREENSHOTS -->

## Repository structure

The [application registry](apps.json) is the source of truth for the catalog. See the [starter kit](templates/application-starter/README.md) for future episodes and [quality reports](docs/QUALITY_REPORTS.md) for benchmark, visual, Lighthouse and coverage reports.

Each episode has a numbered folder with its demonstration, sample data, and documentation. The repository homepage is in `index.html`. The Excel folder is `03-Excel-Difference-Detective`, matching its episode number. See the [complete repository map](docs/REPOSITORY_MAP.md).

## Maintenance and validation

- [Release notes](docs/project/CHANGELOG.md) track changes and per-tool versions.
- [Development instructions](AGENTS.md) describe privacy, testing and publication standards.
- [Report a bug](https://github.com/Brbgn/AAIAW-Tools/issues/new/choose) using fictional or sanitized data only.

For maintainers, run the dependency-free repository checks and browser tests from the repository root:

```sh
python3 tests/check_repository.py
python3 scripts/generate_catalog.py --check
npm ci
npx playwright install chromium firefox webkit
npm test
```

The repository checks cover internal links, Office package integrity, actual sample workbook totals and meeting example consistency. The CI browser matrix covers Chromium, Firefox and WebKit. Browser tests cover the interactive upload, comparison, review, editing, search, backup and offline workflows. Browser dependencies are only for development tests; they are not required to use the published tools.

## Responsible use

- All included sample data is fictional. Do not commit employee, customer, financial, or other confidential business records to public GitHub repositories.
- Check your organization's IT security and software policies before opening custom apps or using AI tools with work files.
- Excel Difference Detective processes user-selected files inside the browser and does not intentionally upload workbook contents to a server. It is an educational tool, **not** a security certification or an enterprise reconciliation system.
- The SOP Knowledge Kit illustrates document governance but does **not** automatically index an organization's Google Drive or SharePoint for AI. Real SOPs need authorized validation, publication, access controls, and version management.
- Performance Management Studio is an early public educational preview. Local persistence and exported backups are not encrypted by AAIAW; confirm business definitions and review results independently before use.
- Review important AI results independently before operational decisions.

## Project documentation

Start with the [documentation index](docs/README.md) to find user guides, policies, project history and developer resources.

| Resource | Purpose |
| --- | --- |
| [Architecture](docs/ARCHITECTURE.md) | How the static tools work |
| [Repository map](docs/REPOSITORY_MAP.md) | Canonical folders, naming and generated files |
| [Privacy](docs/PRIVACY.md) | Data processing and storage limitations |
| [Design system](docs/DESIGN_SYSTEM.md) | Consistent AAIAW product identity |
| [Development guide](docs/DEVELOPMENT_GUIDE.md) | Tests, branches and publishing |
| [Roadmap](docs/ROADMAP.md) | Development priorities |
| [Quality reports](docs/QUALITY_REPORTS.md) | Visual regression, performance, coverage and live checks |
| [Support](.github/SUPPORT.md) | Help and bug reporting |
| [Security](.github/SECURITY.md) | Private vulnerability reporting |
| [Accessibility](docs/policies/ACCESSIBILITY.md) | Accessibility goals and feedback |
| [Code of conduct](.github/CODE_OF_CONDUCT.md) | Community participation |
| [Citation metadata](CITATION.cff) | Crediting the project |

## License

The original project code and documentation are available under the [MIT License](LICENSE). Reuse and redistribution are permitted subject to its terms.

Excel Difference Detective and Performance Management Studio include [JSZip v3.10.1](https://github.com/Stuk/jszip) (MIT or GPLv3) and its [pako](https://github.com/nodeca/pako) dependency (MIT). Their existing copyright notices are preserved in the HTML application. See [Third-party notices](docs/policies/THIRD_PARTY_NOTICES.md).
