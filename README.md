# AAIAW Tools

![AAIAW Tools banner](assets/branding/banner.svg)

[![Validation](https://github.com/Brbgn/AAIAW-Tools/actions/workflows/validate.yml/badge.svg?branch=main)](https://github.com/Brbgn/AAIAW-Tools/actions/workflows/validate.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Latest release](https://img.shields.io/github/v/release/Brbgn/AAIAW-Tools)](https://github.com/Brbgn/AAIAW-Tools/releases/latest)
[![Open issues](https://img.shields.io/github/issues/Brbgn/AAIAW-Tools)](https://github.com/Brbgn/AAIAW-Tools/issues)
[![Code scanning](https://github.com/Brbgn/AAIAW-Tools/actions/workflows/codeql.yml/badge.svg?branch=main)](https://github.com/Brbgn/AAIAW-Tools/actions/workflows/codeql.yml)

**[Open the tools website](https://brbgn.github.io/AAIAW-Tools/) · [Download center](https://brbgn.github.io/AAIAW-Tools/downloads.html) · [Tutorials](https://brbgn.github.io/AAIAW-Tools/tutorials.html) · [Project status](https://brbgn.github.io/AAIAW-Tools/status.html) · [Getting started](docs/GETTING_STARTED.md) · [Contributing](CONTRIBUTING.md)**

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
| #05 | [Meeting Intelligence & Action Tracker](https://brbgn.github.io/AAIAW-Tools/05-Meeting-Intelligence-Tracker/) | Turn meeting notes into proposed commitments with an AI assistant. Review updates, track deadlines and prepare the next meeting. |
| #04 | [SOP Knowledge Kit](https://brbgn.github.io/AAIAW-Tools/04-SOP-Knowledge-Kit/) | Turn scattered process information into readable procedures. Browse a fictional SOP catalog, download an Excel ledger, and explore editable Word templates. |
| #03 | [Excel Difference Detective](https://brbgn.github.io/AAIAW-Tools/01-Excel-Difference-Detective/) | Compare original and updated Excel or CSV files by ID, review changes and export a difference report. |
<!-- END APP_CATALOG -->

## AAIAW #05: Meeting Intelligence & Action Tracker

- **[Launch the tracker](https://brbgn.github.io/AAIAW-Tools/05-Meeting-Intelligence-Tracker/)** to record commitments across recurring meetings.
- **[Read the guide](05-Meeting-Intelligence-Tracker/README.md)** and try the [fictional meeting examples](05-Meeting-Intelligence-Tracker/examples/).
- **[Download the standalone HTML](05-Meeting-Intelligence-Tracker/index.html)** using GitHub’s Download raw file control, then open it in a browser that permits local HTML files. Do not use Save page as on the GitHub file viewer. The tracker uses manual prompt and response exchange with an approved AI assistant; no API key is required.

## AAIAW #04: SOP Knowledge Kit

- **[Explore the searchable example SOP catalog](https://brbgn.github.io/AAIAW-Tools/04-SOP-Knowledge-Kit/)** with Finance, IT, and People Operations examples.
- **[Download the Excel master ledger](04-SOP-Knowledge-Kit/SOP_Master_Ledger.xlsx)** for categories, links, owners, review dates, and change tracking.
- **[Use the Word SOP template](04-SOP-Knowledge-Kit/SOP_Template.docx)** and [completed expense example](04-SOP-Knowledge-Kit/FIN-001_Expense_Reimbursement.docx).
- **[Read the fictional source pack](04-SOP-Knowledge-Kit/Source_Pack/)** and [reuse the AI workflow prompts](04-SOP-Knowledge-Kit/AI_SOP_Workflow_Prompts.txt).
- **[Read the full #04 guide](04-SOP-Knowledge-Kit/README.md)** for the limits of AI-assisted SOP creation and retrieval.

## AAIAW #03: Excel Difference Detective

- **[Launch the online tool](https://brbgn.github.io/AAIAW-Tools/01-Excel-Difference-Detective/)** in your browser. No account or installation is required.
- **[Get the sample Excel files and instructions](01-Excel-Difference-Detective/README.md)** from the tool's folder.
- **[Explore the source code](01-Excel-Difference-Detective/index.html)** or use GitHub’s Download raw file control to run the HTML locally.
- **[Use the starter prompt](01-Excel-Difference-Detective/Codex_Build_Prompt.txt)** to explore building a similar app with an AI coding assistant.

To try a ready-made example, open the app and select **Try sample data**. The sample workbooks use fictional project records.

## Application screenshots

Real screenshots are produced from the fictional demonstrations as part of collection releases. [Browse the screenshot and download assets](https://github.com/Brbgn/AAIAW-Tools/releases/latest).

| Excel Difference Detective | SOP Knowledge Kit | Meeting Intelligence |
| --- | --- | --- |
| [View screenshot](https://github.com/Brbgn/AAIAW-Tools/releases/latest/download/excel-screenshot.png) | [View screenshot](https://github.com/Brbgn/AAIAW-Tools/releases/latest/download/sop-screenshot.png) | [View screenshot](https://github.com/Brbgn/AAIAW-Tools/releases/latest/download/meeting-screenshot.png) |

## Repository structure

The [application registry](apps.json) is the source of truth for the catalog. See the [starter kit](templates/application-starter/README.md) for future episodes and [quality reports](docs/QUALITY_REPORTS.md) for benchmark, visual, Lighthouse and coverage reports.

Each episode has a numbered folder with its demonstration, sample data, and documentation. The repository homepage is in `index.html`. The historical `01-Excel-Difference-Detective` path is kept for compatibility with existing Episode 03 links.

## Maintenance and validation

- [Release notes](CHANGELOG.md) track changes and per-tool versions.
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
- Review important AI results independently before operational decisions.

## Project documentation

| Resource | Purpose |
| --- | --- |
| [Architecture](docs/ARCHITECTURE.md) | How the static tools work |
| [Privacy](docs/PRIVACY.md) | Data processing and storage limitations |
| [Design system](docs/DESIGN_SYSTEM.md) | Consistent AAIAW product identity |
| [Development guide](docs/DEVELOPMENT_GUIDE.md) | Tests, branches and publishing |
| [Roadmap](docs/ROADMAP.md) | Development priorities |
| [Quality reports](docs/QUALITY_REPORTS.md) | Visual regression, performance, coverage and live checks |
| [Support](SUPPORT.md) | Help and bug reporting |
| [Security](SECURITY.md) | Private vulnerability reporting |
| [Accessibility](ACCESSIBILITY.md) | Accessibility goals and feedback |
| [Code of conduct](CODE_OF_CONDUCT.md) | Community participation |
| [Citation metadata](CITATION.cff) | Crediting the project |

## License

The original project code and documentation are available under the [MIT License](LICENSE). Reuse and redistribution are permitted subject to its terms.

Excel Difference Detective includes [JSZip v3.10.1](https://github.com/Stuk/jszip) (MIT or GPLv3) and its [pako](https://github.com/nodeca/pako) dependency (MIT). Their existing copyright notices are preserved in the HTML application. See [Third-party notices](THIRD_PARTY_NOTICES.md).
