# Compatibility and integration boundaries

**Documentation verified:** December 11, 2026

**Status:** documented capability basis with a Stage 2 Simple implementation preview. Current execution evidence is maintained in [VALIDATION.md](VALIDATION.md); the tables below distinguish documented behavior from the requirements an adapter must verify.

This document records documented capabilities and the conditions an implementation must check. Documentation support is not evidence that the kit works in a particular account, client, provider, or operating system. The [source register](SOURCES.md) identifies the primary references.

## Evidence status

| Evidence | Status and evidence boundary |
| --- | --- |
| Official capability documentation | Reviewed on the date above |
| Offline contracts and fictional fixtures | Implemented and tested offline; see the suite results |
| Codex client integration | Current metadata and live-smoke status are in VALIDATION.md |
| Claude Code client integration | `not_run`; the executable was unavailable in the research environment |
| Model availability, permissions, and billing on a user's account | Unverified |
| Token savings, cost savings, and quality comparison | `not_run` |

Do not treat an offline validation pass or an installed executable as a client compatibility test. Unavailable usage measurements remain `null`, never zero.

## Shared profile contract

| Profile | Main role | Delegated roles |
| --- | --- | --- |
| Simple | Terra / Sonnet implements and verifies | Sol / Opus advises when justified |
| Advanced | Sol / Opus coordinates and integrates | Terra / Sonnet implements; Luna / Haiku handles bounded mechanical tasks; Astra / Fable advises on exceptional problems |
| Super Saver | Terra / Sonnet coordinates, implements, and integrates | Luna / Haiku handles bounded mechanical tasks; Sol / Opus advises; Astra / Fable is available after an advisor recommendation and the configured escalation checks |

The paired names are **role counterparts**, not claims of equal capability, price, context size, or quality. Preserve **High** as the initial effort where supported. Unsupported effort requires an explicit compatibility result, not an unreported substitution. Explicit profile selection takes precedence over automatic selection.

Keep the role mapping separate from the provider's model identifiers. The researched Codex identifiers are `gpt-6.2-sol`, `gpt-6.2-astra`, `gpt-6.1-terra`, and `gpt-6-luna`. Claude Code accepts family aliases, including `opus`, `sonnet`, `haiku`, and `fable`, as well as full model IDs. Alias resolution depends on provider and release. A benchmark must record the resolved model and effort, not just the requested family. See [OpenAI models](https://learn.chatgpt.com/docs/models) and [Claude model configuration](https://code.claude.com/docs/en/model-config).

## Codex adapter

| Area | Documented behavior | Implementation requirement |
| --- | --- | --- |
| Skills | Project skills use `.agents/skills/`; personal skills use `~/.agents/skills/`. [O1] | Keep routing instructions small and load detailed guidance on demand. |
| Custom agents | Standalone TOML files use `.codex/agents/` or `~/.codex/agents/`; required fields are `name`, `description`, and `developer_instructions`. [O2] | Generate explicit role definitions. |
| Model and effort | Agent-file `model` and `model_reasoning_effort` override resolved spawn settings. [O2] | Set both fields for each role and record effective values. |
| Permissions | Agents inherit parent sandbox, approvals, provider, and MCP servers. Agent-file `sandbox_mode`, `approval_policy`, `model_provider`, and `mcp_servers` cannot override them. [O2] | An instruction saying “read-only” is not a separate sandbox. Do not promise enforced isolation from an agent prompt. |
| Capabilities | Supported agent settings can disable capabilities, including shell, apps, plugins, memories, and permission requests. [O2] | Check actual remaining tools. Capability removal is not a complete permission boundary. |
| Concurrency | `agents.max_concurrent_threads_per_session` excludes the main thread. [O2] | Report whether a limit counts workers or all agents. |
| Runtime model signals | Hooks include the active model; model-request events identify attempts and can include agent identity and usage. [O3] | Prefer observed events over model self-description; retain unknown identity as unknown. |
| Request hooks | `PreModelRequest` and `PostModelRequest` are diagnostic only. They cannot block requests or inject context. [O3] | Use them for accounting, not model switching, routing enforcement, or a hard spending cap. |
| Non-interactive execution | `codex exec --json` exposes structured events; command permissions belong to the parent execution configuration. [O4] | Test event scope and failure cases before accepting whole-run totals. Use documented flags for the tested release. |

