# AI Coding Efficiency Kit | AAIAW #09

**Stage 1 foundation, unpublished.** The agreed design, shared policy, contracts, and baseline definitions are ready for implementation review. This directory is not an installed skill or a released coding assistant. Model trials have not been run, and no savings percentage is claimed.

The kit aims to reduce resource use per accepted coding task by assigning suitable work to economical models, asking stronger models focused questions, and checking the completed result. Total tokens, premium-model usage, estimated cost, subscription allowance, and quality are separate outcomes.

## Profiles

| Profile | Main agent | Additional roles |
| --- | --- | --- |
| Simple, recommended starting point | Terra / Sonnet | Sol / Opus advisor when a concrete trigger warrants it |
| Advanced | Sol / Opus | Terra / Sonnet implementation, Luna / Haiku routine work, Astra / Fable advice |
| Super Saver | Terra / Sonnet coordinating and building | Luna / Haiku routine work, Sol / Opus advice, Astra / Fable only after an explicit advisor recommendation |

These are role correspondences, not claims of equal capability or price. High is the initial effort where the selected model supports it. An explicit profile takes precedence. In automatic selection, a verified Sol/Opus root maps to Advanced and a verified Terra/Sonnet root maps to Super Saver. Missing or unsupported model information requires an explicit selection. A profile never silently switches the running root model.

## Read the foundation

| Resource | Purpose |
| --- | --- |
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

Run from the repository root with Python 3.10 or later:

```sh
python3 development/episodes/09-ai-coding-efficiency-kit/tools/validate.py
python3 -m unittest discover -s development/episodes/09-ai-coding-efficiency-kit/tests -p 'test_*.py'
```

These checks use the Python standard library. They validate the Stage 1 artifacts without credentials, network access, model calls, installation, or modification of client configuration. The schema checker intentionally implements only the documented subset used by this package and fails on unsupported keywords; it is not a general JSON Schema library.

## Completion boundary

Stage 1 establishes the specification and offline contracts. Stage 2 implements and exercises Simple, the client adapters, and local accounting. Stage 3 adds Advanced, Super Saver, and verified automatic selection. Stage 4 runs comparative model trials and packages a usable public release. Runtime integration, benchmark fixtures, real model measurements, and savings claims remain pending.

The intended public path is `09-AI-Coding-Efficiency-Kit/`. The public catalog, offline inventory, and release manifest will be updated when that release is usable and reviewed. Episode 08 remains the existing backlog planner.

The project [privacy policy](../../../docs/PRIVACY.md) applies. Future execution will use the user's selected coding client and authorized model account. Aggregate usage exports should contain identifiers and numeric metrics, with sensitive task content kept out of public reports.
