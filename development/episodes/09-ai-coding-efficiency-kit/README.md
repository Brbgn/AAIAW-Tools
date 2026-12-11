# AI Coding Efficiency Kit | AAIAW #09

**Stage 2 Simple implementation preview, unpublished.** This directory contains project-scoped installation, compact skills, client adapters, focused advice and numeric usage receipts. Start with the [installation guide](docs/INSTALLATION.md) and check the [validation record](docs/VALIDATION.md) for observed client and platform coverage. Comparative model trials and savings claims remain pending.

The kit aims to reduce resource use per accepted coding task by assigning suitable work to economical models, asking stronger models focused questions, and checking the completed result. Total tokens, premium-model usage, estimated cost, subscription allowance, and quality are separate outcomes.

## Profiles

| Profile | Main agent | Additional roles |
| --- | --- | --- |
| Simple, recommended starting point | Terra / Sonnet | Sol / Opus advisor when a concrete trigger warrants it |
| Advanced | Sol / Opus | Terra / Sonnet implementation, Luna / Haiku routine work, Astra / Fable advice |
| Super Saver | Terra / Sonnet coordinating and building | Luna / Haiku routine work, Sol / Opus advice, Astra / Fable only after an explicit advisor recommendation |

Simple is the implemented profile in this preview. Advanced, Super Saver and automatic selection remain specified for Stage 3. These are role correspondences, not claims of equal capability or price. High is the initial requested effort where supported. The launcher starts a new requested-model session; an installed skill never silently changes an existing conversation's model.

## Try the Simple preview

Use Python 3.11 or later and Git. From PowerShell, with a checkout of this repository:

```powershell
$AaiawKitPath = "C:\src\AAIAW-Tools\development\episodes\09-ai-coding-efficiency-kit\kit.py"
py -3 $AaiawKitPath install --project "C:\src\your-project" --client codex
py -3 $AaiawKitPath doctor --project "C:\src\your-project" --client codex
```

Installation makes no model calls. The client must discover and trust the project through its normal mechanisms. Use the installed aaiaw-work skill for direct work in an existing session, or use the managed run command for a new worker session. The guide covers Claude, task creation, updates, removal and the optional fictional live smoke.

## Read the foundation

| Resource | Purpose |
| --- | --- |
| [Installation and use](docs/INSTALLATION.md) | Windows-first setup, commands and recovery |
| [Validation record](docs/VALIDATION.md) | Offline checks, observed smoke results and remaining platform gaps |
| [Design](docs/DESIGN.md) | Scope, routing, ownership, context handling, and decisions |
| [Shared policy](policy/profiles.json) | Machine-readable profile mappings and initial defaults |
| [Contracts](docs/CONTRACTS.md) | Task briefs, advisor responses, and complete usage records |
| [Compatibility](docs/COMPATIBILITY.md) | Documented capabilities and what remains unverified |
| [Evaluation plan](docs/EVALUATION.md) | Fair baselines, pilot tasks, quality checks, and measurement |
| [Baseline definitions](benchmarks/baselines.json) | Native and future kit evaluation arms |
| [Task specifications](benchmarks/tasks.json) | Fictional benchmark scenarios requiring fixture construction |
| [Sources](docs/SOURCES.md) | Official documentation and selected implementation precedents |
| [Stage 2 handoff](docs/STAGE2.md) | Concrete implementation sequence and acceptance criteria |

## Validate locally

Run from the repository root with Python 3.11 or later for the full suite:

```sh
python3 development/episodes/09-ai-coding-efficiency-kit/tools/validate.py
python3 -m unittest discover -s development/episodes/09-ai-coding-efficiency-kit/tests -p 'test_*.py'
python3 development/episodes/09-ai-coding-efficiency-kit/tools/smoke.py
```

These checks use the Python standard library and fictional temporary projects. They make no model calls and do not install personal skills or modify normal client configuration. The smoke command without --live only prepares and checks a temporary installation. The schema checker implements the documented subset used by this package and rejects unsupported keywords; it is not a general JSON Schema library.

## Completion boundary

Stage 1 established the specification and offline contracts. Stage 2 implements Simple, installation, client adapters and local accounting, with observed compatibility recorded separately from offline tests. Stage 3 adds Advanced, Super Saver and verified automatic selection. Stage 4 implements the comparative fixtures, evaluates quality and savings, and packages a public release. The fictional smoke is a connectivity check; it does not execute the 14-arm benchmark or establish savings.

The intended public path is `09-AI-Coding-Efficiency-Kit/`. The public catalog, offline inventory, and release manifest will be updated when that release is usable and reviewed. Episode 08 remains the existing backlog planner.

The project [privacy policy](../../../docs/PRIVACY.md) applies. Future execution will use the user's selected coding client and authorized model account. Aggregate usage exports should contain identifiers and numeric metrics, with sensitive task content kept out of public reports.