An enforced read-only advisor needs a separately constrained execution boundary and appropriately restricted external tools. A parent-level read-only command sandbox does not establish read-only permissions for every connector. Stage 2 uses an isolated packet workspace, a read-only Codex invocation, explicit capability reductions and per-server MCP disabling when supported. Trusted hooks remain outside model-tool restrictions. See [Codex permissions](https://learn.chatgpt.com/docs/permissions).

## Claude Code adapter

| Area | Documented behavior | Implementation requirement |
| --- | --- | --- |
| Skills | Instructions load when invoked. Skill `allowed-tools` grants permission; it is not an exclusive tool list. [C1] | Use agent tool restrictions for a bounded advisor. |
| Custom agents | Frontmatter supports `model`, `effort`, `tools`, `disallowedTools`, and `maxTurns`. [C2] | Define roles explicitly; inspect environment and organization overrides. |
| Context | Non-fork agents start fresh; forks inherit conversation history. [C2] | Give workers a concise task packet rather than an automatic full-history fork. |
| Nesting | Current agents can delegate, with a default three-layer limit. [C2] | Keep dispatch at the root; withhold `Agent` from workers and advisors. |
| Tool restrictions | Bash and MCP tools can write even when `Write` and `Edit` are absent. [C2] | Use a positive read/search allowlist for advisors. |
| Plugin agents | Agent-level `permissionMode`, `hooks`, and `mcpServers` fields are ignored for plugin agents. [C2] | Use supported plugin-level configuration and tool lists; verify the installed result. |
| Model signals | `SessionStart.model` is optional. `PostModelSwitch` covers persistent changes, including `opusplan` transitions and resumed model changes. [C3] | Update auto-selection from observed signals; use explicit selection when identity is missing. |
| Transient fallback | A one-turn fallback chain substitution does not trigger `PostModelSwitch`. No `$CLAUDE_MODEL` variable exists. [C3] | Session model state alone cannot prove which model served each request. |

### Native advisor is a separate option

Claude Code's native advisor supports pairings such as Sonnet with Opus. It reads the **full conversation**, its own transcript read is **uncached**, and compatible subagents **inherit** the configured advisor. Claude Code exposes no setting to cap or force its consultation count. Availability depends on provider, model pairing, and account access. [C4]

Benchmark native advice separately from the kit's bounded custom advisor. Do not combine the two by default or assume a Haiku worker stays inexpensive when it inherits Opus advice. A custom advisor's structured recommendation is the proposed escalation contract; parsing native advisor output is not a reliable substitute.

Resolve a native-advisor conflict within the dedicated process or session. A launcher can set `CLAUDE_CODE_DISABLE_ADVISOR_TOOL=1` for that process; verify the effective configuration. Do not automatically call `/advisor off` or modify saved personal settings. If an existing session cannot isolate the conflict, report it as unresolved. The native-advisor benchmark uses dedicated configuration and unsets the disable variable only in its isolated test process, without weakening managed restrictions. [C4]

The Messages API advisor separately documents `max_uses`, `max_tokens`, and caching options. Those API controls are not documented Claude Code settings. Some advisor results are encrypted for client applications. [C5]

## Distribution is surface-specific

| Target | Documented packaging | Stage 1 position |
| --- | --- | --- |
| Codex project setup | Skills, custom-agent TOML, and trusted project configuration are distinct surfaces. [O1], [O2], [O3] | Plan an explicit project adapter; installation is deferred. |
| OpenAI plugin | Portable root `plugin.json`; `.codex-plugin/plugin.json` remains a compatibility layout. Public-directory and local-marketplace distribution differ. Bundled hooks depend on the surface. [O5] | Do not assume one ZIP installs every agent, hook, and permission setting in every Codex client. |
| Claude Code plugin | Bundles skills, agents, hooks, and other supported components. [C6] | Package a Claude-specific adapter with verified component behavior. |

Share policy and schemas across adapters. Keep manifests, installation steps, model signals, and permission handling native to each client. Stage 2 adds project-scoped source installation; a public plugin package or catalog entry remains deferred.

## Whole-run accounting

The accounting boundary includes the root, workers, advisors, escalation, retries, failed attempts, and integration work. A smaller main-thread context is not evidence of lower total token use.

- **Codex:** model-request hooks can report per-attempt `token_usage` or `null`. Preserve agent identity and attempt status when available. Do not assume a root `codex exec` usage event already includes every child. Adapter integration must establish coverage before marking totals complete. [O3], [O4]
- **Claude Agent SDK:** result `usage` excludes subagents. `modelUsage` or Python `model_usage` includes the tree by model; `total_cost_usd` is a client-side estimate. Streaming and resumed sessions can carry cumulative totals, so summing successive results can double-count. Deduplicate repeated assistant-message IDs. [C7]
- **Claude CLI:** print mode offers `--max-turns` and `--max-budget-usd`. The spending cap includes subagents but uses estimated cost and can overshoot. It is not an exact billing limit or an interactive-session guarantee. [C8]
- **Shared:** cached input and reasoning values may be subsets of provider totals. Preserve their documented relationship rather than adding every reported field. Record accounting coverage, incomplete events, pricing source, and unknown values explicitly.

The current [OpenAI prompt-caching guide](https://developers.openai.com/api/docs/guides/prompt-caching) also documents a cache-write counter. When Codex output omits that field, the adapter preserves unknown cache-write and ordinary-input buckets instead of inventing a zero. The [Claude cost-tracking guide](https://code.claude.com/docs/en/agent-sdk/cost-tracking) distinguishes assistant-message placeholders from final cumulative results and describes incomplete crash reporting; the adapter preserves those limitations.

Keep dollar estimates, subscription usage, total tokens, elapsed time, and accepted-task quality as separate measures. This preview contains no measured savings claim.

## Verified feature floors

These are documentation-specific floors, **not** a global minimum version or a tested compatibility matrix.

| Claude Code feature | Documented floor | Source |
| --- | --- | --- |
| `PostModelSwitch` | 2.1.251 | [C3] |
| Per-invocation subagent effort parameter | 2.1.292 | [C2] |
| Native advisor on Claude Platform on AWS or Anthropic-managed Google Cloud | 2.1.300 | [C4] |
| `claude plugin eval` | 2.1.269 | [C9] |

No Codex global version floor is asserted. Before release, test pinned client versions and record platform, provider, account capability, model resolution, permission behavior, installation and removal, fallback handling, and complete usage accounting. Recheck these sources whenever the supported client or model version changes.

## Source keys

The keys in this document resolve to the direct primary URLs and review notes in [SOURCES.md](SOURCES.md).

[O1]: https://learn.chatgpt.com/docs/build-skills
[O2]: https://learn.chatgpt.com/docs/agent-configuration/subagents
[O3]: https://learn.chatgpt.com/docs/hooks
[O4]: https://learn.chatgpt.com/docs/non-interactive-mode
[O5]: https://developers.openai.com/plugins/build/plugins
[C1]: https://code.claude.com/docs/en/skills
[C2]: https://code.claude.com/docs/en/sub-agents
[C3]: https://code.claude.com/docs/en/hooks
[C4]: https://code.claude.com/docs/en/advisor
[C5]: https://platform.claude.com/docs/en/agents-and-tools/tool-use/advisor-tool
[C6]: https://code.claude.com/docs/en/plugins/overview
[C7]: https://code.claude.com/docs/en/agent-sdk/cost-tracking
[C8]: https://code.claude.com/docs/en/cli-reference
[C9]: https://code.claude.com/docs/en/plugin-evals
