# Source register

**Documentation verified:** December 11, 2026

**Scope:** Episode 09 AI Coding Efficiency Kit, unpublished Stage 1 foundation.

Primary documentation supports the capability statements in [COMPATIBILITY.md](COMPATIBILITY.md). “Reviewed” means the documentation was inspected, not that the feature was installed or tested locally. Current Stage 2 observations are recorded separately in [VALIDATION.md](VALIDATION.md). No comparative savings benchmark has been completed.

## OpenAI and Codex

| Key | Primary source | Design use |
| --- | --- | --- |
| O1 | [Build skills](https://learn.chatgpt.com/docs/build-skills) | Skill discovery and project-scoped workflow instructions. |
| O2 | [Subagents](https://learn.chatgpt.com/docs/agent-configuration/subagents) | Custom-agent TOML, model and effort precedence, inherited permissions, and concurrency semantics. |
| O3 | [Hooks](https://learn.chatgpt.com/docs/hooks) | Runtime model signals and diagnostic request accounting; limits on enforcement. |
| O4 | [Non-interactive mode](https://learn.chatgpt.com/docs/non-interactive-mode) | Structured execution events and parent execution settings. |
| O5 | [Package your plugin](https://developers.openai.com/plugins/build/plugins) | Portable and compatibility manifests, distribution surfaces, and hook packaging limits. |
| O6 | [Model selection](https://learn.chatgpt.com/docs/models) | Resolve model identifiers and supported settings when implementing an adapter. |
| O7 | [Pricing](https://learn.chatgpt.com/docs/pricing) | Separate published pricing and plan behavior from measured task usage. |
| O8 | [Permissions](https://learn.chatgpt.com/docs/permissions) | Parent execution boundaries and permission-profile behavior. |
| O9 | [Prompt caching](https://developers.openai.com/api/docs/guides/prompt-caching) | Separate cache-read and cache-write categories; preserve missing fields. |

The research also used the official Codex manual assembled from these source pages. That local research cache is not part of this deliverable. Public URLs above are the durable references.

## Anthropic and Claude Code

| Key | Primary source | Design use |
| --- | --- | --- |
| C1 | [Skills](https://code.claude.com/docs/en/skills) | On-demand workflows and the distinction between permission grants and tool restrictions. |
| C2 | [Custom subagents](https://code.claude.com/docs/en/sub-agents) | Model, effort, context, nesting, tools, and plugin-agent limitations. |
| C3 | [Hooks](https://code.claude.com/docs/en/hooks) | Optional startup model signal and persistent model-change events. |
| C4 | [Claude Code advisor](https://code.claude.com/docs/en/advisor) | Native-advisor baseline, full-history input, inheritance, caching, and consultation controls. |
| C5 | [Messages API advisor](https://platform.claude.com/docs/en/agents-and-tools/tool-use/advisor-tool) | API-specific limits, caching options, and result visibility. |
| C6 | [Plugin overview](https://code.claude.com/docs/en/plugins/overview) | Claude-specific installation unit and component boundaries. |
| C7 | [Agent SDK cost and usage](https://code.claude.com/docs/en/agent-sdk/cost-tracking) | Whole-tree usage, cumulative totals, deduplication, and cost-estimate limits. |
| C8 | [CLI reference](https://code.claude.com/docs/en/cli-reference) | Structured output and non-interactive turn and budget controls. |
| C9 | [Plugin evaluations](https://code.claude.com/docs/en/plugin-evals) | Repeated cases, no-plugin comparisons, and evaluation prerequisites. |
| C10 | [Model configuration](https://code.claude.com/docs/en/model-config) | Aliases, effort support, provider differences, and `opusplan`. |
| C11 | [Plugin cost measurement](https://code.claude.com/docs/en/plugins/measure) | Estimate the context overhead of installed components. |
| C12 | [Cost management](https://code.claude.com/docs/en/costs) | Context discipline and the cost of active teammates. |
| C13 | [Agent teams](https://code.claude.com/docs/en/agent-teams) | Distinguish teams from bounded in-session delegation. |
| C14 | [Build an orchestration mode](https://platform.claude.com/docs/en/build-with-claude/mid-conversation-effort-example) | Reference architecture for explicit orchestration, not evidence of savings. |
| C15 | [Status-line data](https://code.claude.com/docs/en/statusline) | Current model metadata; not proof of request-level fallback identity. |
| C16 | [Environment variables](https://code.claude.com/docs/en/env-vars) and [sessions](https://code.claude.com/docs/en/sessions) | Preserve current nested-session markers and settings; do not infer a blanket block from historical client behavior. |

## Reference implementation patterns

These projects are pattern references, not dependencies, compatibility certifications, or evidence that the proposed kit saves tokens. Repository popularity was not used as a quality threshold. No third-party implementation is copied or vendored in this stage.

| Project | Relevant primary reference | Pattern considered | Boundary for this kit |
| --- | --- | --- | --- |
| Superpowers | [obra/superpowers](https://github.com/obra/superpowers), especially `skills/subagent-driven-development/SKILL.md` | Bounded tasks, explicit handoffs, and review of delegated results. | Select review depth by task risk; do not require multiple reviews for every trivial edit. |
| Agents | [wshobson/agents](https://github.com/wshobson/agents), especially `ARCHITECTURE.md` | Specialized roles and modular distribution. | Keep the installed role set small and measure its context overhead. |
| GSD Core | [open-gsd/gsd-core](https://github.com/open-gsd/gsd-core) | Persistent task state and clear execution phases. | Retain only the state needed for the current task; avoid repeating an entire project history in every handoff. |
| Aider | [Aider modes documentation](https://aider.chat/docs/usage/modes.html) and [Aider-AI/aider](https://github.com/Aider-AI/aider) | Separation of reasoning about a change from implementing it. | Treat advisor-plus-worker routing as a hypothesis to test against a capable single worker. |
| RTK | [rtk-ai/rtk](https://github.com/rtk-ai/rtk) | Reducing verbose command output before it enters model context. | Optional later integration. Output reduction does not equal billed-token or cost savings; preserve exit status and access to complete evidence. |

## Interpretation rules

1. Prefer the actual documented client surface over a similar API or another client's behavior. A supported API field does not imply a matching CLI setting.
2. Record contradictions or unavailable capabilities explicitly. Do not invent a global minimum client version from unrelated feature floors.
3. Use requested and observed model identifiers separately. Provider aliases, policies, and fallback can change the model that performs work.
4. Treat role pairings and routing thresholds as design choices until tested. High is the agreed initial effort where supported.
5. Keep baseline comparisons fair: identical task, repository revision, acceptance checks, and comparable context conditions. Include failed runs and every agent's usage.
6. Publish savings only with reproducible results, accounting coverage, quality outcomes, and the exact client/model versions. Empty measurements are `not_run` or `null`.

## Refresh before implementation and release

Recheck model availability, permission inheritance, hook semantics, plugin distribution, and usage-field scope before implementing each adapter. Save the tested client versions and observed results with the evaluation evidence. This register establishes the research basis; it does not replace those checks.
