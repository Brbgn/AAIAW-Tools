# Episode 09 foundation

Read the root [development instructions](../../../AGENTS.md). This directory holds the unpublished Stage 1 design and offline contracts for the AI Coding Efficiency Kit.

- Keep Stage 1 limited to policy, contracts, documented capabilities, baseline definitions, and offline validation. Installing skills, launching model runs, and public episode registration belong to later implementation stages.
- Preserve the Simple, Advanced, and Super Saver roles agreed with the maintainer. Keep High as the initial effort where supported. Explicit profile selection takes precedence over automatic selection.
- Distinguish documented support from locally verified behavior. Record missing measurements as null or not_run, never as zero usage or a successful result.
- Keep all worker and advisor usage in the accounting contract. Cache and reasoning fields can overlap provider totals; do not sum overlapping fields twice.
- Preserve client and repository permissions. Instructions are not a sandbox, and model-request logging hooks are not spending controls.
- Use only fictional examples. Local validation must run without credentials, network requests, or model invocations. Do not retain prompts or raw tool transcripts in aggregate usage records.
- Give schemas an explicit version. Keep examples, policy, baseline definitions, docs, and validation consistent. Use JSON and Python standard-library tooling for this stage; do not add dependencies.
- Run `python3 development/episodes/09-ai-coding-efficiency-kit/tools/validate.py` and the tests documented in this directory before proposing changes. Do not claim savings or compatibility tests that have not been performed.

The future public episode path is `09-AI-Coding-Efficiency-Kit/`. Register that episode and its reviewed public assets only when a usable release is ready.
